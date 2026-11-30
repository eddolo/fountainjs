import { createEditor, EditorState, ReplaceDocumentStep, ReplaceTextStep, resolveDocumentPoint, Schema, selectionAtPosition, Step, StepMap, type Editor, type Mark, type MarkSpec, type Node, type NodeJSON, type SchemaSpec, type Transaction } from '../core';
import { childOffset } from '../core/schema/child-offset';
import { comparePaths, replaceNodeAtPath } from '../core/transaction/path';
import { SplitNodeStep } from '../core/transaction/split-node-step';
import { JoinTextBlocksStep } from '../core/transaction/text-block-boundary';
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

interface DraftEdit { transaction: Transaction; previous: DraftEdit | null }
interface DraftLog { base: Node; edits: WeakMap<Node, DraftEdit | null> }
const drafts = new WeakMap<Editor, DraftLog>();

/** Creates an isolated editing draft whose operations can be saved together. */
export function createWhiteboardCardEditor(content: string | NodeJSON): Editor {
  const source = typeof content === 'string' ? textBody(content) : content;
  const doc = readCardBody(source);
  const selection = doc.child(0).type.spec.paragraphFlow === 'text' && !doc.child(0).childCount
    ? selectionAtPosition(doc, 1) : undefined;
  const editor = createEditor({ schema: spec, state: EditorState.create({ schema: bodySchema, doc, selection, plugins: [historyPlugin] }) });
  const log: DraftLog = { base: doc, edits: new WeakMap([[doc, null]]) };
  drafts.set(editor, log);
  editor.subscribe((state, transaction) => {
    if (transaction.getMeta('history$reset') === true) {
      log.base = state.doc;
      log.edits = new WeakMap([[state.doc, null]]);
    } else if (transaction.docChanged && !log.edits.has(state.doc)) {
      // Undo and redo revisit known snapshots. Keep the plan for that branch.
      const previous = log.edits.get(transaction.originalDoc);
      if (previous !== undefined) log.edits.set(state.doc, { transaction, previous });
    }
  });
  return editor;
}

class CardDraftStep extends Step {
  readonly getRetainedSplit?: SplitNodeStep['getRetainedSplit'];
  readonly getRetainedJoin?: JoinTextBlocksStep['getRetainedJoin'];

  constructor(
    private readonly index: number,
    private readonly content: readonly Node[],
    private readonly maps: readonly StepMap[],
    split?: ReturnType<SplitNodeStep['getRetainedSplit']>,
    join?: readonly number[],
  ) {
    super();
    if (split) this.getRetainedSplit = () => ({
      textPath: [index, ...split.textPath],
      rightTextPath: [index, ...split.rightTextPath],
      offset: split.offset,
    });
    if (join) this.getRetainedJoin = () => [index, ...join];
  }

  apply(doc: Node): Node {
    return replaceNodeAtPath(doc, [this.index], doc.child(this.index).copy(this.content));
  }

  override getMap(): StepMap { return this.maps[0] ?? StepMap.empty; }
  override getMaps(): readonly StepMap[] { return this.maps; }
}

