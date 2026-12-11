import { strToU8, zipSync } from 'fflate';
import { chartLayout } from '../charts/layout';
import { chartAnnotations, wordAnnotationSuffix, WORD_ANNOTATION_EXTENSION } from '../charts/annotations';
import type { Node } from '../core/schema';
import { CHART_TARGET_EXTENSION, chartDrawingName } from './chart-properties';
import { OFFICE_CONTENT_TYPE, OFFICE_REL_NS, relationshipXML, relationshipsXML, xmlEscape } from './opc';

const drawingNS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const chartNS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const CHART_TYPE = OFFICE_CONTENT_TYPE + 'drawingml.chart+xml';
export const WORKBOOK_TYPE = OFFICE_CONTENT_TYPE + 'spreadsheetml.sheet';

interface DataRow { label: string; source: string; color: string }

interface Series { name: string; rows: readonly DataRow[] }

function excelColumn(index: number): string {
  let value = index + 1, letters = '';
  while (value > 0) {
    letters = String.fromCharCode(65 + (value - 1) % 26) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}

function workbook(series: readonly Series[], category: string): Uint8Array {
  // SpreadsheetML reserves literal _xHHHH_ sequences. Labels are inline strings,
  // including labels beginning with "="; only the value column is numeric.
  const stringCell = (ref: string, value: string) =>
    `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value.replace(/_x(?=[0-9a-f]{4}_)/gi, '_x005F_x'))}</t></is></c>`;
  const columns = series.map((_, j) => excelColumn(j + 1));
  const header = `<row r="1">${stringCell('A1', category)}${series.map((item, j) => stringCell(columns[j] + '1', item.name)).join('')}</row>`;
  const data = series[0]!.rows.map((row, i) => {
    const r = i + 2;
    const cells = series.map((item, j) => `<c r="${columns[j]}${r}"><v>${Number(item.rows[i]!.source)}</v></c>`);
    return `<row r="${r}">${stringCell('A' + r, row.label)}${cells.join('')}</row>`;
  }).join('');
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${WORKBOOK_TYPE}.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${OFFICE_CONTENT_TYPE}spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(relationshipsXML(relationshipXML('rId1', OFFICE_REL_NS + '/officeDocument', 'xl/workbook.xml'))),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${sheetNS}" xmlns:r="${OFFICE_REL_NS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(relationshipsXML(relationshipXML('rId1', OFFICE_REL_NS + '/worksheet', 'worksheets/sheet1.xml'))),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${sheetNS}"><sheetData>${header}${data}</sheetData></worksheet>`),
  }, { level: 6 });
}

function reference(type: 'str' | 'num', range: string, values: string[]) {
  const points = values.map((value, i) => `<c:pt idx="${i}"><c:v>${xmlEscape(value)}</c:v></c:pt>`).join('');
  return `<c:${type}Ref><c:f>Data!${range}</c:f><c:${type}Cache>${type === 'num' ? '<c:formatCode>General</c:formatCode>' : ''}<c:ptCount val="${values.length}"/>${points}</c:${type}Cache></c:${type}Ref>`;
}

function chartSetting(name: string, value: unknown) {
  return `<c:${name} val="${xmlEscape(value)}"/>`;
}

