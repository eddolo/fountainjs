import type { Editor } from './editor';
import { isTextDirection } from './text-direction';
import { insertNode } from './commands';
import { AllSelection, CellSelection, GapSelection, NodeSelection, RangeSelection, Selection } from './selection';
import { blockSelectionRange, selectedBlockPaths } from './block-range';
import { RestructureChildrenStep } from './transaction/restructure-children-step';
import { nodeRangeAtPath } from './transaction/mapping';
import { Node, type Attributes } from './schema';
import { matchesContentExpression } from './schema/content-expression';
import { getActiveTableCell } from './table-commands';
import { TableMap } from './table-map';
import { getNodeAtPath, getTextLeaves, replaceNodeAtPath, replaceNodeWithNodes } from './transaction/path';
import { applySharedDirectionOwners, prepareSharedDirection, retainSharedDirection, sharedDirectionIdentity } from './shared-direction';
import { isListLayout, type ListLayout } from './list-layout';

function ancestorPath(editor: Editor, names: readonly string[]): number[] | null {
  const path = editor.state.selection.path;
  for (let length = path.length - 1; length >= 1; length -= 1) {
    const candidate = path.slice(0, length);
    if (names.includes(getNodeAtPath(editor.state.doc, candidate).type.name)) return candidate;
  }
  return null;
}

export function isInsideNode(editor: Editor, typeName: string): boolean {
  const selection = editor.state.selection;
  if (selection instanceof NodeSelection || selection instanceof RangeSelection || selection instanceof AllSelection) {
    const paths = selectedBlockPaths(editor.state.doc, selection);
    return paths.length > 0 && paths.every(path => {
      for (let length = path.length; length > 0; length--) {
        if (getNodeAtPath(editor.state.doc, path.slice(0, length)).type.name === typeName) return true;
      }
      return false;
    });
  }
  return ancestorPath(editor, [typeName]) !== null;
}

function emptyParagraph(editor: Editor): Node {
  return editor.state.schema.node('paragraph', {}, [editor.state.schema.text('')]);
}

function selectFirstText(transaction: ReturnType<Editor['createTransaction']>, node: Node, basePath: readonly number[]): void {
  const leaf = getTextLeaves(node)[0];
  if (leaf) transaction.setSelection(Selection.cursor([...basePath, ...leaf.path], 0));
}

export type ListKind = 'bullet' | 'ordered' | 'task';

interface ListRange {
  readonly listPath: readonly number[];
  readonly list: Node;
  readonly from: number;
  readonly to: number;
  readonly startItemPath: readonly number[];
  readonly endItemPath: readonly number[];
}

function listNames(kind: ListKind): { list: string; item: string; attrs: Attributes } {
  if (kind === 'ordered') return { list: 'ordered_list', item: 'list_item', attrs: { start: 1 } };
  if (kind === 'task') return { list: 'task_list', item: 'task_item', attrs: {} };
  return { list: 'bullet_list', item: 'list_item', attrs: {} };
}

function kindForList(node: Node): ListKind | null {
  if (node.type.name === 'ordered_list') return 'ordered';
  if (node.type.name === 'task_list') return 'task';
  return node.type.name === 'bullet_list' ? 'bullet' : null;
}

function layoutForListKind(value: unknown, kind: ListKind, sameKind: boolean, nested = false): ListLayout | undefined {
  if (kind === 'task' || !isListLayout(value)) return undefined;
  return { ...value, ...(nested ? { indentStart: 36, indentEnd: 0, firstLineIndent: 0 } : {}),
    ...(!sameKind ? { markerStyle: kind === 'ordered' ? 'decimal' as const : 'literal' as const,
      markerPrefix: kind === 'ordered' ? '' : '•', markerSuffix: kind === 'ordered' ? '.' : '' } : {}) };
}

function selectedListRange(editor: Editor): ListRange | null {
  const selection = editor.state.selection;
  if (selection instanceof GapSelection || selection instanceof CellSelection) return null;
  const wholePath = selection instanceof NodeSelection ? selection.nodePath
    : selection instanceof AllSelection && editor.state.doc.childCount === 1 ? [0] : null;
  const whole = wholePath && getNodeAtPath(editor.state.doc, wholePath);
  const paths = whole && kindForList(whole) ? whole.content.map((_, index) => [...wholePath!, index])
    : selectedBlockPaths(editor.state.doc, selection);
  const itemPath = (path: readonly number[]): number[] | null => {
    for (let length = path.length; length > 0; length--) {
      const candidate = path.slice(0, length);
      if (['list_item', 'task_item'].includes(getNodeAtPath(editor.state.doc, candidate).type.name)) return candidate;
    }
    return null;
  };
  const items = paths.map(itemPath), startItemPath = items[0], endItemPath = items.at(-1);
  if (!startItemPath || !endItemPath) return null;
  const listPath = startItemPath.slice(0, -1);
  if (items.some(path => !path || path.length !== listPath.length + 1
    || listPath.some((part, index) => part !== path[index]))) return null;
  const list = getNodeAtPath(editor.state.doc, listPath);
  if (!kindForList(list)) return null;
  return {
    listPath,
    list,
    from: startItemPath.at(-1) as number,
    to: endItemPath.at(-1) as number,
    startItemPath,
    endItemPath,
  };
}

function convertListItem(editor: Editor, item: Node, targetName: string): Node | null {
  const target = editor.state.schema.nodes[targetName];
  if (!target) return null;
  if (item.type === target) return item;
  try {
    return target.create(
      { ...Object.fromEntries(Object.entries(item.attrs).filter(([name]) => Object.hasOwn(target.spec.attrs ?? {}, name))), ...(targetName === 'task_item'
        ? { checked: item.type.name === 'task_item' ? item.attrs.checked : false }
        : {}) },
      item.content,
    );
  } catch {
    return null;
  }
}

