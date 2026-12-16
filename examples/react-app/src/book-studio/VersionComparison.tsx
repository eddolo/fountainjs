import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeJSON } from 'fountainjs-editor';
import { applyWords, wordEdits } from './recover-words';
import type { VersionChange } from 'fountainjs-editor/versions';
import { bookContents, contentsDestinations, type BookContentsEntry } from './book-contents';
import { chapterComparison, type BlockChoice, contentsComparison, recoverVersion, recoveryGroups, savedSectionOrder } from './recover-version';
import { inReadingOrder, isBookCover, schema, type Book, type BookSection } from './project';

// Separately imported editions have unrelated section IDs. Only pair a
// nonempty title when it occurs exactly once on each side, and never
// supersede an ID shared by both books. This map is display-only.
function editionMatches(previous: BookSection[], next: BookSection[]) {
  function index(sections: BookSection[]) {
    const titles = new Map<string, string | null>();
    for (const section of sections) {
      const title = section.title.trim();
      if (!title) continue;
      const key = JSON.stringify([section.kind, !!section.titlePage, title]);
      titles.set(key, titles.has(key) ? null : section.id);
    }
    return titles;
  }
  const oldIds = new Set(previous.map(section => section.id));
  const newIds = new Set(next.map(section => section.id));
  const matches = new Map<string, string>();
  const current = index(next);
  for (const [title, old] of index(previous)) {
    const now = current.get(title);
    if (old && now && !newIds.has(old) && !oldIds.has(now)) matches.set(old, now);
  }
  return matches;
}

function sectionExcerpt(section: BookSection) {
  let text = '';
  function visit(node: NodeJSON) {
    if (node.text) text += node.text.slice(0, 80);
    for (const child of node.content ?? []) {
      if (text.length >= 80) break;
      visit(child);
    }
  }
  for (const block of section.body.content ?? []) {
    visit(block);
    if (text.trim() && text.trim() !== section.title) break;
    text = '';
  }
  return Array.from(text.trim()).slice(0, 64).join('');
}

function sectionChanges(saved: Book, current: Book, edition: boolean, pairs: ReadonlyMap<string, string | null>) {
  const groups = edition ? undefined : recoveryGroups(current, saved);
  const previous = inReadingOrder(saved);
  const next = inReadingOrder(current);
  const matches = edition ? editionMatches(previous, next) : undefined;
  const manual = new Set<string>();
  if (matches && pairs.size) {
    const oldIds = new Set(previous.map(section => section.id));
    const newIds = new Set(next.map(section => section.id));
    // An explicit unpair (null) or replacement takes precedence over a
    // title guess. Shared IDs never enter the title map.
    for (const [old, now] of matches) if (pairs.has(now)) matches.delete(old);
    const matched = new Set(matches.values());
    for (const [now, old] of pairs) {
      if (old === null || !oldIds.has(old) || !newIds.has(now) || oldIds.has(now) || newIds.has(old)
        || matches.has(old) || matched.has(now)) continue;
      matches.set(old, now);
      manual.add(now);
    }
  }
  const before = new Map(previous.map((section, index) => [matches?.get(section.id) ?? section.id, { section, index }]));
  const after = new Map(next.map((section, index) => [section.id, { section, index }]));
  return [...new Set([...after.keys(), ...before.keys()])].flatMap(id => {
    const old = before.get(id), now = after.get(id);
    const changes: string[] = [];
    if (!old) changes.push('Added');
    else if (!now) changes.push('Removed');
    else {
      const a = old.section, b = now.section;
      if (a.title !== b.title) changes.push('Previously “' + a.title + '”');
      if (a.kind !== b.kind) {
        const names = { front: 'Front matter', chapter: 'Chapter', back: 'Back matter' };
        changes.push(names[a.kind] + ' \u2192 ' + names[b.kind]);
      }
      if (a.listHeadings !== b.listHeadings)
        changes.push(b.listHeadings ? 'Subheadings added to contents' : 'Subheadings removed from contents');
      if (a.language !== b.language || a.direction !== b.direction
        || a.titlePage !== b.titlePage || a.omitTitle !== b.omitTitle || a.titleFromHeading !== b.titleFromHeading)
        changes.push('Section settings changed');
      if (a.contentsLabel !== b.contentsLabel || a.omitFromContents !== b.omitFromContents) changes.push('Contents changed');
    }
    const related = groups?.get(id);
    const group = related && (related.earlier.length > 1 || related.current.length > 1 ||
      related.current[0] && related.current[0].id !== related.earlier[0]?.id) ? related : undefined;
    if (group && group.earlier.length) {
      changes.push('Split or merged');
    }
    const selectable = !!old && changes.length > 0;
    if (old && now && old.index !== now.index) changes.unshift('Position ' + (old.index + 1) + ' \u2192 ' + (now.index + 1));
    const edited = !!old && !!now && JSON.stringify(old.section.body) !== JSON.stringify(now.section.body);
    if (edited) changes.push('Edited');
    const recoverable = (selectable || edited) && (!group || group.earlier[0]?.id === id);
    const paired = manual.has(id);
    const byTitle = !!old && !paired && matches?.get(old.section.id) === id;
    if (paired && !changes.length) changes.push('No section changes');
    return changes.length ? [{ id, changes, edited, recoverable, group, independent: !related, paired, byTitle,
      old: old?.section, now: now?.section, previousIndex: old?.index, currentIndex: now?.index }] : [];
  });
}

