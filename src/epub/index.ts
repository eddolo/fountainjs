import { unzipSync } from 'fflate';
import { defaultTreeAdapter, html as htmlNames, parse, serialize, type DefaultTreeAdapterTypes } from 'parse5';
import type { Node, Schema } from '../core/schema';
import { expandedXMLName } from '../docx/xml-names';
import { parseDOCXXML } from '../docx/xml-parser';
import type { XMLElement } from '../docx/xml-types';
import { rasterDataURL, rasterType } from '../core/raster-type';
import { readParagraphLayout, type ParagraphLayout } from '../core/paragraph-layout';
import { ServerHTMLImporter } from '../html/server';
import { CONTAINER, DC, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_ENTRIES, MAX_CHAPTER_BYTES, MAX_EXPANDED_BYTES, MAX_IMAGE_BYTES, MIME, OPF } from './profile';
import { MATHML, mathAttribute, readMathML } from '../mathml/presentation';
import { collectEPUBNavigation } from './navigation';
import { chapterNode } from './chapter';
import { bindEPUBContents, readNCXContents, readSourceContents } from './contents';
import { applyEPUBStyles, epubStylesheetLimit } from './styles';
import { importChapterFootnotes, reserveEPUBFootnoteIds, restoreEPUBFootnotes } from './footnotes';

export { exportEPUB, type EPUBExportOptions, type EPUBExportResult } from './export';
export { EPUBChapterExtension } from './chapter';
export { readEPUBContents, type EPUBContents, type EPUBContentsEntry } from './contents';

