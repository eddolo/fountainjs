import { contentsLinkInventory } from './chapter-links';
import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { orderContentsByChapter } from '../../../../src/epub/contents-order';
import { hasVisibleText, inReadingOrder, schema, validateXMLDetails, type PublicationXML, type Book, type BookSection } from './project';

export interface BookContentsEntry extends EPUBContentsEntry {
  readonly sectionIndex?: number;
  readonly children: readonly BookContentsEntry[];
}

// The outline, repair dialog and publication must agree on the same
// destination. A repeated bookmark is ambiguous even within one chapter.
function uniqueContentsTargets<T>(sections: readonly BookSection[], value: (label: string, index: number) => T, showHeadings = false) {
  const targets = new Map<string, T>();
  const duplicates = new Set<string>();
  sections.forEach((section, index) => {
    const add = (id: string, label: string) => {
      if (targets.has(id)) duplicates.add(id);
      else targets.set(id, value(label, index));
    };
    const visit = (node: NodeJSON, label = section.title) => {
      if (node.type === 'html_anchor' && typeof node.attrs?.id === 'string') add(node.attrs.id, label);
      if (showHeadings && node.type === 'heading' && node !== section.body.content?.[0]
          && node.content?.some(child => child.type === 'html_anchor')) {
        const heading = schema.nodeFromJSON(node).textContent.trim();
        if (heading) label = section.title + ' / ' + heading;
      }
      node.content?.forEach(child => visit(child, label));
    };
    if (section.contentsBookmark) add(section.contentsBookmark, section.title);
    visit(section.body);
  });
  for (const id of duplicates) targets.delete(id);
  return targets;
}

export function contentsDestinations(sections: readonly BookSection[], showHeadings = false) {
  return uniqueContentsTargets(sections, label => label, showHeadings);
}

// Allocate only for the dialog. Persist selected openings on Save, leaving
// imported fragments and unresolved links reserved, even across deletion.
export function contentsChoices(book: Book, deleted?: BookSection) {
  const { used, duplicates, headings, existing: owners } = contentsLinkInventory(book, deleted);
  const reserve = (entry: EPUBContentsEntry) => {
    if (entry.target) used.add(entry.target);
    entry.children.forEach(reserve);
  };
  book.contents?.entries.forEach(reserve);
  let next = 999999;
  const openings = inReadingOrder(book).flatMap((section, index) => {
    const existing = openingBookmarks(section).find(key => !duplicates.has(key) && /^epub-bookmark-[1-9]\d{0,5}$/u.test(key));
    if (!existing && (section.titlePage || section.contentsBookmark)) return [];
    while (next && used.has('epub-bookmark-' + next)) next--;
    if (!existing && !next) return [];
    const id = existing ?? 'epub-bookmark-' + next--;
    return [{ id, section: section.id, heading: false, label: (index + 1) + '. ' + (section.title || 'Untitled') }];
  });
  const starts = new Set(openings.map(choice => choice.id));
  return openings.concat([...headings].flatMap(([id, { label }]) => starts.has(id) ? [] :
    [{ id, section: owners.get(id)!.id, heading: true, label }]));
}

export function missingContentsLinks(book: Book, removing?: string) {
  if (!book.contents) return [];
  const remaining = contentsDestinations(book.sections.filter(section => section.id !== removing));
  const removed = removing ? contentsDestinations(book.sections.filter(section => section.id === removing)) : undefined;
  const missing: string[] = [];
  const visit = (entry: EPUBContentsEntry) => {
    if (entry.target && !remaining.has(entry.target) && (!removed || removed.has(entry.target))) missing.push(entry.label);
    entry.children.forEach(visit);
  };
  book.contents.entries.forEach(visit);
  return missing;
}

export function openingBookmarks(section: BookSection) {
  const ids: string[] = section.contentsBookmark ? [section.contentsBookmark] : [];
  for (const child of section.body.content?.[0]?.content ?? []) {
    if (child.type !== 'html_anchor') break;
    if (typeof child.attrs?.id === 'string') ids.push(child.attrs.id);
  }
  return ids;
}

/** Older drafts retained the source EPUB but no original title. Only attach
 * the title when the chapter opening can be identified in both versions. */
export function restoreTitleLinks(book: Book, original: Book): Book {
  if (!original.contents || !book.contents) return book;
  const owners = (sections: BookSection[]) => {
    const result = new Map<string, BookSection | null>();
    for (const section of sections) {
      for (const id of openingBookmarks(section)) result.set(id, result.has(id) ? null : section);
    }
    return result;
  };
  const source = owners(original.sections), saved = owners(book.sections);
  const sections = book.sections.map(section => {
    const candidates = new Set(openingBookmarks(section).map(id => saved.get(id) === section ? source.get(id) : null));
    if (candidates.size !== 1) return section;
    const [match] = candidates;
    return match?.importedTitle ? { ...section, importedTitle: match.importedTitle } : section;
  });
  return { ...book, sections };
}

/** Only chapter-opening bookmarks whose labels followed the imported title
 * track renames. Publishers often shorten labels or add separate subheadings. */
