import { checkListLayout } from './fixtures/list-layout-check.mjs';
import { checkParagraphSpacing } from './fixtures/paragraph-spacing-check.mjs';
import { checkMarkdownSourceBoundaries } from './fixtures/markdown-source-boundary-check.mjs';
import { checkMarkdownNestedSource } from './fixtures/markdown-nested-source-check.mjs';
import { checkMarkdownReferenceBoundaries } from './fixtures/markdown-reference-boundary-check.mjs';
import { checkMarkdownHTMLSourceBoundaries } from './fixtures/markdown-html-source-boundary-check.mjs';
import { checkMarkdownNestedReferences } from './fixtures/markdown-nested-reference-check.mjs';
import { checkMarkdownContainerReferences } from './fixtures/markdown-container-reference-check.mjs';
import { checkMarkdownSourceProof } from './fixtures/markdown-source-proof-check.mjs';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { checkMarkdownBlockAtoms } from './fixtures/markdown-block-atoms-check.mjs';
import { checkRetainedYjs } from './fixtures/yjs-retained-check.mjs';
import { checkMarkdownEmphasis } from './fixtures/markdown-emphasis-check.mjs';
import { checkModelIntegrity } from './fixtures/model-integrity-check.mjs';
import { checkInertHTMLSource } from './fixtures/html-inert-source-check.mjs';
import { checkHTMLSource } from './fixtures/html-source-check.mjs';
import { checkHTMLLinkControls } from './fixtures/html-link-controls-check.mjs';
import { checkHTMLAnchorLoss, checkHTMLAnchorRetention } from './fixtures/html-anchor-loss-check.mjs';
import { checkTextDirection } from './fixtures/text-direction-check.mjs';
import { checkHTMLEmptyHeading } from './fixtures/html-empty-heading-check.mjs';
import { checkHTMLPreformattedBreaks } from './fixtures/html-preformatted-breaks-check.mjs';
import { checkHTMLPreformattedFormatting } from './fixtures/html-preformatted-formatting-check.mjs';

const require = createRequire(import.meta.url);

// Reference math engines belong to the demo/test host, not Fountain's runtime graph.
const packageMetadata = JSON.parse(readFileSync('package.json', 'utf8'));
if (Object.keys({ ...packageMetadata.dependencies, ...packageMetadata.optionalDependencies }).some(name =>
  ['katex', 'mathjax', 'mathjax-full'].includes(name) || name.startsWith('@mathjax/'))) {
  throw new Error('Demo/reference math engines must not become Fountain runtime dependencies.');
}
const runtimeMaps = readdirSync('dist').filter(file => /\.(?:js|cjs)\.map$/u.test(file));
if (!runtimeMaps.length) throw new Error('Expected runtime source maps to verify renderer isolation.');
for (const file of runtimeMaps) {
  const map = JSON.parse(readFileSync(`dist/${file}`, 'utf8'));
  if (map.sources.some(source => /(?:^|\/)(?:katex|mathjax|mathjax-full|@mathjax)\//u.test(source.replaceAll('\\', '/')))) {
    throw new Error(`Demo/reference math engine code entered a library bundle: ${file}`);
  }
  if (map.sources.some(source => /(?:^|\/)locales\/he(?:\.ts|\/review\.ts)$/u.test(source.replaceAll('\\', '/')))) {
    throw new Error(`The optional Hebrew catalog entered a default library chunk: ${file}`);
  }
}

function checkHebrewToolbar({ hebrewToolbar }) {
  if (hebrewToolbar.lang !== 'he' || hebrewToolbar.dir !== 'rtl'
    || hebrewToolbar.translate('Find text') !== 'טקסט לחיפוש'
    || hebrewToolbar.translate('{count} matches', { count: 1 }) !== 'נמצאה תוצאה אחת'
    || hebrewToolbar.translate('untranslated host string') !== undefined
    || hebrewToolbar.translate('constructor') !== undefined) {
    throw new Error('The Hebrew locale must preserve RTL metadata, translation and safe fallback.');
  }
}

function checkHebrewReview({ hebrewReview }) {
  if (hebrewReview.lang !== 'he' || hebrewReview.dir !== 'rtl'
    || hebrewReview.translate('Reply to thread by {author}') !== 'מענה לדיון של {author}'
    || hebrewReview.translate('{count} open suggestions', { count: 0 }) !== 'אין הצעות פתוחות'
    || hebrewReview.translate('untranslated host string') !== undefined) {
    throw new Error('The Hebrew review locale must preserve RTL metadata, translation and safe fallback.');
  }
}

function assertExports(module, names, surface) {
  const missing = names.filter((name) => typeof module[name] === 'undefined');
  if (missing.length) throw new Error(`${surface} is missing: ${missing.join(', ')}`);
}

function checkTemplateFields(core, spec, fields) {
  const { TemplateFieldExtension, createTemplateSlotBindings, createTemplateSlotValidator, fillTemplateSlots, insertTemplateField,
    insertTemplateSlot, resolveTemplateFields } = fields;
  const editor = core.createEditor({ schema: { ...spec, nodes: { ...spec.nodes, ...TemplateFieldExtension.nodes } },
    plugins: [createTemplateSlotBindings()] });
  try {
    if (!insertTemplateField(editor, 'incident_owner')) throw new Error('Template field insertion failed.');
    const { doc: draft, schema } = editor.state;
    const completed = resolveTemplateFields(draft, () => [schema.text('Ada', [schema.mark('strong')])]);
    if (draft.textContent !== '{{incident_owner}}' || completed.textContent !== 'Ada'
      || completed.child(0).child(0).marks[0]?.type.name !== 'strong') {
      throw new Error('Template field projection lost its source or formatting.');
    }
    if (!insertTemplateSlot(editor, 'notes', undefined, 'shared') || !insertTemplateSlot(editor, 'summary', undefined, 'shared')) {
      throw new Error('Block slot insertion failed.');
    }
    const template = editor.state.doc;
    const accepts = createTemplateSlotValidator(template);
    const textBlock = schema.node('paragraph', {}, [schema.text('Completed notes')]);
    if (!fillTemplateSlots(editor, new Map([['notes', [textBlock]]])) || !accepts(editor.state.doc)
      || editor.state.doc.child(2).textContent !== 'Completed notes'
      || accepts(template.copy([textBlock, ...template.content.slice(1)]))) {
      throw new Error('Block slot validation missed an edit or changed protected content.');
    }
  } finally { editor.destroy(); }
}

const coreNames = [
  'MediaExtension', 'startAssetUpload', 'registerFountainElement', 'BubbleMenuExtension',
  'FloatingMenuExtension', 'getEditorMenuAnchorRect', 'moveNode', 'canMoveNode',
  'BlockHandleManager', 'FOUNTAIN_NODE_DRAG_TYPE',
  'setTextDirection', 'setTextAlignment',
  'getCollaborationAdapter', 'replaceCollaborationAdapter',
  'createLeanLoopbackProvider',
  'createStreamingAIAdapter',
  'AIGeneratedMediaController', 'createAIGeneratedMediaCommitter',
];
const headlessCoreNames = [
  'Schema', 'Editor', 'createEditor', 'Selection', 'Transaction', 'Plugin',
  'composeExtensions', 'defineExtension', 'createCommandManager',
  'createHistoryPlugin', 'MarkdownImporter', 'MarkdownExporter', 'MarkdownSourceSnapshot',
  'HTMLExporter', 'JSONExporter', 'TextExporter', 'FountainDocumentMigrator',
  'StableNodeIdIndex', 'defineStructuredAttribute',
  'setTextDirection', 'setTextAlignment',
  'createCoreCollaborationExtension', 'getCollaborationState',
];
const aiDocumentToolNames = ['AI_DOCUMENT_TOOL_NAMES', 'AI_DOCUMENT_TOOL_DEFINITIONS', 'AIDocumentToolbox', 'createAIDocumentToolbox'];
const aiConversationNames = ['AIConversationController', 'InMemoryAIConversationStore', 'InMemoryAIPromptStore', 'createAIConversationAdapter', 'createStreamingAIConversationAdapter', 'defineAIPromptTemplate', 'renderAIPrompt'];
const aiGeneratedMediaNames = ['AIGeneratedMediaController', 'createAIGeneratedMediaAdapter', 'MAX_AI_MEDIA_ASSETS', 'DEFAULT_MAX_AI_MEDIA_ASSET_BYTES'];
const docxNames = ['importDOCX', 'exportDOCX'];
const reactNames = [
  'FountainComposer', 'FountainEditor', 'FountainToolbar', 'FountainToolbarRoot',
  'FountainToolbarGroup', 'FountainToolbarButton', 'FountainToolbarIcon',
  'defaultFountainToolbarGroups', 'FountainSlashCommandMenu', 'FountainBubbleMenu',
  'FountainFloatingMenu', 'Navigator', 'useNavigatorState',
  'useNavigatorTableOfContentsState', 'useFountain', 'FountainAIConversation', 'FountainAIGeneratedMedia',
];
const documentUtilityNames = ['MentionExtension', 'EmojiExtension', 'TypographyExtension', 'CharacterCountExtension', 'SlashCommandExtension', 'SuggestionController'];
const emojiDataNames = ['unicodeEmojis', 'UnicodeEmojiExtension'];
const yjsNames = ['YjsCollaborationAdapter', 'createYjsCollaborationExtension'];
const commentsNames = ['InMemoryCommentsStore', 'createCommentsExtension', 'createCommentThread'];
const reactCommentsNames = ['FountainComments'];
const trackedChangesNames = ['createTrackedChangesExtension', 'acceptTrackedSuggestion', 'rejectTrackedSuggestion'];
const reactTrackedChangesNames = ['FountainTrackedChanges'];
const versionsNames = ['InMemoryVersionProvider', 'VersionController', 'compareVersionDocuments', 'versionContentFingerprint'];
const reactVersionsNames = ['FountainVersions'];
const reactIntegrityNames = ['FountainIntegrityInspector'];
function checkDiagramSource(core, diagrams) {
  const extension = diagrams.createMermaidExtension({ scriptURL: '/assets/mermaid.min.js' });
  const bpmn = diagrams.createBpmnExtension({ scriptURL: '/assets/bpmn-viewer.js' });
  const kit = core.composeExtensions([core.CoreExtension, extension, bpmn]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins });
  const source = 'flowchart TD\n  draft[Draft] --> review[Review]';
  if (!diagrams.insertMermaid(editor, source) || !core.MarkdownExporter.export(editor.state.doc).includes('```mermaid\n' + source + '\n```')) {
    throw new Error('Diagram source did not survive insertion and Markdown export in Node.');
  }
  editor.destroy();
  const guarded = core.createEditor({ schema: kit.schema, plugins: [...kit.plugins, new core.Plugin({ filterTransaction: tr => !tr.docChanged })] });
  const before = guarded.state;
  const xml = '<?xml version="1.0"?>\r\n<!-- révision -->';
  const process = core.createEditor({ schema: kit.schema, plugins: kit.plugins });
  core.selectAll(process);
  if (!diagrams.insertBpmn(process, xml) || diagrams.exportBpmnSource(process.state.doc) !== xml) {
    throw new Error('BPMN source changed during a headless edit and export.');
  }
  process.destroy();
  if (diagrams.insertBpmn(guarded, xml) || diagrams.insertMermaid(guarded, source) || guarded.state !== before) throw new Error('Rejected diagram insertion reported success or changed state.');
  guarded.destroy();
}

