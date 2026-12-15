import type { Editor } from './editor';
import { deleteTextGrapheme } from './delete-grapheme';
import { textReplacementSelection } from './text-replacement-selection';
import {
  AllSelection,
  CellSelection,
  GapSelection,
  NodeSelection,
  RangeSelection,
  selectionAtPosition,
  Selection,
  type AnySelection,
} from './selection';
import { Mark, Node, type Attributes } from './schema';
import { TableMap } from './table-map';
import { pasteTableCells } from './table-commands';
import { createImageNode, getActiveImage, type ImageAttributes } from './image';
import { outdentListItem } from './structure-commands';
import { directionFragmentAttributes, retainedDirectionScope } from './shared-direction';
import { mapMarkRangeSelection } from './transaction/mark-range-step';
import { ReplaceRangeStep } from './transaction/replace-range-step';
import { ReplaceNodeStep } from './transaction/replace-node-step';
import { SetBlockTypeStep } from './transaction/set-block-type-step';
import { RestructureChildrenStep } from './transaction/restructure-children-step';
import { SplitNodeStep } from './transaction/split-node-step';
import { JoinTextBlocksStep, joinTextBlockContent, TEXT_BLOCK_JOIN_META } from './transaction/text-block-boundary';
import { blockSelectionRange, selectedBlockPaths } from './block-range';
import { nodeRangeAtPath, StepMap, textPointToPosition } from './transaction/mapping';
import { comparePaths, firstTextPath, getNodeAtPath, getTextLeaves, getTextRangeSegments } from './transaction/path';
import { matchesContentExpression } from './schema/content-expression';
import { textAlignmentAttribute, textDirectionAttribute } from './text-direction';
import { isSafeLinkHref } from './url';

export type Command = (editor: Editor) => boolean;

export interface TableOptions {
  rows?: number;
  columns?: number;
  headerRow?: boolean;
}

