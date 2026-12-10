// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { EditorState, NodeSelection, RangeSelection, Schema, Selection, StarterKit, createEditor, undo } from '../src';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { directusLink, linkSelection, writeLink } from '../integrations/directus/links.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { imageNodes } from '../integrations/directus/images.js';

const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, link: directusLink } });
const source = '<p>Read <strong>our</strong> guide</p><p>before Friday.</p>';
const href = { href: '/guide' };
function field(html = source, selection = Selection.range([0, 1], 0, [1, 0], 6)) {
  const { doc } = inspectFieldHTML(html, schema);
  return createEditor({ schema: schema.spec, plugins: StarterKit.plugins,
    state: EditorState.create({ schema, doc, plugins: StarterKit.plugins, selection }) });
}

it('links formatted text across paragraphs in one undo and rejects a stale drawer', () => {
  const editor = field();
  const range = linkSelection(editor);
  expect(range.text).toBe('our guidebefore');
  expect(writeLink(editor, range, href, range.text)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<p>Read <a href="/guide"><strong>our</strong> guide</a></p><p><a href="/guide">before</a> Friday.</p>');
  expect(writeLink(editor, range, href, 'stale label')).toBe(false);
  expect(undo(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(source);
});

it('replaces the selected range with one linked label and preserves both outside edges', () => {
  const editor = field();
  expect(writeLink(editor, linkSelection(editor), href, 'this')).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<p>Read <a href="/guide">this</a> Friday.</p>');
});

it('retains the direction of a backward selection when marking and unlinking across blocks', () => {
  const editor = field();
  const start = 6; // After "Read " in the first paragraph.
  const end = editor.state.doc.child(0).nodeSize + 1 + 'before'.length;
  const selection = new RangeSelection(editor.state.doc, end, start);
  editor.dispatch(editor.createTransaction().setSelection(selection));
  const range = linkSelection(editor);
  expect(writeLink(editor, range, href, range.text)).toBe(true);
  expect(editor.state.selection.eq(selection)).toBe(true);
  const linked = linkSelection(editor);
  expect(linked.active.attrs.href).toBe('/guide');
  expect(writeLink(editor, linked, null)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(source);
});

it('refuses a text replacement that spans an atomic block or selects only a structural gap', () => {
  const editor = field('<p>Keep</p><hr><p>both</p>', Selection.range([0, 0], 1, [2, 0], 2));
  expect(linkSelection(editor)).toBeNull();
  const boundary = editor.state.doc.child(0).nodeSize;
  editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, boundary, boundary)));
  expect(linkSelection(editor)).toBeNull();
});

it('opens the existing link when a selection touches adjacent text without selecting any of it', () => {
  const original = '<p>Read <a href="/guide">the <strong>guide</strong></a> today.</p>';
  const editor = field(original, Selection.range([0, 0], 5, [0, 3], 0));
  const range = linkSelection(editor);
  expect(range.active?.attrs.href).toBe('/guide');
  expect(range.text).toBe('the guide');
  expect(writeLink(editor, range, { href: '/updated' }, range.text)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(original.replace('/guide', '/updated'));
  expect(undo(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(original);
});

it.each(['image', 'text', 'range'])('edits one link around text and artwork from its %s selection', target => {
  const fieldSchema = new Schema({ ...schema.spec, nodes: { ...schema.spec.nodes, ...imageNodes } });
  const artwork = '<img src="/assets/logo.png" alt="Logo">';
  const contents = '<strong>Open</strong>' + artwork + ' guide';
  const original = '<p>See <a href="/guide">' + contents + '</a> or <a href="/guide">help</a>.</p>';
  const { doc, exact } = inspectFieldHTML(original, fieldSchema);
  expect(exact).toBe(true);
  const selection = target === 'image' ? new NodeSelection(doc, [0, 2]) : target === 'text'
    ? Selection.cursor([0, 1], 2) : Selection.range([0, 1], 1, [0, 3], 3);
  const editor = createEditor({ schema: fieldSchema.spec, plugins: StarterKit.plugins,
    state: EditorState.create({ schema: fieldSchema, doc, plugins: StarterKit.plugins, selection }) });
  try {
    const range = linkSelection(editor);
    expect(range?.active?.attrs.href).toBe('/guide');
    expect(writeLink(editor, range, { href: '/new' }, 'text only')).toBe(false);
    expect(serializeField(editor.state.doc)).toBe(original);
    expect(writeLink(editor, range, { href: '/new' })).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(original.replace('/guide', '/new'));
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(writeLink(editor, linkSelection(editor), null)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(original.replace('<a href="/guide">' + contents + '</a>', contents));
    expect(undo(editor)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(original.replace('/guide', '/new'));
  } finally { editor.destroy(); }
});
