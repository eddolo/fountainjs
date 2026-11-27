// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { EditorState, Schema, Selection, StarterKit, createEditor, splitBlock, undo } from '../src';
// @ts-expect-error Standalone Directus interface.
import { withContainerParagraphs } from '../integrations/directus/container-paragraphs.js';
// @ts-expect-error Standalone Directus interface.
import { directedTextBlocks, inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { imageNodes } from '../integrations/directus/images.js';
// @ts-expect-error Standalone Directus interface.
import { tableNodes } from '../integrations/directus/tables.js';

const spec = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...tableNodes, ...imageNodes,
  ...directedTextBlocks, paragraph: withContainerParagraphs(directedTextBlocks.paragraph) } };
const schema = new Schema(spec);
const table = '<table style="min-width: 50px;"><colgroup><col style="min-width: 25px;"><col style="min-width: 25px;"></colgroup><tbody><tr>'
  + '<th colspan="1" rowspan="1">Bare</th><td colspan="1" rowspan="1"><p>Wrapped</p></td></tr></tbody></table>';

it.each([
  '<ul><li><strong>Bare</strong><ol><li>Nested</li></ol></li><li><p>Wrapped</p></li><li></li></ul>',
  '<blockquote>Bare<p>Second</p></blockquote><blockquote><p></p><p>Kept</p></blockquote>',
  '<ul><li><p style="text-align: center;">Centered</p></li></ul>',
  '<ul><li>See <img src="/assets/logo.png" alt="Logo"> below.</li></ul>',
  table,
])('round-trips Directus container paragraphs in %s', html => {
  const result = inspectFieldHTML(html, schema);
  expect(result?.output).toBe(html);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
});

it('leaves the original list wrapper in place and uses bare HTML for the new list item', () => {
  const original = '<ul><li><p>First</p></li></ul><p>End</p>';
  const { doc } = inspectFieldHTML(original, schema);
  const plugins = StarterKit.plugins;
  const editor = createEditor({ schema: spec, plugins, state: EditorState.create({
    schema, doc, plugins, selection: Selection.cursor([0, 0, 0, 0], 5),
  }) });
  try {
    expect(splitBlock(editor)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe('<ul><li><p>First</p></li><li></li></ul><p>End</p>');
    expect(undo(editor)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(original);
  } finally { editor.destroy(); }
});

it('asks to review an unwrapped source item when the compatibility option is off', () => {
  const ordinary = new Schema({ ...spec, nodes: { ...spec.nodes, paragraph: directedTextBlocks.paragraph } });
  expect(inspectFieldHTML('<ul><li>Bare</li></ul>', ordinary).exact).toBe(false);
});
