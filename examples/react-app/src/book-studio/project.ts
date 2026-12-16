import { maxEPUBBytes } from './epub-limits';
import { rasterType } from '../../../../src/core/raster-type';
import katex from 'katex';
import { createMathExtension, createKaTeXRenderer, composeExtensions, HTMLAnchorExtension, isDocumentPageSettings, Schema, StarterKit, type DocumentPageSettings, type NodeJSON } from 'fountainjs-editor';
import { ChartExtension } from 'fountainjs-editor/charts';
import { PagesExtension } from 'fountainjs-editor/pages';
import type { EPUBContents } from 'fountainjs-editor/epub';
import type { Credit } from './epub-credits';
import { bookImageSpec } from './book-images';

const [core, ...extensions] = StarterKit.extensions;
export const renderEquation = createKaTeXRenderer(katex, { output: 'mathml', strict: 'error', maxExpand: 1000, maxSize: 20 });
export const bookExtensions = [{ ...core, nodes: {
  ...core.nodes,
  image_super: bookImageSpec(core.nodes!.image_super),
  inline_image: bookImageSpec(core.nodes!.inline_image),
} }, ...extensions, HTMLAnchorExtension, PagesExtension, ChartExtension,
  createMathExtension({
    inputRules: false, pasteRules: false,
    renderer: renderEquation,
  }),
];
export const bookKit = composeExtensions(bookExtensions);
export const schema = new Schema(bookKit.schema);
// A field made entirely of spacing and formatting controls can look empty
// in a reader. Never strip joiners, directional marks or variation selectors.
export const hasVisibleText = (text: string) => /[^\s\p{Default_Ignorable_Code_Point}]/u.test(text);

// Kindle Previewer rejects the valid EPUB language "und" with E23006.
export function kindleLanguageIssue(language: string) {
  return /^(?:und(?:-|$)|$)/i.test(language.trim())
    ? 'Set the book language in Book details before downloading Kindle files. Kindle Previewer rejects an undetermined language (und).'
    : undefined;
}

export class PublicationFieldError extends Error {
  constructor(
    readonly field: 'title' | 'author' | 'additionalAuthors' | 'language' | 'description' | 'publishers' | 'rights' | 'section' | 'contentsLabel' | 'contentsHeading',
    message: string,
    readonly sectionId?: string,
    readonly characterIndex?: number,
    readonly entryIndex?: number,
  ) {
    super(message);
  }
}

export const invalidXMLText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/u;

export type CharacterTarget = { kind: 'character'; label: string; offset: number; path: number[] };

export function firstInvalidXMLCharacter(body: NodeJSON): CharacterTarget | undefined {
  return invalidManuscriptCharacter(body);
}

const imageFields = { alt: 'alternative text', title: 'image title', caption: 'image caption' };

