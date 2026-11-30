import { Plugin, Selection, insertNode, resolveDocumentPoint, textPointToPosition, type Editor, type Node, type HTMLParseElement } from '../core';
import { defineExtension } from '../extensions/extension';
import { insertInlineAtom } from '../extensions/inline-atom';
import { getNodeAtPath } from '../core/transaction/path';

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
    return isTemplateFieldKey(key) ? { key } : false as const;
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
      attrs: { key: { validate: isTemplateFieldKey } },
      toDOM: (node) => ['section', { 'data-template-slot': node.attrs.key }, 0],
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

function indexSlots(document: Node) {
  const slots = new Map<string, { node: Node; path: readonly number[] }>();
  document.descendants((node, path) => {
    if (node.type.name !== SLOT) return;
    const key = node.attrs.key;
    if (!path.length || !isTemplateFieldKey(key) || slots.has(key) || node.content.some(containsSlot)) {
      throw new TypeError('Template slots need unique keys and cannot contain other slots.');
    }
    slots.set(key, { node, path });
    return false;
  });
  return slots;
}

/** Inserts a named editable block container in the author document. */
export function insertTemplateSlot(editor: Editor, key: string, blocks?: readonly Node[]): boolean {
  const { doc, schema } = editor.state;
  if (!editor.editable || !schema.nodes[SLOT] || !isTemplateFieldKey(key)) return false;
  try {
    if (indexSlots(doc).has(key)) return false;
    const content = blocks ?? [schema.node('paragraph', {}, [schema.text('')])];
    if (content.some(containsSlot)) return false;
    const slot = schema.node(SLOT, { key }, content);
    schema.validate(slot);
    return editor.runCommandBatch(() => insertNode(editor, slot) && indexSlots(editor.state.doc).has(key));
  } catch { return false; }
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
export function createTemplateSlotValidator(template: Node, editableKeys?: readonly string[]): (response: Node) => boolean {
  const schema = template.type.schema;
  if (template.type !== schema.topNodeType) throw new TypeError('Template slots require a document root.');
  schema.validate(template);
  const slots = indexSlots(template);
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
      if (!matches(template, response)) return false;
      schema.validate(response);
      return true;
    } catch { return false; }
  };
}

/** Guards a respondent editor while keeping selection, copy and in-slot undo available. */
export function createTemplateSlotProtection(template: Node, editableKeys?: readonly string[]): Plugin {
  const allowed = createTemplateSlotValidator(template, editableKeys);
  return new Plugin({ filterTransaction: (transaction) => !transaction.docChanged || allowed(transaction.doc) });
}
