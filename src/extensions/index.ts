import type { SchemaSpec } from '../core';
import * as coreCommands from '../core/commands';
import * as structureCommands from '../core/structure-commands';
import * as tableCommands from '../core/table-commands';
import { HTMLExporter } from '../core/exporters/html-exporter';
import { JSONExporter } from '../core/exporters/json-exporter';
import { MarkdownExporter } from '../core/exporters/markdown-exporter';
import { TextExporter } from '../core/exporters/text-exporter';
import { HTMLImporter } from '../core/importers/html-importer';
import { MarkdownImporter } from '../core/importers/markdown-importer';
import { blockquote } from './nodes/blockquote';
import { bulletList } from './nodes/bullet-list';
import { codeBlock } from './nodes/code-block';
import { doc } from './nodes/doc';
import { directionScope, inlineDirection } from './nodes/direction-scope';
import { definitionList, definitionTerm, definitionDescription } from './nodes/definition-list';
import { figcaption } from './nodes/figcaption';
import { hardBreak } from './nodes/hard-break';
import { heading } from './nodes/heading';
import { horizontalRule } from './nodes/horizontal-rule';
import { imageSuper } from './nodes/image-super';
import { inlineImage } from './nodes/inline-image';
import { listItem } from './nodes/list-item';
import { orderedList } from './nodes/ordered-list';
import { paragraph } from './nodes/paragraph';
import { table } from './nodes/table';
import { tableCell } from './nodes/table-cell';
import { tableHeader } from './nodes/table-header';
import { tableRow } from './nodes/table-row';
import { taskItem } from './nodes/task-item';
import { taskList } from './nodes/task-list';
import { text } from './nodes/text';
import { code } from './marks/code';
import { em } from './marks/em';
import { link } from './marks/link';
import { strike } from './marks/strike';
import { strong } from './marks/strong';
import { subscript } from './marks/subscript';
import { superscript } from './marks/superscript';
import { underline } from './marks/underline';
import { canRedo, canUndo, closeHistory, historyPlugin, redo, undo } from './plugins/history';
import { markdownShortcutsPlugin } from './plugins/markdown-shortcuts';
import { SyntaxHighlightExtension } from './plugins/syntax-highlight';
import { TableEditingExtension } from './plugins/table-editing';
import { TrailingEditableBlockExtension } from './trailing-editable-block';
import { LinkBehaviorExtension } from './link-behavior';
import { MediaExtension } from './media';
import { composeExtensions, defineExtension } from './extension';
import { TextStyleExtension } from '../text-style';
import { setInlineDirection } from './inline-direction';

export * from './extension';
export * from './html-containers';
export * from './html-comments';
export * from './html-flow';
export * from './html-anchors';
export * from './inline-direction';
export * from './command-manager';
export * from './math';
export * from './lean';
export * from './link-behavior';
export * from './clipboard-history';
export * from './collaboration';
export * from './media';
export * from './floating-menu';
export * from './trailing-editable-block';

export * from './nodes/blockquote';
export * from './nodes/bullet-list';
export * from './nodes/code-block';
export * from './nodes/doc';
export * from './nodes/direction-scope';
export * from './nodes/definition-list';
export * from './nodes/figcaption';
export * from './nodes/hard-break';
export * from './nodes/heading';
export * from './nodes/horizontal-rule';
export * from './nodes/image-super';
export * from './nodes/image-attributes';
export * from './nodes/image-node-view';
export * from './nodes/inline-image';
export * from './nodes/list-item';
export * from './nodes/ordered-list';
export * from './nodes/paragraph';
export * from './nodes/table';
export * from './nodes/table-cell';
export * from './nodes/table-header';
export * from './nodes/table-row';
export * from './nodes/task-item';
export * from './nodes/task-list';
export * from './nodes/text';
export * from './marks/code';
export * from './marks/em';
export * from './marks/font-family';
export * from './marks/font-size';
export * from './marks/highlight';
export * from './marks/line-height';
export * from './marks/link';
export * from './marks/strike';
export * from './marks/strong';
export * from './marks/subscript';
export * from './marks/superscript';
export * from './marks/text-color';
export * from './marks/underline';
export * from './plugins/history';
export * from './plugins/input-rules';
export * from './plugins/paste-rules';
export * from './plugins/markdown-shortcuts';
export * from './plugins/syntax-highlight';
export * from './plugins/table-editing';
export * from './plugins/mcp-integration';

export const CoreExtension = defineExtension({
  name: 'fountain-core',
  nodes: {
    doc, paragraph, text, heading, blockquote, direction_scope: directionScope, inline_direction: inlineDirection,
    definition_list: definitionList, definition_term: definitionTerm, definition_description: definitionDescription,
    bullet_list: bulletList, ordered_list: orderedList, list_item: listItem,
    task_list: taskList, task_item: taskItem,
    code_block: codeBlock, horizontal_rule: horizontalRule, hard_break: hardBreak,
    image_super: imageSuper, inline_image: inlineImage, figcaption,
    table, table_row: tableRow, table_header: tableHeader, table_cell: tableCell,
  },
  marks: {
    strong, em, underline, strike, code, link, subscript, superscript,
    ...(TextStyleExtension.marks ?? {}),
  },
  commands: {
    ...coreCommands,
    ...structureCommands,
    setInlineDirection,
    ...(TextStyleExtension.commands ?? {}),
    mergeTableCells: tableCommands.mergeTableCells,
    splitTableCell: tableCommands.splitTableCell,
    toggleTableHeaderRow: tableCommands.toggleTableHeaderRow,
    toggleTableHeaderColumn: tableCommands.toggleTableHeaderColumn,
    toggleTableHeaderCell: tableCommands.toggleTableHeaderCell,
    selectTableRow: tableCommands.selectTableRow,
    selectTableColumn: tableCommands.selectTableColumn,
    resizeTableColumn: tableCommands.resizeTableColumn,
    repairTable: tableCommands.repairTable,
    pasteTableCells: tableCommands.pasteTableCells,
  },
});

export const CoreSchemaSpec: SchemaSpec = composeExtensions([CoreExtension]).schema;

export const HistoryExtension = defineExtension({ name: 'history', plugins: [historyPlugin], commands: { undo, redo, canUndo, canRedo, closeHistory } });
export const MarkdownShortcutsExtension = defineExtension({ name: 'markdown-shortcuts', plugins: [markdownShortcutsPlugin] });
export const MarkdownFormatExtension = defineExtension({
  name: 'markdown-format',
  formats: { markdown: { parse: MarkdownImporter.parse, serialize: MarkdownExporter.export } },
});
export const HTMLFormatExtension = defineExtension({
  name: 'html-format',
  formats: { html: { parse: HTMLImporter.parse, serialize: (document) => HTMLExporter.export(document, { document: false }) } },
});
export const JSONFormatExtension = defineExtension({
  name: 'json-format',
  formats: { json: { parse: JSONExporter.import, serialize: JSONExporter.export } },
});
export const TextFormatExtension = defineExtension({
  name: 'text-format',
  formats: { text: { serialize: TextExporter.export } },
});

export const StarterKit = composeExtensions([
  CoreExtension,
  MediaExtension,
  HistoryExtension,
  MarkdownShortcutsExtension,
  LinkBehaviorExtension,
  SyntaxHighlightExtension,
  TableEditingExtension,
  TrailingEditableBlockExtension,
  MarkdownFormatExtension,
  HTMLFormatExtension,
  JSONFormatExtension,
  TextFormatExtension,
]);