type ListDirection = 'ltr' | 'rtl' | 'auto' | undefined;

function ownListDirection(node: Node): ListDirection {
  const dir = node.type.spec.attrs?.dir ? node.attrs.dir : undefined;
  return isTextDirection(dir) ? dir : undefined;
}

/** Model declarations only: never infer host CSS or freeze an automatic scope. */
function listDirectionAt(doc: Node, path: readonly number[]): ListDirection {
  for (let length = path.length; length >= 0; length -= 1) {
    const dir = ownListDirection(getNodeAtPath(doc, path.slice(0, length)));
    if (dir) return dir;
  }
  return undefined;
}

/** Retain a changed fixed inheritance boundary on the first capable descendant
 * for list transforms and generic node reparenting alike.
 * Explicit child directions (including auto) remain independently owned.
 * A shared automatic scope cannot be faithfully copied onto each child.
 */
function retainListDirection(node: Node, source: ListDirection, destination: ListDirection): Node | null {
  if (!source || source === 'auto' || source === destination || ownListDirection(node)) return node;
  if (node.type.spec.attrs?.dir) {
    const attrs: Attributes = { ...node.attrs, dir: source };
    // Adding an owned dir must not turn the legacy implicit left default into
    // a physical-left override. Authored alignment stays exactly as authored.
    if (node.type.spec.attrs.align && attrs.align === 'left' && attrs.alignExplicit !== true) attrs.align = 'start';
    try { return node.type.create(attrs, node.content, node.text, node.marks); }
    catch { return null; }
  }
  const content = node.content.map(child => retainListDirection(child, source, destination));
  if (content.some(child => !child)) return null;
  return content.some((child, index) => child !== node.content[index]) ? node.copy(content as Node[]) : node;
}

function dispatchListTransform(editor: Editor, transaction: ReturnType<Editor['createTransaction']>): boolean {
  try { editor.state.schema.validate(transaction.doc); }
  catch { return false; }
  return editor.dispatch(transaction);
}

/** Keep an authored shared context, never a guessed computed direction.
 * A restricted host schema must explicitly support this neutral node.
 */
function retainedDirectionScope(editor: Editor, source: Node, content: readonly Node[]): Node | null {
  const type = editor.state.schema.nodes.direction_scope;
  if (!type?.spec.attrs?.dir) return null;
  try {
    return type.create({ dir: source.attrs.dir,
      ...(typeof source.attrs.directionGroup === 'string' ? { directionGroup: source.attrs.directionGroup } : {}),
      ...(typeof source.attrs.nodeId === 'string' ? { nodeId: source.attrs.nodeId } : {}),
    }, content);
  } catch { return null; }
}

function scopeFragment(node: Node, source: Node): Node | null {
  try {
    const attrs: Attributes = { ...node.attrs, dir: undefined };
    delete attrs.directionGroup;
    // The retained context owns the original group's identity; new list
    // fragments must not duplicate it before a stable-ID plugin repairs them.
    if (source.attrs.nodeId !== undefined && attrs.nodeId === source.attrs.nodeId) delete attrs.nodeId;
    return node.type.create(attrs, node.content, node.text, node.marks);
  } catch { return null; }
}

function copyListSlice(list: Node, content: readonly Node[], offset = 0): Node {
  return list.type.create(
    list.type.name === 'ordered_list'
      ? { ...list.attrs, start: Number(list.attrs.start ?? 1) + offset }
      : list.attrs,
    content,
  );
}

function selectListRange(
  editor: Editor,
  transaction: ReturnType<Editor['createTransaction']>,
  startPath: readonly number[],
  endPath: readonly number[],
): void {
  const selection = editor.state.selection;
  if (selection.kind === 'text') transaction.setSelection(new Selection(startPath, selection.from, selection.to, endPath));
  else if (selection instanceof NodeSelection && transaction.selection instanceof GapSelection) {
    const from = transaction.mapping.map(selection.structuralFrom, 1), to = transaction.mapping.map(selection.structuralTo, -1);
    if (from < to) transaction.setSelection(new RangeSelection(transaction.doc, from, to));
  }
}

function restructureNode(transaction: ReturnType<Editor['createTransaction']>, path: readonly number[], content: readonly Node[]): void {
  transaction.step(new RestructureChildrenStep(path.slice(0, -1), path.at(-1)!, [getNodeAtPath(transaction.doc, path)], content));
}

export function setNodeAttributes(editor: Editor, path: readonly number[], attrs: Attributes): boolean {
  if (!editor.editable) return false;
  let node: Node;
  try { node = getNodeAtPath(editor.state.doc, path); }
  catch { return false; }
  const next = { ...node.attrs, ...attrs };
  // An explicit author direction starts an independent context, unless the
  // caller deliberately supplies a grouping reference in the same patch.
  if (Object.hasOwn(attrs, 'dir') && !Object.hasOwn(attrs, 'directionGroup')) next.directionGroup = undefined;
  try { node.type.create(next, node.content, node.text, node.marks); }
  catch { return false; }
  const transaction = editor.state.createTransaction().setNodeAttrs(path, next);
  return editor.dispatch(transaction);
}

