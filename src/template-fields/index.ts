import { Selection, resolveDocumentPoint, textPointToPosition, type Editor, type Node, type HTMLParseElement } from '../core';
import { defineExtension } from '../extensions/extension';
import { insertInlineAtom } from '../extensions/inline-atom';
import { getNodeAtPath } from '../core/transaction/path';

const FIELD = 'template_field';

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
  },
  commands: { insertTemplateField },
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
