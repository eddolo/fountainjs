import { strToU8, zipSync, type Zippable } from 'fflate';
import type { CommentThread } from '../comments';
import { isAutomaticTrailingParagraph } from '../core/editing-provenance';
import { isListLayout, listMarkerAffixes, type ListLayout } from '../core/list-layout';
import { isMathExpression, type MathExpression } from '../core/math-expression';
import { readDocumentPageSettings } from '../core/page-settings';
import { isParagraphLayout } from '../core/paragraph-layout';
import type { Node } from '../core/schema';
import { isTableAppearance, TABLE_EDGE_SIDES } from '../core/table-appearance';
import { isTableColumnWidth } from '../core/table-column-width';
import { isTablePlacement } from '../core/table-layout';
import { TableMap, type TableCellInfo } from '../core/table-map';
import { isTablePreferredWidth } from '../core/table-width';
import { isSafeURL } from '../core/url';
import { xmlEscape } from '../docx/opc';
import { rasterType } from '../core/raster-type';
import { writeMathML } from '../mathml/presentation';
import { inspectFootnotes, inspectPageTemplates, type PageTemplateKind, type PageTemplateVariant } from '../pages';
import { FORMULA_MIME, MAX_FORMULA_BYTES, MAX_FORMULA_PARTS } from './formula';
import { ODT_LIST_FORMATS } from './list-layout';
import { writeAnnotations } from './annotations';
import { ARCHIVE_LIMIT, EXPANDED_LIMIT, MAX_PART, MIME, ODF, xmlPart } from './package';
import { points } from './styles';
import { rasterDimensions } from '../core/raster-dimensions';
import { writePageLayout } from './page-layout';
import { writeRevisions } from './revisions';

export interface ODTExportResult {
  readonly bytes: Uint8Array;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

export interface ODTExportOptions {
  /** Resolve edited TeX when the document does not carry a semantic expression. */
  readonly resolveMath?: (latex: string, display: boolean) => MathExpression;
  /** Export attached threads as native Writer annotations. */
  readonly comments?: readonly CommentThread[];
}

type XMLAttribute = string | number | undefined;
type ListPosition = { depth: number; start: number };
const bodyListPosition: ListPosition = { depth: 0, start: 0 };
const invalidXMLCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu;
const imageSource = /^data:(image\/(?:png|jpe?g|gif|webp));base64,([a-z0-9+/=\s]+)$/i;
const rasterExtension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const color = (value: unknown) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : undefined;
const family = (value: unknown) => typeof value === 'string' && /^[\p{L}\p{N} ._-]{1,80}$/u.test(value) ? value : undefined;
const pt = (value: number) => `${Math.round(value * 1000) / 1000}pt`;
const physical = (value: unknown, maximum = 1500, signed = false) =>
  typeof value === 'number' && (signed || value >= 0) && Math.abs(value) <= maximum ? pt(value) : undefined;
const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const FOOTNOTE_STYLES = '<style:style style:name="Footnote" style:family="paragraph"><style:paragraph-properties fo:margin-left="17pt" fo:text-indent="-17pt"/><style:text-properties fo:font-size="10pt"/></style:style>'
  + '<style:style style:name="FountainNoteNumber" style:family="text"/>'
  + '<style:style style:name="FountainNoteAnchor" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>'
  + '<text:notes-configuration text:note-class="footnote" text:citation-style-name="FountainNoteNumber" text:citation-body-style-name="FountainNoteAnchor" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>';

function attributes(values: Readonly<Record<string, XMLAttribute>>) {
  return Object.entries(values).map(([key, value]) => value === undefined ? '' : ` ${key}="${xmlEscape(value)}"`).join('');
}

function checkedPart(xml: string): Uint8Array {
  const bytes = strToU8(xml);
  // Keep generated files inside the same XML profile the importer accepts.
  xmlPart(bytes);
  return bytes;
}

/** Create a self-contained OpenDocument Text file from the current document. */
export function exportODT(document: Node, options: ODTExportOptions = {}): ODTExportResult {
  if (document.type !== document.type.schema.topNodeType) throw new TypeError('ODT export needs a complete document.');
  const pending = [{ node: document, depth: 0 }];
  let nodes = 0, textLength = 0;
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    if (++nodes > 20_000 || entry.depth > 60) throw new RangeError('ODT document exceeds the export structure limit.');
    textLength += entry.node.text?.length ?? 0;
    if (textLength > MAX_PART) throw new RangeError('ODT document exceeds the text export limit.');
    for (const node of entry.node.content) pending.push({ node, depth: entry.depth + 1 });
  }