const chartNames = ['CHART_ANNOTATION_LIMIT', 'ChartExtension', 'exportChartSVG', 'exportChartImage', 'selectedChart', 'setChartAnnotations', 'setChartType', 'BarChartExtension', 'insertBarChart', 'selectedBarChart', 'exportBarChartSVG', 'exportBarChartImage', 'tableChartAction', 'toggleTableChart'];
const detailsNames = ['DetailsExtension', 'insertDetails', 'wrapInDetails', 'unwrapDetails', 'toggleDetailsOpen'];
const rubyNames = ['RubyExtension', 'createRubyExtension', 'setRuby', 'updateRuby', 'unsetRuby', 'toggleRuby'];
const textStyleNames = ['TextStyleExtension', 'setTextColor', 'setBackgroundColor', 'setFontFamily', 'setFontSize', 'setLineHeight', 'getActiveTextStyle'];
const testingNames = ['checkExtensionConformance', 'assertExtensionConformance', 'checkExtensionCompatibility', 'assertExtensionCompatibility'];
const migrationNames = ['FOUNTAIN_DOCUMENT_FORMAT', 'FOUNTAIN_DOCUMENT_VERSION', 'FountainDocumentMigrator', 'defineFountainDocumentMigration', 'createFountainDocumentMigrator', 'encodeFountainDocument', 'migrateFountainDocument'];
const nodeIdNames = ['StableNodeIdsExtension', 'StableNodeIdIndex', 'createStableNodeIdsExtension', 'createStableNodeIdIndex', 'normalizeStableNodeIds', 'normalizeStableNodeIdJSON', 'getNodeById', 'updateNodeById', 'selectNodeById'];
const tableOfContentsNames = ['TableOfContentsExtension', 'createTableOfContentsExtension', 'buildTableOfContents', 'createTableOfContentsState', 'getTableOfContentsState', 'navigateTableOfContents', 'tableOfContentsKey'];
const integrityNames = ['scanInvisibleCharacters', 'inspectTextIntegrity', 'previewTextSanitization', 'sanitizeText', 'inspectSelectionIntegrity', 'previewSelectionSanitization', 'applySelectionSanitization'];
const integrityDOMNames = ['InvisibleCharacterExtension', 'createInvisibleCharacterExtension', 'getIntegrityDisplayState', 'setShowInvisibles', 'toggleShowInvisibles', 'setVerbatimMode', 'integrityDisplayKey'];
const structuredAttributeNames = ['STRUCTURED_ATTRIBUTE_TRANSACTION_META', 'defineStructuredAttribute', 'validateStructuredAttributeValue', 'getStructuredAttribute', 'setStructuredAttribute', 'deleteStructuredAttribute', 'insertStructuredAttributeItems', 'deleteStructuredAttributeItems'];
const serverHTMLNames = ['ServerHTMLImporter', 'HTMLImportLimitError'];
const widgetNames = ['WIDGET_TRANSACTION_META', 'DEFAULT_WIDGET_KEY_POLICY', 'defineWidget', 'validateWidgetAttributes', 'createWidgetNode', 'insertWidget', 'getWidgetNode', 'updateWidget', 'removeWidget', 'exitWidget', 'createWidgetController', 'createWidgetExtension'];
const widgetDOMNames = ['createDOMWidgetNodeView', 'createDOMWidgetExtension'];
const reactWidgetNames = ['createReactWidgetNodeView', 'createReactWidgetExtension'];
const pagesNames = ['PagesExtension', 'createPagesExtension', 'createPageGeometry', 'layoutPages', 'projectPagePresentation', 'insertPageBreak', 'insertFootnote', 'inspectFootnotes', 'removeFootnote', 'setPageTemplate', 'insertPageField', 'inspectPageTemplates', 'resolvePageField'];
const pagesDOMNames = ['measureDOMPageFlow', 'layoutDOMPages', 'projectDOMPageContent', 'DOMPageLayoutController', 'createDOMPageLayoutController', 'DOMEditablePageSurface', 'DOMEditablePageController', 'createDOMEditablePageController'];
const pagesPreviewNames = ['renderDOMPagePreview'];

