import type { Node } from '../schema';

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
