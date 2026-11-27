import { listLayoutDOMAttributes, listItemDOMAttributes, LIST_LAYOUT_STYLES } from '../list-layout';
import { isTableColumnWidth } from '../table-column-width';
import { paragraphSpacingDOMAttributes, PARAGRAPH_SPACING_STYLES } from '../paragraph-spacing';
import type { EditorState } from '../state';
import type { Attributes, DOMOutputSpec, Mark, Node } from '../schema';
import { isSafeLinkHref, isSafeURL } from '../url';
import { INLINE_DRAWING_DATA, isInlineDrawingDistances } from '../image-drawing';
import { tableBackground } from '../table-background';
import { taskCheckboxLabel } from '../task-label';
import { quoteDOMAttributes, textBlockDOMAttributes } from '../explicit-emphasis';
import { isMathExpression } from '../math-expression';
import { imageCaptionDOMAttributes, imageFigureStyles, imageParagraphDOMAttributes } from '../image-caption';
import { tableDOMSpec, tableRowDOMSpec } from '../table-layout';
import { browserHTMLText } from './html-text';
import { cellAppearanceDOMAttributes } from '../table-appearance';
import type { NodeDOMContext } from '../schema';
import { readDocumentPageSettings } from '../page-settings';
import { htmlCommentSource } from '../html-comment';
import { literalLinkAttributes } from '../link-destination';
import { textDirectionDOMAttributes } from '../text-direction';
import { sharedDirectionDOMAttributes } from '../shared-direction';
import { paragraphLayoutDOMAttributes } from '../paragraph-layout';
import { codeTheme } from '../code-theme';
import { isMarkdownCaretContainer } from '../editing-provenance';

export interface HTMLExportOptions {
  document?: boolean;
  title?: string;
  includeStyles?: boolean;
  /** Render untouched empty Markdown containers without their editor caret child. */
  omitMarkdownCaretHosts?: boolean;
}

