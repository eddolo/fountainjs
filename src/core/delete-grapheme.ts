import type { Editor } from './editor';
import { Selection } from './selection';
import { getNodeAtPath } from './transaction/path';

let segmenter: Intl.Segmenter | undefined;

/** Inspect an index in UTF-16 coordinates. Older runtimes still delete whole code points. */
function characterRange(text: string, index: number): [number, number] {
  if (typeof Intl.Segmenter === 'function') {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const { index: start, segment } = segmenter.segment(text).containing(index)!;
    return [start, start + segment.length];
  }
  const low = text.charCodeAt(index), high = text.charCodeAt(index - 1);
  const start = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? index - 1 : index;
  return [start, start + (text.codePointAt(start)! > 0xffff ? 2 : 1)];
}

export function deleteTextGrapheme(editor: Editor, path: readonly number[], offset: number, backward: boolean): boolean | undefined {
  const parentPath = path.slice(0, -1);
  const siblings = getNodeAtPath(editor.state.doc, parentPath).content;
  const leaf = path[path.length - 1];
  if (!siblings[leaf]?.isText) return;
  const current = siblings[leaf].text ?? '';
  const probe = backward ? offset - 1 : offset;
  // Interior ASCII with printable ASCII neighbors always has its own boundary.
  if (probe > 0 && probe + 1 < current.length && /^[ -~]{3}$/.test(current.slice(probe - 1, probe + 2))) {
    return editor.dispatch(editor.createTransaction().replaceText(path, probe, probe + 1, '').setSelection(Selection.cursor(path, probe)));
  }
  // Formatting can split one visible character into several model text runs.
  let first = leaf, last = leaf;
  while (siblings[first - 1]?.isText) first--;
  while (siblings[last + 1]?.isText) last++;
  let cursor = offset;
  for (let i = first; i < leaf; i++) cursor += siblings[i].text!.length;
  const text = siblings.slice(first, last + 1).map(node => node.text).join('');
  const index = backward ? cursor - 1 : cursor;
  if (index < 0 || index >= text.length) return;
  const [from, to] = characterRange(text, index);
  const tr = editor.createTransaction();
  let caret = Selection.cursor(path, offset);
  let start = 0;
  for (let i = first; i <= last && start < to; i++) {
    const end = start + siblings[i].text!.length;
    const lo = Math.max(from, start), hi = Math.min(to, end);
    if (lo < hi) {
      const target = [...parentPath, i];
      tr.replaceText(target, lo - start, hi - start, '');
      if (lo === from && (backward || from < cursor || i === leaf)) caret = Selection.cursor(target, lo - start);
    }
    start = end;
  }
  return editor.dispatch(tr.setSelection(caret));
}
