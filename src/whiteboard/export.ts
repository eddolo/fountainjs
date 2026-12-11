import { boardBounds, connectorPath, strokePath } from './geometry';
import type { WhiteboardConnector, WhiteboardCustomShape, WhiteboardDocumentFrame, WhiteboardShape, WhiteboardStroke } from './index';
import { prepareWhiteboardImage, WHITEBOARD_IMAGE_BYTE_LIMIT } from './image';

const SVG = 'http://www.w3.org/2000/svg';
const XML = 'http://www.w3.org/XML/1998/namespace';
const DEFAULT_INK = { graphite: '#2c2b39', violet: '#6342cf', teal: '#007668', ember: '#ba442b' };
const PIXEL_LIMIT = 8_000_000;
const EDGE_LIMIT = 4_096;
const padding = 24;

interface WhiteboardSnapshot {
  svg: SVGSVGElement;
  width: number;
  height: number;
}

type SvgAttributes = Record<string, string | number>;
function svgElement<T extends keyof SVGElementTagNameMap>(parent: Document | SVGElement, tag: T, attrs: SvgAttributes = {}): SVGElementTagNameMap[T] {
  const element = (parent.ownerDocument ?? parent as Document).createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  if (parent.nodeType !== 9) parent.append(element);
  return element;
}

function writeSvgText(element: SVGElement, value: string) {
  element.textContent = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '\uFFFD');
}

/** Static artwork in coordinates relative to the custom shape's top-left corner. */
export interface WhiteboardArtworkElement {
  readonly tag: 'g' | 'rect' | 'circle' | 'ellipse' | 'line' | 'path' | 'polygon' | 'polyline' | 'text' | 'image';
  readonly attributes?: Readonly<Record<string, string | number | undefined>>;
  readonly children?: readonly WhiteboardArtworkElement[];
  readonly text?: string;
  /** Required for an image. Supply local PNG, JPEG, or WebP bytes. */
  readonly image?: Uint8Array;
}

export type WhiteboardArtworkRenderer<Shape extends WhiteboardShape = WhiteboardCustomShape> =
  (shape: Shape) => readonly WhiteboardArtworkElement[] | undefined;

const artworkTags = new Set(['g', 'rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'text', 'image']);
const artworkNumbers = new Set(['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height',
  'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-size', 'font-weight']);
const artworkPaints = new Set(['fill', 'stroke']);

function validArtworkAttribute(name: string, value: unknown, view: Window & typeof globalThis) {
  if (artworkNumbers.has(name)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 16_000) return false;
    if (name.endsWith('opacity')) return value >= 0 && value <= 1;
    if (name === 'font-weight') return value >= 1 && value <= 1000;
    return name.startsWith('x') || name.startsWith('y') || name === 'cx' || name === 'cy' || value >= 0;
  }
  if (typeof value !== 'string') return false;
  if (artworkPaints.has(name)) {
    const solid = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.,%+\-/ ]+\))$/iu;
    return value.length <= 80 && !/^(inherit|initial|unset|revert)$/iu.test(value)
      && (value === 'none' || solid.test(value) && view.CSS.supports('color', value));
  }
  if (name === 'd' || name === 'points') {
    const syntax = name === 'd' ? /^[MmZzLlHhVvCcSsQqTtAaEe\d. ,+-]+$/u : /^[Ee\d. ,+-]+$/u;
    return value.length <= 4096 && syntax.test(value);
  }
  if (name === 'text-anchor') return /^(start|middle|end)$/u.test(value);
  if (name === 'font-style') return /^(normal|italic|oblique)$/u.test(value);
  if (name === 'stroke-linecap') return /^(butt|round|square)$/u.test(value);
  if (name === 'stroke-linejoin') return /^(miter|round|bevel)$/u.test(value);
  return name === 'fill-rule' && /^(nonzero|evenodd)$/u.test(value);
}

