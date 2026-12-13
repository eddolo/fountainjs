import { useEffect, useState } from 'react';
import type { NodeJSON } from 'fountainjs-editor';
import type { Book, BookSection } from './project';

// A formatting boundary can fall inside a word. Separate blocks and hard
// breaks, while reading adjacent text runs as a single passage.
function countBody(body: NodeJSON, language: string) {
  let segmenter: Intl.Segmenter | undefined;
  if (typeof Intl.Segmenter === 'function') {
    try { segmenter = new Intl.Segmenter(language || undefined, { granularity: 'word' }); }
    catch { segmenter = new Intl.Segmenter(undefined, { granularity: 'word' }); }
  }
  let total = 0;
  function visit(node: NodeJSON) {
    let text = '';
    function flush() {
      if (!text) return;
      if (segmenter) {
        for (const part of segmenter.segment(text)) if (part.isWordLike) total++;
      } else total += text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu)?.length ?? 0;
      text = '';
    }
    for (const child of node.content ?? []) {
      if (child.type === 'text') text += child.text ?? '';
      else {
        flush();
        if (child.content) visit(child);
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
export function ManuscriptCount({ book, active }: { book: Book; active: BookSection }) {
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
    {result && <>{format.format(result.section)} {result.section === 1 ? 'word' : 'words'} here · {format.format(result.total)} in book</>}
  </span>;
}