/** Converts an exact draft plan into operations scoped to one formatted card. */
export function patchCardDraft(transaction: Transaction, draft: Editor, card: Node, index: number): boolean {
  const log = drafts.get(draft);
  const tail = log?.edits.get(draft.state.doc);
  if (!log || !tail || draft.isDestroyed || !card.childCount) return false;
  const baseline = bodySchema.node('doc', {}, card.content.map(node => bodySchema.nodeFromJSON(node.toJSON())));
  if (!baseline.eq(log.base)) return false;
  readCardBody(draft.getJSON());
  const changes: Transaction[] = [];
  for (let entry: DraftEdit | null = tail; entry; entry = entry.previous) changes.push(entry.transaction);

  const offset = childOffset(transaction.doc, index) + 1;
  const projected = new WeakMap<Node, Node>(log.base.content.map((node, child) => [node, card.child(child)]));
  const project = (node: Node): Node => {
    let converted = projected.get(node);
    if (!converted) {
      converted = card.type.schema.node(node.type.name, node.attrs, node.content.map(project), node.text,
        node.marks.map(mark => card.type.schema.marks[mark.type.name].create(mark.attrs)));
      projected.set(node, converted);
    }
    return converted;
  };

  // Adjacent keystrokes in one run need one retained write at publication.
  const steps: Step[] = [];
  for (const change of changes.reverse()) {
    for (const step of change.steps) {
      if (step instanceof ReplaceDocumentStep) return false;
      const previous = steps.at(-1);
      if (previous instanceof ReplaceTextStep && step instanceof ReplaceTextStep
        && previous.from === previous.to && step.from === step.to && previous.from + previous.text.length === step.from
        && comparePaths(previous.path, step.path) === 0) {
        steps[steps.length - 1] = new ReplaceTextStep(previous.path, previous.from, previous.to, previous.text + step.text);
      } else steps.push(step);
    }
  }
  let before = log.base;
  for (const step of steps) {
    const relative = step.getMaps?.(before) ?? [step.getMap(before)];
    const maps = relative.map(map => new StepMap(map.ranges.map((value, part) => part % 3 === 0 ? value + offset : value)));
    before = step.apply(before);
    transaction.step(new CardDraftStep(index, before.content.map(project), maps,
      step instanceof SplitNodeStep ? step.getRetainedSplit() : undefined,
      step instanceof JoinTextBlocksStep ? step.getRetainedJoin() : undefined));
  }
  return before.eq(draft.state.doc);
}

/** Renders a stable text equivalent with block boundaries and line breaks. */
export function plainCardText(node: Node): string {
  if (node.isText) return node.text ?? '';
  if (node.type.name === 'hard_break') return '\n';
  const inline = node.type.name === 'paragraph' || node.type.name === 'heading';
  return node.content.map(plainCardText).join(inline ? '' : '\n');
}

