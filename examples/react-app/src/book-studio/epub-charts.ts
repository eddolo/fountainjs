import { exportChartImage, exportChartSVG } from 'fountainjs-editor/charts';
import type { Node, NodeJSON } from 'fountainjs-editor';
import { decodeBase64, encodeBase64 } from '../../../../src/core/base64';
import { schema, type Book } from './project';

// Private, ancillary, unsafe-to-copy PNG chunk immediately after IHDR.
// Readers can ignore it. No hidden copy of the table, URLs or workbook.
const tag = 'fjCH';
const offset = 33;
const prefix = 'data:image/png;base64,';
const limit = 16_384;
const fields = ['kind', 'annotations', 'axisMin', 'axisMax', 'axisInterval', 'categoryAxisTitle',
  'valueAxisTitle', 'targetValue', 'targetLabel'];
const encoder = new TextEncoder();

function crc(bytes: Uint8Array) {
  let value = -1;
  for (const byte of bytes) {
    value ^= byte;
    for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ -1) >>> 0;
}

// Binds visible values and chart options to the exact picture. This detects
// stale edits, not forgery. Validate the candidate again with the book schema.
async function digest(chart: Node, settings: string, alt: string, png: Uint8Array) {
  const table = chart.content.at(-1)!;
  const rows = table.content.map(row => row.content.map(cell => cell.textContent));
  const title = chart.childCount > 1 ? chart.child(0).textContent : null;
  const header = encoder.encode(JSON.stringify([settings, alt, title, rows]));
  const bytes = new Uint8Array(header.length + png.length);
  bytes.set(header);
  bytes.set(png, header.length);
  return encodeBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

export async function chartPNG(chart: Node, alt: string, png: Uint8Array, warnings: string[]) {
  const attrs = Object.fromEntries(fields.map(key => [key, chart.attrs[key]]));
  const settings = JSON.stringify({ version: 1, titled: chart.childCount > 1, attrs });
  if (chart.attrs.sourceTableId || !globalThis.crypto?.subtle || encoder.encode(settings).length + 44 > limit) {
    warnings.push('The chart image has no recovery settings. Keep the Studio project to edit it.');
    return png;
  }
  const data = encoder.encode(tag + await digest(chart, settings, alt, png) + settings);
  const output = new Uint8Array(png.length + data.length + 8);
  const view = new DataView(output.buffer);
  output.set(png.subarray(0, offset));
  view.setUint32(offset, data.length - 4);
  output.set(data, offset + 4);
  view.setUint32(offset + 4 + data.length, crc(data));
  output.set(png.subarray(offset), offset + data.length + 8);
  return output;
}

async function restore(blocks: NodeJSON[], image: NodeJSON, source: string) {
  // A caption, link, custom size or other image edit must not disappear.
  const plain = schema.node('image_super', { src: source, alt: image.attrs?.alt });
  if (!schema.nodeFromJSON(image).eq(plain)) return;
  const bytes = decodeBase64(source.slice(prefix.length));
  if (!bytes || bytes.length < offset + 12) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(offset);
  const end = offset + 8 + length;
  if (length <= 44 || length > limit || end + 4 > bytes.length ||
      view.getUint32(end) !== crc(bytes.subarray(offset + 4, end))) return;
  const payload = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 8, end));
  const settings = payload.slice(44);
  const { version, titled, attrs } = JSON.parse(settings);
  if (version !== 1 || typeof titled !== 'boolean' || !attrs || typeof attrs !== 'object' ||
      Object.keys(attrs).some(key => !fields.includes(key))) return;
  const count = titled ? 2 : 1;
  if (blocks.at(-1)?.type !== 'table' || (titled && blocks.at(-2)?.type !== 'paragraph')) return;
  const chart = schema.nodeFromJSON({ type: 'bar_chart', attrs, content: blocks.slice(-count) });
  const png = new Uint8Array(bytes.length - length - 12);
  png.set(bytes.subarray(0, offset));
  png.set(bytes.subarray(end + 4), offset);
  if (await digest(chart, settings, String(image.attrs?.alt ?? ''), png) !== payload.slice(0, 44)) return;
  exportChartSVG(chart); // Also reject data that cannot produce a valid plot.
  blocks.splice(-count, count, chart.toJSON());
  return true;
}

export async function renderChartPicture(chart: Node, root: Node, warnings: string[]) {
  const title = chart.content[0]?.type.name === 'paragraph' ? chart.child(0).textContent : '';
  const alt = (title || String(chart.attrs.kind) + ' chart') + '. Values in the accompanying table.';
  const png = await exportChartImage(chart, 'png', document, root);
  const src = prefix + encodeBase64(await chartPNG(chart, alt, new Uint8Array(await png.arrayBuffer()), warnings));
  return root.type.schema.node('image_super', { src, alt });
}

export async function restoreBookCharts(book: Book, notes: Set<string>) {
  const pictures = new Map<string, NodeJSON[]>();
  for (const section of book.sections) {
    const blocks: NodeJSON[] = [];
    for (const block of section.body.content ?? []) {
      const source = block.attrs?.src;
      if (block.type === 'image_super' && typeof source === 'string' && source.startsWith(prefix) &&
          new TextDecoder().decode(decodeBase64(source.slice(prefix.length, prefix.length + 56))?.subarray(offset + 4, offset + 8)) === tag) {
        try {
          if (await restore(blocks, block, source)) {
            if (!pictures.has(section.id)) pictures.set(section.id, []);
            pictures.get(section.id)!.push(block);
            notes.add('Restored an editable chart from its matching image and table.');
            continue;
          }
        } catch { /* Leave both ordinary blocks intact for review. */ }
        notes.add('Could not verify a chart against its source table. Kept the picture and table separate.');
      }
      blocks.push(block);
    }
    section.body = { ...section.body, content: blocks };
  }
  return pictures;
}
