import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { inReadingOrder, readBook, type Book, type BookSection } from './project';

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

export function recoverVersion(current: Book, saved: Book, selected: ReadonlySet<string>): Book {
  const earlier = inReadingOrder(saved);
  const restore = new Map(earlier.filter(section => selected.has(section.id)).map(section => [section.id, section]));
  if (current.id !== saved.id || !selected.size || restore.size !== selected.size) {
    throw Error('Select sections from a version of this manuscript.');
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
  const sections = inReadingOrder(current).flatMap(section => [
    ...(insertions.get(section.id) ?? []), restore.get(section.id) ?? section,
  ]);
  sections.push(...pending.front, ...pending.chapter);
  const copy = readBook({ ...current, id: crypto.randomUUID(), publicationId: current.publicationId ?? current.id,
    sections: inReadingOrder({ ...current, sections }) });
  checkReferences(copy);
  return copy;
}
