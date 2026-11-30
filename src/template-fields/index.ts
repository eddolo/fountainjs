import { AddMarkRangeStep, AddMarkStep, Plugin, RemoveMarkRangeStep, RemoveMarkStep, ReplaceTextRangeStep, ReplaceTextStep, Selection, Transform, insertNode, resolveDocumentPoint,
  textPointToPosition, type Editor, type Node, type HTMLParseElement, type Step } from '../core';
import { defineExtension } from '../extensions/extension';
import { insertInlineAtom } from '../extensions/inline-atom';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';
import { SplitNodeStep } from '../core/transaction/split-node-step';
import { COLLABORATION_REMOTE_META } from '../extensions/collaboration-core';

const FIELD = 'template_field';
const SLOT = 'template_slot';
const slotMembership = new WeakMap<Node, boolean>();

export function isTemplateFieldKey(key: unknown): key is string {
  return typeof key === 'string' && /^[a-z][a-z0-9_]{0,47}$/u.test(key) && !Object.hasOwn(Object.prototype, key);
}

const fieldRule = {
  tag: 'span[data-template-field]',
  getAttrs: (element: Pick<HTMLParseElement, 'getAttribute'>) => {
    const key = element.getAttribute('data-template-field');
    return isTemplateFieldKey(key) ? { key } : false as const;
  },
};

const slotRule = {
  tag: 'section[data-template-slot]',
  getAttrs: (element: Pick<HTMLParseElement, 'getAttribute'>) => {
    const key = element.getAttribute('data-template-slot');
    const binding = element.getAttribute('data-template-binding');
    return isTemplateFieldKey(key) && (binding === null || isTemplateFieldKey(binding))
      ? { key, ...(binding === null ? {} : { binding }) } : false as const;
  },
};

export const TemplateFieldExtension = defineExtension({
  name: 'template-fields',
  nodes: {
    [FIELD]: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { key: { validate: isTemplateFieldKey } },
      toText: (node) => `{{${node.attrs.key}}}`,
      toDOM: (node) => ['span', { 'data-template-field': node.attrs.key }, node.textContent],
      parseDOM: [fieldRule],
      parseHTML: [fieldRule],
    },
    [SLOT]: {
      group: 'block',
      content: 'block+',
      attrs: { key: { validate: isTemplateFieldKey }, binding: { default: undefined, validate: (value) => value === undefined || isTemplateFieldKey(value) } },
      toDOM: (node) => ['section', { 'data-template-slot': node.attrs.key, 'data-template-binding': node.attrs.binding }, 0],
      parseDOM: [slotRule],
      parseHTML: [slotRule],
    },
  },
  commands: { insertTemplateField, insertTemplateSlot, fillTemplateSlots },
});