  const issues = new Map<string, ODTExportResult['issues'][number]>();
  const warn = (code: string, message: string) => issues.set(code, Object.freeze({ code, message }));
  const annotations = writeAnnotations(document, options.comments ?? [], warn, text, (node, marks, href) => {
    if (!href) return inline(marks.length === node.marks.length ? node : node.withMarks(marks));
    // Writer annotations use a hyperlink field that reads character data only.
    // Put emphasis around each field so its label survives opening and saving.
    const label = xmlEscape((node.text ?? '').replace(invalidXMLCharacters, '\ufffd')).replace(/[\t\n\r]/gu, char => `&#${char.charCodeAt(0)};`);
    return styledInline(marks, `<text:a xlink:type="simple" xlink:href="${xmlEscape(href)}">${label}</text:a>`);
  });
  document = annotations.document;
  warn('odt-generated-layout', 'The ODT uses a single generated page style. Editor history, revision state and advanced page layout are outside this export.');
  const noteReport = inspectFootnotes(document);
  const noteIssue = noteReport.issues[0];
  if (noteIssue) throw new Error(`Cannot export ODT footnotes. ${noteIssue.detail}`);
  if (noteReport.references.some(entry => ['footnote_definition', 'page_header', 'page_footer'].includes(document.child(entry.path[0]!).type.name))) {
    throw new Error('ODT does not support footnote references inside a note, header or footer.');
  }
  const pageReport = inspectPageTemplates(document);
  if (pageReport.issues[0]) throw new Error(`Cannot export ODT page templates. ${pageReport.issues[0].detail}`);
  const noteBodies = new Map(noteReport.definitions.map(entry => [entry.id, document.child(entry.path[0]!).content]));
  const noteNumbers = new Map<string, number>();
  let styles = new Map<string, { name: string; xml: string }>();
  let nextStyle = 1;
  const listStyles = new Map<string, { name: string; xml: string }>();
  const media = new Map<string, { path: string; bytes: Uint8Array; type: string }>();
  const equations: { path: string; bytes: Uint8Array }[] = [];
  let assetBytes = 0;
  let placedBytes = 0;
  let drawings = 0;
  let tables = 0;
  let tableCells = 0;

  function style(family: string, properties: string, parent?: string): string {
    if (!properties && !parent) return '';
    const key = `${family}\0${parent ?? ''}\0${properties}`;
    const existing = styles.get(key);
    if (existing) return existing.name;
    const name = `F${nextStyle++}`;
    const attrs = attributes({ 'style:name': name, 'style:family': family, 'style:parent-style-name': parent });
    styles.set(key, { name, xml: `<style:style${attrs}>${properties}</style:style>` });
    return name;
  }

  function property(family: string, values: Record<string, XMLAttribute>): string {
    const attrs = attributes(values);
    return attrs ? `<style:${family}-properties${attrs}/>` : '';
  }

