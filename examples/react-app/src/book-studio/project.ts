import { composeExtensions, HTMLAnchorExtension, Schema, StarterKit, type NodeJSON } from 'fountainjs-editor';
import { PagesExtension } from 'fountainjs-editor/pages';
import type { EPUBContents } from 'fountainjs-editor/epub';

export const bookExtensions = [...StarterKit.extensions, HTMLAnchorExtension, PagesExtension];
export const bookKit = composeExtensions(bookExtensions);
export const schema = new Schema(bookKit.schema);
export interface BookSection {
  id: string;
  kind: 'front' | 'chapter';
  title: string;
  body: NodeJSON;
  language?: string;
  direction?: 'ltr' | 'rtl' | 'auto';
  /** The original editable Heading 1 supplies both the title and its formatting. */
  titleFromHeading?: boolean;
}

export function usesBodyHeading(section: BookSection) {
  const first = section.body.content?.[0];
  return section.titleFromHeading === true && first?.type === 'heading' && first.attrs?.level === 1;
}

export function isSectionLanguage(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(value);
}

export function isSectionDirection(value: unknown): value is NonNullable<BookSection['direction']> {
  return value === 'ltr' || value === 'rtl' || value === 'auto';
}
export interface Book {
  format: 'fountain-book';
  version: 1;
  id: string;
  title: string;
  author: string;
  publicationId?: string;
  language: string;
  description: string;
  coverImage?: string;
  contents?: EPUBContents;
  sections: BookSection[];
}
export const maxCoverBytes = 4 * 1024 * 1024;
export function isBookCover(source: unknown): source is string {
  if (typeof source !== 'string' || source.length > 4 * Math.ceil(maxCoverBytes / 3) + 32) return false;
  const match = /^data:image\/(jpeg|png);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(source);
  if (!match) return false;
  try {
    const raw = atob(match[2]);
    return raw.length <= maxCoverBytes && (match[1] === 'png'
      ? raw.startsWith('\x89PNG\r\n\x1a\n')
      : raw.startsWith('\xff\xd8\xff'));
  } catch { return false; }
}
function blankBody(): NodeJSON {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] };
}
export function hasEmptyStarter(book: Book): boolean {
  const first = book.sections[0];
  if (book.sections.length !== 1 || first.kind !== 'chapter' || first.title !== 'Chapter 1') return false;
  const blocks = first.body.content;
  const inline = blocks?.[0]?.content;
  // Only the exact starter qualifies. A blank styled paragraph or an image is still author content.
  return (
    blocks?.length === 1 &&
    inline?.length === 1 &&
    inline[0].text === '' &&
    JSON.stringify(first.body) === JSON.stringify(blankBody())
  );
}
export function section(kind: BookSection['kind'], title: string): BookSection {
  return {
    id: crypto.randomUUID(),
    kind,
    title,
    body: blankBody(),
  };
}
export function newBook(): Book {
  return {
    format: 'fountain-book',
    version: 1,
    id: crypto.randomUUID(),
    title: 'Untitled manuscript',
    author: '',
    language: 'en',
    description: '',
    sections: [section('chapter', 'Chapter 1')],
  };
}
export function readBook(input: unknown): Book {
  const book = input as Book;
  if (!book || book.format !== 'fountain-book' || book.version !== 1)
    throw Error('Choose a Book Studio project saved as .fbook.');
  if (
    ![book.id, book.title, book.author, book.language, book.description].every(
      (value) => typeof value === 'string'
    ) ||
    !Array.isArray(book.sections) ||
    !book.sections.length
  )
    throw Error('The project is missing manuscript data.');
  const ids = new Set<string>();
  if (book.coverImage !== undefined && !isBookCover(book.coverImage)) throw Error('Invalid embedded book cover.');
  if (book.contents !== undefined && !validContents(book.contents)) throw Error('Invalid imported book contents.');
  if (book.publicationId !== undefined && typeof book.publicationId !== 'string')
    throw Error('Invalid publication identifier.');
  for (const item of book.sections) {
    if (
      !item ||
      !['front', 'chapter'].includes(item.kind) ||
      typeof item.title !== 'string' ||
      (item.language !== undefined && !isSectionLanguage(item.language)) ||
      (item.direction !== undefined && !isSectionDirection(item.direction)) ||
      (item.titleFromHeading !== undefined && typeof item.titleFromHeading !== 'boolean') ||
      typeof item.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      item.body?.type !== 'doc'
    )
      throw Error('Invalid or repeated manuscript section.');
    schema.validate(schema.nodeFromJSON(item.body));
    ids.add(item.id);
  }
  if (!book.sections.some((item) => item.kind === 'chapter'))
    throw Error('The manuscript needs at least one chapter.');
  return book;
}

function validContents(contents: EPUBContents): boolean {
  let remaining = 1200;
  const label = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 512;
  const entries = (items: unknown, depth: number): boolean => Array.isArray(items)
    && (depth < 16 || !items.length) && items.every(item => item && --remaining >= 0 && label(item.label)
      && (item.target === undefined || typeof item.target === 'string' && /^epub-bookmark-[1-9]\d{0,5}$/u.test(item.target))
      && entries(item.children, depth + 1));
  return !!contents && label(contents.title) && entries(contents.entries, 0);
}
export function inReadingOrder(book: Book) {
  return [
    ...book.sections.filter((s) => s.kind === 'front'),
    ...book.sections.filter((s) => s.kind === 'chapter'),
  ];
}
export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function filename(book: Book) {
  return (
    book.title
      .trim()
      .replace(/[\\/:*?"<>|]/g, '-')
      .slice(0, 120) || 'Manuscript'
  );
}