const SAFE_CONTENT_URL = /^(https?:|data:image\/(?:png|gif|jpe?g|webp);base64,|\/|#|\.)/i;
const TEXT_BLOCKS = ['paragraph', 'heading', 'html_flow', 'html_source_empty_body'];
const LIST_ITEMS = ['list_item', 'task_item'];

function dispatchTextSelection(editor: Editor, transaction: ReturnType<Editor['createTransaction']>, path: readonly number[], from: number, to: number): boolean {
  transaction.setSelection(new Selection(path, from, to));
  return editor.dispatch(transaction);
}

function sameMarks(left: readonly Mark[], right: readonly Mark[]): boolean {
  return left.length === right.length && left.every((mark) => right.some((candidate) => candidate.eq(mark)));
}

function paragraphWithText(editor: Editor, text: string): Node | null {
  const paragraph = editor.state.schema.nodes.paragraph;
  if (!paragraph) return null;
  try { return paragraph.create({}, [editor.state.schema.text(text)]); }
  catch { return null; }
}

function dispatchIfValid(editor: Editor, transaction: ReturnType<Editor['createTransaction']>): boolean {
  try { editor.state.schema.validate(transaction.doc); }
  catch { return false; }
  return editor.dispatch(transaction);
}

function replaceAllSelection(editor: Editor, text: string): boolean {
  const paragraph = paragraphWithText(editor, text);
  if (!paragraph) return false;
  const transaction = editor.state.createTransaction()
    .replace(0, editor.state.doc.childCount, [paragraph])
    .setSelection(Selection.cursor([0, 0], text.length));
  return dispatchIfValid(editor, transaction);
}

function replaceNodeSelection(editor: Editor, selection: NodeSelection, text?: string): boolean {
  const selected = getNodeAtPath(editor.state.doc, selection.nodePath);
  const typed = text === undefined ? undefined : editor.state.schema.text(text, editor.state.storedMarks);
  const parent = selected.type.isInline ? getNodeAtPath(editor.state.doc, selection.nodePath.slice(0, -1)) : undefined;
  const index = selection.nodePath.at(-1)!;
  const inlineCaret = text === undefined && parent && !parent.content[index - 1]?.isText && !parent.content[index + 1]?.isText
    && parent.type.spec.content && matchesContentExpression([editor.state.schema.text('')], parent.type.spec.content);
  const fillEmptyBlock = typed && (selected.type.isBlock || selected.type.isInline && selected.type.spec.code) && !selected.type.spec.atom && !selected.childCount
    && selected.type.spec.content && matchesContentExpression([typed], selected.type.spec.content);
  const replacement = text === undefined
    ? inlineCaret ? [editor.state.schema.text('')] : []
    : fillEmptyBlock ? [selected.copy([typed!])]
    : selected.type.isInline
      ? [editor.state.schema.text(text, editor.state.storedMarks)]
      : [paragraphWithText(editor, text)].filter((node): node is Node => Boolean(node));
  if (text !== undefined && !replacement.length) return false;
  let transaction: ReturnType<Editor['createTransaction']>;
  try { transaction = editor.state.createTransaction().replaceNode(selection.nodePath, replacement); }
  catch {
    if (text !== undefined) return false;
    const paragraph = paragraphWithText(editor, '');
    if (!paragraph) return false;
    try {
      transaction = editor.state.createTransaction()
        .replaceNode(selection.nodePath, [paragraph])
        .setSelection(Selection.cursor([...selection.nodePath, 0], 0));
    } catch { return false; }
    return dispatchIfValid(editor, transaction);
  }
  if (inlineCaret) transaction.setSelection(Selection.cursor(selection.nodePath, 0));
  if (text !== undefined) {
    const caretPath = selected.type.isInline && !fillEmptyBlock ? selection.nodePath : [...selection.nodePath, 0];
    transaction = transaction.setSelection(Selection.cursor(caretPath, text.length));
  }
  if (dispatchIfValid(editor, transaction)) return true;
  if (text !== undefined) return false;
  const paragraph = paragraphWithText(editor, '');
  if (!paragraph) return false;
  transaction = editor.state.createTransaction()
    .replaceNode(selection.nodePath, [paragraph])
    .setSelection(Selection.cursor([...selection.nodePath, 0], 0));
  return dispatchIfValid(editor, transaction);
}

function deleteInlineSibling(editor: Editor, path: readonly number[], index: number): boolean {
  if (index < 0) return false;
  const parentPath = path.slice(0, -1);
  const sibling = getNodeAtPath(editor.state.doc, parentPath).content[index];
  return Boolean(sibling?.type.isInline && !sibling.isText
    && replaceNodeSelection(editor, new NodeSelection(editor.state.doc, [...parentPath, index])));
}

function replaceCellSelection(editor: Editor, selection: CellSelection, text?: string): boolean {
  const paragraph = editor.state.schema.nodes.paragraph;
  const firstPath = selection.cellPaths[0];
  if (!paragraph || !firstPath) return false;
  const transaction = editor.state.createTransaction();
  try {
    selection.cellPaths.forEach((path, index) => {
      const cell = getNodeAtPath(transaction.doc, path);
      const value = text !== undefined && index === 0 ? text : '';
      transaction.replaceNode(path, [cell.copy([paragraph.create({}, [editor.state.schema.text(value)])])]);
    });
    if (text === undefined) {
      transaction.setSelection(new CellSelection(transaction.doc, selection.anchorCellPath, selection.headCellPath));
    } else {
      transaction.setSelection(Selection.cursor([...firstPath, 0, 0], text.length));
    }
  } catch {
    return false;
  }
  return dispatchIfValid(editor, transaction);
}

function insertTextAtGap(editor: Editor, selection: GapSelection, text: string): boolean {
  const paragraph = paragraphWithText(editor, text);
  if (!paragraph) return false;
  const { parentPath, index } = selection;
  const transaction = editor.state.createTransaction();
  if (!parentPath.length) transaction.replace(index, index, [paragraph]);
  else {
    const parent = getNodeAtPath(editor.state.doc, parentPath);
    transaction.replaceNode(parentPath, [parent.copy([
      ...parent.content.slice(0, index),
      paragraph,
      ...parent.content.slice(index),
    ])]);
  }
  transaction.setSelection(Selection.cursor([...parentPath, index, 0], text.length));
  return dispatchIfValid(editor, transaction);
}

function replaceSemanticSelection(editor: Editor, selection: AnySelection, text?: string): boolean {
  if (selection instanceof RangeSelection) {
    if (text === '' || text === undefined && selection.isCollapsed) return false;
    return replaceDocumentRange(editor, selection, text ?? '');
  }
  if (selection instanceof AllSelection) return replaceAllSelection(editor, text ?? '');
  if (selection instanceof NodeSelection) return replaceNodeSelection(editor, selection, text);
  if (selection instanceof CellSelection) return replaceCellSelection(editor, selection, text);
  if (selection instanceof GapSelection) return text === undefined ? false : insertTextAtGap(editor, selection, text);
  return false;
}

function replaceDocumentRange(editor: Editor, selection: RangeSelection, text: string): boolean {
  const before = editor.state.doc;
  try {
    const step = new ReplaceRangeStep(selection.structuralFrom, selection.structuralTo, text, editor.state.storedMarks);
    const transaction = editor.createTransaction().step(step);
    transaction.setSelection(selectionAtPosition(transaction.doc, step.getInsertionPosition(before), -1));
    if (selection.isCollapsed) transaction.setStoredMarks(editor.state.storedMarks);
    return dispatchIfValid(editor, transaction);
  } catch { return false; }
}

function prepareRangeCaret(editor: Editor): boolean {
  const selection = editor.state.selection;
  if (!(selection instanceof RangeSelection)) return true;
  return replaceDocumentRange(editor, selection, '') && editor.state.selection.kind === 'text';
}

function setSelectionAfterInserted(
  transaction: ReturnType<Editor['createTransaction']>,
  parentPath: readonly number[],
  index: number,
  content: readonly Node[],
): void {
  const selectedIndex = index + content.length - 1;
  const selectedPath = [...parentPath, selectedIndex];
  const selectedNode = getNodeAtPath(transaction.doc, selectedPath);
  const leaf = getTextLeaves(selectedNode).at(-1);
  if (leaf) transaction.setSelection(Selection.cursor([...selectedPath, ...leaf.path], leaf.node.text?.length ?? 0));
  else transaction.setSelection(selectionAtPosition(transaction.doc, nodeRangeAtPath(transaction.doc, selectedPath).to));
}

function replaceSemanticSelectionWithDocument(editor: Editor, selection: Exclude<AnySelection, Selection>, document: Node): boolean {
  if (selection instanceof RangeSelection) return editor.runCommandBatch(() => (
    (selection.isCollapsed || deleteSelection(editor)) && prepareRangeCaret(editor) && insertDocument(editor, document)
  ));
  const content = [...document.content];
  if (!content.length) return false;
  const transaction = editor.state.createTransaction();
  try {
    if (selection instanceof AllSelection) {
      transaction.replace(0, editor.state.doc.childCount, content);
      setSelectionAfterInserted(transaction, [], 0, content);
    } else if (selection instanceof NodeSelection) {
      const parentPath = selection.nodePath.slice(0, -1);
      const index = selection.nodePath.at(-1) as number;
      const selected = getNodeAtPath(editor.state.doc, selection.nodePath);
      const inline = content.length === 1
        && content[0]?.type === editor.state.schema.nodes.paragraph
        && content[0].content.every((node) => node.type.isInline)
        ? [...content[0].content]
        : null;
      if (selected.type.isInline && inline) {
        transaction.replaceNode(selection.nodePath, inline);
        const last = inline.at(-1);
        if (last?.isText) transaction.setSelection(Selection.cursor([...parentPath, index + inline.length - 1], last.text?.length ?? 0));
        else if (last) transaction.setSelection(new NodeSelection(transaction.doc, [...parentPath, index + inline.length - 1]));
      } else {
        transaction.replaceNode(selection.nodePath, content);
        setSelectionAfterInserted(transaction, parentPath, index, content);
      }
    } else if (selection instanceof GapSelection) {
      const { parentPath, index } = selection;
      if (!parentPath.length) transaction.replace(index, index, content);
      else {
        const parent = getNodeAtPath(editor.state.doc, parentPath);
        transaction.replaceNode(parentPath, [parent.copy([
          ...parent.content.slice(0, index),
          ...content,
          ...parent.content.slice(index),
        ])]);
      }
      setSelectionAfterInserted(transaction, parentPath, index, content);
    } else if (selection instanceof CellSelection) {
      const paragraph = editor.state.schema.nodes.paragraph;
      if (!paragraph) return false;
      const firstPath = selection.cellPaths[0] as readonly number[];
      [...selection.cellPaths].reverse().forEach((path) => {
        const cell = getNodeAtPath(transaction.doc, path);
        const cellContent = comparePaths(path, firstPath) === 0
          ? content
          : [paragraph.create({}, [editor.state.schema.text('')])];
        transaction.replaceNode(path, [cell.copy(cellContent)]);
      });
      const firstCell = getNodeAtPath(transaction.doc, firstPath);
      const leaf = getTextLeaves(firstCell).at(-1);
      if (leaf) transaction.setSelection(Selection.cursor([...firstPath, ...leaf.path], leaf.node.text?.length ?? 0));
      else transaction.setSelection(new NodeSelection(transaction.doc, [...firstPath, firstCell.childCount - 1]));
    } else return false;
  } catch {
    return false;
  }
  return dispatchIfValid(editor, transaction);
}

function textRangeForNode(doc: Node, path: readonly number[]): Selection | null {
  const leaves = getTextLeaves(getNodeAtPath(doc, path));
  const first = leaves[0];
  const last = leaves.at(-1);
  if (!first || !last) return null;
  return Selection.range(
    [...path, ...first.path],
    0,
    [...path, ...last.path],
    last.node.text?.length ?? 0,
  );
}

/** Exact block intersection for directed ranges, including empty carriers.
 * Text projections alone cannot describe a selected empty paragraph. */
function textBlockPathsBetween(doc: Node, from: number, to: number, includeCode = false, basePath: readonly number[] = []): number[][] {
  const paths: number[][] = [], collapsed = from === to;
  const visit = (node: Node, path: number[], before: number, root = false): void => {
    const after = before + node.nodeSize - (root ? 2 : 0);
    if (collapsed ? from < before || from > after : from >= after || to <= before) return;
    if (TEXT_BLOCKS.includes(node.type.name) || includeCode && node.type.name === 'code_block') {
      const contentFrom = before + (root ? 0 : 1), contentTo = after - (root ? 0 : 1);
      if (collapsed ? from >= contentFrom && from <= contentTo : from <= contentTo && to > contentFrom) paths.push(path);
      return;
    }
    if (node.isText || node.type.spec.atom) return;
    let position = before + (root ? 0 : 1);
    node.content.forEach((child, index) => { visit(child, [...path, index], position); position += child.nodeSize; });
  };
  visit(getNodeAtPath(doc, basePath), [...basePath], basePath.length ? nodeRangeAtPath(doc, basePath).from : 0, !basePath.length);
  return paths;
}

function selectedTextRanges(doc: Node, selection: AnySelection): readonly Selection[] {
  if (selection instanceof RangeSelection) return selection.textSelection && !selection.isCollapsed ? [selection.textSelection] : [];
  if (selection instanceof GapSelection) return [];
  if (selection instanceof CellSelection) {
    return selection.cellPaths
      .map((path) => textRangeForNode(doc, path))
      .filter((range): range is Selection => Boolean(range));
  }
  if (selection instanceof NodeSelection) {
    const range = textRangeForNode(doc, selection.nodePath);
    return range ? [range] : [];
  }
  if (selection instanceof AllSelection) {
    const leaves = getTextLeaves(doc);
    const first = leaves[0];
    const last = leaves.at(-1);
    return first && last
      ? [Selection.range(first.path, 0, last.path, last.node.text?.length ?? 0)]
      : [];
  }
  return selection.isCollapsed ? [] : [selection];
}

function selectedTextSegments(doc: Node, selection: AnySelection) {
  return selectedTextRanges(doc, selection).flatMap(({ path, endPath, from, to }) => (
    getTextRangeSegments(doc, path, from, endPath, to).filter((segment) => segment.to > segment.from)
  ));
}

function preserveTextSelectionAfterMark(
  transaction: ReturnType<Editor['createTransaction']>,
  selection: AnySelection,
  mapped: ReturnType<typeof mapMarkRangeSelection>,
): void {
  if (selection.kind === 'text' && mapped) {
    transaction.setSelection(Selection.range(mapped.startPath, 0, mapped.endPath, mapped.endOffset));
  }
}

class InlineSpliceStep extends ReplaceNodeStep {
  constructor(path: readonly number[], content: readonly Node[], private readonly offset: number, private readonly length: number, private readonly removed = 0) {
    super(path, content);
  }

  override getMap(doc: Node): StepMap {
    // New marks, clipboard fragments and inline images can split one run.
    // Keep the original characters on either side mapped to their authors.
    return new StepMap([textPointToPosition(doc, this.path, this.offset), this.removed, this.length]);
  }
}

export function insertText(editor: Editor, text: string): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  if (state.selection.kind !== 'text') return replaceSemanticSelection(editor, state.selection, text);
  if (!text) return false;
  const selection = textReplacementSelection(state.doc, state.selection);
  const { path, endPath, from, to } = selection;
  const target = getNodeAtPath(state.doc, path);
  if (!target.isText) return false;
  const transaction = state.createTransaction();
  if (state.selection.isCollapsed && !sameMarks(target.marks, state.storedMarks)) {
    const value = target.text ?? '';
    const index = path.at(-1) as number;
    const insertedPath = [...path.slice(0, -1), index + (from > 0 ? 1 : 0)];
    transaction
      .step(new InlineSpliceStep(path, [
        ...(from ? [target.withText(value.slice(0, from))] : []),
        state.schema.text(text, state.storedMarks),
        ...(from < value.length ? [target.withText(value.slice(from))] : []),
      ], from, text.length))
      .setStoredMarks(state.storedMarks);
    return dispatchTextSelection(editor, transaction, insertedPath, text.length, text.length);
  }
  if (selection.isSingleText) transaction.replaceText(path, from, to, text);
  else transaction.replaceTextRange(path, from, endPath, to, text);
  // Range replacement inherits the insertion leaf's marks. Infer the new
  // caret marks from that result instead of pinning the range's cleared marks.
  if (state.selection.isCollapsed) transaction.setStoredMarks(state.storedMarks);
  return dispatchTextSelection(editor, transaction, path, from + text.length, from + text.length);
}

/** Inserts clipboard-style text and turns line boundaries into real blocks when possible. */
export function insertPlainText(editor: Editor, text: string): boolean {
  if (!editor.editable || text === '') return false;
  const normalized = text.replace(/\r\n?/g, '\n');
  if (normalized.includes('\n') && editor.state.selection.kind !== 'text') {
    const paragraph = editor.state.schema.nodes.paragraph;
    if (!paragraph) return insertText(editor, normalized);
    const document = editor.state.schema.topNodeType.create({}, normalized.split('\n').map((line) => (
      paragraph.create({}, [editor.state.schema.text(line)])
    )));
    return replaceSemanticSelectionWithDocument(editor, editor.state.selection, document);
  }
  const block = editor.state.doc.content[editor.state.selection.path[0]];
  if (!normalized.includes('\n') || block?.type.spec.code || editor.state.selection.path.length !== 2) {
    return insertText(editor, normalized);
  }
  // Direct calls and the browser clipboard share one history and filter boundary.
  return editor.runCommandBatch(() => {
    const [first, ...rest] = normalized.split('\n');
    if (first) {
      if (!insertText(editor, first)) return false;
    } else if (!editor.state.selection.isCollapsed && !deleteSelection(editor)) return false;
    for (const line of rest) {
      if (!splitBlock(editor) || (line && !insertText(editor, line))) return false;
    }
    return true;
  });
}