const attributeNames = new Map([
  ['href', 'Link destination'], ['title', 'Title'], ['alt', 'Alternative text'], ['src', 'Image source'],
  ['align', 'Alignment'], ['caption', 'Caption'], ['captionAlign', 'Caption alignment'],
  ['width', 'Width'], ['height', 'Height'], ['target', 'Open in'], ['color', 'Color'],
]);

function displayValue(value: unknown) {
  if (value === undefined || value === null || value === '') return '(empty)';
  if (typeof value !== 'string') return JSON.stringify(value);
  // Never load an external resource or print a full encoded attachment in a diff.
  if (/^data:/i.test(value)) return '(embedded file)';
  return value;
}

// Resolve each outline against its own manuscript. Bookmark strings can
// be reused across editions even when the chapter order has changed.
function importedOutline(book: Book) {
  const outline = bookContents(book);
  if (!outline) return;
  const sections = inReadingOrder(book);
  const destinations = contentsDestinations(sections, true);
  interface Row { label: string; destination?: string; children: Row[] }
  const row = (entry: BookContentsEntry): Row => {
    const index = outline.indexOf(entry);
    const title = entry.target ? destinations.get(entry.target) : sections[index]?.title;
    const destination = entry.target || entry.sectionIndex !== undefined
      ? (index + 1) + '. ' + (title || 'Untitled section') : undefined;
    return { label: entry.label, destination, children: entry.children.map(row) };
  };
  return { title: outline.title, entries: outline.completeEntries.map(row) };
}

type Outline = ReturnType<typeof importedOutline>;

function ContentsOutline({ outline, label }: { outline: Outline; label: string }) {
  function list(entries: NonNullable<Outline>['entries']) {
    return <ol>{entries.map((entry, index) => <li key={index}>
      <bdi>{entry.label}</bdi>
      {entry.destination && <div className="contents-destination">→ <bdi>{entry.destination}</bdi></div>}
      {!!entry.children.length && list(entry.children)}
    </li>)}</ol>;
  }
  return <figure aria-label={label}>
    <figcaption>{label}</figcaption>
    {outline ? <><bdi>{outline.title}</bdi>{list(outline.entries)}</> : <span>No linked outline</span>}
  </figure>;
}

function Artwork({ source, label, alt }: { source: unknown; label: string; alt?: unknown }) {
  const embedded = useMemo(() => isBookCover(source), [source]);
  const [failed, setFailed] = useState<unknown>();
  return <figure>
    <figcaption>{label}</figcaption>
    {embedded && typeof source === 'string' && failed !== source
      ? <img loading="lazy" src={source} alt={typeof alt === 'string' && alt ? alt : label} onError={() => setFailed(source)} />
      : !source ? <span>None</span>
      : typeof source === 'string' && !/^data:/i.test(source) ? <bdi>{source}</bdi>
      : <span>Embedded image preview unavailable</span>}
  </figure>;
}