  function listStyle(ordered: boolean, layout: unknown, parent: ListPosition) {
    const depth = parent.depth + 1;
    const candidate = isListLayout(layout) ? layout : undefined;
    const format = candidate && ODT_LIST_FORMATS[candidate.markerStyle];
    const absolute = parent.start + (candidate?.indentStart ?? 0);
    const modern = candidate?.firstLineIndent !== undefined || candidate?.markerAlign !== undefined;
    const geometry = candidate && depth <= 10 && !!physical(absolute) && !!physical(candidate.markerOffset, 1500, true)
      && (modern || absolute + candidate.markerOffset >= 0 && candidate.markerOffset <= 0)
      && (ordered ? format : candidate.markerStyle === 'literal') ? candidate : undefined;
    const supported = new Set<keyof ListLayout>(['unit', 'indentStart', 'markerOffset', 'markerStyle', 'markerPrefix', 'markerSuffix', 'markerAlign', 'firstLineIndent']);
    if (layout !== undefined && (!geometry || Object.keys(geometry).some(key => !supported.has(key as keyof ListLayout)))) {
      warn('odt-list-layout-omitted', 'Some list marker or layout settings are outside the ODT profile.');
    }
    const start = geometry ? absolute : 18 * (depth + 1);
    const position = { depth, start };
    const key = JSON.stringify([ordered, format, geometry && [depth, start, geometry]]);
    const existing = listStyles.get(key);
    if (existing) return { name: existing.name, position };
    const name = `FountainList${listStyles.size + 1}`;
    const tag = ordered ? 'number' : 'bullet';
    const [prefix, suffix] = geometry ? listMarkerAffixes(geometry) : [ordered ? '' : '•', ordered ? '.' : ''];
    const marker = ordered ? attributes({ 'style:num-format': format ?? '1', 'style:num-prefix': prefix || undefined, 'style:num-suffix': suffix || undefined })
      : attributes({ 'text:bullet-char': Array.from(prefix || '•')[0] });
    const levels = Array.from({ length: 10 }, (_, index) => {
      const level = index + 1;
      const own = level === depth ? geometry : undefined;
      let properties: string;
      if (own && modern) {
        const tab = start + (own.firstLineIndent ?? 0);
        if (!physical(tab) || tab <= start + own.markerOffset) warn('odt-list-tab-projected', 'Writer may advance to a default tab when the list tab is unavailable or precedes the label.');
        const align = own.markerAlign === 'right' ? 'end' : own.markerAlign === 'center' ? 'center' : undefined;
        properties = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"${attributes({ 'fo:text-align': align })}>`
          + `<style:list-level-label-alignment text:label-followed-by="listtab"${attributes({
            'text:list-tab-stop-position': physical(tab), 'fo:margin-left': pt(start), 'fo:text-indent': pt(own.markerOffset),
          })}/></style:list-level-properties>`;
      } else {
        const before = own ? pt(start + own.markerOffset) : pt(level * 18);
        const width = own ? pt(-own.markerOffset) : '18pt';
        properties = `<style:list-level-properties text:space-before="${before}" text:min-label-width="${width}"/>`;
      }
      return `<text:list-level-style-${tag} text:level="${level}"${marker}>${properties}</text:list-level-style-${tag}>`;
    }).join('');
    listStyles.set(key, { name, xml: `<text:list-style style:name="${name}">${levels}</text:list-style>` });
    return { name, position };
  }

  function text(value: string): string {
    const valid = value.replace(invalidXMLCharacters, '\ufffd');
    if (valid !== value) warn('odt-xml-character-replaced', 'Characters outside XML were replaced with U+FFFD.');
    return xmlEscape(valid).replace(/^ +| +$| {2,}|\t|\r\n?|\n/g, part => {
      if (part === '\t') return '<text:tab/>';
      if (part[0] !== ' ') return '<text:line-break/>';
      return Array.from({ length: Math.ceil(part.length / 1000) }, (_, index) => {
        const count = Math.min(1000, part.length - index * 1000);
        return count === 1 ? '<text:s/>' : `<text:s text:c="${count}"/>`;
      }).join('');
    });
  }

  function formula(node: Node, display: boolean): string {
    const latex = String(node.attrs.latex ?? '');
    let expression = node.attrs.expression;
    if (!isMathExpression(expression) && options.resolveMath) {
      try { expression = options.resolveMath(latex, display); } catch { /* Keep TeX when the host cannot compile it. */ }
    }
    if (isMathExpression(expression) && latex.trim() && latex.length <= 20_000 && equations.length < MAX_FORMULA_PARTS) {
      const label = String(node.attrs.ariaLabel ?? '').slice(0, 1_000);
      const escape = (value: string) => xmlEscape(value.replace(invalidXMLCharacters, '\ufffd')).replace(/\r/g, '&#13;');
      const math = XML + writeMathML(expression, latex, label, true, escape);
      const part = strToU8(math);
      if (part.length <= MAX_FORMULA_BYTES) {
        try {
          xmlPart(part);
          const path = `Formula${equations.length + 1}`;
          equations.push({ path, bytes: part });
          const graphic = style('graphic', property('graphic', {
            'style:vertical-pos': 'middle', 'style:vertical-rel': 'text', 'draw:ole-draw-aspect': 1,
          }));
          return `<draw:frame draw:style-name="${graphic}" draw:name="${path}" text:anchor-type="as-char"><draw:object xlink:href="./${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${label ? `<svg:desc>${escape(label)}</svg:desc>` : ''}</draw:frame>`;
        } catch { /* An oversized expression falls back to its TeX source. */ }
      }
    }
    warn('odt-math-source', 'An equation outside the native ODT profile was exported as readable TeX.');
    return text(latex);
  }