const esmCore = await import('fountainjs-editor');
assertExports(esmCore, coreNames, 'ESM package root');
const esmHeadlessCore = await import('fountainjs-editor/core');
assertExports(esmHeadlessCore, headlessCoreNames, 'ESM headless core entry');
checkTemplateFields(esmHeadlessCore, esmCore.CoreSchemaSpec, await import('fountainjs-editor/template-fields'));
assertExports(await import('fountainjs-editor/whiteboard'), ['createSharedWhiteboardSchema', 'createWhiteboard', 'createWhiteboardCardEditor', 'exportWhiteboardJSON', 'exportWhiteboardSelection', 'moveWhiteboardItems', 'parseWhiteboard', 'pasteWhiteboard', 'prepareWhiteboardImage', 'saveWhiteboardCardDraft', 'updateWhiteboardCustomShape', 'updateWhiteboardDocumentFrame', 'updateWhiteboardImage'], 'ESM whiteboard model');
assertExports(await import('fountainjs-editor/whiteboard/dom'), ['mountWhiteboard', 'WHITEBOARD_CLIPBOARD_MIME'], 'ESM whiteboard DOM');
for (const [specifier, selector] of [['fountainjs-editor/styles.css', '.fountain-editor'],
  ['fountainjs-editor/whiteboard/styles.css', '.fountain-board']]) {
  const asset = fileURLToPath(import.meta.resolve(specifier));
  if (require.resolve(specifier) !== asset || !readFileSync(asset, 'utf8').includes(selector)) {
    throw new Error(`Cannot resolve the expected CSS asset for ${specifier}.`);
  }
}
const esmAIDocumentTools = await import('fountainjs-editor/ai/document-tools');
assertExports(esmAIDocumentTools, aiDocumentToolNames, 'ESM AI document tools entry');
const esmAIConversation = await import('fountainjs-editor/ai/conversation');
assertExports(esmAIConversation, aiConversationNames, 'ESM AI conversation entry');
const esmAIGeneratedMedia = await import('fountainjs-editor/ai/generated-media');
assertExports(esmAIGeneratedMedia, aiGeneratedMediaNames, 'ESM AI generated media entry');
const esmDOCX = await import('fountainjs-editor/docx');
assertExports(esmDOCX, docxNames, 'ESM DOCX entry');
const esmEPUB = await import('fountainjs-editor/epub');
assertExports(esmEPUB, ['importEPUB', 'exportEPUB', 'EPUBChapterExtension', 'readEPUBContents'], 'ESM EPUB entry');
const markdownSource = '\uFEFF---\r\ntitle: Packed source\r\n---\r\n# Exact\r\n';
const markdownSchema = new esmHeadlessCore.Schema(esmCore.CoreSchemaSpec);
function checkAutomaticCaretSource(engine, kit, label) {
  for (const ending of ['\n', '\r\n']) {
    const source = '## Imported\n\n- Last item\n'.replaceAll('\n', ending);
    const schema = new engine.Schema(kit.schema);
    const parsed = engine.MarkdownImporter.parseWithSource(source, schema);
    const editor = engine.createEditor({ schema: kit.schema, state: engine.EditorState.create({
      schema, doc: parsed.document, plugins: kit.plugins,
    }) });
    try {
      if (editor.state.doc.childCount !== parsed.document.childCount + 1
        || engine.MarkdownExporter.exportWithSource(editor.state.doc, parsed.source).markdown !== source) {
        throw new Error(`${label}: automatic root caret repair changed untouched source.`);
      }
      if (parsed.source.matches(schema.nodeFromJSON(editor.getJSON()))) {
        throw new Error(`${label}: JSON data incorrectly inherited automatic repair provenance.`);
      }
    } finally { editor.destroy(); }
  }
}
checkAutomaticCaretSource(esmCore, esmCore.StarterKit, 'ESM root');
checkAutomaticCaretSource(esmHeadlessCore, esmCore.StarterKit, 'ESM mixed core/root');
function checkUnicodeMarkdownReference(engine, schema) {
  // Beria Erfe case mappings arrived in Unicode 17, after the Node 20 baseline.
  const source = '[Paper][\u{16EA0}]\n\n[\u{16EBB}]: /paper\n';
  const parsed = engine.MarkdownImporter.parseWithSource(source, schema);
  const link = parsed.document.child(0).child(0);
  if (link.textContent !== 'Paper' || link.marks.find(mark => mark.type.name === 'link')?.attrs.href !== '/paper'
    || engine.MarkdownExporter.exportWithSource(parsed.document, parsed.source).markdown !== source) {
    throw new Error('Packed Markdown did not resolve the Unicode 17 reference while preserving the original source.');
  }
}
checkUnicodeMarkdownReference(esmHeadlessCore, markdownSchema);
const packedDOCX = esmDOCX.exportDOCX(markdownSchema.node('doc', {}, [
  markdownSchema.node('heading', { level: 2 }, [markdownSchema.text('Packed Word')]),
  markdownSchema.node('paragraph', {}, [markdownSchema.text('Pure Node DOCX')]),
]));
const packedDOCXRoundTrip = esmDOCX.importDOCX(packedDOCX.bytes, markdownSchema);
if (packedDOCXRoundTrip.document.textContent !== 'Packed WordPure Node DOCX' || packedDOCX.report.fidelity !== 'bounded') {
  throw new Error('ESM DOCX entry did not round-trip in pure Node.');
}
function checkDOCXThemeLanguage(core, docx, label) {
  const bytes = readFileSync(new URL('../tests/fixtures/native-docx/cooling-report.docx', import.meta.url));
  const schema = new core.Schema(core.StarterKit.schema);
  const first = docx.importDOCX(bytes, schema).document.child(0);
  if (first.attrs.layout?.fontFamily !== 'Calibri'
    || first.child(0).marks.find(mark => mark.type.name === 'font_family')?.attrs.family !== 'Calibri') {
    throw new Error(`${label}: declared en-US theme language did not retain the scientific title font.`);
  }
}
checkDOCXThemeLanguage(esmCore, esmDOCX, 'ESM DOCX');
function checkEPUB(epub, schema) {
  const document = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('Pure Node EPUB')])]);
  const { bytes } = epub.exportEPUB(document, { identifier: 'urn:example:node-epub', language: 'en' });
  const reopened = epub.importEPUB(bytes, schema);
  if (reopened.document.textContent !== 'Pure Node EPUB' || reopened.metadata.identifier !== 'urn:example:node-epub') {
    throw new Error('The EPUB package entry could not write and reopen a document in pure Node.');
  }
}
checkEPUB(esmEPUB, markdownSchema);
const odtFixture = readFileSync(new URL('../tests/fixtures/native-odt/creek-monitoring.odt', import.meta.url));
function checkODT(odt, schema, label) {
  assertExports(odt, ['importODT', 'exportODT'], label);
  const { document } = odt.importODT(odtFixture, schema);
  const { document: reopened } = odt.importODT(odt.exportODT(document).bytes, schema);
  if (!document.textContent.includes('The readings are ready for review.') || reopened.textContent !== document.textContent) {
    throw new Error(`${label} could not import, export, and reopen a Writer document in pure Node.`);
  }
}
checkODT(await import('fountainjs-editor/odt'), markdownSchema, 'ESM ODT entry');
const sourcedMarkdown = esmHeadlessCore.MarkdownImporter.parseWithSource(markdownSource, markdownSchema);
const exactMarkdown = esmHeadlessCore.MarkdownExporter.exportWithSource(sourcedMarkdown.document, sourcedMarkdown.source);
if (exactMarkdown.markdown !== markdownSource || exactMarkdown.preservation !== 'exact') {
  throw new Error('ESM headless core did not preserve unchanged Markdown source.');
}
const changedMarkdown = markdownSchema.node('doc', {}, [
  markdownSchema.node('paragraph', {}, [markdownSchema.text('Changed')]),
]);
const frontmatterMarkdown = esmHeadlessCore.MarkdownExporter.exportWithSource(changedMarkdown, sourcedMarkdown.source);
if (frontmatterMarkdown.markdown !== '\uFEFF---\r\ntitle: Packed source\r\n---\r\nChanged'
  || frontmatterMarkdown.preservation !== 'frontmatter') {
  throw new Error('ESM headless core did not preserve Markdown frontmatter after a visual edit.');
}
const blockSource = '# Source spelling ###\r\n\r\nOriginal  spacing';
const blockMarkdown = esmHeadlessCore.MarkdownImporter.parseWithSource(blockSource, markdownSchema);
const blockChanged = markdownSchema.node('doc', {}, [
  blockMarkdown.document.content[0],
  markdownSchema.node('paragraph', {}, [markdownSchema.text('Changed')]),
]);
const preservedBlocks = esmHeadlessCore.MarkdownExporter.exportWithSource(blockChanged, blockMarkdown.source);
if (preservedBlocks.markdown !== '# Source spelling ###\r\n\r\nChanged'
  || preservedBlocks.preservation !== 'blocks') {
  throw new Error('ESM headless core did not preserve aligned Markdown source blocks.');
}
const structurallyChanged = markdownSchema.node('doc', {}, [
  markdownSchema.node('paragraph', {}, [markdownSchema.text('Inserted')]),
  ...blockMarkdown.document.content,
]);
const mappedBlocks = esmHeadlessCore.MarkdownExporter.exportWithSource(structurallyChanged, blockMarkdown.source);
if (mappedBlocks.markdown !== 'Inserted\r\n\r\n# Source spelling ###\r\n\r\nOriginal  spacing'
  || mappedBlocks.preservation !== 'mapped-blocks') {
  throw new Error('ESM headless core did not preserve uniquely mapped Markdown blocks through insertion.');
}
const packedCodeSpan = esmHeadlessCore.MarkdownImporter.parse('Use ``a ` tick``.', markdownSchema);
if (packedCodeSpan.textContent !== 'Use a ` tick.'
  || esmHeadlessCore.MarkdownExporter.export(packedCodeSpan) !== 'Use ``a ` tick``.') {
  throw new Error('ESM headless core did not round-trip a variable-delimiter Markdown code span.');
}
const packedEntities = esmHeadlessCore.MarkdownImporter.parse('Packed &copy; / \\&copy;', markdownSchema);
if (packedEntities.textContent !== 'Packed © / &copy;'
  || esmHeadlessCore.MarkdownExporter.export(packedEntities) !== 'Packed © / \\&copy;') {
  throw new Error('ESM headless core did not decode and protect strict Markdown character references.');
}
const packedRelativeLink = esmHeadlessCore.MarkdownImporter.parse('[Guide](docs/(stable) "Local")', markdownSchema);
const packedRelativeMark = packedRelativeLink.child(0).child(0).marks.find((mark) => mark.type.name === 'link');
if (packedRelativeMark?.attrs.href !== 'docs/(stable)' || packedRelativeMark.attrs.title !== 'Local') {
  throw new Error('ESM headless core did not parse a safe balanced relative Markdown link.');
}
assertExports(await import('fountainjs-editor/document-utilities'), documentUtilityNames, 'ESM document utilities entry');
const esmEmojiData = await import('fountainjs-editor/emoji-data');
assertExports(esmEmojiData, emojiDataNames, 'ESM Unicode emoji data entry');
if (esmEmojiData.unicodeEmojis.length < 1_900) throw new Error('ESM Unicode emoji data entry is incomplete.');
assertExports(await import('fountainjs-editor/react'), reactNames, 'ESM React entry');
checkHebrewToolbar(await import('fountainjs-editor/locales/he'));
checkHebrewReview(await import('fountainjs-editor/locales/he/review'));
assertExports(await import('fountainjs-editor/review-dom'), ['localizeReviewMarkers'], 'ESM review marker adapter');
assertExports(await import('fountainjs-editor/vue'), ['FountainDocumentField', 'FountainEditor', 'useFountain', 'useFountainState'], 'ESM Vue entry');
assertExports(await import('fountainjs-editor/svelte'), ['createFountain', 'fountainState', 'fountainEditor', 'fountainDocumentField'], 'ESM Svelte entry');
// Angular's published directive is partial-Ivy. A normal Angular application
// links it at build time; this Node-only import smoke uses its JIT compiler.
execFileSync(process.execPath, ['--input-type=module', '-e', `
  await import('@angular/compiler');
  const binding = await import('fountainjs-editor/angular');
  for (const name of ['createFountain', 'fountainState', 'FountainEditorDirective']) {
    if (typeof binding[name] !== 'function') throw new Error('Missing Angular export: ' + name);
  }
  if (typeof (await import('fountainjs-editor/angular/forms')).FountainDocumentField !== 'function') {
    throw new Error('Missing Angular Forms document field.');
  }
`], { stdio: 'inherit' });
execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === '@angular/forms') throw new Error('The base Angular entry loaded the optional forms peer.');
    return nextResolve(specifier, context);
  } });
  await import('@angular/compiler');
  await import('fountainjs-editor/angular');
