import type { Node, Schema } from '../core/schema';
import { chartLayout } from '../charts/layout';
import { parseChartAnnotations, wordAnnotationSuffix, WORD_ANNOTATION_EXTENSION, type ChartAnnotation } from '../charts/annotations';
import { CHART_TARGET_EXTENSION } from './chart-properties';
import { expandedXMLName } from './xml-names';
import type { XMLElement } from './xml-types';

export const CHART_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const CHART_GROUP = 'urn:fountainjs:docx:chart:v1';

function children(node: XMLElement | undefined, name: string, namespace = CHART_NS): XMLElement[] {
  return node?.children.filter((entry): entry is XMLElement =>
    typeof entry !== 'string' && expandedXMLName(entry) === namespace + '|' + name) ?? [];
}

function one(node: XMLElement | undefined, name: string, namespace = CHART_NS) {
  const matches = children(node, name, namespace);
  return matches.length === 1 ? matches[0] : undefined;
}

function text(node?: XMLElement) {
  return node?.children.every(part => typeof part === 'string') ? node.children.join('') : undefined;
}

// Indexes can arrive out of order. Missing points are gaps in the series.
function values(cache?: XMLElement): string[] | undefined {
  const points = children(cache, 'pt');
  if (!points.length || one(cache, 'ptCount')?.attrs.val !== String(points.length)) return;
  const values = new Map<number, string>();
  for (const point of points) {
    const index = Number(point.attrs.idx);
    const value = text(one(point, 'v'));
    if (!Number.isInteger(index) || String(index) !== point.attrs.idx || index < 0 || index >= points.length ||
      values.has(index) || value === undefined) return;
    values.set(index, value);
  }
  return Array.from({ length: points.length }, (_, index) => values.get(index)!);
}

function chartTitle(parent?: XMLElement): string {
  const titleTx = one(one(parent, 'title'), 'tx');
  return children(one(titleTx, 'rich'), 'p', DRAWING_NS).map(p => p.children.map(part => {
    if (typeof part === 'string') return '';
    const type = expandedXMLName(part);
    if (type === DRAWING_NS + '|br') return '\n';
    return type === DRAWING_NS + '|r' || type === DRAWING_NS + '|fld' ? text(one(part, 't', DRAWING_NS)) ?? '' : '';
  }).join('')).join('\n')
    || values(one(one(titleTx, 'strRef'), 'strCache'))?.[0] || '';
}

