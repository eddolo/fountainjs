import type { EditorState } from '../state';
import type { Mark, Node } from '../schema';
import { fontFamilyCSS } from '../../text-style/values';
import { MarkdownSourceSnapshot, type MarkdownLineEnding } from '../importers/markdown-importer';
import { escapeMarkdownEntityOpeners } from '../markdown-entities';
import { markdownHardBreak, markdownHTMLBlock, markdownStrikeBoundary } from '../markdown-html';
import { HTMLExporter } from './html-exporter';
import { literalLinkAttributes } from '../link-destination';
import { TableMap } from '../table-map';
import { hasMarkdownSourceProjection, markdownReferenceFooterValid, markdownSourceProjectionMatches, markdownSourceProjectionWithReferences, markdownSourceSeparator, rewriteMarkdownReferenceLabel, rewriteMarkdownProjection, tailSourceSeparator } from '../markdown-source-boundary';
import { draftMarkdownNestedSource, hasMarkdownNestedSource, renderMarkdownNestedSource } from '../markdown-nested-source';
import { isAutomaticTrailingParagraph } from '../editing-provenance';

export type MarkdownLinkStyle = 'inline' | 'reference';
export type MarkdownLossKind = 'node' | 'mark' | 'attribute';

export interface MarkdownExportLoss {
  readonly kind: MarkdownLossKind;
  readonly type: string;
  readonly path: readonly number[];
  readonly detail: string;
}

export interface MarkdownExportOptions {
  /** Trusted host serializers for block extensions. Returned Markdown is used
   * verbatim; native Markdown containers own indentation. Undefined delegates
   * to the standard writer and its loss reports. A handler owns all child and
   * attribute conversion and should throw if it cannot represent the node.
   * This is canonical syntax generation, not source-preservation proof.
   */
  blockSerializers?: Readonly<Record<string, (node: Node) => string | undefined>>;
  /** Trusted writers for non-text inline extension nodes. Markdown owns the
   * surrounding marks and table-cell escaping. Undefined uses the default writer. */
  inlineSerializers?: Readonly<Record<string, (node: Node) => string | undefined>>;
  /** Delimiters for native extension marks. The writer owns the mark attributes. */
  markSerializers?: Readonly<Record<string, (mark: Mark) => { open: string; close: string }>>;
  /** Select a bullet for each unordered list. Adjacent lists still require distinct delimiters. */
  bulletMarker?: (node: Node) => '*' | '+' | '-' | undefined;
  /** Select the punctuation after each ordered list number. Adjacent lists must stay distinct. */
  orderedListDelimiter?: (node: Node) => '.' | ')' | undefined;
  /** Emit ordinary inline destinations or deterministic reference definitions. */
  linkStyle?: MarkdownLinkStyle;
  /** Preserve blank paragraphs as inert HTML markers (default), or omit with loss reports. */
  emptyParagraphs?: 'preserve' | 'omit';
  /** Omit only the known, still-empty root caret repair; authored blanks remain. */
  omitTrailingCaret?: boolean;
  /** Pipe tables (default), safe HTML, or automatic HTML fallback for tables whose pipe export reports losses. */
  tableFormat?: 'pipe' | 'html' | 'auto';
  /** Size the delimiter under each column to its escaped header, as in GitLab Markdown. */
  tableDelimiterStyle?: 'compact' | 'header-width';
  /** Receives each lossy projection after it is recorded in the returned report. */
  onLoss?: (loss: MarkdownExportLoss) => void;
}

export interface MarkdownExportResult {
  readonly markdown: string;
  readonly losses: readonly MarkdownExportLoss[];
}

export type MarkdownSourcePreservation = 'exact' | 'blocks' | 'mapped-blocks' | 'frontmatter' | 'canonical';

export interface MarkdownSourceExportResult extends MarkdownExportResult {
  /**
   * `exact` returns the original source string unchanged; `blocks` additionally
   * retains aligned separators; `mapped-blocks` retains uniquely mapped source
   * through structural edits; `frontmatter` retains only the inert frontmatter
   * prefix; `canonical` is a normal semantic export.
   */
  readonly preservation: MarkdownSourcePreservation;
}

interface ReferenceDefinition {
  readonly id: string;
  readonly href: string;
  readonly title: string;
}

interface RenderContext {
  readonly inlineHTMLBreaks?: boolean;
  readonly options: MarkdownExportOptions;
  readonly losses: MarkdownExportLoss[];
  readonly references: Map<string, ReferenceDefinition>;
  readonly previousReferences?: ReadonlyMap<string, ReferenceDefinition>;
}

const SUPPORTED_MARKS = new Set(['code', 'strong', 'em', 'strike', 'link', 'highlight']);
const DELIMITED_MARKS = new Set(['strong', 'em', 'strike']);
const TEXT_STYLE_MARKS = new Set(['text_color', 'highlight', 'font_family', 'font_size', 'line_height', 'letter_spacing']);
const LIST_TYPES = new Set(['bullet_list', 'ordered_list', 'task_list']);