  function inline(node: Node): string {
    let content: string;
    switch (node.type.name) {
      case 'text': {
        const reviewed = annotations.inline(node, inline);
        if (reviewed !== undefined) return reviewed;
        content = text(node.text ?? '');
        break;
      }
      case 'hard_break': content = '<text:line-break/>'; break;
      case 'inline_image': return `<text:span>${image(node)}</text:span>`;
      case 'inline_math': return `<text:span>${formula(node, false)}</text:span>`;
      case 'page_field':
        if (node.attrs.kind === 'page-count') {
          if (node.marks.length) warn('odt-page-count-uses-paragraph-style', 'The page count uses its running paragraph’s style.');
          return '<text:page-count style:num-format="1">1</text:page-count>';
        }
        content = '<text:page-number style:num-format="1" text:select-page="current">1</text:page-number>';
        break;
      case 'footnote_reference': {
        const id = String(node.attrs.id);
        const reference = xmlEscape(id.replace(invalidXMLCharacters, '\ufffd'));
        if (node.marks.length) warn('odt-footnote-reference-mark-omitted', 'Writer uses its native style for footnote markers.');
        const numbered = noteNumbers.get(id);
        if (numbered !== undefined) {
          return `<text:note-ref text:note-class="footnote" text:reference-format="text" text:ref-name="${reference}">${numbered}</text:note-ref>`;
        }
        const number = noteNumbers.size + 1;
        noteNumbers.set(id, number);
        return `<text:note text:note-class="footnote" text:id="${reference}"><text:note-citation>${number}</text:note-citation><text:note-body>${blocks(noteBodies.get(id)!, 0, true) || '<text:p text:style-name="Footnote"/>'}</text:note-body></text:note>`;
      }
      default:
        warn('odt-inline-fallback', `Inline ${node.type.name} was reduced to readable text where available.`);
        return text(node.textContent);
    }
    return styledInline(node.marks, content);
  }

  function styledInline(marks: Node['marks'], content: string): string {
    const css: Record<string, XMLAttribute> = {};
    let href: string | undefined;
    for (const mark of marks) {
      switch (mark.type.name) {
        case 'tracked_change': continue; // The containing Writer paragraph serializes the edit range.
        case 'strong': css['fo:font-weight'] = 'bold'; continue;
        case 'em': css['fo:font-style'] = 'italic'; continue;
        case 'underline': css['style:text-underline-style'] = 'solid'; css['style:text-underline-width'] = 'auto'; continue;
        case 'strike': css['style:text-line-through-style'] = 'solid'; continue;
        case 'superscript':
        case 'subscript':
          if (!css['style:text-position']) {
            css['style:text-position'] = mark.type.name === 'superscript' ? 'super 58%' : 'sub 58%';
            continue;
          }
          break;
        case 'font_family': css['fo:font-family'] = family(mark.attrs.family); if (css['fo:font-family']) continue; break;
        case 'font_size': {
          const size = points(String(mark.attrs.size ?? ''), 400);
          if (size) { css['fo:font-size'] = pt(size); continue; }
          break;
        }
        case 'text_color': css['fo:color'] = color(mark.attrs.color); if (css['fo:color']) continue; break;
        case 'highlight': css['fo:background-color'] = color(mark.attrs.color); if (css['fo:background-color']) continue; break;
        case 'link': {
          const target = String(mark.attrs.href ?? '').trim();
          if (isSafeURL(target) && /^(?:https?:\/\/|mailto:)/i.test(target)) { href = target; continue; }
          warn('odt-link-omitted', 'A link outside the supported web or mail profile was exported as a label.');
          continue;
        }
      }
      warn('odt-mark-omitted', `Unsupported ${mark.type.name} formatting was omitted. Its text remains.`);
    }
    const name = style('text', property('text', css));
    if (name) content = `<text:span text:style-name="${name}">${content}</text:span>`;
    return href ? `<text:a xlink:type="simple" xlink:href="${xmlEscape(href)}">${content}</text:a>` : content;
  }

