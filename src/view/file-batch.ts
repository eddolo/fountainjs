import { topLevelPosition, type Editor } from '../core';

// Private to the input pipeline. The public upload commands use the selection.
export const batchPosition = Symbol('file batch position');
export type FileBatch = { [batchPosition]?: number };

export function filePosition(editor: Editor): number {
  const { doc, selection } = editor.state;
  const index = Math.max(0, Math.min(doc.childCount, (selection.endPath[0] ?? doc.childCount - 1) + 1));
  return topLevelPosition(doc, index);
}
