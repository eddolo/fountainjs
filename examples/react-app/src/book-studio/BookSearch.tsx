import { useEffect, useMemo, useRef, useState } from 'react';
import { findText, type NodeJSON } from 'fountainjs-editor';
import { inReadingOrder, schema, usesBodyHeading, type Book } from './project';

export type BookHit = { section: string; query: string; index: number; title: boolean };

export function titleMatches(title: string, query: string) {
  if (!query) return [];
  return Array.from(title.matchAll(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')), match => match.index);
}

export function BookSearch({ book, open, close }: {
  book: Book;
  open: (hit: BookHit) => void;
  close: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<{ index: number; total: number }>();
  // Only retain counts. A short query can produce thousands of ranges, and
  // an edit to one section shouldn't force another scan of every chapter.
  const counts = useMemo(() => new WeakMap<NodeJSON, number>(), [query]);
  const results = useMemo(() => {
    let total = 0;
    const entries = [];
    if (query) for (const section of inReadingOrder(book)) {
      const titles = usesBodyHeading(section) ? 0 : titleMatches(section.title, query).length;
      let body = counts.get(section.body);
      if (body === undefined) {
        body = findText(schema.nodeFromJSON(section.body), query).length;
        counts.set(section.body, body);
      }
      if (titles + body) entries.push({ section: section.id, start: total, titles });
      total += titles + body;
    }
    return { entries, total };
  }, [book.sections, counts, query]);
  useEffect(() => { input.current?.focus(); }, []);
  const { total, entries } = results;
  const move = (delta: number) => {
    if (!total) return;
    // When an edit removes the selected occurrence the next one takes its place.
    const start = position?.index ?? (delta > 0 ? -1 : 0);
    const step = position && position.total > total && delta > 0 ? 0 : delta;
    const next = (start + step + total) % total;
    const entry = entries.findLast(item => item.start <= next)!;
    const offset = next - entry.start;
    const title = offset < entry.titles;
    setPosition({ index: next, total });
    open({ section: entry.section, query, index: title ? offset : offset - entry.titles, title });
  };
  useEffect(() => {
    const writing = input.current?.closest<HTMLElement>('.writing');
    const navigate = (event: KeyboardEvent) => {
      if (event.key !== 'F3' || event.isComposing || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    };
    writing?.addEventListener('keydown', navigate);
    return () => writing?.removeEventListener('keydown', navigate);
  });
  return <div className="book-search" role="search" aria-label="Find in book">
    <input ref={input} type="text" aria-label="Search manuscript" placeholder="Search titles and text" value={query}
      onChange={event => { setQuery(event.target.value); setPosition(undefined); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
      }} />
    <span role="status">{!query ? '' : !total ? 'No matches' : position?.total !== total
      ? total + (total === 1 ? ' match' : ' matches') : (position.index + 1) + ' of ' + total}</span>
    <button disabled={!total} onClick={() => move(-1)} aria-keyshortcuts="Shift+F3" title="Previous match (Shift+F3)" aria-label="Previous book match">Previous</button>
    <button disabled={!total} onClick={() => move(1)} aria-keyshortcuts="F3" title="Next match (F3)" aria-label="Next book match">Next</button>
    <button onClick={close} aria-label="Close book search">Close</button>
  </div>;
}