export function removeNode(editor: Editor, path: readonly number[]): boolean {
  if (!editor.editable || !path.length) return false;
  let parent: Node;
  try { getNodeAtPath(editor.state.doc, path); parent = getNodeAtPath(editor.state.doc, path.slice(0, -1)); }
  catch { return false; }
  const index = path.at(-1)!;
  const remaining = [...parent.content.slice(0, index), ...parent.content.slice(index + 1)];
  const replacement: Node[] = [];
  if (!matchesContentExpression(remaining, parent.type.spec.content ?? '')) {
    replacement.push(emptyParagraph(editor));
    if (!matchesContentExpression([...parent.content.slice(0, index), ...replacement, ...parent.content.slice(index + 1)], parent.type.spec.content ?? '')) return false;
  }
  const transaction = editor.state.createTransaction().replaceNode(path, replacement);
  const leaves = getTextLeaves(transaction.doc);
  if (!leaves.length) {
    const paragraph = emptyParagraph(editor);
    const end = transaction.doc.childCount;
    transaction.replace(end, end, [paragraph]).setSelection(Selection.cursor([end, 0], 0));
  } else {
    const next = leaves.find((leaf) => {
      for (let index = 0; index < Math.min(path.length, leaf.path.length); index += 1) {
        if (leaf.path[index] !== path[index]) return (leaf.path[index] as number) > (path[index] as number);
      }
      return leaf.path.length >= path.length;
    }) ?? leaves.at(-1);
    if (next) transaction.setSelection(Selection.cursor(next.path, 0));
  }
  return editor.dispatch(transaction);
}

/** Removes the table containing the current cell or selected table node. */
export function deleteTable(editor: Editor): boolean {
  if (!editor.editable) return false;
  const selection = editor.state.selection;
  if (selection instanceof NodeSelection && selection.nodeType === 'table') {
    return removeNode(editor, selection.nodePath);
  }
  const active = getActiveTableCell(editor);
  return active ? removeNode(editor, active.tablePath) : false;
}

/** Innermost definition list containing the selection, including a selected list node. */
function getActiveDefinitionList(editor: Editor): { path: readonly number[]; node: Node } | null {
  const selection = editor.state.selection;
  const path = selection instanceof NodeSelection && selection.nodeType === 'definition_list'
    ? selection.nodePath : ancestorPath(editor, ['definition_list']);
  return path ? { path, node: getNodeAtPath(editor.state.doc, path) } : null;
}

function definitionPair(editor: Editor, term: string, description: string): Node[] | null {
  const schema = editor.state.schema;
  if (!editor.editable || typeof term !== 'string' || typeof description !== 'string'
    || !schema.nodes.definition_list || !schema.nodes.definition_term || !schema.nodes.definition_description) return null;
  try {
    return ['definition_term', 'definition_description'].map((name, index) => schema.node(name, {}, [
      schema.node('paragraph', {}, [schema.text(index ? description : term)]),
    ]));
  } catch { return null; }
}

/** Inserts an editable term/description list after the active top-level block. */
export function insertDefinitionList(editor: Editor, term = '', description = ''): boolean {
  const pair = definitionPair(editor, term, description);
  if (!pair) return false;
  const before = editor.state.doc;
  return insertNode(editor, editor.state.schema.node('definition_list', {}, pair)) && editor.state.doc !== before;
}

/** Appends a pair to the selected list and focuses its new term. One undoable transaction. */
export function appendDefinitionPair(editor: Editor, term = '', description = ''): boolean {
  const active = getActiveDefinitionList(editor);
  const pair = definitionPair(editor, term, description);
  if (!active || !pair) return false;
  const transaction = editor.state.createTransaction().replaceNode(active.path, [active.node.copy([...active.node.content, ...pair])]);
  transaction.setSelection(Selection.cursor([...active.path, active.node.childCount, 0, 0], 0));
  return editor.dispatch(transaction);
}

/** Removes the selected list, preserving the surrounding document and a usable caret. */
export function deleteDefinitionList(editor: Editor): boolean {
  const active = getActiveDefinitionList(editor);
  if (!editor.editable || !active) return false;
  const parent = getNodeAtPath(editor.state.doc, active.path.slice(0, -1));
  if (parent.childCount === 1) {
    const transaction = editor.createTransaction().replaceNode(active.path, [emptyParagraph(editor)]);
    transaction.setSelection(Selection.cursor([...active.path, 0], 0));
    return editor.dispatch(transaction);
  }
  const before = editor.state.doc;
  return removeNode(editor, active.path) && editor.state.doc !== before;
}

export interface NodeMove {
  /** Path of the node in the current document. The root document cannot move. */
  readonly fromPath: readonly number[];
  /** Path of the destination parent in the current document. Use `[]` for the document root. */
  readonly toParentPath: readonly number[];
  /** Final child index in the destination parent after the source has been removed. */
  readonly toIndex: number;
}

interface ResolvedNodeMove {
  readonly document: Node;
  readonly node: Node;
  readonly path: readonly number[];
}

function validPath(path: readonly number[]): boolean {
  return path.every((part) => Number.isInteger(part) && part >= 0);
}

