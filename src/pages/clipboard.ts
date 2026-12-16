import { Plugin, NodeSelection, insertDocument, type Editor, type Node } from '../core';
import { isAutomaticTrailingParagraph } from '../core/editing-provenance';

export interface FootnoteClipboardOptions {
  /** Return a sibling definition, null for a reserved or ambiguous ID, or undefined for an unused ID. */
  readonly resolveFootnote?: (editor: Editor, id: string) => Node | null | undefined;
  readonly idFactory?: (editor: Editor) => string;
  readonly label?: (node: Node) => string;
  /** Host-specific source metadata, such as labels, is prepared before insertion. */
  readonly prepareDocument?: (document: Node, current: Node, context?: { readonly reusedDefinitionIds: ReadonlySet<string> }) => Node;
  /** Throws to refuse the entire paste before its model is published. */
  readonly validateDocument?: (document: Node) => void;
}

const isDefinition = (node: Node) => node.type.name === 'footnote_definition';
const isReference = (node: Node) => node.type.name === 'footnote_reference';
function containsNotes(document: Node): boolean {
  let found = false;
  document.descendants(node => { if (isDefinition(node) || isReference(node)) found = true; });
  return found;
}
function definitions(document: Node): Map<string, Node> {
  const result = new Map<string, Node>();
  document.descendants((node, path) => {
    if (!isDefinition(node)) return;
    const id = String(node.attrs.id);
    if (path.length !== 1 || result.has(id)) throw new Error('FOUNTAIN_CLIPBOARD_AMBIGUOUS_FOOTNOTE');
    result.set(id, node);
  });
  return result;
}
function references(document: Node): string[] {
  const result: string[] = [];
  document.descendants(node => { if (isReference(node)) result.push(String(node.attrs.id)); });
  return result;
}
function completeCopy(editor: Editor, supplied: Node, resolve: FootnoteClipboardOptions['resolveFootnote']): Node {
  if (!containsNotes(supplied)) return supplied;
  let document = supplied;
  const selection = editor.state.selection;
  if (document.childCount === 1 && isDefinition(document.child(0)) && selection.kind !== 'all'
    && !(selection instanceof NodeSelection && selection.nodeType === 'footnote_definition')) {
    document = document.copy(document.child(0).content);
  }
  const selected = definitions(document), current = definitions(editor.state.doc), needed = new Map<string, Node>();
  const queue = references(document);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]!;
    if (needed.has(id)) continue;
    const definition = current.get(id) ?? resolve?.(editor, id);
    if (!definition || !isDefinition(definition) || definition.attrs.id !== id) throw new Error('FOUNTAIN_CLIPBOARD_MISSING_FOOTNOTE');
    needed.set(id, definition);
    queue.push(...references(definition));
  }
  // A reference owns the entire body, even when the selected range also
  // contains only part of that body. Other selected definitions stay selected.
  const content = document.content.map(node => isDefinition(node) ? needed.get(String(node.attrs.id)) ?? node : node);
  for (const [id, definition] of needed) if (!selected.has(id)) content.push(definition);
  return document.copy(content);
}
function invalidId(): never { throw new Error('FOUNTAIN_CLIPBOARD_FOOTNOTE_ID'); }
function freshen(document: Node, current: Node, editor: Editor, factory: NonNullable<FootnoteClipboardOptions['idFactory']>, move: boolean, resolve: FootnoteClipboardOptions['resolveFootnote']) {
  const incoming = definitions(document), assigned = new Map<string, string>();
  const local = definitions(current), reused = new Set<string>();
  const existing = new Map<string, Node | null>(local);
  if (resolve) for (const id of incoming.keys()) {
    if (local.has(id)) continue;
    const sibling = resolve(editor, id);
    if (sibling !== undefined) existing.set(id, sibling);
  }
  const used = new Set([...references(current), ...existing.keys()]);
  if (move) {
    for (const [id, note] of incoming) if (existing.get(id)?.eq(note)) reused.add(id);
    // Remove parents of changed dependencies in linear time, including cycles.
    const parents = new Map<string, Set<string>>(), conflicts: string[] = [];
    for (const [id, note] of incoming) {
      if (existing.has(id) && !reused.has(id)) conflicts.push(id);
      for (const target of references(note)) {
        let owners = parents.get(target);
        if (!owners) parents.set(target, owners = new Set());
        owners.add(id);
      }
    }
    for (let index = 0; index < conflicts.length; index++) {
      for (const parent of parents.get(conflicts[index]!) ?? []) if (reused.delete(parent)) conflicts.push(parent);
    }
  }
  const counters = new Map<string, number>();
  for (const reference of references(document)) if (!incoming.has(reference)) throw new Error('FOUNTAIN_CLIPBOARD_MISSING_FOOTNOTE');
  for (const id of incoming.keys()) {
    let target = id;
    if (used.has(target) && !reused.has(id) && (!move || existing.has(id))) {
      const base = factory(editor);
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(base)) invalidId();
      target = base;
      let next = counters.get(base) ?? 2;
      const limit = next + used.size + incoming.size + 1024;
      while (used.has(target) || incoming.has(target) || resolve?.(editor, target) !== undefined) {
        if (next >= limit) invalidId();
        const suffix = '-' + next++;
        target = base.slice(0, 128 - suffix.length) + suffix;
      }
      counters.set(base, next);
    }
    assigned.set(id, target); used.add(target);
  }
  const project = (node: Node): Node => {
    const id = isDefinition(node) || isReference(node) ? assigned.get(String(node.attrs.id)) : undefined;
    const content = node.content.map(project);
    return node.type.create(id === undefined ? node.attrs : { ...node.attrs, id }, content, node.text, node.marks);
  };
  return { document: document.copy(document.content.filter(node => !isDefinition(node) || !reused.has(String(node.attrs.id))).map(project)), reused, local };
}

