// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { AllSelection, createEditor, EditorState, Schema, StarterKit } from '../src';
import { fontSize } from '../src/text-style';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { buildFieldFormats } from '../integrations/directus/custom-formats.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { directedTextBlocks, inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { toggleBlockFormat, withBlockFormats } from '../integrations/directus/block-formats.js';

const notice = { title: 'Notice', inline: 'span', classes: 'notice', attributes: { title: 'Editorial' }, styles: { 'font-size': '20px' } };
const config = [{ title: 'Editorial', items: [notice] }];
function schemaFor(formats: unknown) {
  return new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, font_size: fontSize, ...buildFieldFormats(formats).marks } });
}
const source = '<p><span class="notice" title="Editorial" style="font-size: 20px;">Check <strong>this</strong></span> today</p>';

it('retains a grouped custom format across emphasis and JSON reopening without a redundant font mark', () => {
  const schema = schemaFor(JSON.stringify(config));
  const result = inspectFieldHTML(source, schema);
  expect(result.exact).toBe(true);
  expect(result.doc.child(0).child(0).marks.map((mark: { type: { name: string } }) => mark.type.name)).toEqual(['directus_format_0_0']);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(source);
});

it('round-trips block metadata alongside field alignment and preserves source review for unknown markup', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: withBlockFormats({ ...StarterKit.schema.nodes, ...directedTextBlocks }) });
  const html = '<h2 class="lead" data-stage="ready" style="text-align: center;">Release</h2>';
  const parsed = inspectFieldHTML(html, schema);
  expect(parsed.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(parsed.doc.toJSON()))).toBe(html);
  expect(inspectFieldHTML(html.replace('data-stage', 'custom-stage'), schema).exact).toBe(false);
  expect(buildFieldFormats([{ title: 'Mixed', selector: 'p,section', classes: 'lead' }]).choices).toEqual([]);
});

it('reviews stored HTML when a field definition changes or the source has extra attributes', () => {
  const replacement = [{ title: 'Editorial', items: [{ ...notice, classes: 'urgent' }] }];
  expect(buildFieldFormats(replacement).key).not.toBe(buildFieldFormats(config).key);
  expect(inspectFieldHTML(source, schemaFor(replacement)).exact).toBe(false);
  expect(inspectFieldHTML(source.replace('class="notice"', 'class="notice" lang="en"'), schemaFor(config)).exact).toBe(false);
  expect(buildFieldFormats('{').choices).toEqual([]);
});

it('keeps a list item’s required first paragraph and the trailing empty paragraph on select all', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: withBlockFormats({ ...StarterKit.schema.nodes, ...directedTextBlocks }) });
  const doc = inspectFieldHTML('<p>Lead</p><ul><li><p>Item</p></li></ul><p></p>', schema).doc;
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc, selection: new AllSelection(doc) }) });
  const format = buildFieldFormats([{ title: 'Section', block: 'h2', classes: 'lead' }]).choices[0].block;
  try {
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe('<h2 class="lead">Lead</h2><ul><li><p>Item</p></li></ul><p></p>');
  } finally { editor.destroy(); }
});