function samePath(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

function startsWithPath(path: readonly number[], prefix: readonly number[]): boolean {
  return prefix.length <= path.length && prefix.every((part, index) => path[index] === part);
}

/** Maps an existing path through the removal of one sibling subtree. */
function pathAfterRemoval(path: readonly number[], removedPath: readonly number[]): number[] {
  const mapped = [...path];
  const removedIndex = removedPath.at(-1) as number;
  const parentPath = removedPath.slice(0, -1);
  if (path.length > parentPath.length
    && startsWithPath(path, parentPath)
    && (path[parentPath.length] as number) > removedIndex) {
    mapped[parentPath.length] = (mapped[parentPath.length] as number) - 1;
  }
  return mapped;
}

function resolveNodeMove(editor: Editor, move: NodeMove): ResolvedNodeMove | null {
  const { fromPath, toParentPath, toIndex } = move;
  if (!fromPath.length || !validPath(fromPath) || !validPath(toParentPath) || !Number.isInteger(toIndex) || toIndex < 0) return null;
  // A node cannot become a child of itself or of one of its descendants.
  if (startsWithPath(toParentPath, fromPath)) return null;
  const sourceParentPath = fromPath.slice(0, -1);
  const sourceIndex = fromPath.at(-1) as number;
  if (samePath(sourceParentPath, toParentPath) && sourceIndex === toIndex) return null;

  let node: Node;
  let targetParent: Node;
  try {
    node = getNodeAtPath(editor.state.doc, fromPath);
    targetParent = getNodeAtPath(editor.state.doc, toParentPath);
  } catch { return null; }
  if (node.isText || targetParent.isText) return null;

  const maximum = targetParent.childCount - (samePath(sourceParentPath, toParentPath) ? 1 : 0);
  if (toIndex > maximum) return null;

  try {
    const prepared = prepareSharedDirection(editor.state.doc, [{ from: fromPath, to: toParentPath }], sharedDirectionIdentity(editor));
    if (!prepared) return null;
    node = getNodeAtPath(prepared.document, fromPath);
    const fixed = retainListDirection(node,
      listDirectionAt(editor.state.doc, fromPath), listDirectionAt(editor.state.doc, toParentPath));
    const retained = fixed && retainSharedDirection(fixed, prepared.memberships.get(fromPath.join('.')));
    if (!retained) return null;
    const withoutSource = replaceNodeWithNodes(prepared.document, fromPath, []);
    const mappedParentPath = pathAfterRemoval(toParentPath, fromPath);
    const parentAfterRemoval = getNodeAtPath(withoutSource, mappedParentPath);
    const content = [...parentAfterRemoval.content];
    content.splice(toIndex, 0, retained);
    const document = replaceNodeAtPath(withoutSource, mappedParentPath, parentAfterRemoval.copy(content));
    editor.state.schema.validate(document);
    return { document, node: retained, path: Object.freeze([...mappedParentPath, toIndex]) };
  } catch { return null; }
}

/**
 * Reports whether a schema-valid node move can run without changing editor state.
 * Paths are resolved against the current document; `toIndex` is the final index.
 */
export function canMoveNode(editor: Editor, move: NodeMove): boolean {
  return editor.editable && resolveNodeMove(editor, move) !== null;
}

/**
 * Moves any non-text node, including nested blocks, in one undoable transaction.
 * Invalid paths, cycles, no-ops, and schema-invalid destinations return `false`.
 */
export function moveNode(editor: Editor, move: NodeMove): boolean {
  if (!editor.editable) return false;
  const resolved = resolveNodeMove(editor, move);
  if (!resolved) return false;
  const transaction = editor.state.createTransaction()
    .replace(0, editor.state.doc.childCount, resolved.document.content);
  const leaf = getTextLeaves(resolved.node)[0];
  if (leaf) transaction.setSelection(Selection.cursor([...resolved.path, ...leaf.path], 0));
  else transaction.setSelection(new NodeSelection(transaction.doc, resolved.path));
  return editor.dispatch(transaction);
}

/** Backwards-compatible top-level block move. */
export function moveBlock(editor: Editor, from: number, to: number): boolean {
  return moveNode(editor, { fromPath: [from], toParentPath: [], toIndex: to });
}

export function toggleTaskItem(editor: Editor, checked?: boolean): boolean {
  const path = ancestorPath(editor, ['task_item']);
  if (!path) return false;
  const node = getNodeAtPath(editor.state.doc, path);
  return setNodeAttributes(editor, path, { checked: checked ?? !Boolean(node.attrs.checked) });
}

export function indentListItem(editor: Editor, nestedKind?: ListKind): boolean {
  if (!editor.editable) return false;
  const range = selectedListRange(editor);
  if (!range || range.from === 0) return false;
  const sourceKind = kindForList(range.list);
  if (!sourceKind) return false;
  const target = listNames(nestedKind ?? sourceKind);
  const nestedType = editor.state.schema.nodes[target.list];
  if (!nestedType) return false;
  const previous = range.list.child(range.from - 1);
  const existingNested = previous.content.at(-1)?.type === nestedType ? previous.content.at(-1) : undefined;
  const previousPath = [...range.listPath, range.from - 1];
  const destination = listDirectionAt(editor.state.doc, existingNested
    ? [...previousPath, previous.childCount - 1] : previousPath);
  const prepared = prepareSharedDirection(editor.state.doc, range.list.content.slice(range.from, range.to + 1)
    .map((_, index) => ({ from: [...range.listPath, range.from + index],
      to: existingNested ? [...previousPath, previous.childCount - 1] : previousPath })), sharedDirectionIdentity(editor));
  if (!prepared) return false;
  const sourceList = getNodeAtPath(prepared.document, range.listPath);
  const moved = sourceList.content.slice(range.from, range.to + 1)
    .map((item, index) => {
      const original = !nestedKind && matchesContentExpression([item], nestedType.spec.content ?? '')
        ? item : convertListItem(editor, item, target.item);
      const geometry = original?.type.spec.attrs?.layout
        && layoutForListKind(original.attrs.layout, nestedKind ?? sourceKind, target.list === sourceList.type.name);
      const converted = original && geometry ? original.type.create({ ...original.attrs, layout: geometry }, original.content) : original;
      const fixed = converted && retainListDirection(converted,
        listDirectionAt(editor.state.doc, [...range.listPath, range.from + index]), destination);
      return fixed && retainSharedDirection(fixed, prepared.memberships.get([...range.listPath, range.from + index].join('.')));
    });
  if (moved.some((item) => !item)) return false;
  const items = moved as Node[];
  const nestedIndex = existingNested?.childCount ?? 0;
  const nested = existingNested
    ? existingNested.copy([...existingNested.content, ...items])
    : nestedType.create({ ...target.attrs, ...(nestedType.spec.attrs?.layout && isListLayout(sourceList.attrs.layout)
      ? { layout: layoutForListKind(sourceList.attrs.layout, nestedKind ?? sourceKind, target.list === sourceList.type.name, true) } : {}) }, items);
  const previousContent = existingNested
    ? [...previous.content.slice(0, -1), nested]
    : [...previous.content, nested];
  const updatedPrevious = previous.copy(previousContent);
  const updatedList = sourceList.copy([
    ...sourceList.content.slice(0, range.from - 1),
    updatedPrevious,
    ...sourceList.content.slice(range.to + 1),
  ]);
  const startRelative = editor.state.selection.path.slice(range.startItemPath.length);
  const endRelative = editor.state.selection.endPath.slice(range.endItemPath.length);
  const nestedPath = [...range.listPath, range.from - 1, previousContent.length - 1];
  const transaction = editor.state.createTransaction();
  applySharedDirectionOwners(transaction, prepared);
  restructureNode(transaction, range.listPath, [updatedList]);
  selectListRange(editor, transaction, [
      ...nestedPath,
      nestedIndex,
      ...startRelative,
    ], [
      ...nestedPath,
      nestedIndex + items.length - 1,
      ...endRelative,
    ]);
  return dispatchListTransform(editor, transaction);
}

export function outdentListItem(editor: Editor): boolean {
  if (!editor.editable) return false;
  const range = selectedListRange(editor);
  if (!range) return false;
  const startRelative = editor.state.selection.path.slice(range.startItemPath.length);
  const endRelative = editor.state.selection.endPath.slice(range.endItemPath.length);

  const parentItemPath = range.listPath.slice(0, -1);
  const parentItem = getNodeAtPath(editor.state.doc, parentItemPath);
  if (!['list_item', 'task_item'].includes(parentItem.type.name)) {
    const before = range.list.content.slice(0, range.from);
    const selected = range.list.content.slice(range.from, range.to + 1);
    const after = range.list.content.slice(range.to + 1);
    const destination = listDirectionAt(editor.state.doc, parentItemPath);
    const ownsAuto = ownListDirection(range.list) === 'auto';
    const itemScopes = selected.map(item => ownListDirection(item) === 'auto'
      || ownsAuto && ownListDirection(item) !== undefined);
    const unwrapped: Node[] = [];
    const offsets: number[] = [];
    for (const [index, item] of selected.entries()) {
      offsets.push(unwrapped.length);
      if (itemScopes[index]) {
        const scope = retainedDirectionScope(editor, item, item.content);
        if (!scope) return false;
        unwrapped.push(scope);
      } else {
        for (const child of item.content) {
          const retained = retainListDirection(child,
            listDirectionAt(editor.state.doc, [...range.listPath, range.from + index]), destination);
          if (!retained) return false;
          unwrapped.push(retained);
        }
      }
    }
    let replacements: Node[];
    try {
      replacements = [
        ...(before.length ? [copyListSlice(range.list, before)] : []),
        ...unwrapped,
        ...(after.length ? [copyListSlice(range.list, after, range.to + 1)] : []),
      ];
    } catch { return false; }
    const blockIndex = range.listPath.at(-1) as number;
    if (ownsAuto) {
      const fragments = replacements.map(node => node.type === range.list.type ? scopeFragment(node, range.list) : node);
      if (fragments.some(node => !node)) return false;
      const scope = retainedDirectionScope(editor, range.list, fragments as Node[]);
      if (!scope) return false;
      replacements = [scope];
    }
    const movedPath = (index: number, relative: readonly number[]) => {
      const slot = (before.length ? 1 : 0) + offsets[index]!;
      const base = ownsAuto ? [...range.listPath] : [...parentItemPath];
      return itemScopes[index]
        ? [...base, (ownsAuto ? 0 : blockIndex) + slot, ...relative]
        : [...base, (ownsAuto ? 0 : blockIndex) + slot + (relative[0] ?? 0), ...relative.slice(1)];
    };
    const transaction = editor.state.createTransaction();
    restructureNode(transaction, range.listPath, replacements);
    selectListRange(editor, transaction,
        movedPath(0, startRelative),
        movedPath(selected.length - 1, endRelative),
      );
    return dispatchListTransform(editor, transaction);
  }

  const outerListPath = parentItemPath.slice(0, -1);
  const outerList = getNodeAtPath(editor.state.doc, outerListPath);
  if (!kindForList(outerList)) return false;
  const parentItemIndex = parentItemPath.at(-1) as number;
  const nestedListIndex = range.listPath.at(-1) as number;
  const targetItemName = outerList.type.name === 'task_list' ? 'task_item' : 'list_item';
  const destination = listDirectionAt(editor.state.doc, outerListPath);
  const prepared = prepareSharedDirection(editor.state.doc, [
    ...range.list.content.slice(range.from, range.to + 1)
      .map((_, index) => ({ from: [...range.listPath, range.from + index], to: outerListPath })),
    // The unselected suffix is itself a fragment of the old context. Even
    // when the lifted item owns an independent auto/fixed direction, that
    // item's new child list must not start choosing direction independently.
    ...(range.to + 1 < range.list.childCount ? [{ from: range.listPath,
      to: [...range.listPath, range.to], fragment: true }] : []),
  ], sharedDirectionIdentity(editor));
  if (!prepared) return false;
  const sourceList = getNodeAtPath(prepared.document, range.listPath);
  const sourceParent = getNodeAtPath(prepared.document, parentItemPath);
  const lifted = sourceList.content.slice(range.from, range.to + 1)
    .map((item, index) => {
      const converted = matchesContentExpression([item], outerList.type.spec.content ?? '')
        ? item : convertListItem(editor, item, targetItemName);
      const fixed = converted && retainListDirection(converted,
        listDirectionAt(editor.state.doc, [...range.listPath, range.from + index]), destination);
      return fixed && retainSharedDirection(fixed, prepared.memberships.get([...range.listPath, range.from + index].join('.')));
    });
  if (lifted.some((item) => !item)) return false;
  const liftedItems = lifted as Node[];
  const before = sourceList.content.slice(0, range.from);
  const after = sourceList.content.slice(range.to + 1);
  const updatedParent = sourceParent.copy([
    ...sourceParent.content.slice(0, nestedListIndex),
    ...(before.length ? [copyListSlice(sourceList, before)] : []),
    ...sourceParent.content.slice(nestedListIndex + 1),
  ]);
  if (after.length) {
    const last = liftedItems.at(-1) as Node;
    const fixedSuffix = retainListDirection(copyListSlice(sourceList, after, range.to + 1),
      listDirectionAt(editor.state.doc, range.listPath), ownListDirection(last) ?? destination);
    const suffix = fixedSuffix && retainSharedDirection(fixedSuffix, prepared.memberships.get(range.listPath.join('.')));
    if (!suffix) return false;
    liftedItems[liftedItems.length - 1] = last.copy([
      ...last.content,
      suffix,
    ]);
  }
  const updatedOuter = outerList.copy([
    ...outerList.content.slice(0, parentItemIndex),
    updatedParent,
    ...liftedItems,
    ...outerList.content.slice(parentItemIndex + 1),
  ]);
  const transaction = editor.state.createTransaction();
  applySharedDirectionOwners(transaction, prepared);
  restructureNode(transaction, outerListPath, [updatedOuter]);
  selectListRange(editor, transaction,
      [...outerListPath, parentItemIndex + 1, ...startRelative],
      [...outerListPath, parentItemIndex + liftedItems.length, ...endRelative],
    );
  return dispatchListTransform(editor, transaction);
}

/** Wraps sibling text blocks in their existing parent, converts selected items (or a whole bullet/numbered list), or toggles it off. */
export function toggleList(editor: Editor, kind: ListKind, conversionScope: 'items' | 'list' = 'items'): boolean {
  if (!editor.editable || editor.state.selection instanceof GapSelection) return false;
  if (editor.state.selection instanceof CellSelection) {
    const selection = editor.state.selection;
    return editor.runCommandBatch(() => {
      for (const path of selection.cellPaths) {
        const range = nodeRangeAtPath(editor.state.doc, path);
        if (!editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, range.from + 1, range.to - 1)))
          || !toggleList(editor, kind, conversionScope)) return false;
      }
      return editor.dispatch(editor.createTransaction().setSelection(new CellSelection(editor.state.doc, selection.anchorCellPath, selection.headCellPath)));
    });
  }
  const target = listNames(kind);
  const targetListType = editor.state.schema.nodes[target.list];
  if (!targetListType || !editor.state.schema.nodes[target.item]) return false;
  const range = selectedListRange(editor);
  if (range) {
    // A mixed unordered list is one container. Converting selected items must
    // not split it into separate lists or change untouched siblings' kinds.
    const mixed = range.list.type.name !== 'ordered_list'
      && range.list.content.some(item => item.type.name === 'task_item')
      && range.list.content.some(item => item.type.name === 'list_item');
    if (mixed && kind !== 'ordered') {
      const selected = range.list.content.slice(range.from, range.to + 1);
      if (selected.every(item => item.type.name === target.item)) return outdentListItem(editor);
      const converted = selected.map(item => convertListItem(editor, item, target.item));
      if (converted.some(item => !item)) return false;
      const transaction = editor.state.createTransaction();
      transaction.step(new RestructureChildrenStep(range.listPath, range.from, selected, converted as Node[]));
      selectListRange(editor, transaction, editor.state.selection.path, editor.state.selection.endPath);
      return dispatchListTransform(editor, transaction);
    }
    if (range.list.type.name === target.list) return outdentListItem(editor);
    const wholeList = conversionScope === 'list' && kind !== 'task' && range.list.content.every(item => item.type.name === 'list_item');
    const firstItem = wholeList ? 0 : range.from;
    const lastItem = wholeList ? range.list.childCount - 1 : range.to;
    const selected = range.list.content.slice(firstItem, lastItem + 1)
      .map((item) => {
        const converted = convertListItem(editor, item, target.item);
        const layout = converted?.type.spec.attrs?.layout && layoutForListKind(converted.attrs.layout, kind, false);
        return converted && layout ? converted.type.create({ ...converted.attrs, layout }, converted.content) : converted;
      });
    if (selected.some((item) => !item)) return false;
    const before = range.list.content.slice(0, firstItem);
    const after = range.list.content.slice(lastItem + 1);
    const sharedAuto = ownListDirection(range.list) === 'auto'
      && Boolean(before.length || after.length || !targetListType.spec.attrs?.dir);
    let replacements: Node[];
    try {
      const converted = targetListType.create({ ...target.attrs,
        ...(targetListType.spec.attrs?.layout && isListLayout(range.list.attrs.layout)
          ? { layout: layoutForListKind(range.list.attrs.layout, kind, false) } : {}),
        ...(!sharedAuto && targetListType.spec.attrs?.dir && range.list.attrs.dir !== undefined ? { dir: range.list.attrs.dir } : {}),
        ...(!sharedAuto && targetListType.spec.attrs?.directionGroup && range.list.attrs.directionGroup !== undefined ? { directionGroup: range.list.attrs.directionGroup } : {}),
      }, selected as Node[]);
      replacements = [
        ...(before.length ? [copyListSlice(range.list, before)] : []),
        converted,
        ...(after.length ? [copyListSlice(range.list, after, lastItem + 1)] : []),
      ];
    } catch { return false; }
    let convertedPath = [
      ...range.listPath.slice(0, -1),
      (range.listPath.at(-1) as number) + (before.length ? 1 : 0),
    ];
    if (sharedAuto) {
      const fragments = replacements.map(node => scopeFragment(node, range.list));
      if (fragments.some(node => !node)) return false;
      const scope = retainedDirectionScope(editor, range.list, fragments as Node[]);
      if (!scope) return false;
      replacements = [scope];
      convertedPath = [...range.listPath, before.length ? 1 : 0];
    }
    const startRelative = editor.state.selection.path.slice(range.startItemPath.length);
    const endRelative = editor.state.selection.endPath.slice(range.endItemPath.length);
    const transaction = editor.state.createTransaction();
    restructureNode(transaction, range.listPath, replacements);
    selectListRange(editor, transaction,
        [...convertedPath, range.from - firstItem, ...startRelative],
        [...convertedPath, range.to - firstItem, ...endRelative],
      );
    if (editor.state.selection instanceof NodeSelection && editor.state.selection.nodePath.join('.') === range.listPath.join('.')) {
      transaction.setSelection(new NodeSelection(transaction.doc, convertedPath));
    }
    return dispatchListTransform(editor, transaction);
  }

  const { selection, doc, schema } = editor.state;
  const scope = blockSelectionRange(doc, selection);
  if (!scope) return false;
  const { parentPath, from, to } = scope;
  const parent = getNodeAtPath(doc, parentPath);
  const blocks = parent.content.slice(from, to);
  if (!blocks.length) return false;
  let items: Node[];
  let list: Node;
  try {
    items = blocks.map((block) => {
      const paragraph = block.type.name !== 'heading'
        ? block
        : schema.nodes.paragraph.create(Object.fromEntries(Object.entries(block.attrs).filter(([name]) =>
          !Object.hasOwn(block.type.spec.attrs ?? {}, name) || Object.hasOwn(schema.nodes.paragraph.spec.attrs ?? {}, name))), block.content, undefined, block.marks);
      return schema.node(target.item, target.item === 'task_item' ? { checked: false } : {}, [paragraph]);
    });
    list = targetListType.create(target.attrs, items);
  } catch { return false; }
  const transaction = editor.state.createTransaction();
  transaction.step(new RestructureChildrenStep(parentPath, from, blocks, [list]));
  return dispatchListTransform(editor, transaction);
}