function escapeHTML(value: unknown): string {
  // Literal CR/CRLF is normalized by HTML tokenization before text or attribute
  // values reach an importer. A reference preserves authored CR as a code point.
  return String(value ?? '').replace(/[&<>"'\r]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[char]!);
}

function safeURL(value: unknown, allowDataImage = false): string {
  const url = String(value ?? '').trim();
  return isSafeURL(url, { allowDataImage }) ? escapeHTML(url) : '';
}

function mathExpressionAttribute(node: Node): string {
  return isMathExpression(node.attrs.expression)
    ? ` data-fountain-math-expression="${escapeHTML(JSON.stringify(node.attrs.expression))}"`
    : '';
}

const SAFE_CUSTOM_TAGS = new Set([
  'a', 'abbr', 'address', 'article', 'aside', 'audio', 'b', 'bdi', 'bdo',
  'blockquote', 'br', 'caption', 'cite', 'code', 'col', 'colgroup', 'data',
  'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption',
  'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr',
  'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p',
  'picture', 'pre', 'q', 'rb', 'rp', 'rt', 'ruby', 's', 'samp', 'section',
  'small', 'source', 'span', 'strong', 'sub', 'summary', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'track', 'u', 'ul',
  'var', 'video', 'wbr',
]);
const VOID_CUSTOM_TAGS = new Set(['br', 'col', 'hr', 'img', 'source', 'track', 'wbr']);

function safeStyle(value: unknown): string {
  const style = String(value ?? '').trim();
  if (!style || /[<>\\@\u0000-\u001f]|\/\*|(?:url|image-set|expression)\s*\(|-moz-binding|behavior\s*:/i.test(style)) return '';
  return style;
}

function renderDOMAttributes(attrs: Attributes, anchorProtocols?: readonly string[]): string {
  return Object.entries(attrs).map(([rawName, value]) => {
    const name = (rawName === 'className' ? 'class' : rawName).toLowerCase();
    if (!/^[a-z_:][a-z0-9:._-]*$/i.test(name) || /^on/i.test(name) || value === undefined || value === null || value === false) return '';
    if (['srcdoc', 'ping', 'xlink:href'].includes(name)) return '';
    if (name === 'href' && !isSafeLinkHref(value, anchorProtocols, true)) return '';
    if (['cite', 'action', 'formaction'].includes(name) && !isSafeURL(value)) return '';
    if (['src', 'poster'].includes(name) && !isSafeURL(value, { allowDataImage: true })) return '';
    if (name === 'srcset') {
      const sourceSet = safeSrcset(value);
      return sourceSet ? ` srcset="${sourceSet}"` : '';
    }
    if (name === 'style') {
      const style = safeStyle(value);
      return style ? ` style="${escapeHTML(style)}"` : '';
    }
    if (name === 'target' && !['_blank', '_self', '_parent', '_top'].includes(String(value))) return '';
    const escaped = name === 'data-fountain-html-href'
      ? escapeHTML(value).replace(/[\t\n\r]/gu, c => `&#${c.charCodeAt(0)};`)
      : escapeHTML(value);
    return value === true ? ` ${name}` : ` ${name}="${escaped}"`;
  }).join('');
}

function listAttributes(node: Node, item = false, projection?: HTMLSourceProjection): string {
  // Only this validated, generated projection can carry quoted marker content.
  // Arbitrary/custom DOM styles still pass through the stricter safeStyle gate.
  const { style, ...attrs } = item ? listItemDOMAttributes(node) : listLayoutDOMAttributes(node.attrs.layout);
  const attributes = { ...textDirectionDOMAttributes(node.attrs), ...attrs };
  if (projection?.containerAttributes && !style)
    return renderDOMAttributes(projection.containerAttributes(node, attributes));
  return renderDOMAttributes(attributes)
    + (style ? ` style="${escapeHTML(style)}"` : '');
}

export function renderDOMOutputSpec(spec: DOMOutputSpec, content = '', linkProtocols?: readonly string[]): string {
  const tuple = typeof spec === 'string' ? [spec] : spec;
  const [tagName] = tuple;
  if (typeof tagName !== 'string') return content;
  const normalizedTag = tagName.toLowerCase();
  if (!/^[a-z][a-z0-9-]*$/i.test(tagName) || !SAFE_CUSTOM_TAGS.has(normalizedTag)) return content;
  const possibleAttrs = tuple[1];
  const hasAttrs = possibleAttrs && typeof possibleAttrs === 'object' && !Array.isArray(possibleAttrs);
  const children = tuple.slice(hasAttrs ? 2 : 1).map((child) => {
    if (child === 0) return content;
    if (typeof child === 'string') return escapeHTML(child);
    return Array.isArray(child) ? renderDOMOutputSpec(child, content, linkProtocols) : '';
  }).join('');
  const opening = `<${tagName}${hasAttrs ? renderDOMAttributes(possibleAttrs as Attributes, normalizedTag === 'a' ? linkProtocols : undefined) : ''}>`;
  return VOID_CUSTOM_TAGS.has(normalizedTag)
    ? opening
    : `${opening}${children}</${tagName}>`;
}

function safeSrcset(value: unknown): string {
  const source = String(value ?? '').trim();
  if (!source) return '';
  const valid = source.split(',').every((candidate) => {
    const [url, descriptor, ...rest] = candidate.trim().split(/\s+/);
    return rest.length === 0
      && isSafeURL(url)
      && (descriptor === undefined || /^(?:\d+w|\d+(?:\.\d+)?x)$/.test(descriptor));
  });
  return valid ? escapeHTML(source) : '';
}

function imageAttributes(node: Node): string {
  const src = safeURL(node.attrs.src, true);
  if (!src) return '';
  const title = node.attrs.title ? ` title="${escapeHTML(node.attrs.title)}"` : '';
  const sourceSet = safeSrcset(node.attrs.srcset);
  const srcset = sourceSet ? ` srcset="${sourceSet}"` : '';
  const sizes = node.attrs.sizes ? ` sizes="${escapeHTML(node.attrs.sizes)}"` : '';
  const loading = node.attrs.loading === 'eager' ? 'eager' : 'lazy';
  const decoding = ['auto', 'sync', 'async'].includes(String(node.attrs.decoding)) ? node.attrs.decoding : 'async';
  const distances = node.attrs.docxInlineDistances;
  const drawing = isInlineDrawingDistances(distances) ? ` ${INLINE_DRAWING_DATA}="${escapeHTML(JSON.stringify(distances))}"` : '';
  return `src="${src}" alt="${escapeHTML(node.attrs.alt)}"${title}${srcset}${sizes} loading="${loading}" decoding="${decoding}"${drawing}`;
}

function imageSize(value: unknown, fallback: string): string {
  const size = String(value ?? '');
  return /^(?:auto|\d+(?:\.\d+)?(?:px|%|rem|em|vw|vh))$/.test(size) ? size : fallback;
}

function booleanAttribute(name: string, value: unknown): string {
  return value === true ? ` ${name}` : '';
}

function mediaTracks(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return value.map((candidate) => {
    if (!candidate || typeof candidate !== 'object') return '';
    const track = candidate as Record<string, unknown>;
    const src = safeURL(track.src);
    if (!src || !['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'].includes(String(track.kind))) return '';
    const language = track.srclang ? ` srclang="${escapeHTML(track.srclang)}"` : '';
    const label = track.label ? ` label="${escapeHTML(track.label)}"` : '';
    return `<track src="${src}" kind="${escapeHTML(track.kind)}"${language}${label}${booleanAttribute('default', track.default)}>`;
  }).join('');
}

function playbackAttributes(node: Node): string {
  const src = safeURL(node.attrs.src);
  if (!src) return '';
  const title = node.attrs.title ? ` title="${escapeHTML(node.attrs.title)}"` : '';
  const preload = ['none', 'metadata', 'auto'].includes(String(node.attrs.preload)) ? node.attrs.preload : 'metadata';
  const controlsList = node.attrs.controlsList ? ` controlslist="${escapeHTML(node.attrs.controlsList)}"` : '';
  const crossOrigin = node.attrs.crossOrigin ? ` crossorigin="${escapeHTML(node.attrs.crossOrigin)}"` : '';
  return `src="${src}"${title}${booleanAttribute('controls', node.attrs.controls)}${booleanAttribute('autoplay', node.attrs.autoplay)}${booleanAttribute('loop', node.attrs.loop)}${booleanAttribute('muted', node.attrs.muted)} preload="${preload}"${controlsList}${crossOrigin}${booleanAttribute('disableremoteplayback', node.attrs.disableRemotePlayback)}`;
}

function tableCellSizeAttributes(node: Node, context: NodeDOMContext): string {
  const colspan = Number(node.attrs.colspan) || 1;
  const widths = Array.isArray(node.attrs.colwidth) ? node.attrs.colwidth.map(Number) : [];
  const valid = widths.length === colspan && widths.every(isTableColumnWidth);
  const complete = valid && widths.every(width => width > 0);
  const background = tableBackground(node.attrs.background);
  const appearance = cellAppearanceDOMAttributes(node, context);
  const styles = [appearance.style, complete ? `width:${widths.reduce((sum, width) => sum + width, 0)}px` : '', background ? `background-color:${background}` : ''].filter(Boolean).join(';');
  return ` colspan="${colspan}" rowspan="${Number(node.attrs.rowspan) || 1}"${valid ? ` data-colwidth="${widths.join(',')}"` : ''}${renderDOMAttributes({ ...appearance, ...textDirectionDOMAttributes(node.attrs), ...(styles ? { style: styles } : {}) })}`;
}

function renderMarks(content: string, marks: readonly Mark[]): string {
  // Parse walks wrappers outside-in. Build them inside-out for every mark,
  // including font marks, so a round trip retains the original mark sequence.
  const ordered = [...marks].reverse();
  for (const mark of ordered) {
    if (mark.type.spec.toHTML) {
      content = renderDOMOutputSpec(mark.type.spec.toHTML(mark), content, mark.type.spec.linkProtocols);
      continue;
    }
    switch (mark.type.name) {
      case 'strong': content = `<strong>${content}</strong>`; break;
      case 'em': content = `<em>${content}</em>`; break;
      case 'underline': content = `<u>${content}</u>`; break;
      case 'strike': content = `<s>${content}</s>`; break;
      case 'code': content = `<code>${content}</code>`; break;
      case 'highlight': content = `<mark style="background-color:${escapeHTML(mark.attrs.color)};color:inherit">${content}</mark>`; break;
      case 'text_color': content = `<span style="color:${escapeHTML(mark.attrs.color)}">${content}</span>`; break;
      case 'subscript': content = `<sub>${content}</sub>`; break;
      case 'superscript': content = `<sup>${content}</sup>`; break;
      case 'link': {
        const rawHref = String(mark.attrs.href ?? '');
        const title = mark.attrs.title ? ` title="${escapeHTML(mark.attrs.title)}"` : '';
        const target = mark.attrs.target === '_self' ? '_self' : '_blank';
        content = isSafeURL(rawHref, { allowEmpty: true })
          ? `<a${renderDOMAttributes(literalLinkAttributes(rawHref, mark.attrs.htmlHref))}${title} target="${target}" rel="noopener noreferrer nofollow">${content}</a>`
          : content;
        break;
      }
      default: {
        if (mark.type.spec.toDOM) content = renderDOMOutputSpec(mark.type.spec.toDOM(mark), content, mark.type.spec.linkProtocols);
      }
    }
  }
  return content;
}

function renderText(node: Node, projection?: HTMLSourceProjection): string {
  return renderMarks(projection?.browserTextEntities ? browserHTMLText(node.text ?? '') : escapeHTML(node.text), node.marks);
}

function mergeAdjacentMarks(value: string): string {
  // Comment data is opaque source, not markup to optimize. In particular,
  // closing/opening mark strings inside it must not be coalesced.
  if (value.includes('<!--')) return value.split(/(<!--[\s\S]*?-->)/u)
    .map(part => part.startsWith('<!--') ? part : mergeAdjacentMarks(part)).join('');
  let next: string;
  while ((next = value
    .replace(/<\/(em|strong|s)><\1>/g, '')
    // Links cannot nest, and their canonical opening tag is deterministic.
    // Joining only byte-identical tags keeps one logical link range continuous
    // without ever merging adjacent links with different destinations/options.
    .replace(/(<a\b[^>]*>)((?:(?!<\/?a\b)[\s\S])*)<\/a>\1/g, '$1$2')) !== value) value = next;
  return value;
}

/** Internal serialization boundary for the optional source-data writer.
 * Not exposed through HTMLExporter or its safe-reader options.
 */
export interface HTMLSourceProjection {
  /** Match a host that stores browser-serialized text. Attributes retain their own escaping. */
  browserTextEntities?: boolean;
  render(node: Node, path: readonly number[], children: () => string): string | undefined;
  /** Some hosts store several Fountain marks in one span across adjacent leaves. */
  renderInlineChildren?(content: readonly Node[], renderChild: (node: Node, index: number) => string,
    mergeMarks: (markup: string) => string): string | undefined;
  renderBlockChild?(parent: Node, index: number, html: string): string;
  containerAttributes?(node: Node, attrs: Attributes): Attributes;
  textBlockAttributes?(node: Node, attrs: Attributes): Attributes;
  opaque(node: Node): boolean;
  omitMarkdownCaretHosts?: boolean;
}

const markdownReaderProjection: HTMLSourceProjection = {
  render: () => undefined,
  opaque: () => false,
  omitMarkdownCaretHosts: true,
};

export function renderHTMLSourceFragment(node: Node, projection: HTMLSourceProjection): string {
  return renderNode(node, node, [], projection);
}

function renderNode(node: Node, document: Node = node, path: readonly number[] = [], projection?: HTMLSourceProjection): string {
  const rendered = renderNodeContent(node, document, path, projection);
  const shared = sharedDirectionDOMAttributes(node, document);
  const { style, ...spacing } = paragraphSpacingDOMAttributes(node, { document, path });
  if (!Object.keys(shared).length && !style) return rendered;
  // The normal safe serializer owns tags/attributes/escaping. Its first root
  // opening tag gets a derived direction plus the bounded reopen contract;
  // child fragments are projected separately against the same whole model.
  return rendered.replace(/^<[a-z][a-z0-9-]*(?:\s[^>]*)?>/i, opening => {
    let projected = shared.dir ? opening.replace(/\sdir="[^"]*"/gi, '') : opening;
    const hasStyle = /\sstyle="[^"]*"/i.test(projected);
    if (style && hasStyle) projected = projected.replace(/\sstyle="([^"]*)"/i, (_, original) => ` style="${original};${escapeHTML(style)}"`);
    return projected.slice(0, -1) + renderDOMAttributes({ ...shared, ...spacing, ...(style && !hasStyle ? { style } : {}) }) + '>';
  });
}

function renderNodeContent(node: Node, document: Node, path: readonly number[], projection?: HTMLSourceProjection): string {
  if (node.isText) return renderText(node, projection);
  if (node.type.isInline && node.marks.length) {
    return renderMarks(renderNode(node.withMarks([]), document, path, projection), node.marks);
  }
  const context = { document, path };
  if (node.type.name === 'html_comment' || node.type.name === 'html_block_comment') return htmlCommentSource(node.attrs.data);
  const content = projection?.omitMarkdownCaretHosts && isMarkdownCaretContainer(node) ? [] : node.content;
  const children = () => {
    if (!projection) return mergeAdjacentMarks(content
      .map((child, index) => renderNode(child, document, [...path, index])).join(''));
    if (projection.renderInlineChildren && content.length && content.every(child => child.type.isInline)) {
      const grouped = projection.renderInlineChildren(content,
        (child, index) => renderNode(child, document, [...path, index], projection), mergeAdjacentMarks);
      if (grouped !== undefined) return content.some(child => projection.opaque(child)) ? grouped : mergeAdjacentMarks(grouped);
    }
    // String-level mark coalescing must never rewrite a script/style body or
    // source attribute that happens to contain closing/opening markup strings.
    let ordinary = '', output = '';
    content.forEach((child, index) => {
      const html = renderNode(child, document, [...path, index], projection);
      const rendered = child.type.isBlock ? projection.renderBlockChild?.(node, index, html) ?? html : html;
      if (projection.opaque(child)) { output += mergeAdjacentMarks(ordinary) + rendered; ordinary = ''; }
      else ordinary += rendered;
    });
    return output + mergeAdjacentMarks(ordinary);
  };
  const source = projection?.render(node, path, children);
  if (source !== undefined) return source;
  switch (node.type.name) {
    case 'doc': return content.map((child, index) => {
      // An anonymous inline flow already owns its whitespace. Pretty-printing
      // separators beside it would become new editable data on HTML reopen.
      const separator = index && child.type.name !== 'html_flow' && node.child(index - 1).type.name !== 'html_flow' ? '\n' : '';
      return separator + renderNode(child, document, [index], projection);
    }).join('');
    case 'html_flow': return children();
    case 'paragraph':
    case 'heading': {
      const heading = node.type.name === 'heading';
      const tag = heading ? 'h' + (Number(node.attrs.level) || 1) : 'p';
      const empty = heading ? node.childCount === 1 && node.child(0).isText && node.child(0).text === ''
        : node.childCount === 0;
      const attrs = textBlockDOMAttributes(node.attrs);
      const marker = empty ? ` data-fountain-empty="${heading ? 'text' : 'block'}"` : '';
      return `<${tag}${marker}${renderDOMAttributes(projection?.textBlockAttributes?.(node, attrs) ?? attrs)}>${children()}</${tag}>`;
    }
    case 'blockquote': {
      const attrs = quoteDOMAttributes(node.attrs);
      return `<blockquote${renderDOMAttributes(projection?.containerAttributes?.(node, attrs) ?? attrs)}>${children()}</blockquote>`;
    }
    case 'bullet_list': return `<ul${listAttributes(node, false, projection)}>${children()}</ul>`;
    case 'ordered_list': return `<ol${node.attrs.start !== 1 ? ` start="${node.attrs.start}"` : ''}${listAttributes(node, false, projection)}>${children()}</ol>`;
    case 'list_item': {
      const parent = path.slice(0, -1).reduce((ancestor, index) => ancestor.child(index), document);
      return `<li${parent.type.name === 'task_list' ? ' data-type="list-item"' : ''}${listAttributes(node, true, projection)}>${children()}</li>`;
    }
    case 'task_list': return `<ul data-type="task-list"${renderDOMAttributes(textDirectionDOMAttributes(node.attrs))}>${children()}</ul>`;
    case 'task_item': return `<li data-type="task-item" data-checked="${node.attrs.checked === 'inapplicable' ? 'inapplicable' : Boolean(node.attrs.checked)}"${renderDOMAttributes(textDirectionDOMAttributes(node.attrs))}><input type="checkbox" disabled${node.attrs.checked === true ? ' checked' : ''} aria-label="${escapeHTML(taskCheckboxLabel(node))}">${children()}</li>`;
    case 'code_block': return `<pre data-language="${escapeHTML(node.attrs.language)}"${node.attrs.lineNumbers === false ? ' data-line-numbers="false"' : ''}${codeTheme(node) === 'light' ? ' data-fountain-code-theme="light"' : ''}${renderDOMAttributes({ ...paragraphLayoutDOMAttributes(node.attrs.layout), ...textDirectionDOMAttributes(node.attrs) })}><code class="language-${escapeHTML(node.attrs.language)}">${children()}</code></pre>`;
    case 'horizontal_rule': return '<hr>';
    case 'hard_break': return '<br>';
    case 'inline_math': return `<span class="fountain-math fountain-math--inline" data-fountain-math="inline" data-latex="${escapeHTML(node.attrs.latex)}" data-math-aria-label="${escapeHTML(node.attrs.ariaLabel)}"${mathExpressionAttribute(node)} role="math" aria-label="${escapeHTML(node.attrs.ariaLabel || `Math expression: ${String(node.attrs.latex)}`)}"><code>${escapeHTML(node.attrs.latex)}</code></span>`;
    case 'mention': case 'emoji': return node.type.spec.toDOM
      ? renderDOMOutputSpec(node.type.spec.toDOM(node, context), children(), node.type.spec.linkProtocols)
      : escapeHTML(node.textContent);
    case 'math_block': return `<div class="fountain-math fountain-math--display" data-fountain-math="block"${renderDOMAttributes(paragraphLayoutDOMAttributes(node.attrs.layout))} data-latex="${escapeHTML(node.attrs.latex)}" data-math-aria-label="${escapeHTML(node.attrs.ariaLabel)}"${mathExpressionAttribute(node)} role="math" aria-label="${escapeHTML(node.attrs.ariaLabel || `Math expression: ${String(node.attrs.latex)}`)}"><code>${escapeHTML(node.attrs.latex)}</code></div>`;
    case 'inline_image': {
      const attributes = imageAttributes(node);
      if (!attributes) return '';
      const width = imageSize(node.attrs.width, 'auto');
      const height = imageSize(node.attrs.height, '1em');
      return `<img ${attributes} data-fountain-inline-image="true" style="width:${escapeHTML(width)};height:${escapeHTML(height)}">`;
    }
    case 'image_super': {
      const attributes = imageAttributes(node);
      if (!attributes) return '';
      const caption = node.childCount ? children() : escapeHTML(node.attrs.caption);
      const width = imageSize(node.attrs.width, '100%');
      const height = imageSize(node.attrs.height, 'auto');
      const align = ['left', 'center', 'right'].includes(String(node.attrs.align)) ? node.attrs.align : 'center';
      const styles = imageFigureStyles(node.attrs, width);
      const captionAttributes = Object.entries(imageCaptionDOMAttributes(node.attrs)).map(([name, value]) => ` ${name}="${escapeHTML(value)}"`).join('');
      const { style: imageStyle, ...imageLayout } = imageParagraphDOMAttributes(node.attrs);
      const imageLayoutAttributes = Object.entries(imageLayout).map(([name, value]) => ` ${name}="${escapeHTML(value)}"`).join('');
      return `<figure data-align="${align}"${node.childCount ? ' data-fountain-rich-caption="true"' : ''} style="${escapeHTML(styles.figure)}"><img ${attributes}${imageLayoutAttributes} style="${escapeHTML(styles.image)};${imageStyle ? `${escapeHTML(imageStyle)};` : ''}height:${escapeHTML(height)}">${caption ? `<figcaption${captionAttributes}>${caption}</figcaption>` : ''}</figure>`;
    }
    case 'audio': {
      const attributes = playbackAttributes(node);
      if (!attributes) return '';
      const caption = escapeHTML(node.attrs.caption);
      return `<figure data-fountain-media="audio"><audio ${attributes}>${mediaTracks(node.attrs.tracks)}</audio>${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
    }
    case 'video': {
      const attributes = playbackAttributes(node);
      if (!attributes) return '';
      const poster = node.attrs.poster ? safeURL(node.attrs.poster, true) : '';
      const width = imageSize(node.attrs.width, '100%');
      const height = imageSize(node.attrs.height, 'auto');
      const align = ['left', 'center', 'right'].includes(String(node.attrs.align)) ? node.attrs.align : 'center';
      const caption = escapeHTML(node.attrs.caption);
      return `<figure data-fountain-media="video" data-align="${align}" style="width:${escapeHTML(width)};max-width:100%"><video ${attributes}${poster ? ` poster="${poster}"` : ''}${booleanAttribute('playsinline', node.attrs.playsInline)} style="width:100%;height:${escapeHTML(height)}">${mediaTracks(node.attrs.tracks)}</video>${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
    }
    case 'file_attachment': {
      const src = safeURL(node.attrs.src);
      if (!src) return '';
      const description = escapeHTML(node.attrs.description);
      const download = node.attrs.downloadName ? ` download="${escapeHTML(node.attrs.downloadName)}"` : '';
      const preview = /^image\//i.test(String(node.attrs.mimeType ?? '').trim())
        ? `<img class="fountain-file__preview" src="${src}" alt="Preview of ${escapeHTML(node.attrs.name)}" loading="lazy" decoding="async">`
        : '';
      return `<figure data-fountain-media="file">${preview}<a class="fountain-file" data-fountain-file="true" href="${src}" target="_blank" rel="noopener noreferrer" data-name="${escapeHTML(node.attrs.name)}" data-mime-type="${escapeHTML(node.attrs.mimeType)}" data-size="${Number(node.attrs.size) || 0}"${download}>${escapeHTML(node.attrs.name)}</a>${description ? `<figcaption>${description}</figcaption>` : ''}</figure>`;
    }
    case 'embed': {
      const src = safeURL(node.attrs.src);
      if (!src) return '';
      const width = imageSize(node.attrs.width, '100%');
      const height = imageSize(node.attrs.height, '360px');
      const align = ['left', 'center', 'right'].includes(String(node.attrs.align)) ? node.attrs.align : 'center';
      const caption = escapeHTML(node.attrs.caption);
      const allow = node.attrs.allow ? ` allow="${escapeHTML(node.attrs.allow)}"` : '';
      return `<figure data-fountain-media="embed" data-provider="${escapeHTML(node.attrs.provider)}" data-align="${align}" style="width:${escapeHTML(width)};max-width:100%"><iframe class="fountain-embed" src="${src}" title="${escapeHTML(node.attrs.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="${escapeHTML(node.attrs.sandbox)}"${allow}${booleanAttribute('allowfullscreen', node.attrs.allowFullscreen)} style="width:100%;height:${escapeHTML(height)}"></iframe>${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
    }
    case 'figcaption': return `<figcaption>${children()}</figcaption>`;
    case 'table': return renderDOMOutputSpec(tableDOMSpec(node), children());
    case 'table_row': return renderDOMOutputSpec(tableRowDOMSpec(node), children());
    case 'table_header': return `<th${tableCellSizeAttributes(node, context)} scope="${escapeHTML(node.attrs.scope || 'col')}">${children()}</th>`;
    case 'table_cell': return `<td${tableCellSizeAttributes(node, context)}>${children()}</td>`;
    default: return node.type.spec.toDOM ? renderDOMOutputSpec(node.type.spec.toDOM(node, context), children(), node.type.spec.linkProtocols) : children();
  }
}

const DEFAULT_STYLES = LIST_LAYOUT_STYLES + PARAGRAPH_SPACING_STYLES + `body{max-width:760px;margin:40px auto;padding:0 20px;color:#171923;font:16px/1.7 system-ui,sans-serif}img,video,audio,iframe{max-width:100%}img{height:auto}figure{margin:1.5em 0}figcaption{color:#697386;text-align:center}.fountain-file{display:block;padding:14px;color:inherit;text-decoration:none;background:#f3f1ff;border:1px solid #ded9ff;border-radius:10px}.fountain-file__preview{display:block;max-height:240px;margin:0 auto 10px;object-fit:contain}.fountain-embed{border:0;border-radius:10px}pre{overflow:auto;padding:16px;color:#eee;background:#151823;border-radius:10px}pre[data-fountain-paragraph-layout]>code{font:inherit}pre[data-fountain-code-theme="light"]{color:#272437;background:#f4f1eb}table{width:100%;border-collapse:collapse}td,th{padding:8px 10px;border:1px solid #ddd;text-align:start}blockquote{padding-inline-start:16px;color:#5f6673;border-inline-start:3px solid #6d5dfc}.fountain-math{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.fountain-math--inline{display:inline-block;padding:0 .2em}.fountain-math--display{overflow:auto;margin:1em 0;padding:.25em 0;text-align:center}.fountain-footnote-definition[data-fountain-footnote-number]{position:relative;padding-inline-start:1.65em}.fountain-footnote-definition[data-fountain-footnote-number]::before{position:absolute;inset-block-start:0;inset-inline-start:0;content:attr(data-fountain-footnote-number) ".";font-weight:700}`;

export class HTMLExporter {
  export(stateOrNode: EditorState | Node, options: HTMLExportOptions = {}): string {
    const node = 'doc' in stateOrNode ? stateOrNode.doc : stateOrNode;
    const fragment = renderNode(node, node, [], options.omitMarkdownCaretHosts ? markdownReaderProjection : undefined);
    if (options.document === false) return fragment;
    const settings = node.type === node.type.schema.topNodeType ? readDocumentPageSettings(node) : undefined;
    const pageAttribute = settings ? ` data-fountain-page-settings="${escapeHTML(JSON.stringify(settings))}"` : '';
    const envelope = node.attrs.htmlSourceEnvelope;
    const envelopeAttribute = isHTMLDocumentEnvelope(envelope) ? ` ${HTML_ENVELOPE_ATTRIBUTE}="${escapeHTML(JSON.stringify(envelope))}"` : '';
    const title = escapeHTML(options.title ?? 'FountainJS document');
    const first = node.type.name === 'doc' ? node.content[0] : node;
    const last = node.type.name === 'doc' ? node.content.at(-1) : node;
    const leading = first?.type.name === 'html_flow' ? '' : '\n';
    const trailing = last?.type.name === 'html_flow' ? '' : '\n';
    // Every paragraph occupies at least its own line, including empty marked
    // runs. CSS keeps the model/text untouched; fragment hosts own their styles.
    const styles = options.includeStyles === false ? '' : `<style>${DEFAULT_STYLES}p{min-height:1em;min-height:1lh}dl{margin:1em 0}dt{font-weight:600}dd{margin:0 0 .8em;margin-inline-start:1.5em}:is(dt,dd)>p{margin:.3em 0}</style>`;
    return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${title}</title>\n${styles}\n</head>\n<body${pageAttribute}${envelopeAttribute}>${leading}${fragment}${trailing}</body>${trailing}</html>`;
  }

  static export(stateOrNode: EditorState | Node, options?: HTMLExportOptions): string {
    return new HTMLExporter().export(stateOrNode, options);
  }
}
import { HTML_ENVELOPE_ATTRIBUTE, isHTMLDocumentEnvelope } from '../html-document-envelope';