/** Build a detached scene and accept it as a whole, or use the shape's label. */
export function drawWhiteboardArtwork<Shape extends WhiteboardShape>(document: Document, shape: Shape, render: WhiteboardArtworkRenderer<Shape>,
  remaining: { bytes: number; pixels: number }): SVGGElement | undefined {
  const budget = { ...remaining };
  let elements = 0, characters = 0;
  try {
    const art = render(shape);
    if (!Array.isArray(art) || !art.length) return;
    const group = svgElement(document, 'g', { transform: `translate(${shape.x} ${shape.y})`, 'font-family': 'system-ui, sans-serif' });
    function append(parent: SVGGElement, items: readonly WhiteboardArtworkElement[], depth: number) {
      if (!Array.isArray(items) || depth > 8 || items.length > 128 - elements) throw new RangeError('Artwork exceeds the scene limit.');
      for (const item of items as readonly WhiteboardArtworkElement[]) {
        if (++elements > 128 || !artworkTags.has(item.tag)) throw new TypeError('Invalid artwork element.');
        const element = svgElement(parent, item.tag);
        for (const [name, value] of Object.entries(item.attributes ?? {})) {
          if (value === undefined) continue;
          if (!validArtworkAttribute(name, value, document.defaultView!)) throw new TypeError('Invalid artwork attribute.');
          const encoded = String(value);
          characters += name.length + encoded.length;
          if (characters > 16_384) throw new RangeError('Artwork exceeds the scene size limit.');
          element.setAttribute(name, encoded);
        }
        if (item.tag === 'image') {
          const bytes = item.image;
          if (!bytes || !ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT !== 1 || bytes.byteLength > Math.min(budget.bytes, WHITEBOARD_IMAGE_BYTE_LIMIT)) {
            throw new RangeError('Artwork images require bounded local raster bytes.');
          }
          const asset = prepareWhiteboardImage(bytes);
          budget.bytes -= bytes.byteLength;
          budget.pixels -= asset.pixelWidth * asset.pixelHeight;
          if (budget.pixels < 0) throw new RangeError('Artwork exceeds the raster pixel limit.');
          element.setAttribute('href', asset.src);
        } else if (item.image !== undefined) throw new TypeError('Only image elements may contain raster bytes.');
        if (item.text !== undefined) {
          if (item.tag !== 'text' || typeof item.text !== 'string' || item.text.length > 1200) throw new TypeError('Invalid artwork text.');
          characters += item.text.length;
          if (characters > 16_384) throw new RangeError('Artwork exceeds the scene size limit.');
          writeSvgText(element, item.text);
        }
        if (item.tag === 'g' && item.children !== undefined) append(element as SVGGElement, item.children, depth + 1);
        else if (item.children !== undefined) throw new TypeError('Only groups may contain artwork elements.');
      }
    }
    append(group, art, 1);
    Object.assign(remaining, budget);
    return group;
  } catch { return undefined; }
}

function lineRects(rects: DOMRectList) {
  const lines: Array<{ left: number; right: number; top: number }> = [];
  for (const { left, right, top } of rects) {
    if (right <= left) continue;
    const last = lines.at(-1);
    if (last && Math.abs(last.top - top) < 0.5) {
      last.left = Math.min(last.left, left);
      last.right = Math.max(last.right, right);
    } else lines.push({ left, right, top });
  }
  return lines;
}

/** Read the browser's wrapped lines without a layout read for each character. */
function textLines(node: Text, range: Range, segmenter: Intl.Segmenter) {
  range.selectNodeContents(node);
  const whole = lineRects(range.getClientRects());
  if (whole.length < 2) return whole.map(line => ({ ...line, value: node.data }));

  const offsets = [...Array.from(segmenter.segment(node.data), item => item.index), node.length];
  const result: Array<{ left: number; right: number; top: number; value: string }> = [];
  let start = 0;
  while (start < offsets.length - 1) {
    let low = start + 1, high = offsets.length - 1;
    range.setStart(node, offsets[start]);
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      range.setEnd(node, offsets[middle]);
      if (lineRects(range.getClientRects()).length <= 1) low = middle;
      else high = middle - 1;
    }
    range.setEnd(node, offsets[low]);
    const [line] = lineRects(range.getClientRects());
    if (line) result.push({ ...line, value: node.data.slice(offsets[start], offsets[low]).replace(/\r\n?|\n/g, '') });
    start = low;
  }
  return result;
}

