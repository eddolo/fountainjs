// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { EditorState, HTMLExporter, Schema, Selection, StarterKit, createEditor, undo } from '../src';
// @ts-expect-error Standalone Directus interface.
import { commentNodes, commentPlugin } from '../integrations/directus/html-comments.js';
// @ts-expect-error Standalone Directus interface.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { pageBreakNode } from '../integrations/directus/page-break.js';

const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...commentNodes, directus_page_break: pageBreakNode } });
const original = '<!-- draft --><p>Alpha<!-- inline -->Beta</p><!-- break --><p>Gamma</p><!-- pagebreak --><p>End</p>';
function setup(selection: Selection) {
  const plugin = commentPlugin();
  const plugins = [plugin, ...StarterKit.plugins];
  const { doc } = inspectFieldHTML(original, schema);
  return { plugin, editor: createEditor({ schema: schema.spec, plugins, state: EditorState.create({ schema, doc, selection, plugins }) }) };
}
it('retains leading, inline, standalone comments and distinct page breaks in JSON and HTML', () => {
  const result = inspectFieldHTML(original, schema);
  expect(result.exact).toBe(true);
  expect(result.doc.content.map((node: { type: { name: string } }) => node.type.name))
    .toEqual(['html_block_comment','paragraph','html_block_comment','paragraph','directus_page_break','paragraph']);
  expect(HTMLExporter.export(result.doc.child(0), { document: false })).toBe('<!-- draft -->');
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(original);
  expect(inspectFieldHTML(original, new Schema(StarterKit.schema)).exact).toBe(false);
});
it.each([
  [Selection.cursor([1, 2], 0), 'Backspace', original.replace('Alpha', 'Alph')],
  [Selection.cursor([1, 0], 5), 'Delete', original.replace('Beta', 'eta')],
  [Selection.cursor([3, 0], 0), 'Backspace', original.replace('Beta</p><!-- break --><p>Gamma</p>', 'BetaGamma</p><!-- break -->')],
] as const)('deletes adjacent text or joins across hidden comments in one undo', (caret, key, expected) => {
  const { editor, plugin } = setup(caret);
  expect(plugin.spec.props.handleKeyDown(editor, new KeyboardEvent('keydown', {key}))).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(expected);
  expect(undo(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(original);
});
it('accepts copied comments only from a prior copy in this editor', () => {
  const { editor, plugin } = setup(Selection.cursor([1, 0], 0));
  const { doc } = inspectFieldHTML('<p>Copied<!-- from clipboard --></p>', schema);
  expect(plugin.spec.props.handlePasteDocument(editor, doc)).toBe(true);
  expect(serializeField(editor.state.doc)).toContain('CopiedAlpha');
  expect(serializeField(editor.state.doc)).not.toContain('from clipboard');
  plugin.spec.props.transformCopiedDocument(editor, doc);
  expect(plugin.spec.props.handlePasteDocument(editor, doc)).toBeUndefined();
  expect(inspectFieldHTML('<div data-directus-block-comment="">invented</div>', schema).exact).toBe(false);
});
it('leaves the document and selected text intact when a foreign clipboard fragment contains only comments', () => {
  const selection = Selection.range([1, 0], 0, [1, 0], 5);
  const { editor, plugin } = setup(selection);
  const { doc } = inspectFieldHTML('<p><!-- external note --></p>', schema);
  const before = editor.state;
  expect(plugin.spec.props.handlePasteDocument(editor, doc)).toBe(false);
  expect(editor.state).toBe(before);
});
