import { expect, it } from 'vitest';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { importManuscript } from '../examples/react-app/src/book-studio/import-manuscript';
import { newBook, schema, type BookPaper } from '../examples/react-app/src/book-studio/project';
import { publication } from '../examples/react-app/src/book-studio/publication';

it.each<[BookPaper | undefined, number, number]>([
  [undefined, 595.3, 841.9],
  ['a4', 595.3, 841.9],
  ['a5', 419.55, 595.3],
  ['letter', 612, 792],
  ['6x9', 432, 648],
])('exports the saved Word paper size (%s) with the Book Studio print margins', async (printSize, width, height) => {
  const book = { ...newBook(), title: 'Field guide', author: 'Survey team', printSize };
  const { blob, warnings } = await publication(book, 'docx');
  expect(warnings).toEqual([]);
  const { document } = importDOCX(await blob.arrayBuffer(), schema);
  expect(document.attrs.pageSettings).toMatchObject({
    width, height, orientation: 'portrait', marginTop: 62.35, marginRight: 62.35, marginBottom: 62.35, marginLeft: 62.35,
  });
});

it('reports when imported Word geometry cannot be used for the book preview', async () => {
  const pageSettings = { unit: 'pt', width: 720, height: 504,
    marginTop: 36, marginRight: 54, marginBottom: 48, marginLeft: 72, gutter: 18 };
  const source = schema.nodeFromJSON({ type: 'doc', attrs: { pageSettings }, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'The original Word file has a binding gutter.' }] },
  ] });
  const { bytes } = exportDOCX(source);
  const file = new File([Uint8Array.from(bytes)], 'binding.docx');
  const { book, notes } = await importManuscript(file, new AbortController().signal);
  expect(book.wordPaper).toBeUndefined();
  expect(book.sections[0].body.attrs?.pageSettings).toMatchObject(pageSettings);
  expect(notes).toContainEqual(expect.stringContaining('incomplete or unsupported page dimensions or margins'));
});
