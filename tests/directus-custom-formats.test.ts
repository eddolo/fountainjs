// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit } from '../src';
import { fontSize } from '../src/text-style';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { buildFieldFormats } from '../integrations/directus/custom-formats.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';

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

it('reviews stored HTML when a field definition changes or the source has extra attributes', () => {
  const replacement = [{ title: 'Editorial', items: [{ ...notice, classes: 'urgent' }] }];
  expect(buildFieldFormats(replacement).key).not.toBe(buildFieldFormats(config).key);
  expect(inspectFieldHTML(source, schemaFor(replacement)).exact).toBe(false);
  expect(inspectFieldHTML(source.replace('class="notice"', 'class="notice" lang="en"'), schemaFor(config)).exact).toBe(false);
  expect(buildFieldFormats('{').choices).toEqual([]);
});