export function addTableRow(editor: Editor, position: 'before' | 'after' = 'after'): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const { tablePath, table, map, cell: active } = context;
  const insertionIndex = active.row + (position === 'after' ? 1 : 0);
  const crossing = new Set(map.cells
    .filter((cell) => cell.row < insertionIndex && cell.row + cell.rowspan > insertionIndex)
    .map((cell) => cell.path.join('.')));
  const rows = table.content.map((row, rowIndex) => row.copy(row.content.map((cell, cellIndex) => {
    const path = [...tablePath, rowIndex, cellIndex];
    return crossing.has(path.join('.')) ? cell.withAttrs({ ...cell.attrs, rowspan: Number(cell.attrs.rowspan) + 1 }) : cell;
  })));
  const cells: Node[] = [];
  for (let column = 0; column < map.width; column += 1) {
    const covered = map.cells.some((cell) => crossing.has(cell.path.join('.'))
      && column >= cell.column && column < cell.column + cell.colspan);
    if (covered) continue;
    const reference = map.cellAt(Math.min(insertionIndex, map.height - 1), column)
      ?? map.cellAt(Math.max(0, insertionIndex - 1), column)
      ?? map.cells[0];
    const typeName = insertionIndex === 0 && reference?.node.type.name === 'table_header' ? 'table_header' : 'table_cell';
    const width = map.columnWidth(column);
    cells.push(editor.state.schema.node(typeName, {
      ...(typeName === 'table_header' ? { scope: 'col' } : {}),
      colwidth: width ? [width] : null,
    }, [emptyParagraph(editor)]));
  }
  const next = table.copy([
    ...rows.slice(0, insertionIndex),
    editor.state.schema.node('table_row', {}, cells),
    ...rows.slice(insertionIndex),
  ]);
  const transaction = editor.state.createTransaction().replaceNode(tablePath, [next]);
  const nextMap = TableMap.create(next, tablePath);
  const selected = nextMap.cellAt(insertionIndex, 0);
  if (selected) selectFirstText(transaction, selected.node, selected.path);
  return editor.dispatch(transaction);
}

