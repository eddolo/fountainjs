import { type ReactNode, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { countPassages, findPassages, type Passage } from './manuscript-search';
import { findText, type NodeJSON, type SearchOptions } from 'fountainjs-editor';
import type { WritingPlace } from './library';
import { replacePassages, type PassageCursor } from './replace-passages';
import { hiddenCharacters, revealHidden } from './hidden-characters';
import { inReadingOrder, schema, usesBodyHeading, type Book, type BookSection } from './project';

const exact: SearchOptions = { caseSensitive: true };

export type BookHit = { section: string; query: string; options: SearchOptions; index: number; title: boolean };

export function titleMatches(title: string, query: string, options: SearchOptions) {
  if (!title || !query) return [];
  // Use the editor's Unicode boundaries and original offsets in title inputs too.
  return findText(schema.node('paragraph', {}, [schema.text(title)]), query, options);
}

export type Replacement = { before: BookSection; after: BookSection; count: number; place?: WritingPlace };

type Match = Passage;
type Review = Replacement & {
  positions: ReadonlyMap<Match, Match>;
  passages: Match[];
  titles: Match[];
  skipped: ReadonlySet<Match>;
  included: boolean;
};

function context(before: BookSection, hit: Match, title: boolean, proposed = false) {
  // Walk out from the match with a shared limit per side, including text
  // inside neighboring isolates. Keep each phrase's original direction.
  const isolate = (node: NodeJSON, children: ReactNode, key?: number) =>
    <bdi key={key} dir={node.attrs?.dir === 'rtl' ? 'rtl' : node.attrs?.dir === 'ltr' ? 'ltr' : 'auto'}>{children}</bdi>;
  function side(step: -1 | 1) {
    let remaining = 60;
    const clip = (value: string) => revealHidden(truncate(value));
    const truncate = (value: string) => {
      const size = remaining;
      remaining -= value.length;
      if (remaining >= 0) return value;
      if (!size) return '\u2026';
      return step < 0 ? '\u2026' + value.slice(-size).replace(/^[\uDC00-\uDFFF]/, '')
        : value.slice(0, size).replace(/[\uD800-\uDBFF]$/, '') + '\u2026';
    };
    function siblings(nodes: readonly NodeJSON[], from: number): ReactNode[] {
      const result: ReactNode[] = [];
      for (let i = from; remaining >= 0 && i >= 0 && i < nodes.length; i += step) {
        const node = nodes[i];
        if (node.type === 'html_anchor') {
          if (node.content) result.push(<span key={i}>{siblings(node.content, step < 0 ? node.content.length - 1 : 0)}</span>);
        } else if (node.type === 'inline_direction' && node.content) {
          result.push(isolate(node, siblings(node.content, step < 0 ? node.content.length - 1 : 0), i));
        } else if (node.type === 'text') result.push(clip(node.text ?? ''));
        else { remaining = -1; break; }
      }
      return step < 0 ? result.reverse() : result;
    }
    return { clip, siblings };
  }
  const left = side(-1), right = side(1);
  const mark = !proposed ? <mark>{revealHidden(hit.text)}</mark>
    : hit.text ? <ins>{revealHidden(hit.text)}</ins>
    : <span className="deletion-point" role="img" aria-label="Deletion point" />;
  if (title) return <>{left.clip(before.title.slice(0, hit.from))}{mark}{right.clip(before.title.slice(hit.to))}</>;
  if (hit.pieces) {
    // The two ends can belong to different inline parents.
    function edge(path: readonly number[], offset: number, step: -1 | 1) {
      const walker = step < 0 ? left : right;
      const parents = [before.body];
      for (const index of path) parents.push(parents.at(-1)!.content![index]);
      const text = parents.pop()!.text!;
      let result: ReactNode = walker.clip(step < 0 ? text.slice(Math.max(0, offset - 61), offset) : text.slice(offset, offset + 61));
      for (let i = path.length - 1; i >= 0; i--) {
        const parent = parents[i];
        const rest = walker.siblings(parent.content!, path[i] + step);
        result = step < 0 ? <>{rest}{result}</> : <>{result}{rest}</>;
        if (parent.type === 'inline_direction') result = isolate(parent, result);
        else if (parent.type !== 'html_anchor') break;
      }
      return result;
    }
    return <>{edge(hit.path, hit.from, -1)}{mark}{edge(hit.endPath, hit.to, 1)}</>;
  }
  const parents = [before.body];
  for (const child of hit.path.slice(0, -1)) parents.push(parents.at(-1)!.content![child]);
  let block = parents.pop()!;
  const runs = block.content ?? [];
  const start = hit.path.at(-1)!, end = hit.endPath.at(-1)!;
  // A deletion at offset zero may have removed the entire run. In that
  // case the coordinate refers to the gap before the next surviving child.
  const gap = !hit.text && !hit.from;
  const prefix = gap ? null : left.clip(runs[start].text!.slice(Math.max(0, hit.from - 61), hit.from));
  const suffix = gap ? null : right.clip(runs[end].text!.slice(hit.to, hit.to + 61));
  let preview = <>{left.siblings(runs, start - 1)}{prefix}{mark}{suffix}{right.siblings(runs, gap ? start : end + 1)}</>;
  while ((block.type === 'inline_direction' || block.type === 'html_anchor') && parents.length) {
    const index = hit.path[parents.length - 1];
    const parent = parents.pop()!;
    preview = <>{left.siblings(parent.content!, index - 1)}{block.type === 'html_anchor' ? preview : isolate(block, preview)}{right.siblings(parent.content!, index + 1)}</>;
    block = parent;
  }
  return preview;
}

function PassagePreview({ section, title = false, toggle }: {
  section: Review; title?: boolean; toggle: (hit: Match) => void;
}) {
  const [index, setIndex] = useState(0);
  const { before, included, skipped } = section;
  const passages = title ? section.titles : section.passages;
  const hit = passages[index];
  const name = title ? 'Original title' : 'Original text';
  const proposed = included && section.positions.get(hit);
  return <><div className="original-passage" role="group" aria-label={name + ' in ' + revealHidden(before.title)}>
    <div className="passage-controls">
      {name} {index + 1} of {passages.length}
      {passages.length > 1 && <>
        <button type="button" aria-label="Previous original passage"
          onClick={() => setIndex((index + passages.length - 1) % passages.length)}>Previous</button>
        <button type="button" aria-label="Next original passage"
          onClick={() => setIndex((index + 1) % passages.length)}>Next</button>
      </>}
      {section.titles.length + section.passages.length > 1 && <label>
        <input type="checkbox" disabled={!included} checked={included && !skipped.has(hit)}
          onChange={() => toggle(hit)} />
        Include match
      </label>}
    </div>
    <p dir="auto" aria-live="polite">{context(before, hit, title)}</p>
  </div>
    {proposed && <div className="proposed-passage" role="group" aria-label={'Proposed text in ' + revealHidden(before.title)}>
      <small>After {proposed.text ? 'replacement' : 'deletion'}</small>
      <p dir="auto" aria-live="polite">{context(section.after, proposed, false, true)}</p>
    </div>}
  </>;
}

// Always use the original offsets. Skipping a match must also undo any length
// change it contributed, without shifting later matches or rewriting other chapters.
function prepareSection(before: BookSection, titles: Match[], passages: Match[], replacement: string, place?: WritingPlace,
  skipped = new Set<Match>(), doc = schema.nodeFromJSON(before.body)): Review {
  let title = before.title;
  for (let i = titles.length - 1; i >= 0; i--) {
    const hit = titles[i];
    if (!skipped.has(hit)) title = title.slice(0, hit.from) + replacement + title.slice(hit.to);
  }
  const body = passages.filter(hit => !skipped.has(hit));
  const positions = new Map<Match, Match>();
  const cursor: PassageCursor | undefined = place?.section === before.id ? { original: place } : undefined;
  if (body.length) {
    // For a match spanning wrappers, insert once at the first text run and
    // erase only the remaining matched characters inside their own parents.
    const tails = new Set<Match>();
    const edits = body.flatMap(hit => {
      if (!hit.pieces) return hit;
      for (const part of hit.pieces.slice(1)) tails.add(part);
      return hit.pieces;
    });
    doc = replacePassages(doc, edits, hit => tails.has(hit) ? '' : replacement, positions, cursor);
    for (const hit of body) if (hit.pieces) positions.set(hit, positions.get(hit.pieces[0])!);
  }
  schema.validate(doc);
  if (usesBodyHeading(before) && body.some(hit => hit.path[0] === 0)) title = doc.child(0).textContent.trim();
  const after = { ...before, title, body: body.length ? doc.toJSON() : before.body };
  return { before, after, place: cursor?.mapped, titles, passages, positions, skipped, included: true, count: titles.length + passages.length - skipped.size };
}

function planChanges(book: Book, query: string, replacement: string, options: SearchOptions, place?: WritingPlace) {
  const changes: Review[] = [];
  for (const before of inReadingOrder(book)) {
    const titles = usesBodyHeading(before) ? [] : titleMatches(before.title, query, options).filter(hit => hit.text !== replacement);
    const doc = schema.nodeFromJSON(before.body);
    const body = findPassages(doc, query, options).filter(hit => hit.text !== replacement);
    if (titles.length || body.length) changes.push(prepareSection(before, titles, body, replacement, place, new Set(), doc));
  }
  return changes;
}

type SearchSection = { section: BookSection; start: number; titles: number; count: number };
const pageSize = 10;

function MatchBrowser({ entries, query, options, initial, select, dismiss }: {
  entries: SearchSection[]; query: string; options: SearchOptions; initial: number;
  select: (index: number) => void; dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [index, setIndex] = useState(Math.max(0, initial));
  const pageChanged = useRef(false);
  const turnPage = (next: number) => {
    pageChanged.current = true;
    setIndex(next);
  };
  const current = Math.max(0, entries.findLastIndex(entry => entry.start <= index));
  const { section, start, titles, count } = entries[current];
  const first = Math.floor(Math.min(count - 1, index - start) / pageSize) * pageSize;
  const end = Math.min(first + pageSize, count);
  // Keep the parsed chapter across page turns, but collect at most one page
  // of body ranges, even for very common phrases.
  const body = useMemo(() => count > titles ? schema.nodeFromJSON(section.body) : undefined,
    [section.body, count, titles]);
  const matches = useMemo(() => {
    const headings = first < titles ? titleMatches(section.title, query, options).slice(first, end) : [];
    if (!body || end <= titles) return headings;
    return [...headings, ...findPassages(body, query, options, {
      offset: Math.max(0, first - titles), limit: end - Math.max(first, titles),
    })];
  }, [section.title, body, query, options, titles, first, end]);
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (pageChanged.current) list.current?.querySelector('button')?.focus({ preventScroll: true });
    pageChanged.current = false;
  }, [first, section]);
  return <dialog ref={dialog} className="paper-settings-dialog match-browser" aria-label="Browse matches"
    onKeyDown={event => event.stopPropagation()} onClose={dismiss}>
    <div className="row">
      <h2>Browse matches</h2>
      <button type="button" onClick={() => dialog.current?.close()}>Close</button>
    </div>
    <label>Manuscript section
      <select value={start} onChange={event => setIndex(Number(event.target.value))}>
        {entries.map(({ section, start, count }, i) => <option key={section.id} value={start}>
          {i + 1}. {revealHidden(section.title)} ({count})
        </option>)}
      </select>
    </label>
    <div className="row">
      <button type="button" disabled={!start && !first}
        onClick={() => turnPage(start + first - 1)}>Previous</button>
      <span aria-live="polite">{first + 1 === end ? end : (first + 1) + '–' + end} of {count} in section</span>
      <button type="button" disabled={end === count && current === entries.length - 1}
        onClick={() => turnPage(start + end)}>Next</button>
    </div>
    <ol ref={list} start={start + first + 1} aria-label="Matching passages">
      {matches.map((hit, i) => {
        const title = first + i < titles;
        const target = start + first + i;
        return <li key={target}>
          <button type="button" aria-current={target === initial ? 'true' : undefined}
            onClick={() => { dialog.current?.close(); select(target); }}>
            <small>{target + 1} · {title ? 'Section title' : 'Manuscript text'}</small>
            <span dir="auto">{context(section, hit, title)}</span>
          </button>
        </li>;
      })}
    </ol>
  </dialog>;
}

