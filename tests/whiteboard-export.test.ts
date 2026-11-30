// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { drawWhiteboardArtwork, type WhiteboardArtworkElement } from '../src/whiteboard/export';
import type { WhiteboardCustomShape } from '../src/whiteboard';

const shape: WhiteboardCustomShape = { id: 'custom', kind: 'custom', x: -42, y: 80, width: 240, height: 120,
  label: 'Build results', shapeType: 'example.build-status', data: {} };
const raster = readFileSync('tests/fixtures/cross-container-figure.png');
const limits = () => ({ bytes: 2 * 1024 * 1024, pixels: 24_000_000 });

it('composes SVG vectors, escaped text and original raster bytes in local shape coordinates', () => {
  const budget = limits();
  const group = drawWhiteboardArtwork(document, shape, () => [{ tag: 'g', children: [
    { tag: 'path', attributes: { d: 'M 0 0 L 40 60 Z', fill: 'none', stroke: undefined } },
    { tag: 'text', text: '<a href="foo">\u0000\uD800🎯', attributes: { x: 12, y: 35, 'font-size': 16 } },
    { tag: 'image', image: raster, attributes: { x: 0, y: 40, width: 100, height: 70 } },
  ] }], budget)!;
  const xml = new XMLSerializer().serializeToString(group);
  const result = new DOMParser().parseFromString(xml, 'image/svg+xml');
  expect(result.querySelector('parsererror, a')).toBeNull();
  expect(result.documentElement.getAttribute('transform')).toBe('translate(-42 80)');
  expect(result.querySelector('path')?.hasAttribute('stroke')).toBe(false);
  expect(result.querySelector('text')?.textContent).toBe('<a href="foo">��🎯');
  const src = result.querySelector('image')?.getAttribute('href');
  expect(src).toBe(`data:image/png;base64,${raster.toString('base64')}`);
  expect(budget.bytes).toBe(limits().bytes - raster.byteLength);
  expect(budget.pixels).toBe(limits().pixels - raster.readUInt32BE(16) * raster.readUInt32BE(20));
});

it('rejects an entire scene containing active content, URLs, or invalid geometry and preserves its budget', () => {
  const invalid = [
    { tag: 'script', text: 'test' }, { tag: 'foreignObject' }, { tag: 'use', attributes: { href: '/host' } },
    { tag: 'path', attributes: { d: 'M0 0', style: 'fill:red' } },
    { tag: 'path', attributes: { d: 'M0 0', fill: 'var(--paint, url(https://example.invalid/art.svg))' } },
    { tag: 'path', attributes: { d: 'M0 0', stroke: 'url(#board-grid)' } },
    { tag: 'rect', attributes: { onclick: 'test' } }, { tag: 'rect', attributes: { width: Infinity } },
    { tag: 'image', image: Buffer.from('<svg/>') },
  ];
  const budget = limits();
  for (const item of invalid) {
    const scene = [{ tag: 'image', image: raster }, item] as WhiteboardArtworkElement[];
    expect(drawWhiteboardArtwork(document, shape, () => scene, budget)).toBeUndefined();
    expect(budget).toEqual(limits());
  }
});

it('bounds recursive, oversized, and borrowed raster artwork and tolerates failing renderers', () => {
  const budget = { bytes: raster.length - 1, pixels: 1 };
  const cycle: WhiteboardArtworkElement[] = [];
  cycle.push({ tag: 'g', children: cycle });
  expect(drawWhiteboardArtwork(document, shape, () => cycle, budget)).toBeUndefined();
  expect(drawWhiteboardArtwork(document, shape, () => Array(129).fill({ tag: 'rect' }), budget)).toBeUndefined();
  expect(drawWhiteboardArtwork(document, shape, () => [{ tag: 'image', image: raster }], budget)).toBeUndefined();
  expect(drawWhiteboardArtwork(document, shape, () => { throw new Error('Provider unavailable'); }, budget)).toBeUndefined();
  expect(budget).toEqual({ bytes: raster.length - 1, pixels: 1 });
});