export function deleteTableRow(editor: Editor): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const { tablePath, table, map, cell: active } = context;
  if (table.childCount <= 1) return removeNode(editor, tablePath);
  const rowIndex = active.row;
  const moved = map.cells
    .filter((cell) => cell.row === rowIndex && cell.rowspan > 1)
    .map((cell) => ({ column: cell.column, node: cell.node.withAttrs({ ...cell.node.attrs, rowspan: cell.rowspan - 1 }) }));
  const rows: Node[] = [];
  table.content.forEach((row, oldRowIndex) => {
    if (oldRowIndex === rowIndex) return;
    const own = row.content.map((cell, cellIndex) => {
      const info = map.cellInfo([...tablePath, oldRowIndex, cellIndex]);
      const crossesDeleted = Boolean(info && info.row < rowIndex && info.row + info.rowspan > rowIndex);
      return {
        column: info?.column ?? cellIndex,
        node: crossesDeleted ? cell.withAttrs({ ...cell.attrs, rowspan: Number(cell.attrs.rowspan) - 1 }) : cell,
      };
    });
    if (oldRowIndex === rowIndex + 1) own.push(...moved);
    own.sort((left, right) => left.column - right.column);
    rows.push(row.copy(own.map(({ node }) => node)));
  });
  const next = table.copy(rows);
  const selectedRow = Math.min(rowIndex, next.childCount - 1);
  const transaction = editor.state.createTransaction().replaceNode(tablePath, [next]);
  const nextMap = TableMap.create(next, tablePath);
  const selected = nextMap.cellAt(selectedRow, Math.min(active.column, nextMap.width - 1));
  if (selected) selectFirstText(transaction, selected.node, selected.path);
  return editor.dispatch(transaction);
}

