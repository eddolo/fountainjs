import type { Editor } from './editor';
import { characterRange, textRun } from './grapheme';
import { Selection } from './selection';
import { getNodeAtPath } from './transaction/path';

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
  const { first, last, text, cursor } = textRun(siblings, leaf, offset);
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