export function deleteSelection(editor: Editor): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  if (state.selection.kind !== 'text') return replaceSemanticSelection(editor, state.selection);
  const { path, endPath, from, to } = state.selection;
  if (state.selection.isCollapsed) return false;
  const transaction = state.createTransaction();
  if (state.selection.isSingleText) transaction.replaceText(path, from, to, '');
  else transaction.replaceTextRange(path, from, endPath, to, '');
  return dispatchTextSelection(editor, transaction, path, from, from);
}

export function deleteBackward(editor: Editor): boolean {
  return deleteAtCaret(editor, true);
}

export function deleteForward(editor: Editor): boolean {
  return deleteAtCaret(editor, false);
}

function deleteAtCaret(editor: Editor, backward: boolean): boolean {
  if (!editor.editable) return false;
  const { selection, doc } = editor.state;
  if (!selection.isCollapsed) return deleteSelection(editor);
  if (selection instanceof RangeSelection) return editor.runCommandBatch(() => prepareRangeCaret(editor) && deleteAtCaret(editor, backward));
  if (selection instanceof GapSelection) {
    const { parentPath, index } = selection;
    const target = backward ? index - 1 : index;
    if (target < 0 || target >= getNodeAtPath(doc, parentPath).childCount) return false;
    return replaceNodeSelection(editor, new NodeSelection(doc, [...parentPath, target]));
  }
  const { path, from } = selection;
  const deleted = deleteTextGrapheme(editor, path, from, backward);
  if (deleted !== undefined) return deleted;
  const direction = backward ? -1 : 1;
  const sibling = path.at(-1)! + direction;
  if (deleteInlineSibling(editor, path, sibling)) return true;

  // Delete only the marker at a block edge. The transaction maps the
  // caret into the same paragraph even when its index shifts backward.
  if (path.length >= 2) {
    const parentPath = path.slice(0, -2);
    const parent = getNodeAtPath(doc, parentPath);
    const index = path.at(-2)!;
    const marker = parent.content[index + direction];
    if (marker?.type.name === 'page_break' && marker.type.spec.atom && !marker.childCount
      && (backward ? sibling < 0 : sibling === parent.child(index).childCount)) {
      return dispatchIfValid(editor, editor.createTransaction().replaceNode([...parentPath, index + direction]));
    }
  }

  const leaves = getTextLeaves(doc);
  const index = leaves.findIndex((leaf) => comparePaths(leaf.path, path) === 0);
  const adjacent = leaves[index + direction];
  if (!adjacent) return backward && joinBackward(editor);
  if (path.length === adjacent.path.length && path.slice(0, -1).every((part, i) => part === adjacent.path[i])) return false;
  return backward ? joinBackward(editor) : joinForward(editor);
}

export function setContent(editor: Editor, content: Node): boolean {
  if (content.type !== editor.state.schema.topNodeType) throw new Error('Invalid content');
  const transaction = editor.state.createTransaction()
    .replaceDocument(content)
    .setMeta('content$replace', true);
  return editor.dispatch(transaction);
}

// Fill the existing empty text block, then append the remaining siblings.
// Deleting its opening token would detach text a peer typed at that caret.
class FillBlockStep extends ReplaceNodeStep {
  override getMap(doc: Node): StepMap {
    const { from, to } = nodeRangeAtPath(doc, this.path);
    const [first, ...rest] = this.content;
    const ranges = [from + 1, 0, first.nodeSize - 2];
    if (rest.length) ranges.push(to, 0, rest.reduce((size, node) => size + node.nodeSize, 0));
    return new StepMap(ranges);
  }
}

// A block paste splits the existing paragraph around the inserted blocks.
// Map only the two boundary tokens and the new content so bookmarks and
// shared text on both sides keep their original character identities.
class BlockPasteStep extends ReplaceNodeStep {
  constructor(path: readonly number[], content: readonly Node[], private readonly textIndex: number, private readonly offset: number) {
    super(path, content);
  }

  getRetainedSplit() {
    return {
      textPath: [...this.path, this.textIndex],
      rightTextPath: [...this.path.slice(0, -1), this.path.at(-1)! + this.content.length - 1, 0],
      offset: this.offset,
    };
  }

  override getMap(doc: Node): StepMap {
    const position = textPointToPosition(doc, this.getRetainedSplit().textPath, this.offset);
    const inserted = this.content.slice(1, -1).reduce((size, block) => size + block.nodeSize, 2);
    return new StepMap([position, 0, inserted]);
  }
}

/** Inserts a parsed document fragment while preserving inline marks and block structure. */
export function insertDocument(editor: Editor, document: Node): boolean {
  if (!editor.editable || document.type !== editor.state.schema.topNodeType || !document.childCount) return false;
  if (document.childCount === 1 && document.child(0).type.name === 'table'
    && (editor.state.selection instanceof CellSelection || editor.state.selection instanceof Selection && editor.state.selection.isCollapsed)) {
    const selection = editor.state.selection;
    let inCell = selection instanceof CellSelection;
    for (let size = selection.path.length; size > 0 && !inCell; size--) {
      const name = getNodeAtPath(editor.state.doc, selection.path.slice(0, size)).type.name;
      inCell = name === 'table_cell' || name === 'table_header';
    }
    if (inCell) return pasteTableCells(editor, document.child(0));
  }
  if (editor.state.selection.kind !== 'text') {
    return replaceSemanticSelectionWithDocument(editor, editor.state.selection, document);
  }
  // Direct callers need the same atomic replacement as the clipboard path.
  if (!editor.state.selection.isCollapsed) {
    return editor.runCommandBatch(() => deleteSelection(editor) && insertAtTextCaret(editor, document));
  }
  return insertAtTextCaret(editor, document);
}

function insertAtTextCaret(editor: Editor, document: Node): boolean {
  const { state } = editor;
  const { path, from } = state.selection;
  const target = getNodeAtPath(state.doc, path);
  if (!target.isText) return false;
  const blocks = [...document.content];
  const single = blocks.length === 1 ? blocks[0] : undefined;
  const parent = getNodeAtPath(state.doc, path.slice(0, -1));
  const defaults = single && single.type.spec.attrs || {};
  // HTML import wraps an inline clipboard fragment in the schema's paragraph.
  // Only unwrap that known text container. Atomic/leaf blocks have no children,
  // so a generic `every(isInline)` check is vacuously true and used to report a
  // successful paste while silently inserting nothing.
  // Authored block attributes must stay on their paragraph rather than vanish
  // when its inline content joins the destination text.
  if (single && (single.type === state.schema.nodes.paragraph || single.type === state.schema.nodes.html_flow)
    && Object.entries(single.attrs).every(([name, value]) => (
      name === 'dir' && value === 'auto'
      || name === 'align' && !single.attrs.alignExplicit && ['left', 'start'].includes(String(value))
      || JSON.stringify(value) === JSON.stringify(defaults[name] && defaults[name].default)
    ))
    && single.content.every((node) => node.type.isInline)
    && parent.content.every((node) => node.type.isInline)) {
    const text = target.text ?? '';
    const prefix = text.slice(0, from);
    const suffix = text.slice(from);
    const lastInserted = single.content.at(-1);
    const content = [
      ...(prefix ? [target.withText(prefix)] : []),
      ...single.content,
      ...(suffix ? [target.withText(suffix)]
        : lastInserted && !lastInserted.isText ? [state.schema.text('')] : []),
    ];
    if (!content.length) content.push(target.withText(''));
    const insertedSize = single.content.reduce((size, child) => size + child.nodeSize, 0);
    const transaction = state.createTransaction().step(new InlineSpliceStep(path, content, from, insertedSize));
    if (lastInserted) {
      const index = (path.at(-1) as number) + (prefix ? 1 : 0) + single.content.length - 1;
      transaction.setSelection(Selection.cursor([...path.slice(0, -1), index + (lastInserted.isText ? 0 : 1)],
        lastInserted.isText ? lastInserted.text?.length ?? 0 : 0));
      if (!suffix && !lastInserted.isText) transaction.setStoredMarks(state.storedMarks);
    }
    return editor.dispatch(transaction);
  }

  const blockPath = path.slice(0, -1);
  const containerPath = blockPath.slice(0, -1);
  const blockIndex = blockPath.at(-1) as number;
  if (blockPath.length && TEXT_BLOCKS.includes(parent.type.name)
    && parent.content.every(child => child.isText && child.nodeSize === 0)) {
    const transaction = state.createTransaction();
    if (TEXT_BLOCKS.includes(blocks[0].type.name) && blocks[0].content[0]?.isText) {
      transaction.step(new FillBlockStep(blockPath, blocks));
    } else transaction.replaceNode(blockPath, blocks);
    setSelectionAfterInserted(transaction, containerPath, blockIndex, blocks);
    return dispatchIfValid(editor, transaction);
  }
  if (blockPath.length) {
    const textIndex = path.at(-1) as number;
    const block = getNodeAtPath(state.doc, blockPath);
    const value = target.text ?? '';
    const left = block.copy([...block.content.slice(0, textIndex), target.withText(value.slice(0, from))]);
    const following = block.content.slice(textIndex + 1);
    // At a run boundary the next text already supplies a caret. A synthetic
    // empty run here would put the caret outside the surviving formatting.
    const right = block.type.create(block.attrs, from === value.length && following[0]?.isText
      ? following : [target.withText(value.slice(from)), ...following]);
    const transaction = state.createTransaction().step(new BlockPasteStep(blockPath, [left, ...blocks, right], textIndex, from));
    const lastInserted = blocks.at(-1);
    if (lastInserted) {
      const leaf = getTextLeaves(lastInserted).at(-1);
      if (leaf) transaction.setSelection(Selection.cursor([
        ...containerPath,
        blockIndex + blocks.length,
        ...leaf.path,
      ], leaf.node.text?.length ?? 0));
    }
    return dispatchIfValid(editor, transaction);
  }

  const index = (path[0] as number) + 1;
  const transaction = state.createTransaction().replace(index, index, blocks);
  const landing = getTextLeaves(blocks.at(-1) as Node).at(-1);
  if (landing) transaction.setSelection(Selection.cursor([index + blocks.length - 1, ...landing.path], landing.node.text?.length ?? 0));
  editor.dispatch(transaction);
  return true;
}