const excluded = new Set(['audio', 'video', 'iframe', 'embed', 'object', 'script', 'style', 'svg', 'link', 'source', 'base', 'template']);
const blockMathParents = new Set(['article', 'aside', 'blockquote', 'body', 'dd', 'div', 'footer', 'header', 'li', 'main', 'section', 'td', 'th']);
const breakBlocks = new Set(['article', 'aside', 'blockquote', 'div', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
const pageBreakAttribute = 'data-fountain-page-break';
const decoder = new TextDecoder('utf-8', { fatal: true });

const isMathML = (node: DefaultTreeAdapterTypes.ChildNode): node is DefaultTreeAdapterTypes.Element & { tagName: 'math' } =>
  'tagName' in node && node.tagName === 'math' && node.namespaceURI === MATHML;

export interface EPUBImportIssue {
  readonly code: string;
  readonly message: string;
  readonly sourcePart?: string;
}

export interface EPUBImportResult {
  readonly document: Node;
  readonly metadata: Readonly<{ title?: string; language?: string; identifier?: string; creator?: string; description?: string }>;
  readonly packagePath: string;
  readonly chapters: readonly string[];
  /** Original supported raster cover, including covers outside the reading order. */
  readonly coverImage?: string;
  readonly issues: readonly EPUBImportIssue[];
}

function partPath(base: string, reference: string): string | undefined {
  if (!reference || reference.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(reference) || /[\\?#]/.test(reference)) return;
  const parts = base ? base.split('/').slice(0, -1) : [];
  for (const segment of reference.split('/')) {
    let decoded: string;
    try { decoded = decodeURIComponent(segment); }
    catch { return; }
    if (!decoded || /[\u0000-\u001f\u007f/\\]/.test(decoded)) return;
    if (decoded === '..') {
      if (!parts.length) return;
      parts.pop();
    } else if (decoded !== '.') parts.push(decoded);
  }
  return parts.join('/') || undefined;
}

function assertMimetypeHeader(bytes: Uint8Array): void {
  if (bytes.length < 38 + MIME.length) throw new Error('Invalid EPUB container.');
  const fields = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (fields.getUint32(0, true) !== 0x04034b50 || fields.getUint16(6, true) & 1
    || fields.getUint16(8, true) !== 0 || fields.getUint16(26, true) !== 8 || fields.getUint16(28, true) !== 0
    || decoder.decode(bytes.subarray(30, 38)) !== 'mimetype'
    || decoder.decode(bytes.subarray(38, 38 + MIME.length)) !== MIME) {
    throw new Error('EPUB must begin with a stored, unencrypted mimetype entry.');
  }
}

function openArchive(input: ArrayBuffer | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new RangeError('EPUB exceeds the 8 MiB archive limit.');
  assertMimetypeHeader(bytes);
  const entries = new Set<string>();
  const cached = new Map<string, Uint8Array>();
  let expanded = 0;
  const read = (wanted: ReadonlySet<string>, inventory = false, limit = MAX_IMAGE_BYTES) => {
    let selectedBytes = 0;
    const parts = unzipSync(bytes, { filter: file => {
      if (inventory) {
        if (entries.size >= MAX_ARCHIVE_ENTRIES) throw new RangeError('EPUB exceeds the archive entry limit.');
        const name = file.name.endsWith('/') ? file.name.slice(0, -1) : file.name;
        if (!name || name.split('/').some(part => !part || part === '.' || part === '..' || part === '__proto__')
          || /[\\\u0000-\u001f\u007f]/.test(name) || entries.has(file.name)) {
          throw new Error('EPUB contains an unsafe or duplicate archive path.');
        }
        entries.add(file.name);
      }
      if (!wanted.has(file.name) || cached.has(file.name)) return false;
      selectedBytes += file.originalSize;
      if (file.originalSize > limit || expanded + selectedBytes > MAX_EXPANDED_BYTES) {
        throw new RangeError('EPUB exceeds the selected expanded-content limit.');
      }
      return true;
    } });
    expanded += selectedBytes;
    for (const [name, content] of Object.entries(parts)) cached.set(name, content);
  };
  read(new Set(['mimetype', 'META-INF/container.xml', 'META-INF/encryption.xml']), true);
  if (cached.has('META-INF/encryption.xml')) throw new Error('Encrypted or obfuscated EPUB resources are unsupported.');
  if (decoder.decode(cached.get('mimetype')) !== MIME) throw new Error('Invalid EPUB media type.');
  return { read, get: (name: string) => cached.get(name) };
}

function xmlPart(value: Uint8Array | undefined, legacyNCX = false): XMLElement {
  if (!value) throw new Error('EPUB package metadata is missing.');
  if (value.length > MAX_CHAPTER_BYTES) throw new RangeError('EPUB package metadata exceeds 1 MiB.');
  try {
    const text = decoder.decode(value);
    // The standard NCX declaration is optional and inert. Strip it without
    // resolving the DTD; arbitrary declarations remain disallowed.
    const source = legacyNCX ? text.replace(/^\s*(?:<\?xml[^?]*\?>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<!DOCTYPE\s+ncx\s+(?:PUBLIC\s+("|')-\/\/NISO\/\/DTD ncx 2005-1\/\/EN\1\s+|SYSTEM\s+)("|')https?:\/\/www\.daisy\.org\/z3986\/2005\/ncx-2005-1\.dtd\2\s*>/u, '') : text;
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('XML declarations are disallowed.');
    return parseDOCXXML(source, { maxXmlNodes: 10_000, maxXmlDepth: 64 });
  } catch {
    throw new Error('Invalid EPUB package XML.');
  }
}

function children(node: XMLElement, namespace: string, local: string): XMLElement[] {
  return node.children.filter((element): element is XMLElement =>
    typeof element !== 'string' && expandedXMLName(element) === `${namespace}|${local}`);
}


function chapterBody(html: string): DefaultTreeAdapterTypes.Element | undefined {
  const tree = parse(html, { scriptingEnabled: false });
  const root = tree.childNodes.find(node => 'tagName' in node && node.tagName === 'html');
  if (!root || !('tagName' in root)) return;
  const body = root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
  return body && 'tagName' in body ? body : undefined;
}

function chapterMetadata(body: DefaultTreeAdapterTypes.Element | undefined) {
  const root = body?.parentNode;
  if (!root || !('tagName' in root)) return { title: '', language: '', direction: '' };
  const head = root.childNodes.find(node => 'tagName' in node && node.tagName === 'head');
  const titleElement = head && 'tagName' in head && head.childNodes.find(node => 'tagName' in node && node.tagName === 'title');
  const title = titleElement && 'tagName' in titleElement
    ? titleElement.childNodes.map(node => 'value' in node ? node.value : '').join('').replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim().slice(0, 512)
    : '';
  const rawLanguage = mathAttribute(body!, 'lang') || mathAttribute(root, 'lang') || mathAttribute(root, 'xml:lang') || '';
  const language = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(rawLanguage) && rawLanguage.length <= 64 ? rawLanguage : '';
  const dir = (mathAttribute(body!, 'dir') || mathAttribute(root, 'dir') || '').toLowerCase();
  return { title, language, direction: ['ltr', 'rtl', 'auto'].includes(dir) ? dir : '' };
}

function prepareChapter(
  body: DefaultTreeAdapterTypes.Element | undefined,
  schema: Schema,
  readImages: (sources: ReadonlySet<string>) => (source: string) => string | undefined,
  readStylesheet: (href: string) => string | undefined,
  issue: (code: string, message: string) => void,
  chapter: string,
  navigation?: ReturnType<typeof collectEPUBNavigation>,
): string {
  if (!body) return '';
  const sources = new Set<string>();
  const pending = [body];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.tagName === 'img') {
      const source = node.attrs.find(value => value.name === 'src')?.value;
      if (source) sources.add(source);
    }
    for (const child of node.childNodes) {
      if ('tagName' in child && !excluded.has(child.tagName)) pending.push(child);
    }
  }
  const readImage = readImages(sources);
  const pageBreak = (parent: DefaultTreeAdapterTypes.Element) => {
    const separator = defaultTreeAdapter.createElement('hr', htmlNames.NS.HTML, [{ name: pageBreakAttribute, value: 'true' }]);
    separator.parentNode = parent;
    return separator;
  };
  const projectMath = (node: DefaultTreeAdapterTypes.Element, parent: DefaultTreeAdapterTypes.Element, paragraph = false): DefaultTreeAdapterTypes.ChildNode => {
    const display = mathAttribute(node, 'display') === 'block';
    const block = display && blockMathParents.has(parent.tagName);
    const kind = block ? 'block' : 'inline';
    const type = block ? 'math_block' : 'inline_math';
    const info = readMathML(node);
    const expression = info.expression && JSON.stringify(info.expression);
    const makeMath = info.latex !== undefined && Object.hasOwn(schema.nodes, type);
    if (!makeMath) issue('epub-math-omitted', 'MathML outside the supported expression or schema profile was retained as readable text.');
    else if (info.presentationLost || (expression?.length ?? 0) > 65_536) issue('epub-math-presentation-omitted', 'Unsupported MathML presentation was omitted. Its TeX source remains editable.');
    if (makeMath && display && !block) issue('epub-math-display-omitted', 'Display math inside a text run was imported as an inline equation.');
    if (!makeMath && !paragraph) return { nodeName: '#text', value: info.text || info.latex || '', parentNode: parent };
    const projected = defaultTreeAdapter.createElement(makeMath ? block ? 'div' : 'span' : 'p', htmlNames.NS.HTML,
      makeMath ? Object.entries({
        'data-fountain-math': kind, 'data-latex': info.latex!, 'data-math-aria-label': info.label,
        ...(expression && expression.length <= 65_536 ? { 'data-fountain-math-expression': expression } : {}),
      }).map(([name, value]) => ({ name, value })) : []);
    defaultTreeAdapter.insertText(projected, makeMath ? info.latex! : info.text || info.latex || '');
    projected.parentNode = parent;
    return projected;
  };
  const styleSources: string[] = [];
  const head = body.parentNode?.childNodes.find(node => 'tagName' in node && node.tagName === 'head');
  if (head && 'tagName' in head && head.childNodes.some(node => 'tagName' in node && excluded.has(node.tagName))) {
    let length = 0;
    for (const node of head.childNodes) {
      if (!('tagName' in node)) continue;
      const media = mathAttribute(node, 'media')?.trim().toLowerCase();
      const type = mathAttribute(node, 'type')?.trim().toLowerCase();
      if (media && media !== 'all' && media !== 'screen' || type && type !== 'text/css') continue;
      const source = node.tagName === 'style'
        ? node.childNodes.flatMap(child => 'value' in child ? [child.value] : []).join('')
        : node.tagName === 'link' && mathAttribute(node, 'rel')?.trim().toLowerCase() === 'stylesheet'
          ? readStylesheet(mathAttribute(node, 'href') ?? '') : undefined;
      if (!source || length + source.length > epubStylesheetLimit) continue;
      styleSources.push(source);
      length += source.length;
    }
    issue('epub-chapter-head-omitted', 'Supported text styles and page breaks were projected. Other chapter styles, scripts and linked resources remain in the source EPUB.');
  }
  const styledBreak = applyEPUBStyles(body, styleSources);
  const filter = (parent: DefaultTreeAdapterTypes.Element, depth: number, preserveWhitespace: boolean): void => {
    if (depth > 128) throw new RangeError('EPUB chapter exceeds the allowed nesting depth.');
    parent.childNodes = parent.childNodes.flatMap<DefaultTreeAdapterTypes.ChildNode>(node => {
      if ('value' in node && !preserveWhitespace) node.value = node.value.replace(/[\t\n\f\r ]+/g, ' ');
      if (!('tagName' in node)) return [node];
      if (isMathML(node)) return [projectMath(node, parent)];
      if (node.tagName === 'p') {
        const significant = node.childNodes.filter(child => 'tagName' in child || 'value' in child && child.value.trim());
        const only = significant[0];
        if (significant.length === 1 && only && isMathML(only) && mathAttribute(only, 'display') === 'block'
          && blockMathParents.has(parent.tagName)) return [projectMath(only, parent, true)];
      }
      if (excluded.has(node.tagName)) {
        issue('epub-resource-omitted', `An unsupported ${node.tagName} element was omitted.`);
        return [];
      }
      const attr = (name: string) => node.attrs.find(value => value.name === name);
      const ownBreak = node.tagName === 'hr' && attr(pageBreakAttribute)?.value === 'true';
      const breaks = styledBreak(node);
      const standalone = node.tagName === 'hr' && (breaks?.hidden || attr('hidden') !== undefined);
      const hasBreak = ownBreak || !!breaks;
      const canInsertBreak = hasBreak && schema.nodes.page_break && blockMathParents.has(parent.tagName) && breakBlocks.has(node.tagName);
      if (canInsertBreak && (ownBreak || standalone)) {
        const marker = pageBreak(parent);
        marker.attrs.push(...node.attrs.filter(value => value.name === 'id' || value.name === 'name'));
        return [marker];
      }
      if (hasBreak && !canInsertBreak) issue('epub-page-break-omitted', 'An explicit page break could not be applied in the receiving schema or block position.');
      if (node.tagName === 'img') {
        const src = attr('src');
        const local = src && readImage(src.value);
        if (!src || !local) {
          issue('epub-image-omitted', 'An image had no supported packaged raster source. Its alternative text remains.');
          return [{ nodeName: '#text', value: attr('alt')?.value ?? '', parentNode: parent }];
        }
        src.value = local;
        if (attr('srcset')) issue('epub-responsive-image-omitted', 'The primary image was retained. Alternate image candidates were omitted.');
      }
      const href = node.tagName === 'a' ? attr('href') : undefined;
      if (href && !/^(?:https?:\/\/|mailto:)/i.test(href.value.trim())) {
        const id = navigation?.link(chapter, href.value.trim());
        if (id) {
          href.value = `#${id}`;
          node.attrs = node.attrs.filter(value => value.name !== 'target' && value.name !== 'data-fountain-html-href');
          node.attrs.push({ name: 'target', value: '_self' });
        } else {
          node.attrs = node.attrs.filter(value => value !== href && value.name !== 'data-fountain-html-href');
          issue('epub-package-link-omitted', 'An internal or unsupported chapter link was made inactive. Its label remains.');
        }
      }
      if (node.attrs.some(value => value.prefix === 'epub' || value.name.startsWith('epub:'))) {
        issue('epub-content-role-omitted', 'EPUB-specific content roles require separate verification.');
      }
      if (node.attrs.some(value => /^on/i.test(value.name))) {
        issue('epub-event-handler-omitted', 'Inline event handlers were removed.');
      }
      node.attrs = node.attrs.filter(value => !/^on/i.test(value.name) && value.name !== 'srcset');
      const mathKind = attr('data-fountain-math')?.value;
      // The native rendering in Fountain's own EPUB is a reader projection.
      // Reopen the exact source and semantic tree carried by the wrapper.
      if (attr('data-latex') && ((mathKind === 'inline' && schema.nodes.inline_math) || (mathKind === 'block' && schema.nodes.math_block))
        && node.childNodes.some(isMathML)) node.childNodes = node.childNodes.filter(child => !isMathML(child));
      filter(node, depth + 1, preserveWhitespace || node.tagName === 'pre');
      if (!canInsertBreak || !breaks || breaks.hidden || attr('hidden')) return [node];
      const layout = breaks.before && /^(?:p|h[1-6]|pre)$/.test(node.tagName)
        ? readParagraphLayout({ getAttribute: name => attr(name)?.value ?? null }).layout as ParagraphLayout | undefined : undefined;
      return [...(breaks.before && !layout?.pageBreakBefore ? [pageBreak(parent)] : []), node,
        ...(breaks.after ? [pageBreak(parent)] : [])];
    });
  };
  filter(body, 0, false);
  navigation?.mark(chapter, body);
  return serialize(body);
}

/** Import reflowable XHTML spine content and verified packaged images without a DOM. */
export function importEPUB(input: ArrayBuffer | Uint8Array, schema: Schema): EPUBImportResult {
  const archive = openArchive(input);
  const wrapper = children(xmlPart(archive.get('META-INF/container.xml')), CONTAINER, 'container')[0];
  const rootfiles = wrapper && children(wrapper, CONTAINER, 'rootfiles')[0];
  const packagePaths = rootfiles ? children(rootfiles, CONTAINER, 'rootfile')
    .filter(entry => entry.attrs['media-type'] === 'application/oebps-package+xml') : [];
  const packagePath = partPath('', packagePaths[0]?.attrs['full-path'] ?? '');
  if (!packagePath) throw new Error('EPUB is missing its package document.');
  archive.read(new Set([packagePath]));
  const packageNode = children(xmlPart(archive.get(packagePath)), OPF, 'package')[0];
  const manifest = packageNode && children(packageNode, OPF, 'manifest')[0];
  const spine = packageNode && children(packageNode, OPF, 'spine')[0];
  if (!packageNode || !manifest || !spine) throw new Error('EPUB package must have a manifest and spine.');
  const metadata = children(packageNode, OPF, 'metadata')[0];
  const meta = (name: string, id?: string) => metadata && children(metadata, DC, name)
    .find(element => !id || element.attrs.id === id)?.children.filter((part): part is string => typeof part === 'string')
    .join('').trim() || undefined;
  if (metadata && children(metadata, OPF, 'meta').some(element =>
    element.attrs.property === 'rendition:layout'
      && element.children.some(value => typeof value === 'string' && value.trim() === 'pre-paginated'))) {
    throw new Error('Fixed-layout EPUB requires a dedicated reader.');
  }
  const issues: EPUBImportIssue[] = [];
  const seenIssues = new Set<string>();
  const report = (code: string, message: string, sourcePart?: string) => {
    const key = JSON.stringify([code, message, sourcePart]);
    if (seenIssues.has(key)) return;
    seenIssues.add(key);
    issues.push(Object.freeze({ code, message, sourcePart }));
  };
  report('epub-reflow-projection', 'The editable document follows the linear spine. The complete stylesheets and fixed page appearance remain in the source EPUB.', packagePath);
  if (packagePaths.length > 1) report('epub-other-rendition-omitted', 'Only the first publication rendition was imported.', packagePath);
  const items = new Map<string, { path?: string; mime?: string }>();
  let contentsPath: string | undefined;
  let coverId = metadata && children(metadata, OPF, 'meta').find(el => el.attrs.name === 'cover')?.attrs.content;
  for (const item of children(manifest, OPF, 'item')) {
    const id = item.attrs.id;
    if (!id || items.has(id)) throw new Error('EPUB has an invalid or duplicate manifest id.');
    const path = partPath(packagePath, item.attrs.href ?? '');
    const mime = item.attrs['media-type'];
    items.set(id, { path, mime });
    const properties = item.attrs.properties?.split(/\s+/u);
    if (properties?.includes('cover-image')) coverId = id;
    if (path && mime === 'application/xhtml+xml' && properties?.includes('nav')) contentsPath ??= path;
  }
  const chapters: string[] = [];
  const refs = children(spine, OPF, 'itemref');
  if (refs.length > MAX_ARCHIVE_ENTRIES) throw new RangeError('EPUB exceeds the reading-order entry limit.');
  for (const ref of refs) {
    if (ref.attrs.linear === 'no') {
      report('epub-nonlinear-part-omitted', 'A non-linear spine entry remains in the original archive.', packagePath);
      continue;
    }
    if (ref.attrs.properties?.split(/\s+/).includes('rendition:layout-pre-paginated')) {
      throw new Error('Fixed-layout EPUB requires a dedicated reader.');
    }
    const item = items.get(ref.attrs.idref ?? '');
    if (!item?.path || item.mime !== 'application/xhtml+xml') {
      report('epub-chapter-omitted', 'An unreadable or non-XHTML spine entry was omitted.', packagePath);
      continue;
    }
    chapters.push(item.path);
  }
  if (!chapters.length) throw new Error('EPUB has no supported linear XHTML chapters.');
  archive.read(new Set(chapters), false, MAX_CHAPTER_BYTES);
  // A file can be referenced more than once. Count each placement before parsing any chapters.
  let readingBytes = 0;
  for (const chapter of chapters) {
    const bytes = archive.get(chapter);
    if (!bytes) throw new Error('A linear EPUB chapter is missing from the archive.');
    readingBytes += bytes.length;
    if (readingBytes > MAX_EXPANDED_BYTES) throw new RangeError('EPUB exceeds the expanded reading-order limit.');
  }
  const supportsFootnotes = schema.nodes.footnote_reference && schema.nodes.footnote_definition;
  const noteIds = new Set<string>();
  const chapterNumbers = new Map<string, number>();
  if (supportsFootnotes) for (const [index, chapter] of chapters.entries()) {
    if (chapterNumbers.has(chapter)) { chapterNumbers.set(chapter, 0); continue; }
    chapterNumbers.set(chapter, index + 1);
    const raw = decoder.decode(archive.get(chapter)!);
    const body = /data-fountain-footnote-(?:definition|reference)/iu.test(raw) ? chapterBody(raw) : undefined;
    if (body) reserveEPUBFootnoteIds(body, noteIds);
  }
  const readBody = (chapter: string) => {
    const raw = decoder.decode(archive.get(chapter)!);
    const body = chapterBody(raw);
    if (body && supportsFootnotes) {
      restoreEPUBFootnotes(body);
      const chapterNumber = chapterNumbers.get(chapter);
      if (chapterNumber && /\b(?:noteref|footnote)\b/u.test(raw)) {
        let next = 1;
        const importedNotes = importChapterFootnotes(body, chapter, () => {
          let id: string;
          do { id = `epub-note-${chapterNumber}-${next++}`; } while (noteIds.has(id));
          return id;
        }, partPath);
        if (importedNotes) report('epub-footnotes-numbered-by-reference',
          'Imported EPUB footnotes use numbering in order of first reference. The original marker text remains in the source EPUB.', chapter);
      }
    }
    return body;
  };
  const supportsNavigation = schema.nodes.html_anchor && schema.marks.link;
  const legacyNCX = !contentsPath && !!spine.attrs.toc;
  if (legacyNCX) {
    const ncx = items.get(spine.attrs.toc!);
    if (ncx?.mime === 'application/x-dtbncx+xml') contentsPath = ncx.path;
    if (!contentsPath) report('epub-contents-omitted', 'The EPUB spine did not identify a readable NCX contents file.', packagePath);
  }
  let authoredContents: ReturnType<typeof readSourceContents>;
  if (contentsPath) {
    if (supportsNavigation) {
      try {
        archive.read(new Set([contentsPath]), false, MAX_CHAPTER_BYTES);
        const bytes = archive.get(contentsPath);
        if (legacyNCX) authoredContents = readNCXContents(xmlPart(bytes, true));
        else {
          const body = bytes && bytes.length <= MAX_CHAPTER_BYTES ? chapterBody(decoder.decode(bytes)) : undefined;
          if (body) authoredContents = readSourceContents(body);
        }
      } catch { /* Keep the readable spine when the optional contents are malformed or oversized. */ }
    }
    if (!authoredContents?.entries.length) report('epub-contents-omitted', 'The authored EPUB contents could not be imported.', contentsPath);
    else if (authoredContents.omitted) report('epub-contents-entry-omitted', 'An invalid contents entry was omitted.', contentsPath);
  }
  const navigation = supportsNavigation
    ? collectEPUBNavigation(chapters, readBody, partPath, contentsPath && authoredContents ? { path: contentsPath, hrefs: authoredContents.hrefs } : undefined)
    : undefined;
  const images = new Map([...items.values()].filter(item => item.path && /^image\/(png|jpeg|gif|webp)$/.test(item.mime ?? ''))
    .map(item => [item.path!, item.mime!]));
  const stylesheetPaths = new Set([...items.values()]
    .flatMap(item => item.path && item.mime === 'text/css' ? [item.path] : []));
  const assetKeys = new Map<string, string | undefined>();
  const assets = new Map<string, { source: string; byteLength: number }>();
  const loadAsset = (path: string) => {
    const bytes = archive.get(path);
    if (!bytes) return;
    const mime = rasterType(bytes);
    if (mime && mime === images.get(path)) return { source: rasterDataURL(bytes, mime), byteLength: bytes.length };
  };
  let projectedImageBytes = 0;
  const restoreImages = (node: Node): Node => {
    const content = node.content.map(restoreImages);
    const result = content.some((child, index) => child !== node.content[index]) ? node.copy(content) : node;
    const asset = (node.type.name === 'image_super' || node.type.name === 'inline_image')
      && typeof node.attrs.src === 'string' && assets.get(node.attrs.src);
    if (!asset) return result;
    projectedImageBytes += asset.byteLength;
    if (projectedImageBytes > MAX_EXPANDED_BYTES) throw new RangeError('EPUB exceeds the 24 MiB placed-image limit.');
    return result.withAttrs({ ...result.attrs, src: asset.source });
  };
  const projectedChapters: { path: string; nodes: readonly Node[]; metadata: ReturnType<typeof chapterMetadata> }[] = [];
  for (const chapter of chapters) {
    const body = readBody(chapter);
    const html = prepareChapter(body, schema, sources => {
      const paths = new Map<string, string>();
      const wanted = new Set<string>();
      for (const source of sources) {
        const path = partPath(chapter, source);
        if (!path || !images.has(path)) continue;
        paths.set(source, path);
        if (!assetKeys.has(path)) wanted.add(path);
      }
      if (wanted.size) archive.read(wanted);
      for (const path of wanted) {
        const asset = loadAsset(path);
        const key = asset ? `https://epub.invalid/asset/${assets.size}` : undefined;
        assetKeys.set(path, key);
        if (asset && key) assets.set(key, asset);
      }
      return source => {
        const path = paths.get(source);
        return path === undefined ? undefined : assetKeys.get(path);
      };
    }, href => {
      const path = partPath(chapter, href);
      if (!path || !stylesheetPaths.has(path)) return;
      try {
        archive.read(new Set([path]), false, epubStylesheetLimit);
        const source = archive.get(path);
        if (source && source.length <= epubStylesheetLimit) return decoder.decode(source);
      } catch { /* Optional or unreadable styling must not prevent editable import. */ }
    }, (code, message) => report(code, message, chapter), chapter, navigation);
    const parsed = ServerHTMLImporter.parseFragmentWithReport(html, schema, { maxInputBytes: 2 * MAX_CHAPTER_BYTES });
    for (const issue of parsed.issues) report(issue.code, issue.message, chapter);
    projectedChapters.push({ path: chapter, nodes: parsed.nodes.map(restoreImages), metadata: chapterMetadata(body) });
  }
  const projected = navigation?.retainResolved(projectedChapters, chapter => (code, message) => report(code, message, chapter)) ?? projectedChapters;
  const editableEmpty = () => [schema.node('paragraph', {}, [schema.text('')])];
  const blocks = schema.nodes[chapterNode]
    ? projected.map(section => schema.node(chapterNode, section.metadata, section.nodes.length ? section.nodes : editableEmpty()))
    : projected.flatMap(chapter => chapter.nodes);
  const epubContents = navigation && contentsPath && authoredContents?.entries.length
    ? bindEPUBContents(authoredContents, href => navigation.contentsTarget(contentsPath!, href),
      () => report('epub-contents-target-omitted', 'A contents destination could not be imported. The label was retained.', contentsPath))
    : undefined;
  const document = schema.topNodeType.create(epubContents ? { epubContents } : {}, blocks.length ? blocks : editableEmpty());
  schema.validate(document);
  const creator = meta('creator');
  const description = meta('description');
  let coverImage: string | undefined;
  if (coverId) {
    const path = items.get(coverId)?.path;
    if (path && images.has(path)) {
      try {
        const key = assetKeys.get(path);
        if (key) coverImage = assets.get(key)?.source;
        else {
          archive.read(new Set([path]));
          coverImage = loadAsset(path)?.source;
        }
      } catch { /* The optional cover must not prevent reopening the chapters. */ }
    }
    if (!coverImage) report('epub-cover-omitted', 'The declared cover could not be imported. Its image remains in the original EPUB.', packagePath);
  }
  return Object.freeze({
    ...(coverImage && { coverImage }),
    document, metadata: Object.freeze({ title: meta('title'), language: meta('language'), identifier: meta('identifier', packageNode.attrs['unique-identifier']),
      ...(creator && { creator }), ...(description && { description }) }),
    packagePath, chapters: Object.freeze(chapters), issues: Object.freeze(issues),
  });
}
