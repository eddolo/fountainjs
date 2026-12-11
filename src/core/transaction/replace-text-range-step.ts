import { Node } from '../schema';
import { assertTextRange, getNodeAtPath, replaceNodeAtPath } from './path';
import { replaceNestedTextRange } from './nested-range-replacement';
import { ReplaceTextStep } from './replace-text-step';
import { StepMap, textPointToPosition } from './mapping';
import { Step } from './step';

function samePath(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

function replaceAcrossSiblingTextBlocks(
  doc: Node,
  startPath: readonly number[],
  from: number,
  endPath: readonly number[],
  to: number,
  text: string,
): Node | null {
  if (startPath.length < 2 || endPath.length !== startPath.length) return null;
  const parentPath = startPath.slice(0, -2);
  if (!samePath(parentPath, endPath.slice(0, -2))) return null;
  const startBlockIndex = startPath.at(-2) as number;
  const endBlockIndex = endPath.at(-2) as number;
  if (startBlockIndex === endBlockIndex) return null;
  if (startBlockIndex > endBlockIndex) throw new Error('Text ranges must be ordered from start to end.');
  const parent = getNodeAtPath(doc, parentPath);
  const startBlock = parent.child(startBlockIndex);
  const endBlock = parent.child(endBlockIndex);
  if (!startBlock.type.isBlock || !endBlock.type.isBlock
    || startBlock.content.some(child => !child.type.isInline)
    || endBlock.content.some(child => !child.type.isInline)) return null;
  const startIndex = startPath.at(-1) as number;
  const endIndex = endPath.at(-1) as number;
  const start = startBlock.child(startIndex);
  const end = endBlock.child(endIndex);
  assertTextRange(start, from, start.text?.length ?? 0);
  assertTextRange(end, 0, to);

  const prefix = (start.text ?? '').slice(0, from);
  const suffix = (end.text ?? '').slice(to);
  // A deletion from block start to block start leaves the entire end block
  // alive, including its type, paragraph properties, and inline content.
  const merged = !startIndex && !from && !endIndex && !to && !text ? endBlock : startBlock.copy([
    ...startBlock.content.slice(0, startIndex),
    start.withText(prefix + text),
    ...(suffix ? [end.withText(suffix)] : []),
    ...endBlock.content.slice(endIndex + 1),
  ]);
  const replacement = parent.copy([
    ...parent.content.slice(0, startBlockIndex),
    merged,
    ...parent.content.slice(endBlockIndex + 1),
  ]);
  return parentPath.length ? replaceNodeAtPath(doc, parentPath, replacement) : replacement;
}

/** Replaces an ordered range across inline fragments, text blocks, or nested text leaves. */
export class ReplaceTextRangeStep extends Step {
  constructor(
    public readonly startPath: readonly number[],
    public readonly from: number,
    public readonly endPath: readonly number[],
    public readonly to: number,
    public readonly text: string,
  ) { super(); }

  apply(doc: Node): Node {
    if (samePath(this.startPath, this.endPath)) {
      return new ReplaceTextStep(this.startPath, this.from, this.to, this.text).apply(doc);
    }
    if (!this.startPath.length || !this.endPath.length) throw new Error('Text ranges must resolve to text nodes.');
    const startParentPath = this.startPath.slice(0, -1);
    const endParentPath = this.endPath.slice(0, -1);
    if (!samePath(startParentPath, endParentPath)) {
      return replaceAcrossSiblingTextBlocks(doc, this.startPath, this.from, this.endPath, this.to, this.text)
        ?? replaceNestedTextRange(doc, this.startPath, this.from, this.endPath, this.to, this.text).document;
    }

    const startIndex = this.startPath.at(-1) as number;
    const endIndex = this.endPath.at(-1) as number;
    if (startIndex >= endIndex) throw new Error('Cross-fragment ranges must be ordered from start to end.');

    const start = getNodeAtPath(doc, this.startPath);
    const end = getNodeAtPath(doc, this.endPath);
    assertTextRange(start, this.from, start.text?.length ?? 0);
    assertTextRange(end, 0, this.to);
    const parent = getNodeAtPath(doc, startParentPath);
    const prefixAndReplacement = start.withText((start.text ?? '').slice(0, this.from) + this.text);
    const suffix = (end.text ?? '').slice(this.to);
    const content = [
      ...parent.content.slice(0, startIndex),
      prefixAndReplacement,
      ...(suffix ? [end.withText(suffix)] : []),
      ...parent.content.slice(endIndex + 1),
    ];
    return replaceNodeAtPath(doc, startParentPath, parent.copy(content));
  }

  override getMap(doc: Node): StepMap {
    const sameParent = samePath(this.startPath.slice(0, -1), this.endPath.slice(0, -1));
    if (!sameParent && !replaceAcrossSiblingTextBlocks(doc, this.startPath, this.from, this.endPath, this.to, this.text)) {
      return replaceNestedTextRange(doc, this.startPath, this.from, this.endPath, this.to, this.text).map;
    }
    const start = textPointToPosition(doc, this.startPath, this.from);
    const end = textPointToPosition(doc, this.endPath, this.to);
    return new StepMap([start, end - start, this.text.length]);
  }
}