export function linkedContents(book: Book) {
  if (!book.contents) return;
  const renames = new Map<string, { before: string; after: string }>();
  for (const section of book.sections) {
    // The navigation reader collapses whitespace. Keep indentation and typed
    // spaces in the actual heading, but compare its displayed label.
    const label = (value: string) => section.titleFromHeading ? value.replace(/ {2,}/gu, ' ') : value;
    const before = section.importedTitle && label(section.importedTitle), after = label(section.title.trim());
    if (!before || !after || before === after || after.length > 512) continue;
    for (const id of openingBookmarks(section)) renames.set(id, { before, after });
  }
  if (!renames.size) return book.contents;
  const update = (entry: EPUBContentsEntry): EPUBContentsEntry => {
    const rename = entry.target && renames.get(entry.target);
    const label = rename && entry.label === rename.before ? rename.after : entry.label;
    return { ...entry, label, children: entry.children.map(update) };
  };
  return { ...book.contents, entries: book.contents.entries.map(update) };
}

export class ContentsLabelError extends Error {
  constructor(readonly key: string, readonly offset?: number, character?: string) {
    const label = key === 'heading' ? 'contents heading' : 'label for entry ' + key;
    super(character ? 'Replace or delete U+' + character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
      + ' in the ' + label + '.' : 'Enter visible text for the ' + label + '.');
  }
}

export function contentsLabelError(key: string, value: string, checkVisibility = true) {
  const match = /[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u.exec(value);
  if (match) return new ContentsLabelError(key, match.index, match[0]);
  if (checkVisibility && value.trim() && !hasVisibleText(value)) return new ContentsLabelError(key);
}

export function validateBookXML(book: Book, format: PublicationXML, draft = book, original?: Book['contents']) {
  validateXMLDetails(book, format, draft);
  const contents = linkedContents(book);
  if (!contents) return;
  // Use the imported order and numbering shown in the labels dialog, even
  // after chapters have moved or several links share the same destination.
  const check = (key: string, value: string, prior?: string) => {
    const error = contentsLabelError(key, value, value !== prior);
    if (error) throw error;
  };
  const visit = (entries: readonly EPUBContentsEntry[], prefix: string, prior?: readonly EPUBContentsEntry[]) => {
    entries.forEach((entry, index) => {
      const key = prefix + (index + 1);
      check(key, entry.label, prior?.[index]?.label);
      visit(entry.children, key + '.', prior?.[index]?.children);
    });
  };
  check('heading', contents.title, original?.title);
  visit(contents.entries, '', original?.entries);
}

export function bookContents(book: Book) {
  if (!book.contents) return;
  const contents = linkedContents(book)!;
  const sections = inReadingOrder(book);
  const bookmarks = uniqueContentsTargets(sections, (_, index) => index);
  const covered = new Set<number>();
  const targets = new Set<string>();
  const indexOf = (entry: BookContentsEntry): number => entry.sectionIndex ?? (
    entry.target !== undefined ? bookmarks.get(entry.target)! : indexOf(entry.children[0]!));
  const resolve = (entries: readonly EPUBContentsEntry[]): EPUBContentsEntry[] => entries.flatMap(entry => {
    const children = resolve(entry.children);
    const section = entry.target === undefined ? undefined : bookmarks.get(entry.target);
    if (section === undefined) return children.length ? [{ label: entry.label, children }] : [];
    covered.add(section);
    if (entry.target) targets.add(entry.target);
    return [{ label: entry.label, target: entry.target, children }];
  });
  const { entries, hierarchyChanged } = orderContentsByChapter(resolve(contents.entries),
    entry => entry.target === undefined ? undefined : bookmarks.get(entry.target));
  if (!entries.length) return;
  const lastSection = (entry: BookContentsEntry): number =>
    entry.children.reduce((last, child) => Math.max(last, lastSection(child)), indexOf(entry));
  // A split may move subheadings into a new chapter. Links to those
  // subheadings do not take the place of a link to its opening.
  const splitIds = new Set(book.chapterLinks?.map(([, id]) => id));
  const needsTitle = new Set<number>();
  sections.forEach((section, index) => {
    if (splitIds.has(section.id) && covered.has(index) && !openingBookmarks(section).some(id => targets.has(id))) {
      needsTitle.add(index);
    }
  });
  const nested = new Map<number, BookContentsEntry[]>();
  const group = (items: readonly BookContentsEntry[]): BookContentsEntry[] => items.flatMap(entry => {
    const index = indexOf(entry);
    if (needsTitle.has(index) && lastSection(entry) === index) {
      const children = nested.get(index) ?? [];
      children.push(entry);
      nested.set(index, children);
      return [];
    }
    const children = group(entry.children);
    return entry.target || children.length ? [{ ...entry, children }] : [];
  });
  const outline = needsTitle.size ? group(entries) : entries;
  const missing = sections.flatMap((section, index): BookContentsEntry[] => {
    const children = nested.get(index);
    if (!children && covered.has(index)) return [];
    return [{ label: section.title, sectionIndex: index, children: children ?? [] }];
  });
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
  return { title: book.contents.title, entries, indexOf, hierarchyChanged, completeEntries: fill(outline, Infinity) };
}
