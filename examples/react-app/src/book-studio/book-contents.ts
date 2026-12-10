import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { inReadingOrder, type Book } from './project';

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
  const indexOf = (entry: EPUBContentsEntry): number =>
    entry.target !== undefined ? bookmarks.get(entry.target)! : indexOf(entry.children[0]!);
  const resolve = (entries: readonly EPUBContentsEntry[]): EPUBContentsEntry[] => entries.flatMap(entry => {
    const children = resolve(entry.children);
    const section = entry.target === undefined ? undefined : bookmarks.get(entry.target);
    if (section === undefined) return children.length ? [{ label: entry.label, children }] : [];
    covered.add(section);
    return [{ label: entry.label, target: entry.target, children }];
  }).sort((a, b) => indexOf(a) - indexOf(b));
  const entries = resolve(book.contents.entries);
  if (!entries.length) return;
  const added = sections.flatMap((section, index) => covered.has(index) ? [] : [{ index, label: section.title }]);
  return { title: book.contents.title, entries, indexOf, added };
}
