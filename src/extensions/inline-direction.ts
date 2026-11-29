import type { Editor } from '../core/editor';
import type { Node } from '../core/schema';
import { NodeSelection, RangeSelection, Selection } from '../core/selection';
import { isTextDirection } from '../core/text-direction';
import { nodeRangeAtPath, StepMap, textPointToPosition } from '../core/transaction/mapping';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';
import { ReplaceNodeStep } from '../core/transaction/replace-node-step';

function textSelection(editor: Editor): Selection | null {
  const { selection } = editor.state;
  return selection instanceof RangeSelection ? selection.textSelection
    : selection instanceof Selection ? selection : null;
}

/** Finds the innermost isolation containing the entire selection. */
export function getActiveInlineDirection(editor: Editor): { node: Node; path: readonly number[] } | null {
  const { doc, selection } = editor.state;
  const text = textSelection(editor);
  const start = selection instanceof NodeSelection ? selection.nodePath : text?.path;
  const end = selection instanceof NodeSelection ? selection.nodePath : text?.endPath;
  if (!start || !end) return null;
  let node = doc, active = null;
  for (let depth = 0; depth < start.length && start[depth] === end[depth]; depth++) {
    node = node.child(start[depth]!);
    if (node.type.name !== 'inline_direction') continue;
    const path = start.slice(0, depth + 1);
    if (selection instanceof RangeSelection) {
      const range = nodeRangeAtPath(doc, path);
      if (selection.structuralFrom < range.from || selection.structuralTo > range.to) continue;
    }
    active = { node, path };
  }
  return active;
}

/** Only the two wrapper tokens change positions. The text and existing
 * formatting remain the same, so comments and selections can follow them. */
class ChangeIsolationStep extends ReplaceNodeStep {
  constructor(path: readonly number[], content: readonly Node[], private readonly boundaries?: readonly [number, number]) {
    super(path, content);
  }

  override getMap(doc: Node): StepMap {
    const { from, to } = nodeRangeAtPath(doc, this.path);
    return this.boundaries
      ? new StepMap([from + this.boundaries[0], 0, 1, from + this.boundaries[1], 0, 1])
      : new StepMap([from, 1, 0, to - 1, 1, 0]);
  }
}

/** Wraps selected inline text, changes the containing isolation, or unwraps it
 * when direction is undefined. A new isolation must fit within one inline parent. */
export function setInlineDirection(editor: Editor, direction: 'auto' | 'ltr' | 'rtl' | undefined): boolean {
  if (!editor.editable || direction !== undefined && !isTextDirection(direction)) return false;
  const { doc, schema, selection } = editor.state;
  const transaction = editor.createTransaction();
  try {
    const active = getActiveInlineDirection(editor);
    if (active) {
      const { node, path } = active;
      if (direction !== undefined) {
        if (node.attrs.dir === direction) return false;
        transaction.setNodeAttrs(path, { ...node.attrs, dir: direction });
      } else {
        const content = node.marks.length ? node.content.map(child => child.withMarks([
          ...node.marks.filter(mark => !child.marks.some(local => local.type === mark.type)), ...child.marks,
        ])) : node.content;
        transaction.step(new ChangeIsolationStep(path, content));
      }
    } else {
      const type = schema.nodes.inline_direction, text = textSelection(editor);
      if (!direction || !type || !text || text.isCollapsed) return false;
      const parentPath = text.path.slice(0, -1);
      if (!parentPath.length || comparePaths(parentPath, text.endPath.slice(0, -1)) !== 0) return false;
      const parent = getNodeAtPath(doc, parentPath), start = text.path.at(-1)!, end = text.endPath.at(-1)!;
      const first = parent.child(start), last = parent.child(end);
      if (!first.isText || !last.isText) return false;
      const from = textPointToPosition(doc, text.path, text.from), to = textPointToPosition(doc, text.endPath, text.to);
      if (from >= to || selection instanceof RangeSelection
          && (from !== selection.structuralFrom || to !== selection.structuralTo)) return false;
      const children = parent.content.slice(start, end + 1).flatMap((node, index) => {
        if (!node.isText) return [node];
        const value = node.text!;
        const part = value.slice(index === 0 ? text.from : 0, index === end - start ? text.to : value.length);
        return part === value ? [node] : part ? [node.withText(part)] : [];
      });
      const prefix = first.text!.slice(0, text.from), suffix = last.text!.slice(text.to);
      const owner = parent.copy([
        ...parent.content.slice(0, start),
        ...(prefix ? [first.withText(prefix)] : []),
        type.create({ dir: direction }, children),
        ...(suffix ? [last.withText(suffix)] : []),
        ...parent.content.slice(end + 1),
      ]);
      const offset = nodeRangeAtPath(doc, parentPath).from;
      transaction.step(new ChangeIsolationStep(parentPath, [owner], [from - offset, to - offset]));
    }
    schema.validate(transaction.doc);
  } catch { return false; }
  return editor.dispatch(transaction);
}