function invalidManuscriptCharacter(body: NodeJSON, edition?: {
  section: BookSection; format: 'EPUB' | 'Word'; draft: Book; reviewText: boolean;
}): CharacterTarget | undefined {
  const path: number[] = [];
  function visit(node: NodeJSON): CharacterTarget | undefined {
    if (edition && (node.type === 'image_super' || node.type === 'inline_image')) {
      for (const field of ['alt', 'title', 'caption'] as const) {
        if (field === 'caption' && (node.type === 'inline_image' || node.content?.length)) continue;
        const value = node.attrs?.[field];
        if (typeof value !== 'string') continue;
        const match = invalidXMLText.exec(value);
        if (!match) continue;
        const { section, format, draft } = edition;
        const source = draft.sections.find(item => item.id === section.id);
        // Kindle removes the duplicate cover from its title page. Reuse
        // the retained block's identity, never the shifted index or alt text.
        if (source?.body !== body) {
          const block = body.content?.[path[0]];
          const index = block && source?.body.content?.indexOf(block);
          if (index === undefined || index < 0)
            throw new PublicationSectionError(section.id, section.title, 'Check the ' + imageFields[field] + ' before exporting.');
          path[0] = index;
        }
        throw new PublicationImageError(section, path, field, value, match.index, format);
      }
    }
    if (node.text) {
      // Rebuilt EPUB reports text replacements in its existing review flow.
      if (edition?.reviewText) return;
      const match = invalidXMLText.exec(node.text);
      if (!match) return;
      const label = 'U+' + match[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
      return { kind: 'character', label, offset: match.index, path };
    }
    if (!node.content) return;
    for (let i = 0; i < node.content.length; i++) {
      path.push(i);
      const found = visit(node.content[i]);
      if (found) return found;
      path.pop();
    }
  }
  return visit(body);
}

export class PublicationSectionError extends Error {
  constructor(readonly sectionId: string, title: string, reason: string) {
    super('“' + (title.trim() || 'Untitled section') + '” — ' + reason);
  }
}

export class PublicationImageError extends PublicationSectionError {
  readonly target: { kind: 'image'; path: number[]; label: string };
  constructor(section: BookSection, path: number[], readonly field: keyof typeof imageFields,
    readonly value: string, readonly offset: number, format: 'Word' | 'EPUB') {
    const label = 'U+' + value.charCodeAt(offset).toString(16).toUpperCase().padStart(4, '0');
    super(section.id, section.title, format + ' cannot store ' + label + ' in the ' + imageFields[field] + '.');
    this.target = { kind: 'image', path, label };
  }
}

export class PublicationTextError extends Error {
  constructor(readonly section: BookSection, readonly target: CharacterTarget, format: 'EPUB' | 'Word' = 'EPUB') {
    super(format + ' cannot store ' + target.label + ' in "' + section.title + '". Replace or delete this character and try again.');
  }
}

export type PublicationXML = 'EPUB' | 'Word' | 'original-layout';
export function validateXMLDetails(book: Book, edition: PublicationXML, draft: Book) {
  const format = edition === 'Word' ? 'Word' : 'EPUB';
  function check(field: PublicationFieldError['field'], value: string, label: string, section?: BookSection, entryIndex?: number) {
    const match = invalidXMLText.exec(value);
    if (!match) return;
    if (field === 'section' && section && usesBodyHeading(section)) {
      // A linked heading can span several marks. Its trimmed outline title
      // does not give a reliable offset into any individual text leaf.
      const target = firstInvalidXMLCharacter(section.body.content![0]);
      if (target) throw new PublicationTextError(section, { ...target, path: [0, ...target.path] }, format);
    }
    const code = match[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    throw new PublicationFieldError(field,
      format + ' cannot store U+' + code + ' in the ' + label + '. Replace or delete the selected character.',
      section?.id, match.index, entryIndex);
  }
  if (format === 'EPUB') {
    for (const key of ['publishers', 'rights'] as const)
      book[key]?.forEach((value, i) => check(key, value, key === 'rights' ? 'rights notice' : 'publisher', undefined, i));
  }
  if (!book.contents && book.contentsHeading) check('contentsHeading', book.contentsHeading, 'contents heading');
  if (book.additionalAuthors) check('additionalAuthors', book.additionalAuthors, 'additional authors');
  for (const field of ['title', 'author', 'description'] as const) check(field, book[field], field);
  for (const section of inReadingOrder(book)) {
    const target = invalidManuscriptCharacter(section.body, { section, format, draft, reviewText: edition === 'EPUB' });
    if (target) throw new PublicationTextError(section, target, format);
    if (section.titlePage) continue;
    check('section', section.title, 'section title', section);
    if (!section.omitFromContents && section.contentsLabel)
      check('contentsLabel', section.contentsLabel, 'contents label', section);
  }
}

export interface BookSection {
  id: string;
  kind: 'front' | 'chapter' | 'back';
  title: string;
  body: NodeJSON;
  language?: string;
  direction?: 'ltr' | 'rtl' | 'auto';
  /** The original editable heading supplies both the title and its formatting. */
  titleFromHeading?: boolean;
  /** Source title used to distinguish linked chapter labels from custom navigation. */
  importedTitle?: string;
  /** A repaired contents link to this opening, independent of editable text. */
  contentsBookmark?: string;
  /** Position in the imported manuscript, including sections split from one file. */
  importedSectionIndex?: number;
  /** This title stood directly above another heading in the same EPUB file. */
  leadsIntoHeading?: boolean;
  /** A source title page that precedes the book's contents. */
  titlePage?: true;
  /** Suppress the extra heading. Explicit false requests one on a source EPUB section. */
  omitTitle?: boolean;
  /** Overrides apply only to the generated table of contents. */
  contentsLabel?: string;
  listHeadings?: true;
  omitFromContents?: true;
}

export function usesBodyHeading(section: BookSection) {
  const first = section.body.content?.[0];
  return section.titleFromHeading === true && first?.type === 'heading';
}

export function isSectionLanguage(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(value);
}

export function isSectionDirection(value: unknown): value is NonNullable<BookSection['direction']> {
  return value === 'ltr' || value === 'rtl' || value === 'auto';
}
export const bookPaper = {
  a4: { label: 'A4', width: 210, height: 297 },
  a5: { label: 'A5', width: 148, height: 210 },
  letter: { label: 'Letter', width: 215.9, height: 279.4 },
  '6x9': { label: '6 × 9 in', width: 152.4, height: 228.6 },
} as const;
export type BookPaper = keyof typeof bookPaper;
export type BookPrintSize = BookPaper | 'custom';
export const bookMarginMm = 22;
export const paperGeometryFields = ['width', 'height', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const;
type PaperGeometryField = typeof paperGeometryFields[number];
type WordPaperSettings = DocumentPageSettings & Required<Pick<DocumentPageSettings, PaperGeometryField>>;
export type CustomBookPaper = { unit: 'mm' | 'in'; mirrorMargins?: boolean } & Record<PaperGeometryField, number>;
export const pageNumberPositions = ['left', 'center', 'right', 'outside'] as const;
export const headerSources = ['none', 'author', 'title'] as const;
export interface RunningHeaders {
  readonly even: typeof headerSources[number];
  readonly odd: typeof headerSources[number];
  readonly firstPage: boolean;
}
export interface BookPageNumbering {
  readonly position: typeof pageNumberPositions[number];
  readonly format: 'number' | 'page-of-total' | 'roman-front';
  readonly firstPage: boolean;
}

const points = (mm: number) => Math.round(mm * 1_440 / 25.4) / 20;
const millimetres = (points: number) => points * 25.4 / 72;

export function customPaperValidation(value: unknown): { message: string; fields: PaperGeometryField[] } | undefined {
  const paper = value as CustomBookPaper | undefined;
  if (!paper || !['mm', 'in'].includes(paper.unit)) return { message: 'Invalid paper units.', fields: [] };
  const missing = paperGeometryFields.filter(key => !Number.isFinite(paper[key]));
  if (missing.length) return { message: 'Enter a number for each page dimension and margin.', fields: missing };
  if (paper.mirrorMargins !== undefined && typeof paper.mirrorMargins !== 'boolean') {
    return { message: 'Invalid mirror margin setting.', fields: [] };
  }
  const { unit, width, height, marginTop, marginRight, marginBottom, marginLeft } = paper;
  const max = unit === 'in' ? 22 : 558.8;
  const word = (value: number) => points(value * (unit === 'in' ? 25.4 : 1));
  const dimensions = (['width', 'height'] as const).filter(key => paper[key] > max || word(paper[key]) <= 0);
  if (dimensions.length) return { message: `Enter positive page dimensions up to ${max} ${unit}.`, fields: dimensions };
  const negative = paperGeometryFields.filter(key => paper[key] < 0);
  if (negative.length) return { message: 'Use zero or a positive number for each margin.', fields: negative };
  const fields: PaperGeometryField[] = [];
  if (width <= marginLeft + marginRight || word(width) <= word(marginLeft) + word(marginRight)) {
    fields.push('marginLeft', 'marginRight', 'width');
  }
  if (height <= marginTop + marginBottom || word(height) <= word(marginTop) + word(marginBottom)) {
    fields.push('marginTop', 'marginBottom', 'height');
  }
  if (fields.length) return { message: 'Leave room for text inside the margins.', fields };
}

export function customPaperIssue(value: unknown) {
  return customPaperValidation(value)?.message;
}

export function isWordPaperSettings(value: unknown): value is WordPaperSettings {
  if (!isDocumentPageSettings(value) || value.gutter || !paperGeometryFields.every(key => value[key] !== undefined && value[key] >= 0)) return false;
  const { width, height, marginTop, marginRight, marginBottom, marginLeft } = value as WordPaperSettings;
  return width <= 1_584 && height <= 1_584 && width > marginLeft + marginRight && height > marginTop + marginBottom;
}

export interface BookImportReport {
  readonly filename: string;
  readonly notes: readonly string[];
}

export interface Book {
  format: 'fountain-book';
  version: 1;
  id: string;
  title: string;
  author: string;
  additionalAuthors?: string;
  publishers?: readonly string[];
  rights?: readonly string[];
  /** Undefined inherits credits from the attached EPUB. An empty list removes them. */
  epubContributors?: Credit[];
  publicationId?: string;
  language: string;
  description: string;
  printSize?: BookPrintSize;
  customPaper?: CustomBookPaper;
  pageNumbering?: BookPageNumbering;
  runningHeaders?: RunningHeaders;
  printScope?: 'interior';
  omitPrintContents?: true;
  pageProgression?: 'rtl' | 'ltr' | 'default';
  hideEbookPageNumbers?: true;
  wordPaper?: WordPaperSettings;
  coverImage?: string;
  originalEPUB?: { name: string; base64: string };
  importReports?: readonly BookImportReport[];
  contentsHeading?: string;
  contents?: EPUBContents;
  /** Local split/merge history for recovering related sections together. */
  chapterLinks?: readonly (readonly [string, string])[];
  sections: BookSection[];
}

export const originalWordPaperLabel = 'Original Word paper';

export function bookPrintSetup(book: Book) {
  if (!book.printSize && book.wordPaper) {
    const source = book.wordPaper;
    return { label: originalWordPaperLabel, word: source,
      size: { width: millimetres(source.width), height: millimetres(source.height) },
      margins: { top: millimetres(source.marginTop), right: millimetres(source.marginRight),
        bottom: millimetres(source.marginBottom), left: millimetres(source.marginLeft) },
    };
  }
  if (book.printSize === 'custom' && book.customPaper) {
    const paper = book.customPaper;
    const scale = paper.unit === 'in' ? 25.4 : 1;
    const size = { width: paper.width * scale, height: paper.height * scale };
    const margins = { top: paper.marginTop * scale, right: paper.marginRight * scale,
      bottom: paper.marginBottom * scale, left: paper.marginLeft * scale };
    const word: WordPaperSettings = {
      unit: 'pt', width: points(size.width), height: points(size.height),
      orientation: size.width > size.height ? 'landscape' : 'portrait',
      marginTop: points(margins.top), marginRight: points(margins.right),
      marginBottom: points(margins.bottom), marginLeft: points(margins.left),
      ...(paper.mirrorMargins && { mirrorMargins: true }),
      ...(book.wordPaper?.headerDistance !== undefined && { headerDistance: book.wordPaper.headerDistance }),
      ...(book.wordPaper?.footerDistance !== undefined && { footerDistance: book.wordPaper.footerDistance }),
    };
    return { label: `Custom ${paper.width} × ${paper.height} ${paper.unit}`, size, margins, word };
  }
  const size = bookPaper[book.printSize === 'custom' ? 'a4' : book.printSize ?? 'a4'];
  // Word stores whole twips. Round only the editable export's page setup.
  const margin = points(bookMarginMm);
  const word: WordPaperSettings = { unit: 'pt', width: points(size.width), height: points(size.height), orientation: 'portrait',
    marginTop: margin, marginRight: margin, marginBottom: margin, marginLeft: margin };
  return { label: size.label, size, margins: bookMarginMm, word };
}
export { maxEPUBBytes };

function isOriginalEPUB(value: Book['originalEPUB']): boolean {
  if (!value || typeof value.name !== 'string' || value.name.length > 255 || !/^[^/\\\u0000-\u001f\u007f]+\.epub$/i.test(value.name)) return false;
  const data = value.base64;
  if (typeof data !== 'string' || data.length < 80 || data.length > Math.ceil(maxEPUBBytes / 3) * 4 || data.length % 4 !== 0) return false;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  if (data.length / 4 * 3 - padding > maxEPUBBytes || /[^A-Za-z0-9+/]/u.test(data.slice(0, data.length - padding))) return false;
  const header = atob(data.slice(0, 80));
  return header.startsWith('PK\x03\x04') && header.slice(30, 58) === 'mimetypeapplication/epub+zip';
}

export function retainOriginalEPUB(file: File): Promise<NonNullable<Book['originalEPUB']>> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? Error('Could not read the original EPUB.'));
    reader.onload = () => {
      const data = String(reader.result);
      const tail = file.name.replace(/[/\\\u0000-\u001f\u007f]/gu, '_').replace(/\.epub$/i, '');
      resolve({ name: (tail.slice(0, 250) || 'manuscript') + '.epub', base64: data.slice(data.indexOf(',') + 1) });
    };
    reader.readAsDataURL(file);
  });
}