  function paragraph(content: string, node?: Node, pageBreak = false, indent = 0, monospace = false, footnote = false): string {
    const savedLayout = node?.attrs.imageLayout ?? node?.attrs.layout;
    const layout = isParagraphLayout(savedLayout) ? savedLayout : undefined;
    const align = node?.attrs.align ?? (node?.type.name === 'math_block' ? 'center' : undefined);
    const dir = node?.attrs.dir;
    const level = node?.type.name === 'heading' ? Math.min(6, Math.max(1, Math.trunc(Number(node.attrs.level)) || 1)) : 0;
    if (layout && Object.keys(layout).some(key => !['unit', 'fontFamily', 'fontSize', 'spacingBefore', 'spacingAfter',
      'indentStart', 'indentEnd', 'firstLineIndent', 'hangingIndent', 'pageBreakBefore'].includes(key))) {
      warn('odt-paragraph-layout-omitted', 'Some paragraph layout settings are outside the ODT profile.');
    }
    const indentStart = indent ? indent + (layout?.indentStart ?? 0) : layout?.indentStart;
    const textIndent = layout?.hangingIndent === undefined ? layout?.firstLineIndent : -layout.hangingIndent;
    if ([indentStart, layout?.indentEnd, textIndent].some(value => value !== undefined && Math.abs(value) > 1500)) {
      warn('odt-paragraph-indent-omitted', 'A paragraph indent outside the supported physical range was omitted.');
    }
    const paragraphProperties = property('paragraph', {
      'fo:text-align': typeof align === 'string' && ['center', 'left', 'right', 'justify', 'start', 'end'].includes(align) ? align : undefined,
      'style:writing-mode': dir === 'rtl' ? 'rl-tb' : dir === 'ltr' ? 'lr-tb' : undefined,
      'fo:margin-top': physical(layout?.spacingBefore),
      'fo:margin-bottom': physical(layout?.spacingAfter),
      'fo:margin-left': physical(indentStart, 1500, true),
      'fo:margin-right': physical(layout?.indentEnd, 1500, true),
      'fo:text-indent': physical(textIndent, 1500, true),
      'fo:break-before': pageBreak || layout?.pageBreakBefore ? 'page' : undefined,
    });
    const fontProperties = property('text', {
      'fo:font-family': monospace ? 'Liberation Mono' : family(layout?.fontFamily),
      'fo:font-size': physical(layout?.fontSize, 400),
    });
    const name = style('paragraph', paragraphProperties + fontProperties, level ? `FountainHeading${level}` : footnote ? 'Footnote' : undefined);
    const attrs = attributes({ 'text:style-name': name || undefined, 'text:outline-level': level || undefined });
    const tag = level ? 'h' : 'p';
    return `<text:${tag}${attrs}>${content}</text:${tag}>`;
  }

  function image(node: Node): string {
    const source = typeof node.attrs.src === 'string' ? node.attrs.src : '';
    const alternate = String(node.attrs.alt || node.attrs.title || '');
    let asset = media.get(source);
    if (!asset && source.length <= MAX_PART * 4 / 3 + 50) {
      const match = imageSource.exec(source);
      if (match) {
        let bytes: Uint8Array | undefined;
        try { bytes = Uint8Array.from(atob(match[2]!), char => char.charCodeAt(0)); } catch { /* Broken base64 has a text fallback. */ }
        const type = bytes && rasterType(bytes);
        if (bytes && bytes.length <= MAX_PART && type && type === match[1]!.toLowerCase().replace('image/jpg', 'image/jpeg')) {
          assetBytes += bytes.length;
          if (assetBytes > EXPANDED_LIMIT || media.size >= 200) throw new RangeError('ODT export exceeds the packaged raster limit.');
          asset = { path: `Pictures/Image${media.size + 1}.${rasterExtension[type]}`, bytes, type };
          media.set(source, asset);
        }
      }
    }
    if (!asset) {
      warn('odt-image-omitted', 'An image outside the supported embedded raster profile was exported as a text label.');
      return text(alternate || '[Image]');
    }
    placedBytes += asset.bytes.length;
    if (placedBytes > EXPANDED_LIMIT) throw new RangeError('ODT export exceeds the placed raster limit.');
    const intrinsic = rasterDimensions(asset.bytes, asset.type);
    const ratio = intrinsic ? intrinsic[0] / intrinsic[1] : undefined;
    const explicitWidth = points(String(node.attrs.width ?? ''));
    const explicitHeight = points(String(node.attrs.height ?? ''));
    const naturalWidth = intrinsic && Math.min(intrinsic[0] * .75, 430);
    const fittedWidth = explicitWidth || (explicitHeight && ratio ? explicitHeight * ratio : naturalWidth) || 120;
    const fittedHeight = explicitHeight || (ratio ? fittedWidth / ratio : 80);
    const scale = Math.min(1, 1500 / fittedWidth, 1500 / fittedHeight);
    const width = Math.max(.001, fittedWidth * scale);
    const height = Math.max(.001, fittedHeight * scale);
    if ((!explicitWidth || !explicitHeight) && !ratio) warn('odt-image-size-defaulted', 'An image needed default dimensions because the raster dimensions were unavailable.');
    return `<draw:frame draw:name="Image ${++drawings}" text:anchor-type="as-char" svg:width="${pt(width)}" svg:height="${pt(height)}"><draw:image xlink:href="${asset.path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${node.attrs.title ? `<svg:title>${xmlEscape(String(node.attrs.title).replace(invalidXMLCharacters, '\ufffd'))}</svg:title>` : ''}${alternate ? `<svg:desc>${xmlEscape(alternate.replace(invalidXMLCharacters, '\ufffd'))}</svg:desc>` : ''}</draw:frame>`;
  }

