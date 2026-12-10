import type { Node, Schema } from '../core/schema';
import { isHTMLDocumentEnvelope, type HTMLDocumentEnvelope } from '../core/html-document-envelope';
import { HTMLExporter, renderHTMLSourceFragment } from '../core/exporters/html-exporter';
import { readDocumentPageSettings } from '../core/page-settings';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { ServerHTMLImporter, type ServerHTMLImporterOptions, type ServerHTMLImportResult, type ServerHTMLFragmentImportResult } from './server';
import type { MarkdownImportOptions } from '../core/importers/markdown-importer';
import { unfinishedHTMLTail } from './eof';

const generatedEnvelopeAttribute = 'data-fountain-generated-html-envelope';

function sourceEOF(schema: Schema, tail: string): Node | undefined {
  const type = schema.nodes.html_source_eof;
  if (!type) return undefined;
  const node = type.create({}, [schema.text(tail)]);
  schema.validate(node);
  return node;
}

function sourceEmptyBody(schema: Schema): readonly Node[] | undefined {
  const type = schema.nodes.html_source_empty_body;
  if (!type) return undefined;
  const node = type.create({}, [schema.text('')]);
  schema.validate(node);
  return [node];
}

function isSoleEmptySourceBody(document: Node): boolean {
  if (document.childCount !== 1) return false;
  const node = document.child(0);
  return node.type.name === 'html_source_empty_body' && !node.marks.length && !Object.keys(node.attrs).length
    && node.content.every(child => child.isText && child.text === '' && !child.marks.length && !Object.keys(child.attrs).length);
}

function compactProjectedText(node: Node): Node {
  if (!node.childCount) return node;
  const content: Node[] = [];
  for (const child of node.content) {
    const previous = content.at(-1);
    if (child.text && previous?.text && child.type === previous.type
      && !Object.keys(child.attrs).length && !Object.keys(previous.attrs).length
      && child.marks.length === previous.marks.length && child.marks.every((mark, index) => mark.eq(previous.marks[index]))) {
      content[content.length - 1] = previous.withText(previous.text + child.text);
    } else content.push(compactProjectedText(child));
  }
  if (content.length === node.childCount && content.every((child, index) => child === node.content[index])) return node;
  const compacted = node.copy(content);
  try {
    node.type.schema.validate(compacted);
    return compacted;
  } catch {
    // A host can require a specific text shape even within a valid HTML projection.
    return node;
  }
}

/** Whole-document Markdown HTML projection retaining a leading declaration.
 * Existing fallback/protected-node rules still apply. Exact source spelling is
 * owned by parseWithSource; this callback carries bounded root-envelope data.
 */
export function createHTMLSourceMarkdownAdapter(options?: ServerHTMLImporterOptions,
  onReport?: (report: ServerHTMLFragmentImportResult) => void): NonNullable<MarkdownImportOptions['parseHTMLDocument']> {
  const importer = new ServerHTMLImporter(options);
  return (segments, schema, context) => {
    const last = segments.at(-1);
    if (schema.nodes.html_source_eof && last?.kind === 'html'
      && encodeURIComponent(last.html).replace(/%[0-9a-f]{2}/giu, 'x').length > importer.options.maxInputBytes) {
      throw new RangeError('Unfinished HTML source exceeds the configured input byte limit.');
    }
    const eof = schema.nodes.html_source_eof && last?.kind === 'html' ? unfinishedHTMLTail(last.html) : undefined;
    const projected = eof ? [...segments.slice(0, -1), ...(eof.prefix ? [{ kind: 'html' as const, html: eof.prefix }] : [])] : segments;
    const tailBytes = eof ? encodeURIComponent(eof.tail).replace(/%[0-9a-f]{2}/giu, 'x').length + 1 : 0;
    if (tailBytes >= importer.options.maxInputBytes) throw new RangeError('Unfinished HTML source exceeds the configured input byte limit.');
    const prefixImporter = eof ? new ServerHTMLImporter({ ...importer.options, maxInputBytes: importer.options.maxInputBytes - tailBytes }) : importer;
    const prefix = projected.length ? prefixImporter.parseTextBlockFlowWithReport(projected, schema, context) : { nodes: [], issues: [] };
    const retained = eof ? sourceEOF(schema, eof.tail) : undefined;
    // The projector has already checked every protected Markdown source slot.
    // Adjacent equal text runs now share the boundary that HTML reimport uses.
    const nodes = prefix.nodes.map(compactProjectedText);
    if (retained) nodes.push(retained);
    const report = Object.freeze({ ...prefix, nodes: Object.freeze(nodes) });
    onReport?.(report);
    const first = segments[0];
    if (first?.kind !== 'html') return report.nodes;
    const parsed = parse(first.html, { scriptingEnabled: false, sourceCodeLocationInfo: true });
    const declaration = parsed.childNodes.find(node => node.nodeName === '#documentType') as DefaultTreeAdapterMap['documentType'] | undefined;
    const location = declaration?.sourceCodeLocation;
    if (!location || first.html.slice(0, location.startOffset).trim()) return report.nodes;
    const envelope: HTMLDocumentEnvelope = { version: 1,
      doctype: first.html.slice(location.startOffset, location.endOffset), mode: parsed.mode };
    if (!isHTMLDocumentEnvelope(envelope)) throw new RangeError('Markdown source doctype exceeds the bounded envelope contract.');
    return { nodes: report.nodes.length ? report.nodes : sourceEmptyBody(schema) ?? report.nodes, attributes: { htmlSourceEnvelope: envelope } };
  };
}

