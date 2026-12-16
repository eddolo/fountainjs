// @vitest-environment node
import { expect, it } from 'vitest';
import { createEditor, Selection } from 'fountainjs-editor';
import { bookKit, schema, section } from '../examples/react-app/src/book-studio/project';
import { splitChapter } from '../examples/react-app/src/book-studio/split-chapter';
import { chapterFootnotes, separateSplitFootnotes } from '../examples/react-app/src/book-studio/publication-footnotes';

it('remaps only conflicting notes crossing the cut and reserves outstanding references in either direction', () => {
  const part = (refs: string[], notes: string[]) => ({
    ...section('chapter', 'Field notes'),
    body: schema.node('doc', {}, [
      schema.node('paragraph', {}, refs.map(id => schema.node('footnote_reference', { id }))),
      ...notes.map(id => schema.node('footnote_definition', { id }, [schema.node('paragraph', {}, [schema.text(id)])])),
    ]).toJSON(),
  });
  const left = part(['1', '3', '4'], ['2', '4']);
  const right = part(['2'], ['1', '3']);
  const other = part(['5'], ['1', '2', '4']);
  const [first, next] = separateSplitFootnotes(left, right, [other]);
  expect(chapterFootnotes(first).references).toEqual(new Set(['7', '3', '4']));
  expect(chapterFootnotes(first).definitions).toEqual(new Set(['6', '4']));
  expect(chapterFootnotes(next).references).toEqual(new Set(['6']));
  expect(chapterFootnotes(next).definitions).toEqual(new Set(['7', '3']));
  expect(left.body.content![0].content![0].attrs?.id).toBe('1');
  expect(right.body.content![0].content![0].attrs?.id).toBe('2');
});

it('rejects a chapter break inside a character even when formatting changes there', () => {
  const source = section('chapter', 'Source');
  source.body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Cafe' }, { type: 'text', text: '\u0301 noir', marks: [{ type: 'em' }] },
  ] }] };
  const editor = createEditor({ schema: bookKit.schema, content: source.body });
  try {
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    expect(() => splitChapter(source, editor.state, 'Next')).toThrow(/edge of the character/);
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([0, 1], 1)));
    const { first, next } = splitChapter(source, editor.state, 'Next');
    expect(first.body.content![0].content![1].text).toBe('\u0301');
    expect(next.body.content![0].content![0].text).toBe(' noir');
  } finally { editor.destroy(); }
});

function draft(selection: Selection) {
  const source = section('chapter', 'Source');
  source.direction = 'rtl';
  source.language = 'ar';
  source.importedSectionIndex = 3;
  source.body = { type: 'doc', content: [
    { type: 'paragraph', attrs: { align: 'center' }, content: [
      { type: 'text', text: 'abc📚def', marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] },
    ] },
    { type: 'heading', attrs: { level: 2 }, content: [
      { type: 'html_anchor', attrs: { id: 'epub-bookmark-1' } },
      { type: 'text', text: 'After' },
    ] },
  ] };
  const editor = createEditor({ schema: bookKit.schema, content: source.body });
  try {
    editor.dispatch(editor.state.createTransaction().setSelection(selection));
    source.body = editor.state.doc.toJSON();
    return splitChapter(source, editor.state, 'Chapter 2');
  } finally { editor.destroy(); }
}

it('carries paragraph formatting and language across a split without cloning the imported identity', () => {
  const { first, next } = draft(Selection.cursor([0, 0], 5));
  expect(first.body.content![0].content![0].text).toBe('abc📚');
  expect(next.body.content![0].content![0].text).toBe('def');
  for (const item of [first, next]) {
    expect(item.body.content![0].attrs?.align).toBe('center');
    expect(item.body.content![0].content![0].marks![0].attrs?.href).toBe('https://example.org/');
    expect(item.language).toBe('ar');
    expect(item.direction).toBe('rtl');
  }
  expect(first.id).not.toBe(next.id);
  expect(first.importedSectionIndex).toBe(3);
  expect(next.importedSectionIndex).toBeUndefined();
});

it('maps the last edit across a cut in a marked run and the following bookmarked heading', () => {
  const { first, next, movePlace } = draft(Selection.cursor([0, 0], 5));
  const original = { section: first.id, path: [0, 0], offset: 2 };
  expect(movePlace(original)).toEqual(original);
  expect(movePlace({ ...original, offset: 5 })).toEqual({ section: next.id, path: [0, 0], offset: 0 });
  expect(movePlace({ ...original, offset: 7 })).toEqual({ section: next.id, path: [0, 0], offset: 2 });
  expect(movePlace({ ...original, path: [1, 1] })).toEqual({ section: next.id, path: [1, 1], offset: 2 });
});

it('moves an opening bookmark with its heading and makes the heading the title', () => {
  const { first, next } = draft(Selection.cursor([1, 1], 0));
  expect(first.body.content).toHaveLength(1);
  expect(next.title).toBe('After');
  expect(next.titleFromHeading).toBe(true);
  expect(next.body.content![0].content![0].attrs?.id).toBe('epub-bookmark-1');
});

it('rejects ranges, empty halves, partial headings and broken Unicode', () => {
  expect(() => draft(new Selection([0, 0], 1, 3))).toThrow('Place the cursor');
  expect(() => draft(Selection.cursor([0, 0], 0))).toThrow('between');
  expect(() => draft(Selection.cursor([1, 1], 5))).toThrow('between');
  expect(() => draft(Selection.cursor([1, 1], 1))).toThrow('heading');
  expect(() => draft(Selection.cursor([0, 0], 4))).toThrow('character');
});

it('promotes a formatted paragraph with its bookmark, regardless of caret position', () => {
  const source = section('chapter', 'One');
  const title = { type: 'paragraph', attrs: { align: 'center' }, content: [
    { type: 'html_anchor', attrs: { id: 'epub-bookmark-7' } },
    { type: 'text', text: 'Second', marks: [{ type: 'strong' }] },
    { type: 'text', text: ' chapter' },
  ] };
  source.body = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'One' }] }, title,
    { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
  ] };
  const editor = createEditor({ schema: bookKit.schema, content: source.body });
  try {
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([1, 2], 3)));
    const { first, next } = splitChapter(source, editor.state, 'Fallback', 'title');
    expect(first.body.content).toHaveLength(1);
    expect(next.title).toBe('Second chapter');
    expect(next.titleFromHeading).toBe(true);
    expect(next.body.content![0]).toEqual({ ...title, type: 'heading', attrs: { align: 'center', level: 2 } });
    expect(next.body.content![1].content![0].text).toBe('After');
    expect(source.body.content![1].type).toBe('paragraph');
  } finally { editor.destroy(); }
});
