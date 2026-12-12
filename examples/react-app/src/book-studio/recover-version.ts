import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { chapterFootnotes, distinctPublicationFootnotes } from './publication-footnotes';
import { inReadingOrder, readBook, type Book, type BookSection } from './project';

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
  book.sections.forEach(section => visit(section.body));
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

export function recoverVersion(current: Book, saved: Book, selected: ReadonlySet<string>, { cover = false } = {}): Book {
  if (current.id !== saved.id || (!selected.size && !cover)) throw Error('Choose saved content from this manuscript.');
  const draft = { ...current, id: crypto.randomUUID(), publicationId: current.publicationId ?? current.id };
  if (cover) {
    if (saved.coverImage === undefined) delete draft.coverImage;
    else draft.coverImage = saved.coverImage;
  }
  // A cover-only recovery leaves the chapter order and references untouched.
  if (!selected.size) return readBook(draft);
  const earlier = inReadingOrder(saved);
  const restore = new Map(earlier.filter(section => selected.has(section.id)).map(section => [section.id, section]));
  if (restore.size !== selected.size) {
    throw Error('Select sections from a version of this manuscript.');
  }
  const groups = recoveryGroups(current, saved);
  const superseded = new Set<string>();
  for (const group of new Set([...selected].map(id => groups.get(id)))) {
    if (!group) continue;
    if (group.earlier.some(section => !selected.has(section.id))) {
      throw Error('Restore related chapters together after a split or merge.');
    }
    for (const section of group.current) if (!selected.has(section.id)) superseded.add(section.id);
  }
  // Keep existing chapters in their current order. Place a deleted section
  // before its next surviving sibling, or at the end of its group.
  const present = new Set(current.sections.map(section => section.id));
  const insertions = new Map<string, BookSection[]>();
  const pending: Record<BookSection['kind'], BookSection[]> = { front: [], chapter: [] };
  for (const section of earlier) {
    if (present.has(section.id)) {
      insertions.set(section.id, pending[section.kind]);
      pending[section.kind] = [];
    } else if (selected.has(section.id)) pending[section.kind].push(section);
  }
  const sections = inReadingOrder(current).filter(section => !superseded.has(section.id)).flatMap(section => [
    ...(insertions.get(section.id) ?? []), restore.get(section.id) ?? section,
  ]);
  sections.push(...pending.front, ...pending.chapter);
  const copy = readBook({ ...draft, sections: recoveredFootnotes(inReadingOrder({ ...current, sections })) });
  checkReferences(copy);
  return copy;
}