/** Keeps clipboard references self-contained and inserts their definitions at the document root. */
export function createFootnoteClipboardPlugin(options: FootnoteClipboardOptions = {}): Plugin {
  const factory = options.idFactory ?? (() => {
    if (!globalThis.crypto?.randomUUID) throw new Error('FOUNTAIN_CLIPBOARD_FOOTNOTE_ID_FACTORY');
    return globalThis.crypto.randomUUID();
  });
  return new Plugin({ props: {
    transformCopiedDocument: (editor, document) => completeCopy(editor, document, options.resolveFootnote),
    serializeCopiedNode(_editor, node, serialize) {
      if (!isReference(node) && !isDefinition(node)) return undefined;
      const label = options.label?.(node) ?? String(node.attrs.id);
      if (isReference(node)) return `[^${label}]`;
      if (isDefinition(node)) return `[^${label}]: ${node.content.map(serialize).join('\n\n').split('\n').join('\n    ')}`;
      return undefined;
    },
    handlePasteDocument(editor, supplied, context) {
      if (!containsNotes(supplied)) return undefined;
      if (!editor.editable) return false;
      return editor.runCommandBatch(() => {
        const prepared = freshen(supplied, editor.state.doc, editor, factory, context.move === true, options.resolveFootnote);
        let document = prepared.document;
        document = options.prepareDocument?.(document, editor.state.doc, { reusedDefinitionIds: prepared.reused }) ?? document;
        if (document.type !== editor.state.schema.topNodeType) throw new Error('FOUNTAIN_CLIPBOARD_FOOTNOTE_SCHEMA');
        editor.state.schema.validate(document);
        const owned = definitions(document);
        for (const id of references(document)) if (!owned.has(id) && !prepared.reused.has(id)) throw new Error('FOUNTAIN_CLIPBOARD_MISSING_FOOTNOTE');
        const notes = document.content.filter(isDefinition);
        const body = document.copy(document.content.filter(node => !isDefinition(node)));
        if (body.childCount && !insertDocument(editor, body)) return false;
        // The target selection may itself include reusable definitions (for
        // example Select all). Restore those bodies instead of leaving dangling
        // references after the body insertion replaces that selection.
        if (prepared.reused.size) {
          const remaining = definitions(editor.state.doc);
          for (const id of prepared.reused) if (!remaining.has(id) && prepared.local.has(id)) notes.push(prepared.local.get(id)!);
        }
        if (notes.length) {
          const transaction = editor.createTransaction(), last = transaction.doc.content.findLastIndex(isDefinition);
          const index = last >= 0 ? last + 1 : transaction.doc.childCount - (isAutomaticTrailingParagraph(transaction.doc.content.at(-1)) ? 1 : 0);
          transaction.replace(index, index, notes);
          if (!editor.dispatch(transaction)) return false;
        }
        options.validateDocument?.(editor.state.doc);
        return true;
      });
    },
  } });
}