  function table(node: Node, mainStory: boolean): string {
    tableCells += node.content.reduce((total, row) => total + row.content.reduce((cells, cell) =>
      cells + Number(cell.attrs.colspan || 1) * Number(cell.attrs.rowspan || 1), 0), 0);
    if (tableCells > 4000 || node.childCount > 4000 || node.content.some(row => row.content.reduce((total, cell) => total + Number(cell.attrs.colspan || 1), 0) > 100)) {
      throw new RangeError('ODT export exceeds the supported table size.');
    }
    const map = TableMap.create(node);
    if (!map.valid || map.width > 100) throw new RangeError('ODT export needs a rectangular table grid of at most 100 columns.');
    const parent = isTableAppearance(node.attrs.appearance) ? node.attrs.appearance : undefined;
    const widths = Array.from({ length: map.width }, (_, column) => map.columnWidth(column));
    const columns = widths.map(width => {
      const name = width && isTableColumnWidth(width) ? style('table-column', property('table-column', { 'style:column-width': pt(width * .75) })) : '';
      return `<table:table-column${name ? ` table:style-name="${name}"` : ''}/>`;
    }).join('');
    const preference = isTablePreferredWidth(node.attrs.preferredWidth) ? node.attrs.preferredWidth : undefined;
    if (preference && preference.unit !== 'pt') warn('odt-table-width-omitted', 'A nonphysical table width uses the Writer default.');
    const gridWidth = node.attrs.layout === 'fixed' && widths.every(width => width && isTableColumnWidth(width))
      ? widths.reduce<number>((sum, width) => sum + width! * .75, 0) : undefined;
    const width = physical(preference?.unit === 'pt' ? preference.value : gridWidth);
    const placement = node.attrs.placement;
    const tableStyle = style('table', property('table', {
      'style:width': width,
      'table:align': isTablePlacement(placement) ? placement : width ? 'left' : undefined,
    }));
    const tableName = ++tables;

    function cellMarkup(cell: TableCellInfo): string {
      const { node: item, row, column, colspan, rowspan } = cell;
      const own = isTableAppearance(item.attrs.appearance, true) ? item.attrs.appearance : undefined;
      const inherited = { top: row === 0 ? 'top' : 'insideH', bottom: row + rowspan === map.height ? 'bottom' : 'insideH',
        left: column === 0 ? 'left' : 'insideV', right: column + colspan === map.width ? 'right' : 'insideV' } as const;
      const cellProperties: Record<string, XMLAttribute> = { 'fo:background-color': color(item.attrs.background),
        'style:vertical-align': own?.verticalAlign === 'center' ? 'middle' : own?.verticalAlign };
      for (const side of TABLE_EDGE_SIDES) {
        const direct = own?.borders?.[side];
        const border = (direct?.style === 'none' ? parent?.borders?.[inherited[side]] ?? direct : direct ?? parent?.borders?.[inherited[side]]);
        if (border) cellProperties[`fo:border-${side}`] = 'width' in border ? `${pt(border.width)} ${border.style} ${border.color}` : 'none';
        cellProperties[`fo:padding-${side}`] = physical(own?.padding?.[side] ?? parent?.padding?.[side], 1000);
      }
      const name = style('table-cell', property('table-cell', cellProperties));
      const attrs = attributes({ 'table:style-name': name || undefined, 'table:number-columns-spanned': colspan > 1 ? colspan : undefined,
        'table:number-rows-spanned': rowspan > 1 ? rowspan : undefined });
      return `<table:table-cell${attrs}>${blocks(item.content, 0, false, mainStory)}</table:table-cell>`;
    }

    let headers = 0;
    while (headers < map.height && Array.from({ length: map.width }, (_, column) => map.cellAt(headers, column)!.node.type.name).every(name => name === 'table_header')) headers++;
    if (map.cells.some(cell => cell.node.type.name === 'table_header' && (cell.row >= headers || cell.row + cell.rowspan > headers))) {
      warn('odt-table-header-normalized', 'Some individual header cells fall outside leading header rows. Writer stores their text as table cells.');
    }
    const rows = node.content.map((_, row) => {
      const cells = Array.from({ length: map.width }, (_, column) => {
        const cell = map.cellAt(row, column)!;
        return cell.row === row && cell.column === column ? cellMarkup(cell) : '<table:covered-table-cell/>';
      }).join('');
      return `<table:table-row>${cells}</table:table-row>`;
    });
    const leading = headers ? `<table:table-header-rows>${rows.slice(0, headers).join('')}</table:table-header-rows>` : '';
    return `<table:table table:name="Table${tableName}"${tableStyle ? ` table:style-name="${tableStyle}"` : ''}>${columns}${leading}${rows.slice(headers).join('')}</table:table>`;
  }