/** Preserve the exact text ranges for edits that keep the existing structure and marks. */
function patchCardText(transaction: Transaction, before: Node, content: readonly Node[], path: readonly number[]): boolean {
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

interface MarkedRun { from: number; to: number; marks: readonly Mark[] }

// Record the text layout independently of run boundaries introduced by marks.
// A hard break or any other non-text child remains part of the structure.
function markLayout(node: Node, start: number, runs: MarkedRun[]): unknown {
  const children = [];
  let position = start + 1;
  let text = '';
  for (const child of node.content) {
    if (child.isText) {
      text += child.text!;
      if (child.nodeSize) runs.push({ from: position, to: position + child.nodeSize, marks: child.marks });
    } else {
      if (text) children.push(text);
      text = '';
      children.push(markLayout(child, position, runs));
    }
    position += child.nodeSize;
  }
  if (text) children.push(text);
  return [node.type.name, node.attrs, node.marks.map(mark => mark.toJSON()), children];
}

function patchCardMarks(transaction: Transaction, before: Node, content: readonly Node[], index: number): boolean {
  const oldRuns: MarkedRun[] = [], newRuns: MarkedRun[] = [];
  const start = childOffset(transaction.doc, index);
  const oldLayout = markLayout(before, start, oldRuns);
  const newLayout = markLayout(before.copy(content), start, newRuns);
  if (JSON.stringify(oldLayout) !== JSON.stringify(newLayout)) return false;

  for (let left = 0, right = 0; left < oldRuns.length && right < newRuns.length;) {
    const previous = oldRuns[left], current = newRuns[right];
    const from = Math.max(previous.from, current.from), to = Math.min(previous.to, current.to);
    if (from < to) {
      function applyMark(mark: Mark, add: boolean) {
        // Mark steps can split a run. Resolve each range against the latest tree.
        const first = resolveDocumentPoint(transaction.doc, from);
        const last = resolveDocumentPoint(transaction.doc, to, -1);
        if (first.kind !== 'text' || last.kind !== 'text') throw new RangeError('Invalid card formatting range.');
        if (add) transaction.addMarkRange(first.path, first.offset, last.path, last.offset, mark);
        else transaction.removeMarkRange(first.path, first.offset, last.path, last.offset, mark.type);
      }
      for (const mark of previous.marks) {
        if (!current.marks.some(candidate => candidate.type === mark.type)) applyMark(mark, false);
      }
      for (const mark of current.marks) {
        if (!previous.marks.some(candidate => candidate.eq(mark))) applyMark(mark, true);
      }
    }
    if (previous.to <= current.to) left++;
    if (current.to <= previous.to) right++;
  }
  return true;
}

function sameSplitBlock(actual: Node, expected: Node): boolean {
  // A saved snapshot may omit an unmarked empty text node at a caret.
  return actual.eq(expected) || actual.copy(actual.content.filter(child => !child.isText || child.nodeSize || child.marks.length)).eq(expected);
}

function unchangedPrefix(before: Node, content: readonly Node[]): number {
  let prefix = 0;
  while (prefix < Math.min(before.childCount, content.length) && before.child(prefix).eq(content[prefix])) prefix++;
  return prefix;
}

function patchCardSplit(transaction: Transaction, before: Node, content: readonly Node[], index: number): boolean {
  if (content.length !== before.childCount + 1) return false;
  const prefix = unchangedPrefix(before, content);
  // At the end of a paragraph the left half may already match the source.
  for (const block of [prefix, prefix - 1]) {
    const source = before.content[block], left = content[block], right = content[block + 1];
    if (!source || source.type.spec.paragraphFlow !== 'text' || left.type !== source.type
      || right.type.spec.paragraphFlow !== 'text'
      || !before.content.slice(block + 1).every((node, offset) => node.eq(content[block + offset + 2]))) continue;

    const leftSize = left.nodeSize - 2;
    let position = 0;
    for (const [childIndex, leaf] of source.content.entries()) {
      const offset = leftSize - position;
      if (leaf.isText && offset >= 0 && offset <= leaf.nodeSize) {
        const rightFirst = right.content[0];
        const step = new SplitNodeStep([index, block], source, [childIndex], offset,
          [right, rightFirst?.isText ? rightFirst : leaf]);
        const updated = step.apply(transaction.doc).child(index);
        if (sameSplitBlock(updated.child(block), left) && sameSplitBlock(updated.child(block + 1), right)) {
          transaction.step(step);
          return true;
        }
      }
      position += leaf.nodeSize;
    }
  }
  return false;
}

function coalesceText(block: Node): Node {
  const content: Node[] = [];
  for (const child of block.content) {
    if (child.isText && !child.nodeSize && !child.marks.length) continue;
    const previous = content.at(-1);
    // JSON callers may combine runs that the native editor keeps separate.
    if (child.isText && previous?.isText && previous.marks.length === child.marks.length
      && previous.marks.every((mark, index) => mark.eq(child.marks[index]))) {
      content[content.length - 1] = previous.withText(previous.text! + child.text!);
    } else content.push(child);
  }
  return block.copy(content);
}

function patchCardJoin(transaction: Transaction, before: Node, content: readonly Node[], index: number): boolean {
  if (content.length !== before.childCount - 1) return false;
  const prefix = unchangedPrefix(before, content);
  for (const block of [prefix, prefix - 1]) {
    const left = before.content[block], right = before.content[block + 1], target = content[block];
    if (!left || !right || target?.type !== left.type || left.type.spec.paragraphFlow !== 'text'
      || right.type.spec.paragraphFlow !== 'text'
      || !before.content.slice(block + 2).every((node, offset) => node.eq(content[block + offset + 1]))) continue;
    const step = new JoinTextBlocksStep([index, block], left, right);
    if (coalesceText(left.copy(step.joined.content)).eq(coalesceText(target))) {
      transaction.step(step);
      return true;
    }
  }
  return false;
}

export function patchCardBody(transaction: Transaction, before: Node, content: readonly Node[], index: number, shared: boolean): boolean {
  return patchCardText(transaction, before, content, [index])
    || (shared && (patchCardSplit(transaction, before, content, index)
      || patchCardJoin(transaction, before, content, index)
      || patchCardMarks(transaction, before, content, index)));
}
