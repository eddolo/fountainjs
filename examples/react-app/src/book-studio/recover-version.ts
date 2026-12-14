import { compareVersionDocuments, versionContentFingerprint, type VersionChange } from 'fountainjs-editor/versions';
import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { applyWords, wordEdits } from './recover-words';
import { linkedContents } from './book-contents';
import { chapterFootnotes, distinctPublicationFootnotes } from './publication-footnotes';
import { inReadingOrder, readBook, schema, type Book, type BookSection } from './project';

function recoveredFootnotes(sections: BookSection[]) {
  const owners = new Set<string>(), repeated = new Set<string>();
  for (const section of sections) {
    for (const id of chapterFootnotes(section).definitions) {
      if (owners.has(id)) repeated.add(id);
      owners.add(id);
    }
  }
  if (!repeated.size) return sections;
  // Local references follow their own chapter's definition. A reference
  // outside those chapters cannot be assigned to either owner safely.
  for (const section of sections) {
    const { references, definitions } = chapterFootnotes(section);
    for (const id of references) if (repeated.has(id) && !definitions.has(id)) {
      throw Error('A footnote has more than one destination. Open the full saved version instead.');
    }
  }
  return distinctPublicationFootnotes(sections);
}

function checkReferences(book: Book) {
  const targets = new Set<string>();
  const links = new Set<string>();
  function visit(node: NodeJSON) {
    const id = node.attrs?.id;
    if ((node.type === 'html_anchor' || node.type === 'footnote_definition') && id) {
      const target = (node.type === 'html_anchor' ? '#' : 'note:') + id;
      if (targets.has(target)) throw Error('Two sections define the same bookmark or footnote. Open the full saved version instead.');
      targets.add(target);
    }
    if (node.type === 'footnote_reference') links.add('note:' + id);
    for (const mark of node.marks ?? []) {
      const href = mark.attrs?.href;
      if (mark.type === 'link' && typeof href === 'string' && href.startsWith('#') && href.length > 1) links.add(href);
    }
    node.content?.forEach(visit);
  }
  function contents(entry: EPUBContentsEntry) {
    if (entry.target) links.add('#' + entry.target);
    entry.children.forEach(contents);
  }
  book.sections.forEach(section => {
    if (section.contentsBookmark) visit({ type: 'html_anchor', attrs: { id: section.contentsBookmark } });
    visit(section.body);
  });
  book.contents?.entries.forEach(contents);
  for (const link of links) {
    if (!targets.has(link)) throw Error('A bookmark or footnote would have no destination. Include its section or open the full saved version.');
  }
}

// Only links created since the two drafts diverged matter. A split already
// present in both books must leave its chapters independently recoverable.
export function recoveryGroups(current: Book, saved: Book) {
  const before = saved.chapterLinks ?? [], after = current.chapterLinks ?? [];
  let common = 0;
  while (common < before.length && common < after.length &&
    before[common][0] === after[common][0] && before[common][1] === after[common][1]) common++;
  const links = new Map<string, Set<string>>();
  const connect = (a: string, b: string) => {
    const adjacent = links.get(a) ?? new Set<string>();
    adjacent.add(b);
    links.set(a, adjacent);
  };
  for (const [a, b] of [...before.slice(common), ...after.slice(common)]) {
    connect(a, b);
    connect(b, a);
  }
  const groups = new Map<string, { earlier: BookSection[]; current: BookSection[] }>();
  for (const id of links.keys()) {
    if (groups.has(id)) continue;
    const group = { earlier: [] as BookSection[], current: [] as BookSection[] };
    const queue = [id];
    while (queue.length) {
      const next = queue.pop()!;
      if (groups.has(next)) continue;
      groups.set(next, group);
      for (const related of links.get(next) ?? []) queue.push(related);
    }
  }
  for (const section of inReadingOrder(saved)) groups.get(section.id)?.earlier.push(section);
  for (const section of inReadingOrder(current)) groups.get(section.id)?.current.push(section);
  return groups;
}

