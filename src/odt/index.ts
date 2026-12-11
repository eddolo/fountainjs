import type { CommentThread } from '../comments';
import type { Node, Schema } from '../core/schema';
import { isTableColumnWidth } from '../core/table-column-width';
import { isSafeURL } from '../core/url';
import { xmlEscape } from '../docx/opc';
import { rasterDataURL, rasterType } from '../core/raster-type';
import type { XMLElement } from '../docx/xml-types';
import { ServerHTMLImporter } from '../html/server';
import { readAnnotations } from './annotations';
import { FORMULA_MIME, formulaPath, mathRoot, MAX_FORMULA_BYTES, MAX_FORMULA_PARTS, readFormula } from './formula';
import { attr, children, kind, MIME, openODT, resourcePath, xmlPart } from './package';
import { readPageLayout } from './page-layout';
import { readRevisions } from './revisions';
import { emphasisTags, odtEmphasis, points, readStyles, type Appearance } from './styles';
export { exportODT, type ODTExportOptions, type ODTExportResult } from './export';

export interface ODTImportIssue {
  readonly code: string;
  readonly message: string;
  readonly sourcePart?: string;
}

export interface ODTImportResult {
  readonly document: Node;
  readonly issues: readonly ODTImportIssue[];
  readonly comments: readonly CommentThread[];
}

const MAX_HTML = 2 * 1024 * 1024;
const MAX_PLACED_MEDIA = 24 * 1024 * 1024;
const raster = /^image\/(?:png|jpeg|gif|webp)$/;
const portableNoteId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const xmlText = (value: string) => xmlEscape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
const textOnly = (node: XMLElement | undefined) => node?.children.filter((child): child is string => typeof child === 'string').join('').trim() ?? '';
const htmlStyle = (rules: readonly string[]) => rules.length ? ` style="${xmlEscape(rules.join(';'))}"` : '';
const declarations = (properties: Record<string, string | undefined>) => Object.entries(properties)
  .flatMap(([name, value]) => value ? [`${name}:${value}`] : []);
const validListStart = (value: number) => Number.isInteger(value) && value >= 0 && value < 1e9;
type ListCounter = { depth: number; style?: string; next?: number };
type ListFlow = { previous?: ListCounter };

function boundedJoin(parts: Iterable<string>): string {
  let result = '';
  for (const part of parts) {
    if (result.length + part.length > MAX_HTML) throw new RangeError('ODT editable projection exceeds 2 MiB.');
    result += part;
  }
  return result;
}

function repeatCount(value: string | undefined, maximum: number): number {
  if (value === undefined) return 1;
  if (!/^[1-9]\d{0,8}$/.test(value) || Number(value) > maximum) throw new RangeError('ODT text or table repetition exceeds its supported bounds.');
  return Number(value);
}

function repeatMarkup(value: string, count: number): string {
  if (value.length * count > MAX_HTML) throw new RangeError('ODT editable projection exceeds 2 MiB.');
  return value.repeat(count);
}

function formatted(text: string, style: Appearance): string {
  if (!text) return '';
  for (const emphasis of odtEmphasis(style)) {
    const tag = emphasisTags[emphasis];
    text = `<${tag}>${text}</${tag}>`;
  }
  const css = declarations({ color: style.color, 'background-color': style.background,
    'font-size': /^\d+(?:\.\d+)?pt$/.test(style.size ?? '') ? style.size : undefined, 'font-family': style.family });
  return css.length ? `<span${htmlStyle(css)}>${text}</span>` : text;
}

function paragraphLayout(style: Appearance, template = false, headerIndent?: number): string {
  const spacingBefore = points(style.spaceBefore);
  const spacingAfter = points(style.spaceAfter);
  const fontSize = template ? points(style.size, 384) || undefined : undefined;
  const fontFamily = template ? style.family : undefined;
  const indentStart = style.indentStart === undefined ? headerIndent : style.indentStart ?? undefined;
  const indentEnd = style.indentEnd ?? undefined;
  const textIndent = style.autoIndent ? undefined : style.textIndent ?? undefined;
  if ([spacingBefore, spacingAfter, fontSize, fontFamily, indentStart, indentEnd, textIndent].every(value => value === undefined)) return '';
  return ` data-fountain-paragraph-layout="${xmlEscape(JSON.stringify({
    unit: 'pt', spacingBefore, spacingAfter, fontSize, fontFamily, indentStart, indentEnd,
    ...(textIndent === undefined ? {} : textIndent < 0 ? { hangingIndent: -textIndent } : { firstLineIndent: textIndent }),
  }))}"`;
}

