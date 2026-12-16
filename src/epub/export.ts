import { layoutFromStyle, readerStyles as STYLES } from './styles';
import { nameSet, attribute as getAttribute } from './attribute';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { defaultTreeAdapter, parseFragment, serializeOuter, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import { HTMLExporter } from '../core/exporters/html-exporter';
import { isAutomaticTrailingParagraph } from '../core/editing-provenance';
import { isMathExpression, parseMathExpressionJSON, type MathExpression } from '../core/math-expression';
import type { Node } from '../core/schema';
import { isSafeURL } from '../core/url';
import { xmlEscape } from '../docx/opc';
import { decodeRaster } from '../core/decode-raster';
import { writeMathML } from '../mathml/presentation';
import { chapterAttribute, chapterNode } from './chapter';
import { readEPUBContents, writeEPUBContents } from './contents';
import { contentsHierarchyMessage } from './contents-order';
import { epubFootnoteReturns, epubNoteReference, epubNoteTarget } from './footnotes';
import { exceeded, requireWithinLimit, remainingArchiveEntries, pageProgression, progression, CONTAINER, DC, epubLimits, type EPUBProfileOptions, MAX_CHAPTER_BYTES, MAX_EXPANDED_BYTES, MAX_IMAGE_BYTES, MIME, OPF } from './profile';

export interface EPUBExportOptions extends EPUBProfileOptions {
  readonly title?: string;
  readonly language?: string;
  readonly identifier?: string;
  readonly modified?: Date;
  /** EPUB spine page-turn direction, independent of paragraph direction. */
  readonly pageProgression?: 'rtl' | 'ltr' | 'default';
  /** Embedded raster image to identify as the publication cover. */
  readonly coverImage?: string;
  /** Called for each omitted anchor. The index is zero-based in reading-file order. */
  readonly onUnresolvedLink?: (href: string, chapterIndex: number) => void;
  /** Called when a reading-file image falls back to alternative text. */
  readonly onOmittedImage?: (src: string, chapterIndex: number) => void;
  /** Optional host compiler for TeX equations that do not carry a semantic tree. */
  readonly resolveMath?: (latex: string, display: boolean) => MathExpression;
}

export interface EPUBExportResult {
  readonly bytes: Uint8Array;
  readonly issues: readonly {
    readonly code: string;
    readonly message: string;
    /** Zero-based reading-file positions affected by this issue, when known. */
    readonly chapterIndexes?: readonly number[];
  }[];
}

const XHTML = 'http://www.w3.org/1999/xhtml';
const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const elements = nameSet('a abbr address article aside b bdi bdo blockquote br caption cite code col colgroup data dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr');
const voidElements = nameSet('br col hr img input wbr');
const media = nameSet('audio video iframe object embed');
const skip = nameSet('script style template source track');
const attributes = nameSet('alt aria-describedby aria-hidden aria-label aria-labelledby checked class colspan data-align data-checked data-colwidth data-language data-latex data-line-numbers data-math-aria-label data-type dir disabled headers lang open role rowspan scope span start style title type value');
const fountainAttribute = /^data-fountain-(?:math(?:-expression)?|inline-image|repeat-header|row-(?:height|keep-together)|rich-caption|caption-align|code-theme|direction-(?:group|origin|scope)|footnote-(?:reference|definition|number)|paragraph-(?:layout|spacing|marker-font)|table-(?:appearance|indent|layout|placement|preferred-width|spacing))$/;
const invalidXMLCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu;
const heading = /^h[1-6]$/;
const safeID = /^[A-Za-z_][\w.:-]*$/;
const remoteDestination = /^(?:https?:\/\/|mailto:)/i;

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
  if (!text || text.length > limit || text.search(invalidXMLCharacters) >= 0) throw new TypeError(`Invalid EPUB ${label}.`);
  return text;
}

function xhtml(title: string, language: string, body: string, navigation = false, direction = '', limit = MAX_CHAPTER_BYTES) {
  const bytes = strToU8(`${XML}<html xmlns="${XHTML}"${navigation || body.includes(' epub:type=') ? ' xmlns:epub="http://www.idpf.org/2007/ops"' : ''} xml:lang="${language}" lang="${language}"${direction ? ` dir="${direction}"` : ''}><head><title>${title}</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body>${body}</body></html>`);
  requireWithinLimit(bytes.length, limit, 'per-part');
  return bytes;
}