// Match by the imported outline and bookmark, never by label. Publishers
// often repeat a label under different parts of a book.
export function contentsComparison(current: Book, saved: Book, selected: ReadonlySet<string> = new Set()) {
  if (!saved.contents || !current.contents) return;
  const before = linkedContents(saved)!, after = linkedContents(current)!;
  const changes: { key: string; name: string; target?: string; previous: string; current: string }[] = [];
  const heading = 'heading';
  if (before.title !== after.title) changes.push({ key: heading, name: 'Contents heading', previous: before.title, current: after.title });
  let compatible = true;
  function visit(old: readonly EPUBContentsEntry[], now: readonly EPUBContentsEntry[],
    oldLabels: readonly EPUBContentsEntry[], nowLabels: readonly EPUBContentsEntry[], prefix: string): readonly EPUBContentsEntry[] {
    if (old.length !== now.length) { compatible = false; return now; }
    return now.map((entry, index) => {
      const prior = old[index];
      if (prior.target !== entry.target) { compatible = false; return entry; }
      const key = prefix + (index + 1);
      // A chapter rename alone belongs in the chapter comparison. Restore
      // the original stored value so automatic title tracking survives.
      if (prior.label !== entry.label) changes.push({ key, target: entry.target, name: (entry.target ? 'Link ' : 'Group ') + key,
        previous: oldLabels[index].label, current: nowLabels[index].label });
      return { ...entry, label: selected.has(key) ? prior.label : entry.label,
        children: visit(prior.children, entry.children, oldLabels[index].children, nowLabels[index].children, key + '.') };
    });
  }
  const entries = visit(saved.contents.entries, current.contents.entries, before.entries, after.entries, '');
  if (!compatible) return;
  return { changes, contents: { title: selected.has(heading) ? before.title : after.title, entries } };
}

// Both lists are already grouped in reading order. Only permute slots
// shared by the same group in both drafts. Keep split/merge participants
// in place so restoring order alone cannot pull their text apart.
export function savedSectionOrder(current: Book, saved: Book) {
  const sections = inReadingOrder(current);
  const related = recoveryGroups(current, saved);
  const available = new Map(sections.filter(s => !s.titlePage && !related.has(s.id)).map(s => [s.id, s]));
  const ordered = new Map<string, BookSection>();
  for (const old of inReadingOrder(saved)) {
    const now = available.get(old.id);
    if (now && !old.titlePage && old.kind === now.kind) ordered.set(now.id, now);
  }
  const queue = ordered.values();
  const result = sections.map(section => ordered.has(section.id) ? queue.next().value! : section);
  return result.some((section, index) => section !== sections[index]) ? result : undefined;
}

export interface BlockChoice {
  saved: BookSection;
  current: BookSection;
  indices: ReadonlySet<number>;
  words?: ReadonlyMap<number, ReadonlySet<number>>;
}

// The version diff pairs children in order, reporting unpaired top-level
// nodes as insertions or deletions. Nested edits belong to their outer block.
export function chapterComparison(saved: BookSection, current: BookSection) {
  const endpoint = (section: BookSection, id: string) => ({
    id, label: section.title, contentFingerprint: versionContentFingerprint(section.body),
  });
  const changes = compareVersionDocuments(schema.nodeFromJSON(saved.body), schema.nodeFromJSON(current.body),
    endpoint(saved, 'saved'), endpoint(current, 'current')).changes;
  const removed = new Set<number>(), added = new Set<number>();
  for (const change of changes) {
    if (change.kind === 'node-deleted' && change.beforePath?.length === 1) removed.add(change.beforePath[0]);
    if (change.kind === 'node-inserted' && change.afterPath?.length === 1) added.add(change.afterPath[0]);
  }
  const before = saved.body.content ?? [], after = current.body.content ?? [];
  const rows: { before?: number; after?: number; edits: VersionChange[] }[] = [];
  const left: number[] = [], right: number[] = [];
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    const index = rows.length;
    if (removed.has(i)) {
      left[i] = index;
      rows.push({ before: i++, edits: [] });
    } else if (added.has(j)) {
      right[j] = index;
      rows.push({ after: j++, edits: [] });
    } else {
      if (i >= before.length || j >= after.length) throw Error('Cannot match these blocks.');
      left[i] = right[j] = index;
      rows.push({ before: i++, after: j++, edits: [] });
    }
  }
  const root: VersionChange[] = [];
  for (const change of changes) {
    const a = change.beforePath?.[0], b = change.afterPath?.[0];
    if (a !== undefined && b !== undefined && left[a] !== right[b]) throw Error('Cannot match these blocks.');
    const index = a !== undefined ? left[a] : b !== undefined ? right[b] : undefined;
    if (index === undefined) root.push(change);
    else rows[index].edits.push(change);
  }
  return { rows, root };
}

function combineBlocks(choice: BlockChoice) {
  const { saved, current, indices } = choice;
  const { rows } = chapterComparison(saved, current);
  const content: NodeJSON[] = [];
  let applied = 0;
  rows.forEach((row, index) => {
    const useSaved = indices.has(index);
    if (useSaved && row.edits.length) applied++;
    const words = choice.words?.get(index);
    if (useSaved && words) {
      if (row.before === undefined || row.after === undefined) throw Error('Choose a matching paragraph.');
      const before = saved.body.content![row.before], after = current.body.content![row.after];
      content.push(applyWords(after, wordEdits(before, after), words));
      return;
    }
    const block = useSaved ? row.before : row.after;
    if (block !== undefined) content.push((useSaved ? saved : current).body.content![block]);
  });
  if (!applied || applied !== indices.size) throw Error('Choose changed blocks from this section.');
  if (!content.length) throw Error('Keep at least one block in the section.');
  const result = { ...current, body: { ...current.body, content } };
  if (current.titleFromHeading) {
    if (content[0].type !== 'heading') throw Error('Keep the opening heading or restore the full section.');
    result.title = schema.nodeFromJSON(content[0]).textContent.trim();
  }
  return result;
}

