import { expect, it } from 'vitest';
import { importDOCX } from 'fountainjs-editor/docx';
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