/** Inserts one field with an undoable transaction in a schema that accepts it. */
export function insertTemplateField(editor: Editor, key: string): boolean {
  const { state } = editor;
  const { doc, schema, selection } = state;
  const type = schema.nodes[FIELD];
  if (!editor.editable || !type || !isTemplateFieldKey(key)) return false;

  try {
    const text = selection.kind === 'text' ? selection : selection.kind === 'range' ? selection.textSelection : null;
    if (text) {
      if (selection.kind === 'range' && (
        textPointToPosition(doc, text.path, text.from) !== selection.structuralFrom
        || textPointToPosition(doc, text.endPath, text.to) !== selection.structuralTo
      )) return false;
      const first = getNodeAtPath(doc, text.path);
      if (!first.isText) return false;
      return insertInlineAtom(editor, type.create({ key }, [], undefined, first.marks), text);
    }
    const point = selection.kind === 'range' && selection.isCollapsed ? resolveDocumentPoint(doc, selection.head) : null;
    const path = selection.kind === 'node' ? selection.nodePath : point?.kind === 'boundary' ? point.parentPath : null;
    if (!path?.length) return false;
    const parent = getNodeAtPath(doc, path);
    if (parent.childCount || parent.type.spec.atom || parent.isText) return false;
    const field = type.create({ key });
    const transaction = state.createTransaction().replaceNode(path, [parent.copy([field, schema.text('')])]);
    schema.validate(transaction.doc);
    transaction.setSelection(Selection.cursor([...path, 1], 0));
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** A resolved value may include formatted text from the document's schema. */
export type TemplateFieldValue = string | readonly Node[];
export type TemplateFieldLookup = (key: string) => TemplateFieldValue | undefined;

/**
 * Projects all field occurrences without changing the source, looking each key
 * up once. Missing values fail unless the caller explicitly keeps placeholders.
 */
export function resolveTemplateFields(
  document: Node,
  lookup: TemplateFieldLookup,
  { keepUnresolved = false }: { readonly keepUnresolved?: boolean } = {},
): Node {
  const schema = document.type.schema;
  const values = new Map<string, readonly Node[] | undefined>();
  function resolveField(field: Node): readonly Node[] {
    const key = field.attrs.key;
    if (!isTemplateFieldKey(key)) throw new TypeError('Invalid template field key.');
    if (!values.has(key)) {
      const value = lookup(key);
      if (value === undefined) {
        if (!keepUnresolved) throw new TypeError(`No value supplied for template field ${key}.`);
        values.set(key, undefined);
      } else if (typeof value === 'string') {
        values.set(key, value ? [schema.text(value)] : []);
      } else {
        if (!Array.isArray(value) || value.some((run) => !run?.isText || run.type.schema !== schema)) {
          throw new TypeError(`Template field ${key} requires text from the document schema.`);
        }
        value.forEach((run) => schema.validate(run));
        values.set(key, value.filter((run) => run.text));
      }
    }
    const runs = values.get(key);
    if (!runs) return [field];
    if (!field.marks.length) return runs;
    return runs.map((run) => run.withMarks([
      ...field.marks.filter((mark) => !run.marks.some((candidate) => candidate.type === mark.type)),
      ...run.marks,
    ]));
  }
  function project(node: Node): Node {
    const children = node.content.flatMap((child) => child.type.name === FIELD ? resolveField(child) : [project(child)]);
    return children.length === node.childCount && children.every((child, index) => child === node.content[index])
      ? node : node.copy(children);
  }
  if (document.type !== schema.topNodeType) throw new TypeError('Template fields require a document root.');
  const resolved = project(document);
  schema.validate(resolved);
  return resolved;
}

function containsSlot(node: Node): boolean {
  const existing = slotMembership.get(node);
  if (existing !== undefined) return existing;
  const contains = node.type.name === SLOT || node.content.some(containsSlot);
  slotMembership.set(node, contains);
  return contains;
}

interface TemplateSlot {
  readonly key: string;
  readonly binding?: string;
  readonly node: Node;
  readonly path: readonly number[];
}

const slotIndexes = new WeakMap<Node, ReadonlyMap<string, TemplateSlot>>();

function indexSlots(document: Node): ReadonlyMap<string, TemplateSlot> {
  const known = slotIndexes.get(document);
  if (known) return known;
  const slots = new Map<string, TemplateSlot>();
  document.descendants((node, path) => {
    if (node.type.name !== SLOT) return containsSlot(node) ? undefined : false;
    const { key, binding } = node.attrs;
    if (!path.length || !isTemplateFieldKey(key) || slots.has(key) || node.content.some(containsSlot)) {
      throw new TypeError('Template slots need unique keys and cannot contain other slots.');
    }
    if (binding !== undefined && !isTemplateFieldKey(binding)) throw new TypeError('Invalid template slot binding.');
    slots.set(key, { key, binding, node, path });
    return false;
  });
  slotIndexes.set(document, slots);
  return slots;
}

/** Inserts a named editable block container in the author document. */
export function insertTemplateSlot(editor: Editor, key: string, blocks?: readonly Node[], binding?: string): boolean {
  const { doc, schema } = editor.state;
  if (!editor.editable || !schema.nodes[SLOT] || !isTemplateFieldKey(key)) return false;
  try {
    if (indexSlots(doc).has(key)) return false;
    const content = blocks ?? [schema.node('paragraph', {}, [schema.text('')])];
    if (content.some(containsSlot)) return false;
    const slot = schema.node(SLOT, { key, ...(binding === undefined ? {} : { binding }) }, content);
    schema.validate(slot);
    return editor.runCommandBatch(() => insertNode(editor, slot) && indexSlots(editor.state.doc).has(key));
  } catch { return false; }
}

export interface TemplateSlotBindingOptions {
  /** Portable attribute holding per-occurrence stable IDs. Defaults to nodeId. */
  readonly identityAttribute?: string;
}

function slotIdentityAttribute({ identityAttribute = 'nodeId' }: TemplateSlotBindingOptions = {}): string {
  if (typeof identityAttribute !== 'string' || !/^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/u.test(identityAttribute)
    || Object.hasOwn(Object.prototype, identityAttribute) || identityAttribute === 'prototype') {
    throw new TypeError('Template slot identity attributes require a safe attribute name.');
  }
  return identityAttribute;
}

function slotGroups(document: Node): readonly TemplateSlot[][] {
  const groups = new Map<string, TemplateSlot[]>();
  for (const slot of indexSlots(document).values()) {
    if (!slot.binding) continue;
    const peers = groups.get(slot.binding);
    if (peers) peers.push(slot);
    else groups.set(slot.binding, [slot]);
  }
  return [...groups.values()].filter((slots) => slots.length > 1);
}

function boundAttributes(node: Node, identity: string) {
  const attrs = { ...node.attrs };
  delete attrs[identity];
  return attrs;
}

function boundNodeEquals(left: Node, right: Node, identity: string): boolean {
  return left === right || (left.type === right.type && left.text === right.text
    && JSON.stringify(boundAttributes(left, identity)) === JSON.stringify(boundAttributes(right, identity))
    && left.marks.length === right.marks.length && left.marks.every((mark, index) => mark.eq(right.marks[index]))
    && boundBodyEquals(left, right, identity));
}

function boundBodyEquals(left: Node, right: Node, identity: string): boolean {
  return left === right || (left.childCount === right.childCount
    && left.content.every((node, index) => boundNodeEquals(node, right.child(index), identity)));
}

function mirrorSlotBody(source: Node, previous: Node | undefined, target: Node, identity: string): readonly Node[] {
  const counterparts = new Map<Node, Node>();
  const ids = new Map<string, Node>();
  function pair(left: Node, right: Node): void {
    counterparts.set(left, right);
    const id = left.attrs[identity];
    if (typeof id === 'string') ids.set(id, right);
    left.content.forEach((child, index) => pair(child, right.child(index)));
  }
  if (previous && boundBodyEquals(previous, target, identity)) pair(previous, target);

  function mirror(node: Node): Node {
    const id = node.attrs[identity];
    const peer = counterparts.get(node) ?? (typeof id === 'string' ? ids.get(id) : undefined);
    if (peer && boundNodeEquals(node, peer, identity)) return peer;
    const attrs = boundAttributes(node, identity);
    if (peer?.attrs[identity] !== undefined) attrs[identity] = peer.attrs[identity];
    return node.type.create(attrs, node.content.map(mirror), node.text, node.marks);
  }
  return source.content.map(mirror);
}

function bindingsMatch(document: Node, identity: string): boolean {
  return slotGroups(document).every(([first, ...peers]) =>
    peers.every(({ node }) => boundBodyEquals(first.node, node, identity)));
}

const slotEditTypes = [ReplaceTextStep, ReplaceTextRangeStep, SplitNodeStep, AddMarkStep, RemoveMarkStep,
  AddMarkRangeStep, RemoveMarkRangeStep] as const;
type SlotEditStep = InstanceType<typeof slotEditTypes[number]>;

function slotEditStep(step: Step): step is SlotEditStep {
  return slotEditTypes.some((Type) => step instanceof Type && step.apply === Type.prototype.apply
    && step.getMap === Type.prototype.getMap && step.getMaps === Type.prototype.getMaps);
}

function moveSlotEdit(
  step: SlotEditStep, doc: Node, source: readonly number[], target: readonly number[], identity: string,
): SlotEditStep | undefined {
  const translate = (path: readonly number[]) => comparePaths(path.slice(0, source.length), source) === 0
    ? [...target, ...path.slice(source.length)] : undefined;
  if ('startPath' in step) {
    const start = translate(step.startPath), end = translate(step.endPath);
    if (!start || !end) return;
    if (step instanceof AddMarkRangeStep) return new AddMarkRangeStep(start, step.from, end, step.to, step.mark);
    if (step instanceof RemoveMarkRangeStep) return new RemoveMarkRangeStep(start, step.from, end, step.to, step.markType);
    return new ReplaceTextRangeStep(start, step.from, end, step.to, step.text);
  }
  const path = translate(step.path);
  if (!path) return;
  if (step instanceof ReplaceTextStep) return new ReplaceTextStep(path, step.from, step.to, step.text);
  if (step instanceof AddMarkStep) return new AddMarkStep(path, step.from, step.to, step.mark);
  if (step instanceof RemoveMarkStep) return new RemoveMarkStep(path, step.from, step.to, step.markType);
  return new SplitNodeStep(path, getNodeAtPath(doc, path), step.splitPath, step.offset,
    step.rightShapes.map((shape) => shape.withAttrs(boundAttributes(shape, identity))));
}

function replaySlotEdits(
  steps: readonly Step[], previous: TemplateSlot | undefined, source: TemplateSlot, target: TemplateSlot, identity: string,
): readonly SlotEditStep[] | undefined {
  // Preserve the source offsets and split boundaries when a peer can replay
  // the original steps. A body replacement would erase that provenance.
  if (!previous || comparePaths(previous.path, source.path) !== 0 || !boundBodyEquals(previous.node, target.node, identity)
    || !steps.every(slotEditStep)) return;
  const peer = new Transform(target.node);
  const mirrored: SlotEditStep[] = [];
  const root = source.path;
  try {
    for (const step of steps) {
      const local = moveSlotEdit(step, peer.doc, root, [], identity);
      if (!local) continue;
      peer.step(local);
      mirrored.push(local);
    }
  } catch { return; }
  if (mirrored.length && boundBodyEquals(peer.doc, source.node, identity)) return mirrored;
}

/** Mirrors a changed value before filtering or adding the transaction to history. */
export function createTemplateSlotBindings(options?: TemplateSlotBindingOptions): Plugin {
  const identityAttribute = slotIdentityAttribute(options);
  return new Plugin({
    prepareTransaction: (transaction, state) => {
      if (!transaction.docChanged || transaction.getMeta(COLLABORATION_REMOTE_META) === true) return;
      try {
        const previous = indexSlots(state.doc);
        const updates: { path: readonly number[]; node: Node; edits?: readonly SlotEditStep[] }[] = [];
        for (const group of slotGroups(transaction.doc)) {
          if (group.every(({ node }) => boundBodyEquals(group[0].node, node, identityAttribute))) continue;
          const retained = group.filter(({ key, binding }) => previous.get(key)?.binding === binding);
          const changed = retained.filter(({ key, node }) => !boundBodyEquals(previous.get(key)!.node, node, identityAttribute));
          const source = changed[0] ?? retained[0];
          if (!source || changed.some(({ node }) => !boundBodyEquals(source.node, node, identityAttribute))) return;
          for (const target of group) {
            if (boundBodyEquals(source.node, target.node, identityAttribute)) continue;
            const previousSource = previous.get(source.key);
            const edits = replaySlotEdits(transaction.steps, previousSource, source, target, identityAttribute);
            const node = edits ? target.node : target.node.copy(mirrorSlotBody(source.node, previousSource?.node, target.node, identityAttribute));
            updates.push({ path: target.path, node, edits });
          }
        }
        for (const { path, node, edits } of updates) {
          if (!edits) transaction.replaceNode(path, [node]);
          else for (const edit of edits) transaction.step(moveSlotEdit(edit, transaction.doc, [], path, identityAttribute)!);
        }
        return transaction;
      } catch { return; }
    },
    filterTransaction: (transaction) => {
      try { return !transaction.docChanged || bindingsMatch(transaction.doc, identityAttribute); }
      catch { return false; }
    },
  });
}

/** Replaces one or more slot bodies atomically using blocks from the editor's schema. */
export function fillTemplateSlots(editor: Editor, values: ReadonlyMap<string, readonly Node[]>): boolean {
  if (!editor.editable || !values.size) return false;
  try {
    const { doc, schema } = editor.state;
    const slots = indexSlots(doc);
    const transaction = editor.createTransaction();
    for (const [key, content] of values) {
      const slot = slots.get(key);
      if (!slot || content.some(containsSlot)) return false;
      transaction.replaceNode(slot.path, [slot.node.copy(content)]);
    }
    schema.validate(transaction.doc);
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** Uses one issued template to check that a response changes only the allowed slot bodies. */
export function createTemplateSlotValidator(
  template: Node,
  editableKeys?: readonly string[],
  options?: TemplateSlotBindingOptions,
): (response: Node) => boolean {
  const identityAttribute = slotIdentityAttribute(options);
  const schema = template.type.schema;
  if (template.type !== schema.topNodeType) throw new TypeError('Template slots require a document root.');
  schema.validate(template);
  const slots = indexSlots(template);
  if (!bindingsMatch(template, identityAttribute)) throw new TypeError('Bound slots in the issued template must agree.');
  const editable = new Set(editableKeys ?? slots.keys());
  for (const key of editable) if (!slots.has(key)) throw new TypeError(`Unknown editable template slot ${key}.`);

  function matches(expected: Node, candidate: Node): boolean {
    if (expected === candidate) return true;
    if (expected.type !== candidate.type) return false;
    if (expected.isText || expected.type.spec.atom) return expected.eq(candidate);
    if (!expected.copy([]).eq(candidate.copy([]))) return false;
    if (expected.type.name === SLOT && editable.has(String(expected.attrs.key))) {
      return !candidate.content.some(containsSlot);
    }
    return expected.childCount === candidate.childCount
      && expected.content.every((child, index) => matches(child, candidate.child(index)));
  }
  return (response) => {
    try {
      if (!matches(template, response) || !bindingsMatch(response, identityAttribute)) return false;
      schema.validate(response);
      return true;
    } catch { return false; }
  };
}

/** Guards a respondent editor while keeping selection, copy and in-slot undo available. */
export function createTemplateSlotProtection(template: Node, editableKeys?: readonly string[], options?: TemplateSlotBindingOptions): Plugin {
  const allowed = createTemplateSlotValidator(template, editableKeys, options);
  const bind = createTemplateSlotBindings(options).spec.prepareTransaction;
  return new Plugin({
    prepareTransaction: bind,
    filterTransaction: (transaction) => !transaction.docChanged || allowed(transaction.doc),
  });
}
