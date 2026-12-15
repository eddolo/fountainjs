import { expect, it } from 'vitest';
import { newBook, section } from '../examples/react-app/src/book-studio/project';
import { checkLinksAndImages } from '../examples/react-app/src/book-studio/publication';

it('flags blank chapter bodies but keeps artwork, imported heading pairs and intentional front and back matter', () => {
  const book = newBook();
  const heading = (title: string, index: number) => ({
    ...section('chapter', title), titleFromHeading: true, importedSectionIndex: index,
    body: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] }] },
  });
  const first = { ...heading('Part one', 0), leadsIntoHeading: true };
  const second = heading('Opening', 1);
  const art = section('chapter', 'Illustration');
  art.body = { type: 'doc', content: [{ type: 'image_super', attrs: { src: '/plate.png', alt: 'Plate' } }] };
  const divider = section('chapter', 'Notes');
  divider.body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'html_anchor', attrs: { id: 'bookmark' } }, { type: 'text', text: '  ' }] },
    { type: 'horizontal_rule' }, { type: 'page_break' },
  ] };
  book.sections = [section('front', 'Front'), first, second, art, divider, section('back', 'Back')];
  expect(checkLinksAndImages(book).emptyChapters).toEqual([second, divider]);
  book.sections = [first, art, second];
  expect(checkLinksAndImages(book).emptyChapters).toEqual([first, second]);
});