export function BookSearch({ book, open, close, apply, undo, pending, request, place }: {
  place?: WritingPlace;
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
  const [plan, setPlan] = useState<Review[]>();
  const summary = useRef<HTMLParagraphElement>(null);
  const reviewing = !!plan;
  useLayoutEffect(() => {
    // Move focus once on entering review, never after a checkbox change.
    if (reviewing) summary.current?.focus();
  }, [reviewing]);
  const reviewedSections = useRef<Book['sections'] | undefined>(undefined);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const selected = plan?.filter(item => item.included && item.count);
  const count = selected?.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const invalidTitle = selected?.find(({ before, after }) => before.title !== after.title
    && (!after.title.trim() || after.title.length > 512));
  const action = !plan ? 'Review changes' : !replacement ? 'Delete matches'
    : plan.every(item => item.included && !item.skipped.size) ? 'Replace all' : 'Replace selected';
  const input = useRef<HTMLInputElement>(null);
  const searchBar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = searchBar.current!;
    const root = bar.ownerDocument.documentElement;
    const measure = () => root.style.setProperty('--book-search-height', bar.offsetHeight + 'px');
    measure();
    // The search height changes the toolbar's own observed size. Apply
    // wrapped-row changes outside the current ResizeObserver delivery.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      root.style.removeProperty('--book-search-height');
    };
  }, []);
  const [browsing, setBrowsing] = useState(false);
  const [phrase, setPhrase] = useState('');
  const picker = useRef<HTMLSelectElement>(null);
  const [character, chooseCharacter] = useState<string>();
  const hidden = character !== undefined;
  const inventory = useMemo(() => hidden ? hiddenCharacters(book) : [], [hidden, book.sections]);
  const [filters, setOptions] = useState<SearchOptions>({});
  const options = hidden ? exact : filters;
  const query = character ?? phrase;
  const [position, setPosition] = useState<{ index: number; total: number }>();
  const changeMode = (value?: string) => {
    chooseCharacter(value);
    setPosition(undefined);
    setMessage('');
    setReplacement('');
  };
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
        body = countPassages(schema.nodeFromJSON(section.body), query, options);
        counts.set(section.body, body);
      }
      if (titles + body) entries.push({ section, start: total, titles, count: titles + body });
      total += titles + body;
    }
    return { entries, total };
  }, [book.sections, counts, query, options]);
  useLayoutEffect(() => {
    if (hidden) changeMode();
    if (request.text && request.text !== phrase) {
      setPhrase(request.text);
      setMessage('');
      setPosition(undefined);
    }
    // Select after React commits the new value, including repeated shortcuts.
    queueMicrotask(() => input.current?.select());
  }, [request]);
  const { total, entries } = results;
  const select = (next: number) => {
    const entry = entries.findLast(item => item.start <= next)!;
    const offset = next - entry.start;
    const title = offset < entry.titles;
    setPosition({ index: next, total });
    open({ section: entry.section.id, query, options, index: title ? offset : offset - entry.titles, title });
  };
  const move = (delta: number) => {
    if (!total) return;
    // When an edit removes the selected occurrence the next one takes its place.
    const start = position?.index ?? (delta > 0 ? -1 : 0);
    const step = position && position.total > total && delta > 0 ? 0 : delta;
    const next = (start + step + total) % total;
    select(next);
  };
  useEffect(() => {
    const writing = dialog.current?.closest<HTMLElement>('.writing');
    const navigate = (event: KeyboardEvent) => {
      if (browsing || dialog.current?.open || event.key !== 'F3' || event.isComposing || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    };
    writing?.addEventListener('keydown', navigate);
    return () => writing?.removeEventListener('keydown', navigate);
  });
  function confirmReplacement() {
    setError('');
    try {
      if (!selected?.length || invalidTitle) return;
      // Keep preview ranges out of the manuscript's undo history.
      const changes = selected.map(({ before, after, count, place }) => ({ before, after, count, place }));
      if (reviewedSections.current !== book.sections || !apply(changes)) {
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
    (picker.current ?? input.current)?.focus();
  }
  return <div ref={searchBar} className="book-search" role="search" aria-label="Find in book">
    {hidden ? <select ref={picker} aria-label="Hidden character" value={character}
      onChange={event => changeMode(event.target.value)}>
      <option value="">{inventory.length ? 'Choose a hidden character' : 'No hidden characters found'}</option>
      {query && !inventory.some(item => item.finding.text === query) &&
        <option value={query}>{revealHidden(query)} (0)</option>}
      {inventory.map(({ finding, count }) => <option key={finding.text} value={finding.text}>
        {finding.codePoints[0]} · {finding.name} ({count})
      </option>)}
    </select> : <input ref={input} type="text" aria-label="Search manuscript" placeholder="Search titles and text" value={query}
      onChange={event => { setPhrase(event.target.value); setMessage(''); setPosition(undefined); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
      }} />}
    <span role="status">{pending ? 'Selecting…' : !query ? '' : !total ? 'No matches' : position?.total !== total
      ? total + (total === 1 ? ' match' : ' matches') : (position.index + 1) + ' of ' + total}</span>
    <div className="book-search-navigation">
      <button disabled={!total} onClick={() => move(-1)} aria-keyshortcuts="Shift+F3" title="Previous match (Shift+F3)" aria-label="Previous book match">Previous</button>
      <button disabled={!total} onClick={() => move(1)} aria-keyshortcuts="F3" title="Next match (F3)" aria-label="Next book match">Next</button>
      <button onClick={close} aria-label="Close book search">Close</button>
    </div>
    <div className="book-search-options">
      <label><input type="checkbox" checked={hidden} onChange={event => changeMode(event.target.checked ? '' : undefined)} />Hidden characters</label>
      {!hidden && (['caseSensitive', 'wholeWord'] as const).map(key => <label key={key}>
        <input type="checkbox" checked={!!options[key]} onChange={event => {
          setOptions({ ...options, [key]: event.target.checked });
          setPosition(undefined);
        }} />
        {key === 'caseSensitive' ? 'Match case' : 'Whole words'}
      </label>)}
      <button disabled={!total} aria-haspopup="dialog" onClick={event => {
        // WebKit does not focus a clicked button before the modal records its opener.
        event.currentTarget.focus({ preventScroll: true });
        setBrowsing(true);
      }}>Browse matches…</button>
      <button disabled={!total} aria-haspopup="dialog" onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        setPlan(undefined);
        setError('');
        dialog.current?.showModal();
      }}>Replace in book…</button>
      {undo && <button onClick={() => {
        undo();
        setPosition(undefined);
        setMessage('Replacements undone.');
        (picker.current ?? input.current)?.focus();
      }}>Undo replacements</button>}
      <span aria-live="polite">{message}</span>
    </div>
    {browsing && total > 0 && <MatchBrowser entries={entries} query={query} options={options}
      initial={position?.total === total ? position.index : -1} select={select} dismiss={() => setBrowsing(false)} />}
    <dialog ref={dialog} className="paper-settings-dialog" aria-labelledby={label}
      onKeyDown={event => event.stopPropagation()} onClose={() => { setPlan(undefined); reviewedSections.current = undefined; }}>
      <form onSubmit={event => {
        event.preventDefault();
        // Implicit form submissions (including Enter on a checkbox or in
        // the replacement field) may request review, never commit the batch.
        if (plan) { summary.current?.focus(); return; }
        setError('');
        try {
          const changes = planChanges(book, query, replacement, options, place);
          if (!changes.length) setError('All matches already have this spelling.');
          else { reviewedSections.current = book.sections; setPlan(changes); }
        } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to prepare replacements.'); }
      }}>
        <h2 id={label}>Replace in book</h2>
        <p>Find “{revealHidden(query)}” in section titles and text.</p>
        {hidden && <p>Joiners and direction marks can affect language and emoji. Review each occurrence before removing it.</p>}
        <label>Replace with<input type="text" autoFocus value={replacement} placeholder="Leave blank to delete matches"
          onChange={event => { setReplacement(event.target.value); setPlan(undefined); setError(''); }} /></label>
        {plan && replacement && revealHidden(replacement) !== replacement && <p>Replace with <bdi>{revealHidden(replacement)}</bdi></p>}
        {error && <p role="alert">{error}</p>}
        {plan && selected && <>
          <p ref={summary} tabIndex={-1} aria-live="polite">{replacement ? 'Replace ' : 'Delete '}{count} {count === 1 ? 'match' : 'matches'} across {selected.length} {selected.length === 1 ? 'section' : 'sections'}?</p>
          <ul className="replacement-list">{plan.map(item => {
            const { before, after, count, included } = item;
            const toggle = (hit?: Match) => {
              const skipped = new Set(hit ? item.skipped : []);
              if (hit && !skipped.delete(hit)) skipped.add(hit);
              try {
                const next = prepareSection(before, item.titles, item.passages, replacement, place, skipped);
                setPlan(plan.map(entry => entry === item ? next : entry));
                setError('');
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : 'Unable to update this match.');
              }
            };
            return <li key={before.id}>
              <label>
                <input type="checkbox" checked={included && count > 0} aria-label={'Include ' + revealHidden(before.title)}
                  onChange={() => {
                    if (!count) toggle();
                    else setPlan(plan.map(entry => entry === item ? { ...item, included: !included } : entry));
                  }} />
                <span>{revealHidden(before.title) || 'Untitled section'}{included && after.title !== before.title && <> &rarr; {revealHidden(after.title)}</>} ({included ? count : 0} of {item.titles.length + item.passages.length})</span>
              </label>
              {!!item.titles.length && item.titles.length + item.passages.length > 1 &&
                <PassagePreview section={item} title toggle={toggle} />}
              {!!item.passages.length && <PassagePreview section={item} toggle={toggle} />}
            </li>;
          })}</ul>
          {invalidTitle && <p role="alert">Exclude &ldquo;{revealHidden(invalidTitle.before.title)}&rdquo; or change the replacement to keep its title between 1 and 512 characters.</p>}
          <p>Undo replacements restores all affected sections. The toolbar’s Undo changes only the current section’s text and ends batch undo.</p>
        </>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          {plan
            ? <button className="primary" type="button" disabled={!count || !!invalidTitle} onClick={confirmReplacement}>{action}</button>
            : <button className="primary" type="submit">{action}</button>}
        </div>
      </form>
    </dialog>
  </div>;
}