function paintText(group: SVGGElement, clone: HTMLButtonElement, shape: WhiteboardShape, context: CanvasRenderingContext2D | null) {
  const document = clone.ownerDocument;
  const view = document.defaultView!;
  const box = clone.getBoundingClientRect();
  const walker = document.createTreeWalker(clone, 4);
  const range = document.createRange();
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.length) continue;
    const parent = node.parentElement!;
    const style = view.getComputedStyle(parent);
    const { fontSize, fontStyle, fontWeight, fontFamily, direction } = style;
    if (context) context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
    const ascent = context?.measureText('Hg').fontBoundingBoxAscent || Number.parseFloat(fontSize) * 0.9;
    for (const line of textLines(node, range, segmenter)) {
      const top = line.top - box.top;
      if (top >= shape.height - 1 || !line.value) continue;
      const text = svgElement(group, 'text', {
        x: shape.x + (direction === 'rtl' ? line.right : line.left) - box.left,
        y: shape.y + top + ascent,
        fill: style.color, direction,
        'font-size': fontSize, 'font-style': fontStyle, 'font-weight': fontWeight, 'font-family': fontFamily,
      });
      const decorations = [parent.closest('u') ? 'underline' : '', parent.closest('s') ? 'line-through' : ''].filter(Boolean);
      if (decorations.length) text.setAttribute('text-decoration', decorations.join(' '));
      text.setAttributeNS(XML, 'xml:space', 'preserve');
      writeSvgText(text, line.value);
    }
  }
}

function outline(parent: SVGElement, shape: WhiteboardShape, radius: number, attrs: SvgAttributes) {
  if (shape.kind === 'ellipse') {
    return svgElement(parent, 'ellipse', { cx: shape.x + shape.width / 2, cy: shape.y + shape.height / 2,
      rx: shape.width / 2, ry: shape.height / 2, ...attrs });
  }
  return svgElement(parent, 'rect', { x: shape.x, y: shape.y, width: shape.width, height: shape.height, rx: radius, ...attrs });
}