export function downloadOriginalEPUB(source: NonNullable<Book['originalEPUB']>) {
  downloadFile(new Blob([originalEPUBBytes(source)], { type: 'application/epub+zip' }), source.name);
}

export function originalEPUBBytes(source: NonNullable<Book['originalEPUB']>) {
  const raw = atob(source.base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
export const maxCoverBytes = 4 * 1024 * 1024;
export function isBookIllustration(source: unknown): source is string {
  if (typeof source !== 'string' || source.length > 4 * Math.ceil(maxCoverBytes / 3) + 32) return false;
  const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(source);
  if (!match) return false;
  try {
    const raw = atob(match[2]);
    return raw.length <= maxCoverBytes && rasterType(Uint8Array.from(raw.slice(0, 12), ch => ch.charCodeAt(0))) === match[1];
  } catch { return false; }
}
export function isBookCover(source: unknown): source is string {
  return isBookIllustration(source) && /^data:image\/(?:jpeg|png);/.test(source);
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
export function copyrightPage(book: Book): BookSection | undefined {
  const notices = book.rights?.map(value => value.trim()).filter(Boolean);
  if (!notices?.length) return;
  const publishers = book.publishers?.map(value => value.trim()).filter(Boolean) ?? [];
  const page = section('front', 'Copyright');
  if (!book.contents) page.omitFromContents = true;
  page.body = { type: 'doc', content: [...notices, ...publishers].map(value => ({
    type: 'paragraph',
    content: value.split(/\r\n?|\n/u).flatMap((line, i) => [
      ...(i ? [{ type: 'hard_break' }] : []),
      ...(line ? [{ type: 'text', text: line }] : []),
    ]),
  })) };
  return page;
}

export function validContributors(value: Credit[]): boolean {
  const plain = (text: unknown) => typeof text === 'string' && !!text.trim() && !invalidXMLText.test(text);
  return Array.isArray(value) && value.every(entry => entry && plain(entry.name) && Array.isArray(entry.details) &&
    entry.details.every(detail => detail && plain(detail.value) &&
      (detail.property === 'role' || detail.property === 'file-as') &&
      (detail.scheme === undefined || (detail.property === 'role' && detail.scheme === 'marc:relators'))));
}

export function additionalAuthors(book: Pick<Book, 'additionalAuthors'>): string[] {
  return book.additionalAuthors?.split(/\r\n?|\n/).map(name => name.trim()).filter(Boolean) ?? [];
}

export function bookByline(book: Pick<Book, 'author' | 'additionalAuthors'>): string {
  return [book.author, ...additionalAuthors(book)].filter(Boolean).join(', ');
}

export function kindleTitleCredits(book: Pick<Book, 'title' | 'author' | 'additionalAuthors'>): NodeJSON[] {
  return [
    { type: 'heading', attrs: { level: 1, align: 'center' }, content: [{ type: 'text', text: book.title }] },
    { type: 'paragraph', attrs: { align: 'center' }, content: [{ type: 'text', text: bookByline(book) }] },
  ];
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

export function recordImport(book: Book, report?: BookImportReport): Book {
  return report?.notes.length
    ? { ...book, importReports: [...(book.importReports ?? []), report] }
    : book;
}

export interface BlockCount { checked: number; total: number }

// Blocks are validated as they arrive. Check the root grammar, attributes
// and marks before exposing the assembled document to the editor.
export function restoreDocumentRoot(target: Schema, json: NodeJSON, children: readonly ReturnType<Schema['node']>[]) {
  if (json.type !== target.topNodeType.name || json.text !== undefined) throw Error('Invalid manuscript root.');
  const document = target.node(json.type, json.attrs ?? {}, children, undefined, json.marks?.map(mark => target.markFromJSON(mark)));
  target.validate(document);
  return document;
}

// Share a time budget across sections, including books with many short chapters.
export function documentReader(target: Schema, total: number, progress?: (count: BlockCount) => void, signal?: AbortSignal) {
  let checked = 0;
  let deadline = performance.now() + 12;
  let nextReport = 0;
  return async (json: NodeJSON) => {
    const blocks = json.content;
    if (json.type !== target.topNodeType.name || json.text !== undefined || !Array.isArray(blocks) || !blocks.length)
      return target.nodeFromJSON(json);
    const children = [];
    for (const block of blocks) {
      children.push(target.nodeFromJSON(block));
      checked++;
      if (checked < total && performance.now() >= deadline) {
        if (progress && performance.now() >= nextReport) {
          progress({ checked, total });
          nextReport = performance.now() + 80;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        deadline = performance.now() + 12;
      }
    }
    return restoreDocumentRoot(target, json, children);
  };
}

export async function readStoredBook(input: unknown, progress?: (count: BlockCount) => void): Promise<Book> {
  const book = readBookStructure(input);
  const total = book.sections.reduce((sum, section) => sum + (section.body.content?.length ?? 0), 0);
  const read = documentReader(schema, total, progress);
  for (const section of book.sections) await read(section.body);
  return book;
}

export function readBook(input: unknown): Book {
  const book = readBookStructure(input);
  for (const section of book.sections) schema.nodeFromJSON(section.body);
  return book;
}

function readBookStructure(input: unknown): Book {
  const book = input as Book;
  if (!book || book.format !== 'fountain-book' || book.version !== 1)
    throw Error('Choose a Book Studio project saved as .fbook.');
  if (
    [book.publishers, book.rights].some(list => list !== undefined &&
      (!Array.isArray(list) || list.some(value => typeof value !== 'string'))) ||
    (book.additionalAuthors !== undefined && typeof book.additionalAuthors !== 'string') ||
    ![book.id, book.title, book.author, book.language, book.description].every(
      (value) => typeof value === 'string'
    ) ||
    !Array.isArray(book.sections) ||
    !book.sections.length
  )
    throw Error('The project is missing manuscript data.');
  const ids = new Set<string>();
  const openings = new Set<string>();
  if (book.chapterLinks !== undefined && (!Array.isArray(book.chapterLinks) || book.chapterLinks.some(pair =>
    !Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] || pair.some(id => typeof id !== 'string' || !id)))) {
    throw Error('Invalid chapter history.');
  }
  if (book.coverImage !== undefined && !isBookCover(book.coverImage)) throw Error('Invalid embedded book cover.');
  if (book.printSize !== undefined && book.printSize !== 'custom' && !Object.hasOwn(bookPaper, book.printSize)) throw Error('Invalid paper size.');
  if ((book.customPaper !== undefined || book.printSize === 'custom') && customPaperIssue(book.customPaper)) {
    throw Error('Invalid custom paper setup.');
  }
  if (book.contentsHeading !== undefined && (typeof book.contentsHeading !== 'string'
    || book.contentsHeading.length > 512 || /[\r\n]/u.test(book.contentsHeading))) throw Error('Invalid contents heading.');
  if (book.pageProgression !== undefined && !['rtl', 'ltr', 'default'].includes(book.pageProgression)) throw Error('Invalid EPUB page direction.');
  if (book.hideEbookPageNumbers !== undefined && book.hideEbookPageNumbers !== true) throw Error('Invalid ebook page number preference.');
  if (book.omitPrintContents !== undefined && book.omitPrintContents !== true) throw Error('Invalid print contents preference.');
  if (book.printScope !== undefined && book.printScope !== 'interior') throw Error('Invalid print contents.');
  if (book.runningHeaders !== undefined && (!book.runningHeaders
    || !headerSources.includes(book.runningHeaders.even) || !headerSources.includes(book.runningHeaders.odd)
    || typeof book.runningHeaders.firstPage !== 'boolean')) throw Error('Invalid running header settings.');
  if (book.pageNumbering !== undefined && (!book.pageNumbering
    || !pageNumberPositions.includes(book.pageNumbering.position)
    || !['number', 'page-of-total', 'roman-front'].includes(book.pageNumbering.format)
    || typeof book.pageNumbering.firstPage !== 'boolean')) throw Error('Invalid page numbering settings.');
  if (book.wordPaper !== undefined && !isWordPaperSettings(book.wordPaper)) throw Error('Invalid original Word paper setup.');
  if (book.epubContributors !== undefined && !validContributors(book.epubContributors)) throw Error('Invalid EPUB contributor credits.');
  if (book.originalEPUB !== undefined && !isOriginalEPUB(book.originalEPUB)) throw Error('Invalid retained EPUB file.');
  if (book.importReports !== undefined && (!Array.isArray(book.importReports) || book.importReports.some(
    report => !report || typeof report.filename !== 'string' || !report.filename || !Array.isArray(report.notes)
      || report.notes.some((note: unknown) => typeof note !== 'string'),
  ))) throw Error('Invalid manuscript import notes.');
  if (book.contents !== undefined && !validContents(book.contents)) throw Error('Invalid imported book contents.');
  if (book.publicationId !== undefined && typeof book.publicationId !== 'string')
    throw Error('Invalid publication identifier.');
  for (const item of book.sections) {
    if (
      !item ||
      !['front', 'chapter', 'back'].includes(item.kind) ||
      typeof item.title !== 'string' ||
      (item.language !== undefined && !isSectionLanguage(item.language)) ||
      (item.direction !== undefined && !isSectionDirection(item.direction)) ||
      (item.importedSectionIndex !== undefined && (!Number.isSafeInteger(item.importedSectionIndex) || item.importedSectionIndex < 0)) ||
      (item.contentsBookmark !== undefined && (typeof item.contentsBookmark !== 'string'
        || !/^epub-bookmark-[1-9]\d{0,5}$/u.test(item.contentsBookmark) || openings.has(item.contentsBookmark) || item.titlePage)) ||
      (item.importedTitle !== undefined && (typeof item.importedTitle !== 'string' || item.importedTitle.length > 512)) ||
      (item.titleFromHeading !== undefined && typeof item.titleFromHeading !== 'boolean') ||
      (item.leadsIntoHeading !== undefined && typeof item.leadsIntoHeading !== 'boolean') ||
      (item.titlePage !== undefined && (item.titlePage !== true || item.kind !== 'front')) ||
      (item.listHeadings !== undefined && (item.listHeadings !== true || item.kind !== 'chapter' || book.contents)) ||
      (item.contentsLabel !== undefined && (typeof item.contentsLabel !== 'string' || item.contentsLabel.length > 512
        || /[\r\n]/u.test(item.contentsLabel) || item.titlePage || book.contents)) ||
      (item.omitFromContents !== undefined && (item.omitFromContents !== true || item.kind === 'chapter' || item.titlePage || book.contents)) ||
      (item.omitTitle !== undefined && typeof item.omitTitle !== 'boolean') ||
      typeof item.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      item.body?.type !== 'doc'
    )
      throw Error('Invalid or repeated manuscript section.');
    if (item.contentsBookmark) openings.add(item.contentsBookmark);
    ids.add(item.id);
  }
  if (!book.sections.some((item) => item.kind === 'chapter'))
    throw Error('The manuscript needs at least one chapter.');
  if (book.sections.filter(item => item.titlePage).length > 1) throw Error('The manuscript has more than one title page.');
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
    ...book.sections.filter((s) => s.titlePage),
    ...book.sections.filter((s) => s.kind === 'front' && !s.titlePage),
    ...book.sections.filter((s) => s.kind === 'chapter'),
    ...book.sections.filter((s) => s.kind === 'back'),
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
export function downloadProject(book: Book, version?: string) {
  const suffix = version ? ' - ' + filename({ title: version }).slice(0, 80) : '';
  downloadFile(new Blob([JSON.stringify(book)], { type: 'application/json' }), filename(book) + suffix + '.fbook');
}
export function filename(book: Pick<Book, 'title'>) {
  return (
    book.title
      .trim()
      .replace(/[\\/:*?"<>|]/g, '-')
      .slice(0, 120) || 'Manuscript'
  );
}
