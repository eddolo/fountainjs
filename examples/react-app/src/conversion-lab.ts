import { exportBpmnSource } from 'fountainjs-editor/diagrams';
import { BarChartExtension } from 'fountainjs-editor/charts';
import type { CommentThread } from 'fountainjs-editor/comments';
import katex from 'katex';
import { HTMLAnchorExtension, HTMLCommentExtension, HTMLContainerExtension, HTMLFlowExtension, HTMLExporter, MarkdownExporter, MarkdownImporter, Schema, StarterKit, composeExtensions, createKaTeXRenderer, createMathExtension, type Node, type MarkdownExportOptions, type MarkdownSourceSnapshot } from 'fountainjs-editor';
import { PagesExtension } from 'fountainjs-editor/pages';
import { ServerHTMLImporter } from 'fountainjs-editor/html/server';
import { createHTMLSourceEmptyBodyExtension, createHTMLSourceEOFExtension, createInertHTMLAnchorExtension, createInertHTMLBlockExtension, createInertHTMLInlineExtension, createInertHTMLRawTextExtension } from 'fountainjs-editor/html/inert';
import { createHTMLSourceMarkdownAdapter } from 'fountainjs-editor/html/source';
import { chartWorkbookWarnings, worksheetTarget, type WorksheetReview, type WorksheetTarget } from './chart-workbook-review';
import { exportDOCX, importDOCX, type DOCXChartWorkbook, type DOCXPackagePart } from 'fountainjs-editor/docx';
import { EPUBChapterExtension, exportEPUB, importEPUB, type EPUBExportOptions, type EPUBImportResult } from 'fountainjs-editor/epub';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { createTrackedChangesExtension, findTrackedSuggestions } from 'fountainjs-editor/tracked-changes';
import { compileTeXForDOCX } from './mathjax-docx';
import { renderLabHTMLMath } from './conversion-html-math';

export type LabExportFormat = 'markdown' | 'html' | 'docx' | 'json' | 'bpmn' | 'epub' | 'odt';
export type LabFormat = LabExportFormat;
export const isLabArchive = (format: LabFormat) => format === 'docx' || format === 'epub' || format === 'odt';
export const labFileLimit = (format: LabFormat) => (isLabArchive(format) ? 4 : 1) * 1024 * 1024;
export const labFileLimitMessage = 'Lab limit: 1 MiB per text/JSON file; 4 MiB per DOCX, EPUB or ODT archive.';
export type LabIssue = { code: string; message: string; type?: string; path?: readonly number[]; sourcePart?: string };
/** Source package paths follow the same explicit opt-in for every report section.
 * Warning messages may still contain source fragments; this is not anonymization.
 */
export function labReportIssues(issues: readonly LabIssue[], includeSourcePaths: boolean): LabIssue[] {
  return issues.map(({ sourcePart, ...issue }) => includeSourcePaths && sourcePart !== undefined ? { ...issue, sourcePart } : issue);
}
export const labPolicy = 'starter-kit-pages-v2; markdown-inert-html; bounded-html-docx; json-depth64-nodes20000';
export type LabImportOptions = {
  readonly preserveHTMLStructure?: boolean;
  readonly epubNavigation?: boolean;
  readonly commonMarkText?: boolean;
  readonly retainBlockedAutolinks?: boolean;
  readonly commonMarkSourceReview?: boolean;
};
/** Each imported file owns its schema/policy for editing, export and reopening.
 * Changing the next-import controls must never reinterpret an existing draft.
 */