/** Capture the whole committed board in board coordinates, independent of the camera. */
export function makeWhiteboardSnapshot(stage: HTMLElement, shapes: ReadonlyMap<string, WhiteboardShape>,
  connectors: readonly WhiteboardConnector[], strokes: ReadonlyMap<string, WhiteboardStroke>,
  buttons: ReadonlyMap<string, HTMLButtonElement>, title: string,
  renderArtwork: WhiteboardArtworkRenderer<WhiteboardCustomShape | WhiteboardDocumentFrame>): WhiteboardSnapshot {
  const document = stage.ownerDocument;
  const view = document.defaultView;
  if (!view || !stage.isConnected || !stage.getClientRects().length) throw new Error('Mount a visible board to export its layout.');
  const bounds = boardBounds(shapes.values(), strokes.values()) ?? { left: 0, top: 0, width: 320, height: 180 };
  const left = Math.floor(bounds.left) - padding, top = Math.floor(bounds.top) - padding;
  const width = Math.ceil(bounds.left + bounds.width) - left + padding;
  const height = Math.ceil(bounds.top + bounds.height) - top + padding;
  const svg = svgElement(document, 'svg', { width, height, viewBox: `${left} ${top} ${width} ${height}`, role: 'img', 'aria-labelledby': 'board-title' });
  writeSvgText(svgElement(svg, 'title', { id: 'board-title' }), title);
  const stageStyle = view.getComputedStyle(stage);
  const theme = (name: string, fallback: string) => {
    const value = stageStyle.getPropertyValue(`--fountain-board-${name}`).trim();
    return value && view.CSS.supports('color', value) ? value : fallback;
  };
  svgElement(svg, 'rect', { x: left, y: top, width, height, fill: stageStyle.backgroundColor });
  const defs = svgElement(svg, 'defs');
  const pattern = svgElement(defs, 'pattern', { id: 'board-grid', width: 20, height: 20, patternUnits: 'userSpaceOnUse' });
  svgElement(pattern, 'circle', { cx: 10, cy: 10, r: 1, fill: theme('dot', '#d7d5e1') });
  svgElement(svg, 'rect', { x: left, y: top, width, height, fill: 'url(#board-grid)' });

  const connections = svgElement(svg, 'g', { fill: 'none', stroke: theme('connection', '#615c77'),
    'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  for (const connector of connectors) {
    const from = shapes.get(connector.from), to = shapes.get(connector.to);
    if (from && to) svgElement(connections, 'path', { d: connectorPath(from, to), 'data-board-connector': connector.id });
  }

  // Use the same HTML and fonts as the canvas at 1x, with all objects
  // mounted beyond the viewport. The live view and its selection stay untouched.
  const measurement = stage.cloneNode(false) as HTMLElement;
  measurement.removeAttribute('id');
  measurement.inert = true;
  measurement.style.cssText = 'position:fixed;left:-200000px;top:0;width:0;height:0;min-height:0;visibility:hidden;pointer-events:none';
  const layer = document.createElement('div');
  layer.className = 'fountain-board__canvas';
  measurement.append(layer);
  const clones = new Map<string, HTMLButtonElement>();
  for (const [id, button] of buttons) {
    const clone = button.cloneNode(shapes.get(id)?.kind !== 'image') as HTMLButtonElement;
    clone.removeAttribute('aria-pressed');
    clone.removeAttribute('data-rendered-custom');
    clone.style.translate = 'none';
    layer.append(clone);
    clones.set(id, clone);
  }
  (stage.parentNode ?? document.body).appendChild(measurement);
  try {
    const context = document.createElement('canvas').getContext('2d');
    const artworkBudget = { bytes: 2 * 1024 * 1024, pixels: 24_000_000 };
    for (const [index, shape] of Array.from(shapes.values()).entries()) {
      const group = svgElement(svg, 'g', { 'data-board-id': shape.id, 'data-kind': shape.kind });
      const clipId = `card-clip-${index}`;
      const clip = svgElement(defs, 'clipPath', { id: clipId });
      if (shape.kind === 'custom' || shape.kind === 'document-frame') {
        const art = drawWhiteboardArtwork(document, shape, renderArtwork, artworkBudget);
        if (art) {
          writeSvgText(svgElement(group, 'title'), shape.kind === 'custom' ? shape.label : shape.title);
          outline(clip, shape, 0, {});
          svgElement(group, 'g', { 'clip-path': `url(#${clipId})` }).append(art);
          continue;
        }
      }
      const clone = clones.get(shape.id)!;
      const style = view.getComputedStyle(clone);
      const radius = Number.parseFloat(style.borderTopLeftRadius) || 0;
      if (shape.kind === 'image') writeSvgText(svgElement(group, 'title'), shape.alt || shape.name || 'Image');
      outline(group, shape, radius, { fill: style.backgroundColor });
      outline(clip, shape, radius, {});
      const content = svgElement(group, 'g', { 'clip-path': `url(#${clipId})` });
      if (shape.kind === 'image') {
        svgElement(content, 'image', { x: shape.x + 1, y: shape.y + 1, width: shape.width - 2, height: shape.height - 2,
          href: shape.asset.src, preserveAspectRatio: 'xMidYMid meet' });
      } else paintText(content, clone, shape, context);
      outline(group, shape, radius, { stroke: style.borderLeftColor, fill: 'none' });
      if (shape.kind === 'document' || shape.kind === 'document-frame') {
        svgElement(content, 'rect', { x: shape.x, y: shape.y, width: shape.width, height: 4, fill: style.borderTopColor });
      }
    }
  } finally { measurement.remove(); }

  const ink = svgElement(svg, 'g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  for (const stroke of strokes.values()) svgElement(ink, 'path', { d: strokePath(stroke.points), stroke: theme(stroke.color, DEFAULT_INK[stroke.color]),
    'stroke-width': stroke.width, 'data-board-stroke': stroke.id });
  return { svg, width, height };
}

export function serializeWhiteboardSnapshot({ svg }: WhiteboardSnapshot): string {
  return new svg.ownerDocument.defaultView!.XMLSerializer().serializeToString(svg);
}

export async function rasterizeWhiteboardSnapshot(document: Document, snapshot: WhiteboardSnapshot, scale: number): Promise<Blob> {
  if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('PNG scale must be a positive number.');
  const { svg, width, height } = snapshot;
  const bounded = Math.min(scale, EDGE_LIMIT / width, EDGE_LIMIT / height, Math.sqrt(PIXEL_LIMIT / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * bounded));
  canvas.height = Math.max(1, Math.floor(height * bounded));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('PNG export requires a 2D canvas.');

  // Keep the board-coordinate viewBox but bound the SVG's intrinsic pixel
  // dimensions before asking the browser to decode it.
  svg.setAttribute('width', String(canvas.width));
  svg.setAttribute('height', String(canvas.height));
  const view = document.defaultView!;
  const url = view.URL.createObjectURL(new view.Blob([serializeWhiteboardSnapshot(snapshot)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new view.Image();
    image.src = url;
    await image.decode();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not encode the exported board as PNG.')), 'image/png');
    });
  } finally { view.URL.revokeObjectURL(url); }
}