/** Inserts any schema-owned block after the block containing the current selection. */
export function insertNode(editor: Editor, node: Node): boolean {
  if (!editor.editable || node.type.schema !== editor.state.schema || !node.isBlock) return false;
  if (editor.state.selection.kind !== 'text') {
    const document = editor.state.schema.topNodeType.create({}, [node]);
    return replaceSemanticSelectionWithDocument(editor, editor.state.selection, document);
  }
  const index = (editor.state.selection.endPath[0] ?? editor.state.doc.childCount - 1) + 1;
  const relativeTextPath = firstTextPath(node);
  const needsTrailingTextBlock = !relativeTextPath && Boolean(editor.state.schema.nodes.paragraph);
  const inserted = needsTrailingTextBlock
    ? [node, editor.state.schema.node('paragraph', {}, [editor.state.schema.text('')])]
    : [node];
  const transaction = editor.state.createTransaction().replace(index, index, inserted);
  if (relativeTextPath) transaction.setSelection(Selection.cursor([index, ...relativeTextPath], 0));
  else if (needsTrailingTextBlock) transaction.setSelection(Selection.cursor([index + 1, 0], 0));
  return editor.dispatch(transaction);
}

export function selectText(editor: Editor, path: readonly number[], from: number, to = from): boolean {
  editor.dispatch(editor.state.createTransaction().setSelection(new Selection(path, from, to)));
  return true;
}

export function selectTextRange(
  editor: Editor,
  startPath: readonly number[],
  from: number,
  endPath: readonly number[],
  to: number,
): boolean {
  try { editor.dispatch(editor.state.createTransaction().setSelection(Selection.range(startPath, from, endPath, to))); }
  catch { return false; }
  return true;
}

export function selectNode(editor: Editor, path: readonly number[]): boolean {
  try { editor.dispatch(editor.state.createTransaction().setSelection(new NodeSelection(editor.state.doc, path))); }
  catch { return false; }
  return true;
}

export function selectGap(editor: Editor, position: number, association: -1 | 1 = 1): boolean {
  try { editor.dispatch(editor.state.createTransaction().setSelection(new GapSelection(editor.state.doc, position, association))); }
  catch { return false; }
  return true;
}

export function selectAll(editor: Editor): boolean {
  editor.dispatch(editor.state.createTransaction().setSelection(new AllSelection(editor.state.doc)));
  return true;
}

export function selectCells(editor: Editor, anchorCellPath: readonly number[], headCellPath: readonly number[] = anchorCellPath): boolean {
  try {
    editor.dispatch(editor.state.createTransaction().setSelection(new CellSelection(editor.state.doc, anchorCellPath, headCellPath)));
  } catch {
    return false;
  }
  return true;
}

export type SelectionDirection = 'backward' | 'forward';
export type CellSelectionDirection = 'left' | 'right' | 'up' | 'down';

function moveToNodeEdge(editor: Editor, path: readonly number[], direction: SelectionDirection): boolean {
  const node = getNodeAtPath(editor.state.doc, path);
  const leaves = getTextLeaves(node);
  const leaf = direction === 'backward' ? leaves.at(-1) : leaves[0];
  if (!leaf) {
    editor.dispatch(editor.state.createTransaction().setSelection(new NodeSelection(editor.state.doc, path)));
    return true;
  }
  const offset = direction === 'backward' ? leaf.node.text?.length ?? 0 : 0;
  editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([...path, ...leaf.path], offset)));
  return true;
}

/** Moves between a text boundary, an adjacent whole-node target, a node selection, and a gap. */
export function selectAdjacentNode(editor: Editor, direction: SelectionDirection): boolean {
  const { state } = editor;
  const selection = state.selection;
  if (selection instanceof GapSelection) {
    const parent = getNodeAtPath(state.doc, selection.parentPath);
    const index = direction === 'backward' ? selection.index - 1 : selection.index;
    if (index < 0 || index >= parent.childCount) return false;
    editor.dispatch(state.createTransaction().setSelection(new NodeSelection(state.doc, [...selection.parentPath, index])));
    return true;
  }
  if (selection instanceof NodeSelection) {
    const parentPath = selection.nodePath.slice(0, -1);
    const parent = getNodeAtPath(state.doc, parentPath);
    const index = selection.nodePath.at(-1) as number;
    const nextIndex = direction === 'backward' ? index - 1 : index + 1;
    if (nextIndex >= 0 && nextIndex < parent.childCount) {
      return moveToNodeEdge(editor, [...parentPath, nextIndex], direction);
    }
    return selectGap(editor, direction === 'backward' ? selection.structuralFrom : selection.structuralTo, direction === 'backward' ? -1 : 1);
  }
  if (selection.kind !== 'text' || !selection.isCollapsed || selection.path.length < 2) return false;
  const blockPath = [selection.path[0] as number];
  const block = getNodeAtPath(state.doc, blockPath);
  const leaves = getTextLeaves(block);
  const edge = direction === 'backward' ? leaves[0] : leaves.at(-1);
  if (!edge || comparePaths(selection.path, [...blockPath, ...edge.path]) !== 0) return false;
  const atBoundary = direction === 'backward'
    ? selection.from === 0
    : selection.to === (edge.node.text?.length ?? 0);
  if (!atBoundary) return false;
  const blockIndex = blockPath[0] as number;
  const candidateIndex = direction === 'backward' ? blockIndex - 1 : blockIndex + 1;
  if (candidateIndex < 0 || candidateIndex >= state.doc.childCount) return false;
  const candidate = state.doc.child(candidateIndex);
  if (!candidate.type.spec.atom && !candidate.type.spec.selectable) return false;
  editor.dispatch(state.createTransaction().setSelection(new NodeSelection(state.doc, [candidateIndex])));
  return true;
}

function currentCellPath(editor: Editor): readonly number[] | null {
  const selection = editor.state.selection;
  if (selection instanceof CellSelection) return selection.headCellPath;
  for (let length = selection.path.length; length > 0; length -= 1) {
    const path = selection.path.slice(0, length);
    if (['table_cell', 'table_header'].includes(getNodeAtPath(editor.state.doc, path).type.name)) return path;
  }
  return null;
}

/** Extends a rectangular cell selection from its stable anchor. */
export function extendCellSelection(editor: Editor, direction: CellSelectionDirection): boolean {
  const head = currentCellPath(editor);
  if (!head || head.length < 3) return false;
  const tablePath = head.slice(0, -2);
  const table = getNodeAtPath(editor.state.doc, tablePath);
  if (table.type.name !== 'table') return false;
  const map = TableMap.create(table, tablePath);
  const current = map.cellInfo(head);
  if (!current) return false;
  const nextRow = current.row + (direction === 'up' ? -1 : direction === 'down' ? current.rowspan : 0);
  const nextColumn = current.column + (direction === 'left' ? -1 : direction === 'right' ? current.colspan : 0);
  const target = map.cellAt(nextRow, nextColumn);
  if (!target) return false;
  const anchor = editor.state.selection instanceof CellSelection
    ? editor.state.selection.anchorCellPath
    : head;
  return selectCells(editor, anchor, target.path);
}

export function isMarkActive(editor: Editor, markName: string): boolean {
  try {
    const { state } = editor;
    if (state.selection instanceof GapSelection) return false;
    if (state.selection.isCollapsed) return state.storedMarks.some((mark) => mark.type.name === markName);
    const segments = selectedTextSegments(state.doc, state.selection);
    return segments.length > 0 && segments.every((segment) => segment.node.marks.some((mark) => mark.type.name === markName));
  } catch {
    return false;
  }
}

export function setLink(editor: Editor, href: string, attrs: Omit<Attributes, 'href'> = {}): boolean {
  if (!editor.editable || editor.state.selection.isCollapsed) return false;
  const value = href.trim();
  const { state } = editor;
  const markType = state.schema.marks.link;
  if (!markType || !isSafeLinkHref(value, markType.spec.linkProtocols)) return false;
  const ranges = selectedTextRanges(state.doc, state.selection);
  if (!ranges.length) return false;
  const primary = ranges[0] as Selection;
  const mapped = mapMarkRangeSelection(state.doc, primary.path, primary.from, primary.endPath, primary.to);
  const transaction = state.createTransaction();
  [...ranges].reverse().forEach(({ path, endPath, from, to }) => {
    transaction.addMarkRange(path, from, endPath, to, markType.create({ href: value, title: '', target: '_blank', ...attrs }));
  });
  preserveTextSelectionAfterMark(transaction, state.selection, mapped);
  return editor.dispatch(transaction);
}

