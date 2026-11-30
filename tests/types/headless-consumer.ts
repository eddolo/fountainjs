import {
  HTMLExporter,
  JSONExporter,
  MarkdownExporter,
  MarkdownImporter,
  Plugin,
  Schema,
  TextExporter,
  composeExtensions,
  createCommandManager,
  createCoreCollaborationExtension,
  createEditor,
  createHistoryPlugin,
  defineExtension,
  insertText,
  type SchemaSpec,
} from 'fountainjs-editor/core';
import { createAIDocumentToolbox } from 'fountainjs-editor/ai/document-tools';
import { createTemplateSlotBindings, createTemplateSlotValidator, insertTemplateField, insertTemplateSlot, resolveTemplateFields, TemplateFieldExtension } from 'fountainjs-editor/template-fields';
import { addWhiteboardItem, createWhiteboard, createWhiteboardCardEditor, moveWhiteboardItems, parseWhiteboard,
  prepareWhiteboardImage, updateWhiteboardCard, updateWhiteboardImage } from 'fountainjs-editor/whiteboard';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { createHTMLSourceEOFExtension, createHTMLSourceEmptyBodyExtension, createInertHTMLAnchorExtension, createInertHTMLInlineExtension, createInertHTMLRawTextExtension } from 'fountainjs-editor/html/inert';
import { ServerHTMLImporter } from 'fountainjs-editor/html/server';
import { createHTMLSourceMarkdownAdapter, importHTMLSourceDocument, exportHTMLSource } from 'fountainjs-editor/html/source';

const documentExtension = defineExtension({
  name: 'headless-document',
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseHTML: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    text: { group: 'inline', inline: true },
  },
  marks: {
    strong: {
      parseHTML: [{ tag: 'strong' }],
      toDOM: () => ['strong', 0],
    },
  },
  commands: { insertText },
});

const collaborationExtension = createCoreCollaborationExtension({
  adapter: () => ({ connect() {} }),
});
const kit = composeExtensions([documentExtension, TemplateFieldExtension, collaborationExtension, createHTMLSourceEOFExtension(), createHTMLSourceEmptyBodyExtension(), createInertHTMLAnchorExtension(), createInertHTMLInlineExtension({ tags: ['my-inline'] }), createInertHTMLRawTextExtension({ tags: ['script', 'style', 'textarea'] })]);
const schemaSpec: SchemaSpec = kit.schema;
const schema = new Schema(schemaSpec);
ServerHTMLImporter.parse('<p><my-inline>portable</my-inline></p>', schema, { sourceTokens: true });
const editor = createEditor({
  schema: schemaSpec,
  plugins: [...kit.plugins, new Plugin({}), createHistoryPlugin(), createTemplateSlotBindings()],
  content: schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('portable')])]),
});
const commands = createCommandManager(editor, kit.commands);
commands.commands.insertText(editor, ' core');
const agentTools = createAIDocumentToolbox(editor);
const agentRead = agentTools.read({ path: [0], depth: 1 });
const agentProposal = agentTools.preview([{
  kind: 'replace',
  target: 'text',
  from: { path: [0, 0], offset: 0 },
  to: { path: [0, 0], offset: 8 },
  text: 'headless',
}]);
void agentRead;
void agentProposal;

JSONExporter.export(editor.state);
HTMLExporter.export(editor.state, { document: false });
const sourceHTML = exportHTMLSource(editor.state.doc);
const sourceDocumentWithEnvelope = importHTMLSourceDocument('<!doctype html><p>Source</p>', schema);
exportHTMLSource(sourceDocumentWithEnvelope.document);
MarkdownImporter.parse('<!doctype html>\n\nSource.', schema, { parseHTMLDocument: createHTMLSourceMarkdownAdapter() });
if (sourceHTML.ok) {
  const unsanitized: false = sourceHTML.sanitized;
  const bytes: string = sourceHTML.sourceHTML;
  void unsanitized;
  void bytes;
} else {
  const reason: string | undefined = sourceHTML.issues[0]?.message;
  void reason;
}
MarkdownExporter.export(editor.state);
const sourcedMarkdown = MarkdownImporter.parseWithSource('---\ntitle: Portable\n---\n**portable**', schema);
const exactMarkdown: string = MarkdownExporter.exportWithSource(
  sourcedMarkdown.document,
  sourcedMarkdown.source,
).markdown;
const sourceBlock: string | undefined = sourcedMarkdown.source.blocks[0]?.source;
const mappedSourceBlocks = sourcedMarkdown.source.mapBlocks(sourcedMarkdown.document);
void exactMarkdown;
void sourceBlock;
void mappedSourceBlocks;
MarkdownImporter.parse('**portable**', schema);
TextExporter.export(editor.state);
const word = exportDOCX(editor.state.doc, { page: 'letter' });
const importedWord = importDOCX(word.bytes, schema, { maxArchiveBytes: 1_000_000 });
void importedWord.report;
insertTemplateField(editor, 'owner');
HTMLExporter.export(resolveTemplateFields(editor.state.doc, () => 'Ada'));
insertTemplateSlot(editor, 'notes', undefined, 'shared_notes');
insertTemplateSlot(editor, 'summary', undefined, 'shared_notes');
const acceptsResponse = createTemplateSlotValidator(editor.state.doc, ['notes']);
const unchangedTemplateAccepted: boolean = acceptsResponse(editor.state.doc);
void unchangedTemplateAccepted;
editor.destroy();

const board = createWhiteboard({ items: [
  { id: 'packet', kind: 'note', text: 'Review packet', color: 'sun', x: 0, y: 0, width: 200, height: 160 },
] });
const card = createWhiteboardCardEditor('Review packet');
updateWhiteboardCard(board, 'packet', { body: card.getJSON() });
addWhiteboardItem(board, { id: 'mark', kind: 'stroke', points: [[12, 18], [30, 42]], width: 4, color: 'violet' });
moveWhiteboardItems(board, new Set(['packet', 'mark']), 8, 12);
parseWhiteboard(JSON.stringify(board.getJSON()));
card.destroy();
board.destroy();

function placeImage(bytes: Uint8Array) {
  const board = createWhiteboard();
  const asset = prepareWhiteboardImage(bytes);
  addWhiteboardItem(board, { kind: 'image', id: 'chart', x: 12, y: 18, width: 200, height: 120, name: 'Chart', alt: '', asset });
  updateWhiteboardImage(board, 'chart', { alt: 'Quarterly totals' });
  board.destroy();
}
void placeImage;