`], { stdio: 'inherit' });
execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@angular/')) throw new Error('Unexpected Angular peer: ' + specifier);
    return nextResolve(specifier, context);
  } });
  for (const entry of ['', '/core', '/react', '/vue', '/svelte']) await import('fountainjs-editor' + entry);
`], { stdio: 'inherit' });
// Svelte is optional too: existing surfaces must never load its runtime.
execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === 'svelte' || specifier.startsWith('svelte/')) throw new Error('Unexpected Svelte peer: ' + specifier);
    return nextResolve(specifier, context);
  } });
  await import('fountainjs-editor');
  await import('fountainjs-editor/core');
  await import('fountainjs-editor/react');
  await import('fountainjs-editor/vue');
`], { stdio: 'inherit' });
// Optional means non-Vue consumers never need the Vue peer, even transitively.
execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === 'vue' || specifier.startsWith('@vue/')) throw new Error('Unexpected Vue peer: ' + specifier);
    return nextResolve(specifier, context);
  } });
  await import('fountainjs-editor');
  await import('fountainjs-editor/core');
  await import('fountainjs-editor/react');
  await import('fountainjs-editor/svelte');
`], { stdio: 'inherit' });
const esmYjs = await import('fountainjs-editor/yjs');
assertExports(esmYjs, yjsNames, 'ESM Yjs entry');
const esmLegacyYjs = await import('fountainjs-editor/yjs/legacy');
assertExports(esmLegacyYjs, yjsNames, 'ESM legacy Yjs entry');
// Exercise the full retention contract via the public default, while checkpoint
// helpers and the experimental compatibility entry keep their original names.
await checkRetainedYjs(esmCore, await import('fountainjs-editor/experimental/yjs-retained'),
  await import('yjs'), () => esmLegacyYjs, await import('fountainjs-editor/yjs/room'), undefined, esmYjs);
