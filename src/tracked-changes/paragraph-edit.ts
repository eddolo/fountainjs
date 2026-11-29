import { Selection, type EditorState, type Node, type Transaction } from '../core';
import { ReplaceNodeStep } from '../core/transaction/replace-node-step';
import { SplitNodeStep } from '../core/transaction/split-node-step';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';
import { TEXT_BLOCK_JOIN_META } from '../core/transaction/text-block-boundary';
import {
  normalizeTrackedChangeList,
  resolveTrackedSuggestion,
  trackParagraphBoundary,
  TRACKED_NODE_ATTRIBUTE,
  type TrackedChangeBase,
  type TrackedChangeRecord,
  type TrackedChangesUser,
} from './model';

function nextSibling(path: readonly number[]): number[] {
  return [...path.slice(0, -1), path.at(-1)! + 1];
}

export function paragraphEdit(transaction: Transaction): { path: readonly number[]; join: boolean } | undefined {
  const [first, second] = transaction.steps;
  if (transaction.steps.length === 1 && first instanceof SplitNodeStep && first.splitPath.length === 1
    && first.before.type.name === 'paragraph' && first.rightShapes[0]?.type === first.before.type) {
    return { path: first.path, join: false };
  }
  const path = transaction.getMeta<readonly number[]>(TEXT_BLOCK_JOIN_META);
  const removed = second ?? first;
  if (!Array.isArray(path) || !path.length || transaction.steps.length > 2 || !(removed instanceof ReplaceNodeStep)
    || removed.content.length || comparePaths(removed.path, nextSibling(path))) return;
  if (second && (!(first instanceof ReplaceNodeStep) || first.content.length !== 1
    || first.content[0]!.type.name !== 'paragraph' || comparePaths(first.path, path))) return;
  return { path, join: true };
}

function changes(node: Node): readonly TrackedChangeRecord[] {
  const value = node.attrs[TRACKED_NODE_ATTRIBUTE];
  return value === undefined ? [] : normalizeTrackedChangeList(value);
}

function isBoundary(change: TrackedChangeRecord): boolean {
  return change.component === 'paragraphSplit' || change.component === 'paragraphJoin' || change.component === 'paragraphBoundaryEnd';
}

export function touchesPendingBoundary(transaction: Transaction, before: Node): boolean {
  const edit = paragraphEdit(transaction);
  return Boolean(edit && (changes(getNodeAtPath(before, edit.path)).some(isBoundary)
    || edit.join && changes(getNodeAtPath(before, nextSibling(edit.path))).some(isBoundary)));
}

function setChanges(transaction: Transaction, path: readonly number[], paragraph: Node): Transaction {
  return transaction.setNodeAttrs(path, { [TRACKED_NODE_ATTRIBUTE]: paragraph.attrs[TRACKED_NODE_ATTRIBUTE] });
}

function withChanges(node: Node, records: readonly TrackedChangeRecord[]): Node {
  const attrs = { ...node.attrs };
  delete attrs[TRACKED_NODE_ATTRIBUTE];
  if (records.length) attrs[TRACKED_NODE_ATTRIBUTE] = records;
  return node.withAttrs(attrs);
}

export function prepareParagraphEdit(
  proposed: Transaction,
  state: EditorState,
  edit: { path: readonly number[]; join: boolean },
  author: TrackedChangesUser | undefined,
  createBase: () => TrackedChangeBase,
): Transaction | undefined {
  const { path, join } = edit;
  const rightPath = nextSibling(path);
  const left = getNodeAtPath(state.doc, path);
  const right = getNodeAtPath(join ? state.doc : proposed.doc, rightPath);
  if (left.type.name !== 'paragraph' || right.type !== left.type) return;
  const leftChanges = changes(left);
  const rightChanges = join ? changes(right) : [];
  if (![...leftChanges, ...rightChanges].every(isBoundary) || !author && !leftChanges.length && !rightChanges.length) return;

  if (!join) {
    const landing = proposed.selection;
    let leftHalf = withChanges(getNodeAtPath(proposed.doc, path), leftChanges.filter(change => change.component === 'paragraphBoundaryEnd'));
    let rightHalf = withChanges(right, leftChanges.filter(change => change.component !== 'paragraphBoundaryEnd'));
    if (author) [leftHalf, rightHalf] = trackParagraphBoundary(leftHalf, rightHalf, createBase(), false, true);
    setChanges(proposed, path, leftHalf);
    return setChanges(proposed, rightPath, rightHalf).setSelection(landing);
  }

  const boundary = leftChanges.find(change => change.component !== 'paragraphBoundaryEnd');
  if (boundary) {
    // Deleting your own newly suggested split withdraws that decision.
    if (author?.id !== boundary.user.id || boundary.component !== 'paragraphSplit' || !boundary.retainLeftParagraph
      || leftChanges.some(change => change.id === boundary.id && change.component === 'paragraphBoundaryEnd')
      || rightChanges.some(change => change.id === boundary.id && change.component === 'paragraphSplit')) return;
    const merged = getNodeAtPath(resolveTrackedSuggestion(state.doc, boundary.id, 'reject'), path);
    const landing = proposed.selection;
    return setChanges(proposed, path, merged).setSelection(landing);
  }
  if (!author) {
    const merged = withChanges(getNodeAtPath(proposed.doc, path), [...leftChanges, ...rightChanges]);
    const landing = proposed.selection;
    return setChanges(proposed, path, merged).setSelection(landing);
  }

  const [first, second] = trackParagraphBoundary(left, right, createBase(), true, true);
  const result = state.createTransaction();
  const last = left.content.at(-1);
  const firstOnRight = right.content[0];
  if (!last?.isText && !firstOnRight?.isText) {
    result.replaceNode(path, [first.copy([...first.content, state.schema.text('')])]);
  } else setChanges(result, path, first);
  setChanges(result, rightPath, second);
  const landing = !last?.isText && firstOnRight?.isText
    ? Selection.cursor([...rightPath, 0], 0)
    : Selection.cursor([...path, last?.isText ? left.childCount - 1 : left.childCount], last?.text?.length ?? 0);
  for (const [key, value] of proposed.getMetaEntries()) result.setMeta(key, value);
  return result.setSelection(landing);
}