export function addTableColumn(editor: Editor, position: 'before' | 'after' = 'after'): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const { tablePath, table, map, cell: active } = context;
  const insertionColumn = position === 'after' ? active.column + active.colspan : active.column;
  const rows = table.content.map((row, rowIndex) => {
    const left = insertionColumn > 0 ? map.cellAt(rowIndex, insertionColumn - 1) : null;
    const right = insertionColumn < map.width ? map.cellAt(rowIndex, insertionColumn) : null;
    if (left && right && left.path.join('.') === right.path.join('.')) {
      return row.copy(row.content.map((cell, cellIndex) => {
        const info = map.cellInfo([...tablePath, rowIndex, cellIndex]);
        if (!info || info.path.join('.') !== left.path.join('.')) return cell;
        const widths = Array.isArray(cell.attrs.colwidth) ? [...cell.attrs.colwidth] : Array(info.colspan).fill(0);
        widths.splice(insertionColumn - info.column, 0, 0);
        return cell.withAttrs({ ...cell.attrs, colspan: info.colspan + 1, colwidth: widths.some(Boolean) ? widths : null });
      }));
    }
    const anchors = map.cells.filter((cell) => cell.row === rowIndex).sort((a, b) => a.column - b.column);
    const insertionIndex = anchors.filter((cell) => cell.column < insertionColumn).length;
    const reference = right ?? left ?? anchors[0];
    const cellType = reference?.node.type.name === 'table_header' ? 'table_header' : 'table_cell';
    const width = map.columnWidth(Math.min(insertionColumn, map.width - 1));
    const cell = editor.state.schema.node(cellType, {
      ...(cellType === 'table_header' ? { scope: reference?.node.attrs.scope ?? 'col' } : {}),
      colwidth: width ? [width] : null,
    }, [emptyParagraph(editor)]);
    return row.copy([...row.content.slice(0, insertionIndex), cell, ...row.content.slice(insertionIndex)]);
  });
  const next = table.copy(rows);
  const transaction = editor.state.createTransaction().replaceNode(tablePath, [next]);
  const nextMap = TableMap.create(next, tablePath);
  const selected = nextMap.cellAt(active.row, insertionColumn);
  if (selected) selectFirstText(transaction, selected.node, selected.path);
  return editor.dispatch(transaction);
}