export function unsetLink(editor: Editor): boolean {
  if (!editor.editable || editor.state.selection.isCollapsed) return false;
  const { state } = editor;
  const markType = state.schema.marks.link;
  if (!markType) return false;
  const ranges = selectedTextRanges(state.doc, state.selection);
  if (!ranges.length) return false;
  const primary = ranges[0] as Selection;
  const mapped = mapMarkRangeSelection(state.doc, primary.path, primary.from, primary.endPath, primary.to);
  const transaction = state.createTransaction();
  [...ranges].reverse().forEach(({ path, endPath, from, to }) => {
    transaction.removeMarkRange(path, from, endPath, to, markType);
  });
  preserveTextSelectionAfterMark(transaction, state.selection, mapped);
  return editor.dispatch(transaction);
}

export function toggleMark(editor: Editor, markName: string): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  const markType = state.schema.marks[markName];
  if (!markType) return false;
  if (state.selection.isCollapsed) {
    if (state.selection.kind !== 'text' && !(state.selection instanceof RangeSelection)) return false;
    const active = state.storedMarks.some((mark) => mark.type === markType);
    const marks = active
      ? state.storedMarks.filter((mark) => mark.type !== markType)
      : [...state.storedMarks.filter((mark) => mark.type !== markType), markType.create()];
    editor.dispatch(state.createTransaction().setStoredMarks(marks));
    return true;
  }
  const ranges = selectedTextRanges(state.doc, state.selection);
  const segments = selectedTextSegments(state.doc, state.selection);
  if (!segments.length) return false;
  const activeAcrossRange = segments.every((segment) => segment.node.marks.some((mark) => mark.type === markType));
  const existing = markType.spec.retainAttributesOnToggle && segments.find(segment => segment.node.marks.some(mark => mark.type === markType));
  const markToApply = existing ? existing.node.marks.find(mark => mark.type === markType) : undefined;
  const primary = ranges[0] as Selection;
  const mapped = mapMarkRangeSelection(state.doc, primary.path, primary.from, primary.endPath, primary.to);
  const transaction = state.createTransaction();
  [...ranges].reverse().forEach(({ path, endPath, from, to }) => {
    if (activeAcrossRange) transaction.removeMarkRange(path, from, endPath, to, markType);
    else transaction.addMarkRange(path, from, endPath, to, markToApply ?? markType.create());
  });
  preserveTextSelectionAfterMark(transaction, state.selection, mapped);
  editor.dispatch(transaction);
  return true;
}

/** Applies or replaces an attributed mark without toggling it off. */
export function setMark(editor: Editor, markName: string, attrs: Attributes = {}): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  const markType = state.schema.marks[markName];
  if (!markType) return false;
  let mark: Mark;
  try { mark = markType.create(attrs); }
  catch { return false; }
  if (state.selection.isCollapsed) {
    if (state.selection.kind !== 'text' && !(state.selection instanceof RangeSelection)) return false;
    editor.dispatch(state.createTransaction().setStoredMarks([
      ...state.storedMarks.filter((existing) => existing.type !== markType),
      mark,
    ]));
    return true;
  }
  const ranges = selectedTextRanges(state.doc, state.selection);
  if (!ranges.length) return false;
  const primary = ranges[0] as Selection;
  const mapped = mapMarkRangeSelection(state.doc, primary.path, primary.from, primary.endPath, primary.to);
  const transaction = state.createTransaction();
  [...ranges].reverse().forEach(({ path, endPath, from, to }) => transaction.addMarkRange(path, from, endPath, to, mark));
  preserveTextSelectionAfterMark(transaction, state.selection, mapped);
  editor.dispatch(transaction);
  return true;
}

export function unsetMark(editor: Editor, markName: string): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  const markType = state.schema.marks[markName];
  if (!markType) return false;
  if (state.selection.isCollapsed) {
    if (state.selection.kind !== 'text' && !(state.selection instanceof RangeSelection)) return false;
    editor.dispatch(state.createTransaction().setStoredMarks(state.storedMarks.filter((mark) => mark.type !== markType)));
    return true;
  }
  const ranges = selectedTextRanges(state.doc, state.selection);
  if (!ranges.length) return false;
  const primary = ranges[0] as Selection;
  const mapped = mapMarkRangeSelection(state.doc, primary.path, primary.from, primary.endPath, primary.to);
  const transaction = state.createTransaction();
  [...ranges].reverse().forEach(({ path, endPath, from, to }) => transaction.removeMarkRange(path, from, endPath, to, markType));
  preserveTextSelectionAfterMark(transaction, state.selection, mapped);
  editor.dispatch(transaction);
  return true;
}

/** Removes the marks present in the selected text in one undoable edit. */
export function unsetAllMarks(editor: Editor): boolean {
  if (!editor.editable || editor.state.selection.isCollapsed) return false;
  const marks = new Set(selectedTextSegments(editor.state.doc, editor.state.selection)
    .flatMap(segment => segment.node.marks.map(mark => mark.type.name)));
  return marks.size > 0 && editor.runCommandBatch(() => [...marks].every(name => unsetMark(editor, name)));
}

export function setTextAlignment(editor: Editor, align: 'left' | 'center' | 'right' | 'justify' | 'start' | 'end'): boolean {
  return typeof align === 'string' && textAlignmentAttribute.validate(align) && setTextBlockAttribute(editor, 'align', align);
}

/** Set base direction without rewriting text or implicitly changing alignment.
 * Pass undefined to remove the override. Use start/end alignment separately
 * when text should align with its reading direction.
 */
export function setTextDirection(editor: Editor, dir: 'ltr' | 'rtl' | 'auto' | undefined): boolean {
  if (!textDirectionAttribute.validate(dir)) return false;
  const selection = editor.state.selection;
  if (selection instanceof NodeSelection) {
    const node = getNodeAtPath(editor.state.doc, selection.nodePath);
    if (node.type.spec.attrs?.dir) {
      if (!editor.editable || node.attrs.dir === dir && node.attrs.directionGroup === undefined) return false;
      const attrs: Attributes = { ...node.attrs, dir, directionGroup: undefined };
      try { node.type.create(attrs, node.content, node.text, node.marks); }
      catch { return false; }
      return editor.dispatch(editor.createTransaction().setNodeAttrs(selection.nodePath, attrs));
    }
  }
  return setTextBlockAttribute(editor, 'dir', dir);
}

function setTextBlockAttribute(editor: Editor, attribute: 'align' | 'dir', value: unknown): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  const { selection } = state;
  if (selection instanceof GapSelection) return false;
  const paths: number[][] = [];
  const start = selection.path.slice(0, -1);
  const end = selection.endPath.slice(0, -1);
  const contains = (parent: readonly number[], child: readonly number[]) => (
    parent.length <= child.length && parent.every((value, index) => child[index] === value)
  );
  const visit = (node: Node, path: number[]) => {
    if (selection.kind === 'text') {
      // Skip unrelated subtrees. A range ending at the next block's very
      // beginning does not format that otherwise unselected block.
      if (comparePaths(path, start) < 0 && !contains(path, start)) return;
      if (comparePaths(path, end) > 0 && !contains(end, path)) return;
      if (!selection.isCollapsed && comparePaths(start, end) !== 0
        && comparePaths(path, end) === 0 && selection.to === 0 && selection.endPath.at(-1) === 0) return;
    }
    if (TEXT_BLOCKS.includes(node.type.name) || attribute === 'dir' && node.type.name === 'code_block') {
      const explicit = attribute === 'align' && node.type.spec.attrs?.alignExplicit;
      if ((attribute === 'align' || node.type.spec.attrs?.dir)
        && (node.attrs[attribute] !== value || attribute === 'dir' && node.attrs.directionGroup !== undefined
          || (explicit && node.attrs.alignExplicit !== (value === 'left' ? true : undefined)))) paths.push(path);
      return;
    }
    if (!node.type.spec.atom) node.content.forEach((child, index) => visit(child, [...path, index]));
  };
  const roots = selection instanceof RangeSelection ? textBlockPathsBetween(state.doc, selection.structuralFrom, selection.structuralTo, attribute === 'dir')
    : selection instanceof CellSelection ? selection.cellPaths
    : selection instanceof NodeSelection ? [selection.nodePath] : [[]];
  roots.forEach(path => visit(getNodeAtPath(state.doc, path), [...path]));
  if (!paths.length) return false;
  const transaction = state.createTransaction();
  try {
    paths.forEach(path => {
      const node = getNodeAtPath(state.doc, path);
      const attrs = { ...node.attrs, [attribute]: value };
      if (attribute === 'dir') attrs.directionGroup = undefined;
      if (attribute === 'align' && node.type.spec.attrs?.alignExplicit) attrs.alignExplicit = value === 'left' ? true : undefined;
      node.type.create(attrs, node.content);
      transaction.setNodeAttrs(path, attrs);
    });
  } catch { return false; }
  return editor.dispatch(transaction);
}

