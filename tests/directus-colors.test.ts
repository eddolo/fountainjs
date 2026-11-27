// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit } from '../src';
import { fontFamily, fontSize } from '../src/text-style';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { fieldColors } from '../integrations/directus/colors.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { directusLink } from '../integrations/directus/links.js';

const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks,
  ...fieldColors, font_family: fontFamily, font_size: fontSize, link: directusLink } });
const stock = '<span style="background-color: rgb(255, 194, 59); color: rgb(102, 68, 255); font-family: serif; font-size: 24px;">';

it.each([
  stock + 'Regular <strong>bold</strong> regular</span>',
  '<a href="/accounts">' + stock + 'Linked <em>budget</em></span></a>',
  '<span style="color: #A1B2C3;">Host</span><span style="color:#a1b2c3">Fountain</span>',
  '<mark style="background-color:#fff3a3;color:inherit">Earlier highlight</mark> ' + stock + 'New</span>',
])('preserves host and earlier Fountain colors through JSON reopening: %s', fragment => {
  const original = '<p>' + fragment + '</p>';
  const result = inspectFieldHTML(original, schema);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(original);
});

it.each(['color: var(--brand);', 'color: rgba(1, 2, 3, 0.5);', 'color: #123456; opacity: 0.5;'])(
  'routes unrepresented CSS through source review: %s', style => {
    expect(inspectFieldHTML('<p><span style="' + style + '">Retain</span></p>', schema)?.exact).toBe(false);
  });
