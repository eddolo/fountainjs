import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { findText, ReplaceTextRangeStep, type NodeJSON, type SearchOptions } from 'fountainjs-editor';
import { inReadingOrder, schema, usesBodyHeading, type Book, type BookSection } from './project';

export type BookHit = { section: string; query: string; options: SearchOptions; index: number; title: boolean };

export function titleMatches(title: string, query: string, options: SearchOptions) {
  if (!title || !query) return [];
  // Use the editor's Unicode boundaries and original offsets in title inputs too.
  return findText(schema.node('paragraph', {}, [schema.text(title)]), query, options);
}

export type Replacement = { before: BookSection; after: BookSection; count: number };

// Prepare immutable sections first. A failed validation must leave every live editor intact.
function planChanges(book: Book, query: string, replacement: string, options: SearchOptions) {
  const changes: Replacement[] = [];
  for (const before of inReadingOrder(book)) {
    const linked = usesBodyHeading(before);
    const titles = linked ? [] : titleMatches(before.title, query, options).filter(hit => hit.text !== replacement);
    let title = before.title;
    for (const hit of titles.reverse()) title = title.slice(0, hit.from) + replacement + title.slice(hit.to);
    let doc = schema.nodeFromJSON(before.body);
    const body = findText(doc, query, options).filter(hit => hit.text !== replacement);
    if (!titles.length && !body.length) continue;
    if (body.length) {
      // Matches stay inside one text block. Copy the chapter array only once,
      // even when the same name appears in thousands of paragraphs.
      const blocks = [...doc.content];
      for (const hit of body.reverse()) {
        const [index, ...start] = hit.path;
        const step = new ReplaceTextRangeStep(start, hit.from, hit.endPath.slice(1), hit.to, replacement);
        blocks[index] = step.apply(blocks[index]);
      }
      doc = doc.copy(blocks);
    }
    schema.validate(doc);
    if (linked) title = doc.child(0).textContent.trim();
    if (title !== before.title && (!title.trim() || title.length > 512)) {
      throw Error('Choose a replacement that keeps the title of “' + before.title + '” between 1 and 512 characters.');
    }
    const after = { ...before, title, body: body.length ? doc.toJSON() : before.body };
    changes.push({ before, after, count: titles.length + body.length });
  }
  return changes;
}

