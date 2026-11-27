// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { AllSelection, createEditor, EditorState, Schema, Selection, StarterKit, toggleBlockWrapper } from '../src';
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

it('binds only opted-in extension buttons and keeps the stock custom formats independent', () => {
  const binding = { title: 'Checked', button: 'review:checked', inline: 'span', attributes: { 'data-editorial-check': '' } };
  const html = '<p><span data-editorial-check="">Check <strong>this</strong></span></p>';
  const active = buildFieldFormats(config, ['review'], JSON.stringify([binding, binding, { ...binding, button: 'bold' }]));
  const inactive = buildFieldFormats(config, [], [binding]);
  expect(active.choices.map((choice: { button?: string }) => choice.button)).toEqual([undefined, 'review:checked']);
  expect(inactive.choices).toEqual(buildFieldFormats(config).choices);
  expect(inactive.key).not.toBe(active.key);
  const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, ...active.marks } });
  const result = inspectFieldHTML(html, schema);
  expect(result.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
  expect(inspectFieldHTML(html, schemaFor(config)).exact).toBe(false);
});

it('retains a grouped custom format across emphasis and JSON reopening without a redundant font mark', () => {
  const schema = schemaFor(JSON.stringify(config));
  const result = inspectFieldHTML(source, schema);
  expect(result.exact).toBe(true);
  expect(result.doc.child(0).child(0).marks.map((mark: { type: { name: string } }) => mark.type.name)).toEqual(['directus_format_0_0']);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(source);
});

it('lifts the selected paragraph of a contributed container while retaining both sides', () => {
  const binding = { title: 'Review callout', button: 'review:callout', container: 'aside', attributes: { 'data-review': 'callout' } };
  const formats = buildFieldFormats([], ['review'], [binding]);
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...formats.nodes } });
  const open = '<aside data-review="callout">';
  const html = open + '<p>Before</p><p><strong>Middle</strong></p><p>After</p></aside>';
  const parsed = inspectFieldHTML(html, schema);
  expect(parsed.exact).toBe(true);
  expect(parsed.doc.child(0).type.name).toBe(formats.choices[0].name);
  expect(inspectFieldHTML(html.replace('callout"', 'legacy"'), schema).exact).toBe(false);
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc: parsed.doc, selection: Selection.cursor([0, 1, 0], 3) }) });
  try {
    expect(toggleBlockWrapper(editor, formats.choices[0].name)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(open + '<p>Before</p></aside><p><strong>Middle</strong></p>' + open + '<p>After</p></aside>');
    expect(editor.state.selection.path).toEqual([1, 0]);
    expect(editor.state.selection.from).toBe(3);
  } finally { editor.destroy(); }
});

it('uses the field option for new callouts and keeps existing values editable after a settings change', () => {
  const binding = { title: 'Review callout', button: 'review:callout', container: 'aside',
    attributes: { 'data-review': 'review' }, attributeOptions: { 'data-review': 'kind' } };
  const configured = buildFieldFormats([], ['review'], [binding], '{"review":{"kind":"urgent"}}');
  const unconfigured = buildFieldFormats([], ['review'], [binding], { review: { kind: ['invalid'] }, other: { kind: 'urgent' } });
  expect(unconfigured.key).toBe(buildFieldFormats([], ['review'], [binding]).key);
  expect(configured.key).not.toBe(unconfigured.key);
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...configured.nodes } });
  const old = '<aside data-review="review"><p>Already reviewed</p></aside>';
  const source = old + '<p>Please review</p>';
  const result = inspectFieldHTML(source, schema);
  expect(result.exact).toBe(true);
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({
    schema, doc: result.doc, selection: Selection.cursor([1, 0], 1),
  }) });
  try {
    expect(toggleBlockWrapper(editor, configured.choices[0].name)).toBe(true);
    const html = old + '<aside data-review="urgent"><p>Please review</p></aside>';
    expect(serializeField(editor.state.doc)).toBe(html);
    expect(serializeField(schema.nodeFromJSON(editor.state.doc.toJSON()))).toBe(html);
    expect(inspectFieldHTML(html, schema).exact).toBe(true);
  } finally { editor.destroy(); }
});

it('round-trips distinct values on an option-bound inline mark and rejects undeclared attributes', () => {
  const binding = { title: 'Checked', button: 'review:checked', inline: 'span',
    attributes: { 'data-check': 'review' }, attributeOptions: { 'data-check': 'kind' } };
  const invalid = { ...binding, attributeOptions: { onclick: 'kind' } };
  expect(buildFieldFormats([], ['review'], [invalid], { review: { kind: true } }).choices).toEqual([]);
  const formats = buildFieldFormats([], ['review'], [binding], { review: { kind: true } });
  const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, ...formats.marks } });
  const newMark = schema.mark(formats.choices[0].name);
  expect(newMark.attrs['data-check']).toBe('true');
  const html = '<p><span data-check="review">Draft</span><span data-check="true">Approved</span></p>';
  expect(inspectFieldHTML(html, schema).output).toBe(html);
});

it.each(['aside', 'section', 'article', 'div'])('reopens a configured %s as its own editable node', tag => {
  const binding = { title: 'Callout', button: 'review:callout', container: tag, classes: 'editorial-callout' };
  const formats = buildFieldFormats([], ['review'], [binding]);
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...formats.nodes } });
  const html = '<' + tag + ' class="editorial-callout"><h2>Title</h2><p>Body</p></' + tag + '>';
  const parsed = inspectFieldHTML(html, schema);
  expect(parsed.exact).toBe(true);
  expect(parsed.doc.child(0).type.name).toBe(formats.choices[0].name);
  expect(serializeField(schema.nodeFromJSON(parsed.doc.toJSON()))).toBe(html);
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
