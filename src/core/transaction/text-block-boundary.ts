import type { Node } from '../schema';
import { nodeRangeAtPath, StepMap } from './mapping';
import { getNodeAtPath, replaceNodeAtPath } from './path';
import { Step } from './step';

export const TEXT_BLOCK_JOIN_META = 'fountain$textBlockJoin';

interface JoinedTextBlockContent {
  readonly content: readonly Node[];
  readonly caretIndex: number;
  readonly caretOffset: number;
}

/** Finds the caret at the shared edge while keeping all substantive inline content. */
export function joinTextBlockContent(left: Node, right: Node): JoinedTextBlockContent {
  const leftContent = [...left.content];
  const rightContent = [...right.content];
  let emptyBoundary: Node | undefined;
  while (leftContent.at(-1)?.isText && (leftContent.at(-1)?.text?.length ?? 0) === 0) {
    const removed = leftContent.pop();
    emptyBoundary ??= removed;
  }
  while (rightContent[0]?.isText && (rightContent[0]?.text?.length ?? 0) === 0) {
    const removed = rightContent.shift();
    emptyBoundary ??= removed;
  }

  const boundaryIndex = leftContent.length;
  const before = leftContent.at(-1);
  if (before?.isText) {
    return {
      content: [...leftContent, ...rightContent],
      caretIndex: boundaryIndex - 1,
      caretOffset: before.text?.length ?? 0,
    };
  }
  if (rightContent[0]?.isText) {
    return { content: [...leftContent, ...rightContent], caretIndex: boundaryIndex, caretOffset: 0 };
  }

  const caret = emptyBoundary ?? left.type.schema.text('');
  return {
    content: [...leftContent, caret, ...rightContent],
    caretIndex: boundaryIndex,
    caretOffset: 0,
  };
}

/** Joins adjacent text blocks by removing their two boundary units. */
export class JoinTextBlocksStep extends Step {
  readonly path: readonly number[];
  readonly joined: JoinedTextBlockContent;

  constructor(path: readonly number[], private readonly left: Node, private readonly right: Node) {
    super();
    if (!path.length) throw new Error('A block join needs a non-root path.');
    this.path = Object.freeze([...path]);
    this.joined = joinTextBlockContent(left, right);
  }

  apply(doc: Node): Node {
    const parentPath = this.path.slice(0, -1), index = this.path.at(-1)!;
    const parent = getNodeAtPath(doc, parentPath);
    const left = parent.child(index), right = parent.child(index + 1);
    if (!left.eq(this.left) || !right.eq(this.right)) throw new Error('Block join source content changed.');
    const joined = left.copy(this.joined.content);
    return replaceNodeAtPath(doc, parentPath, parent.copy([
      ...parent.content.slice(0, index), joined, ...parent.content.slice(index + 2),
    ]));
  }

  override getMap(doc: Node): StepMap {
    return new StepMap([nodeRangeAtPath(doc, this.path).to - 1, 2, 0]);
  }

  getRetainedJoin(): readonly number[] { return this.path; }
}