export function BookSearch({ book, open, close, apply, undo, pending, request }: {
  request: { text?: string };
  pending: boolean;
  apply: (changes: Replacement[]) => boolean;
  undo?: () => void;
  book: Book;
  open: (hit: BookHit) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  const [replacement, setReplacement] = useState('');
  const [plan, setPlan] = useState<Replacement[]>();
  const reviewedSections = useRef<Book['sections'] | undefined>(undefined);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const count = plan?.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<SearchOptions>({});
  const [position, setPosition] = useState<{ index: number; total: number }>();
  // Only retain counts. A short query can produce thousands of ranges, and
  // an edit to one section shouldn't force another scan of every chapter.
  const counts = useMemo(() => new WeakMap<NodeJSON, number>(), [query, options]);
  const results = useMemo(() => {
    let total = 0;
    const entries = [];
    if (query) for (const section of inReadingOrder(book)) {
      const titles = usesBodyHeading(section) ? 0 : titleMatches(section.title, query, options).length;
      let body = counts.get(section.body);
      if (body === undefined) {
        body = findText(schema.nodeFromJSON(section.body), query, options).length;
        counts.set(section.body, body);
      }
      if (titles + body) entries.push({ section: section.id, start: total, titles });
      total += titles + body;
    }
    return { entries, total };
  }, [book.sections, counts, query, options]);
  useLayoutEffect(() => {
    if (request.text && request.text !== query) {
      setQuery(request.text);
      setMessage('');
      setPosition(undefined);
    }
    // Select after React commits the new value, including repeated shortcuts.
    queueMicrotask(() => input.current?.select());
  }, [request]);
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
    open({ section: entry.section, query, options, index: title ? offset : offset - entry.titles, title });
  };
  useEffect(() => {
    const writing = input.current?.closest<HTMLElement>('.writing');
    const navigate = (event: KeyboardEvent) => {
      if (dialog.current?.open || event.key !== 'F3' || event.isComposing || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    };
    writing?.addEventListener('keydown', navigate);
    return () => writing?.removeEventListener('keydown', navigate);
  });
  return <div className="book-search" role="search" aria-label="Find in book">
    <input ref={input} type="text" aria-label="Search manuscript" placeholder="Search titles and text" value={query}
      onChange={event => { setQuery(event.target.value); setMessage(''); setPosition(undefined); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
      }} />
    <span role="status">{pending ? 'Selecting…' : !query ? '' : !total ? 'No matches' : position?.total !== total
      ? total + (total === 1 ? ' match' : ' matches') : (position.index + 1) + ' of ' + total}</span>
    <button disabled={!total} onClick={() => move(-1)} aria-keyshortcuts="Shift+F3" title="Previous match (Shift+F3)" aria-label="Previous book match">Previous</button>
    <button disabled={!total} onClick={() => move(1)} aria-keyshortcuts="F3" title="Next match (F3)" aria-label="Next book match">Next</button>
    <button onClick={close} aria-label="Close book search">Close</button>
    <div className="book-search-options">
      {(['caseSensitive', 'wholeWord'] as const).map(key => <label key={key}>
        <input type="checkbox" checked={!!options[key]} onChange={event => {
          setOptions({ ...options, [key]: event.target.checked });
          setPosition(undefined);
        }} />
        {key === 'caseSensitive' ? 'Match case' : 'Whole words'}
      </label>)}
      <button disabled={!total} onClick={() => {
        setPlan(undefined);
        setError('');
        dialog.current?.showModal();
      }}>Replace in book…</button>
      {undo && <button onClick={() => { undo(); setPosition(undefined); setMessage('Replacements undone.'); }}>Undo replacements</button>}
      <span aria-live="polite">{message}</span>
    </div>
    <dialog ref={dialog} className="paper-settings-dialog" aria-labelledby={label}
      onKeyDown={event => event.stopPropagation()} onClose={() => { setPlan(undefined); reviewedSections.current = undefined; }}>
      <form onSubmit={event => {
        event.preventDefault();
        setError('');
        if (!plan) {
          try {
            const changes = planChanges(book, query, replacement, options);
            if (!changes.length) setError('All matches already have this spelling.');
            else { reviewedSections.current = book.sections; setPlan(changes); }
          } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to prepare replacements.'); }
          return;
        }
        try {
          if (reviewedSections.current !== book.sections || !apply(plan)) {
            throw Error('The manuscript changed. Review the matches again.');
          }
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Unable to apply replacements.');
          setPlan(undefined);
          return;
        }
        setPosition(undefined);
        setMessage(count === 1 ? 'Replaced 1 match.' : 'Replaced ' + count + ' matches.');
        dialog.current?.close();
        input.current?.focus();
      }}>
        <h2 id={label}>Replace in book</h2>
        <p>Find “{query}” in section titles and text.</p>
        <label>Replace with<input type="text" autoFocus value={replacement} placeholder="Leave blank to delete matches"
          onChange={event => { setReplacement(event.target.value); setPlan(undefined); setError(''); }} /></label>
        {error && <p role="alert">{error}</p>}
        {plan && <>
          <p aria-live="polite">{replacement ? 'Replace ' : 'Delete '}{count} {count === 1 ? 'match' : 'matches'} across {plan.length} {plan.length === 1 ? 'section' : 'sections'}?</p>
          <ul className="replacement-list">{plan.map(({ before, after, count }) =>
            <li key={before.id}>{before.title || 'Untitled section'}{after.title !== before.title && <> → {after.title}</>} ({count})</li>)}</ul>
          <p>Undo replacements restores all affected sections. The toolbar’s Undo changes only the current section’s text and ends batch undo.</p>
        </>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" type="submit">{plan ? replacement ? 'Replace all' : 'Delete matches' : 'Review changes'}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