/** Inserts a semantic hard-break node and leaves an editable text cursor after it. */
export function insertHardBreak(editor: Editor): boolean {
  if (!editor.editable) return false;
  if (editor.state.selection instanceof RangeSelection) return editor.runCommandBatch(() => {
    if (!editor.state.selection.isCollapsed && !deleteSelection(editor)) return false;
    return prepareRangeCaret(editor) && insertHardBreak(editor);
  });
  if (editor.state.selection instanceof GapSelection) return editor.runCommandBatch(() => (
    insertTextAtGap(editor, editor.state.selection as GapSelection, '') && insertHardBreak(editor)
  ));
  if (!editor.state.selection.isCollapsed && !editor.state.selection.isSingleText) {
    return editor.runCommandBatch(() => deleteSelection(editor) && insertHardBreak(editor));
  }
  const { state } = editor;
  const { path, from, to } = state.selection;
  const target = getNodeAtPath(state.doc, path);
  const hardBreak = state.schema.nodes.hard_break;
  if (!target.isText || !hardBreak) return false;
  const value = target.text ?? '';
  const before = value.slice(0, from);
  const after = value.slice(to);
  const index = path.at(-1) as number;
  const lineBreak = hardBreak.create({}, [], undefined, state.storedMarks);
  const replacement = [
    ...(before ? [target.withText(before)] : []),
    lineBreak,
    from !== to && after ? target.withText(after) : state.schema.text(after, state.storedMarks),
  ];
  const landing = [...path.slice(0, -1), index + (before ? 2 : 1)];
  const transaction = state.createTransaction();
  // Only use a whole-run replacement when the active formatting
  // intentionally changes the text after a collapsed caret.
  if (from === to && after && !target.withText(after).eq(replacement.at(-1)!)) transaction.replaceNode(path, replacement);
  else transaction.step(new InlineSpliceStep(path, replacement, from, lineBreak.nodeSize, to - from));
  return editor.dispatch(transaction.setStoredMarks(state.storedMarks).setSelection(Selection.cursor(landing, 0)));
}

export function setBlockType(editor: Editor, typeName: string, attrs: Attributes = {}): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  if (state.selection instanceof GapSelection) return false;
  const type = state.schema.nodes[typeName];
  if (!type || !type.isBlock) return false;
  const selection = state.selection;
  let blockPaths: number[][];
  if (selection instanceof NodeSelection) blockPaths = [[...selection.nodePath]];
  else if (selection instanceof CellSelection) blockPaths = selection.cellPaths.flatMap(path => {
    const range = nodeRangeAtPath(state.doc, path);
    return textBlockPathsBetween(state.doc, range.from, range.to, false, path);
  });
  else if (selection instanceof AllSelection) blockPaths = textBlockPathsBetween(state.doc, 0, state.doc.nodeSize - 2);
  else if (selection instanceof RangeSelection) blockPaths = textBlockPathsBetween(state.doc, selection.structuralFrom, selection.structuralTo);
  else blockPaths = textBlockPathsBetween(state.doc,
    textPointToPosition(state.doc, selection.path, selection.from), textPointToPosition(state.doc, selection.endPath, selection.to));
  if (!blockPaths.length) return false;
  const transaction = state.createTransaction();
  try {
    for (const blockPath of blockPaths) {
      const block = getNodeAtPath(transaction.doc, blockPath);
      if (!TEXT_BLOCKS.includes(block.type.name)) return false;
      const emphasis = block.attrs.emphasis === 'explicit' && type.spec.attrs?.emphasis ? { emphasis: 'explicit' } : {};
      const layout = block.attrs.layout !== undefined && type.spec.attrs?.layout ? { layout: block.attrs.layout } : {};
      const direction = block.attrs.dir !== undefined && type.spec.attrs?.dir ? { dir: block.attrs.dir } : {};
      const sharedDirection = block.attrs.directionGroup !== undefined && type.spec.attrs?.directionGroup ? { directionGroup: block.attrs.directionGroup } : {};
      const alignment = block.attrs.align !== undefined && type.spec.attrs?.align ? { align: block.attrs.align } : {};
      const explicitAlignment = block.attrs.alignExplicit === true && type.spec.attrs?.alignExplicit ? { alignExplicit: true } : {};
      const presentation = ['emphasis', 'layout', 'dir', 'directionGroup', 'align', 'alignExplicit'];
      const metadata = Object.fromEntries(Object.entries(block.attrs).filter(([name]) => !presentation.includes(name)
        && (!Object.hasOwn(block.type.spec.attrs ?? {}, name) || Object.hasOwn(type.spec.attrs ?? {}, name))));
      transaction.step(new SetBlockTypeStep(blockPath, type.create({ ...metadata, ...emphasis, ...layout, ...direction,
        ...sharedDirection, ...alignment, ...explicitAlignment, ...attrs }, block.content, undefined, block.marks)));
    }
    state.schema.validate(transaction.doc);
    if (selection instanceof NodeSelection) transaction.setSelection(new NodeSelection(transaction.doc, selection.nodePath));
    else if (selection instanceof RangeSelection) transaction.setSelection(new RangeSelection(transaction.doc, selection.anchor, selection.head));
    else if (selection instanceof CellSelection) transaction.setSelection(new CellSelection(transaction.doc, selection.anchorCellPath, selection.headCellPath));
    else if (selection instanceof AllSelection) transaction.setSelection(new AllSelection(transaction.doc));
    else transaction.setSelection(new Selection(selection.path, selection.from, selection.to, selection.endPath));
  } catch { return false; }
  return editor.dispatch(transaction);
}

export function insertBlock(editor: Editor, typeName: string, attrs: Attributes = {}, text = ''): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  const type = state.schema.nodes[typeName];
  if (!type || !type.isBlock) return false;
  const content = type.spec.atom ? [] : [state.schema.text(text)];
  let block: Node;
  try { block = type.create(attrs, content); }
  catch { return false; }
  const inserted = insertNode(editor, block);
  if (inserted && !type.spec.atom && text) {
    const path = editor.state.selection.path;
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor(path, text.length)));
  }
  return inserted;
}

export function insertImage(editor: Editor, attrs: ImageAttributes): boolean {
  const image = createImageNode(editor, attrs);
  return image ? insertNode(editor, image) : false;
}

/** Inserts an atomic image between text fragments without changing the surrounding block. */
export function insertInlineImage(
  editor: Editor,
  attrs: ImageAttributes,
  selection?: Selection,
  selectInserted = true,
): boolean {
  const targetSelection = selection ?? (editor.state.selection instanceof Selection ? editor.state.selection : null);
  if (!editor.editable || !targetSelection?.isSingleText || !targetSelection.path.length) return false;
  const image = createImageNode(editor, attrs, true);
  if (!image) return false;
  let target: Node;
  try { target = getNodeAtPath(editor.state.doc, targetSelection.path); }
  catch { return false; }
  if (!target.isText) return false;
  const value = target.text ?? '';
  if (targetSelection.to > value.length) return false;
  const index = targetSelection.path.at(-1) as number;
  const before = value.slice(0, targetSelection.from);
  const after = value.slice(targetSelection.to);
  const replacement = [
    ...(before ? [target.withText(before)] : []),
    image,
    target.withText(after),
  ];
  const imagePath = [...targetSelection.path.slice(0, -1), index + (before ? 1 : 0)];
  try {
    const transaction = editor.state.createTransaction().step(new InlineSpliceStep(
      targetSelection.path, replacement, targetSelection.from, image.nodeSize, targetSelection.to - targetSelection.from,
    ));
    if (selectInserted) transaction.setSelection(new NodeSelection(transaction.doc, imagePath));
    editor.state.schema.validate(transaction.doc);
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** Validates and updates portable metadata on a block or inline image. */
export function setImageAttributes(
  editor: Editor,
  attrs: Partial<ImageAttributes>,
  path?: readonly number[],
  selectUpdated = true,
): boolean {
  if (!editor.editable) return false;
  const active = getActiveImage(editor, path);
  if (!active) return false;
  const next = { ...active.node.attrs, ...attrs };
  if (typeof next.src !== 'string' || !next.src.trim() || !SAFE_CONTENT_URL.test(next.src.trim())) return false;
  next.src = next.src.trim();
  if (next.src !== active.node.attrs.src) {
    // Responsive candidates belong to the old file unless replaced explicitly.
    next.srcset = attrs.srcset ?? '';
    next.sizes = attrs.sizes ?? '';
  }
  if (active.inline) delete next.caption;
  try {
    active.node.type.create(next);
    const transaction = editor.state.createTransaction().setNodeAttrs(active.path, next);
    if (selectUpdated) transaction.setSelection(new NodeSelection(transaction.doc, active.path));
    return editor.dispatch(transaction);
  } catch { return false; }
}

export function setImageAlignment(editor: Editor, align: 'left' | 'center' | 'right', path?: readonly number[]): boolean {
  return setImageAttributes(editor, { align }, path);
}

export function deleteImage(editor: Editor, path?: readonly number[]): boolean {
  const active = getActiveImage(editor, path);
  if (!active || !editor.editable) return false;
  if (!path && editor.state.selection instanceof NodeSelection) return deleteSelection(editor);
  try {
    editor.dispatch(editor.state.createTransaction().setSelection(new NodeSelection(editor.state.doc, active.path)));
    return deleteSelection(editor);
  } catch { return false; }
}

export function insertQuote(editor: Editor, text = ''): boolean {
  const { schema } = editor.state;
  if (!schema.nodes.blockquote || !schema.nodes.paragraph) return false;
  return insertNode(editor, schema.node('blockquote', {}, [
    schema.node('paragraph', {}, [schema.text(text)]),
  ]));
}

/** Wraps the selected block range in a quote, or unwraps the quote containing the selection. */
export function toggleQuote(editor: Editor, liftScope: 'quote' | 'selection' = 'quote'): boolean {
  return toggleBlockWrapper(editor, 'blockquote', liftScope === 'quote' ? 'wrapper' : 'selection');
}

/** Wrap selected blocks or lift them from an existing schema-defined container. */
export function toggleBlockWrapper(editor: Editor, typeName: string, liftScope: 'wrapper' | 'selection' = 'selection'): boolean {
  if (!editor.editable || editor.state.selection instanceof GapSelection) return false;
  if (editor.state.selection instanceof CellSelection) {
    const selection = editor.state.selection;
    return editor.runCommandBatch(() => {
      for (const path of selection.cellPaths) {
        const range = nodeRangeAtPath(editor.state.doc, path);
        if (!editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, range.from + 1, range.to - 1)))
          || !toggleBlockWrapper(editor, typeName, liftScope)) return false;
      }
      return editor.dispatch(editor.createTransaction().setSelection(new CellSelection(editor.state.doc, selection.anchorCellPath, selection.headCellPath)));
    });
  }
  const { state } = editor;
  const wrapperType = state.schema.nodes[typeName];
  if (!wrapperType?.isBlock || wrapperType.spec.atom || !wrapperType.spec.content || typeName === state.doc.type.name) return false;
  const paths = selectedBlockPaths(state.doc, state.selection), first = paths[0];
  if (!first) return false;
  let wrapperPath: readonly number[] | undefined;
  for (let length = first.length; length > 0; length--) {
    const path = first.slice(0, length);
    if (getNodeAtPath(state.doc, path).type === wrapperType
      && paths.every(candidate => path.every((value, index) => candidate[index] === value))) { wrapperPath = path; break; }
  }
  try {
    const transaction = state.createTransaction();
    if (wrapperPath) {
      const wrapper = getNodeAtPath(state.doc, wrapperPath);
      const preserveDirection = wrapper.type.spec.attrs?.dir && wrapper.attrs.dir === 'auto' && typeName !== 'direction_scope';
      let replacement = wrapper.content;
      if (liftScope === 'selection' && first.length > wrapperPath.length) {
        const from = first[wrapperPath.length]!;
        const to = paths.at(-1)![wrapperPath.length]! + 1;
        const before = wrapper.content.slice(0, from);
        const after = wrapper.content.slice(to);
        const attrs = preserveDirection ? directionFragmentAttributes(wrapper.attrs) : wrapper.attrs;
        const suffixAttrs = { ...attrs };
        // Keep the original identity on the first surviving wrapper.
        if (before.length) delete suffixAttrs.nodeId;
        replacement = [
          ...(before.length ? [wrapper.type.create(attrs, before, undefined, wrapper.marks)] : []),
          ...wrapper.content.slice(from, to),
          ...(after.length ? [wrapper.type.create(suffixAttrs, after, undefined, wrapper.marks)] : []),
        ];
      }
      if (preserveDirection) {
        const scope = retainedDirectionScope(wrapper, replacement);
        if (!scope) return false;
        replacement = [scope];
      }
      transaction.step(new RestructureChildrenStep(wrapperPath.slice(0, -1), wrapperPath.at(-1)!, [wrapper], replacement));
      if (state.selection instanceof NodeSelection && comparePaths(state.selection.nodePath, wrapperPath) === 0) {
        transaction.setSelection(new RangeSelection(transaction.doc,
          transaction.mapping.map(state.selection.structuralFrom, 1), transaction.mapping.map(state.selection.structuralTo, -1)));
      }
    } else {
      const range = blockSelectionRange(state.doc, state.selection);
      if (!range) return false;
      const parent = getNodeAtPath(state.doc, range.parentPath), blocks = parent.content.slice(range.from, range.to);
      transaction.step(new RestructureChildrenStep(range.parentPath, range.from, blocks, [wrapperType.create({}, blocks)]));
    }
    state.schema.validate(transaction.doc);
    return editor.dispatch(transaction);
  } catch { return false; }
}