/** Import a complete HTML source document with bounded doctype/mode DATA.
 * Head contents, shell attributes and original layout still follow the ordinary
 * import report. No DOM, fetching, execution or compatibility-mode activation.
 */
export function importHTMLSourceDocument(html: string, schema: Schema, options?: ServerHTMLImporterOptions): ServerHTMLImportResult {
  const imported = new ServerHTMLImporter(options).parseWithReport(html, schema);
  // Safe reader files already carry the original source-envelope data.
  const existing = imported.document.attrs.htmlSourceEnvelope;
  const retainedEnvelope = isHTMLDocumentEnvelope(existing) ? existing : undefined;
  if (retainedEnvelope && !schema.nodes.html_source_eof) return imported;
  let unfinished = false;
  const parsed = parse(html, { scriptingEnabled: false, sourceCodeLocationInfo: true,
    onParseError: error => { if (error.code === 'eof-in-tag') unfinished = true; } });
  const eof = schema.nodes.html_source_eof ? unfinishedHTMLTail(html) : undefined;
  if (schema.nodes.html_source_eof && unfinished && !eof) {
    throw new Error('Unfinished HTML source could not be retained within its lexical capture limits; no source document was returned.');
  }
  if (retainedEnvelope && !eof) return imported;
  const declaration = parsed.childNodes.find(node => node.nodeName === '#documentType') as DefaultTreeAdapterMap['documentType'] | undefined;
  const location = declaration?.sourceCodeLocation;
  const htmlElement = parsed.childNodes.find(node => 'tagName' in node && node.tagName === 'html') as DefaultTreeAdapterMap['element'];
  const body = htmlElement.childNodes.find(node => 'tagName' in node && node.tagName === 'body') as DefaultTreeAdapterMap['element'];
  // A shell generated for a document without source metadata is only a wrapper.
  // Keep a changed declaration or separately retained authored metadata.
  const generated = parsed.mode === 'no-quirks' && declaration?.name === 'html' && !declaration.publicId && !declaration.systemId
    && body.attrs.some(attr => attr.name === generatedEnvelopeAttribute && attr.value === 'v1');
  const envelope: HTMLDocumentEnvelope | undefined = retainedEnvelope ?? (generated ? undefined : { version: 1,
    doctype: location ? html.slice(location.startOffset, location.endOffset) : null, mode: parsed.mode });
  if (envelope && !isHTMLDocumentEnvelope(envelope)) throw new RangeError('HTML source doctype exceeds the bounded envelope contract.');
  const empty = !body.childNodes.length ? sourceEmptyBody(schema) : undefined;
  const retained = eof ? sourceEOF(schema, eof.tail) : undefined;
  const content = retained ? [...(body.childNodes.length ? imported.document.content : []), retained] : empty;
  const model = content ? imported.document.copy(content) : imported.document;
  const document = envelope ? model.withAttrs({ ...model.attrs, htmlSourceEnvelope: envelope }) : model;
  schema.validate(document);
  return Object.freeze({ ...imported, document });
}

function sourceDoctype(value: unknown): string {
  if (!isHTMLDocumentEnvelope(value)) throw new Error('Invalid HTML source envelope data.');
  const source = value.doctype ?? '';
  const parsed = parse(source, { scriptingEnabled: false, sourceCodeLocationInfo: true });
  const declaration = parsed.childNodes.find(node => node.nodeName === '#documentType') as DefaultTreeAdapterMap['documentType'] | undefined;
  const location = declaration?.sourceCodeLocation;
  if (parsed.mode !== value.mode || (value.doctype !== null
    && (!location || location.startOffset !== 0 || location.endOffset !== source.length))) {
    throw new Error('Source declaration or compatibility mode differs from the stored envelope.');
  }
  return source;
}