export function deleteTableColumn(editor: Editor): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const { tablePath, table, map, cell: active } = context;
  const column = active.column;
  if (map.width <= 1) return removeNode(editor, tablePath);
  const rows = table.content.map((row, rowIndex) => row.copy(row.content.flatMap((cell, cellIndex) => {
    const info = map.cellInfo([...tablePath, rowIndex, cellIndex]);
    if (!info || column < info.column || column >= info.column + info.colspan) return [cell];
    if (info.colspan === 1) return [];
    const widths = Array.isArray(cell.attrs.colwidth) ? [...cell.attrs.colwidth] : Array(info.colspan).fill(0);
    widths.splice(column - info.column, 1);
    return [cell.withAttrs({ ...cell.attrs, colspan: info.colspan - 1, colwidth: widths.some(Boolean) ? widths : null })];
  })));
  const next = table.copy(rows);
  const transaction = editor.state.createTransaction().replaceNode(tablePath, [next]);
  const nextMap = TableMap.create(next, tablePath);
  const selected = nextMap.cellAt(active.row, Math.min(column, nextMap.width - 1));
  if (selected) selectFirstText(transaction, selected.node, selected.path);
  return editor.dispatch(transaction);
}

/** Moves through table cells with spreadsheet-style Tab navigation. */
export function moveTableCell(editor: Editor, direction: 'next' | 'previous' = 'next'): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const cells = [...context.map.cells].sort((left, right) => left.row - right.row || left.column - right.column);
  const index = cells.findIndex((cell) => cell.path.join('.') === context.cell.path.join('.'));
  const target = cells[index + (direction === 'next' ? 1 : -1)];
  if (!target && direction === 'next') return addTableRow(editor, 'after');
  if (!target) return false;
  const transaction = editor.state.createTransaction();
  selectFirstText(transaction, target.node, target.path);
  editor.dispatch(transaction);
  return true;
}