export function insertList(editor: Editor, kind: 'bullet' | 'ordered' | 'task', items: readonly string[] = ['']): boolean {
  const { schema } = editor.state;
  const listName = kind === 'bullet' ? 'bullet_list' : kind === 'ordered' ? 'ordered_list' : 'task_list';
  const itemName = kind === 'task' ? 'task_item' : 'list_item';
  if (!schema.nodes[listName] || !schema.nodes[itemName] || !schema.nodes.paragraph) return false;
  const content = (items.length ? items : ['']).map((item) => schema.node(
    itemName,
    kind === 'task' ? { checked: false } : {},
    [schema.node('paragraph', {}, [schema.text(item)])],
  ));
  return insertNode(editor, schema.node(listName, kind === 'ordered' ? { start: 1 } : {}, content));
}

export function insertTable(editor: Editor, options: TableOptions = {}): boolean {
  const { schema } = editor.state;
  if (!schema.nodes.table || !schema.nodes.table_row || !schema.nodes.table_cell || !schema.nodes.paragraph) return false;
  const rows = Math.max(1, Math.min(50, Math.trunc(options.rows ?? 3)));
  const columns = Math.max(1, Math.min(20, Math.trunc(options.columns ?? 3)));
  const headerRow = options.headerRow !== false && Boolean(schema.nodes.table_header);
  const content = Array.from({ length: rows }, (_, rowIndex) => schema.node('table_row', {},
    Array.from({ length: columns }, () => schema.node(
      rowIndex === 0 && headerRow ? 'table_header' : 'table_cell',
      {},
      [schema.node('paragraph', {}, [schema.text('')])],
    )),
  ));
  return insertNode(editor, schema.node('table', {}, content));
}

// Reading-direction isolates are inline ancestors. Enter and boundary
// deletion operate on the enclosing block, even through nested isolates.
function enclosingBlockPath(doc: Node, path: readonly number[]): number[] {
  const parent = path.slice(0, -1);
  while (parent.length > 1 && getNodeAtPath(doc, parent).type.name === 'inline_direction') parent.pop();
  return parent;
}

export function splitBlock(editor: Editor): boolean {
  if (!editor.editable) return false;
  if (editor.state.selection instanceof RangeSelection) return editor.runCommandBatch(() => {
    if (!editor.state.selection.isCollapsed && !deleteSelection(editor)) return false;
    return prepareRangeCaret(editor) && splitBlock(editor);
  });
  const { state } = editor;
  if (state.selection instanceof GapSelection) return insertTextAtGap(editor, state.selection, '');
  if (state.selection instanceof AllSelection) return replaceAllSelection(editor, '');
  if (state.selection instanceof NodeSelection) {
    const selected = getNodeAtPath(state.doc, state.selection.nodePath);
    if (selected.type.isInline) {
      editor.dispatch(state.createTransaction().setSelection(Selection.cursor(state.selection.endPath, state.selection.to)));
      return splitBlock(editor);
    }
    const parentPath = state.selection.nodePath.slice(0, -1);
    const selectedIndex = state.selection.nodePath.at(-1) as number;
    const parent = getNodeAtPath(state.doc, parentPath);
    const next = parent.content[selectedIndex + 1];
    const nextLeaf = next && next.textContent.length === 0 ? getTextLeaves(next)[0] : undefined;
    if (nextLeaf) {
      editor.dispatch(state.createTransaction().setSelection(Selection.cursor([
        ...parentPath, selectedIndex + 1, ...nextLeaf.path,
      ], 0)));
      return true;
    }
    return insertTextAtGap(editor, new GapSelection(state.doc, state.selection.structuralTo), '');
  }
  if (state.selection.kind !== 'text') return false;
  if (!state.selection.isCollapsed) {
    return editor.runCommandBatch(() => deleteSelection(editor) && splitBlock(editor));
  }
  const { path, from, to } = state.selection;
  if (path.length < 2 || !state.selection.isSingleText) return false;
  const blockPath = enclosingBlockPath(state.doc, path);
  const blockIndex = blockPath.at(-1) as number;
  const splitPath = path.slice(blockPath.length);
  const block = getNodeAtPath(state.doc, blockPath);
  const text = getNodeAtPath(block, splitPath);
  if (!text.isText) return false;
  const containerPath = blockPath.slice(0, -1);
  const container = getNodeAtPath(state.doc, containerPath);
  if (container.type.name === 'blockquote'
    && blockIndex === container.childCount - 1
    && block.textContent.length === 0) {
    const paragraph = paragraphWithText(editor, '');
    if (!paragraph) return false;
    const replacements = container.childCount === 1
      ? [paragraph]
      : [container.copy(container.content.slice(0, -1)), paragraph];
    const landing = [...containerPath.slice(0, -1), (containerPath.at(-1) as number) + replacements.length - 1, 0];
    const transaction = state.createTransaction().replaceNode(containerPath, replacements)
      .setSelection(Selection.cursor(landing, 0));
    return dispatchIfValid(editor, transaction);
  }
  const rightText = (text.text ?? '').slice(to);
  const nextType = ['heading', 'html_flow', 'html_source_empty_body'].includes(block.type.name) ? state.schema.nodes.paragraph : block.type;
  const nextAttrs = block.type === nextType ? Object.fromEntries(Object.entries(block.attrs)
    .filter(([key]) => nextType.spec.attrs?.[key]?.keepOnSplit !== false))
    : {
        ...(block.attrs.emphasis === 'explicit' && nextType.spec.attrs?.emphasis ? { emphasis: 'explicit' } : {}),
        ...(block.attrs.layout !== undefined && nextType.spec.attrs?.layout ? { layout: block.attrs.layout } : {}),
        ...(block.attrs.dir !== undefined && nextType.spec.attrs?.dir ? { dir: block.attrs.dir } : {}),
        ...(block.attrs.directionGroup !== undefined && nextType.spec.attrs?.directionGroup ? { directionGroup: block.attrs.directionGroup } : {}),
        ...(block.attrs.align !== undefined && nextType.spec.attrs?.align ? { align: block.attrs.align } : {}),
        ...(block.attrs.alignExplicit === true && nextType.spec.attrs?.alignExplicit ? { alignExplicit: true } : {}),
      };
  const shapes: Node[] = [];
  let parent = block, atBlockEnd = rightText.length === 0;
  for (const index of splitPath) {
    atBlockEnd &&= parent.content.slice(index + 1).every(node => node.isText && !node.text?.length);
    parent = parent.child(index);
    shapes.push(parent);
  }
  // A new paragraph continues emphasis but ends a hyperlink or inline code span.
  // Splitting inside existing content preserves its marks on both sides.
  let suffix = atBlockEnd ? text.withText(rightText).withMarks(text.marks.filter(mark => mark.type.name !== 'link' && mark.type.name !== 'code'))
    : text.withText(rightText);
  for (let i = shapes.length - 1; i >= 0; i--) {
    shapes[i] = suffix;
    const ancestor = i ? shapes[i - 1]! : block;
    const children = [suffix, ...ancestor.content.slice(splitPath[i]! + 1)];
    suffix = i ? ancestor.copy(children) : nextType.create(nextAttrs, children);
  }
  const right = suffix;
  const landing = splitPath.map(() => 0);
  const itemPath = blockPath.slice(0, -1);
  const item = itemPath.length ? getNodeAtPath(state.doc, itemPath) : undefined;
  if (item && LIST_ITEMS.includes(item.type.name)) {
    if (item.childCount === 1 && item.textContent.length === 0) return outdentListItem(editor);
    const paragraphIndex = blockPath.at(-1) as number;
    const itemIndex = itemPath.at(-1) as number;
    const rightItem = item.type.create(
      item.type.name === 'task_item' ? { ...item.attrs, checked: false } : item.attrs,
      [right, ...item.content.slice(paragraphIndex + 1)],
    );
    const transaction = state.createTransaction()
      .step(new SplitNodeStep(itemPath, item, [paragraphIndex, ...splitPath], from, [rightItem, right, ...shapes]))
      .setSelection(Selection.cursor([...itemPath.slice(0, -1), itemIndex + 1, 0, ...landing], 0));
    return dispatchIfValid(editor, transaction);
  }
  const transaction = state.createTransaction()
    .step(new SplitNodeStep(blockPath, block, splitPath, from, [right, ...shapes]))
    .setSelection(Selection.cursor([...blockPath.slice(0, -1), blockIndex + 1, ...landing], 0));
  return dispatchIfValid(editor, transaction);
}

