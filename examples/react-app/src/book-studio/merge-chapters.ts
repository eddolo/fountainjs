import { chapterDestinations, withBookmark } from './chapter-links';
import { linkedContents } from './book-contents';
import { distinctPublicationFootnotes } from './publication-footnotes';
import { inReadingOrder, schema, usesBodyHeading, type Book, type BookSection } from './project';

export function hasSeparateTitle(section: BookSection) {
  return !!section.title.trim() && !section.omitTitle && !usesBodyHeading(section);
}

export function mergeChapters(book: Book, id: string, keepTitle: boolean) {
  const sections = inReadingOrder(book);
  const index = sections.findIndex(item => item.id === id);
  const first = sections[index - 1], second = sections[index];
  if (first?.kind !== 'chapter' || second?.kind !== 'chapter') throw Error('Choose two consecutive chapters.');
  if (first.language !== second.language || first.direction !== second.direction) {
    throw Error('Match the language and reading direction of both chapters before combining them.');
  }
  if (JSON.stringify(first.body.attrs ?? {}) !== JSON.stringify(second.body.attrs ?? {})) {
    throw Error('These chapters have different document settings. Keep them separate to preserve those settings.');
  }
  // Two Word imports can use the same local note number. Remap only the
  // appended chapter, reserving note IDs across the rest of the manuscript.
  const [, appended] = distinctPublicationFootnotes([first, second], sections);
  const content = [...(first.body.content ?? [])];
  const boundary = content.length;
  const tail = [...(appended.body.content ?? [])];
  if (keepTitle && hasSeparateTitle(second)) {
    tail.unshift({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: second.title }] });
  }
  // The second section no longer generates a destination at export time.
  // Keep its referenced opening in the manuscript at the join instead.
  const destination = chapterDestinations(book, true).get(second.id);
  const joined = second.contentsBookmark ? withBookmark(tail, second.contentsBookmark) : tail;
  const body = { ...first.body, content: content.concat(destination ? withBookmark(joined, destination) : joined) };
  schema.validate(schema.nodeFromJSON(body));
  const merged = { ...first, body };
  sections.splice(index - 1, 2, merged);
  // Once the second opening is internal, its renamed TOC label can no longer
  // be derived from a separate outline title.
  const contents = linkedContents({ ...book, sections: [second] });
  const result: Book = { ...book, sections, chapterLinks: [...(book.chapterLinks ?? []), [first.id, second.id]] };
  if (contents) result.contents = contents;
  return { result, boundary, recovery: { first, second, merged, contents: book.contents, chapterLinks: book.chapterLinks } };
}
