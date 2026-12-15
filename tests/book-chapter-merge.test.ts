// @vitest-environment node
import { expect, it } from 'vitest';
import { chapterLinkChoices, missingChapterLinks, chapterDestinations, hasIncomingLinks } from '../examples/react-app/src/book-studio/chapter-links';
import { bookContents, contentsChoices, contentsDestinations, missingContentsLinks } from '../examples/react-app/src/book-studio/book-contents';
import { recoverVersion } from '../examples/react-app/src/book-studio/recover-version';
import { mergeChapters } from '../examples/react-app/src/book-studio/merge-chapters';
import { newBook, section, schema } from '../examples/react-app/src/book-studio/project';
import { chapterFootnotes } from '../examples/react-app/src/book-studio/publication-footnotes';

it('offers only unique EPUB heading bookmarks distinct from section openings', () => {
  const book = newBook();
  const heading = (id: string) => schema.node('heading', { level: 2 }, [
    schema.node('html_anchor', { id }), schema.text('Details'),
  ]);
  book.sections[0].body = schema.node('doc', {}, [
    heading('epub-bookmark-1'), heading('epub-bookmark-2'), heading('epub-bookmark-2'),
    heading('custom-3'), heading('epub-bookmark-4'),
  ]).toJSON();
  expect(contentsChoices(book).map(choice => [choice.id, choice.heading])).toEqual([
    ['epub-bookmark-1', false], ['epub-bookmark-4', true],
  ]);
});

it('keeps duplicate contents destinations unresolved while retaining valid nested entries', () => {
  const book = newBook(), other = section('chapter', 'Winter');
  book.sections.push(other);
  const repeated = 'epub-bookmark-1', unique = 'epub-bookmark-2';
  book.sections[0].contentsBookmark = repeated;
  const heading = (id: string) => schema.node('heading', { level: 2 }, [
    schema.node('html_anchor', { id }), schema.text('Readings'),
  ]);
  other.body = schema.node('doc', {}, [heading(repeated), heading(repeated), heading(unique)]).toJSON();
  book.contents = { title: 'Contents', entries: [{ label: 'Stations', target: repeated, children: [
    { label: 'Measurements', target: unique, children: [] },
  ] }] };
  expect(missingContentsLinks(book)).toEqual(['Stations']);
  expect(contentsDestinations(book.sections, true).get(repeated)).toBeUndefined();
  expect(contentsDestinations([other]).has(repeated)).toBe(false);
  expect(bookContents(book)?.entries).toEqual([{ label: 'Stations', children: [
    { label: 'Measurements', target: unique, children: [] },
  ] }]);
  expect(book.contents.entries[0].target).toBe(repeated);
});

it('offers distinct anchors inside a paragraph after a bookmark repair', () => {
  const book = newBook(), chapter = book.sections[0];
  const anchor = (id: string) => schema.node('html_anchor', { id });
  chapter.body = schema.node('doc', {}, [schema.node('paragraph', {}, [
    anchor('start'), schema.text('First reading. '), anchor('repaired'), schema.text('Next reading.'),
    anchor('shared'), anchor('shared'),
  ])]).toJSON();
  const choices = chapterLinkChoices(book, chapter.id, 'repaired');
  expect(choices.selected).toBe('repaired');
  expect([...choices.paragraphs.keys()]).toEqual(['start', 'repaired']);
  expect(choices.paragraphs.get('repaired')?.label).toContain('(#repaired)');
  expect(choices.paragraphs.get('start')?.label).toContain('(#start)');
});

it('offers paragraph bookmarks inside quoted lists but skips widget internals and title pages', () => {
  const book = newBook(), chapter = book.sections[0];
  const paragraph = (id: string) => ({ type: 'paragraph', content: [
    { type: 'html_anchor', attrs: { id } }, { type: 'text', text: 'Field station' },
  ] });
  chapter.body = { type: 'doc', content: [
    { type: 'blockquote', content: [{ type: 'ordered_list', content: [
      { type: 'list_item', content: [paragraph('station')] },
    ] }] },
    { type: 'widget', content: [paragraph('internal')] },
  ] };
  book.sections.push({ ...section('front', 'Title'), titlePage: true,
    body: { type: 'doc', content: [paragraph('cover')] } });
  const choices = chapterLinkChoices(book, chapter.id, 'station');
  expect(choices.selected).toBe('station');
  expect([...choices.paragraphs.keys()]).toEqual(['station']);
});

it('keeps repaired openings distinct from deleted, stale and unresolved links through recovery and merge', () => {
  const book = newBook();
  const first = book.sections[0], second = section('chapter', 'Winter'), deleted = section('chapter', 'Summer');
  book.sections.push(second);
  deleted.contentsBookmark = 'epub-bookmark-999999';
  first.body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lost',
    marks: [{ type: 'link', attrs: { href: '#epub-bookmark-999998' } }] }] }] };
  book.contents = { title: 'Contents', entries: [{ label: 'Notes', target: 'epub-bookmark-999997', children: [] }] };
  const target = contentsChoices(book, deleted).find(item => item.section === second.id)!.id;
  expect(target).not.toMatch(/99999[789]$/);
  second.contentsBookmark = target;
  book.contents = { title: 'Contents', entries: [{ label: 'Notes', target, children: [] }] };
  expect(missingContentsLinks(book)).toEqual([]);
  expect(missingContentsLinks(book, second.id)).toEqual(['Notes']);
  expect(missingChapterLinks(book).get(first.id)).toContain('#epub-bookmark-999998');
  first.body = section('chapter', 'Clean').body;
  const copy = recoverVersion(book, structuredClone(book), new Set([second.id]));
  const { result } = mergeChapters(copy, second.id, true);
  expect(missingContentsLinks(result)).toEqual([]);
  const toc = bookContents(result)!;
  expect(toc.indexOf(toc.entries[0])).toBe(0);
  expect(result.sections[0].body.content?.find(node => node.type === 'heading')?.content?.[0].attrs?.id).toBe(target);
});

