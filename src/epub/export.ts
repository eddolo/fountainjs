import { strToU8, zipSync, type Zippable } from 'fflate';
import { parseFragment, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import { HTMLExporter } from '../core/exporters/html-exporter';
import { isMathExpression, parseMathExpressionJSON, type MathExpression } from '../core/math-expression';
import type { Node } from '../core/schema';
import { isSafeURL } from '../core/url';
import { xmlEscape } from '../docx/opc';
import { rasterType } from '../docx/raster-type';
import { writeEPUBMath } from './math';
import { CONTAINER, DC, MAX_ARCHIVE_BYTES, MAX_CHAPTER_BYTES, MAX_EXPANDED_BYTES, MAX_IMAGE_BYTES, MIME, OPF } from './profile';

export interface EPUBExportOptions {
  readonly title?: string;
  readonly language?: string;
  readonly identifier?: string;
  readonly modified?: Date;
  /** Optional host compiler for TeX equations that do not carry a semantic tree. */
  readonly resolveMath?: (latex: string, display: boolean) => MathExpression;
}

export interface EPUBExportResult {
  readonly bytes: Uint8Array;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

const XHTML = 'http://www.w3.org/1999/xhtml';
const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const elements = new Set(('a abbr address article aside b bdi bdo blockquote br caption cite code col colgroup data dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr').split(' '));
const voidElements = new Set(['br', 'col', 'hr', 'img', 'input', 'wbr']);
const media = new Set(['audio', 'video', 'iframe', 'object', 'embed']);
const skip = new Set(['script', 'style', 'template', 'source', 'track']);
const attributes = new Set(('alt aria-describedby aria-hidden aria-label aria-labelledby checked class colspan data-checked data-language data-latex data-line-numbers data-math-aria-label data-type dir disabled headers lang open role rowspan scope span start style title type value').split(' '));
const fountainAttribute = /^data-fountain-(?:math(?:-expression)?|inline-image|rich-caption|code-theme|direction-(?:group|origin|scope)|footnote-(?:reference|definition|number)|paragraph-(?:layout|spacing|marker-font)|table-(?:appearance|indent|layout|placement|preferred-width|spacing))$/;
const invalidXMLCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu;
const invalidMetadata = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u;
const heading = /^h[1-6]$/;
const safeID = /^[A-Za-z_][\w.:-]*$/;
const remoteDestination = /^(?:https?:\/\/|mailto:)/i;
const imageSource = /^data:(image\/(?:png|jpe?g|gif|webp));base64,([a-z0-9+/=\s]+)$/i;

function getAttribute(node: HTML.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}

function plainText(node: HTML.ChildNode): string {
  if ('value' in node) return node.value;
  if (!('tagName' in node) || skip.has(node.tagName)) return '';
  if (node.tagName === 'img') return getAttribute(node, 'alt') ?? '';
  return node.childNodes.map(plainText).join('');
}

function normalizedLabel(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

function packageText(label: string, value: string, limit: number): string {
  const text = value.trim();
  if (!text || text.length > limit || invalidMetadata.test(text)) throw new TypeError(`Invalid EPUB ${label}.`);
  return text;
}

function xhtml(title: string, language: string, body: string, navigation = false): string {
  return `${XML}<html xmlns="${XHTML}"${navigation ? ' xmlns:epub="http://www.idpf.org/2007/ops"' : ''} xml:lang="${language}" lang="${language}"><head><title>${title}</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body>${body}</body></html>`;
}

const STYLES = 'body{margin:1em;line-height:1.55}img{max-width:100%;height:auto}figure{margin:1em 0}figcaption{font-size:.9em}pre{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse}td,th{padding:.3em .5em;border:1px solid #808080}blockquote{border-inline-start:2px solid #808080;padding-inline-start:1em}[data-fountain-math="block"]{text-align:center;margin:1em 0}';

/** Package a document as a self-contained, reflowable EPUB 3 publication. */
export function exportEPUB(document: Node, options: EPUBExportOptions = {}): EPUBExportResult {
  if (document.type !== document.type.schema.topNodeType) throw new TypeError('EPUB export needs a complete document.');
  const model = [{ node: document, depth: 0 }];
  let count = 0;
  let textLength = 0;
  let sourceLength = 0;
  for (let entry = model.pop(); entry; entry = model.pop()) {
    if (++count > 20_000 || entry.depth > 64) throw new RangeError('EPUB document exceeds the export structure limit.');
    textLength += entry.node.text?.length ?? 0;
    const source = entry.node.attrs.src;
    if (typeof source === 'string') sourceLength += source.length;
    if (textLength > MAX_CHAPTER_BYTES || sourceLength > MAX_EXPANDED_BYTES * 4 / 3) {
      throw new RangeError('EPUB text or referenced media exceeds the export size limit.');
    }
    for (const node of entry.node.content) model.push({ node, depth: entry.depth + 1 });
  }
  const fragment = parseFragment(HTMLExporter.export(document, { document: false, omitMarkdownCaretHosts: true }));
  const issues = new Map<string, EPUBExportResult['issues'][number]>();
  const report = (code: string, message: string) => issues.set(code, Object.freeze({ code, message }));
  report('epub-reflowable-export', 'This book uses reflowable layout. Editor state, change history, and fixed page settings are outside this export.');
  const escape = (value: string) => {
    const valid = value.replace(invalidXMLCharacters, '\ufffd');
    if (valid !== value) report('epub-xml-character-replaced', 'Text contained characters that cannot be stored in XML. They were replaced with U+FFFD.');
    return xmlEscape(valid).replace(/\r/g, '&#13;');
  };
  const ids = new Set<string>();
  const elementIDs = new WeakMap<HTML.Element, string>();
  const headings: HTML.Element[] = [];
  const inspect = (children: readonly HTML.ChildNode[], depth: number): void => {
    if (depth > 128) throw new RangeError('EPUB XHTML exceeds the export nesting limit.');
    for (const node of children) {
      if (!('tagName' in node) || skip.has(node.tagName) || media.has(node.tagName)) continue;
      const id = getAttribute(node, 'id');
      if (elements.has(node.tagName) && id !== undefined) {
        if (safeID.test(id) && !ids.has(id)) {
          elementIDs.set(node, id);
          ids.add(id);
        } else report('epub-id-omitted', 'Duplicate or unsupported anchor IDs were omitted.');
      }
      if (heading.test(node.tagName)) headings.push(node);
      inspect(node.childNodes, depth + 1);
    }
  };
  inspect(fragment.childNodes, 0);
  const toc: { id: string; label: string }[] = [];
  let nextHeading = 1;
  for (const node of headings) {
    const label = normalizedLabel(plainText(node));
    if (!label) continue;
    let id = elementIDs.get(node);
    if (!id) {
      do { id = `heading-${nextHeading++}`; } while (ids.has(id));
      ids.add(id);
      elementIDs.set(node, id);
    }
    toc.push({ id, label });
  }
  const title = escape(packageText('title', options.title ?? (toc[0]?.label.slice(0, 256) || 'FountainJS document'), 512));
  const language = Intl.getCanonicalLocales(options.language?.trim() || 'und')[0]!;
  const identifier = escape(packageText('identifier', options.identifier ?? `urn:uuid:${globalThis.crypto.randomUUID()}`, 1024));
  const modified = (options.modified ?? new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (!/^\d{4}-/.test(modified)) throw new RangeError('EPUB modified date needs a four-digit year.');
  const assets = new Map<string, { href: string; mime: string; bytes: Uint8Array }>();
  const imagePaths = new Map<string, string | undefined>();
  let nativeMath = false;
  let resolvedEquations = 0;
  let resolvedCharacters = 0;
  let expanded = 0;
  const packageImage = (source: string): string | undefined => {
    if (imagePaths.has(source)) return imagePaths.get(source);
    const match = imageSource.exec(source);
    if (!match) return;
    const payload = match[2]!.replace(/\s/g, '');
    if (payload.length > 4 * Math.ceil(MAX_IMAGE_BYTES / 3)) return;
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(payload), char => char.charCodeAt(0)); }
    catch { return; }
    const mime = rasterType(bytes);
    if (!mime || bytes.length > MAX_IMAGE_BYTES || mime !== match[1]!.toLowerCase().replace('image/jpg', 'image/jpeg')) return;
    expanded += bytes.length;
    if (expanded > MAX_EXPANDED_BYTES || assets.size >= 1_194) throw new RangeError('EPUB media exceeds the export package limit.');
    const href = `images/image-${assets.size + 1}.${mime.slice(6)}`;
    assets.set(href, { href, mime, bytes });
    return href;
  };
  const render = (node: HTML.ChildNode): string => {
    if ('value' in node) return escape(node.value);
    if (!('tagName' in node)) {
      if (node.nodeName === '#comment') report('epub-comment-omitted', 'HTML comments were omitted from the reading copy.');
      return '';
    }
    const tag = node.tagName;
    if (skip.has(tag)) {
      report('epub-active-element-omitted', 'Script, style, and auxiliary media markup were omitted.');
      return '';
    }
    if (media.has(tag)) {
      report('epub-media-omitted', 'Audio, video, and embeds are outside the EPUB asset profile.');
      return `<span>${escape(getAttribute(node, 'title') || 'Media unavailable')}</span>`;
    }
    if (tag === 'input' && (getAttribute(node, 'type') !== 'checkbox' || getAttribute(node, 'disabled') === undefined)) {
      report('epub-form-control-omitted', 'Interactive form controls were omitted.');
      return '';
    }
    let content = node.childNodes.map(render).join('');
    if (!elements.has(tag)) {
      report('epub-element-flattened', 'Markup outside the EPUB profile was flattened to its supported content.');
      return content;
    }
    const output: string[] = [];
    const id = elementIDs.get(node);
    if (id) output.push(` id="${escape(id)}"`);
    for (const { name, value } of node.attrs) {
      if (name === 'srcset') report('epub-image-variants-omitted', 'Responsive image candidates were omitted.');
      if ((!attributes.has(name) && !fountainAttribute.test(name)) || value.length > 65_536) continue;
      if (name === 'style' && /[<>\\@\u0000-\u001f]|\/\*|(?:url|image(?:-set)?|src|expression)\s*\(|-moz-binding|behavior\s*:/i.test(value)) {
        report('epub-style-omitted', 'An unsupported inline style was omitted.');
        continue;
      }
      output.push(` ${name}="${escape(value)}"`);
    }
    if (tag === 'a') {
      const href = getAttribute(node, 'href')?.trim();
      if (href && (href.startsWith('#') && ids.has(href.slice(1)) || remoteDestination.test(href) && isSafeURL(href))) {
        output.push(` href="${escape(href)}"`);
      } else if (href) report('epub-link-omitted', 'A link could not be resolved in this publication. Its label remains.');
    }
    if (tag === 'img') {
      const src = getAttribute(node, 'src') ?? '';
      const path = packageImage(src);
      imagePaths.set(src, path);
      if (!path) {
        report('epub-image-omitted', 'An image was unavailable as an embedded PNG, JPEG, GIF, or WebP. Its alternative text remains.');
        return `<span>${escape(getAttribute(node, 'alt') ?? '')}</span>`;
      }
      if (getAttribute(node, 'alt') === undefined) output.push(' alt=""');
      output.push(` src="${path}"`);
    }
    const mathKind = getAttribute(node, 'data-fountain-math');
    const source = getAttribute(node, 'data-latex');
    if ((mathKind === 'inline' || mathKind === 'block') && source !== undefined) {
      const retained = parseMathExpressionJSON(getAttribute(node, 'data-fountain-math-expression'));
      try {
        let expression = retained;
        if (!expression && options.resolveMath && source.trim()) {
          resolvedCharacters += source.length;
          if (++resolvedEquations <= 128 && resolvedCharacters <= 128_000) {
            const resolved = options.resolveMath(source, mathKind === 'block');
            if (isMathExpression(resolved)) expression = resolved;
          }
        }
        if (expression) {
          content = writeEPUBMath(expression, source, getAttribute(node, 'data-math-aria-label') ?? '', mathKind === 'block', escape);
          const json = JSON.stringify(expression);
          if (!retained && json.length <= 65_536) output.push(` data-fountain-math-expression="${escape(json)}"`);
          nativeMath = true;
        } else report('epub-math-as-source', 'Some equations could not be converted to MathML and are displayed as editable TeX source.');
      } catch {
        report('epub-math-as-source', 'Some equations could not be converted to MathML and are displayed as editable TeX source.');
      }
    }
    return voidElements.has(tag) ? `<${tag}${output.join('')}/>` : `<${tag}${output.join('')}>${content}</${tag}>`;
  };

  const book = strToU8(xhtml(title, language, fragment.childNodes.map(render).join('')));
  const links = toc.length ? toc.map(item => `<li><a href="book.xhtml#${escape(item.id)}">${escape(item.label)}</a></li>`).join('')
    : `<li><a href="book.xhtml">${title}</a></li>`;
  const nav = strToU8(xhtml(title, language, `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${links}</ol></nav>`, true));
  if (book.length > MAX_CHAPTER_BYTES || nav.length > MAX_CHAPTER_BYTES) throw new RangeError('EPUB XHTML exceeds the 1 MiB per-part limit.');
  const manifest = [...assets.values()].map(({ href, mime }, index) => `<item id="image-${index + 1}" href="${href}" media-type="${mime}"/>`).join('');
  const opf = strToU8(`${XML}<package xmlns="${OPF}" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="${DC}"><dc:identifier id="book-id">${identifier}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language><meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="book" href="book.xhtml" media-type="application/xhtml+xml"${nativeMath ? ' properties="mathml"' : ''}/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="book.css" media-type="text/css"/>${manifest}</manifest><spine><itemref idref="book"/></spine></package>`);
  const container = strToU8(`${XML}<container xmlns="${CONTAINER}" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  const parts: Zippable = {
    mimetype: [strToU8(MIME), { level: 0 }],
    'META-INF/container.xml': container,
    'EPUB/package.opf': opf,
    'EPUB/book.xhtml': book,
    'EPUB/nav.xhtml': nav,
    'EPUB/book.css': strToU8(STYLES),
  };
  for (const { href, bytes } of assets.values()) parts[`EPUB/${href}`] = [bytes, { level: 0 }];
  if (expanded + book.length + container.length + opf.length > MAX_EXPANDED_BYTES) throw new RangeError('EPUB exceeds the expanded-content limit.');
  const bytes = zipSync(parts, { level: 6, mtime: new Date(2000, 0, 1) });
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new RangeError('EPUB exceeds the 8 MiB archive limit.');
  return Object.freeze({ bytes, issues: Object.freeze([...issues.values()]) });
}