function Illustrations({ before, after }: { before?: VersionChange['beforeAttributes']; after?: VersionChange['afterAttributes'] }) {
  return <div className="artwork-comparison">
    <Artwork source={before?.src} label="Saved illustration" alt={before?.alt} />
    <Artwork source={after?.src} label="Current illustration" alt={after?.alt} />
  </div>;
}

function isIllustration(type?: string) {
  return type === 'image_super' || type === 'inline_image';
}

function attributeEdits(before: VersionChange['beforeAttributes'], after: VersionChange['afterAttributes'], illustration = false) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].map(key => {
    const old = before?.[key], next = after?.[key];
    if (old === next || JSON.stringify(old) === JSON.stringify(next)) return null;
    if (illustration && key === 'src') return <Illustrations key={key} before={before} after={after} />;
    const label = attributeNames.get(key) ?? key;
    const from = displayValue(old), to = displayValue(next);
    return <div key={key}><strong>{label}</strong>{' '}
      {from === to ? 'changed' : <><del><bdi>{from}</bdi></del>{' '}<ins><bdi>{to}</bdi></ins></>}
    </div>;
  });
}

function describe(change: VersionChange, saved: BookSection) {
  if (change.kind === 'marks-changed') {
    const names = (marks: VersionChange['beforeMarks']) => marks?.map(mark => mark.type).join(', ') || 'plain text';
    const before = names(change.beforeMarks), after = names(change.afterMarks);
    const old = change.beforeMarks ?? [], next = change.afterMarks ?? [];
    const types = new Set([...old, ...next].map(mark => mark.type));
    return <>
      {before === after ? 'Updated ' + after : before + ' \u2192 ' + after}
      {change.nodeType === 'inline_image' && ' on inline image'}
      {[...types].map(type => <div key={type}>{attributeEdits(
        old.find(mark => mark.type === type)?.attrs, next.find(mark => mark.type === type)?.attrs,
      )}</div>)}
    </>;
  }
  if (change.kind === 'attributes-changed') return <>
    Updated {change.nodeType === 'image_super' ? 'image' : change.nodeType.replaceAll('_', ' ')} settings
    {attributeEdits(change.beforeAttributes, change.afterAttributes, isIllustration(change.nodeType))}
  </>;
  let removed = change.beforeText ?? (change.beforeNode && schema.nodeFromJSON(change.beforeNode).textContent);
  let added = change.afterText ?? (change.afterNode && schema.nodeFromJSON(change.afterNode).textContent);
  const original = change.beforeFrom === undefined ? undefined : change.beforePath?.reduce((node, index) => node.content![index], saved.body).text;
  let prefix = original?.slice(0, change.beforeFrom) ?? '';
  let suffix = original?.slice(change.beforeTo) ?? '';
  // The engine stores minimal character ranges. Include the shared ends
  // of a changed word for reading only, without changing recovery offsets.
  if (original && removed && added && /^[\p{L}\p{N}\p{M}]+$/u.test(removed) && /^[\p{L}\p{N}\p{M}]+$/u.test(added)) {
    const left = /[\p{L}\p{N}\p{M}]+$/u.exec(prefix.slice(-81))?.[0] ?? '';
    const right = /^[\p{L}\p{N}\p{M}]+/u.exec(suffix.slice(0, 81))?.[0] ?? '';
    if (left.length + right.length <= 80) {
      prefix = prefix.slice(0, prefix.length - left.length);
      suffix = suffix.slice(right.length);
      removed = left + removed + right;
      added = left + added + right;
    }
  }
  return <>
    {change.kind.startsWith('node-') && <span>{change.nodeType} {change.kind.slice(5)} </span>}
    {(isIllustration(change.beforeNode?.type) || isIllustration(change.afterNode?.type)) && <Illustrations
      before={isIllustration(change.beforeNode?.type) ? change.beforeNode?.attrs : undefined}
      after={isIllustration(change.afterNode?.type) ? change.afterNode?.attrs : undefined} />}
    {prefix.length > 80 ? '\u2026' + prefix.slice(-80).replace(/^[\uDC00-\uDFFF]/u, '') : prefix}
    {removed && <del>{removed}</del>}{removed && added ? ' ' : null}{added && <ins>{added}</ins>}
    {suffix.length > 80 ? suffix.slice(0, 80).replace(/[\uD800-\uDBFF]$/u, '') + '\u2026' : suffix}
  </>;
}