  function blocks(children: readonly Node[], indent = 0, footnote = false, mainStory = false, parentList = bodyListPosition): string {
    let body = '';
    let pageBreak = false;
    for (let index = 0; index < children.length; index += 1) {
      const node = children[index]!;
      if (node.type.name === 'page_break') {
        if (pageBreak) body += paragraph('', undefined, true);
        pageBreak = true;
        continue;
      }
      const type = node.type.name;
      if (mainStory && type === 'paragraph') {
        const boundary = revisions.boundary(children, index, pageBreak, inline,
          (value, paragraphNode) => paragraph(value, paragraphNode, false, indent));
        if (boundary !== undefined) {
          body += boundary.xml;
          index = boundary.through;
          continue;
        }
      }
      if (type === 'paragraph' || type === 'heading' || type === 'code_block' || type === 'math_block' || type === 'image_super' || type === 'image') {
        if (type === 'code_block') warn('odt-code-projected', 'Code remains editable text with a monospace style. Its language metadata is outside this export.');
        const isImage = type === 'image_super' || type === 'image';
        if (isImage) {
          body += paragraph(image(node), node, pageBreak, indent);
          const caption = node.content.length ? paragraph(node.content.map(inline).join(''))
            : node.attrs.caption ? paragraph(text(String(node.attrs.caption))) : '';
          if (caption) {
            warn('odt-caption-projected', 'Figure captions were exported as adjacent editable paragraphs.');
            body += caption;
          }
        } else {
          const content = type === 'math_block' ? formula(node, true)
            : mainStory && (type === 'paragraph' || type === 'heading')
              ? revisions.paragraph(node, inline, value => paragraph(value, node)) : node.content.map(inline).join('');
          body += paragraph(content, node, pageBreak, indent, type === 'code_block', footnote && type === 'paragraph');
        }
        pageBreak = false;
        continue;
      }
      if (pageBreak) { body += paragraph('', undefined, true); pageBreak = false; }
      if (type === 'table') body += table(node, mainStory);
      else if (type === 'ordered_list' || type === 'bullet_list' || type === 'task_list') {
        const ordered = type === 'ordered_list';
        const start = Number(node.attrs.start ?? 1);
        const tasks = type === 'task_list';
        if (tasks) warn('odt-task-projected', 'Tasks were exported as bullets with visible checked or unchecked labels.');
        const { name, position } = listStyle(ordered, node.attrs.layout, parentList);
        body += `<text:list text:style-name="${name}">${node.content.map((item, index) => {
          const counter = ordered && index === 0 && Number.isSafeInteger(start) && start >= 0 && start < 1e9 && start !== 1 ? ` text:start-value="${start}"` : '';
          if (!tasks) return `<text:list-item${counter}>${blocks(item.content, 0, false, mainStory, position) || '<text:p/>'}</text:list-item>`;
          const first = item.content[0];
          const label = item.attrs.checked ? '☑ ' : '☐ ';
          return `<text:list-item>${first?.type.name === 'paragraph' ? paragraph(text(label) + first.content.map(inline).join(''), first) + blocks(item.content.slice(1), 0, false, false, position) : paragraph(text(label)) + blocks(item.content, 0, false, false, position)}</text:list-item>`;
        }).join('')}</text:list>`;
      } else if (type === 'blockquote') {
        warn('odt-quote-projected', 'Quotes were exported as indented text.');
        body += blocks(node.content, indent + 18, false, false, parentList);
      } else {
        warn('odt-block-fallback', `Block ${type} was exported as readable content where available.`);
        body += node.content.length && node.content.every(child => !child.type.isInline)
          ? blocks(node.content, indent, false, false, parentList) : paragraph(text(node.textContent));
      }
      if (body.length > MAX_PART) throw new RangeError('ODT export exceeds the content part limit.');
    }
    return pageBreak ? body + paragraph('', undefined, true) : body;
  }