export interface HTMLSourceIssue {
  readonly code: 'limit' | 'unrepresentable-source' | 'source-reopen-mismatch' | 'invalid-source' | 'model-canonicalization';
  readonly message: string;
  readonly path?: readonly number[];
}

export type HTMLSourceResult =
  | { readonly ok: true; readonly sourceHTML: string; readonly sanitized: false; readonly modelRoundTrip: 'equal-except-source-tokens' | 'different'; readonly issues: readonly HTMLSourceIssue[] }
  | { readonly ok: false; readonly issues: readonly HTMLSourceIssue[] };

const types = new Set(['html_inert_inline', 'html_inert_block', 'html_inert_raw_text', 'html_inert_anchor']);
const invalidUnicode = (value: string) => /\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
const escape = (value: string) => value.replace(/[&<>"'\r]/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[char]!);

type HTMLNode = DefaultTreeAdapterMap['node'];
function bodyTree(html: string): DefaultTreeAdapterMap['element'] {
  const document = parse(html, { scriptingEnabled: false });
  const htmlElement = document.childNodes.find(node => 'tagName' in node && node.tagName === 'html') as DefaultTreeAdapterMap['element'];
  return htmlElement.childNodes.find(node => 'tagName' in node && node.tagName === 'body') as DefaultTreeAdapterMap['element'];
}
function projectCarriers(node: HTMLNode): void {
  if ('tagName' in node) {
    const get = (name: string) => node.attrs.find(attr => attr.name === name)?.value;
    if (['inline', 'block', 'raw-text', 'anchor'].some(kind => get(`data-fountain-inert-${kind}`) === 'v1')) {
      const data = JSON.parse(get('data-fountain-inert-data') ?? 'null');
      const body = node.childNodes.find(child => 'attrs' in child && child.attrs.some(attr => attr.name === 'data-fountain-inert-content' && attr.value === 'true'));
      if (!data || !body || !('childNodes' in body)) throw new Error('Invalid source carrier in canonical HTML.');
      node.tagName = node.nodeName = data.tag;
      node.attrs = Object.entries(data.attributes).map(([name, value]) => ({ name: name.toLowerCase(), value: String(value) }));
      node.childNodes = body.childNodes;
      node.childNodes.forEach(child => { child.parentNode = node; });
    }
  }
  if ('childNodes' in node) node.childNodes.forEach(projectCarriers);
}
function htmlMeaning(node: HTMLNode): unknown {
  if (node.nodeName === '#text') return ['text', (node as DefaultTreeAdapterMap['textNode']).value];
  if (node.nodeName === '#comment') return ['comment', (node as DefaultTreeAdapterMap['commentNode']).data];
  return ['tagName' in node ? node.tagName : node.nodeName,
    'attrs' in node ? node.attrs.map(attr => [attr.namespace ?? '', attr.prefix ?? '', attr.name, attr.value]).sort() : [],
    'childNodes' in node ? node.childNodes.map(htmlMeaning) : []];
}

/** Reconstruct retained HTML as UNSANITIZED SOURCE DATA, never a reader view.
 * Event attributes, custom elements and script/style source may be present.
 * Use HTMLExporter for safe carriers. This function performs no execution or IO.
 * Canonical source spelling may change; use Markdown source snapshots for exact
 * untouched spelling. Refusal returns no partial source that looks successful.
 */
export function exportHTMLSource(document: Node, options: { readonly document?: boolean; readonly omitMarkdownCaretHosts?: boolean } = {}): HTMLSourceResult {
  if (document.type !== document.type.schema.topNodeType) return { ok: false, issues: [{ code: 'invalid-source', message: 'Choose a complete Fountain document for source export.' }] };
  const issues: HTMLSourceIssue[] = [];
  const opaque = new WeakSet<Node>();
  let eofNode: Node | undefined;
  let nodes = 0, characters = 0;
  const scan = (node: Node, path: readonly number[]): boolean => {
    if (++nodes > 20_000 || path.length > 64) throw new Error('Source export limit: 20,000 nodes and depth 64.');
    let invalidText = invalidUnicode(node.text ?? '');
    const attributesJSON = JSON.stringify(node.attrs, (_key, value) => {
      if (typeof value === 'string' && invalidUnicode(value)) invalidText = true;
      return value;
    });
    characters += (node.text?.length ?? 0) + attributesJSON.length;
    if (characters > 1_048_576) throw new Error('Source export limit: 1 MiB of text and attributes.');
    if (invalidText) {
      issues.push({ code: 'unrepresentable-source', path, message: 'Portable HTML cannot preserve NUL or isolated UTF-16 surrogates; retain the Fountain document instead.' });
    }
    if (node.type.name === 'html_source_eof') {
      const tail = unfinishedHTMLTail(node.textContent);
      if (eofNode || path.length !== 1 || path[0] !== document.childCount - 1 || !tail || tail.prefix
        || node.marks.length || Object.keys(node.attrs).length || node.content.some(child => !child.isText || child.marks.length || Object.keys(child.attrs).length)) {
        issues.push({ code: 'unrepresentable-source', path, message: 'An EOF source block must contain one unfinished tag and remain the final root block. Reimport completed/changed syntax or move following content before it.' });
      }
      eofNode = node;
    }
    let retained = types.has(node.type.name) || node.type.name === 'html_source_eof';
    for (let index = 0; index < node.childCount; index++) retained = scan(node.child(index), [...path, index]) || retained;
    if (retained) opaque.add(node);
    return retained;
  };
  try { scan(document, []); } catch (error) {
    return { ok: false, issues: [{ code: 'limit', message: String(error instanceof Error ? error.message : error) }] };
  }
  if (issues.length) return { ok: false, issues };
  try {
    const emptyBody = isSoleEmptySourceBody(document);
    const fragment = renderHTMLSourceFragment(document, {
      omitMarkdownCaretHosts: options.omitMarkdownCaretHosts,
      opaque: node => opaque.has(node) || types.has(node.type.name),
      render: (node, path, children) => {
        if (node.type.name === 'html_source_eof') return node.textContent;
        if (emptyBody && path.length === 1 && node.type.name === 'html_source_empty_body') return '';
        if (node.type.name === 'html_source_empty_body') {
          if (node.marks.length || Object.keys(node.attrs).length) throw new Error('Source-empty editing block has unsupported metadata; convert it to an explicit paragraph first.');
          return `<p>${children()}</p>`;
        }
        if (!types.has(node.type.name)) return undefined;
        const tag = String(node.attrs.tag);
        const raw = node.type.name === 'html_inert_raw_text';
        if (!/^[a-z][a-z0-9.-]{0,63}$/u.test(tag) || raw && !['script', 'style', 'textarea'].includes(tag)) throw new Error('Invalid retained source tag.');
        const attributes = node.attrs.attributes;
        if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) throw new Error('Invalid retained source attributes.');
        const entries = Object.entries(attributes);
        if (entries.length > 64 || entries.some(([name, value]) => !/^[a-z_:][a-z0-9:._-]*$/u.test(name) || typeof value !== 'string' || value.length > 8_192)) throw new Error('Invalid retained source attributes.');
        const opening = `<${tag}${entries.map(([name, value]) => ` ${name}="${escape(String(value))}"`).join('')}>`;
        let body: string;
        if (raw && tag !== 'textarea') {
          body = node.textContent;
          if (body.includes('\r')) issues.push({ code: 'unrepresentable-source', path, message: 'HTML normalizes carriage returns inside script/style source; no exact source/model round trip is possible.' });
          if (new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])`, 'iu').test(body)) issues.push({ code: 'unrepresentable-source', path, message: 'A closing raw-text tag in the edited body can escape its source element. No source was returned.' });
        } else if (raw) {
          body = escape(node.textContent);
          if (body.startsWith('\n')) body = '\n' + body;
        } else body = children();
        return opening + body + `</${tag}>`;
      },
    });
    // A standalone leading script/style is parsed into the document head unless
    // body context is explicit. Validate the actual downloadable document.
    const settings = readDocumentPageSettings(document);
    const pageAttribute = settings ? ` data-fountain-page-settings="${escape(JSON.stringify(settings))}"` : '';
    const authoredEnvelope = document.attrs.htmlSourceEnvelope;
    const declaration = authoredEnvelope === undefined ? '<!doctype html>' : sourceDoctype(authoredEnvelope);
    const bodyAttributes = pageAttribute + (authoredEnvelope === undefined ? ` ${generatedEnvelopeAttribute}="v1"` : '');
    if (options.document === false && document.attrs.htmlSourceEnvelope !== undefined) {
      return { ok: false, issues: [{ code: 'unrepresentable-source', message: 'Source document-envelope data requires complete-document export; a body fragment cannot retain its declaration or compatibility mode.' }] };
    }
    const complete = `${declaration}<html><head><meta charset="utf-8"></head><body${bodyAttributes}>${fragment}${eofNode ? '' : '</body></html>'}`;
    if (complete.length > 4_194_304) return { ok: false, issues: [{ code: 'limit', message: 'Source export exceeds 4 MiB.' }] };
    if (issues.length) return { ok: false, issues };
    // The ordinary exporter surrounds block documents with formatting LF. Our
    // source envelope owns no added whitespace: compare its fragment in the same
    // explicit body context, without removing authored text or empty nodes.
    const intended = bodyTree(`${declaration}<html><head></head><body${bodyAttributes}>${HTMLExporter.export(document, { document: false, omitMarkdownCaretHosts: options.omitMarkdownCaretHosts })}</body></html>`);
    projectCarriers(intended);
    if (eofNode) {
      const carrier = intended.childNodes.at(-1);
      const text = (node: HTMLNode): string => node.nodeName === '#text' ? (node as DefaultTreeAdapterMap['textNode']).value
        : 'childNodes' in node ? node.childNodes.map(text).join('') : '';
      if (!carrier || !('tagName' in carrier) || carrier.tagName !== 'pre' || carrier.attrs.length !== 1
        || carrier.attrs[0].name !== 'data-fountain-source-eof' || carrier.attrs[0].value !== 'v1'
        || carrier.childNodes.length !== 1 || !('tagName' in carrier.childNodes[0]) || carrier.childNodes[0].tagName !== 'code'
        || carrier.childNodes[0].attrs.length || text(carrier.childNodes[0]) !== eofNode.textContent
        || !complete.endsWith(eofNode.textContent)) throw new Error('EOF source carrier or final output boundary does not match retained source.');
      intended.childNodes.pop();
    }
    if (emptyBody) {
      const carrier = intended.childNodes[0];
      if (intended.childNodes.length !== 1 || !carrier || !('tagName' in carrier) || carrier.tagName !== 'p'
        || carrier.childNodes.length || !carrier.attrs.some(attr => attr.name === 'data-fountain-source-empty-body' && attr.value === 'v1')
        || carrier.attrs.some(attr => !['data-fountain-source-empty-body', 'data-fountain-empty-text'].includes(attr.name))) {
        throw new Error('Source-empty editing block does not match its empty canonical carrier.');
      }
      intended.childNodes = [];
    }
    const stripEmptyBodyCarrier = (node: HTMLNode): void => {
      if (!('childNodes' in node)) return;
      node.childNodes.forEach(child => {
        if ('tagName' in child && child.tagName === 'p' && child.attrs.some(attr => attr.name === 'data-fountain-source-empty-body' && attr.value === 'v1')) {
          child.attrs = child.attrs.filter(attr => !['data-fountain-source-empty-body', 'data-fountain-empty-text'].includes(attr.name));
        }
        stripEmptyBodyCarrier(child);
      });
    };
    stripEmptyBodyCarrier(intended);
    if (JSON.stringify(htmlMeaning(bodyTree(complete))) !== JSON.stringify(htmlMeaning(intended))) {
      return { ok: false, issues: [{ code: 'source-reopen-mismatch', message: 'Reconstructed HTML changes source content or structure when parsed. No source was returned.' }] };
    }
    const reopened = importHTMLSourceDocument(complete, document.type.schema).document;
    // Lexical tokens describe the earlier input, not edited canonical source.
    // Report other model differences separately from HTML structure/content.
    const comparable = (node: Node): unknown => ({
      type: node.type.name,
      attrs: Object.fromEntries(Object.entries(node.attrs).filter(([key]) => !(types.has(node.type.name) && key === 'tokens'))),
      ...(node.isText ? { text: node.text } : {}),
      marks: node.marks.map(mark => mark.toJSON()),
      content: node.content.map(comparable),
    });
    const modelEqual = JSON.stringify(comparable(reopened)) === JSON.stringify(comparable(document));
    if (!modelEqual) issues.push({ code: 'model-canonicalization', message: 'HTML reimport differs from the Fountain model beyond old source tokens. Keep Fountain JSON for exact native document retention.' });
    return { ok: true, sourceHTML: options.document === false ? fragment : complete, sanitized: false,
      modelRoundTrip: modelEqual ? 'equal-except-source-tokens' : 'different', issues };
  } catch (error) {
    return { ok: false, issues: [{ code: 'invalid-source', message: error instanceof Error ? error.message : String(error) }] };
  }
}
