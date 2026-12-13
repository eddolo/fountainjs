import { useEffect, useState } from 'react';
import { useFountainState } from 'fountainjs-editor/react';
import type { Editor, Node, NodeJSON, Selection } from 'fountainjs-editor';
import type { Book, BookSection } from './project';

// A formatting boundary can fall inside a word. Separate blocks and hard
// breaks, while reading adjacent text runs as a single passage.
function countBody(body: NodeJSON | Node, language: string, range?: Selection) {
  let segmenter: Intl.Segmenter | undefined;
  if (typeof Intl.Segmenter === 'function') {
    try { segmenter = new Intl.Segmenter(language || undefined, { granularity: 'word' }); }
    catch { segmenter = new Intl.Segmenter(undefined, { granularity: 'word' }); }
  }
  let total = 0;
  function visit(node: NodeJSON | Node, depth = 0, start = !!range, end = !!range) {
    let text = '';
    function flush() {
      if (!text) return;
      if (segmenter) {
        for (const part of segmenter.segment(text)) if (part.isWordLike) total++;
      } else total += text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu)?.length ?? 0;
      text = '';
    }
    // Follow only the selected branches. Offsets apply at the two edge leaves.
    const children = node.content ?? [];
    const first = start ? range!.path[depth] : 0;
    const last = end ? range!.endPath[depth] : children.length - 1;
    for (let i = first; i <= last; i++) {
      const child = children[i];
      const left = start && i === first, right = end && i === last;
      if (child.text !== undefined) {
        text += child.text.slice(left ? range!.from : 0, right ? range!.to : undefined);
      } else {
        flush();
        if (child.content?.length) visit(child, depth + 1, left, right);
      }
    }
    flush();
  }
  visit(body);
  return total;
}

// Studio replaces the edited section's body on each document transaction.
const counts = new WeakMap<NodeJSON, { language: string; words: number }>();
const format = new Intl.NumberFormat('en');
export function ManuscriptCount({ book, active, editor }: { book: Book; active: BookSection; editor?: Editor }) {
  const state = useFountainState(editor ?? null);
  const selection = state?.selection;
  const range = selection?.kind === 'range' ? selection.textSelection : selection?.kind === 'text' ? selection : null;
  const selected = state && range && !range.isCollapsed
    ? countBody(state.doc, active.language || book.language, range) : undefined;
  const [result, setResult] = useState<{ section: number; total: number }>();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      let total = 0, section = 0;
      for (const item of book.sections) {
        const language = item.language || book.language;
        let cached = counts.get(item.body);
        if (cached?.language !== language) {
          cached = { language, words: countBody(item.body, language) };
          counts.set(item.body, cached);
        }
        total += cached.words;
        if (item.id === active.id) section = cached.words;
      }
      setResult({ section, total });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [active.id, book.sections, book.language]);
  return <span className="manuscript-count" title="Body text across all chapters and front matter, excluding separate titles">
    {selected !== undefined && <>{format.format(selected)} selected{result && ' · '}</>}
    {result && <>{format.format(result.section)} {result.section === 1 ? 'word' : 'words'} here · {format.format(result.total)} in book</>}
  </span>;
}