it.each([true, false])('tracks the edited leaf past a bookmark and optional title (%s)', keep => {
  const book = newBook(), first = book.sections[0], second = section('chapter', 'Last');
  second.contentsBookmark = 'epub-bookmark-18';
  second.body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Echo' }, { type: 'text', text: 'Echo', marks: [{ type: 'strong' }] },
  ] }] };
  book.sections.push(second);
  const { boundary, movePlace } = mergeChapters(book, second.id, keep);
  const place = { section: second.id, path: [0, 1], offset: 3 };
  expect(movePlace(place)).toEqual({ section: first.id, path: [boundary + Number(keep), keep ? 1 : 2], offset: 3 });
});

it('excludes ambiguous heading bookmarks and reserves unresolved manuscript and contents links', () => {
  const book = newBook();
  const chapter = book.sections[0];
  const heading = (id: string) => ({ type: 'heading', attrs: { level: 2 }, content: [
    { type: 'html_anchor', attrs: { id } }, { type: 'text', text: 'Readings' },
  ] });
  chapter.body = { type: 'doc', content: [heading('same'), heading('same'), heading('epub-bookmark-999999'),
    { type: 'paragraph', content: [{ type: 'text', text: 'Missing',
      marks: [{ type: 'link', attrs: { href: '#epub-bookmark-999998' } }] }] },
  ] };
  book.contents = { title: 'Contents', entries: [{ label: 'Missing', target: 'epub-bookmark-999997', children: [] }] };
  const choices = chapterLinkChoices(book, chapter.id, 'epub-bookmark-999999');
  expect([...choices.headings.keys()]).toEqual(['epub-bookmark-999999']);
  expect(choices.selected).toBe('epub-bookmark-999999');
  expect(choices.nextBookmark).toBe('epub-bookmark-999996');

  const deleted = section('chapter', 'Deleted');
  deleted.body = { type: 'doc', content: [heading('epub-bookmark-999996'),
    { type: 'paragraph', content: [{ type: 'text', text: 'Missing',
      marks: [{ type: 'link', attrs: { href: '#epub-bookmark-999995' } }] }] },
  ] };
  const recovering = chapterLinkChoices(book, chapter.id, '', deleted);
  expect(recovering.headings).toEqual(choices.headings);
  expect(recovering.nextBookmark).toBe('epub-bookmark-999994');
});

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

it.each([true, false])('keeps a chapter link at the join after merging (keep heading %s)', keepTitle => {
  const book = newBook();
  const first = section('chapter', 'River');
  const second = section('chapter', 'Delta');
  const third = section('chapter', 'Index');
  book.sections = [first, second, third];
  const id = chapterDestinations(book, false).get(second.id)!;
  third.body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Read about the delta', marks: [{ type: 'link', attrs: { href: '#' + id } }] },
  ] }] };
  second.body = { type: 'doc', content: [
    { type: 'page_break' },
    { type: 'paragraph', content: [{ type: 'text', text: 'The delta begins here.' }] },
  ] };
  expect(missingChapterLinks(book).size).toBe(0);
  expect(missingChapterLinks({ ...book, sections: [third, first] })).toEqual(new Map([[third.id, new Set(['#' + id])]]));
  expect(hasIncomingLinks(book, second.id)).toBe(true);
  expect(hasIncomingLinks(book, first.id)).toBe(false);
  const { result, boundary, recovery } = mergeChapters(book, second.id, keepTitle);
  expect(missingChapterLinks({ ...result, sections: [...result.sections].reverse() }).size).toBe(0);
  expect(hasIncomingLinks(result, first.id)).toBe(true);
  expect(chapterLinkChoices(result, third.id, id).hint).toContain('bookmark in “River”');
  expect(chapterLinkChoices(book, third.id, id).selected).toBe(id);
  expect(chapterLinkChoices({ ...result, sections: [third] }, third.id, id).hint).toContain('No matching');
  expect(hasIncomingLinks(result, third.id)).toBe(false);
  const blocks = result.sections[0].body.content!;
  const target = blocks[boundary + (keepTitle ? 0 : 1)];
  expect(target.content?.[0]).toEqual({ type: 'html_anchor', attrs: { id } });
  expect(target.content?.[1].text).toBe(keepTitle ? 'Delta' : 'The delta begins here.');
  expect(result.sections[1]).toBe(third);
  expect(recovery.second.body.content?.[1].content).toEqual([{ type: 'text', text: 'The delta begins here.' }]);
});