function escapeInline(text: string, protectAutolinks = true): string {
  const escaped = encodeTextNewlines(escapeMarkdownEntityOpeners(text.replace(/([\\`*_[\]<>~=$])/g, '\\$1')));
  // Unmarked addresses are data, not link syntax. Escaping the trigger prevents
  // the default GFM-style importer from adding a mark that the document lacks.
  // Explicit link labels and image descriptions already have their own scope.
  return protectAutolinks
    ? escaped.replace(/https?:\/\/|www\.|@/g, value => value.replace(/[:.@]/, '\\$&'))
    : escaped;
}

function encodeTextNewlines(text: string): string {
  return text.replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');
}

function codeSpan(text: string): string {
  let longestRun = 0;
  for (const match of text.matchAll(/`+/gu)) longestRun = Math.max(longestRun, match[0].length);
  const delimiterLength = longestRun + 1;
  const delimiter = '`'.repeat(delimiterLength);
  const needsPadding = text.startsWith('`')
    || text.endsWith('`')
    || (text.startsWith(' ') && text.endsWith(' ') && /[^ ]/u.test(text));
  return needsPadding ? `${delimiter} ${text} ${delimiter}` : `${delimiter}${text}${delimiter}`;
}

function escapeHTML(text: unknown): string {
  return String(text ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

function escapeTitle(value: unknown): string {
  const escaped = String(value ?? '').replace(/([\\"])/g, '\\$1');
  return encodeTextNewlines(escapeMarkdownEntityOpeners(escaped));
}

function destination(value: unknown): string {
  const href = String(value ?? '');
  const needsAngles = /[\\\s()<>]/.test(href);
  const escaped = needsAngles ? href.replace(/([\\<>])/g, '\\$1') : href;
  const protectedHref = escapeMarkdownEntityOpeners(escaped);
  return needsAngles ? `<${protectedHref}>` : protectedHref;
}

function report(
  context: RenderContext,
  kind: MarkdownLossKind,
  type: string,
  path: readonly number[],
  detail: string,
): void {
  const loss = Object.freeze({ kind, type, path: Object.freeze([...path]), detail });
  context.losses.push(loss);
  notifyLoss(context.options, loss);
}

function notifyLoss(options: MarkdownExportOptions, loss: MarkdownExportLoss): void {
  try { options.onLoss?.(loss); }
  catch { /* Reporting cannot make otherwise valid serialization fail. */ }
}

function reference(context: RenderContext, href: unknown, title: unknown): string {
  const normalizedHref = String(href ?? '');
  const normalizedTitle = String(title ?? '');
  const key = `${normalizedHref}\u0000${normalizedTitle}`;
  let definition = context.references.get(key) ?? context.previousReferences?.get(key);
  if (!definition) {
    definition = Object.freeze({
      id: `ref-${(context.previousReferences?.size ?? 0) + context.references.size + 1}`,
      href: normalizedHref,
      title: normalizedTitle,
    });
    context.references.set(key, definition);
  }
  return definition.id;
}

function link(
  label: string,
  href: unknown,
  title: unknown,
  context: RenderContext,
  image = false,
): string {
  const prefix = image ? '!' : '';
  // Reference definitions require a destination. Preserve a semantic empty
  // link inline even when the rest of the document uses reference style.
  if (context.options.linkStyle === 'reference' && (image || String(href ?? '').trim())) {
    return `${prefix}[${label}][${reference(context, href, title)}]`;
  }
  const suffix = title ? ` "${escapeTitle(title)}"` : '';
  const target = destination(href) || (suffix ? '<>' : '');
  return `${prefix}[${label}](${target}${suffix})`;
}

function HTMLLinkAttributes(href: unknown, htmlSource?: unknown): string {
  return Object.entries(literalLinkAttributes(String(href ?? ''), htmlSource)).map(([name, value]) =>
    ` ${name}="${escapeHTML(value).replace(/[\t\n\r]/gu, c => `&#${c.charCodeAt(0)};`)}"`).join('');
}

function reportNodeAttributes(
  node: Node,
  context: RenderContext,
  path: readonly number[],
  tableAlignmentRepresented = false,
): void {
  const name = node.type.name;
  if (node.attrs.dir !== undefined && name !== 'definition_list'
    && !(name === 'table' && context.options.tableFormat === 'html')) {
    report(context, 'attribute', name, path, 'Text direction is not represented by ordinary Markdown; retain Fountain JSON or HTML.');
  }
  if (name === 'blockquote' && node.attrs.appearance === 'explicit') {
    report(context, 'attribute', name, path, 'Explicit quote appearance is omitted by ordinary Markdown. Retain Fountain JSON, HTML or a supported paged format.');
  }
  if (['paragraph', 'heading'].includes(name) && node.attrs.emphasis === 'explicit') {
    report(context, 'attribute', name, path, 'Explicit normal-weight/non-italic block emphasis is not represented by ordinary Markdown; renderer defaults may differ.');
  }
  if (['ordered_list', 'bullet_list', 'list_item'].includes(name) && node.attrs.layout != null) {
    report(context, 'attribute', name, path, 'List marker formatting and geometry are not represented by ordinary Markdown; retain Fountain JSON, HTML or a supported paged format.');
  }
  if (['paragraph', 'heading'].includes(name) && node.attrs.layout != null) {
    report(context, 'attribute', name, path, 'Paragraph spacing, font context, indentation, borders and pagination controls are not represented by ordinary Markdown; retain Fountain JSON, HTML or a supported paged format.');
  }
  if (name === 'doc' && node.attrs.pageSettings != null) {
    report(context, 'attribute', name, path, 'Physical page settings are not represented by ordinary Markdown; retain Fountain JSON or a supported paged format.');
  }
  if (!tableAlignmentRepresented && ['paragraph', 'heading'].includes(name) && node.attrs.align === 'left' && node.attrs.alignExplicit === true) {
    report(context, 'attribute', name, path, 'Explicit physical-left alignment is not retained by this Markdown profile.');
  } else if ((!tableAlignmentRepresented || !['left', 'center', 'right'].includes(String(node.attrs.align))) && ['paragraph', 'heading'].includes(name) && node.attrs.align && node.attrs.align !== 'left') {
    report(context, 'attribute', name, path, 'Text alignment is not represented by ordinary Markdown.');
  }
  if (name === 'code_block' && node.attrs.lineNumbers === false) {
    report(context, 'attribute', name, path, 'The code-block line-number preference is not represented by Markdown fences.');
  }
  if (name === 'code_block' && node.attrs.layout != null) {
    report(context, 'attribute', name, path, 'Code-block layout and font context are not represented by Markdown fences; retain Fountain JSON or safe HTML.');
  }
  if (name === 'math_block' && node.attrs.layout != null) {
    report(context, 'attribute', name, path, 'Display-equation paragraph layout and font context are not represented by TeX delimiters; retain Fountain JSON or safe HTML.');
  }
  if (['inline_math', 'math_block'].includes(name) && node.attrs.ariaLabel) {
    report(context, 'attribute', name, path, 'The accessible math label is not represented by TeX delimiters.');
  }
  if (['inline_math', 'math_block'].includes(name) && node.attrs.expression) {
    report(context, 'attribute', name, path, 'The typed semantic math tree is projected to TeX source in Markdown; retain Fountain JSON or HTML for the lossless representation.');
  }
  if (['image_super', 'inline_image'].includes(name)) {
    if (node.attrs.docxInlineDistances !== undefined) report(context, 'attribute', name, path,
      'Word inline drawing distances are not represented by ordinary Markdown; retain Fountain JSON or HTML.');
    if (name === 'image_super' && node.attrs.imageLayout !== undefined) report(context, 'attribute', name, path,
      'Image paragraph layout is not represented by ordinary Markdown; retain Fountain JSON, HTML or a supported paged format.');
    const nonDefaultLayout = node.attrs.width !== '100%'
      || node.attrs.height !== 'auto'
      || node.attrs.align !== 'center'
      || Boolean(node.attrs.srcset)
      || Boolean(node.attrs.sizes)
      || node.attrs.loading !== 'lazy'
      || node.attrs.decoding !== 'async'
      // textContent includes the generated [Image: alt] description even for a bare image.
      || (name === 'image_super' && Boolean(node.childCount || node.attrs.caption));
    if (nonDefaultLayout) {
      report(context, 'attribute', name, path, 'Image layout, responsive-source, loading, and caption metadata may be projected or omitted.');
    }
  }
  if (name === 'table' && node.attrs.layout !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Markdown pipe tables cannot represent fixed or automatic table layout.');
  }
  if (name === 'table' && node.attrs.preferredWidth !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Markdown pipe tables cannot represent preferred table width.');
  }
  if (name === 'table' && node.attrs.placement !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Whole-table placement is not represented by pipe Markdown; use HTML table output to retain it.');
  }
  if (name === 'table' && node.attrs.indentTwips !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Markdown pipe tables cannot retain table indentation.');
  }
  if (name === 'table' && node.attrs.blockSpacing === 'none' && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Markdown pipe tables cannot retain table block spacing.');
  }
  if (name === 'table_row' && (node.attrs.repeatHeader !== undefined || node.attrs.rowHeight !== undefined) && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Pipe Markdown omits explicit row repetition or height.');
  }
  if (name === 'table_row' && node.attrs.keepTogether !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Pipe Markdown omits the row break policy.');
  }
  if (['table', 'table_header', 'table_cell'].includes(name) && node.attrs.appearance !== undefined && context.options.tableFormat !== 'html') {
    report(context, 'attribute', name, path, 'Markdown pipe tables cannot represent table borders, padding, cell alignment or appearance resets.');
  }
  if (['table_header', 'table_cell'].includes(name)) {
    if (Number(node.attrs.colspan) !== 1 || Number(node.attrs.rowspan) !== 1 || node.attrs.colwidth) {
      report(context, 'attribute', name, path, 'Markdown tables cannot represent merged cells or stored column widths.');
    }
    if (name === 'table_header' && node.attrs.scope !== 'col') {
      report(context, 'attribute', name, path, 'Markdown tables cannot represent a non-column header scope.');
    }
  }
}

function rubyBaseHTML(node: Node, context: RenderContext, path: readonly number[]): string {
  let value = encodeTextNewlines(escapeHTML(node.text ?? ''));
  for (const mark of [...node.marks].reverse()) {
    const name = mark.type.name;
    if (name === 'strong') value = `<strong>${value}</strong>`;
    else if (name === 'em') value = `<em>${value}</em>`;
    else if (name === 'underline') value = `<u>${value}</u>`;
    else if (name === 'strike') value = `<s>${value}</s>`;
    else if (name === 'code') value = `<code>${value}</code>`;
    else if (name === 'subscript') value = `<sub>${value}</sub>`;
    else if (name === 'superscript') value = `<sup>${value}</sup>`;
    else if (name === 'highlight') value = `<mark style="background-color:${escapeHTML(mark.attrs.color)};color:inherit">${value}</mark>`;
    else if (name === 'text_color') value = `<span style="color:${escapeHTML(mark.attrs.color)}">${value}</span>`;
    else if (name === 'font_family') value = `<span style="font-family:${escapeHTML(fontFamilyCSS(mark.attrs.family))}">${value}</span>`;
    else if (name === 'font_size') value = `<span style="font-size:${escapeHTML(mark.attrs.size)}">${value}</span>`;
    else if (name === 'line_height') value = `<span style="line-height:${escapeHTML(mark.attrs.lineHeight)}">${value}</span>`;
    else if (name === 'letter_spacing') value = `<span style="letter-spacing:${escapeHTML(mark.attrs.spacing)}">${value}</span>`;
    else if (name === 'link') {
      const title = mark.attrs.title ? ` title="${escapeHTML(mark.attrs.title)}"` : '';
      const target = mark.attrs.target === '_self' ? '_self' : '_blank';
      value = `<a${HTMLLinkAttributes(mark.attrs.href, mark.attrs.htmlHref)}${title} target="${target}">${value}</a>`;
    } else report(context, 'mark', name, path, 'This custom mark cannot be represented inside semantic ruby HTML and is omitted.');
  }
  return value;
}

function needsTextStyleHTML(node: Node): boolean {
  return node.marks.some((mark) => (
    ['text_color', 'font_family', 'font_size', 'line_height', 'letter_spacing'].includes(mark.type.name)
      || (mark.type.name === 'highlight' && mark.attrs.color !== '#fff3a3')
  ));
}

function textStyleHTML(node: Node, context: RenderContext, path: readonly number[]): string {
  const styles: string[] = [];
  node.marks.forEach((mark) => {
    if (mark.type.name === 'text_color') styles.push(`color:${String(mark.attrs.color)}`);
    else if (mark.type.name === 'highlight') styles.push(`background-color:${String(mark.attrs.color)}`);
    else if (mark.type.name === 'font_family') styles.push(`font-family:${fontFamilyCSS(mark.attrs.family)}`);
    else if (mark.type.name === 'font_size') styles.push(`font-size:${String(mark.attrs.size)}`);
    else if (mark.type.name === 'line_height') styles.push(`line-height:${String(mark.attrs.lineHeight)}`);
    else if (mark.type.name === 'letter_spacing') styles.push(`letter-spacing:${String(mark.attrs.spacing)}`);
  });
  let value = encodeTextNewlines(escapeHTML(node.text ?? ''));
  for (const mark of [...node.marks].reverse().filter((mark) => !TEXT_STYLE_MARKS.has(mark.type.name))) {
    const name = mark.type.name;
    if (name === 'strong') value = `<strong>${value}</strong>`;
    else if (name === 'em') value = `<em>${value}</em>`;
    else if (name === 'underline') value = `<u>${value}</u>`;
    else if (name === 'strike') value = `<s>${value}</s>`;
    else if (name === 'code') value = `<code>${value}</code>`;
    else if (name === 'subscript') value = `<sub>${value}</sub>`;
    else if (name === 'superscript') value = `<sup>${value}</sup>`;
    else if (name === 'link') {
      const title = mark.attrs.title ? ` title="${escapeHTML(mark.attrs.title)}"` : '';
      const target = mark.attrs.target === '_self' ? '_self' : '_blank';
      value = `<a${HTMLLinkAttributes(mark.attrs.href, mark.attrs.htmlHref)}${title} target="${target}">${value}</a>`;
    } else report(context, 'mark', name, path, 'This custom mark cannot be represented inside lossless text-style HTML and is omitted.');
  }
  return `<span data-fountain-text-style="true" style="${escapeHTML(styles.join(';'))}">${value}</span>`;
}

function markWriter(context: RenderContext, mark: Mark) {
  const writers = context.options.markSerializers;
  return writers && Object.hasOwn(writers, mark.type.name) ? writers[mark.type.name] : undefined;
}

function wrapMark(value: string, pair: { open: string; close: string }): string {
  if (!pair || typeof pair.open !== 'string' || typeof pair.close !== 'string')
    throw new TypeError('A Markdown mark serializer must provide opening and closing strings.');
  return pair.open + value + pair.close;
}

function markdownMarks(
  node: Node,
  value: string,
  context: RenderContext,
  path: readonly number[],
  allowCode = false,
): string {
  node.marks.forEach((mark, index) => {
    if (markWriter(context, mark)) {
      if (node.marks.slice(0, index).some(outer => outer.type.name === 'code'))
        report(context, 'mark', mark.type.name, path, 'A mark inside literal Markdown code cannot retain its nesting order.');
      return;
    }
    if (!SUPPORTED_MARKS.has(mark.type.name) || (!allowCode && mark.type.name === 'code')) {
      report(context, 'mark', mark.type.name, path, 'Mark omitted from Markdown.');
    } else if (mark.type.name === 'link' && mark.attrs.target !== '_blank') {
      report(context, 'attribute', 'link', path, 'The link target is not represented by Markdown.');
    } else if (mark.type.name === 'highlight' && mark.attrs.color !== '#fff3a3') {
      report(context, 'attribute', 'highlight', path, 'The custom highlight color is projected to the default Markdown highlight.');
    }
  });
  const strongIndex = node.marks.findIndex((mark) => mark.type.name === 'strong');
  const emIndex = node.marks.findIndex((mark) => mark.type.name === 'em');
  const emDelimiter = strongIndex >= 0 && strongIndex < emIndex ? '_' : '*';
  for (const mark of [...node.marks].reverse().filter((item) => item.type.name !== 'code')) {
    const custom = markWriter(context, mark);
    if (custom) value = wrapMark(value, custom(mark));
    else if (mark.type.name === 'strong') value = `**${value}**`;
    else if (mark.type.name === 'em') value = `${emDelimiter}${value}${emDelimiter}`;
    else if (mark.type.name === 'strike') value = `~~${value}~~`;
    else if (mark.type.name === 'link') value = link(value, mark.attrs.href, mark.attrs.title, context);
    else if (mark.type.name === 'highlight') value = `==${value}==`;
  }
  return value;
}

function schemaHTML(node: Node, context: RenderContext, path: readonly number[]): string {
  // Walk once for diagnostics, serialize once (not once per descendant).
  node.descendants((child, childPath) => {
    for (const mark of child.marks) {
      if (markWriter(context, mark)) report(context, 'mark', mark.type.name, [...path, ...childPath], 'HTML projection bypasses the custom Markdown mark writer.');
    }
    const writers = child.type.isInline ? context.options.inlineSerializers : context.options.blockSerializers;
    if (writers && Object.hasOwn(writers, child.type.name))
      report(context, 'node', child.type.name, [...path, ...childPath], 'HTML projection bypasses the custom Markdown writer.');
    if (child.type.spec.markdown === 'html' || (child === node && ['html_container', 'definition_list', 'table'].includes(child.type.name))) report(context, 'node', child.type.name, [...path, ...childPath], 'HTML projection requires an HTML-enabled Markdown reader and matching parse rules. Arbitrary schema metadata and original source spelling are not guaranteed.');
  });
  return encodeTextNewlines(HTMLExporter.export(node, { document: false }));
}

function hasStrike(node: Node): boolean {
  return node.marks.some(mark => mark.type.name === 'strike');
}

function inline(node: Node, context: RenderContext, path: readonly number[], preserveMarkBoundary = false): string {
  if (node.marks.some(mark => mark.type.name === 'link' && mark.attrs.htmlHref !== undefined)) {
    report(context, 'attribute', 'link', path, 'HTML-source link navigation uses a safe HTML carrier and requires an HTML-enabled Markdown reader with the matching link schema.');
    return schemaHTML(node, context, path);
  }
  const serializers = context.options.inlineSerializers;
  if (!node.isText && node.type.isInline && serializers && Object.hasOwn(serializers, node.type.name)) {
    const source = serializers[node.type.name](node);
    if (source !== undefined) {
      if (typeof source !== 'string') throw new TypeError('A Markdown inline serializer must return a string or undefined.');
      return markdownMarks(node, source, context, path);
    }
  }
  if (node.type.spec.markdown === 'html') return schemaHTML(node, context, path);
  if (node.type.name === 'hard_break' && (context.inlineHTMLBreaks || hasStrike(node)))
    return markdownMarks(node, markdownHardBreak, context, path);
  if (!node.isText && node.type.isInline && node.marks.length)
    return markdownMarks(node, inline(node.withMarks([]), context, path, preserveMarkBoundary), context, path);
  reportNodeAttributes(node, context, path);
  if (!node.isText) {
    if (node.type.name === 'html_comment') return HTMLExporter.export(node, { document: false });
    if (node.type.name === 'hard_break') return '  \n';
    if (node.type.name === 'footnote_reference') return `[^${String(node.attrs.id)}]`;
    if (node.type.name === 'inline_math') return `$${String(node.attrs.latex ?? '')}$`;
    if (node.type.name === 'inline_image') {
      return link(escapeInline(String(node.attrs.alt ?? ''), false), node.attrs.src, node.attrs.title, context, true);
    }
    if (node.type.name === 'ruby') {
      const base = node.content
        .map((child, index) => rubyBaseHTML(child, context, [...path, index]))
        .join('');
      return `<ruby data-fountain-ruby="true"><rb>${base}</rb><rp>(</rp><rt>${escapeHTML(node.attrs.rt)}</rt><rp>)</rp></ruby>`;
    }
    if (node.type.name === 'mention' || node.type.name === 'emoji') {
      report(context, 'node', node.type.name, path, 'Typed identity and fallback metadata are projected to readable text.');
      return escapeInline(node.textContent);
    }
    report(context, 'node', node.type.name, path, node.content.length
      ? 'Unsupported inline node structure is flattened to its child content.'
      : 'Unsupported inline atom is projected to its plain-text value.');
    return node.content.length
      ? node.content.map((child, index) => inline(child, context, [...path, index])).join('')
      : escapeInline(node.textContent);
  }

  // Empty delimiter runs are not Markdown emphasis/code. The existing inert
  // style envelope can preserve their formatting without producing syntax.
  if (preserveMarkBoundary || ((node.text ?? '') === '' && node.marks.some(mark => mark.type.name !== 'link'))) {
    const linkIndex = node.marks.findIndex((mark) => mark.type.name === 'link');
    const linkMark = linkIndex > 0 ? undefined : node.marks[linkIndex];
    const value = textStyleHTML(node.withMarks(node.marks.filter((mark) => mark !== linkMark)), context, path);
    return linkMark ? link(value, linkMark.attrs.href, linkMark.attrs.title, context) : value;
  }
  // Code spans normalize physical line endings and do not decode entities.
  // The existing inert style envelope retains literal code LF/CR instead.
  if (needsTextStyleHTML(node) || (/\r|\n/u.test(node.text ?? '')
    && node.marks.some(mark => mark.type.name === 'code'))) return textStyleHTML(node, context, path);

  const text = node.marks.some((mark) => mark.type.name === 'code')
    ? codeSpan(node.text ?? '')
    : escapeInline(node.text ?? '', !node.marks.some(mark => mark.type.name === 'link'));
  return markdownMarks(node, text, context, path, true);
}

function sharedDelimitedMark(left: Node | undefined, right: Node | undefined): boolean {
  return Boolean(left?.isText && right?.isText && left.marks.some((mark) => (
    DELIMITED_MARKS.has(mark.type.name)
    && right.marks.some((candidate) => candidate.eq(mark))
  )));
}

function sameOrderedMarks(left: Node, right: Node): boolean {
  return left.marks.length === right.marks.length
    && left.marks.every((mark, index) => mark.eq(right.marks[index]!));
}

function hardBreakMarkRunEnd(content: readonly Node[], start: number): number {
  const first = content[start];
  if (!first || !first.marks.length || !first.marks.every((mark) => DELIMITED_MARKS.has(mark.type.name))) return start;

  let end = start;
  let containsHardBreak = false;
  while (end < content.length) {
    const candidate = content[end]!;
    if ((candidate.isText ? !candidate.text : candidate.type.name !== 'hard_break') || !sameOrderedMarks(first, candidate)) break;
    containsHardBreak ||= candidate.type.name === 'hard_break';
    end += 1;
  }
  return containsHardBreak && end - start > 1 ? end : start;
}

function protectStrikeBoundary(value: string, before: Node | undefined, after: Node | undefined): string {
  // Delimiters next to word characters need punctuation on both sides of their
  // boundary when the wrapped syntax begins or ends with punctuation.
  if (/^~~[\p{P}\p{S}]/u.test(value) && /[^\p{P}\p{S}\s]$/u.test(before?.text ?? '')) value = markdownStrikeBoundary + value;
  if (/[\p{P}\p{S}]~~$/u.test(value) && /^[^\p{P}\p{S}\s]/u.test(after?.text ?? '')) value += markdownStrikeBoundary;
  return value;
}

const encodeWhitespace = (value: string) => Array.from(value, character => `&#${character.charCodeAt(0)};`).join('');

function inlineContent(node: Node, context: RenderContext, path: readonly number[], indexOffset = 0): string {
  const result: string[] = [];
  for (let index = 0; index < node.content.length;) {
    const child = node.content[index]!;
    const childPath = [...path, indexOffset + index];
    const outer = child.marks[0];
    const writer = outer && markWriter(context, outer);
    if (writer && (child.isText || child.type.name === 'hard_break')) {
      let end = index + 1;
      while (end < node.childCount) {
        const next = node.child(end);
        if (!(next.isText || next.type.name === 'hard_break') || !next.marks[0]?.eq(outer)) break;
        end++;
      }
      const inner = node.copy(node.content.slice(index, end).map(item => item.withMarks(item.marks.slice(1))));
      result.push(wrapMark(inlineContent(inner, context, path, indexOffset + index), writer(outer)));
      index = end;
      continue;
    }
    const outerLink = child.isText && child.marks[0]?.type.name === 'link' && child.marks[0].attrs.htmlHref === undefined
      ? child.marks[0] : undefined;
    let linkEnd = index;
    if (outerLink) {
      while (linkEnd < node.content.length) {
        const candidate = node.content[linkEnd]!;
        if (!candidate.isText || !candidate.marks[0]?.eq(outerLink)
          || !candidate.marks.slice(1).every(mark => DELIMITED_MARKS.has(mark.type.name) || mark.type.name === 'code')) break;
        linkEnd++;
      }
    }
    if (outerLink && linkEnd > index + 1) {
      const inner = node.copy(node.content.slice(index, linkEnd).map(item => item.withMarks(item.marks.slice(1))));
      const value = inlineContent(inner, context, path, indexOffset + index);
      result.push(markdownMarks(child.withMarks([outerLink]), value, context, childPath, true));
      index = linkEnd;
      continue;
    }
    const previous = node.content[index - 1];
    const runEnd = hardBreakMarkRunEnd(node.content, index);
    if (runEnd > index) {
      const strike = hasStrike(child);
      const value = node.content.slice(index, runEnd).map((item, offset) => {
        const rendered = inline(item.withMarks([]), context, [...path, indexOffset + index + offset]);
        if (!strike) return rendered;
        return item.isText ? rendered.replace(/^\s+|\s+$/gu, encodeWhitespace) : markdownHardBreak;
      }).join('');
      const wrapped = markdownMarks(child, value, context, childPath);
      result.push(strike ? protectStrikeBoundary(wrapped, previous, node.content[runEnd]) : wrapped);
      index = runEnd;
      continue;
    }
    const next = node.content[index + 1];
    const marked = child.isText && child.marks.some((mark) => DELIMITED_MARKS.has(mark.type.name));
    const preserve = marked && (
      /^\s|\s$/u.test(child.text ?? '')
      || sharedDelimitedMark(previous, child)
      || sharedDelimitedMark(child, next)
      || child.marks.some((mark, markIndex) => child.marks.findIndex((candidate) => candidate.type === mark.type) < markIndex)
    );
    // Shift+Enter at the end of a block also leaves an editable text position.
    const trailingCaret = !next && previous?.type.name === 'hard_break' && child.isText && child.text === '';
    let rendered = inline(child, context, childPath, preserve || trailingCaret);
    if (hasStrike(child)) rendered = protectStrikeBoundary(rendered, previous, next);
    if (child.type.name === 'hard_break' && rendered === '  \n' && previous?.type.name === 'hard_break') rendered = '\\\n';
    if (child.isText && !child.marks.length) {
      // A literal bang immediately before a link label would turn the link into an image.
      if (next?.marks[0]?.type.name === 'link') rendered = rendered.replace(/!$/u, '\\!');
      if (!previous || previous.type.name === 'hard_break') rendered = rendered
        .replace(/^[\t ]+/u, encodeWhitespace)
        .replace(/^([#+=-]|\$(?=\$))/u, '\\$1')
        .replace(/^(\d{1,9})([.)])(?=[\t ]|$)/u, '$1\\$2');
      if (!next || next.type.name === 'hard_break') rendered = rendered.replace(/[\t ]+$/u, encodeWhitespace);
    }
    result.push(rendered);
    index += 1;
  }
  return result.join('');
}

type TableAlignment = 'default' | 'left' | 'center' | 'right';
const tableDelimiters: Readonly<Record<TableAlignment, string>> = { default: '---', left: ':---', center: ':---:', right: '---:' };

function tableCell(node: Node, context: RenderContext, path: readonly number[], depth: number, alignment: TableAlignment): string {
  reportNodeAttributes(node, context, path);
  if (node.content.length !== 1 || node.content[0]?.type.name !== 'paragraph') {
    report(context, 'node', node.type.name, path, 'Multiple or non-paragraph cell blocks are flattened into one Markdown table cell.');
  }
  return node.content
    .map((child, index) => {
      const align = child.attrs.align;
      if (child.type.name === 'paragraph' && (align === 'left' || align === 'center' || align === 'right') && tableAlignment(child) !== alignment)
        report(context, 'attribute', child.type.name, [...path, index], 'Pipe Markdown uses one alignment for a complete column; this cell differs.');
      return render(child, context, [...path, index], depth, true);
    })
    .join(' ')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, ' ');
}

function pipeTable(node: Node, context: RenderContext, path: readonly number[], depth: number): string {
  const grid = TableMap.create(node, path);
  const alignments = Array.from({ length: grid.width }, (_, column) =>
    tableAlignment(grid.cellAt(0, column)?.node.content[0]));
  return node.content.map((row, rowIndex) => {
    reportNodeAttributes(row, context, [...path, rowIndex]);
    if (row.content.some(cell => cell.type.name !== (rowIndex === 0 ? 'table_header' : 'table_cell'))) {
      report(context, 'node', 'table_row', [...path, rowIndex], 'Pipe Markdown makes the first row column headers and later rows data cells. Use HTML tables to preserve different cell roles.');
    }
    // Pipe readers take their column count from the header. Emit a slot for
    // every logical column and write a spanning cell only at its origin.
    const cells = alignments.map((alignment, column) => {
      const cell = grid.cellAt(rowIndex, column);
      return cell?.row === rowIndex && cell.column === column
        ? tableCell(cell.node, context, cell.path, depth, alignment) : '';
    });
    const line = `| ${cells.join(' | ')} |`;
    if (rowIndex !== 0) return line;
    if (context.options.tableDelimiterStyle === 'header-width') {
      const delimiters = alignments.map((align,index) => {
        const left = align === 'center' || align === 'left' ? ':' : '-';
        const right = align === 'center' || align === 'right' ? ':' : '-';
        return left + '-'.repeat(Math.max(1,cells[index].length)) + right;
      });
      return line + '\n|' + delimiters.join('|') + '|';
    }
    return line + '\n| ' + alignments.map(align => tableDelimiters[align]).join(' | ') + ' |';
  }).join('\n');
}

function automaticTable(node: Node, context: RenderContext, path: readonly number[], depth: number): string {
  // Probe the pipe writer without publishing speculative warnings or adding
  // reference definitions that an HTML table would never use.
  const pipe: RenderContext = {
    ...context, options: { ...context.options, tableFormat: 'pipe', onLoss: undefined },
    losses: [], references: new Map(), previousReferences: context.references,
  };
  reportNodeAttributes(node, pipe, path);
  const markdown = pipeTable(node, pipe, path, depth);
  if (pipe.losses.length) return schemaHTML(node, context, path);
  pipe.references.forEach((definition, key) => context.references.set(key, definition));
  return markdown;
}

function tableAlignment(block: Node | undefined): TableAlignment {
  const align = block?.attrs.align;
  if (align === 'center' || align === 'right') return align;
  return align === 'left' && (!block?.type.spec.attrs?.alignExplicit || block.attrs.alignExplicit === true || block.attrs.dir !== undefined) ? 'left' : 'default';
}

function longestMarkerRun(value: string, marker: '`' | '~'): number {
  let longest = 0;
  let current = 0;
  for (const character of value) {
    if (character === marker) {
      current += 1;
      longest = Math.max(longest, current);
    } else current = 0;
  }
  return longest;
}

function fencedCode(node: Node): string {
  const value = node.textContent;
  // Protect entity openers/backslash escapes and delimiter-looking prefixes.
  // Otherwise a literal label such as "a&amp;b" changes when the file reopens.
  const language = (String(node.attrs.language ?? '').trim().split(/\s+/u)[0] ?? '')
    .replace(/[\\&`~<>"']/gu, character => `&#${character.codePointAt(0)};`);
  const marker: '`' | '~' = language.includes('`') ? '~' : '`';
  const fence = marker.repeat(Math.max(3, longestMarkerRun(value, marker) + 1));
  return `${fence}${language}\n${value}\n${fence}`;
}

function withLineEnding(value: string, lineEnding: MarkdownLineEnding): string {
  return value.replace(/\r\n|\r|\n/gu, lineEnding);
}

function withSourceFrontmatter(source: MarkdownSourceSnapshot, body: string): string {
  const frontmatter = source.frontmatter?.raw ?? '';
  const separator = frontmatter
    && !frontmatter.endsWith('\n')
    && !frontmatter.endsWith('\r')
    && body
    ? source.lineEnding
    : '';
  return `${frontmatter}${separator}${body}`;
}

function listDelimiter(node: Node, context: RenderContext, previous?: string): string | undefined {
  if (!LIST_TYPES.has(node.type.name)) return undefined;
  if (node.type.name === 'ordered_list') {
    const preferred = context.options.orderedListDelimiter?.(node) ?? '.';
    if (preferred !== '.' && preferred !== ')') throw new TypeError('Invalid Markdown ordered list delimiter.');
    return previous !== preferred ? preferred : preferred === '.' ? ')' : '.';
  }
  const preferred = context.options.bulletMarker?.(node) ?? '-';
  if (preferred !== '-' && preferred !== '+' && preferred !== '*') throw new TypeError('Invalid Markdown bullet marker.');
  return preferred !== previous ? preferred : preferred === '+' ? '-' : '+';
}

function renderBlockSequence(nodes: readonly Node[], context: RenderContext, path: readonly number[], depth = 0): string {
  let delimiter: string | undefined;
  return nodes.map((node, index) => {
    delimiter = listDelimiter(node, context, nodes[index - 1]?.type === node.type ? delimiter : undefined);
    return render(node, context, [...path, index], depth, false, delimiter);
  }).join('\n\n');
}

function render(
  node: Node,
  context: RenderContext,
  path: readonly number[] = [],
  depth = 0,
  tableAlignmentRepresented = false,
  delimiter?: string,
): string {
  if (node.type.isInline && !node.isText && Object.hasOwn(context.options.inlineSerializers ?? {}, node.type.name))
    return inline(node, context, path);
  const serializers = context.options.blockSerializers;
  if (node.isBlock && serializers && Object.hasOwn(serializers, node.type.name)) {
    const value = serializers[node.type.name](node);
    if (value !== undefined) {
      if (typeof value !== 'string') throw new TypeError('A Markdown block serializer must return a string or undefined.');
      return value;
    }
  }
  if (node.type.spec.markdown === 'html') return schemaHTML(node, context, path);
  if (node.type.name === 'table' && context.options.tableFormat === 'auto') return automaticTable(node, context, path, depth);
  reportNodeAttributes(node, context, path, tableAlignmentRepresented);
  const children = () => node.content
    .map((child, index) => render(child, context, [...path, index], depth))
    .join('');
  switch (node.type.name) {
    case 'doc': return renderBlockSequence(node.content, context, []);
    case 'text': return inline(node, context, path);
    case 'paragraph': {
      // Raw comments at the beginning of a Markdown line start an HTML block.
      // Export this paragraph as HTML so neighboring marks/text are not parsed
      // as literal Markdown inside that block on reopen.
      if (node.content.some(child => child.type.name === 'html_comment' || child.type.spec.markdown === 'html')) {
        return schemaHTML(node, context, path);
      }
      const first = node.content[0];
      const last = node.content.at(-1);
      const edgeBreak = first?.type.name === 'hard_break' || last?.type.name === 'hard_break'
        || (last?.isText && last.text === '' && node.content.at(-2)?.type.name === 'hard_break');
      const value = inlineContent(node, tableAlignmentRepresented || edgeBreak ? { ...context, inlineHTMLBreaks: true } : context, path);
      if (!tableAlignmentRepresented && context.options.emptyParagraphs === 'omit'
        && (!value || node.content.every(child => child.isText && !child.text
          && !child.marks.some(mark => mark.type.name === 'link')))) {
        report(context, 'node', 'paragraph', path, 'Empty paragraph and its formatting omitted by the requested Markdown export policy.');
        return '';
      }
      // An empty pipe-table cell already has an explicit structural slot.
      if (value || tableAlignmentRepresented) return value;
      if (node.childCount > 1) report(context, 'node', 'paragraph', path, 'Multiple empty text nodes are canonicalized to one caret text node.');
      return `<p data-fountain-empty="${node.childCount ? 'text' : 'block'}"></p>`;
    }
    case 'heading': {
      if (node.content.some(child => child.type.name === 'html_comment' || child.type.spec.markdown === 'html')) {
        return schemaHTML(node, context, path);
      }
      // A final hash run after whitespace would be read as the ATX closing delimiter.
      const content = inlineContent(node, { ...context, inlineHTMLBreaks: true }, path).replace(/(^|[\t ])(#+)$/u, '$1\\$2');
      return `${'#'.repeat(Number(node.attrs.level) || 1)} ${content}`;
    }
    case 'blockquote': return renderBlockSequence(node.content, context, path, depth)
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    case 'details': {
      const summary = node.content[0];
      const label = summary
        ? render(summary, context, [...path, 0], depth).replace(/\s*\n\s*/g, ' ')
        : 'Details';
      const body = node.content.slice(1)
        .map((child, index) => render(child, context, [...path, index + 1], depth))
        .join('\n\n');
      return `<details${node.attrs.open ? ' open' : ''}>\n<summary>${label}</summary>\n\n${body}\n</details>`;
    }
    case 'details_summary': return inlineContent(node, context, path);
    case 'html_flow': {
      // Native HTML intentionally has no artificial blank paragraph. The
      // canonical carrier still needs to retain an unmarked empty caret leaf.
      const empty = node.childCount === 1 && node.child(0).isText && node.child(0).text === '' && !node.child(0).marks.length;
      // Physical newlines are Markdown block boundaries; keep literal flow
      // CR/LF as character references, like the container carrier below.
      const body = schemaHTML(node, context, path);
      return `<div data-fountain-html-flow="true"${empty ? ' data-fountain-empty-text="true"' : ''}>${body}</div>`;
    }
    case 'html_container': case 'definition_list':
      return schemaHTML(node, context, path);
    case 'bullet_list': case 'ordered_list': case 'task_list': {
      const symbol = delimiter ?? listDelimiter(node, context);
      return node.content.map((item, index) => {
        reportNodeAttributes(item, context, [...path, index]);
        const marker = node.type.name === 'ordered_list'
          ? `${((node.attrs.start as number) + index) % 1e9}${symbol} `
          : `${symbol} `;
        const prefix = marker + (item.type.name === 'task_item' ? `[${item.attrs.checked === 'inapplicable' ? '~' : item.attrs.checked ? 'x' : ' '}] ` : '');
        const indentation = ' '.repeat(marker.length);
        let childDelimiter: string | undefined;
        let previousRendered: Node | undefined;
        let separateTaskBody = false;
        const body = item.content.map((child, childIndex) => {
          const nextDelimiter = listDelimiter(child, context, previousRendered?.type === child.type ? childDelimiter : undefined);
          const value = render(child, context, [...path, index, childIndex], 0, false, nextDelimiter);
          if (!value) return '';
          if (!previousRendered && item.type.name === 'task_item') {
            separateTaskBody = child.type.name !== 'paragraph' || Boolean(markdownHTMLBlock(value));
          }
          // Only a list starting at 1 may interrupt an existing paragraph.
          const compactList = LIST_TYPES.has(child.type.name)
            && (child.type.name !== 'ordered_list' || Number(child.attrs.start ?? 1) === 1);
          const separator = previousRendered ? compactList ? '\n' : '\n\n' : '';
          previousRendered = child;
          childDelimiter = nextDelimiter;
          return separator + value;
        }).join('');
        return prefix + (separateTaskBody ? `\n${indentation}` : '') + body.replace(/\n/g, `\n${indentation}`);
      }).join('\n');
    }
    case 'list_item': case 'task_item': return node.content
      .map((child, index) => render(child, context, [...path, index])).join('\n\n');
    case 'code_block': {
      let reported: Set<string> | undefined;
      node.content.forEach((child, index) => child.marks.forEach(mark => {
        if (reported?.has(mark.type.name)) return;
        (reported ??= new Set()).add(mark.type.name);
        report(context, 'mark', mark.type.name, [...path, index], 'Text formatting inside code is not represented by Markdown fences; retain Fountain JSON or safe HTML.');
      }));
      return fencedCode(node);
    }
    case 'horizontal_rule': return '* * *';
    case 'hard_break': return '  \n';
    case 'math_block': return `$$\n${String(node.attrs.latex ?? '')}\n$$`;
    case 'image_super': {
      const image = link(escapeInline(String(node.attrs.alt ?? ''), false), node.attrs.src, node.attrs.title, context, true);
      const caption = node.childCount ? inlineContent(node, context, path) : escapeInline(String(node.attrs.caption ?? ''));
      return `${image}${caption ? `\n_${caption}_` : ''}`;
    }
    case 'audio':
      report(context, 'node', node.type.name, path, 'Typed audio is projected to a link and cannot be reconstructed from Markdown alone.');
      return `${link(`Audio${node.attrs.title ? `: ${escapeInline(String(node.attrs.title))}` : ''}`, node.attrs.src, '', context)}${node.attrs.caption ? `\n_${escapeInline(String(node.attrs.caption))}_` : ''}`;
    case 'video':
      report(context, 'node', node.type.name, path, 'Typed video is projected to a link and cannot be reconstructed from Markdown alone.');
      return `${link(`Video${node.attrs.title ? `: ${escapeInline(String(node.attrs.title))}` : ''}`, node.attrs.src, '', context)}${node.attrs.caption ? `\n_${escapeInline(String(node.attrs.caption))}_` : ''}`;
    case 'file_attachment':
      report(context, 'node', node.type.name, path, 'Typed file metadata is projected to a link and cannot be reconstructed from Markdown alone.');
      return `${link(escapeInline(String(node.attrs.name || 'Download file')), node.attrs.src, '', context)}${node.attrs.description ? `\n_${escapeInline(String(node.attrs.description))}_` : ''}`;
    case 'embed':
      report(context, 'node', node.type.name, path, 'Provider and sandbox metadata are projected to a link and cannot be reconstructed from Markdown alone.');
      return `${link(`Embedded content: ${escapeInline(String(node.attrs.title || node.attrs.provider || 'Open'))}`, node.attrs.src, '', context)}${node.attrs.caption ? `\n_${escapeInline(String(node.attrs.caption))}_` : ''}`;
    case 'table': {
      if (context.options.tableFormat === 'html') {
        // CommonMark HTML blocks end at a blank physical line. Keep authored
        // code/text newlines as HTML character references, not block terminators.
        return schemaHTML(node, context, path);
      }
      return pipeTable(node, context, path, depth);
    }
    case 'table_row': case 'table_header': case 'table_cell': return children();
    case 'footnote_definition': {
      const body = node.content
        .map((child, index) => render(child, context, [...path, index], depth))
        .join('\n\n');
      const [first = '', ...rest] = body.split('\n');
      return `[^${String(node.attrs.id)}]: ${first}${rest.length
        ? `\n${rest.map((line) => line ? `    ${line}` : '').join('\n')}`
        : ''}`;
    }
    default:
      report(context, 'node', node.type.name, path, node.content.length
        ? 'Unsupported block node structure is flattened to its child content.'
        : 'Unsupported block atom is projected to its plain-text value.');
      return node.content.length ? children() : escapeInline(node.textContent);
  }
}

function definitions(context: RenderContext): string {
  if (!context.references.size) return '';
  return [...context.references.values()].map((item) => (
    `[${item.id}]: ${destination(item.href)}${item.title ? ` "${escapeTitle(item.title)}"` : ''}`
  )).join('\n');
}

export class MarkdownExporter {
  exportWithReport(stateOrNode: EditorState | Node, options: MarkdownExportOptions = {}): MarkdownExportResult {
    let node = 'doc' in stateOrNode ? stateOrNode.doc : stateOrNode;
    if (options.omitTrailingCaret && node.type.name === node.type.schema.topNodeType.name
      && isAutomaticTrailingParagraph(node.content.at(-1))) node = node.copy(node.content.slice(0, -1));
    const context: RenderContext = { options, losses: [], references: new Map() };
    const body = render(node, context).trimEnd();
    const referenceDefinitions = definitions(context);
    return Object.freeze({
      markdown: referenceDefinitions ? `${body}\n\n${referenceDefinitions}` : body,
      losses: Object.freeze([...context.losses]),
    });
  }

  export(stateOrNode: EditorState | Node, options: MarkdownExportOptions = {}): string {
    return this.exportWithReport(stateOrNode, options).markdown;
  }

  /**
   * Preserves a captured source string exactly until the model changes. After a
   * change, recognized frontmatter and safely mapped unchanged blocks can remain
   * exact while every other region is rendered canonically. Unknown syntax in a
   * changed or unmatched block is not claimed to survive a visual edit.
   */
  exportWithSource(
    stateOrNode: EditorState | Node,
    source: MarkdownSourceSnapshot,
    options: MarkdownExportOptions = {},
  ): MarkdownSourceExportResult {
    if (!(source instanceof MarkdownSourceSnapshot)) {
      throw new TypeError('Markdown source must come from MarkdownImporter.parseWithSource(). Or MarkdownSourceSnapshot.capture().');
    }
    const node = 'doc' in stateOrNode ? stateOrNode.doc : stateOrNode;
    if (source.matches(node)) {
      return Object.freeze({
        markdown: source.source,
        losses: Object.freeze([]),
        preservation: 'exact' as const,
      });
    }

    const projectionContext: RenderContext = { options: { ...options, onLoss: undefined }, losses: [], references: new Map() };
    const projection = rewriteMarkdownProjection(source, node, (block, index) =>
      withLineEnding(render(block, projectionContext, [index]).trimEnd(), source.lineEnding));
    if (projection && projectionContext.references.size === 0) {
      const markdown = withSourceFrontmatter(source, projection.body);
      if (markdownSourceProjectionMatches(source, markdown, projection.document)) {
        projectionContext.losses.forEach(loss => notifyLoss(options, loss));
        return Object.freeze({ markdown, losses: Object.freeze([...projectionContext.losses]), preservation: 'blocks' as const });
      }
    }

    const automaticTail = node.type.name === 'doc' && source.blocks.some(hasMarkdownNestedSource)
      && node.childCount === source.blocks.length + 1
      && isAutomaticTrailingParagraph(node.content.at(-1));
    const owned = automaticTail ? node.copy(node.content.slice(0, -1)) : node;
    const mappedBlocks = node.type.name === 'doc' ? source.mapBlocks(owned) : null;
    const originalIndexes = new Map(source.blocks.map((block, index) => [block, index]));
    const structureChanged = Boolean(mappedBlocks && (
      owned.content.length !== source.blocks.length
      || mappedBlocks.some((block, index) => block !== null && originalIndexes.get(block) !== index)
    ));

    if (!structureChanged && node.type.name === 'doc'
      && source.blocks.length === owned.content.length && source.blocks.length > 0) {
      const renderAligned = (draft: boolean) => {
        const context: RenderContext = { options: { ...options, onLoss: undefined }, losses: [], references: new Map() };
        reportNodeAttributes(node, context, []);
        let preservedBlocks = 0;
        const renderedBlocks = owned.content.map((block, index) => {
          const captured = source.blocks[index];
          const unchanged = captured.matches(block);
          let rendered: string;
          if (unchanged) {
            preservedBlocks += 1;
            rendered = captured.source;
          } else {
            let staged: RenderContext | undefined;
            const nested = context.references.size ? null : rewriteMarkdownReferenceLabel(captured, block) ?? (draft ? draftMarkdownNestedSource : renderMarkdownNestedSource)(captured, block, (child, path) => {
              staged ??= { options: { ...options, onLoss: undefined }, losses: [], references: new Map() };
              return withLineEnding(render(child, staged, [index, ...path]).trimEnd(), source.lineEnding);
            });
            if (nested !== null && !staged?.references.size) {
              preservedBlocks++;
              rendered = nested;
              context.losses.push(...staged?.losses ?? []);
            } else rendered = withLineEnding(render(block, context, [index]).trimEnd(), source.lineEnding);
          }
          return { rendered, unchanged };
        });
        return { context, preservedBlocks, renderedBlocks };
      };
      // A complete-parser proof subsumes the repeated fragment/pair checks for
      // a valid draft. Failed proposals still run the existing repair pipeline.
      // Captures without a complete parser must never use this acceptance path.
      if (hasMarkdownSourceProjection(source)) {
        const draft = renderAligned(true);
        let body = source.leading + draft.renderedBlocks.map((block, index) => block.rendered + source.blocks[index].separatorAfter).join('');
        if (automaticTail) {
          const tail = withLineEnding(render(node.content.at(-1)!, draft.context, [owned.childCount]).trimEnd(), source.lineEnding);
          const originalSeparator = source.blocks.at(-1)!.separatorAfter;
          body += tailSourceSeparator(originalSeparator, source.lineEnding).slice(originalSeparator.length) + tail;
        }
        const markdown = draft.preservedBlocks > 0 && draft.context.references.size === 0
          ? markdownSourceProjectionWithReferences(source, withSourceFrontmatter(source, body), node) : null;
        if (markdown !== null) {
          draft.context.losses.forEach(loss => notifyLoss(options, loss));
          return Object.freeze({ markdown, losses: Object.freeze([...draft.context.losses]), preservation: 'blocks' as const });
        }
      }
      const { context, preservedBlocks, renderedBlocks } = renderAligned(false);
      let boundariesValid = true;
      let body = source.leading + renderedBlocks.map((block, index) => {
        const captured = source.blocks[index];
        const next = renderedBlocks[index + 1];
        const separator = next && (!block.unchanged || !next.unchanged)
          ? markdownSourceSeparator(captured, source.blocks[index + 1], block.rendered, next.rendered, captured.separatorAfter)
          : captured.separatorAfter;
        if (separator === null) boundariesValid = false;
        return block.rendered + (separator ?? captured.separatorAfter);
      }).join('');
      if (automaticTail) {
        const tail = withLineEnding(render(node.content.at(-1)!, context, [owned.childCount]).trimEnd(), source.lineEnding);
        const captured = source.blocks.at(-1)!;
        const originalSeparator = captured.separatorAfter;
        const proposed = tailSourceSeparator(originalSeparator, source.lineEnding);
        const separator = markdownSourceSeparator(captured, null, renderedBlocks.at(-1)!.rendered, tail, proposed);
        if (separator === null) boundariesValid = false;
        else body = body.slice(0, body.length - originalSeparator.length) + separator + tail;
      }
      // Reference-style output needs a new document-level definition section;
      // fall back rather than risk colliding with source-owned definitions.
      const markdown = boundariesValid && preservedBlocks > 0 && context.references.size === 0
        ? markdownSourceProjectionWithReferences(source, withSourceFrontmatter(source, body), node) : null;
      if (markdown !== null) {
        context.losses.forEach(loss => notifyLoss(options, loss));
        return Object.freeze({
          markdown,
          losses: Object.freeze([...context.losses]),
          preservation: 'blocks' as const,
        });
      }
    }

    if (structureChanged && mappedBlocks) {
      const context: RenderContext = { options: { ...options, onLoss: undefined }, losses: [], references: new Map() };
      reportNodeAttributes(node, context, []);
      let preservedBlocks = 0;
      const renderedBlocks = node.content.map((block, index) => {
        const captured = mappedBlocks[index];
        if (captured) {
          preservedBlocks += 1;
          return captured.source;
        }
        return withLineEnding(render(block, context, [index]).trimEnd(), source.lineEnding);
      });
      const separator = `${source.lineEnding}${source.lineEnding}`;
      // A moved EOF-open fence can consume its new neighbour even across a
      // blank line. Canonicalize that source region, then recheck every pair;
      // never claim preservation if the resulting boundaries remain ambiguous.
      const canonicalized = new Set<number>();
      const originalBoundary = (index: number): boolean => {
        const left = mappedBlocks[index], right = mappedBlocks[index + 1];
        return Boolean(left && right && originalIndexes.get(right) === originalIndexes.get(left)! + 1
          && left.separatorAfter === separator && renderedBlocks[index] === left.source
          && renderedBlocks[index + 1] === right.source);
      };
      for (let index = 0; index < renderedBlocks.length - 1; index++) {
        // Exact source, separator and original adjacency already have parser
        // proof. A move should not reparse thousands of untouched neighbours.
        if (originalBoundary(index)) continue;
        if (markdownSourceSeparator(mappedBlocks[index], mappedBlocks[index + 1], renderedBlocks[index], renderedBlocks[index + 1], separator) !== null) continue;
        const repair = mappedBlocks[index] && !canonicalized.has(index) ? index
          : mappedBlocks[index + 1] && !canonicalized.has(index + 1) ? index + 1 : null;
        if (repair !== null) {
          renderedBlocks[repair] = withLineEnding(render(node.content[repair], context, [repair]).trimEnd(), source.lineEnding);
          if (LIST_TYPES.has(node.content[repair].type.name)
            && markdownSourceSeparator(mappedBlocks[index], mappedBlocks[index + 1], renderedBlocks[index], renderedBlocks[index + 1], separator) === null) {
            // Reuse the canonical serializer's existing alternate marker. Both
            // spellings represent this same node; the parser proves separation.
            // Formatting-loss callbacks already ran for this node above.
            const alternate: RenderContext = { ...context, options: { ...context.options, onLoss: undefined }, losses: [] };
            const block = node.content[repair];
            const delimiter = listDelimiter(block, alternate, listDelimiter(block, alternate));
            renderedBlocks[repair] = withLineEnding(render(block, alternate, [repair], 0, false, delimiter).trimEnd(), source.lineEnding);
          }
          canonicalized.add(repair);
          preservedBlocks--;
        }
      }
      const lastIndex = renderedBlocks.length - 1;
      const referenceFooterValid = (): boolean => !source.referenceDefinitions || lastIndex < 0
        || markdownReferenceFooterValid(mappedBlocks[lastIndex], renderedBlocks[lastIndex], source.referenceDefinitions, separator);
      // A terminal open fence can also consume the definition section that
      // structural export appends, even when it has no following model block.
      if (!referenceFooterValid() && mappedBlocks[lastIndex] && !canonicalized.has(lastIndex)) {
        renderedBlocks[lastIndex] = withLineEnding(render(node.content[lastIndex], context, [lastIndex]).trimEnd(), source.lineEnding);
        canonicalized.add(lastIndex);
        preservedBlocks--;
      }
      const boundariesValid = referenceFooterValid() && (canonicalized.size === 0 || renderedBlocks.every((block, index) => index === renderedBlocks.length - 1
        || originalBoundary(index) || markdownSourceSeparator(mappedBlocks[index], mappedBlocks[index + 1], block, renderedBlocks[index + 1], separator) !== null));
      // Structural output uses canonical separators. This avoids assigning
      // source-owned whitespace to a different neighbor after a move/delete.
      if (boundariesValid && preservedBlocks > 0 && context.references.size === 0) {
        let body = renderedBlocks.join(separator);
        // Definitions have document-wide scope. Moves/deletions must not strand
        // an unchanged reference, or reorder duplicate-definition precedence.
        if (source.referenceDefinitions) body += `${source.lineEnding}${source.lineEnding}${source.referenceDefinitions}`;
        const markdown = withSourceFrontmatter(source, body);
        if (markdownSourceProjectionMatches(source, markdown, node)) {
          context.losses.forEach(loss => notifyLoss(options, loss));
          return Object.freeze({ markdown, losses: Object.freeze([...context.losses]), preservation: 'mapped-blocks' as const });
        }
      }
    }
    const canonical = this.exportWithReport(node, options);
    const markdown = withLineEnding(canonical.markdown, source.lineEnding);
    if (!source.frontmatter) {
      return Object.freeze({ ...canonical, markdown, preservation: 'canonical' as const });
    }
    return Object.freeze({
      ...canonical,
      markdown: withSourceFrontmatter(source, markdown),
      preservation: 'frontmatter' as const,
    });
  }

  static exportWithReport(stateOrNode: EditorState | Node, options?: MarkdownExportOptions): MarkdownExportResult {
    return new MarkdownExporter().exportWithReport(stateOrNode, options);
  }

  static export(stateOrNode: EditorState | Node, options?: MarkdownExportOptions): string {
    return new MarkdownExporter().export(stateOrNode, options);
  }

  static exportWithSource(
    stateOrNode: EditorState | Node,
    source: MarkdownSourceSnapshot,
    options?: MarkdownExportOptions,
  ): MarkdownSourceExportResult {
    return new MarkdownExporter().exportWithSource(stateOrNode, source, options);
  }
}