export function readNativeChart(root: XMLElement, schema: Schema, onUnmappedGradient: () => void, readBackup?: () => XMLElement | undefined): Node | undefined {
  const space = one(root, 'chartSpace');
  const chart = one(space, 'chart');
  const area = one(chart, 'plotArea');
  const plots = area?.children.filter((part): part is XMLElement => typeof part !== 'string' && /Chart$/.test(part.name));
  if (!plots?.length) return;
  const plot = plots[0]!;
  const family = (['bar', 'line', 'pie'] as const).find(kind => one(area, kind + 'Chart') === plot);
  if (!family) return;
  const direction = one(plot, 'barDir')?.attrs.val;
  if (family === 'bar' && direction !== 'bar' && direction !== 'col') return;
  const kind = family === 'bar' && direction === 'col' ? 'column' : family;
  const gradient = one(one(area, 'spPr'), 'gradFill', DRAWING_NS);
  let title = chartTitle(chart);
  const extensions = children(one(space, 'extLst'), 'ext');
  const savedRoot = gradient && !extensions.some(ext => ext.attrs.uri === WORD_ANNOTATION_EXTENSION)
    ? one(readBackup?.(), 'extLst') : undefined;
  const saved = children(savedRoot, 'ext');
  const savedAnnotations = one(saved.find(ext => ext.attrs.uri === WORD_ANNOTATION_EXTENSION), 'annotations', 'urn:fountainjs:chart');
  const savedRanges = parseChartAnnotations(text(savedAnnotations));
  const savedTarget = one(saved.find(ext => ext.attrs.uri === CHART_TARGET_EXTENSION), 'target', 'urn:fountainjs:chart');
  const savedCaption = kind === 'bar' && savedTarget ? '\n' + (text(savedTarget) || 'Target') + ' · ' + savedTarget.attrs.value : '';
  // A renamed heading is fine. A changed range caption or removal of the
  // native fill means the retained metadata no longer describes this chart.
  const matchingBackup = gradient && kind !== 'pie' && savedRoot?.attrs.kind === kind &&
    (savedRanges.some(item => item.kind === 'band') || savedAnnotations?.attrs.guides === '1') &&
    title.endsWith(savedCaption + wordAnnotationSuffix(kind, savedRanges));
  const fromExtension = (uri: string) => extensions.find(ext => ext.attrs.uri === uri)
    ?? (matchingBackup ? saved.find(ext => ext.attrs.uri === uri) : undefined);
  const extension = fromExtension(CHART_TARGET_EXTENSION);
  const target = one(extension, 'target', 'urn:fountainjs:chart');
  const annotationElement = one(fromExtension(WORD_ANNOTATION_EXTENSION), 'annotations', 'urn:fountainjs:chart');
  const annotations = parseChartAnnotations(text(annotationElement));
  const ids = annotationElement?.attrs.series?.split(',') ?? [];
  const lineIndices = annotations.flatMap((item, index) => item.kind === 'line' ? [index] : []);
  const targetId = target?.attrs.series;
  const annotationBySeries = new Map<string, number>();
  if (ids.length === lineIndices.length && new Set(ids).size === ids.length &&
    ids.every(id => /^(?:0|[1-9]\d{0,4})$/u.test(id) && id !== targetId)) {
    ids.forEach((id, index) => annotationBySeries.set(id, lineIndices[index]!));
  }
  const restoredLines = new Map<number, ChartAnnotation>();
  let targetValue = target?.attrs.value?.trim() ? Number(target.attrs.value) : null;
  if (targetValue !== null && !Number.isFinite(targetValue)) targetValue = null;
  let targetLabel = targetValue === null ? '' : text(target) ?? '';
  const combo = (targetValue !== null || annotationBySeries.size > 0) && plots.length === 2 && kind === 'column' &&
    plots[1] === one(area, 'lineChart');
  if (plots.length !== 1 && !combo) return;
  const grouping = one(plot, 'grouping')?.attrs.val;
  if (grouping && grouping !== 'standard' && grouping !== 'clustered') return;
  const seriesNodes = children(plot, 'ser');
  const primaryCount = seriesNodes.length;
  const seriesId = (item: XMLElement) => one(item, 'idx')?.attrs.val ?? '';
  const hasTargetId = (item: XMLElement) => seriesId(item) === targetId;
  if (combo) {
    const extra = children(plots[1], 'ser');
    if (extra.some(item => !hasTargetId(item) && !annotationBySeries.has(seriesId(item)))) return;
    seriesNodes.push(...extra);
  }
  const overlayNodes = kind === 'line' ? seriesNodes : seriesNodes.slice(primaryCount);
  const targetSeries = targetValue !== null ? overlayNodes.find(hasTargetId) : undefined;
  if ((kind === 'line' || kind === 'column') && !targetSeries) { targetValue = null; targetLabel = ''; }
  if (!seriesNodes.length || (kind === 'pie' && seriesNodes.length !== 1)) return;
  const series: { name: string; numbers: string[]; order: number }[] = [];
  const orders = new Set<number>();
  let categories: string[] | undefined;
  for (const [index, item] of seriesNodes.entries()) {
    const cat = one(item, 'cat'), val = one(item, 'val');
    const labels = values(one(one(cat, 'strRef'), 'strCache') ?? one(cat, 'strLit'));
    const numbers = values(one(one(val, 'numRef'), 'numCache') ?? one(val, 'numLit'));
    if (!labels || !numbers || labels.length !== numbers.length) return;
    if (categories && (labels.length !== categories.length || labels.some((label, i) => label !== categories![i]))) return;
    categories ??= labels;
    const tx = one(item, 'tx');
    const name = text(one(tx, 'v')) ?? values(one(one(tx, 'strRef'), 'strCache'))?.[0]
      ?? (seriesNodes.length === 1 ? 'Value' : 'Series ' + (index + 1));
    const order = Number(one(item, 'order')?.attrs.val ?? index);
    if (!Number.isSafeInteger(order) || order < 0 || orders.has(order)) return;
    orders.add(order);
    const annotationIndex = kind === 'line' || index >= primaryCount ? annotationBySeries.get(seriesId(item)) : undefined;
    if (item === targetSeries || annotationIndex !== undefined) {
      const first = Number(numbers[0]);
      if (Number.isFinite(first) && numbers.every(value => value.trim() && Number(value) === first)) {
        if (item === targetSeries) {
          targetValue = first;
          if (name !== (targetLabel || 'Target')) targetLabel = name;
          continue;
        }
        if (annotationIndex !== undefined && name.length <= 120) {
          if (restoredLines.has(annotationIndex)) return;
          const savedLabel = annotations[annotationIndex]!.label;
          restoredLines.set(annotationIndex, { kind: 'line', value: first, label: name === (savedLabel || 'Reference') ? savedLabel : name });
          continue;
        }
      }
      // A changed target can become an ordinary line series. A mixed column/line
      // plot with independently varying series requires combo-chart support.
      if (combo) return;
      if (item === targetSeries) { targetValue = null; targetLabel = ''; }
    }
    series.push({ name, numbers, order });
  }
  series.sort((a, b) => a.order - b.order);
  if (!series.length) return;
  const suffix = (kind === 'bar' && targetValue !== null ? '\n' + (targetLabel || 'Target') + ' · ' + targetValue : '') + wordAnnotationSuffix(kind, annotations);
  if (suffix && title.endsWith(suffix)) title = title.slice(0, -suffix.length);
  const restoredAnnotations = annotations.flatMap((item, index) => {
    if (item.kind !== 'line' || kind === 'bar' || kind === 'pie') return [item];
    const restored = restoredLines.get(index);
    return restored ? [restored] : [];
  });
  const paragraph = (value: string) => schema.node('paragraph', {}, value ? [schema.text(value)] : []);
  const row = (type: string, cells: string[]) => schema.node('table_row', {},
    cells.map(cell => schema.node(type, {}, [paragraph(cell)])));
  const table = schema.node('table', {}, [row('table_header', ['Category', ...series.map(item => item.name)]),
    ...categories!.map((label, i) => row('table_cell', [label, ...series.map(item => item.numbers[i]!)]))]);
  const valueAxis = one(area, 'valAx');
  const scaling = one(valueAxis, 'scaling');
  // Logarithmic and reversed value scales need a different projection.
  if (one(scaling, 'logBase') || one(scaling, 'orientation')?.attrs.val === 'maxMin') return;
  const bound = (name: string, parent = scaling) => {
    const raw = one(parent, name)?.attrs.val;
    return raw === undefined ? null : raw.trim() ? Number(raw) : NaN;
  };
  const mappedFill = gradient && (annotationElement?.attrs.guides === '1' || restoredAnnotations.some(item => item.kind === 'band'));
  const restoreBound = (name: 'min' | 'max', saved: string | undefined) => {
    const value = bound(name);
    return saved && mappedFill && value === Number(saved) ? null : value;
  };
  const axisMin = restoreBound('min', annotationElement?.attrs.autoMin);
  const axisMax = restoreBound('max', annotationElement?.attrs.autoMax);
  const axisInterval = bound('majorUnit', valueAxis);
  if (axisInterval !== null && (!Number.isFinite(axisInterval) || axisInterval <= 0)) return;
  if ([axisMin, axisMax].some(value => value !== null && !Number.isFinite(value))) return;
  const result = schema.node('bar_chart', { kind, targetValue, targetLabel, annotations: restoredAnnotations, axisMin, axisMax, axisInterval, categoryAxisTitle: chartTitle(one(area, 'catAx')),
    valueAxisTitle: chartTitle(one(area, 'valAx')) }, title ? [paragraph(title), table] : [table]);
  if (typeof chartLayout(result) === 'string') return;
  if (gradient && !mappedFill) onUnmappedGradient();
  return result;
}

/** Only coalesce a tagged table and chart with equivalent data. Keep independent edits. */
export function reconcileChartGroup(blocks: Node[], schema: Schema): Node[] {
  const chart = blocks.at(-1), table = blocks.at(-2);
  if (chart?.type.name !== 'bar_chart' || table?.type.name !== 'table' ||
      !(blocks.length === 2 || (blocks.length === 3 && blocks[0]!.type.name === 'paragraph'))) return blocks;
  const title = blocks.length === 3 ? blocks[0]! : undefined;
  const candidate = schema.node('bar_chart', chart.attrs, title ? [title, table] : [table]);
  const native = chartLayout(chart), source = chartLayout(candidate);
  if (typeof native === 'string' || typeof source === 'string' || native.rows.length !== source.rows.length) return blocks;
  const titleText = source.title || (source.series.length === 1 ? source.series[0]!.name : 'Chart');
  if (native.title !== titleText || native.series.length !== source.series.length) return blocks;
  for (const [j, item] of native.series.entries()) {
    const original = source.series[j]!;
    if (item.name !== original.name || !item.rows.every((point, i) =>
      point.label === original.rows[i]!.label && Number(point.source) === Number(original.rows[i]!.source))) return blocks;
  }
  return [candidate];
}
