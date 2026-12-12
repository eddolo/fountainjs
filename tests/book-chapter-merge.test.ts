// @vitest-environment node
import { expect, it } from 'vitest';
import { mergeChapters } from '../examples/react-app/src/book-studio/merge-chapters';
import { newBook, section, schema } from '../examples/react-app/src/book-studio/project';
import { chapterFootnotes } from '../examples/react-app/src/book-studio/publication-footnotes';

function withNote(title: string, id: string) {
  const item = section('chapter', title);
  item.body = schema.node('doc', {}, [
    schema.node('paragraph', {}, [schema.text('Detail'), schema.node('footnote_reference', { id })]),
    schema.node('footnote_definition', { id }, [schema.node('paragraph', {}, [schema.text(title)])]),
  ]).toJSON();
  return item;
}

it('keeps each imported note with its reference without using a third chapter’s note ID', () => {
  const book = newBook();
  const first = withNote('One', '1'), second = withNote('Two', '1'), third = withNote('Three', '2');
  book.sections = [first, second, third];
  const { result, recovery } = mergeChapters(book, second.id, true);
  const [combined, other] = result.sections;
  expect(other).toBe(third);
  expect(combined.id).toBe(first.id);
  expect([...chapterFootnotes(combined).definitions]).toEqual(['1', '3']);
  expect([...chapterFootnotes(combined).references]).toEqual(['1', '3']);
  expect([...chapterFootnotes(recovery.second).definitions]).toEqual(['1']);
  expect(book.sections).toEqual([first, second, third]);
});

it('keeps a renamed imported heading and its linked contents entry exactly once', () => {
  const book = newBook();
  const item = section('chapter', 'Revised');
  item.titleFromHeading = true;
  item.importedTitle = 'Original';
  item.body = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [
    { type: 'html_anchor', attrs: { id: 'epub-bookmark-2' } },
    { type: 'text', text: 'Revised', marks: [{ type: 'em' }] },
  ] }] };
  book.sections.push(item);
  book.contents = { title: 'Contents', entries: [{ label: 'Original', target: 'epub-bookmark-2', children: [] }] };
  const { result, recovery } = mergeChapters(book, item.id, true);
  expect(result.sections[0].body.content?.filter(node => node.type === 'heading')).toEqual(item.body.content);
  expect(result.contents?.entries[0].label).toBe('Revised');
  expect(recovery.contents?.entries[0].label).toBe('Original');
});

it('declines incompatible section settings and front matter without changing the draft', () => {
  const book = newBook();
  const first = book.sections[0], second = section('chapter', 'Two');
  book.sections.push(second);
  second.direction = 'rtl';
  expect(() => mergeChapters(book, second.id, true)).toThrow('reading direction');
  first.kind = 'front';
  expect(() => mergeChapters(book, second.id, true)).toThrow('consecutive chapters');
  expect(book.sections).toEqual([first, second]);
});
