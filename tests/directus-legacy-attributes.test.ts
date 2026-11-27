// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit } from '../src';
// @ts-expect-error Standalone Directus interface.
import { withContainerParagraphs } from '../integrations/directus/container-paragraphs.js';
// @ts-expect-error Standalone Directus interface.
import { directedTextBlocks, inspectFieldHTML } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { createMediaNode, parseMediaEmbed, storedMediaFrame } from '../integrations/directus/media.js';
// @ts-expect-error Standalone Directus interface.
import { createTableNodes } from '../integrations/directus/tables.js';

function fieldSchema(keepLegacy: boolean, noContainerParagraphs = false) {
  return new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...createTableNodes(keepLegacy),
    ...directedTextBlocks,
    paragraph: noContainerParagraphs ? withContainerParagraphs(directedTextBlocks.paragraph) : directedTextBlocks.paragraph,
    directus_media: createMediaNode(keepLegacy) } });
}

const table = '<table border="1" cellpadding="4" cellspacing="0" width="100%" frame="box" rules="all" summary="Prices" style="min-width: 145px;">'
  + '<colgroup><col style="min-width: 25px;"><col style="width: 120px;"></colgroup><tbody>'
  + '<tr valign="top" align="left" bgcolor="#ffffff" height="20">'
  + '<th scope="col" abbr="N" width="50%" valign="bottom" align="right" bgcolor="#dddddd" nowrap="" colspan="1" rowspan="1"><p>Name</p></th>'
  + '<td headers="h1" height="10" valign="middle" align="center" bgcolor="#cccccc" colspan="1" rowspan="1" colwidth="120"><p>Value</p></td>'
  + '</tr></tbody></table>';
const frame = '<iframe frameborder="0" allow="fullscreen" allowfullscreen="" scrolling="no" marginwidth="0" marginheight="0" src="about:blank" width="280" height="100"></iframe>';

it('keeps legacy cell attributes separate from column widths and paragraph alignment', () => {
  const result = inspectFieldHTML(table, fieldSchema(true));
  expect(result?.output).toBe(table);
  expect(result?.exact).toBe(true);
  const row = result.doc.child(0).child(0);
  expect(row.child(0).attrs.directusLegacyAttrs).toMatchObject({ width: '50%', align: 'right', nowrap: '' });
  expect(row.child(0).child(0).attrs.align).toBe('left');
  expect(row.child(1).attrs.colwidth).toEqual([120]);
});

it('retains a cell style and bare cell text without setting paragraph alignment', () => {
  const styled = table.replace('colwidth="120"><p>Value</p>', 'colwidth="120" style="text-align: right;">Value');
  expect(inspectFieldHTML(styled, fieldSchema(true, true))?.output).toBe(styled);
});

it('preserves legacy attributes in the proposed normalization of a plain old table', () => {
  const raw = table.replace(/ style="min-width: 145px;"><colgroup>.*?<\/colgroup>/, '>');
  const result = inspectFieldHTML(raw, fieldSchema(true));
  expect(result?.exact).toBe(false);
  expect(result?.output).toBe(table);
});

it('preserves legacy frame options, attribute order and an inert blank source', () => {
  const schema = fieldSchema(true);
  const result = inspectFieldHTML(frame, schema);
  expect(result?.exact).toBe(true);
  const attrs = parseMediaEmbed(frame, true);
  expect(storedMediaFrame(attrs, true)).toBe(frame);
  const changed = schema.node('directus_media', { ...attrs, width: 360 });
  expect(storedMediaFrame(changed.attrs, true)).toBe(frame.replace('280', '360'));
  expect(inspectFieldHTML(frame, fieldSchema(false))?.exact).toBe(false);
});

it('keeps unrecognized media attributes in source review', () => {
  const unsupported = frame.replace('width="280"', 'width="280" data-unmodeled="kept" itemprop="example"');
  expect(parseMediaEmbed(unsupported, true)).toBe(false);
  expect(inspectFieldHTML(unsupported, fieldSchema(true))?.exact).toBe(false);
});