assertExports(await import('fountainjs-editor/comments'), commentsNames, 'ESM comments entry');
assertExports(await import('fountainjs-editor/react/comments'), reactCommentsNames, 'ESM React comments entry');
assertExports(await import('fountainjs-editor/tracked-changes'), trackedChangesNames, 'ESM tracked changes entry');
assertExports(await import('fountainjs-editor/react/tracked-changes'), reactTrackedChangesNames, 'ESM React tracked changes entry');
assertExports(await import('fountainjs-editor/versions'), versionsNames, 'ESM versions entry');
assertExports(await import('fountainjs-editor/react/versions'), reactVersionsNames, 'ESM React versions entry');
assertExports(await import('fountainjs-editor/react/integrity'), reactIntegrityNames, 'ESM React integrity entry');
assertExports(await import('fountainjs-editor/details'), detailsNames, 'ESM details entry');
checkDiagramSource(esmCore, await import('fountainjs-editor/diagrams'));
assertExports(await import('fountainjs-editor/charts'), chartNames, 'ESM charts entry');
assertExports(await import('fountainjs-editor/ruby'), rubyNames, 'ESM ruby entry');
assertExports(await import('fountainjs-editor/text-style'), textStyleNames, 'ESM text style entry');
assertExports(await import('fountainjs-editor/testing'), testingNames, 'ESM extension testing entry');
assertExports(await import('fountainjs-editor/migrations'), migrationNames, 'ESM document migrations entry');
assertExports(await import('fountainjs-editor/node-ids'), nodeIdNames, 'ESM stable node IDs entry');
const esmTableOfContents = await import('fountainjs-editor/table-of-contents');
assertExports(esmTableOfContents, tableOfContentsNames, 'ESM table of contents entry');
const packedOutline = esmTableOfContents.buildTableOfContents(markdownSchema.node('doc', {}, [
  markdownSchema.node('heading', { level: 1 }, [markdownSchema.text('Packed outline')]),
]));
if (packedOutline.entries.length !== 1 || packedOutline.entries[0]?.title !== 'Packed outline') {
  throw new Error('ESM table of contents did not index a document in pure Node.');
}
const esmIntegrity = await import('fountainjs-editor/integrity');
assertExports(esmIntegrity, integrityNames, 'ESM text integrity entry');
const packedIntegrity = esmIntegrity.inspectTextIntegrity('safe\u200btext');
if (packedIntegrity.invisibleCharacters[0]?.kind !== 'zero-width-space') {
  throw new Error('ESM text integrity entry did not inspect Unicode in pure Node.');
}
assertExports(await import('fountainjs-editor/integrity/dom'), integrityDOMNames, 'ESM integrity DOM entry');
assertExports(await import('fountainjs-editor/structured-attributes'), structuredAttributeNames, 'ESM structured attributes entry');
const esmServerHTML = await import('fountainjs-editor/html/server');
const esmInertHTML = await import('fountainjs-editor/html/inert');
assertExports(esmInertHTML, ['createInertHTMLInlineExtension', 'createInertHTMLRawTextExtension'], 'ESM inert HTML entry');
checkInertHTMLSource(esmCore, esmServerHTML, esmInertHTML);
console.log(`Packed ESM source-data writer: ${checkHTMLSource(esmCore, esmInertHTML, await import('fountainjs-editor/html/source'))} acceptance/refusal contracts passed.`);
console.log(`Packed ESM: ${checkHTMLLinkControls(esmCore, esmServerHTML)} link normalization/security/history/destination contracts passed.`);
console.log(`Packed ESM root/core: ${checkHTMLAnchorLoss(esmCore, esmServerHTML)}/${checkHTMLAnchorLoss(esmHeadlessCore, esmServerHTML, esmCore.CoreSchemaSpec)} anchor loss/privacy/retention contracts passed.`);
console.log(`Packed ESM root/core: ${checkHTMLAnchorRetention(esmCore, esmServerHTML)}/${checkHTMLAnchorRetention(esmHeadlessCore, esmServerHTML, esmCore.CoreSchemaSpec)} optional bookmark contracts passed.`);
checkMarkdownBlockAtoms(esmCore, esmServerHTML);
console.log(`Packed ESM: ${checkMarkdownEmphasis(esmCore)} native emphasis and partial-schema retention checks passed.`);
console.log(`Packed ESM root/core: ${checkModelIntegrity(esmCore)}/${checkModelIntegrity(esmHeadlessCore, esmCore.CoreSchemaSpec)} owned-attribute checks plus immutable snapshots/history passed.`);
checkTextDirection(esmCore, esmCore, esmServerHTML, esmDOCX);
checkTextDirection(esmHeadlessCore, esmCore, esmServerHTML, esmDOCX);
console.log('Packed ESM root/core: DOM-free direction/history/HTML/loss-report contracts passed.');
console.log(`Packed ESM root/core: ${checkHTMLEmptyHeading(esmCore, esmServerHTML)}/${checkHTMLEmptyHeading(esmHeadlessCore, esmServerHTML, esmCore.CoreSchemaSpec)} empty-heading HTML contracts passed.`);
console.log(`Packed ESM root/core: ${checkHTMLPreformattedBreaks(esmCore, esmServerHTML)}/${checkHTMLPreformattedBreaks(esmHeadlessCore, esmServerHTML, esmCore.CoreSchemaSpec)} preformatted-break HTML contracts passed.`);
console.log(`Packed ESM root/core: ${checkHTMLPreformattedFormatting(esmCore, esmServerHTML)}/${checkHTMLPreformattedFormatting(esmHeadlessCore, esmServerHTML, esmCore.CoreSchemaSpec)} preformatted-formatting contracts passed.`);
console.log(`Built ESM root/core: ${checkListLayout(esmCore, esmServerHTML, esmDOCX, esmCore.CoreSchemaSpec)}/${checkListLayout(esmHeadlessCore, esmServerHTML, esmDOCX, esmCore.CoreSchemaSpec)} portable list geometry contracts passed.`);
checkParagraphSpacing(esmCore, esmServerHTML, esmDOCX, esmCore.CoreSchemaSpec);
checkParagraphSpacing(esmHeadlessCore, esmServerHTML, esmDOCX, esmCore.CoreSchemaSpec);
console.log('Built ESM root/core: contextual spacing model, HTML, transactions and native spacing export/reopen contracts passed.');
console.log(`Built ESM root/core: ${checkMarkdownSourceBoundaries(esmCore)}/${checkMarkdownSourceBoundaries(esmHeadlessCore, esmCore.CoreSchemaSpec)} parser-owned Markdown source-boundary contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownNestedSource(esmCore)}/${checkMarkdownNestedSource(esmHeadlessCore, esmCore.CoreSchemaSpec)} nested Markdown source contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownReferenceBoundaries(esmCore)}/${checkMarkdownReferenceBoundaries(esmHeadlessCore, esmCore.CoreSchemaSpec)} reference-scoped Markdown boundary contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownHTMLSourceBoundaries(esmCore)}/${checkMarkdownHTMLSourceBoundaries(esmHeadlessCore, esmCore.CoreSchemaSpec)} HTML-adapted Markdown source contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownNestedReferences(esmCore)}/${checkMarkdownNestedReferences(esmHeadlessCore, esmCore.CoreSchemaSpec)} nested reference source contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownContainerReferences(esmCore)}/${checkMarkdownContainerReferences(esmHeadlessCore, esmCore.CoreSchemaSpec)} container reference source contracts passed.`);
console.log(`Built ESM root/core: ${checkMarkdownSourceProof(esmCore)}/${checkMarkdownSourceProof(esmHeadlessCore, esmCore.CoreSchemaSpec)} complete source proof contracts passed.`);
assertExports(esmServerHTML, serverHTMLNames, 'ESM server HTML entry');
const esmServerDocument = esmServerHTML.ServerHTMLImporter.parse('<h2>Pure Node</h2><p><strong>without jsdom</strong></p>', new esmCore.Schema(esmCore.CoreSchemaSpec));
if (esmServerDocument.textContent !== 'Pure Nodewithout jsdom') throw new Error('ESM server HTML import failed.');
assertExports(await import('fountainjs-editor/widgets'), widgetNames, 'ESM widgets entry');
assertExports(await import('fountainjs-editor/widgets/dom'), widgetDOMNames, 'ESM DOM widgets entry');
assertExports(await import('fountainjs-editor/react/widgets'), reactWidgetNames, 'ESM React widgets entry');
assertExports(await import('fountainjs-editor/pages'), pagesNames, 'ESM pages entry');
assertExports(await import('fountainjs-editor/pages/dom'), pagesDOMNames, 'ESM DOM page measurement entry');
assertExports(await import('fountainjs-editor/pages/preview'), pagesPreviewNames, 'ESM page preview entry');
if ('document' in globalThis || 'window' in globalThis) {
  throw new Error('Package smoke unexpectedly has browser globals.');
}
const portableDocumentExtension = esmHeadlessCore.defineExtension({
  name: 'package-headless-document',
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block', toDOM: () => ['p', 0] },
    text: { group: 'inline', inline: true },
  },
  commands: { insertText: esmHeadlessCore.insertText },
});
let collaborationContext;
const headlessCollaboration = esmHeadlessCore.createCoreCollaborationExtension({
  adapter: () => ({ connect(context) { collaborationContext = context; } }),
});
const headlessKit = esmHeadlessCore.composeExtensions([portableDocumentExtension, headlessCollaboration]);
const headlessEditor = esmHeadlessCore.createEditor({
  schema: headlessKit.schema,
  plugins: headlessKit.plugins,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Packed core' }] }] },
});
if (!collaborationContext || esmHeadlessCore.getCollaborationState(headlessEditor)?.status !== 'connected') {
  throw new Error('Packed core collaboration did not connect in pure Node.');
}
const packedAgentTools = esmAIDocumentTools.createAIDocumentToolbox(headlessEditor);
const packedAgentProposal = packedAgentTools.preview([{
  kind: 'replace', target: 'text',
  from: { path: [0, 0], offset: 0 }, to: { path: [0, 0], offset: 6 }, text: 'Reviewed',
}]);
if (headlessEditor.getText() !== 'Packed core'
  || packedAgentTools.read({ proposalId: packedAgentProposal.id, path: [0, 0] }).records[0]?.text !== 'Reviewed core') {
  throw new Error('Packed AI document tools mutated before human acceptance or returned a bad preview.');
}
packedAgentTools.accept(packedAgentProposal);
if (headlessEditor.getText() !== 'Reviewed core') throw new Error('Packed AI document tools did not apply in pure Node.');
const packedConversationStore = new esmAIConversation.InMemoryAIConversationStore();
const packedConversation = new esmAIConversation.AIConversationController({
  threadId: 'packed-thread', store: packedConversationStore, autoLoad: false,
  adapter: esmAIConversation.createAIConversationAdapter(async (request) => `Messages: ${request.messages.length}`),
});
await packedConversation.send('Pure Node conversation');
if (packedConversation.getSnapshot().thread?.messages[1]?.content !== 'Messages: 1') {
  throw new Error('Packed AI conversation did not preserve host-owned multi-turn history in pure Node.');
}
const packedPrompt = esmAIConversation.defineAIPromptTemplate({
  id: 'packed-prompt', title: 'Packed prompt', template: 'Explain {{topic}}.', updatedAt: new Date().toISOString(),
});
if (esmAIConversation.renderAIPrompt(packedPrompt, { topic: 'Fountain' }) !== 'Explain Fountain.') {
  throw new Error('Packed reusable AI prompt did not render in pure Node.');
}
const packedGeneratedMedia = new esmAIGeneratedMedia.AIGeneratedMediaController({
  idFactory: () => 'packed-media-request',
  adapter: esmAIGeneratedMedia.createAIGeneratedMediaAdapter(async () => ({ assets: [{
    id: 'packed-media', kind: 'image', name: 'packed.png', mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3]),
  }] })),
});
await packedGeneratedMedia.generate({ kind: 'image', prompt: 'Pure Node media generation' });
await packedGeneratedMedia.accept('packed-media', async (asset) => asset.bytes.byteLength === 3);
if (packedGeneratedMedia.getSnapshot().assets[0]?.status !== 'accepted') {
  throw new Error('Packed generated-media review did not complete in pure Node.');
}
packedConversation.destroy();
headlessEditor.destroy();

