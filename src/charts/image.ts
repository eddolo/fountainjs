import { encodeBitmap, type BitmapFormat } from '../view/encode-bitmap';
import type { Node } from '../core/schema';
import { chartLayout, columnBounds } from './layout';

export type ChartImageFormat = 'svg' | BitmapFormat;

function escapeText(value: string): string {
  if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
    throw new Error('A chart label contains a character that cannot be written to SVG.');
  }
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function drawChart(node: Node, document?: Node) {
  const layout = chartLayout(node, document);
  if (typeof layout === 'string') throw new Error(layout);
  const title = layout.title || layout.kind[0].toUpperCase() + layout.kind.slice(1) + ' chart';
  const width = 800, inset = 24;
  const gutter = layout.kind === 'bar' || !layout.ticks.length ? 0
    : 8 + 9 * Math.max(...layout.ticks.filter(tick => tick.showLabel).map(tick => tick.label.length));
  const origin = inset + gutter, track = width - inset - origin;
  const drawing: string[] = [];
  let y = 12;
  function text(value: string, size: number, color = '#211d32', centered = false) {
    // Budget one em per code point to leave room for wide glyphs as well as Latin text.
    const limit = Math.floor(track / size);
    for (const line of value.split(/\r\n|[\r\n]/u)) {
      const chars = Array.from(line);
      for (let start = 0; start < Math.max(1, chars.length);) {
        let end = Math.min(chars.length, start + limit);
        if (end < chars.length) {
          for (let i = end; i > start; i--) {
            if (chars[i] === ' ') { end = i; break; }
          }
        }
        y += size + 5;
        drawing.push(`<text x="${centered ? width / 2 : inset}"${centered ? ' text-anchor="middle"' : ''} y="${y}" font-size="${size}" fill="${color}">${escapeText(chars.slice(start, end).join(''))}</text>`);
        start = end + (end === chars.length || chars[end] === ' ' ? 1 : 0);
      }
    }
  }
  text(title, 24);
  if (layout.series.length > 1) {
    for (const item of layout.series) text('■ ' + item.name, 16, item.color);
  }
  const target = layout.target;
  if (target) text(target.caption + (target.visible ? '' : ' (outside axis range)'), 16, '#983f19');
  const targetStroke = 'stroke="#983f19" stroke-width="2" stroke-dasharray="6 4"';
  const bands = layout.references.filter(reference => reference.visible && reference.annotation.kind === 'band');
  const lines = layout.references.filter(reference => reference.visible && reference.annotation.kind === 'line');
  for (const reference of layout.references) text(reference.caption, 16, reference.color);
  const referenceLine = (path: string, color: string) => `<path data-chart-reference-line="" d="${path}" stroke="${color}" stroke-width="2" stroke-dasharray="6 4"/>`;
  const referenceBand = (left: number, top: number, width: number, height: number, color: string) =>
    `<rect data-chart-reference-band="" x="${left}" y="${top}" width="${width}" height="${height}" fill="${color}" fill-opacity="0.2"/>`;
  if (layout.rangeLabel) text(layout.rangeLabel, 16);
  if (layout.verticalTitle) text(layout.verticalTitle, 17);
  y += 10;
  const x = (p: number) => Number((track * p / 100).toFixed(4));
  if (layout.kind === 'column' || layout.kind === 'line') {
    const graphHeight = track / (layout.ticks.length ? 2 : 4);
    const ordinate = (value: number) => y + graphHeight * (1 - value / 100);
    for (const band of bands) drawing.push(referenceBand(origin, ordinate(band.to), track, graphHeight * (band.to - band.from) / 100, band.color));
    for (const tick of layout.ticks) {
      const tickY = y + graphHeight * (1 - tick.position / 100);
      drawing.push(`<path d="M${origin} ${tickY}h${track}" stroke="#d4d0df"/>`);
      if (tick.showLabel) drawing.push(`<text x="${origin - 6}" y="${tickY + 4}" font-size="13" text-anchor="end">${tick.label}</text>`);
    }
    drawing.push(`<path d="M${origin} ${y + graphHeight * (1 - layout.zero / 100)}h${track}" stroke="#aaa"/>`);
    for (const [j, item] of layout.series.entries()) {
      if (layout.kind === 'column') {
        item.rows.forEach((row, index) => {
          const bounds = columnBounds(index, layout.rows.length, row.y, layout.zero, j, layout.series.length);
          drawing.push(`<rect x="${origin + x(bounds.left)}" y="${y + graphHeight * bounds.top / 100}" width="${x(bounds.width)}" height="${graphHeight * bounds.height / 100}" fill="${item.color}"/>`);
        });
      } else {
        const paths: string[][] = [];
        const point = (xPercent: number, yPercent: number) => [origin + x(xPercent), y + graphHeight * yPercent / 100].join(',');
        for (const segment of item.segments) {
          const start = point(segment.x, segment.y), end = point(segment.endX, segment.endY);
          const path = paths.at(-1);
          if (path?.at(-1) === start) path.push(end);
          else paths.push([start, end]);
        }
        for (const path of paths) {
          drawing.push(`<polyline points="${path.join(' ')}" fill="none" stroke="${item.color}" stroke-width="2"/>`);
        }
        for (const row of item.rows) {
          if (row.visible) drawing.push(`<circle cx="${origin + x(row.x)}" cy="${y + graphHeight * row.y / 100}" r="3" fill="${item.color}"/>`);
        }
      }
    }
    if (target?.visible) drawing.push(`<path d="M${origin} ${y + graphHeight * (1 - target.position / 100)}h${track}" ${targetStroke}/>`);
    for (const line of lines) drawing.push(referenceLine(`M${origin} ${ordinate(line.from)}h${track}`, line.color));
    y += graphHeight + 12;
    if (layout.horizontalTitle) text(layout.horizontalTitle, 17, '#211d32', true);
  } else if (layout.kind === 'pie') {
    const radius = 96, cx = width / 2, cy = y + radius;
    const point = (fraction: number) => {
      const angle = fraction * Math.PI / 50;
      return `${cx + radius * Math.sin(angle)} ${cy - radius * Math.cos(angle)}`;
    };
    for (const row of layout.rows) {
      const slice = row.end - row.start;
      if (slice >= 100) drawing.push(`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${row.color}"/>`);
      else if (slice > 0) drawing.push(`<path d="M${cx} ${cy}L${point(row.start)}A${radius} ${radius} 0 ${slice > 50 ? 1 : 0} 1 ${point(row.end)}Z" fill="${row.color}"/>`);
    }
    y += radius * 2 + 12;
  }
  for (const [index, row] of layout.rows.entries()) {
    const label = row.label + ' · ' + (layout.series.length === 1 ? row.source :
      layout.series.map(item => item.name + ' ' + item.rows[index]!.source).join(', '));
    if (layout.kind === 'pie') text('■ ' + label, 16, row.color);
    else if (layout.kind !== 'bar') text((index + 1) + '. ' + label, 16);
    else {
      text(label, 16);
      y += 7;
      for (const item of layout.series) {
        const point = item.rows[index]!;
        drawing.push(`<rect x="${inset}" y="${y}" width="${track}" height="12" fill="#edeaf6"/>`);
        for (const band of bands) drawing.push(referenceBand(inset + x(band.from), y, x(band.to - band.from), 12, band.color));
        drawing.push(`<rect x="${inset + x(point.left)}" y="${y}" width="${x(point.width)}" height="12" fill="${item.color}"/>`,
          `<path d="M${inset + x(layout.zero)} ${y}v12" stroke="#564e62"/>`);
        if (target?.visible) drawing.push(`<path d="M${inset + x(target.position)} ${y}v12" ${targetStroke}/>`);
        for (const line of lines) drawing.push(referenceLine(`M${inset + x(line.from)} ${y}v12`, line.color));
        y += 14;
      }
      y += 9;
    }
  }
  if (layout.kind === 'bar' && layout.ticks.length) {
    drawing.push(`<path d="M${inset} ${y}h${track}" stroke="#aaa"/>`);
    for (const tick of layout.ticks) {
      const tickX = inset + x(tick.position);
      drawing.push(`<path d="M${tickX} ${y}v4" stroke="#777"/>`);
      if (tick.showLabel) {
        const anchor = tick.position === 0 ? 'start' : tick.position > 90 ? 'end' : 'middle';
        drawing.push(`<text x="${tickX}" y="${y + 18}" text-anchor="${anchor}" font-size="13">${tick.label}</text>`);
      }
    }
    y += 24;
  }
  if (layout.kind === 'bar' && layout.horizontalTitle) text(layout.horizontalTitle, 17, '#211d32', true);
  const height = y + 12;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="chart-title"><title id="chart-title">${escapeText(title)}</title><rect width="100%" height="100%" fill="white"/><g fill="#211d32" font-family="sans-serif">${drawing.join('')}</g></svg>`;
  return { svg, width, height };
}

/** Standalone vector image of the chart's current data. Works in a server runtime. */
export function exportChartSVG(node: Node, document?: Node): string {
  return drawChart(node, document).svg;
}

/** Encodes the same drawing in the requested browser image format. */
export async function exportChartImage(node: Node, format: ChartImageFormat, owner: Document, document?: Node): Promise<Blob> {
  const { svg, height } = drawChart(node, document);
  const source = new Blob([svg], { type: 'image/svg+xml' });
  if (format === 'svg') return source;
  if (format !== 'png' && format !== 'jpeg' && format !== 'webp') throw new Error('Unknown chart image format.');
  if (height > 16384) throw new Error('This chart is too tall for a bitmap. Choose SVG to keep all rows.');
  const image = owner.createElement('img');
  const url = URL.createObjectURL(source);
  try {
    image.src = url;
    await image.decode();
    return await encodeBitmap(image, format);
  } finally { URL.revokeObjectURL(url); }
}