function plotReferenceFill(layout: Exclude<ReturnType<typeof chartLayout>, string>) {
  const horizontal = layout.kind === 'bar';
  const guide = (position: number, color: string) => {
    const start = Math.max(0, Math.min(99500, Math.round(1000 * position) - 250));
    return { start, end: start + 500, color, line: true };
  };
  const regions = layout.references.flatMap(({ annotation, visible, from, to, color }) => {
    if (!visible) return [];
    if (annotation.kind === 'line') return horizontal ? [guide(from, color)] : [];
    const start = Math.round(1000 * (horizontal ? from : 100 - to));
    const end = Math.round(1000 * (horizontal ? to : 100 - from));
    return start < end ? [{ start, end, color, line: false }] : [];
  });
  if (horizontal && layout.target?.visible) regions.push(guide(layout.target.position, '#983f19'));
  const shaded = regions.some(item => !item.line), marked = regions.some(item => item.line);
  if (!regions.length) return { fill: '', shaded, marked };
  // Adjacent gradient stops draw hard edges. Both projections sit behind the
  // bars, with reference lines painted over any shaded ranges.
  const edges = [...new Set([0, 100000, ...regions.flatMap(({ start, end }) =>
    [Math.max(0, start - 1), start, end - 1, end])])].sort((a, b) => a - b);
  const stops = edges.map(pos => {
    const sample = Math.min(pos, 99999);
    let channels = [255, 255, 255];
    let lineColor: string | undefined;
    for (const { start, end, color, line } of regions) {
      if (sample < start || sample >= end) continue;
      if (line) lineColor = color.slice(1);
      else channels = channels.map((channel, index) => {
        const component = color.slice(1 + 2 * index, 3 + 2 * index);
        return channel * .8 + Number.parseInt(component, 16) * .2;
      });
    }
    const rgb = (lineColor ?? channels.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')).toUpperCase();
    return `<a:gs pos="${pos}"><a:srgbClr val="${rgb}"/></a:gs>`;
  });
  const fill = `<c:spPr><a:gradFill><a:gsLst>${stops.join('')}</a:gsLst><a:lin ang="${horizontal ? 0 : 5400000}" scaled="0"/></a:gradFill></c:spPr>`;
  return { fill, shaded, marked };
}

export function wordChart(node: Node, index: number, drawingId: number, document?: Node) {
  const layout = chartLayout(node, document);
  if (typeof layout === 'string') return layout;
  const { rows, kind, series } = layout;
  const category = layout.categoryHeading || 'Category';
  const title = layout.title || (series.length === 1 ? series[0]!.name : 'Chart');
  const target = layout.target;
  const nativeLines = kind === 'column' || kind === 'line';
  const overlay = nativeLines && target !== null;
  const targetName = String(node.attrs.targetLabel || 'Target');
  const annotations = chartAnnotations(node.attrs.annotations);
  const references = nativeLines ? layout.references.flatMap(({ annotation, color }) =>
    annotation.kind === 'line' ? [{ name: annotation.label || 'Reference', value: annotation.value, color }] : []) : [];
  const annotationStart = series.length + Number(overlay);
  const overlaySeries = [...(overlay ? [{ name: targetName, value: target.value, color: '#983f19' }] : []), ...references];
  const workbookSeries = [...series, ...overlaySeries.map(item => ({ ...item,
    rows: rows.map(row => ({ label: row.label, color: row.color, source: String(item.value) })),
  }))];
  if (workbookSeries.length >= 16384 || rows.length >= 1048576 || [category, title, ...workbookSeries.map(item => item.name)].some(value => value.length > 32767)
    || workbookSeries.some(item => item.rows.some(row => row.label.length > 32767 || Math.abs(Number(row.source)) > 9.99999999999999e307
      || (Number(row.source) !== 0 && Math.abs(Number(row.source)) < 2.2250738585072014e-308)))) {
    return 'The chart data exceeds the Excel worksheet limits.';
  }
  const color = (hex: string) => `<a:solidFill><a:srgbClr val="${hex.slice(1)}"/></a:solidFill>`;
  const last = rows.length + 1;
  const marker = kind === 'line' ? '<c:marker><c:symbol val="circle"/><c:size val="5"/></c:marker>' : '';
  // Some Office readers apply the series default even when the chart disables smoothing.
  const smooth = kind === 'line' ? '<c:smooth val="0"/>' : '';
  const ids = chartSetting('axId', 1) + chartSetting('axId', 2);
  const categoryRef = reference('str', '$A$2:$A$' + last, rows.map(row => row.label));
  const seriesXML = workbookSeries.map((item, j) => {
    const column = '$' + excelColumn(j + 1);
    const isTarget = j >= series.length;
    const primary = color(item.color);
    const line = isTarget ? '<a:ln w="19050">' + primary + '<a:prstDash val="dash"/></a:ln>' : '<a:ln>' + primary + '</a:ln>';
    const paint = kind === 'pie' ? rows.map((row, i) => `<c:dPt>${chartSetting('idx', i)}<c:spPr>${color(row.color)}</c:spPr></c:dPt>`).join('')
      : `<c:spPr>${kind === 'line' || isTarget ? line : primary}</c:spPr>`;
    const symbol = isTarget ? '<c:marker>' + chartSetting('symbol', rows.length === 1 ? 'dash' : 'none') + '</c:marker>' : marker;
    const values = reference('num', column + '$2:' + column + '$' + last, item.rows.map(row => String(Number(row.source))));
    return `<c:ser>${chartSetting('idx', j)}${chartSetting('order', j)}<c:tx>${reference('str', column + '$1', [item.name])}</c:tx>${paint}${symbol}<c:cat>${categoryRef}</c:cat><c:val>${values}</c:val>${isTarget ? '<c:smooth val="0"/>' : smooth}</c:ser>`;
  });
  const combo = kind === 'column' && overlaySeries.length > 0;
  const data = (combo ? seriesXML.slice(0, series.length) : seriesXML).join('');
  const additionalPlot = combo ? '<c:lineChart><c:grouping val="standard"/>' + seriesXML.slice(series.length).join('') + ids + '</c:lineChart>' : '';
  const targetExtension = node.attrs.targetValue == null ? '' : `<c:ext uri="${CHART_TARGET_EXTENSION}"><f:target xmlns:f="urn:fountainjs:chart" value="` +
    xmlEscape(node.attrs.targetValue) + '"' + (overlay ? ' series="' + series.length + '"' : '') + '>' + xmlEscape(node.attrs.targetLabel ?? '') + '</f:target></c:ext>';
  const { fill, shaded, marked } = plotReferenceFill(layout);
  const autoMin = fill && node.attrs.axisMin == null ? layout.low : null;
  const autoMax = fill && node.attrs.axisMax == null ? layout.high : null;
  const projectedBounds = (autoMin === null ? '' : ` autoMin="${autoMin}"`) + (autoMax === null ? '' : ` autoMax="${autoMax}"`);
  const annotationIDs = references.map((_, index) => annotationStart + index).join(',');
  const annotationExtension = annotations.length || marked ? `<c:ext uri="${WORD_ANNOTATION_EXTENSION}"><f:annotations xmlns:f="urn:fountainjs:chart" series="${annotationIDs}"${projectedBounds}${marked ? ' guides="1"' : ''}>${xmlEscape(JSON.stringify(annotations))}</f:annotations></c:ext>` : '';
  const extensions = targetExtension + annotationExtension;
  const displayTitle = title + (kind === 'bar' && target ? '\n' + target.caption : '') + wordAnnotationSuffix(kind, annotations);
  const chartElement = kind === 'column' ? 'bar' : kind;
  const options = chartElement === 'bar' ? chartSetting('barDir', kind === 'column' ? 'col' : 'bar') + chartSetting('grouping', 'clustered')
    : kind === 'line' ? '<c:grouping val="standard"/>' : '<c:varyColors val="1"/>';
  const chartTitle = (value: string) => '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/>' +
    value.split(/\r\n?|\n/).map(line => '<a:p><a:r><a:t>' + xmlEscape(line) + '</a:t></a:r></a:p>').join('') + '</c:rich></c:tx></c:title>';
  const min = node.attrs.axisMin ?? autoMin, max = node.attrs.axisMax ?? autoMax;
  const bounds = (max == null ? '' : chartSetting('max', max)) + (min == null ? '' : chartSetting('min', min));
  const majorUnit = node.attrs.axisInterval == null ? '' : chartSetting('majorUnit', node.attrs.axisInterval);
  const gridlines = kind === 'column' || kind === 'line' ? '<c:majorGridlines><c:spPr><a:ln w="9525">' + color('#d4d0df') + '</a:ln></c:spPr></c:majorGridlines>' : '';
  const axis = (type: 'cat' | 'val', id: number, pos: string, label: string) =>
    `<c:${type}Ax>${chartSetting('axId', id)}<c:scaling>${chartSetting('orientation', type === 'cat' && kind === 'bar' ? 'maxMin' : 'minMax')}${type === 'val' ? bounds : ''}</c:scaling>${chartSetting('axPos', pos)}${type === 'val' ? gridlines : ''}${label ? chartTitle(label) : ''}<c:tickLblPos val="low"/>${chartSetting('crossAx', 3 - id)}<c:crosses val="autoZero"/>${type === 'val' ? majorUnit : ''}</c:${type}Ax>`;
  const axes = kind === 'pie' ? '' : axis('cat', 1, kind === 'bar' ? 'l' : 'b', String(node.attrs.categoryAxisTitle ?? '')) + axis('val', 2, kind === 'bar' ? 'b' : 'l', String(node.attrs.valueAxisTitle ?? ''));
  const xml = `<c:chartSpace xmlns:c="${chartNS}" xmlns:a="${drawingNS}" xmlns:r="${OFFICE_REL_NS}"><c:chart>${chartTitle(displayTitle)}<c:plotArea><c:layout/><c:${chartElement}Chart>${options}${data}${smooth}${axes ? ids : ''}</c:${chartElement}Chart>${additionalPlot}${axes}${fill}</c:plotArea>${kind === 'pie' || workbookSeries.length > 1 ? '<c:legend><c:legendPos val="b"/></c:legend>' : ''}<c:plotVisOnly val="1"/></c:chart><c:externalData r:id="rIdData"><c:autoUpdate val="0"/></c:externalData>${extensions ? '<c:extLst>' + extensions + '</c:extLst>' : ''}</c:chartSpace>`;
  const name = fill ? chartDrawingName(index) : 'Chart ' + index;
  const drawing = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="5029200" cy="2834640"/><wp:docPr id="${drawingId}" name="${name}" descr="${xmlEscape(title)}"/><a:graphic><a:graphicData uri="${chartNS}"><c:chart xmlns:c="${chartNS}" r:id="rIdChart${index}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const backup = fill ? `<c:extLst xmlns:c="${chartNS}" kind="${kind}">${extensions}</c:extLst>` : undefined;
  return { xml, drawing, workbook: workbook(workbookSeries, category), shaded, marked, backup };
}