export function joinBackward(editor: Editor): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  if (state.selection.kind !== 'text') return false;
  const { path, from, to } = state.selection;
  if (path.length < 2 || !state.selection.isCollapsed || from !== 0 || to !== 0) return false;
  const currentPath = enclosingBlockPath(state.doc, path);
  if (currentPath.length < path.length - 1 && path.slice(currentPath.length).some(index => index !== 0)) return false;
  const currentIndex = currentPath.at(-1) as number;
  if (currentIndex === 0) {
    const itemPath = currentPath.slice(0, -1);
    const item = itemPath.length ? getNodeAtPath(state.doc, itemPath) : undefined;
    if (item?.type.name === 'blockquote') {
      const replacements = item.childCount === 1
        ? [item.child(0)]
        : [item.child(0), item.copy(item.content.slice(1))];
      const itemIndex = itemPath.at(-1) as number;
      const transaction = state.createTransaction().replaceNode(itemPath, replacements)
        .setSelection(Selection.cursor([...itemPath.slice(0, -1), itemIndex, ...path.slice(currentPath.length)], 0));
      return dispatchIfValid(editor, transaction);
    }
    if (!item || !LIST_ITEMS.includes(item.type.name)) return false;
    const itemIndex = itemPath.at(-1) as number;
    if (itemIndex === 0) return outdentListItem(editor);
    const listPath = itemPath.slice(0, -1);
    const list = getNodeAtPath(state.doc, listPath);
    const previousItem = list.child(itemIndex - 1);
    const previousBlockIndex = previousItem.content.findLastIndex((node) => TEXT_BLOCKS.includes(node.type.name));
    const previousBlock = previousItem.content[previousBlockIndex];
    const currentBlock = item.content[0];
    if (!previousBlock || !currentBlock || !TEXT_BLOCKS.includes(previousBlock.type.name) || !TEXT_BLOCKS.includes(currentBlock.type.name)) return false;
    const joined = joinTextBlockContent(previousBlock, currentBlock);
    const mergedBlock = previousBlock.copy(joined.content);
    const mergedItem = previousItem.copy([
      ...previousItem.content.slice(0, previousBlockIndex),
      mergedBlock,
      ...previousItem.content.slice(previousBlockIndex + 1),
      ...item.content.slice(1),
    ]);
    const previousItemPath = [...listPath, itemIndex - 1];
    const transaction = state.createTransaction()
      .replaceNode(previousItemPath, [mergedItem])
      .replaceNode(itemPath, [])
      .setSelection(Selection.cursor([
        ...previousItemPath,
        previousBlockIndex,
        joined.caretIndex,
      ], joined.caretOffset));
    editor.dispatch(transaction);
    return true;
  }
  const parentPath = currentPath.slice(0, -1);
  const parent = getNodeAtPath(state.doc, parentPath);
  const previousIndex = currentIndex - 1;
  const previous = parent.child(previousIndex);
  const current = parent.child(currentIndex);
  if (!TEXT_BLOCKS.includes(previous.type.name) || !TEXT_BLOCKS.includes(current.type.name)) return false;
  const previousPath = [...parentPath, previousIndex];
  const join = new JoinTextBlocksStep(previousPath, previous, current);
  const { joined } = join;
  const transaction = state.createTransaction()
    .step(join)
    .setMeta(TEXT_BLOCK_JOIN_META, previousPath)
    .setSelection(Selection.cursor([
      ...previousPath,
      joined.caretIndex,
    ], joined.caretOffset));
  return editor.dispatch(transaction);
}

/** Joins the text block or list item after a collapsed cursor into its current block. */
export function joinForward(editor: Editor): boolean {
  if (!editor.editable) return false;
  const { state } = editor;
  if (state.selection.kind !== 'text') return false;
  const { path, from } = state.selection;
  if (path.length < 2 || !state.selection.isCollapsed) return false;
  const target = getNodeAtPath(state.doc, path);
  if (!target.isText || from !== (target.text?.length ?? 0)) return false;
  const blockPath = enclosingBlockPath(state.doc, path);
  const block = getNodeAtPath(state.doc, blockPath);
  const blockLeaves = getTextLeaves(block);
  if (comparePaths(blockLeaves.at(-1)?.path ?? [], path.slice(blockPath.length)) !== 0) return false;

  const blockIndex = blockPath.at(-1) as number;
  const parentPath = blockPath.slice(0, -1);
  const parent = getNodeAtPath(state.doc, parentPath);
  if (blockIndex < parent.childCount - 1) {
    const next = parent.child(blockIndex + 1);
    if (!TEXT_BLOCKS.includes(block.type.name) || !TEXT_BLOCKS.includes(next.type.name)) return false;
    const join = new JoinTextBlocksStep(blockPath, block, next);
    const { joined } = join;
    const transaction = state.createTransaction()
      .step(join)
      .setMeta(TEXT_BLOCK_JOIN_META, blockPath)
      .setSelection(Selection.cursor([...blockPath, joined.caretIndex], joined.caretOffset));
    return editor.dispatch(transaction);
  }

  const itemPath = parentPath;
  if (!itemPath.length || !LIST_ITEMS.includes(parent.type.name)) return false;
  const listPath = itemPath.slice(0, -1);
  const list = getNodeAtPath(state.doc, listPath);
  const itemIndex = itemPath.at(-1) as number;
  if (itemIndex >= list.childCount - 1) {
    if (listPath.length !== 1) return false;
    const listIndex = listPath[0] as number;
    const nextRoot = state.doc.content[listIndex + 1];
    if (!nextRoot) return false;
    if (TEXT_BLOCKS.includes(nextRoot.type.name)) {
      const joined = joinTextBlockContent(block, nextRoot);
      const mergedItem = parent.copy([
        ...parent.content.slice(0, blockIndex),
        block.copy(joined.content),
        ...parent.content.slice(blockIndex + 1),
      ]);
      const updatedList = list.copy([...list.content.slice(0, itemIndex), mergedItem]);
      const transaction = state.createTransaction()
        .replaceNode(listPath, [updatedList])
        .replaceNode([listIndex + 1], [])
        .setSelection(Selection.cursor([...blockPath, joined.caretIndex], joined.caretOffset));
      editor.dispatch(transaction);
      return true;
    }
    if (nextRoot.type === list.type && nextRoot.childCount) {
      const nextItem = nextRoot.child(0);
      const nextBlock = nextItem.content[0];
      if (!nextBlock || !TEXT_BLOCKS.includes(nextBlock.type.name)) return false;
      const joined = joinTextBlockContent(block, nextBlock);
      const mergedItem = parent.copy([
        ...parent.content.slice(0, blockIndex),
        block.copy(joined.content),
        ...parent.content.slice(blockIndex + 1),
        ...nextItem.content.slice(1),
      ]);
      const updatedList = list.copy([
        ...list.content.slice(0, itemIndex),
        mergedItem,
        ...nextRoot.content.slice(1),
      ]);
      const transaction = state.createTransaction()
        .replaceNode(listPath, [updatedList])
        .replaceNode([listIndex + 1], [])
        .setSelection(Selection.cursor([...blockPath, joined.caretIndex], joined.caretOffset));
      editor.dispatch(transaction);
      return true;
    }
    return false;
  }
  const nextItem = list.child(itemIndex + 1);
  const nextBlock = nextItem.content[0];
  if (!nextBlock || !TEXT_BLOCKS.includes(block.type.name) || !TEXT_BLOCKS.includes(nextBlock.type.name)) return false;
  const joined = joinTextBlockContent(block, nextBlock);
  const mergedItem = parent.copy([
    ...parent.content.slice(0, blockIndex),
    block.copy(joined.content),
    ...nextItem.content.slice(1),
  ]);
  const transaction = state.createTransaction()
    .replaceNode(itemPath, [mergedItem])
    .replaceNode([...listPath, itemIndex + 1], [])
    .setSelection(Selection.cursor([...blockPath, joined.caretIndex], joined.caretOffset));
  editor.dispatch(transaction);
  return true;
}
