// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { HTMLExporter, Schema, StarterKit } from '../src';
import { fontFamily, fontSize } from '../src/text-style';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { directusLink } from '../integrations/directus/links.js';

const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks,
  link: directusLink, font_family: fontFamily, font_size: fontSize } });
const style = '<span style="font-family: &quot;Courier New&quot;, Courier, monospace; font-size: 24px;">';
const linked = '<a href="/guide">';

it.each([
  style + 'Plain <strong>bold</strong> plain</span>',
  linked + style + 'one <em>two</em></span></a>' + style + ' outside</span>',
  style + 'first</span> unstyled ' + style + 'last</span>',
  '<span style="font-family: serif;">one</span><span style="font-size: 18pt;">two</span>',
])('retains stock style boundaries through field import and JSON reopening: %s', fragment => {
  const source = '<p>' + fragment + '</p>';
  const result = inspectFieldHTML(source, schema);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(source);
});

it('keeps unrepresented span attributes under source review', () => {
  expect(inspectFieldHTML('<p><span title="Author note" style="font-size: 24px;">Title</span></p>', schema)?.exact).toBe(false);
});

it('keeps conventional HTML export independent of the Directus spelling', () => {
  const doc = inspectFieldHTML('<p>' + style + 'x</span></p>', schema).doc;
  expect(HTMLExporter.export(doc, { document: false })).toContain('font-size:24px');
});
