import { crc32 } from 'node:zlib';
import { unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import { chartFromText } from 'fountainjs-editor/charts';
import { chartPNG, restoreBookCharts } from '../examples/react-app/src/book-studio/epub-charts';
import { newBook, schema } from '../examples/react-app/src/book-studio/project';
import { imagePath, makeEPUB } from './fixtures/epub-fixture';

const png = unzipSync(makeEPUB())[imagePath]!;
const chart = chartFromText(schema, 'Month,Gain\nApril,-4\nMay,17', { title: 'Monthly change', kind: 'line' })
  .withAttrs({ targetValue: 9, targetLabel: 'Goal', kind: 'line', csvURL: 'https://example.org/feed.csv' });
const alt = 'Monthly change. Values in the accompanying table.';

async function reopen(data: Uint8Array, caption = '') {
  const book = newBook();
  const attrs = { src: 'data:image/png;base64,' + Buffer.from(data).toString('base64'), alt, caption };
  const image = schema.node('image_super', attrs);
  const section = book.sections[0];
  section.body = schema.node('doc', {}, [...chart.content, image]).toJSON();
  const notes = new Set<string>();
  await restoreBookCharts(book, notes);
  return { nodes: schema.nodeFromJSON(section.body).content, notes: [...notes] };
}

it('binds chart settings to visible values and a PNG without storing feed credentials or a second table', async () => {
  const tagged = await chartPNG(chart, alt, png, []);
  const bytes = Buffer.from(tagged);
  const end = 41 + bytes.readUInt32BE(33);
  expect(bytes.readUInt32BE(end)).toBe(crc32(bytes.subarray(37, end)));
  expect(bytes.toString('utf8', 41, end)).not.toMatch(/April|May|feed\.csv/u);
  const { nodes } = await reopen(tagged);
  expect(nodes).toHaveLength(1);
  expect(nodes[0].type.name).toBe('bar_chart');
  expect(nodes[0].attrs).toMatchObject({ kind: 'line', targetValue: 9, targetLabel: 'Goal', csvURL: null });
  expect(nodes[0].textContent).toBe(chart.textContent);
});

it('keeps both blocks after changes to the PNG, its metadata or its caption', async () => {
  const tagged = await chartPNG(chart, alt, png, []);
  const corrupt = tagged.slice();
  corrupt[45] ^= 1;
  const changed = tagged.slice();
  changed[changed.length - 14] ^= 1;
  for (const result of [await reopen(corrupt), await reopen(changed), await reopen(tagged, 'Credit: M. Jones')]) {
    expect(result.nodes.map(node => node.type.name)).toEqual(['paragraph', 'table', 'image_super']);
    expect(result.notes).toEqual([expect.stringContaining('Kept the picture and table separate')]);
  }
  expect((await reopen(png)).notes).toEqual([]);
});