  const children = isAutomaticTrailingParagraph(document.content.at(-1)) ? document.content.slice(0, -1) : document.content;
  const mainStory = children.filter(node => !['footnote_definition', 'page_header', 'page_footer'].includes(node.type.name));
  const revisions = writeRevisions(document, warn);
  const body = blocks(mainStory, 0, false, true) || '<text:p/>';
  if (noteNumbers.size !== noteBodies.size) throw new Error('ODT could not write a footnote anchor in an unsupported block.');
  const namespace = Object.fromEntries(Object.entries(ODF).filter(([prefix]) => prefix !== 'manifest' && (prefix !== 'loext' || annotations.extended))
    .map(([prefix, uri]) => [`xmlns:${prefix}`, uri]));
  const root = attributes({ ...namespace, 'office:version': '1.3' });
  const content = checkedPart(`${XML}<office:document-content${root}><office:automatic-styles>${[...styles.values()].map(item => item.xml).join('')}</office:automatic-styles><office:body><office:text>${revisions.registry()}${body}</office:text></office:body></office:document-content>`);
  styles = new Map();
  const templates: Partial<Record<PageTemplateKind, Partial<Record<PageTemplateVariant, string>>>> = {};
  for (const { kind, variant, path } of pageReport.templates) {
    (templates[kind] ??= {})[variant] = blocks(document.child(path[0]!).content) || '<text:p/>';
  }
  annotations.verify();
  const headings = Array.from({ length: 6 }, (_, index) => `<style:style style:name="FountainHeading${index + 1}" style:family="paragraph" style:default-outline-level="${index + 1}"><style:paragraph-properties fo:keep-with-next="always"/><style:text-properties fo:font-size="${[20, 16, 14, 12, 11, 11][index]}pt" fo:font-weight="bold"/></style:style>`).join('');
  const page = readDocumentPageSettings(document);
  if (page && (page.headerDistance !== undefined && !templates.header || page.footerDistance !== undefined && !templates.footer || page.gutter
    || Object.values(page).some(value => typeof value === 'number' && (value < 0 || value > 1500)))) {
    warn('odt-page-geometry-omitted', 'Page settings outside the supported paper and margin profile were omitted.');
  }
  const templateStyles = [...styles.values()].map(item => item.xml).join('');
  const stylePart = checkedPart(`${XML}<office:document-styles${root}><office:styles>${headings}${[...listStyles.values()].map(item => item.xml).join('')}${noteBodies.size ? FOOTNOTE_STYLES : ''}</office:styles>${writePageLayout(page, noteBodies.size > 0, templates, templateStyles)}</office:document-styles>`);
  const assets = [...media.values()];
  const files = [{ path: 'content.xml', bytes: content, type: 'text/xml' }, { path: 'styles.xml', bytes: stylePart, type: 'text/xml' }, ...assets,
    ...equations.map(item => ({ path: `${item.path}/content.xml`, bytes: item.bytes, type: 'text/xml' }))];
  const directories = equations.map(item => ({ path: `${item.path}/`, type: FORMULA_MIME }));
  const entries = [{ path: '/', type: MIME }, ...directories, ...files].map(item => `<manifest:file-entry manifest:full-path="${item.path}" manifest:media-type="${item.type}"/>`).join('');
  const manifest = checkedPart(`${XML}<manifest:manifest xmlns:manifest="${ODF.manifest}" manifest:version="1.3">${entries}</manifest:manifest>`);
  if (files.reduce((total, file) => total + file.bytes.length, manifest.length + MIME.length) > EXPANDED_LIMIT) {
    throw new RangeError('ODT export exceeds the expanded package limit.');
  }
  const archive: Zippable = { mimetype: [strToU8(MIME), { level: 0 }], 'META-INF/manifest.xml': manifest };
  for (const file of files) archive[file.path] = file.bytes;
  const bytes = zipSync(archive, { level: 6, mtime: new Date(2000, 0, 1) });
  if (bytes.length > ARCHIVE_LIMIT) throw new RangeError('ODT export exceeds the 8 MiB archive limit.');
  return Object.freeze({ bytes, issues: Object.freeze([...issues.values()]) });
}