const Y = await import('yjs');
const ydoc = new Y.Doc();
const yjsExtension = esmYjs.createYjsCollaborationExtension({
  document: ydoc,
  user: { id: 'package-smoke', name: 'Package smoke', color: '#6d45ff' },
});
const yjsKit = esmHeadlessCore.composeExtensions([portableDocumentExtension, yjsExtension]);
const yjsEditor = esmHeadlessCore.createEditor({
  schema: yjsKit.schema,
  plugins: yjsKit.plugins,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Packed Yjs' }] }] },
});
if (ydoc.getXmlFragment('fountain').length === 0) throw new Error('Packed Yjs did not initialize in pure Node.');
yjsEditor.destroy();
ydoc.destroy();
const cjsCore = require('fountainjs-editor');
const optionalCommonJsExports = [
  ['fountainjs-editor/ai/document-tools', 'AIDocumentToolbox'],
  ['fountainjs-editor/ai/conversation', 'AIConversationController'],
  ['fountainjs-editor/ai/generated-media', 'AIGeneratedMediaController'],
];
for (const [entry, name] of optionalCommonJsExports) {
  if (!Object.keys(cjsCore).includes(name) || require.cache[require.resolve(entry)]) {
    throw new Error(`The CommonJS root must expose ${name} without loading ${entry}.`);
  }
}
for (const [entry, name] of optionalCommonJsExports) {
  const value = cjsCore[name];
  if (typeof value !== 'function' || !require.cache[require.resolve(entry)] || value !== require(entry)[name]) {
    throw new Error(`The CommonJS root did not lazily load the original ${name} export.`);
  }
}
const cjsNamespace = await import(pathToFileURL(require.resolve('fountainjs-editor')).href);
for (const [, name] of optionalCommonJsExports) {
  if (cjsNamespace[name] !== cjsCore[name]) throw new Error(`Node could not import ${name} from the CommonJS entry.`);
}
assertExports(cjsCore, coreNames, 'CommonJS package root');
const cjsHeadlessCore = require('fountainjs-editor/core');
assertExports(cjsHeadlessCore, headlessCoreNames, 'CommonJS headless core entry');
checkTemplateFields(cjsHeadlessCore, cjsCore.CoreSchemaSpec, require('fountainjs-editor/template-fields'));
assertExports(require('fountainjs-editor/whiteboard'), ['createSharedWhiteboardSchema', 'createWhiteboard', 'createWhiteboardCardEditor', 'exportWhiteboardJSON', 'exportWhiteboardSelection', 'moveWhiteboardItems', 'parseWhiteboard', 'pasteWhiteboard', 'prepareWhiteboardImage', 'saveWhiteboardCardDraft', 'updateWhiteboardCustomShape', 'updateWhiteboardDocumentFrame', 'updateWhiteboardImage'], 'CommonJS whiteboard model');
assertExports(require('fountainjs-editor/whiteboard/dom'), ['mountWhiteboard', 'WHITEBOARD_CLIPBOARD_MIME'], 'CommonJS whiteboard DOM');
assertExports(require('fountainjs-editor/ai/document-tools'), aiDocumentToolNames, 'CommonJS AI document tools entry');
assertExports(require('fountainjs-editor/ai/conversation'), aiConversationNames, 'CommonJS AI conversation entry');
assertExports(require('fountainjs-editor/ai/generated-media'), aiGeneratedMediaNames, 'CommonJS AI generated media entry');
const cjsDOCX = require('fountainjs-editor/docx');
assertExports(cjsDOCX, docxNames, 'CommonJS DOCX entry');
const cjsEPUB = require('fountainjs-editor/epub');
assertExports(cjsEPUB, ['importEPUB', 'exportEPUB', 'EPUBChapterExtension', 'readEPUBContents'], 'CommonJS EPUB entry');
checkDOCXThemeLanguage(cjsCore, cjsDOCX, 'CommonJS DOCX');
const cjsMarkdownSchema = new cjsHeadlessCore.Schema(cjsCore.CoreSchemaSpec);
checkAutomaticCaretSource(cjsCore, cjsCore.StarterKit, 'CJS root');
checkAutomaticCaretSource(cjsHeadlessCore, cjsCore.StarterKit, 'CJS mixed core/root');
const cjsDOCXRoundTrip = cjsDOCX.importDOCX(cjsDOCX.exportDOCX(cjsMarkdownSchema.node('doc', {}, [
  cjsMarkdownSchema.node('paragraph', {}, [cjsMarkdownSchema.text('CommonJS Word')]),
])).bytes, cjsMarkdownSchema);
if (cjsDOCXRoundTrip.document.textContent !== 'CommonJS Word') throw new Error('CommonJS DOCX entry did not round-trip in pure Node.');
checkEPUB(cjsEPUB, cjsMarkdownSchema);
checkODT(require('fountainjs-editor/odt'), cjsMarkdownSchema, 'CommonJS ODT entry');
const cjsSourcedMarkdown = cjsHeadlessCore.MarkdownImporter.parseWithSource(markdownSource, cjsMarkdownSchema);
checkUnicodeMarkdownReference(cjsHeadlessCore, cjsMarkdownSchema);
if (cjsHeadlessCore.MarkdownExporter.exportWithSource(cjsSourcedMarkdown.document, cjsSourcedMarkdown.source).markdown !== markdownSource) {
  throw new Error('CommonJS headless core did not preserve unchanged Markdown source.');
}
assertExports(require('fountainjs-editor/document-utilities'), documentUtilityNames, 'CommonJS document utilities entry');
const cjsEmojiData = require('fountainjs-editor/emoji-data');
assertExports(cjsEmojiData, emojiDataNames, 'CommonJS Unicode emoji data entry');
if (cjsEmojiData.unicodeEmojis.length < 1_900) throw new Error('CommonJS Unicode emoji data entry is incomplete.');
assertExports(require('fountainjs-editor/react'), reactNames, 'CommonJS React entry');
checkHebrewToolbar(require('fountainjs-editor/locales/he'));
checkHebrewReview(require('fountainjs-editor/locales/he/review'));
assertExports(require('fountainjs-editor/review-dom'), ['localizeReviewMarkers'], 'CommonJS review marker adapter');
assertExports(require('fountainjs-editor/vue'), ['FountainDocumentField', 'FountainEditor', 'useFountain', 'useFountainState'], 'CommonJS Vue entry');
assertExports(require('fountainjs-editor/svelte'), ['createFountain', 'fountainState', 'fountainEditor', 'fountainDocumentField'], 'CommonJS Svelte entry');
assertExports(require('fountainjs-editor/comments'), commentsNames, 'CommonJS comments entry');
assertExports(require('fountainjs-editor/react/comments'), reactCommentsNames, 'CommonJS React comments entry');
assertExports(require('fountainjs-editor/tracked-changes'), trackedChangesNames, 'CommonJS tracked changes entry');
assertExports(require('fountainjs-editor/react/tracked-changes'), reactTrackedChangesNames, 'CommonJS React tracked changes entry');
assertExports(require('fountainjs-editor/versions'), versionsNames, 'CommonJS versions entry');
assertExports(require('fountainjs-editor/react/versions'), reactVersionsNames, 'CommonJS React versions entry');
assertExports(require('fountainjs-editor/react/integrity'), reactIntegrityNames, 'CommonJS React integrity entry');
assertExports(require('fountainjs-editor/details'), detailsNames, 'CommonJS details entry');
checkDiagramSource(cjsCore, require('fountainjs-editor/diagrams'));
assertExports(require('fountainjs-editor/charts'), chartNames, 'CommonJS charts entry');
assertExports(require('fountainjs-editor/ruby'), rubyNames, 'CommonJS ruby entry');
assertExports(require('fountainjs-editor/text-style'), textStyleNames, 'CommonJS text style entry');
assertExports(require('fountainjs-editor/testing'), testingNames, 'CommonJS extension testing entry');
assertExports(require('fountainjs-editor/migrations'), migrationNames, 'CommonJS document migrations entry');
assertExports(require('fountainjs-editor/node-ids'), nodeIdNames, 'CommonJS stable node IDs entry');
assertExports(require('fountainjs-editor/table-of-contents'), tableOfContentsNames, 'CommonJS table of contents entry');
assertExports(require('fountainjs-editor/integrity'), integrityNames, 'CommonJS text integrity entry');
assertExports(require('fountainjs-editor/integrity/dom'), integrityDOMNames, 'CommonJS integrity DOM entry');
assertExports(require('fountainjs-editor/structured-attributes'), structuredAttributeNames, 'CommonJS structured attributes entry');
const cjsServerHTML = require('fountainjs-editor/html/server');
assertExports(require('fountainjs-editor/html/inert'), ['createInertHTMLInlineExtension', 'createInertHTMLRawTextExtension'], 'CommonJS inert HTML entry');
checkInertHTMLSource(cjsCore, cjsServerHTML, require('fountainjs-editor/html/inert'));
console.log(`Packed CommonJS source-data writer: ${checkHTMLSource(cjsCore, require('fountainjs-editor/html/inert'), require('fountainjs-editor/html/source'))} acceptance/refusal contracts passed.`);
console.log(`Packed CommonJS: ${checkHTMLLinkControls(cjsCore, cjsServerHTML)} link normalization/security/history/destination contracts passed.`);
console.log(`Packed CommonJS root/core: ${checkHTMLAnchorLoss(cjsCore, cjsServerHTML)}/${checkHTMLAnchorLoss(cjsHeadlessCore, cjsServerHTML, cjsCore.CoreSchemaSpec)} anchor loss/privacy/retention contracts passed.`);
console.log(`Packed CommonJS root/core: ${checkHTMLAnchorRetention(cjsCore, cjsServerHTML)}/${checkHTMLAnchorRetention(cjsHeadlessCore, cjsServerHTML, cjsCore.CoreSchemaSpec)} optional bookmark contracts passed.`);
checkMarkdownBlockAtoms(cjsCore, cjsServerHTML);
console.log(`Packed CommonJS: ${checkMarkdownEmphasis(cjsCore)} native emphasis and partial-schema retention checks passed.`);
console.log(`Packed CommonJS root/core: ${checkModelIntegrity(cjsCore)}/${checkModelIntegrity(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} owned-attribute checks plus immutable snapshots/history passed.`);
checkTextDirection(cjsCore, cjsCore, cjsServerHTML, cjsDOCX);
checkTextDirection(cjsHeadlessCore, cjsCore, cjsServerHTML, cjsDOCX);
console.log('Packed CommonJS root/core: DOM-free direction/history/HTML/loss-report contracts passed.');
console.log(`Packed CommonJS root/core: ${checkHTMLEmptyHeading(cjsCore, cjsServerHTML)}/${checkHTMLEmptyHeading(cjsHeadlessCore, cjsServerHTML, cjsCore.CoreSchemaSpec)} empty-heading HTML contracts passed.`);
console.log(`Packed CommonJS root/core: ${checkHTMLPreformattedBreaks(cjsCore, cjsServerHTML)}/${checkHTMLPreformattedBreaks(cjsHeadlessCore, cjsServerHTML, cjsCore.CoreSchemaSpec)} preformatted-break HTML contracts passed.`);
console.log(`Packed CommonJS root/core: ${checkHTMLPreformattedFormatting(cjsCore, cjsServerHTML)}/${checkHTMLPreformattedFormatting(cjsHeadlessCore, cjsServerHTML, cjsCore.CoreSchemaSpec)} preformatted-formatting contracts passed.`);
console.log(`Built CommonJS root/core: ${checkListLayout(cjsCore, cjsServerHTML, cjsDOCX, cjsCore.CoreSchemaSpec)}/${checkListLayout(cjsHeadlessCore, cjsServerHTML, cjsDOCX, cjsCore.CoreSchemaSpec)} portable list geometry contracts passed.`);
checkParagraphSpacing(cjsCore, cjsServerHTML, cjsDOCX, cjsCore.CoreSchemaSpec);
checkParagraphSpacing(cjsHeadlessCore, cjsServerHTML, cjsDOCX, cjsCore.CoreSchemaSpec);
console.log('Built CommonJS root/core: contextual spacing model, HTML, transactions and native spacing export/reopen contracts passed.');
console.log(`Built CommonJS root/core: ${checkMarkdownSourceBoundaries(cjsCore)}/${checkMarkdownSourceBoundaries(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} parser-owned Markdown source-boundary contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownNestedSource(cjsCore)}/${checkMarkdownNestedSource(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} nested Markdown source contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownReferenceBoundaries(cjsCore)}/${checkMarkdownReferenceBoundaries(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} reference-scoped Markdown boundary contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownHTMLSourceBoundaries(cjsCore)}/${checkMarkdownHTMLSourceBoundaries(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} HTML-adapted Markdown source contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownNestedReferences(cjsCore)}/${checkMarkdownNestedReferences(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} nested reference source contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownContainerReferences(cjsCore)}/${checkMarkdownContainerReferences(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} container reference source contracts passed.`);
console.log(`Built CommonJS root/core: ${checkMarkdownSourceProof(cjsCore)}/${checkMarkdownSourceProof(cjsHeadlessCore, cjsCore.CoreSchemaSpec)} complete source proof contracts passed.`);
assertExports(cjsServerHTML, serverHTMLNames, 'CommonJS server HTML entry');
const cjsServerDocument = cjsServerHTML.ServerHTMLImporter.parse('<p>CommonJS Node</p>', new cjsCore.Schema(cjsCore.CoreSchemaSpec));
if (cjsServerDocument.textContent !== 'CommonJS Node') throw new Error('CommonJS server HTML import failed.');
assertExports(require('fountainjs-editor/widgets'), widgetNames, 'CommonJS widgets entry');
assertExports(require('fountainjs-editor/widgets/dom'), widgetDOMNames, 'CommonJS DOM widgets entry');
assertExports(require('fountainjs-editor/react/widgets'), reactWidgetNames, 'CommonJS React widgets entry');
assertExports(require('fountainjs-editor/pages'), pagesNames, 'CommonJS pages entry');
assertExports(require('fountainjs-editor/pages/dom'), pagesDOMNames, 'CommonJS DOM page measurement entry');
assertExports(require('fountainjs-editor/pages/preview'), pagesPreviewNames, 'CommonJS page preview entry');
const documentSchema = require('fountainjs-editor/schema/document.json');
if (documentSchema.properties?.format?.const !== 'fountainjs' || documentSchema.properties?.version?.minimum !== 1) {
  throw new Error('Published FountainJS document JSON Schema is invalid.');
}
// Loading Yjs' ESM and CommonJS builds in one process creates two constructor
// universes. Exercise the second module system in an isolated consumer process.
execFileSync(process.execPath, ['-e', `
  const module = require('fountainjs-editor/yjs');
  const missing = ${JSON.stringify(yjsNames)}.filter((name) => typeof module[name] === 'undefined');
  if (missing.length) throw new Error('CommonJS Yjs entry is missing: ' + missing.join(', '));
`], { stdio: 'inherit' });

