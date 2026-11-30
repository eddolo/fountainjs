import { Schema, StarterKit, type NodeJSON } from 'fountainjs-editor';

export const schema = new Schema(StarterKit.schema);
export interface BookSection {
  id: string;
  kind: 'front' | 'chapter';
  title: string;
  body: NodeJSON;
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
  sections: BookSection[];
}
export function section(kind: BookSection['kind'], title: string): BookSection {
  return {
    id: crypto.randomUUID(),
    kind,
    title,
    body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] },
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
  if (book.publicationId !== undefined && typeof book.publicationId !== 'string')
    throw Error('Invalid publication identifier.');
  for (const item of book.sections) {
    if (
      !item ||
      !['front', 'chapter'].includes(item.kind) ||
      typeof item.title !== 'string' ||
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
