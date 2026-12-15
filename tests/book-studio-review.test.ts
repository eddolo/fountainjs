import { expect, it } from 'vitest';
import { validateBookXML } from '../examples/react-app/src/book-studio/book-contents';
import { newBook, section } from '../examples/react-app/src/book-studio/project';
import { checkLinksAndImages, validatePublication } from '../examples/react-app/src/book-studio/publication';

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

it('flags invisible chapter text without changing multilingual text or optional blank fields', () => {
  const book = newBook();
  book.author = 'A\u200dB';
  book.additionalAuthors = ' \n\u200eName\u200f\n';
  book.contentsHeading = ' ';
  const chapter = book.sections[0];
  chapter.contentsLabel = ' ';
  const text = ' \u00a0\u200b\u200d\u200c\u2060\ufeff\u200e\u200f\u00ad\ufe0f';
  chapter.body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
  const before = JSON.stringify(book);
  validatePublication(book);
  expect(checkLinksAndImages(book).emptyChapters).toEqual([chapter]);
  expect(JSON.stringify(book)).toBe(before);
  for (const field of ['title', 'author', 'additionalAuthors', 'contentsHeading'] as const) {
    expect(() => validatePublication({ ...book, [field]: text })).toThrow(/visible/);
  }
  for (const field of ['title', 'contentsLabel'] as const) {
    expect(() => validatePublication({ ...book, sections: [{ ...chapter, [field]: text }] })).toThrow(/visible/);
  }
});

it('distinguishes untouched imported navigation from a new invisible nested label', () => {
  const book = newBook();
  const contents = (label: string) => ({ title: 'Contents', entries: [
    { label: 'Part one', children: [{ label, target: 'opening', children: [] }] },
  ] });
  const prior = contents('\u200b');
  book.contents = prior;
  expect(() => validateBookXML(book, 'original-layout', book, prior)).not.toThrow();
  for (const format of ['EPUB', 'Word'] as const)
    expect(() => validateBookXML(book, format)).toThrow(/entry 1\.1/);
  book.contents = contents('\u200c');
  expect(() => validateBookXML(book, 'original-layout', book, prior)).toThrow(/entry 1\.1/);
  book.contents = contents('A\u200cB');
  expect(() => validateBookXML(book, 'original-layout', book, prior)).not.toThrow();
});
