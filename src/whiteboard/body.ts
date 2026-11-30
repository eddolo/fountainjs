import { createEditor, EditorState, Schema, selectionAtPosition, type Editor, type MarkSpec, type Node, type NodeJSON, type SchemaSpec, type Transaction } from '../core';
import { em } from '../extensions/marks/em';
import { strike } from '../extensions/marks/strike';
import { strong } from '../extensions/marks/strong';
import { underline } from '../extensions/marks/underline';
import { bulletList } from '../extensions/nodes/bullet-list';
import { hardBreak } from '../extensions/nodes/hard-break';
import { heading } from '../extensions/nodes/heading';
import { listItem } from '../extensions/nodes/list-item';
import { orderedList } from '../extensions/nodes/ordered-list';
import { paragraph } from '../extensions/nodes/paragraph';
import { text } from '../extensions/nodes/text';
import { historyPlugin } from '../extensions/plugins/history';

const textAppearance = {
  align: { default: undefined, validate: (value: unknown) => value === undefined || paragraph.attrs!.align.validate!(value) },
  alignExplicit: paragraph.attrs!.alignExplicit,
  dir: paragraph.attrs!.dir,
};

const spec: SchemaSpec = {
  nodes: {
    doc: { content: 'block+' },
    paragraph: { ...paragraph, attrs: textAppearance },
    heading: { ...heading, attrs: { level: heading.attrs!.level, ...textAppearance } },
    bullet_list: { ...bulletList, attrs: undefined },
    ordered_list: { ...orderedList, attrs: { start: orderedList.attrs!.start } },
    list_item: { ...listItem, attrs: undefined },
    hard_break: hardBreak,
    text,
  },
  marks: { strong, em, underline, strike },
};

export const cardBodyNodes: SchemaSpec['nodes'] = spec.nodes;
export const cardBodyMarks: Record<string, MarkSpec> = spec.marks!;
const bodySchema = new Schema(spec);

// Bounds both the JSON recursion before schema loading and the work done by
// the mounted editor for one card. This profile carries semantic attributes.
export function readCardBody(value: NodeJSON): Node {
  let units = 0, characters = 0;
  function inspect(node: NodeJSON, depth: number): void {
    if (depth > 12 || ++units > 110 || !node || !Object.hasOwn(cardBodyNodes, node.type)
      || (depth > 0 && node.type === 'doc')
      || (node.content !== undefined && (!Array.isArray(node.content) || node.content.length > 110))
      || (node.marks !== undefined && (!Array.isArray(node.marks) || node.marks.length > 4))) {
      throw new TypeError('Unsupported card content.');
    }
    if (node.type === 'text' && (typeof node.text !== 'string' || node.content !== undefined)) {
      throw new TypeError('Invalid card text.');
    }
    characters += node.text?.length ?? 0;
    if (characters > 2_400) throw new RangeError('Card text exceeds 2,400 characters.');
    const attributes = cardBodyNodes[node.type].attrs ?? {};
    for (const [key, attr] of Object.entries(node.attrs ?? {})) {
      if (!Object.hasOwn(attributes, key) || typeof attr === 'object') throw new TypeError('Unsupported card text attributes.');
    }
    for (const mark of node.marks ?? []) {
      if (++units > 110 || !mark || !Object.hasOwn(cardBodyMarks, mark.type) || Object.keys(mark.attrs ?? {}).length) {
        throw new TypeError('Unsupported card text formatting.');
      }
    }
    for (const child of node.content ?? []) inspect(child, depth + 1);
  }
  if (value?.type !== 'doc') throw new TypeError('Expected a card text document.');
  inspect(value, 0);
  const body = bodySchema.nodeFromJSON(value);
  if (JSON.stringify(body.toJSON()).length > 5_200) throw new RangeError('Card text exceeds the saved size limit.');
  return body;
}

function textBody(value: string): NodeJSON {
  return { type: 'doc', content: value.split(/\r\n?|\n/u).map(line => ({
    type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}),
  })) };
}

/** Creates an isolated editing draft. Save its JSON with updateWhiteboardCard. */
export function createWhiteboardCardEditor(content: string | NodeJSON): Editor {
  const source = typeof content === 'string' ? textBody(content) : content;
  const doc = readCardBody(source);
  const selection = doc.child(0).type.spec.paragraphFlow === 'text' && !doc.child(0).childCount
    ? selectionAtPosition(doc, 1) : undefined;
  return createEditor({ schema: spec, state: EditorState.create({ schema: bodySchema, doc, selection, plugins: [historyPlugin] }) });
}

/** Renders a stable text equivalent with block boundaries and line breaks. */
export function plainCardText(node: Node): string {
  if (node.isText) return node.text ?? '';
  if (node.type.name === 'hard_break') return '\n';
  const inline = node.type.name === 'paragraph' || node.type.name === 'heading';
  return node.content.map(plainCardText).join(inline ? '' : '\n');
}

/** Preserve the exact text ranges for edits that keep the existing structure and marks. */
export function patchCardText(transaction: Transaction, before: Node, content: readonly Node[], path: readonly number[]): boolean {
  const edits: Array<{ path: readonly number[]; from: number; to: number; text: string }> = [];
  function compare(previous: Node, current: Node, path: readonly number[]): boolean {
    if (previous.eq(current)) return true;
    if (previous.type !== current.type || previous.childCount !== current.childCount
      || JSON.stringify(previous.attrs) !== JSON.stringify(current.attrs) || previous.marks.length !== current.marks.length
      || previous.marks.some((mark, index) => !mark.eq(current.marks[index]))) return false;
    if (previous.isText) {
      const left = Array.from(previous.text!), right = Array.from(current.text!);
      let start = 0, leftEnd = left.length, rightEnd = right.length;
      while (start < leftEnd && start < rightEnd && left[start] === right[start]) start++;
      while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) { leftEnd--; rightEnd--; }
      const from = left.slice(0, start).join('').length;
      const to = from + left.slice(start, leftEnd).join('').length;
      edits.push({ path, from, to, text: right.slice(start, rightEnd).join('') });
      return true;
    }
    return previous.content.every((child, index) => compare(child, current.child(index), [...path, index]));
  }
  if (before.childCount !== content.length || !before.content.every((node, index) => compare(node, content[index], [...path, index]))) return false;
  for (const edit of edits.reverse()) transaction.replaceText(edit.path, edit.from, edit.to, edit.text);
  return true;
}