export function recoverVersion(current: Book, saved: Book, selected: ReadonlySet<string>,
  { blocks = new Map<string, BlockChoice>(), recoverySourceId, cover = false, order = false, labels = new Set<string>() }: {
    blocks?: ReadonlyMap<string, BlockChoice>; recoverySourceId?: string; cover?: boolean; order?: boolean; labels?: ReadonlySet<string> } = {}): Book {
  // A conflict copy can restore from its linked local draft only. Publication
  // identity alone is shared by independent imports of the same project.
  const linked = recoverySourceId === saved.id && current.publicationId === (saved.publicationId ?? saved.id);
  if ((!linked && current.id !== saved.id) || (!selected.size && !blocks.size && !cover && !labels.size && !order)) throw Error('Choose saved content from this manuscript.');
  const draft = { ...current, id: crypto.randomUUID(), publicationId: current.publicationId ?? current.id };
  if (order) {
    const sections = savedSectionOrder(current, saved);
    if (!sections) throw Error('The shared sections are already in their saved order.');
    draft.sections = sections;
  }
  if (cover) {
    if (saved.coverImage === undefined) delete draft.coverImage;
    else draft.coverImage = saved.coverImage;
  }
  if (labels.size) {
    const result = contentsComparison(current, saved, labels);
    if (!result || result.changes.filter(change => labels.has(change.key)).length !== labels.size)
      throw Error('The contents entries no longer match. Open a full copy to review their destinations.');
    draft.contents = result.contents;
  }
  if (!selected.size && !blocks.size) {
    const copy = readBook(draft);
    if (labels.size) checkReferences(copy);
    return copy;
  }
  const earlier = inReadingOrder(saved);
  const restore = new Map(earlier.filter(section => selected.has(section.id)).map(section => [section.id, section]));
  if (restore.size !== selected.size) {
    throw Error('Select sections from a version of this manuscript.');
  }
  const groups = recoveryGroups(current, saved);
  if (blocks.size) {
    const originals = new Map(saved.sections.map(section => [section.id, section]));
    let applied = 0;
    draft.sections = draft.sections.map(section => {
      const choice = blocks.get(section.id);
      if (!choice) return section;
      if (selected.has(section.id) || groups.has(section.id) || section !== choice.current ||
          originals.get(section.id) !== choice.saved) throw Error('Review the changed section again before combining blocks.');
      applied++;
      return combineBlocks(choice);
    });
    if (applied !== blocks.size) throw Error('A selected section is missing.');
  }
  const superseded = new Set<string>();
  for (const group of new Set([...selected].map(id => groups.get(id)))) {
    if (!group) continue;
    if (group.earlier.some(section => !selected.has(section.id))) {
      throw Error('Restore related chapters together after a split or merge.');
    }
    for (const section of group.current) if (!selected.has(section.id)) superseded.add(section.id);
  }
  // Only surviving siblings in the same group can anchor a recovery.
  // A section returning from a different group needs its saved position too.
  const present = new Map(current.sections.filter(section => !superseded.has(section.id))
    .map(section => [section.id, section.kind]));
  const insertions = new Map<string, BookSection[]>();
  const pending: Record<BookSection['kind'], BookSection[]> = { front: [], chapter: [], back: [] };
  for (const section of earlier) {
    if (present.get(section.id) === section.kind) {
      insertions.set(section.id, pending[section.kind]);
      pending[section.kind] = [];
    } else if (selected.has(section.id)) pending[section.kind].push(section);
  }
  const sections = inReadingOrder(draft).filter(section =>
    present.has(section.id) && (restore.get(section.id)?.kind ?? section.kind) === section.kind).flatMap(section => [
    ...(insertions.get(section.id) ?? []), restore.get(section.id) ?? section,
  ]);
  sections.push(...pending.front, ...pending.chapter, ...pending.back);
  if (!sections.some(section => section.kind === 'chapter')) {
    throw Error('This would leave the book without a chapter. Select a saved chapter too or open the full saved version.');
  }
  const copy = readBook({ ...draft, sections: recoveredFootnotes(inReadingOrder({ ...current, sections })) });
  checkReferences(copy);
  return copy;
}
