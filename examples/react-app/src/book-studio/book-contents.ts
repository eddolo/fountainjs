import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { orderContentsByChapter } from '../../../../src/epub/contents-order';
import { inReadingOrder, type Book } from './project';

export interface BookContentsEntry extends EPUBContentsEntry {
  readonly sectionIndex?: number;
  readonly children: readonly BookContentsEntry[];
}

export function bookContents(book: Book) {
  if (!book.contents) return;
  const sections = inReadingOrder(book);
  const bookmarks = new Map<string, number>();
  const visit = (node: NodeJSON, index: number) => {
    const id = node.attrs?.id;
    if (node.type === 'html_anchor' && typeof id === 'string' && !bookmarks.has(id)) bookmarks.set(id, index);
    node.content?.forEach(child => visit(child, index));
  };
  sections.forEach((section, index) => visit(section.body, index));
  const covered = new Set<number>();
  const indexOf = (entry: BookContentsEntry): number => entry.sectionIndex ?? (
    entry.target !== undefined ? bookmarks.get(entry.target)! : indexOf(entry.children[0]!));
  const resolve = (entries: readonly EPUBContentsEntry[]): EPUBContentsEntry[] => entries.flatMap(entry => {
    const children = resolve(entry.children);
    const section = entry.target === undefined ? undefined : bookmarks.get(entry.target);
    if (section === undefined) return children.length ? [{ label: entry.label, children }] : [];
    covered.add(section);
    return [{ label: entry.label, target: entry.target, children }];
  });
  const { entries, hierarchyChanged } = orderContentsByChapter(resolve(book.contents.entries),
    entry => entry.target === undefined ? undefined : bookmarks.get(entry.target));
  if (!entries.length) return;
  const lastSection = (entry: BookContentsEntry): number =>
    entry.children.reduce((last, child) => Math.max(last, lastSection(child)), indexOf(entry));
  const missing = sections.flatMap((section, index): BookContentsEntry[] =>
    covered.has(index) ? [] : [{ label: section.title, sectionIndex: index, children: [] }]);
  let next = 0;
  const before = (index: number) => {
    const start = next;
    while (next < missing.length && indexOf(missing[next]) < index) next++;
    return missing.slice(start, next);
  };
  // A new section between a parent and a later child belongs inside that
  // branch. Taking it outside would put some of the chapter links out of order.
  const fill = (items: readonly BookContentsEntry[], end: number): BookContentsEntry[] => {
    const result: BookContentsEntry[] = [];
    for (const entry of items) {
      result.push(...before(indexOf(entry)));
      const limit = lastSection(entry);
      result.push({ ...entry, children: fill(entry.children, limit) });
    }
    result.push(...before(end));
    return result;
  };
  return { title: book.contents.title, entries, indexOf, hierarchyChanged, completeEntries: fill(entries, Infinity) };
}