/** Import packaged ODF text into an existing Fountain schema without a DOM. */
export function importODT(input: ArrayBuffer | Uint8Array, schema: Schema): ODTImportResult {
  const archive = openODT(input);
  const manifest = children(xmlPart(archive.get('META-INF/manifest.xml')), 'manifest:manifest')[0];
  if (!manifest) throw new Error('ODT is missing its package manifest.');
  const declaredImages = new Map<string, string>();
  const declaredFormulas = new Set<string>();
  let declaredText = false;
  for (const entry of children(manifest, 'manifest:file-entry')) {
    if (children(entry, 'manifest:encryption-data').length) throw new Error('Encrypted ODT cannot be imported.');
    const path = attr(entry, 'manifest', 'full-path');
    const media = attr(entry, 'manifest', 'media-type') ?? '';
    if (path === '/') declaredText = media === MIME;
    if (path && raster.test(media) && resourcePath(path) === path) declaredImages.set(path, media);
    if (path?.endsWith('/') && media === FORMULA_MIME) {
      const directory = path.slice(0, -1);
      if (resourcePath(directory) === directory) declaredFormulas.add(directory);
    }
  }
  if (!declaredText) throw new Error('ODT manifest does not declare an OpenDocument Text package.');
  const source = xmlPart(archive.get('content.xml'));
  const content = children(source, 'office:document-content')[0];
  const body = content && children(content, 'office:body')[0];
  const text = body && children(body, 'office:text')[0];
  if (!text) throw new Error('ODT has no editable text body.');
  const issues = new Map<string, ODTImportIssue>();
  const warn = (code: string, message: string, sourcePart = 'content.xml') => {
    const key = `${code}\0${message}\0${sourcePart}`;
    if (!issues.has(key)) issues.set(key, Object.freeze({ code, message, sourcePart }));
  };
  warn('odt-editable-projection', 'The document uses an editable flow. Advanced Writer styling, embedded objects and unsupported features remain in the source archive.');
  const identified = new Map<string, XMLElement | null>();
  const listCounters = new WeakMap<XMLElement, ListCounter>();
  function readIDs(node: XMLElement): void {
    const id = node.attrs['xml:id'];
    if (id) identified.set(id, identified.has(id) ? null : node);
    for (const child of children(node)) readIDs(child);
  }
  readIDs(source);
  const stylePart = archive.get('styles.xml');
  const parts = stylePart ? [xmlPart(stylePart), source] : [source];
  const styles = readStyles(parts, warn);
  const annotations = readAnnotations(parts, schema, styles.resolve, warn);
  const paragraphStyle = (node: XMLElement) => styles.resolve('paragraph', attr(node, 'text', 'style-name'));
  const paragraphGeometry = (node: XMLElement) => {
    const { align, spaceBefore, spaceAfter, indentStart, indentEnd, textIndent, autoIndent, writingMode, masterPage } = paragraphStyle(node);
    return JSON.stringify([align, spaceBefore, spaceAfter, indentStart, indentEnd, autoIndent ? undefined : textIndent, writingMode, masterPage]);
  };
  const revisions = readRevisions(parts, text, schema, warn, node => {
    const style = paragraphStyle(node);
    return style.breakBefore !== 'page' && !Number(style.outline);
  }, (left, right) => paragraphGeometry(left) === paragraphGeometry(right));
  const page = readPageLayout(parts, text, styles.resolve, warn);

  const wantedImages = new Set<string>();
  const wantedFormulas = new Map<string, string>();
  const footnoteTargets = new Map<string, XMLElement | null>();
  const pending = [{ element: text, noteBody: false }, ...(page?.templates ?? []).map(({ source: element }) => ({ element, noteBody: true }))];
  while (pending.length) {
    const { element, noteBody } = pending.pop()!;
    const type = kind(element);
    if (type === 'text:tracked-changes') continue;
    if (!noteBody && type === 'text:note' && attr(element, 'text', 'note-class') === 'footnote') {
      const id = attr(element, 'text', 'id');
      if (id) footnoteTargets.set(id, footnoteTargets.has(id) ? null : element);
    }
    if (type === 'draw:image') {
      const path = resourcePath(attr(element, 'xlink', 'href') ?? '');
      if (path && declaredImages.has(path)) wantedImages.add(path);
    }
    if (type === 'draw:object') {
      const directory = formulaPath(element);
      if (directory && declaredFormulas.has(directory)) wantedFormulas.set(directory, `${directory}/content.xml`);
    }
    for (const child of children(element)) pending.push({ element: child, noteBody: noteBody || type === 'text:note' });
  }
  if (wantedFormulas.size > MAX_FORMULA_PARTS) throw new RangeError('ODT exceeds the formula object limit.');
  const wantedParts = new Set([...wantedImages, ...wantedFormulas.values()]);
  if (wantedParts.size) archive.read(wantedParts);
  const formulas = new Map<string, ReturnType<typeof readFormula>>();
  for (const [directory, path] of wantedFormulas) {
    const bytes = archive.get(path);
    try {
      const formula = bytes && bytes.length <= MAX_FORMULA_BYTES && mathRoot(xmlPart(bytes));
      if (!formula) throw new Error('Missing or oversized MathML.');
      formulas.set(directory, readFormula(formula));
    } catch {
      warn('odt-formula-unavailable', 'A packaged Writer formula was missing or invalid. Its readable label remains where available.', path);
    }
  }
  const byPath = new Map<string, string>();
  const media = new Map<string, { url: string; size: number }>();
  for (const path of wantedImages) {
    const bytes = archive.get(path);
    const type = bytes && rasterType(bytes);
    if (!bytes || !type || type !== declaredImages.get(path)) continue;
    const key = `https://odt.invalid/asset/${media.size}`;
    byPath.set(path, key);
    media.set(key, { url: rasterDataURL(bytes, type), size: bytes.length });
  }
  if (declaredImages.size > media.size) warn('odt-archive-images-unrepresented', 'Some raster parts in the original archive were unused or could not be recovered.', 'META-INF/manifest.xml');

  const hasFootnotes = Boolean(schema.nodes.footnote_reference && schema.nodes.footnote_definition);
  const linkedNotes = new Map<XMLElement, { id: string; body: XMLElement }>();
  const fallbackNotes = new Map<XMLElement, { label: string; body: XMLElement }>();
  const seenNoteAnchors = new Set<XMLElement>();
  let inNoteBody = false;
  let inPageTemplate = false;
  let nextNoteId = 1;
  let reportedNoteNumbering = false;

  function noteLink(note: XMLElement, body: XMLElement, label: string): string {
    let entry = linkedNotes.get(note);
    if (!entry) {
      const nativeId = attr(note, 'text', 'id');
      let id = nativeId && portableNoteId.test(nativeId) && footnoteTargets.get(nativeId) === note ? nativeId : '';
      if (!id) {
        do { id = `odt-note-${nextNoteId++}`; } while (footnoteTargets.has(id));
        if (nativeId) warn('odt-footnote-id-normalized', 'An ambiguous or unsupported Writer note identifier was replaced.');
      }
      entry = { id, body };
      linkedNotes.set(note, entry);
    }
    return `<sup data-fountain-footnote-reference="${entry.id}">${xmlText(label)}</sup>`;
  }

  function noteMarker(note: XMLElement, inherited: Appearance): string {
    const citation = children(note, 'text:note-citation')[0];
    const noteBody = children(note, 'text:note-body')[0];
    const type = attr(note, 'text', 'note-class');
    const label = textOnly(citation) || (type === 'endnote' ? '[Endnote]' : '[Footnote]');
    if (noteBody && type === 'footnote' && hasFootnotes && !inNoteBody && !inPageTemplate) {
      seenNoteAnchors.add(note);
      const reference = noteLink(note, noteBody, label);
      if ((citation && attr(citation, 'text', 'label') !== undefined)
        || (!reportedNoteNumbering && label !== String(linkedNotes.size))) {
        reportedNoteNumbering = true;
        warn('odt-footnote-numbering-normalized', 'Writer notes use Fountain’s document-wide decimal numbering. Custom labels or numbering were normalized.');
      }
      return reference;
    }
    if (noteBody) fallbackNotes.set(note, { label: `${type === 'endnote' ? 'Endnote' : 'Footnote'} ${label}`, body: noteBody });
    warn('odt-note-projected-as-text', 'A note outside the editable footnote profile was kept as a marker with its readable body at the end.');
    return formatted(xmlText(label), { ...inherited, position: 'super' });
  }

  function noteReference(reference: XMLElement, inherited: Appearance): string {
    const label = textOnly(reference);
    const nativeId = attr(reference, 'text', 'ref-name');
    const note = nativeId && footnoteTargets.get(nativeId);
    const noteBody = note && children(note, 'text:note-body')[0];
    if (note && noteBody && hasFootnotes && !inNoteBody && !inPageTemplate && attr(reference, 'text', 'note-class') === 'footnote'
      && attr(reference, 'text', 'reference-format') === 'text') {
      if (!seenNoteAnchors.has(note)) {
        warn('odt-forward-footnote-reference', 'A footnote field precedes its note anchor. Native export places the note at the first reference.');
      }
      return noteLink(note, noteBody, label);
    }
    warn('odt-note-field-projected-as-text', 'A note field outside the supported number reference profile was kept as text.');
    return formatted(xmlText(label), inherited);
  }

  function drawing(frame: XMLElement, standalone: boolean, style?: Appearance): string {
    const imageNode = children(frame, 'draw:image')[0];
    const path = imageNode && resourcePath(attr(imageNode, 'xlink', 'href') ?? '');
    const src = path && byPath.get(path);
    const title = textOnly(children(frame, 'svg:title')[0]);
    const description = textOnly(children(frame, 'svg:desc')[0]);
    const alternate = description || title || attr(frame, 'draw', 'name') || '';
    const object = children(frame, 'draw:object')[0];
    const directory = object && formulaPath(object);
    const embedded = object && !attr(object, 'xlink', 'href') ? mathRoot(object) : undefined;
    if (embedded || directory && wantedFormulas.has(directory)) {
      const formula = embedded ? readFormula(embedded) : formulas.get(directory!);
      const sourcePart = directory ? wantedFormulas.get(directory) : undefined;
      const tag = standalone ? 'div' : 'span';
      const nodeType = standalone ? 'math_block' : 'inline_math';
      if (formula?.latex && schema.nodes[nodeType]) {
        if (!formula.expression) warn('odt-formula-presentation-omitted', 'The editable TeX was kept, but some MathML presentation was outside the supported profile.', sourcePart);
        const expression = formula.expression ? ` data-fountain-math-expression="${xmlText(JSON.stringify(formula.expression))}"` : '';
        const label = (description || title || formula.label).slice(0, 1_000);
        return `<${tag} data-fountain-math="${standalone ? 'block' : 'inline'}" data-latex="${xmlText(formula.latex)}" data-math-aria-label="${xmlText(label)}"${expression}${standalone && style ? paragraphLayout(style) : ''}>${xmlText(formula.latex)}</${tag}>`;
      }
      warn('odt-formula-text-fallback', 'A Writer formula was reduced to readable text. Its original object remains in the ODT.', sourcePart);
      const fallback = xmlText(formula?.latex || formula?.text || alternate || '[Writer formula]');
      return standalone ? `<p>${fallback}</p>` : fallback;
    }
    if (!src) {
      warn('odt-media-omitted', 'A drawing, linked image, or embedded object was outside the supported packaged raster profile.');
      return standalone ? `<p>${xmlText(alternate)}</p>` : xmlText(alternate);
    }
    if (children(frame).some(node => !['draw:image', 'svg:title', 'svg:desc'].includes(kind(node)))) {
      warn('odt-object-preview', 'An embedded object was represented by its packaged raster preview.');
    }
    const width = points(attr(frame, 'svg', 'width'));
    const height = points(attr(frame, 'svg', 'height'));
    const css = declarations({
      width: width ? `${Math.round(width * 4 / 3 * 1000) / 1000}px` : undefined,
      height: height ? `${Math.round(height * 4 / 3 * 1000) / 1000}px` : undefined,
    });
    const tag = `<img src="${src}" alt="${xmlText(alternate)}" title="${xmlText(title)}"${htmlStyle(css)}${style ? paragraphLayout(style) : ''}>`;
    const align = style?.align === 'center' ? 'center'
      : style?.align === 'right' || style?.align !== 'left' && style?.writingMode === 'rl-tb' ? 'right' : 'left';
    if (standalone && !['as-char', undefined].includes(attr(frame, 'text', 'anchor-type'))) {
      warn('odt-floating-image-projected', 'A floating image was placed in the editable flow.');
    }
    return standalone ? `<figure data-align="${align}">${tag}</figure>` : tag;
  }

  function inline(parent: XMLElement, inherited: Appearance): string {
    return boundedJoin(parent.children.map(child => {
      if (typeof child === 'string') return formatted(revisions.fragment(xmlText(child)), inherited);
      const type = kind(child);
      if (type === 'text:line-break') return revisions.lineBreak();
      if (type === 'text:s') return formatted(revisions.fragment(repeatMarkup(' ', repeatCount(attr(child, 'text', 'c'), 1000))), inherited);
      if (type === 'text:tab') return formatted(revisions.fragment('&#9;'), inherited);
      if (revisions.isMarker(type)) return revisions.project(child, (deleted, ownStyle) => inline(deleted, ownStyle ? paragraphStyle(deleted) : inherited));
      if (type === 'draw:frame') return drawing(child, false);
      if (type === 'office:annotation' || type === 'office:annotation-end') {
        return annotations.capture(child, true);
      }
      if (type === 'text:note') return noteMarker(child, inherited);
      if (type === 'text:note-ref') return noteReference(child, inherited);
      if (type === 'text:page-number' || type === 'text:page-count') {
        const value = xmlText(textOnly(child));
        const fixed = attr(child, 'text', 'fixed');
        const mode = attr(child, 'text', 'select-page');
        const offset = attr(child, 'text', 'page-adjust');
        const numbering = attr(child, 'style', 'num-format');
        const field = type.slice(5);
        if (inPageTemplate && schema.nodes.page_field && (numbering === '1' || !numbering && page?.decimalFields)
          && (!fixed || fixed === 'false' || fixed === '0') && (!mode || mode === 'current') && (!offset || Number(offset) === 0)) {
          return formatted(`<span data-fountain-page-field="${field}">${value}</span>`, inherited);
        }
        warn('odt-page-field-projected-as-text', 'A page field outside the supported running decimal page-number profile was kept as cached text.');
        return formatted(value, inherited);
      }
      if (type === 'text:span' || type === 'text:a') {
        const appearance = { ...inherited, ...styles.resolve('text', attr(child, 'text', 'style-name')) };
        const label = inline(child, appearance);
        if (type === 'text:span') return label;
        const href = attr(child, 'xlink', 'href')?.trim();
        if (href && /^(?:https?:\/\/|mailto:)/i.test(href) && isSafeURL(href)) return `<a href="${xmlText(href)}">${label}</a>`;
        warn('odt-link-omitted', 'An XML link was not a supported web or email destination. The label remains.');
        return label;
      }
      warn('odt-inline-feature-projected', 'An unsupported inline feature was reduced to readable text when available.');
      return formatted(xmlText(textOnly(child)), inherited);
    }));
  }

  function paragraph(node: XMLElement, isHeading: boolean, headerIndent?: number): string {
    const style = paragraphStyle(node);
    const usable = node.children.filter(child => typeof child !== 'string' || child.trim());
    const first = usable[0];
    const priorBreak = style.breakBefore === 'page'
      ? schema.nodes.page_break ? '<hr data-fountain-page-break="true">' : (warn('odt-page-break-omitted', 'The receiving schema has no manual page break.'), '')
      : '';
    if (usable.length === 1 && first && typeof first !== 'string' && kind(first) === 'draw:frame') return priorBreak + drawing(first, true, style);
    const level = Math.min(6, Math.max(1, Math.trunc(Number(attr(node, 'text', 'outline-level') || style.outline)) || 1));
    const tag = isHeading || style.outline && Number(style.outline) > 0 ? `h${level}` : 'p';
    const dir = style.writingMode === 'rl-tb' ? ' dir="rtl"' : style.writingMode === 'lr-tb' ? ' dir="ltr"' : '';
    return `${priorBreak}<${tag}${dir}${paragraphLayout(style, inPageTemplate, headerIndent)}${htmlStyle(declarations({ 'text-align': style.align }))}>${revisions.paragraphMarker(node)}${inline(node, style)}</${tag}>`;
  }

  let cellCount = 0;
  function table(node: XMLElement): string {
    const tableStyle = styles.resolve('table', attr(node, 'table', 'style-name'));
    const grid: number[] = [];
    for (const column of children(node, 'table:table-column')) {
      const repetitions = repeatCount(attr(column, 'table', 'number-columns-repeated'), 100);
      if (grid.length + repetitions > 100) {
        warn('odt-table-grid-omitted', 'Column widths above the supported 100-column grid were omitted.');
        grid.length = 0;
        break;
      }
      const width = styles.resolve('table-column', attr(column, 'table', 'style-name')).columnWidth;
      const pixels = width === undefined ? 0 : Math.round(width * 4 / 3 * 1000) / 1000;
      grid.push(...Array<number>(repetitions).fill(isTableColumnWidth(pixels) ? pixels : 0));
    }
    const layout = grid.length > 0 && grid.every(width => width > 0) ? ' data-fountain-table-layout="fixed"' : '';
    const preference = tableStyle.tableWidth === undefined ? ''
      : ` data-fountain-table-preferred-width="${xmlEscape(JSON.stringify({ unit: 'pt', value: tableStyle.tableWidth }))}"`;
    const placement = tableStyle.tableAlign ? ` data-fountain-table-placement="${tableStyle.tableAlign}"` : '';
    // Native tables do not acquire Fountain's default borders in the absence
    // of explicit source borders. Cell declarations can add edges and padding.
    const appearance = tableStyle.tableWidth !== undefined ? ' data-fountain-table-appearance="{&quot;unit&quot;:&quot;pt&quot;}"' : '';
    const renderRows = (parent: XMLElement, header: boolean): string => boundedJoin(children(parent).map(row => {
      const type = kind(row);
      if (type === 'table:table-header-rows') return `<thead>${renderRows(row, true)}</thead>`;
      if (type === 'table:table-rows' || type === 'table:table-row-group') return renderRows(row, header);
      if (type !== 'table:table-row') return '';
      const rows = repeatCount(attr(row, 'table', 'number-rows-repeated'), 100);
      const tag = header ? 'th' : 'td';
      let column = 0;
      const markup = boundedJoin(children(row).map(cell => {
        const cellType = kind(cell);
        if (cellType !== 'table:table-cell' && cellType !== 'table:covered-table-cell') return '';
        const repetitions = repeatCount(attr(cell, 'table', 'number-columns-repeated'), 100);
        const startingColumn = column;
        column += repetitions;
        if (cellType === 'table:covered-table-cell') return '';
        const columns = repeatCount(attr(cell, 'table', 'number-columns-spanned'), 100);
        const height = repeatCount(attr(cell, 'table', 'number-rows-spanned'), 100);
        cellCount += rows * repetitions;
        if (cellCount > 4000) throw new RangeError('ODT exceeds the 4,000 projected table cell limit.');
        const appearance = styles.resolve('table-cell', attr(cell, 'table', 'style-name'));
        const span = `${columns > 1 ? ` colspan="${columns}"` : ''}${height > 1 ? ` rowspan="${height}"` : ''}`;
        const paint = appearance.cell ? ` data-fountain-table-appearance="${xmlEscape(JSON.stringify(appearance.cell))}"` : '';
        const nested = blocks(cell) || '<p></p>';
        const css = htmlStyle(declarations({ 'background-color': appearance.background }));
        return boundedJoin(Array.from({ length: repetitions }, (_, index) => {
          const widths = grid.slice(startingColumn + index, startingColumn + index + columns);
          const size = widths.length === columns && widths.some(width => width > 0) ? ` data-colwidth="${widths.join(',')}"` : '';
          return `<${tag}${span}${paint}${size}${css}>${nested}</${tag}>`;
        }));
      }));
      return repeatMarkup(`<tr>${markup}</tr>`, rows);
    }));
    return `<table${layout}${preference}${placement}${appearance}>${renderRows(node, false)}</table>`;
  }

  function listStart(node: XMLElement): number | undefined {
    const raw = attr(node, 'text', 'start-value');
    if (raw === undefined) return;
    const start = Number(raw);
    if (/^\+?\d+$/u.test(raw.trim()) && validListStart(start)) return start;
    warn('odt-list-start-omitted', 'A list start outside the supported integer range was omitted.');
  }

  function list(node: XMLElement, depth: number, inherited: string | undefined, flow: ListFlow): string {
    const name = attr(node, 'text', 'style-name') ?? inherited;
    const definition = name ? styles.lists.get(name) : undefined;
    const level = definition && children(definition).find(part => Number(attr(part, 'text', 'level') ?? 1) === depth);
    const ordered = level && kind(level) === 'text:list-level-style-number';
    if (level && (kind(level) === 'text:list-level-style-image'
      || ordered && attr(level, 'style', 'num-format') !== '1')) warn('odt-list-marker-normalized', 'Custom list markers were converted to standard bullets or decimal numbering.');
    const items = children(node, 'text:list-item');
    const tag = ordered ? 'ol' : 'ul';
    const reference = attr(node, 'text', 'continue-list');
    const continuation = attr(node, 'text', 'continue-numbering');
    const target = reference === undefined ? undefined : identified.get(reference);
    const sameStyle = flow.previous?.style === name && (continuation === 'true' || continuation === '1');
    const previous = target ? listCounters.get(target) : reference === undefined && sameStyle ? flow.previous : undefined;
    const continued = ordered && previous?.depth === depth && validListStart(previous.next ?? -1) ? previous.next : undefined;
    if (continued !== undefined) {
      warn('odt-list-continuation-projected', 'Continued numbering was kept as editable list starts. Changing an earlier list does not renumber the later list.');
    } else if (reference !== undefined) {
      warn('odt-list-continuation-omitted', 'An unavailable, ambiguous or incompatible list reference could not be continued.');
    }
    let next = ordered ? continued ?? listStart(level!) ?? 1 : 1;
    const properties = level && children(level, 'style:list-level-properties')[0];
    const before = properties && points(attr(properties, 'text', 'space-before'));
    const labelWidth = properties && points(attr(properties, 'text', 'min-label-width'));
    const marker = level && (ordered ? attr(level, 'style', 'num-prefix') : attr(level, 'text', 'bullet-char'));
    const indentStart = depth === 1 && before !== undefined && labelWidth !== undefined ? before + labelWidth : undefined;
    const geometry = level && indentStart !== undefined
      ? ` data-fountain-list-layout="${xmlEscape(JSON.stringify({
        unit: 'pt', indentStart, markerOffset: -labelWidth!,
        markerStyle: ordered ? 'decimal' : 'literal', markerPrefix: marker,
        markerSuffix: ordered ? attr(level, 'style', 'num-suffix') : undefined,
      }))}"` : '';
    const headings = children(node, 'text:list-header');
    if (headings.length) warn('odt-list-header-projected', 'List headers were opened as editable paragraphs before their lists.');
    const markup = boundedJoin(function* () {
      for (const header of headings) yield blocks(header, depth, name, undefined, indentStart);
      for (let index = 0; index < items.length; index++) {
        const item = items[index]!;
        const restart = ordered ? listStart(item) : undefined;
        if (index === 0 || restart !== undefined) {
          if (index) yield `</${tag}>`;
          next = restart ?? next;
          const start = ordered ? ` start="${next}"` : '';
          yield `<${tag}${start}${geometry}>`;
        }
        yield `<li>${blocks(item, depth, name) || '<p></p>'}</li>`;
        next++;
      }
      if (items.length) yield `</${tag}>`;
    }());
    const counter: ListCounter = { depth, style: name, next: ordered && items.length ? next : undefined };
    listCounters.set(node, counter);
    flow.previous = counter;
    return markup;
  }

  function blocks(container: XMLElement, depth = 0, inheritedList?: string, flow: ListFlow = {}, headerIndent?: number): string {
    return boundedJoin(children(container).map(node => {
      switch (kind(node)) {
        case 'text:p': return revisions.paragraphs(node).map(segment => paragraph(segment, false, headerIndent)).join('');
        case 'text:h': return paragraph(node, true, headerIndent);
        case 'text:list': return list(node, depth + 1, inheritedList, flow);
        case 'table:table': return table(node);
        case 'draw:frame': return drawing(node, true);
        case 'text:section': return blocks(node, depth, inheritedList, flow, headerIndent);
        case 'office:annotation': return annotations.capture(node, false);
        case 'text:tracked-changes': return '';
        case 'text:sequence-decls': return '';
        default:
          warn('odt-block-omitted', 'An unsupported block or document field remains in the original ODT.');
          return '';
      }
    }));
  }

  const bodyMarkup = blocks(text);
  const templates = (region: 'header' | 'footer') => boundedJoin((page?.templates ?? []).flatMap(({ kind: type, variant, source }) => {
    if (type !== region) return [];
    const templateSupported = Boolean(schema.nodes[`page_${region}`]);
    inPageTemplate = templateSupported;
    // Spreadsheet-origin ODF can express regions side by side. Their text
    // remains editable in reading order in a Writer-oriented projection.
    const regions = children(source).filter(child => /^style:region-(?:left|center|right)$/u.test(kind(child)));
    let markup = blocks(source);
    if (regions.length) {
      warn('odt-page-template-regions-projected', 'Side-by-side running regions were converted to sequential text.');
      markup += boundedJoin(regions.map(child => blocks(child)));
    }
    inPageTemplate = false;
    if (templateSupported) return [`<${region} data-fountain-page-${region}="${variant}">${markup || '<p></p>'}</${region}>`];
    warn('odt-page-template-projected-as-text', 'A running header or footer was kept as ordinary text because the receiving schema has no page template.');
    return [markup];
  }));
  const headerMarkup = templates('header');
  const footerMarkup = templates('footer');
  inNoteBody = true;
  const footnoteMarkup = boundedJoin(Array.from(linkedNotes.values(), ({ id, body }) =>
    `<aside data-fountain-footnote-definition="${id}">${blocks(body) || '<p></p>'}</aside>`));
  function* fallbackMarkup() {
    for (const { label, body } of fallbackNotes.values()) {
      yield `<p>${xmlText(label)}</p>`;
      yield blocks(body);
    }
  }
  const result = ServerHTMLImporter.parseWithReport(boundedJoin([headerMarkup, bodyMarkup, footerMarkup, footnoteMarkup, boundedJoin(fallbackMarkup())]), schema, { maxInputBytes: MAX_HTML });
  for (const issue of result.issues) warn(issue.code, issue.message);
  let placed = 0;
  const restore = (node: Node): Node => {
    const content = node.content.map(restore);
    const result = content.some((child, index) => child !== node.content[index]) ? node.copy(content) : node;
    const item = (node.type.name === 'image_super' || node.type.name === 'inline_image')
      && typeof node.attrs.src === 'string' && media.get(node.attrs.src);
    if (!item) return result;
    placed += item.size;
    if (placed > MAX_PLACED_MEDIA) throw new RangeError('ODT exceeds the 24 MiB placed raster limit.');
    return result.withAttrs({ ...result.attrs, src: item.url });
  };
  let document = restore(result.document);
  if (page?.settings) document = document.withAttrs({ ...document.attrs, pageSettings: page.settings });
  const reviewed = annotations.finish(revisions.finish(document));
  document = reviewed.document;
  schema.validate(document);
  return Object.freeze({ document, comments: reviewed.comments, issues: Object.freeze([...issues.values()]) });
}