function visibleWording(value: string) {
  if (value.trim()) return value;
  return Array.from(value, char => {
    if (char === ' ') return 'space';
    if (char === '\t') return 'tab';
    if (char === '\n') return 'line break';
    if (char === '\u00a0') return 'nonbreaking space';
    return 'U+' + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
  }).join(' · ');
}

function WordChoices({ saved, current, selected, change }: {
  saved: NodeJSON; current: NodeJSON; selected?: ReadonlySet<number>; change: (words: Set<number>) => void;
}) {
  const edits = useMemo(() => wordEdits(saved, current), [saved, current]);
  // Reopen existing choices when Show edits mounts the list. After that,
  // leave disclosure to the reader, including when clearing the last choice.
  const initiallyOpen = useRef(Boolean(selected?.size));
  if (edits.length < 2) return null;
  return <>
    <details className="word-choices" open={initiallyOpen.current}>
      <summary>Choose wording ({edits.length} changes)</summary>
      <p>Select the changes to take from the saved text. The rest stays as written in your draft.</p>
      {edits.map(({ saved, current }, index) => <label key={index} className="recover-selection">
        <input type="checkbox" checked={selected?.has(index) ?? false} onChange={event => {
          const next = new Set(selected);
          if (event.target.checked) next.add(index);
          else next.delete(index);
          change(next);
        }} />
        <span>{!saved ? <>Remove <bdi>{visibleWording(current)}</bdi></> :
          <>{current ? <>Replace <bdi>{visibleWording(current)}</bdi> with </> : 'Insert '}saved <bdi>{visibleWording(saved)}</bdi></>}</span>
      </label>)}
    </details>
    {selected && <div className="block-result">
      <strong>In the copy</strong>{' '}
      <bdi dir="auto">{schema.nodeFromJSON(applyWords(current, edits, selected)).textContent || 'Empty paragraph'}</bdi>
    </div>}
  </>;
}

function ChapterEdits({ saved, current, choice, choose }: {
  saved: BookSection; current: BookSection; choice?: BlockChoice; choose?: (choice: BlockChoice) => void;
}) {
  const [limit, setLimit] = useState(30);
  const comparison = useMemo(() => {
    try { return chapterComparison(saved, current); }
    catch { return undefined; }
  }, [saved, current]);
  if (!comparison) return <p>Detailed comparison unavailable. Open a copy to inspect this section.</p>;
  const rows = comparison.rows.flatMap((row, index) => row.edits.length ? [{ ...row, index }] : []);
  if (!rows.length && !comparison.root.length) return <p>Only the stored representation changed.</p>;
  return <>
    {comparison.root.map(change => <div key={change.id}>{describe(change, saved)}</div>)}
    <ol className={choose ? 'recovery-choices' : undefined} role="list">{rows.slice(0, limit).map(({ index, before, after, edits }) => {
      const type = before === undefined ? current.body.content![after!].type : saved.body.content![before].type;
      const name = type.replaceAll('_', ' ');
      const wording = choice?.words?.get(index);
      const whole = choice?.indices.has(index) && !wording;
      const pick = (checked: boolean, parts?: ReadonlySet<number>) => {
        const indices = new Set(choice?.indices), words = new Map(choice?.words);
        if (checked) indices.add(index);
        else indices.delete(index);
        if (parts?.size) words.set(index, parts);
        else words.delete(index);
        choose?.({ saved, current, indices, words });
      };
      return <li key={index}>
        {choose && <label className="recover-selection">
          <input type="checkbox" checked={!!whole}
            ref={input => { if (input) input.indeterminate = !!wording?.size; }}
            onChange={event => pick(event.target.checked)} />
          {before === undefined ? 'Remove current ' + name + ' ' + (after! + 1) + ' in the copy'
            : (after === undefined ? 'Bring back saved ' : 'Use saved ') + name + ' ' + (before + 1)}
        </label>}
        {edits.map(change => <div key={change.id}>{describe(change, saved)}</div>)}
        {choose && !whole && before !== undefined && after !== undefined &&
          <WordChoices saved={saved.body.content![before]} current={current.body.content![after]}
            selected={wording} change={parts => pick(parts.size > 0, parts)} />}
        {whole && <div className="block-result">
          <strong>In the copy</strong>{' '}
          {before === undefined ? 'Block removed' : <bdi dir="auto">
            {schema.nodeFromJSON(saved.body.content![before]).textContent || 'Saved ' + name}
          </bdi>}
        </div>}
      </li>;
    })}</ol>
    {rows.length > limit && <button onClick={() => setLimit(limit + 30)}>Show more edits</button>}
  </>;
}