execFileSync(process.execPath, ['--input-type=module', '-e', `
  import assert from 'node:assert/strict';
  import { createRequire } from 'node:module';
  import { checkRetainedYjs } from './scripts/fixtures/yjs-retained-check.mjs';
  const require = createRequire(import.meta.url);
  const legacyPath = require.resolve('fountainjs-editor/yjs/legacy');
  const defaultYjs = require('fountainjs-editor/yjs');
  await checkRetainedYjs(require('fountainjs-editor'), require('fountainjs-editor/experimental/yjs-retained'), require('yjs'),
    () => require('fountainjs-editor/yjs/legacy'), require('fountainjs-editor/yjs/room'),
    () => assert.equal(require.cache[legacyPath], undefined, 'A retained room loaded the legacy adapter'), defaultYjs);
`], { stdio: 'inherit' });

const smokeDirectory = mkdtempSync(join(tmpdir(), 'fountain-package-smoke-'));
try {
  const markdownPath = join(smokeDirectory, 'bom.md');
  const markdown = Buffer.from('\uFEFF# Heading\r\n\r\nA\uFEFFB\r\n');
  writeFileSync(markdownPath, markdown);
  // Evaluate from the repository root so Node resolves the built package by self-reference.
  const starter = readFileSync('examples/starters/node/convert.mjs', 'utf8');
  const starterArgs = ['--input-type=module', '-e', starter, '--', 'convert.mjs', markdownPath];
  const starterJSON = JSON.parse(execFileSync(process.execPath, starterArgs, { encoding: 'utf8' }));
  if (starterJSON.content[0].type !== 'heading' || starterJSON.content[1].content[0].text !== 'A\uFEFFB'
    || !execFileSync(process.execPath, [...starterArgs, 'markdown']).equals(markdown)) {
    throw new Error('The Node.js starter failed to preserve Markdown UTF-8 source while parsing its heading.');
  }
  writeFileSync(markdownPath, Buffer.from([0xff]));
  const invalidUTF8 = spawnSync(process.execPath, [...starterArgs, 'markdown']);
  if (invalidUTF8.status !== 1 || invalidUTF8.stdout.length !== 0) {
    throw new Error('The Node.js starter did not reject invalid UTF-8 before writing output.');
  }
  // Bundling a mark command must drop the unrelated split transaction code.
  // Removing the emitted pure annotations makes Rolldown retain that code.
  const entry = join(smokeDirectory, 'mark.mjs');
  writeFileSync(entry, `export { setMark } from 'fountainjs-editor';\n`);
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: { 'fountainjs-editor': fileURLToPath(import.meta.resolve('fountainjs-editor')) } },
    build: { write: false, lib: { entry, formats: ['es'], fileName: 'mark' } },
  });
  const bundles = Array.isArray(result) ? result : [result];
  const chunks = bundles.flatMap(bundle => bundle.output.filter(file => file.type === 'chunk'));
  if (!chunks.some(chunk => chunk.exports.includes('setMark'))
    || chunks.some(chunk => chunk.code.includes('Node split source content changed.'))) {
    throw new Error('The ESM mark-command consumer failed to tree-shake unrelated split transactions.');
  }

  const optionalEntries = ['docx', 'odt', 'epub', 'template-fields', 'whiteboard/dom', 'whiteboard'];
  const editorEntry = join(smokeDirectory, 'editor.mjs');
  const editorSource = `import { createEditor, EditorView, StarterKit } from 'fountainjs-editor';
const editor = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins });
globalThis.editor = new EditorView(document.body.appendChild(document.createElement('main')), editor);
`;
  const imports = optionalEntries.map(entry => `${JSON.stringify(entry)}: () => import('fountainjs-editor/${entry}')`);
  const aliases = [...optionalEntries.map(entry => `fountainjs-editor/${entry}`), 'fountainjs-editor']
    .map(specifier => ({ find: specifier, replacement: fileURLToPath(import.meta.resolve(specifier)) }));
  for (const lazyEntries of [false, true]) {
    writeFileSync(editorEntry, editorSource + (lazyEntries ? `globalThis.loadOptional = { ${imports.join(', ')} };\n` : ''));
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: aliases },
      build: { write: false, sourcemap: true, target: 'es2022', rollupOptions: { input: editorEntry } },
    });
    const output = Array.isArray(result) ? result.flatMap(bundle => bundle.output) : result.output;
    const chunks = output.filter(file => file.type === 'chunk');
    const byName = new Map(chunks.map(chunk => [chunk.fileName, chunk]));
    const initial = new Set(chunks.filter(chunk => chunk.isEntry));
    for (const chunk of initial) {
      for (const dependency of chunk.imports) {
        const imported = byName.get(dependency);
        if (imported) initial.add(imported);
      }
    }
    for (const entry of [...optionalEntries, 'charts']) {
      const sourceDirectory = new RegExp(`(?:^|/)src/${entry}/`);
      const entryPath = fileURLToPath(import.meta.resolve(`fountainjs-editor/${entry}`)).replaceAll('\\', '/');
      const containsEntry = chunk => chunk.moduleIds.some(id => id.replaceAll('\\', '/') === entryPath)
        || chunk.map?.sources.some(source => sourceDirectory.test(source.replaceAll('\\', '/')));
      if ([...initial].some(containsEntry)) {
        throw new Error(`The initial browser editor bundle includes the optional ${entry} entry.`);
      }
      if (optionalEntries.includes(entry) && chunks.some(containsEntry) !== lazyEntries) {
        throw new Error(`The browser editor build emitted an unexpected set of chunks for the ${entry} entry.`);
      }
    }
    const gzipBytes = [...initial].reduce((total, chunk) => total + gzipSync(chunk.code).length, 0);
    console.log(`StarterKit + EditorView with ${lazyEntries ? 'lazy' : 'no'} optional entries: ${gzipBytes} initial JS bytes gzip.`);
  }

  const validConfig = join(smokeDirectory, 'valid.mjs');
  writeFileSync(validConfig, `export default [Object.freeze({
    name: 'package-smoke',
    manifest: Object.freeze({ version: '1.0.0', apiVersion: 1, requires: Object.freeze(['fountain-core']) }),
  })];\n`);
  const doctorOutput = execFileSync(process.execPath, ['scripts/create-extension.mjs', 'doctor', validConfig], { encoding: 'utf8' });
  if (!doctorOutput.includes('PASS')) throw new Error('Packed doctor did not report success.');

  const invalidConfig = join(smokeDirectory, 'invalid.mjs');
  writeFileSync(invalidConfig, `export default [
    Object.freeze({ name: 'package-smoke', manifest: Object.freeze({ version: '1.0.0', apiVersion: 1 }), commands: Object.freeze({ clash: () => true }) }),
    Object.freeze({ name: 'package-smoke-two', manifest: Object.freeze({ version: '1.0.0', apiVersion: 1 }), commands: Object.freeze({ clash: () => true }) }),
  ];\n`);
  const invalidDoctor = spawnSync(process.execPath, ['scripts/create-extension.mjs', 'doctor', invalidConfig], { encoding: 'utf8' });
  if (invalidDoctor.status !== 1 || !invalidDoctor.stdout.includes('contribution-conflict')) {
    throw new Error('Packed doctor did not reject a contribution collision.');
  }
} finally {
  rmSync(smokeDirectory, { recursive: true, force: true });
}

console.log('ESM, CommonJS, headless core, AI document tools, conversations, generated media, DOCX interchange, document utilities, full emoji data, React, comments, tracked changes, versions, charts, details, ruby, text style, extension testing, migrations, stable node IDs, table of contents, text integrity, integrity DOM, React integrity, structured attributes, pure-Node HTML, portable widgets, DOM widgets, React widgets, pages, DOM page measurement, page preview, document schema, Yjs, and Web Component package exports loaded successfully.');
