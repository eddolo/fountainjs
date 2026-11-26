// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createEditor, HTMLExporter, HTMLImporter, Schema, Selection, StarterKit } from '../src';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { directedTextBlocks, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { directusLink } from '../integrations/directus/links.js';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { clearFormatting } from '../integrations/directus/clear-formatting.js';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { applyDirection } from '../integrations/directus/direction.js';

it('clears a selection in imported Directus markup while retaining its neighbouring link text', () => {
  const spec = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks }, marks: { ...StarterKit.schema.marks, link: directusLink } };
  const html = '<h2 dir="ltr"><em>Release</em> <a href="/guide"><strong>field guide</strong></a></h2>';
  const doc = HTMLImporter.parse(html, new Schema(spec));
  expect(serializeField(doc)).toBe(html);
  const editor = createEditor({ schema: spec, content: doc.toJSON() });
  editor.dispatch(editor.createTransaction().setSelection(new Selection([0, 2], 6, 11)));
  expect(clearFormatting(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<p><em>Release</em> <a href="/guide"><strong>field </strong></a>guide</p>');
});

it('preserves separately authored implicit and explicit alignments within one document', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks } });
  const html = '<blockquote><h2 dir="rtl">عنوان</h2><p dir="ltr" style="text-align:start">Left</p></blockquote>';
  expect(serializeField(HTMLImporter.parse(html, schema))).toBe(html);
});

it('reopens stock alignment alongside compact formatting without rewriting either block', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks } });
  const html = '<h2 style="text-align: left;" dir="rtl">عنوان</h2><p style="text-align: center;"><strong>Intro</strong></p><p style="text-align:right">Notes</p>';
  expect(serializeField(HTMLImporter.parse(html, schema))).toBe(html);
});

it('reopens both stock attribute orders without giving either field a pending edit', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks } });
  const html = '<p dir="rtl" style="text-align: center;">One</p><p style="text-align: center;" dir="rtl">Two</p>';
  expect(serializeField(HTMLImporter.parse(html, schema))).toBe(html);
});

it('preserves paragraph spacing once when changing the reading direction of a laid-out heading', () => {
  const spec = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks } };
  const schema = new Schema(spec);
  const block = schema.node('heading', { level: 2, layout: { unit: 'pt', spacingGroup: 'report', spacingBefore: 12 } }, [schema.text('Abstract')]);
  const editor = createEditor({ schema: spec, content: schema.node('doc', {}, [block]).toJSON() });
  editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
  expect(applyDirection(editor, 'rtl')).toBe(true);
  const expected = HTMLExporter.export(editor.state.doc, { document: false }).replace(';text-align:start', '');
  expect(serializeField(editor.state.doc)).toBe(expected);
});

it('keeps Fountain layout and explicit emphasis when an author aligns a richer imported block', () => {
  const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks } });
  const block = schema.node('heading', { level: 2, align: 'left', alignExplicit: true, directusAlignment: true,
    emphasis: 'explicit', layout: { unit: 'pt', spacingBefore: 12 } }, [schema.text('Abstract')]);
  const doc = schema.node('doc', {}, [block]);
  expect(serializeField(doc)).toBe(HTMLExporter.export(doc, { document: false }));
});

it('retains the numbers of unselected ordered list items after clearing the middle item', () => {
  const schema = new Schema(StarterKit.schema);
  const html = '<ol start="3"><li><p>Three</p></li><li><p>Four</p></li><li><p>Five</p></li></ol>';
  const editor = createEditor({ schema: StarterKit.schema, content: HTMLImporter.parse(html, schema).toJSON() });
  editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 1, 0, 0], 2)));
  expect(clearFormatting(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<ol start="3"><li><p>Three</p></li></ol><p>Four</p><ol start="5"><li><p>Five</p></li></ol>');
});

it('retains the editing selection when its paragraph leaves the end of a wrapper', () => {
  const schema = new Schema(StarterKit.schema);
  const html = '<blockquote><p>Keep</p><p><strong>Lift this</strong></p></blockquote>';
  const editor = createEditor({ schema: StarterKit.schema, content: HTMLImporter.parse(html, schema).toJSON() });
  editor.dispatch(editor.createTransaction().setSelection(new Selection([0, 1, 0], 0, 9)));
  expect(clearFormatting(editor)).toBe(true);
  expect(editor.state.selection.eq(new Selection([1, 0], 0, 9))).toBe(true);
});