type ReadingPart = {
  readonly nodes: readonly HTML.ChildNode[];
  readonly title?: string;
  readonly language?: string;
  readonly direction?: string;
};

function readingParts(nodes: readonly HTML.ChildNode[], structured: boolean): ReadingPart[] {
  if (!structured) return [{ nodes }];
  const parts: ReadingPart[] = [];
  let loose: HTML.ChildNode[] = [];
  const flush = () => {
    if (loose.some(node => !('value' in node) || node.value.trim())) parts.push({ nodes: loose });
    loose = [];
  };
  for (const node of nodes) {
    const title = 'tagName' in node && node.tagName === 'section' ? getAttribute(node, chapterAttribute) : undefined;
    if (title === undefined || !('tagName' in node)) {
      loose.push(node);
      continue;
    }
    flush();
    parts.push({ nodes: node.childNodes, title, language: getAttribute(node, 'lang'), direction: getAttribute(node, 'dir') });
  }
  flush();
  return parts.length ? parts : [{ nodes }];
}

/** Package a document as a self-contained, reflowable EPUB 3 publication. */
export function exportEPUB(document: Node, options: EPUBExportOptions = {}): EPUBExportResult {
  if (document.type !== document.type.schema.topNodeType) throw new TypeError('EPUB export needs a complete document.');
  const limits = epubLimits(options);
  const structured = document.content.some(node => node.type.name === chapterNode);
  const model = [{ node: document, depth: 0 }];
  let count = 0;
  let textLength = 0;
  let sourceLength = 0;
  for (let entry = model.pop(); entry; entry = model.pop()) {
    if (++count > limits.nodes || entry.depth > 64) exceeded('export structure');
    textLength += entry.node.text?.length ?? 0;
    const source = entry.node.attrs.src;
    if (typeof source === 'string') sourceLength += source.length;
    if (textLength > (structured ? MAX_EXPANDED_BYTES : limits.chapter) || sourceLength > limits.expanded * 4 / 3) {
      exceeded('export size');
    }
    for (const node of entry.node.content) model.push({ node, depth: entry.depth + 1 });
  }
  const content = structured && isAutomaticTrailingParagraph(document.content.at(-1))
    ? document.copy(document.content.slice(0, -1)) : document;
  const html = HTMLExporter.export(content, { document: false, omitMarkdownCaretHosts: true });
  // HTML parsing drops NUL in text. Carry it as another XML-forbidden control
  // so escape() replaces it and reports the affected chapter during rendering.
  // The safe HTML writer never admits data:, URLs. Keep the image payloads
  // out of the character tokenizer, restoring them as elements are created
  // so chapter sizing, duplicate detection and failure reports stay exact.
  const sources = new Map<string, string>();
  const markup = html.replaceAll('\0', '\u0001').replace(/ src="(data:image\/[^"&]+)"/gi, (_, source) => {
    const key = 'data:,' + sources.size;
    sources.set(key, source);
    return ' src="' + key + '"';
  });
  const fragment = parseFragment(markup, sources.size ? { treeAdapter: {
    ...defaultTreeAdapter,
    createElement(tag, ns, attrs) {
      for (const attr of attrs) if (attr.name === 'src') attr.value = sources.get(attr.value) ?? attr.value;
      return defaultTreeAdapter.createElement(tag, ns, attrs);
    },
  } } : undefined);
  const parts = readingParts(fragment.childNodes, structured);
  // mimetype, container, package document, navigation and stylesheet share the archive with the reading files.
  const availableFiles = remainingArchiveEntries(5 + parts.length);
  const reading = parts.map((part, index) => ({ ...part, file: parts.length === 1 ? 'book.xhtml' : `chapter-${index + 1}.xhtml`,
    id: `chapter-${index + 1}`, toc: [] as { id: string; label: string }[], nativeMath: false }));
  type ReadingChapter = typeof reading[number];
  const issues = new Map<string, { code: string; message: string; chapterIndexes?: number[] }>();
  let chapterIndex: number | undefined;
  const report = (code: string, message: string) => {
    let issue = issues.get(code);
    if (!issue) issues.set(code, issue = { code, message });
    if (chapterIndex !== undefined) {
      const indexes = issue.chapterIndexes ??= [];
      if (indexes.at(-1) !== chapterIndex) indexes.push(chapterIndex);
    }
  };
  report('epub-reflowable-export', 'Reflow omits editor state, history and fixed page settings.');
  const escape = (value: string) => {
    const valid = value.replace(invalidXMLCharacters, '\ufffd');
    if (valid !== value) report('epub-xml-character-replaced', 'Invalid XML characters became U+FFFD.');
    return xmlEscape(valid).replace(/\r/g, '&#13;');
  };
  // A duplicate remains reserved so a generated heading or footnote cannot
  // accidentally revive an ambiguous reference later in the export.
  const ids = new Map<string, string | null>();
  const elementIDs = new WeakMap<HTML.Element, string>();
  const headings: { node: HTML.Element; part: ReadingChapter }[] = [];
  const noteTargets = new Map<string, HTML.Element>();
  const noteReferences: { node: HTML.Element; part: ReadingChapter; target: string }[] = [];
  // Coalesce only identical, presentation-only font spans. Other attributes
  // can delimit destinations, annotations or distinct inline objects.
  function compact(children: HTML.ChildNode[]) {
    let end = 0;
    let prior: HTML.Element | undefined;
    for (const child of children) {
      const span = 'tagName' in child && child.tagName === 'span' && child.attrs.length === 1
        && /^(?:font-family|font-size|color):[^;]+$/.test(getAttribute(child, 'style') ?? '') ? child : undefined;
      // Keep text boundaries intact so whitespace is normalized exactly
      // as it would be for independent runs on reimport.
      const first = span?.childNodes[0];
      if (prior && span && first && 'tagName' in first && prior.attrs[0].value === span.attrs[0].value) {
        for (const inner of span.childNodes) {
          inner.parentNode = prior;
          prior.childNodes.push(inner);
        }
      } else {
        children[end++] = child;
        prior = span;
      }
    }
    children.length = end;
  }
  const inspect = (children: readonly HTML.ChildNode[], part: ReadingChapter, depth: number, large: boolean): void => {
    if (depth > 128) exceeded('export nesting');
    for (const node of children) {
      if (!('tagName' in node) || skip.has(node.tagName) || media.has(node.tagName)) continue;
      const id = getAttribute(node, 'id');
      if (elements.has(node.tagName) && id !== undefined) {
        if (safeID.test(id) && !ids.has(id)) {
          elementIDs.set(node, id);
          ids.set(id, part.file);
        } else {
          if (ids.has(id)) ids.set(id, null);
          report('epub-id-omitted', 'Duplicate or unsupported anchor IDs omitted.');
        }
      }
      if (heading.test(node.tagName)) headings.push({ node, part });
      const note = epubNoteTarget(node);
      if (note && elementIDs.get(node) === note) noteTargets.set(note, node);
      const target = epubNoteReference(node);
      if (target && getAttribute(node, 'href') === '#' + target) noteReferences.push({ node, part, target });
      if (large) {
        compact(node.childNodes);
        const layout = getAttribute(node, 'data-fountain-paragraph-layout');
        if (!depth && layout?.includes('"lineHeight"') && /^(p|h[1-6])$/.test(node.tagName) && layoutFromStyle(getAttribute(node, 'style') ?? '') === layout)
          node.attrs = node.attrs.filter(attr => attr.name !== 'data-fountain-paragraph-layout');
      }
      inspect(node.childNodes, part, depth + 1, large);
    }
  };
  for (const [index, part] of reading.entries()) {
    chapterIndex = index;
    const large = html.length > MAX_CHAPTER_BYTES && part.nodes.reduce((size, node) => size + serializeOuter(node).length, 0) > MAX_CHAPTER_BYTES;
    inspect(part.nodes, part, 0, large);
  }
  chapterIndex = undefined;
  const destinationID = (node: HTML.Element) => {
    const id = elementIDs.get(node);
    return id && ids.get(id) ? id : undefined;
  };
  function assignIDs(prefix: string) {
    let next = 1;
    return (node: HTML.Element, part: ReadingChapter) => {
      let id = destinationID(node);
      if (id) return id;
      do { id = prefix + next++; } while (ids.has(id));
      ids.set(id, part.file);
      elementIDs.set(node, id);
      return id;
    };
  }
  const headingID = assignIDs('heading-');
  for (const { node, part } of headings) {
    const label = normalizedLabel(plainText(node));
    if (!label) continue;
    part.toc.push({ id: headingID(node, part), label });
  }
  const noteLinks = new WeakSet<HTML.Element>();
  const noteReturns = new WeakMap<HTML.Element, { id: string; file: string }[]>();
  const referenceID = assignIDs('footnote-reference-');
  for (const { node, part, target } of noteReferences) {
    const note = noteTargets.get(target);
    if (!note || !ids.get(target)) continue;
    const id = referenceID(node, part);
    noteLinks.add(node);
    const returns = noteReturns.get(note) ?? [];
    returns.push({ id, file: part.file });
    noteReturns.set(note, returns);
  }
  const title = escape(packageText('title', options.title ?? (reading[0]?.toc[0]?.label.slice(0, 256) || 'FountainJS document'), 512));
  const language = Intl.getCanonicalLocales(options.language?.trim() || 'und')[0]!;
  const identifier = escape(packageText('identifier', options.identifier ?? `urn:uuid:${globalThis.crypto.randomUUID()}`, 1024));
  const modified = (options.modified ?? new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (!/^\d{4}-/.test(modified)) throw new RangeError('EPUB modified date needs a four-digit year.');
  const assets: { href: string; mime: string; bytes: Uint8Array }[] = [];
  const imagePaths = new Map<string, string | undefined>();
  let resolvedEquations = 0;
  let resolvedCharacters = 0;
  let expanded = 0;
  const packageImage = (source: string): string | undefined => {
    if (imagePaths.has(source)) return imagePaths.get(source);
    const image = decodeRaster(source, MAX_IMAGE_BYTES, true);
    if (!image) return;
    const { bytes, type: mime } = image;
    expanded += bytes.length;
    if (expanded > limits.expanded || assets.length >= availableFiles) exceeded('export package');
    const href = `images/image-${assets.length + 1}.${mime.slice(6)}`;
    assets.push({ href, mime, bytes });
    return href;
  };
  const render = (node: HTML.ChildNode, part: ReadingChapter): string => {
    if ('value' in node) return escape(node.value);
    if (!('tagName' in node)) {
      if (node.nodeName === '#comment') report('epub-comment-omitted', 'Omitted HTML comments.');
      return '';
    }
    const tag = node.tagName;
    // Absolute column tracks can force the table beyond even a bounded
    // width. The cells retain their original grid in data-colwidth.
    if (tag === 'colgroup') {
      const tracks = node.childNodes.map(col => 'attrs' in col && col.attrs.find(attr => attr.name === 'style'));
      const widths = tracks.map(track => track && /^width:[\d.]+px$/.test(track.value) ? parseFloat(track.value.slice(6)) : 0);
      const total = widths.reduce((sum, width) => sum + width, 0);
      if (widths.every(Boolean)) tracks.forEach((track, i) => {
        if (track) track.value = `width:${widths[i] / total * 100}%`;
      });
    }
    if (getAttribute(node, chapterAttribute) !== undefined) {
      report('epub-nested-chapter', 'Nested chapters stay in their parent file.');
    }
    if (skip.has(tag)) {
      report('epub-active-element-omitted', 'Omitted scripts, styles and media helpers.');
      return '';
    }
    if (media.has(tag)) {
      report('epub-media-omitted', 'Omitted audio, video and embeds.');
      return `<span>${escape(getAttribute(node, 'title') || 'Media unavailable')}</span>`;
    }
    if (tag === 'input' && (getAttribute(node, 'type') !== 'checkbox' || getAttribute(node, 'disabled') === undefined)) {
      report('epub-form-control-omitted', 'Form controls omitted.');
      return '';
    }
    let content = node.childNodes.map(child => render(child, part)).join('');
    if (!elements.has(tag)) {
      report('epub-element-flattened', 'Unsupported markup flattened.');
      return content;
    }
    const output: string[] = [];
    const id = destinationID(node);
    if (id) output.push(` id="${escape(id)}"`);
    if (tag === 'hr' && getAttribute(node, 'data-fountain-page-break') === 'true') {
      return `<hr${output.join('')} data-fountain-page-break="true" aria-hidden="true" style="display:block;border:0;height:0;margin:0;page-break-after:always;break-after:page"/>`;
    }
    for (const { name, value } of node.attrs) {
      if (name === 'srcset') report('epub-image-variants-omitted', 'Responsive image variants omitted.');
      if ((!attributes.has(name) && !fountainAttribute.test(name)) || value.length > 65_536) continue;
      if (name === 'style' && /[<>\\@\u0000-\u001f]|\/\*|(?:url|image(?:-set)?|src|expression)\s*\(|-moz-binding|behavior\s*:/i.test(value)) {
        report('epub-style-omitted', 'Unsupported inline style omitted.');
        continue;
      }
      // Keep the authored width for older readers. WebKit needs a constrained
      // width on fixed tables because max-width alone can still overflow.
      const rendered = tag === 'table' && name === 'style'
        ? value.replace(/(^|;)width:([\d.]+(?:pt|px))(?=;|$)/, '$&;max-width:100%;width:min(100%,$2)')
        : value;
      output.push(` ${name}="${escape(rendered)}"`);
    }
    if (tag === 'a') {
      const href = getAttribute(node, 'href')?.trim();
      const destination = href?.startsWith('#') ? ids.get(href.slice(1)) : undefined;
      if (href && (destination || remoteDestination.test(href) && isSafeURL(href))) {
        output.push(` href="${escape(destination && destination !== part.file ? destination + href : href)}"`);
        if (noteLinks.has(node)) output.push(' epub:type="noteref"');
      } else if (href) {
        report('epub-link-omitted', 'Unresolved links retain only their labels.');
        options.onUnresolvedLink?.(href, chapterIndex!);
      }
    }
    const returns = noteReturns.get(node);
    if (returns) {
      output.push(' epub:type="footnote"');
      const label = escape(getAttribute(node, 'data-fountain-footnote-number') || '');
      const back = returns.map(({ id, file }, index) =>
        `<a role="doc-backlink" href="${escape((file === part.file ? '' : file) + '#' + id)}">Back to reference${label ? ' ' + label : ''}${returns.length > 1 ? ` (${index + 1} of ${returns.length})` : ''}</a>`);
      content += `<p ${epubFootnoteReturns}="true">${back.join(' · ')}</p>`;
    }
    if (tag === 'img') {
      const src = getAttribute(node, 'src') ?? '';
      const path = packageImage(src);
      imagePaths.set(src, path);
      if (!path) {
        options.onOmittedImage?.(src, chapterIndex!);
        report('epub-image-omitted', 'Could not embed image. Kept alt text. Supported formats include PNG, JPEG, GIF and WebP.');
        return `<span>${escape(getAttribute(node, 'alt') ?? '')}</span>`;
      }
      if (getAttribute(node, 'alt') === undefined) output.push(' alt=""');
      output.push(` src="${path}"`);
    }
    const mathKind = getAttribute(node, 'data-fountain-math');
    const source = getAttribute(node, 'data-latex');
    if ((mathKind === 'inline' || mathKind === 'block') && source !== undefined) {
      const retained = parseMathExpressionJSON(getAttribute(node, 'data-fountain-math-expression'));
      let converted = false;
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
          content = writeMathML(expression, source, getAttribute(node, 'data-math-aria-label') ?? '', mathKind === 'block', escape);
          const json = JSON.stringify(expression);
          if (!retained && json.length <= 65_536) output.push(` data-fountain-math-expression="${escape(json)}"`);
          part.nativeMath = converted = true;
        }
      } catch { /* Retain the visible TeX fallback. */ }
      if (!converted) report('epub-math-as-source', 'Equations without MathML appear as editable TeX.');
    }
    return voidElements.has(tag) ? `<${tag}${output.join('')}/>` : `<${tag}${output.join('')}>${content}</${tag}>`;
  };

  const contentFiles: Array<{ path: string; bytes: Uint8Array }> = [];
  const links: string[] = [];
  for (const [index, part] of reading.entries()) {
    chapterIndex = index;
    const label = escape(part.title || (reading.length > 1 ? part.toc[0]?.label || `Chapter ${index + 1}` : '')) || title;
    let partLanguage = language;
    if (part.language) {
      try { partLanguage = Intl.getCanonicalLocales(part.language)[0] ?? language; }
      catch { report('epub-chapter-language-omitted', 'Invalid chapter language. Used book language.'); }
    }
    const direction = ['ltr', 'rtl', 'auto'].includes(part.direction ?? '') ? part.direction : '';
    const bytes = xhtml(label, partLanguage, part.nodes.map(node => render(node, part)).join(''), false, direction, limits.chapter);
    contentFiles.push({ path: `EPUB/${part.file}`, bytes });
    const entries = part.toc.map(item => `<li><a href="${part.file}#${escape(item.id)}">${escape(item.label)}</a></li>`).join('');
    links.push(reading.length === 1 && entries ? entries
      : `<li><a href="${part.file}">${label}</a>${entries ? `<ol>${entries}</ol>` : ''}</li>`);
  }
  chapterIndex = undefined;
  const authored = readEPUBContents(document);
  const order = new Map(reading.map((part, index) => [part.file, index]));
  const authoredLinks = authored && writeEPUBContents(authored, id => {
    const file = ids.get(id);
    return file ? { href: `${file}#${id}`, order: order.get(file)! } : undefined;
  }, () => report('epub-contents-target-omitted', 'Omitted missing contents links.'),
  () => report('epub-contents-reordered', contentsHierarchyMessage));
  if (Object.hasOwn(document.attrs, 'epubContents') && !authoredLinks) {
    report('epub-contents-generated', 'No usable contents links. Headings supply the contents list.');
  }
  const navHeading = authoredLinks ? escape(authored!.title) : 'Contents';
  const nav = xhtml(title, language, `<nav epub:type="toc" id="toc"><h1>${navHeading}</h1><ol>${authoredLinks || links.join('')}</ol></nav>`, true);
  const cover = options.coverImage === undefined ? undefined : packageImage(options.coverImage);
  if (options.coverImage !== undefined && !cover) throw new TypeError('Invalid embedded EPUB cover image.');
  const manifest = assets.map(({ href, mime }, index) => `<item id="image-${index + 1}" href="${href}" media-type="${mime}"${href === cover ? ' properties="cover-image"' : ''}/>`).join('');
  const chapterManifest = reading.map(part => `<item id="${part.id}" href="${part.file}" media-type="application/xhtml+xml"${part.nativeMath ? ' properties="mathml"' : ''}/>`).join('');
  const spine = reading.map(part => `<itemref idref="${part.id}"/>`).join('');
  const turn = progression(options.pageProgression);
  const opf = strToU8(`${XML}<package xmlns="${OPF}" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="${DC}"><dc:identifier id="book-id">${identifier}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language><meta property="dcterms:modified">${modified}</meta></metadata><manifest>${chapterManifest}<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="book.css" media-type="text/css"/>${manifest}</manifest><spine${turn ? ` ${pageProgression}="${turn}"` : ''}>${spine}</spine></package>`);
  const container = strToU8(`${XML}<container xmlns="${CONTAINER}" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  const archive: Zippable = {
    mimetype: [strToU8(MIME), { level: 0 }],
    'META-INF/container.xml': container,
    'EPUB/package.opf': opf,
    'EPUB/nav.xhtml': nav,
    'EPUB/book.css': strToU8(STYLES),
  };
  for (const { path, bytes } of contentFiles) archive[path] = bytes;
  for (const { href, bytes } of assets) archive[`EPUB/${href}`] = [bytes, { level: 0 }];
  const expandedText = contentFiles.reduce((sum, part) => sum + part.bytes.length, container.length + opf.length + nav.length + STYLES.length);
  if (expanded + expandedText > limits.expanded) exceeded('expanded-content');
  const bytes = zipSync(archive, { level: 6, mtime: new Date(2000, 0, 1) });
  requireWithinLimit(bytes.length, limits.archive, 'archive');
  for (const issue of issues.values()) {
    if (issue.chapterIndexes) Object.freeze(issue.chapterIndexes);
    Object.freeze(issue);
  }
  return Object.freeze({ bytes, issues: Object.freeze([...issues.values()]) });
}