export function VersionComparison({ saved, current, label, close, open, recoverySourceId, edition }: {
  edition?: { saved: string; current: string };
  recoverySourceId?: string;
  saved: Book; current: Book; label: string; close: () => void; open?: (copy: Book) => void;
}) {
  const [selected, setSelected] = useState(new Set<string>());
  const [blocks, setBlocks] = useState(new Map<string, BlockChoice>());
  const [restoreOrder, setRestoreOrder] = useState(false);
  const canRecover = !!open;
  const orderChanged = useMemo(() => canRecover && !!savedSectionOrder(current, saved), [current, saved, canRecover]);
  const [restoreCover, setRestoreCover] = useState(false);
  const coverChanged = saved.coverImage !== current.coverImage;
  const [labels, setLabels] = useState(new Set<string>());
  const contents = useMemo(() => current.contents === saved.contents ? undefined : contentsComparison(current, saved), [current, saved]);
  const [showOutlines, setShowOutlines] = useState(false);
  const outlines = useMemo(() => {
    if (!saved.contents && !current.contents) return;
    const before = importedOutline(saved), after = importedOutline(current);
    if (JSON.stringify(before) !== JSON.stringify(after)) return { before, after };
  }, [saved, current]);
  const destinations = useMemo(() => contents?.changes.length ? contentsDestinations(current.sections) : undefined, [contents, current.sections]);
  const count = [...blocks.values()].reduce((sum, choice) => sum + choice.indices.size, selected.size) + Number(orderChanged && restoreOrder) + Number(coverChanged && restoreCover) + labels.size;
  const [problem, setProblem] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState<string>();
  useEffect(() => { dialog.current?.showModal(); }, []);
  const comparingEditions = !!edition;
  const [pairs, setPairs] = useState(new Map<string, string | null>());
  const [pairing, setPairing] = useState<string>();
  const sections = useMemo(() => sectionChanges(saved, current, comparingEditions, pairs), [saved, current, comparingEditions, pairs]);
  const unmatched = comparingEditions ? sections.filter(section => !section.now) : [];
  const fields = (['title', 'author', 'additionalAuthors', 'language', 'description'] as const).filter(key => saved[key] !== current[key]);
  const settings = [
    ['Contents', !outlines && !contents && JSON.stringify(saved.contents) !== JSON.stringify(current.contents)],
    ['Contents heading', (saved.contentsHeading?.trim() || 'Contents') !== (current.contentsHeading?.trim() || 'Contents')],
    ['EPUB page direction', (saved.pageProgression ?? 'default') !== (current.pageProgression ?? 'default')],
    ['EPUB page references', saved.hideEbookPageNumbers !== current.hideEbookPageNumbers],
    ['EPUB publishers', JSON.stringify(saved.publishers ?? []) !== JSON.stringify(current.publishers ?? [])],
    ['EPUB rights notices', JSON.stringify(saved.rights ?? []) !== JSON.stringify(current.rights ?? [])],
    ['EPUB contributors', JSON.stringify(saved.epubContributors) !== JSON.stringify(current.epubContributors)],
    ['Print settings', (['printSize', 'printScope', 'omitPrintContents', 'wordPaper', 'customPaper', 'pageNumbering', 'runningHeaders'] as const)
      .some(key => JSON.stringify(saved[key]) !== JSON.stringify(current[key]))],
  ] as const;
  return <dialog ref={dialog} className="paper-settings-dialog version-comparison" aria-label="Compare manuscript" onClose={close}
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
    <div className="row"><h2>{edition ? 'Compare manuscripts' : recoverySourceId ? <>Combine drafts · {label}</> : open ? <>Changes since “{label}”</> : <>Compare drafts · {label}</>}</h2>
      <button onClick={() => dialog.current?.close()}>Close comparison</button></div>
    {edition ? <>
      <p><span className="compare-source">Saved · <bdi>{edition.saved}</bdi></span>{' '}
        <span className="compare-copy">Current · <bdi>{edition.current}</bdi></span></p>
      <p className="paper-settings-note">Read-only comparison with the Library copy saved {label}.
        Sections match by shared ID or unique title within the same group. Unpair a title match to compare different sections. Matches reset when you close this window.</p>
    </> : recoverySourceId ? <p><span className="compare-source">Original saved draft</span>{' '}
      <span className="compare-copy">Recovery copy</span></p> : <p>
      <del>{open ? 'Saved version' : 'Saved in this browser'}</del>{' '}
      <ins>{open ? 'Current draft' : 'Unsaved edits in this tab'}</ins></p>}
    {fields.map(key => <p key={key}><strong>{key === 'additionalAuthors' ? 'Additional authors' : key[0].toUpperCase() + key.slice(1)}</strong>{' '}
      <del>{saved[key] || '(empty)'}</del> <ins>{current[key] || '(empty)'}</ins></p>)}
    {coverChanged && <div className="artwork-comparison">
      <Artwork source={saved.coverImage} label="Saved cover" />
      <Artwork source={current.coverImage} label="Current cover" />
    </div>}
    {settings.map(([name, changed]) => changed && <p key={name}>{name} changed</p>)}
    {outlines && <details className="outline-comparison" onToggle={event => setShowOutlines(event.currentTarget.open)}>
      <summary>Compare contents and destinations</summary>
      {showOutlines && <div className="artwork-comparison">
        <ContentsOutline outline={outlines.before} label="Saved outline" />
        <ContentsOutline outline={outlines.after} label="Current outline" />
      </div>}
    </details>}
    {!!contents?.changes.length && <fieldset className="recover-contents">
      <legend>{open ? 'Restore saved contents labels' : 'Contents labels'}</legend>
      {open && <p>Labels that follow chapter titles will use the chapter titles in the recovered copy.</p>}
      {contents.changes.map(({ key, name, target, previous, current }) => <label className="recover-selection" key={key}>
        {open && <input type="checkbox" checked={labels.has(key)} onChange={event => {
          const next = new Set(labels);
          if (event.target.checked) next.add(key);
          else next.delete(key);
          setLabels(next);
          setProblem('');
        }} />}
        <span><strong>{name}</strong>{' '}<del><bdi>{previous}</bdi></del>{' '}<ins><bdi>{current}</bdi></ins>
          {target && <span className="contents-destination"> {'\u2192'} <bdi>{destinations?.get(target) || 'Destination unavailable'}</bdi></span>}
        </span>
      </label>)}
    </fieldset>}
    {!sections.length && <p>No section changes.</p>}
    {open && (orderChanged || coverChanged || !!contents?.changes.length || sections.some(section => section.recoverable)) && <div className="recover-version">
      <p>{recoverySourceId
        ? 'Start with your recovery copy. Choose a whole section or use Show edits to select individual blocks. Both drafts stay in Library.'
        : 'Restore whole sections or use Show edits to select blocks. The new copy keeps your other edits.'}</p>
      {orderChanged && <label className="recover-selection">
        <input type="checkbox" checked={restoreOrder} onChange={event => {
          setRestoreOrder(event.target.checked);
          setProblem('');
        }} />
        <span>Restore saved reading order
          <span className="contents-destination">Reorder sections within their groups. New, regrouped, split and merged sections stay in place.</span>
        </span>
      </label>}
      {coverChanged && <label className="recover-selection">
        <input type="checkbox" checked={restoreCover} onChange={event => {
          setRestoreCover(event.target.checked);
          setProblem('');
        }} />
        {saved.coverImage ? 'Restore saved cover' : 'Remove cover in the copy'}
      </label>}
      <button className="primary" disabled={!count} onClick={() => {
        try {
          open(recoverVersion(current, saved, selected, {
            blocks, recoverySourceId, cover: coverChanged && restoreCover, order: orderChanged && restoreOrder, labels,
          }));
        }
        catch (error) { setProblem(error instanceof Error ? error.message : 'Could not restore these sections.'); }
      }}>{recoverySourceId ? 'Open combined copy' : 'Open recovered copy'} ({count})</button>
      {problem && <p role="alert">{problem}</p>}
    </div>}
    {sections.map(({ id, changes, edited, old, now, recoverable, group, independent, paired, byTitle, previousIndex, currentIndex }) => <section key={id}>
      <h3>{edition && (!old || !now || paired) && ((currentIndex ?? previousIndex!) + 1) + '. '}
        <bdi>{(now ?? old)!.title || 'Untitled section'}</bdi></h3>
      {edition && (!old || !now) && <p className="paper-settings-note"><bdi>{sectionExcerpt((now ?? old)!)}</bdi></p>}
      <p>{changes.join(' \u00b7 ')}</p>
      {edition && now && (paired || byTitle || (!old && unmatched.length > 0)) && <div className="edition-pair">
        {byTitle && <span>Matched by title with saved section {previousIndex! + 1}</span>}
        {paired && <span>Matched with saved section {previousIndex! + 1}</span>}
        <button type="button" aria-expanded={paired || byTitle ? undefined : pairing === id} onClick={() => {
          if (paired || byTitle) {
            setPairs(new Map(pairs).set(id, null));
            if (expanded === id) setExpanded(undefined);
          }
          setPairing(!paired && !byTitle && pairing !== id ? id : undefined);
        }}>{paired || byTitle ? 'Unpair' : pairing === id ? 'Cancel match' : 'Match saved section'}</button>
        {pairing === id && !paired && <label>Saved section
          <select defaultValue="" onChange={event => {
            const choice = event.currentTarget.value;
            if (!choice) return;
            event.currentTarget.closest('.edition-pair')?.querySelector('button')?.focus();
            setPairs(new Map(pairs).set(id, choice));
            setPairing(undefined);
            setExpanded(id);
          }}>
            <option disabled value="">Choose a section to compare</option>
            {unmatched.map(item => <option value={item.id} key={item.id}>
              {item.previousIndex! + 1}. {item.old!.title || 'Untitled section'} · {sectionExcerpt(item.old!)}
            </option>)}
          </select>
        </label>}
      </div>}
      {open && recoverable && old && <label className="recover-selection">
        <input ref={input => { if (input) input.indeterminate = blocks.has(id); }}
          type="checkbox" checked={selected.has(id)} onChange={event => {
          const next = new Set(selected);
          for (const section of group?.earlier ?? [old]) {
            if (event.target.checked) next.add(section.id);
            else next.delete(section.id);
          }
          if (event.target.checked && blocks.has(id)) {
            const remaining = new Map(blocks);
            remaining.delete(id);
            setBlocks(remaining);
          }
          setSelected(next);
          setProblem('');
        }} />
        {group
          ? <span>Restore {group.earlier.map(item => item.title || 'Untitled section').join(' + ')}{group.earlier.length > 1 && ' together'}.
            {group.current.length > 0 && <> This replaces <strong>{group.current.map(item => item.title || 'Untitled section').join(' + ')}</strong> in the copy.</>}</span>
          : <span>Restore saved section <bdi>{old.title || 'Untitled section'}</bdi></span>}
      </label>}
      {edited && old && now && <>
        <button aria-expanded={expanded === id} onClick={() => setExpanded(expanded === id ? undefined : id)}>
          {expanded === id ? 'Hide edits' : 'Show edits'}
        </button>
        {blocks.has(id) && <p>{blocks.get(id)!.indices.size} selected in this section</p>}
        {expanded === id && <ChapterEdits saved={old} current={now} choice={blocks.get(id)}
          choose={open && independent && !selected.has(id) ? choice => {
            const next = new Map(blocks);
            if (choice.indices.size) next.set(id, choice);
            else next.delete(id);
            setBlocks(next);
            setProblem('');
          } : undefined} />}
      </>}
    </section>)}
  </dialog>;
}