export function createLabContext(options: LabImportOptions = {}) {
  const commonMarkSourceReview = options.commonMarkSourceReview === true;
  const preserveHTMLStructure = commonMarkSourceReview || options.preserveHTMLStructure === true;
  const settings = Object.freeze({
    preserveHTMLStructure,
    epubNavigation: options.epubNavigation === true,
    commonMarkText: commonMarkSourceReview || options.commonMarkText === true,
    retainBlockedAutolinks: commonMarkSourceReview || preserveHTMLStructure && options.retainBlockedAutolinks === true,
    commonMarkSourceReview,
  });
  const review = createTrackedChangesExtension({ enabled: false, user: { id: 'conversion-lab-reviewer', name: 'Local reviewer' } });
  const kit = composeExtensions([...StarterKit.extensions, PagesExtension, BarChartExtension, review, createMathExtension({
    renderer: createKaTeXRenderer(katex, { maxExpand: 1000, maxSize: 20 }),
  }), ...(settings.preserveHTMLStructure ? [HTMLContainerExtension, HTMLCommentExtension, HTMLFlowExtension] : []),
  ...(settings.preserveHTMLStructure || settings.epubNavigation ? [HTMLAnchorExtension] : []),
  ...(settings.epubNavigation ? [EPUBChapterExtension] : []),
  ...(settings.retainBlockedAutolinks ? [createInertHTMLAnchorExtension()] : []),
  ...(commonMarkSourceReview ? [createHTMLSourceEmptyBodyExtension(), createHTMLSourceEOFExtension(), createInertHTMLInlineExtension({ captureUnknown: true }),
    createInertHTMLBlockExtension({ captureUnknown: true }),
    createInertHTMLRawTextExtension({ tags: ['script', 'style', 'textarea'] })] : [])]);
  const policy = (settings.preserveHTMLStructure ? 'starter-kit-pages-html-structure-v1; markdown-document-html; bounded-html-docx; json-depth64-nodes20000' : labPolicy)
    + '; table-backed-bar-charts-v1'
    + (settings.epubNavigation ? '; epub-chapters-and-navigation' : '')
    + (settings.retainBlockedAutolinks ? '; blocked-autolinks-inert' : '')
    + (commonMarkSourceReview ? '; markdown-source-review-v3' : '');
  return Object.freeze({ options: settings, kit, schema: new Schema(kit.schema),
    policy: settings.commonMarkText ? policy + '; markdown-body-delimiters; bare-addresses-literal' : policy });
}
export type LabContext = ReturnType<typeof createLabContext>;
export const defaultLabContext = createLabContext();
export const labKit = defaultLabContext.kit;
export const labSchema = defaultLabContext.schema;
export function labImages(document: Node) {
  const images: { source: string; alt: string; embedded: boolean }[] = [];
  const visit = (node: Node) => {
    if (node.type.name === 'image' || node.type.name === 'image_super' || node.type.name === 'inline_image') {
      const source = String(node.attrs.src ?? '');
      images.push({ source, alt: String(node.attrs.alt ?? ''), embedded: /^data:image\/(png|jpeg|gif|webp);base64,/i.test(source) });
    }
    node.content.forEach(visit);
  };
  visit(document); return images;
}
export function sameLabDocument(left: Node, right: Node): boolean {
  const canonical = (value: any): any => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  return JSON.stringify(canonical(left.toJSON())) === JSON.stringify(canonical(right.toJSON()));
}
export function detectLabFormat(name: string): LabFormat {
  const extension = name.toLowerCase().split('.').pop();
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'html' || extension === 'htm') return 'html';
  if (extension === 'docx') return 'docx';
  if (extension === 'epub') return 'epub';
  if (extension === 'odt') return 'odt';
  if (extension === 'bpmn') return 'bpmn';
  if (extension === 'json') return 'json';
  throw new Error('Not supported. Choose Markdown, HTML, DOCX, EPUB, ODT, BPMN or Fountain document JSON.');
}
function boundedJSON(text: string) {
  const value = JSON.parse(text);
  let count = 0;
  const visit = (item: unknown, depth: number) => {
    if (++count > 20000 || depth > 64) throw new Error('JSON exceeds this lab’s depth or entry limit.');
    if (item && typeof item === 'object') Object.values(item).forEach(child => visit(child, depth + 1));
  };
  visit(value, 0);
  return value;
}
export function importLab(bytes: Uint8Array, format: LabFormat, context: LabContext = defaultLabContext): {
  worksheetTargets?: Map<string, WorksheetTarget>;
  document: Node; issues: LabIssue[]; source?: MarkdownSourceSnapshot; markdownBOM?: boolean; packageParts?: readonly DOCXPackagePart[]; chartWorkbooks?: readonly DOCXChartWorkbook[];
  epubMetadata?: EPUBImportResult['metadata'] & Pick<EPUBImportResult, 'coverImage'>;
  comments?: readonly CommentThread[];
} {
  const labSchema = context.schema;
  if (bytes.byteLength > labFileLimit(format)) throw new Error(labFileLimitMessage);
  if (format === 'odt') {
    const result = importODT(bytes, labSchema);
    return { document: result.document, issues: [...result.issues], comments: result.comments };
  }
  if (format === 'epub') {
    const result = importEPUB(bytes, labSchema);
    return { document: result.document, issues: [...result.issues], epubMetadata: { ...result.metadata, coverImage: result.coverImage } };
  }
  if (format === 'docx') {
    const chartSources = new WeakMap<Node, string>();
    const reviews: WorksheetReview[] = [];
    const result = importDOCX(bytes, labSchema, { chartSources, includeChartWorkbooks: true, maxArchiveBytes: 4 * 1024 * 1024, maxExpandedBytes: 24 * 1024 * 1024 });
    const issues = [
      ...chartWorkbookWarnings(bytes, result.chartWorkbooks, reviews),
      ...result.report.issues.map(({ code, message, path, sourcePart }) => ({ code, message, path, sourcePart })),
    ];
    const worksheetTargets = new Map<string, WorksheetTarget>();
    for (const review of reviews) {
      const target = worksheetTarget(result.document, chartSources, review);
      if (target) worksheetTargets.set(review.chartPart, target);
    }
    return { document: result.document, issues, packageParts: result.packageParts, chartWorkbooks: result.chartWorkbooks, worksheetTargets, comments: result.comments };
  }
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: format === 'bpmn' }).decode(bytes);
  if (format === 'bpmn') {
    if (text.includes('\0') || /^\uFEFF?<\?xml\b[^?]*\bencoding\s*=\s*["'](?!utf-8["'])/i.test(text)) throw new Error('Use UTF-8 encoded BPMN XML in this lab.');
    return { document: labSchema.topNodeType.create({}, [labSchema.node('code_block', { language: 'bpmn' }, [labSchema.text(text)])]), issues: [] };
  }
  if (format === 'html') {
    const result = ServerHTMLImporter.parseWithReport(text, labSchema);
    return { document: result.document, issues: [...result.issues] };
  }
  if (format === 'json') {
    const document = labSchema.nodeFromJSON(boundedJSON(text));
    if (document.type !== labSchema.topNodeType) throw new Error('Choose a complete Fountain document JSON object with type "doc", not a single node or a workspace bundle.');
    return { document, issues: [{ code: 'schema-boundary', message: `Validated against this file’s selected lab schema${context.options.preserveHTMLStructure ? ', including supported HTML structure' : ' (StarterKit + Pages)'}, not every extension schema. Extra data and visual fidelity are not certified; keep the original file.` }] };
  }
  let importIssues: LabIssue[] | undefined = [];
  const parseHTMLDocument: NonNullable<Parameters<typeof MarkdownImporter.parseWithSource>[2]>['parseHTMLDocument'] = context.options.commonMarkSourceReview
    ? createHTMLSourceMarkdownAdapter({ sourceTokens: true }, report => importIssues?.push(...report.issues))
    : context.options.preserveHTMLStructure
      ? (segments, schema, sourceContext) => {
        const parsed = new ServerHTMLImporter().parseTextBlockFlowWithReport(segments, schema, sourceContext);
        importIssues?.push(...parsed.issues);
        return parsed.nodes;
      }
      : undefined;
  const result = MarkdownImporter.parseWithSource(text, labSchema, {
    frontmatter: context.options.commonMarkText ? 'markdown' : 'metadata',
    autolinkLiterals: !context.options.commonMarkText,
    retainBlockedAutolinks: context.options.retainBlockedAutolinks,
    ...(parseHTMLDocument ? {
      parseHTMLDocument,
      onHTMLFlowFallback: issue => importIssues?.push({ code: 'html-source-fallback', message: issue.message }),
    } : {}),
  });
  const issues = importIssues;
  // The source snapshot may call the same adapter again to verify edits.
  importIssues = undefined;
  const textPolicy = (context.options.commonMarkText ? 'Leading delimiters are parsed as Markdown. Bare addresses stay as text. ' : '')
    + (context.options.retainBlockedAutolinks ? 'Blocked Markdown autolinks are retained as inactive data. ' : '');
  const htmlPolicy = context.options.commonMarkSourceReview
    ? 'Markdown source review retains supported HTML declarations, unfinished tags, unknown inline and block wrappers, and script, style, and textarea content as inert data. Other HTML can fall back to literal text or lose structure with a report.'
    : context.options.preserveHTMLStructure
    ? 'HTML conversion is enabled for this file. Unsupported HTML can remain literal or lose structure with a report.'
    : 'Raw HTML stays inert.';
  // TextDecoder consumes the UTF-8 marker before parsing. Retain it as file metadata.
  const markdownBOM = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { ...result, markdownBOM, issues: [{ code: 'markdown-coverage',
    message: textPolicy + htmlPolicy + ' Coverage is limited to supported syntax and structure.' }, ...issues] };
}
export function exportLab(
  document: Node,
  format: LabExportFormat,
  source?: MarkdownSourceSnapshot,
  context: LabContext = defaultLabContext,
  { omitMarkdownCaretHosts = false, markdownBOM = false, tableFormat, renderHTMLMath = true, epubMetadata, comments }:
    { omitMarkdownCaretHosts?: boolean; markdownBOM?: boolean; tableFormat?: MarkdownExportOptions['tableFormat']; renderHTMLMath?: boolean; epubMetadata?: EPUBExportOptions; comments?: readonly CommentThread[] } = {},
): {
  bytes: Uint8Array; extension: string; mime: string; issues: LabIssue[];
} {
  // Keep live import/editing provenance when this file owns the schema. A JSON
  // copy would turn an automatic caret paragraph into an authored empty block.
  // Explicit foreign-schema callers still need normal portable reconstruction.
  if (format !== 'odt' && format !== 'docx' && format !== 'json' && findTrackedSuggestions(document).length) {
    throw new Error('Accept or reject the pending suggestions before exporting to this format. Choose DOCX, ODT or Fountain JSON to keep reviewing.');
  }
  if (format === 'bpmn') return { bytes: new TextEncoder().encode(exportBpmnSource(document)), extension: 'bpmn', mime: 'application/xml', issues: [] };
  if (document.type.schema !== context.schema) document = context.schema.nodeFromJSON(document.toJSON());
  if (format === 'odt') {
    const result = exportODT(document, { resolveMath: compileTeXForDOCX, comments });
    return { bytes: result.bytes, extension: 'odt', mime: 'application/vnd.oasis.opendocument.text', issues: [...result.issues] };
  }
  if (format === 'epub') {
    const result = exportEPUB(document, { resolveMath: compileTeXForDOCX, ...epubMetadata });
    return { bytes: result.bytes, extension: 'epub', mime: 'application/epub+zip', issues: [...result.issues] };
  }
  const chapterIssues: LabIssue[] = [];
  if (format === 'docx' || format === 'markdown') {
    let flattened = false;
    const project = (children: readonly Node[]): Node[] => children.flatMap(node => {
      const content = project(node.content);
      if (node.type.name === 'epub_chapter') {
        flattened = true;
        return content;
      }
      return [content.length === node.content.length && content.every((child, index) => child === node.content[index]) ? node : node.copy(content)];
    });
    const content = project(document.content);
    if (flattened) {
      document = document.copy(content.length ? content : [context.schema.node('paragraph')]);
      chapterIssues.push({ code: 'epub-chapter-structure-omitted', message: 'Chapter content was exported in reading order. This export does not retain EPUB chapter boundaries or chapter metadata.' });
    }
  }
  if (format === 'docx') {
    const result = exportDOCX(document, {
      omitTrailingCaret: true,
      resolveMath: node => compileTeXForDOCX(String(node.attrs.latex), node.type.name === 'math_block'),
      comments,
    });
    return { bytes: result.bytes, extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', issues: [...chapterIssues, ...result.report.issues.map(issue => ({ code: issue.code, message: issue.message, path: issue.path, sourcePart: issue.sourcePart }))] };
  }
  if (format === 'markdown') {
    const options = { tableFormat };
    const result = source ? MarkdownExporter.exportWithSource(document, source, options) : MarkdownExporter.exportWithReport(document, options);
    const issues: LabIssue[] = [...chapterIssues, ...result.losses.map(loss => ({ code: loss.kind, type: loss.type, message: loss.detail, path: loss.path }))];
    if (context.options.commonMarkSourceReview && 'preservation' in result
      && (result.preservation === 'canonical' || result.preservation === 'frontmatter')) {
      issues.unshift({ code: 'markdown-source-rewritten', message: 'The source-preserving export could not verify this edit. The download uses rewritten Markdown. Compare it with the original before replacing your source.' });
    }
    const text = markdownBOM ? '\uFEFF' + result.markdown : result.markdown;
    return { bytes: new TextEncoder().encode(text), extension: 'md', mime: 'text/markdown', issues };
  }
  let text = format === 'json' ? JSON.stringify(document.toJSON(), null, 2) : HTMLExporter.export(document, { omitMarkdownCaretHosts });
  const math = format === 'html' && renderHTMLMath ? renderLabHTMLMath(text, document) : undefined;
  if (math) text = math.html;
  if (format === 'html' && context.options.commonMarkSourceReview) {
    // Insert before authored body content so a standalone reader also stays offline.
    text = text.replace('<meta charset="utf-8">', `$&
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`);
  }
  return { bytes: new TextEncoder().encode(text), extension: format, mime: format === 'json' ? 'application/json' : 'text/html', issues: format === 'html' ? [{ code: 'html-export-boundary', message: 'HTML export preserves supported physical page settings as inert Fountain body metadata. It does not reproduce native pagination; complete styling, other metadata and extension behaviour are not guaranteed.' }, ...(math?.issues ?? [])] : [] };
}
