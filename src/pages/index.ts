import {
  NodeSelection,
  Selection,
  insertNode,
  type Editor,
  type Node,
  type NodeDOMContext,
  type NodeSpec,
} from '../core';
import { comparePaths, getNodeAtPath, getTextLeaves } from '../core/transaction/path';
import { defineExtension, type FountainExtension } from '../extensions/extension';
import { createFootnoteClipboardPlugin } from './clipboard';
import {
  assertPageTemplates,
  insertPageField,
  inspectPageTemplates,
  pageFieldNode,
  pageFooterNode,
  pageHeaderNode,
  removePageTemplate,
  selectPageTemplate,
  setPageTemplate,
} from './templates';

export * from './layout';
export * from './presentation';
export * from './templates';
export * from './settings';
export * from './clipboard';

const FOOTNOTE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function validFootnoteId(value: unknown): value is string {
  return typeof value === 'string' && FOOTNOTE_ID.test(value);
}

function footnoteAnchor(id: unknown): string {
  return `fountain-footnote-${String(id)}`;
}

function footnoteIdFromFragment(value: string | null): string | false {
  if (!value) return false;
  let fragment = value.startsWith('#') ? value.slice(1) : value;
  try { fragment = decodeURIComponent(fragment); }
  catch { return false; }
  const id = fragment.startsWith('fountain-footnote-')
    ? fragment.slice('fountain-footnote-'.length)
    : fragment;
  return validFootnoteId(id) ? id : false;
}

export interface FootnoteNumberingEntry {
  readonly id: string;
  readonly number: number;
  readonly label: string;
  readonly referencePaths: readonly (readonly number[])[];
  readonly definitionPaths: readonly (readonly number[])[];
}

const footnoteNumberingCache = new WeakMap<Node, readonly FootnoteNumberingEntry[]>();
const footnoteNumberByIdCache = new WeakMap<Node, ReadonlyMap<string, FootnoteNumberingEntry>>();

/** Derives display numbers from first-reference order without persisting them. */
export function computeFootnoteNumbering(document: Node): readonly FootnoteNumberingEntry[] {
  const cached = footnoteNumberingCache.get(document);
  if (cached) return cached;
  const report = inspectFootnotes(document);
  const entries = new Map<string, {
    id: string;
    number: number;
    referencePaths: Array<readonly number[]>;
    definitionPaths: Array<readonly number[]>;
  }>();
  report.references.forEach((reference) => {
    let entry = entries.get(reference.id);
    if (!entry) {
      entry = { id: reference.id, number: entries.size + 1, referencePaths: [], definitionPaths: [] };
      entries.set(reference.id, entry);
    }
    entry.referencePaths.push(reference.path);
  });
  report.definitions.forEach((definition) => entries.get(definition.id)?.definitionPaths.push(definition.path));
  const result = Object.freeze([...entries.values()].map((entry) => Object.freeze({
    id: entry.id,
    number: entry.number,
    label: String(entry.number),
    referencePaths: Object.freeze(entry.referencePaths),
    definitionPaths: Object.freeze(entry.definitionPaths),
  })));
  footnoteNumberingCache.set(document, result);
  footnoteNumberByIdCache.set(document, new Map(result.map((entry) => [entry.id, entry])));
  return result;
}

function displayFootnoteLabel(node: Node, context?: NodeDOMContext): string {
  if (!context) return String(node.attrs.id);
  computeFootnoteNumbering(context.document);
  return footnoteNumberByIdCache.get(context.document)
    ?.get(String(node.attrs.id))?.label ?? String(node.attrs.id);
}

export const pageBreakNode: NodeSpec = {
  group: 'block',
  atom: true,
  parseHTML: [{ tag: 'hr[data-fountain-page-break="true"]' }],
  parseDOM: [{ tag: 'hr[data-fountain-page-break="true"]' }],
  toDOM: () => ['hr', {
    'data-fountain-page-break': 'true',
    className: 'fountain-page-break',
    role: 'separator',
    'aria-label': 'Page break',
  }],
  toText: () => '\f',
};

export const footnoteReferenceNode: NodeSpec = {
  group: 'inline',
  inline: true,
  atom: true,
  contextualDOM: true,
  attrs: { id: { validate: validFootnoteId } },
  parseHTML: [
    {
      tag: 'sup[data-fountain-footnote-reference]',
      getAttrs: (element) => ({ id: element.dataset.fountainFootnoteReference ?? '' }),
    },
    {
      tag: 'a[role~="doc-noteref"][href^="#"]',
      getAttrs: (element) => {
        const id = footnoteIdFromFragment(element.getAttribute('href'));
        return id ? { id } : false;
      },
    },
  ],
  parseDOM: [
    {
      tag: 'sup[data-fountain-footnote-reference]',
      getAttrs: (element) => ({ id: element.dataset.fountainFootnoteReference ?? '' }),
    },
    {
      tag: 'a[role~="doc-noteref"][href^="#"]',
      getAttrs: (element) => {
        const id = footnoteIdFromFragment(element.getAttribute('href'));
        return id ? { id } : false;
      },
    },
  ],
  toDOM: (node, context) => {
    const label = displayFootnoteLabel(node, context);
    return ['sup', {
      'data-fountain-footnote-reference': node.attrs.id,
      'data-fountain-footnote-number': label,
      className: 'fountain-footnote-reference',
    }, ['a', {
      href: `#${footnoteAnchor(node.attrs.id)}`,
      role: 'doc-noteref',
      'aria-label': `Footnote ${label}`,
    }, label]];
  },
  toText: (node) => `[^${String(node.attrs.id)}]`,
};

export const footnoteDefinitionNode: NodeSpec = {
  group: 'block',
  content: 'block+',
  contextualDOM: true,
  attrs: { id: { validate: validFootnoteId } },
  parseHTML: [
    {
      tag: 'section[data-fountain-footnote-definition], aside[data-fountain-footnote-definition]',
      getAttrs: (element) => ({ id: element.dataset.fountainFootnoteDefinition ?? '' }),
    },
    {
      tag: 'section[role~="doc-footnote"][id], aside[role~="doc-footnote"][id], section[role~="doc-endnote"][id], aside[role~="doc-endnote"][id]',
      getAttrs: (element) => {
        const id = footnoteIdFromFragment(element.getAttribute('id'));
        return id ? { id } : false;
      },
    },
  ],
  parseDOM: [
    {
      tag: 'section[data-fountain-footnote-definition], aside[data-fountain-footnote-definition]',
      getAttrs: (element) => ({ id: element.dataset.fountainFootnoteDefinition ?? '' }),
    },
    {
      tag: 'section[role~="doc-footnote"][id], aside[role~="doc-footnote"][id], section[role~="doc-endnote"][id], aside[role~="doc-endnote"][id]',
      getAttrs: (element) => {
        const id = footnoteIdFromFragment(element.id);
        return id ? { id } : false;
      },
    },
  ],
  toDOM: (node, context) => {
    const label = displayFootnoteLabel(node, context);
    return ['aside', {
      'data-fountain-footnote-definition': node.attrs.id,
      'data-fountain-footnote-number': label,
      className: 'fountain-footnote-definition',
      id: footnoteAnchor(node.attrs.id),
      role: 'doc-footnote',
      'aria-label': `Footnote ${label}`,
    }, 0];
  },
  toText: (node) => node.content.map((child) => child.textContent).join('\n'),
};

export interface FootnoteOccurrence {
  readonly id: string;
  readonly path: readonly number[];
}

export type FootnoteIssueCode =
  | 'duplicate-definition'
  | 'missing-definition'
  | 'nested-definition'
  | 'unreferenced-definition';

export interface FootnoteIssue {
  readonly code: FootnoteIssueCode;
  readonly id: string;
  readonly path: readonly number[];
  readonly detail: string;
}

export interface FootnoteReport {
  readonly references: readonly FootnoteOccurrence[];
  readonly definitions: readonly FootnoteOccurrence[];
  readonly issues: readonly FootnoteIssue[];
  readonly valid: boolean;
}

function occurrence(node: Node, path: readonly number[]): FootnoteOccurrence {
  return Object.freeze({ id: String(node.attrs.id), path: Object.freeze([...path]) });
}

/** Audits portable footnote identity without reading the DOM or changing the document. */
export function inspectFootnotes(document: Node): FootnoteReport {
  const references: FootnoteOccurrence[] = [];
  const definitions: FootnoteOccurrence[] = [];
  document.descendants((node, path) => {
    if (node.type.name === 'footnote_reference') references.push(occurrence(node, path));
    if (node.type.name === 'footnote_definition') definitions.push(occurrence(node, path));
  });

  const definitionIds = new Map<string, number>();
  for (const { id } of definitions) definitionIds.set(id, (definitionIds.get(id) ?? 0) + 1);
  const referencedIds = new Set(references.map(entry => entry.id));
  const issues: FootnoteIssue[] = [];
  const report = (entry: FootnoteOccurrence, code: FootnoteIssueCode, detail: string) =>
    issues.push(Object.freeze({ code, id: entry.id, path: entry.path, detail }));
  for (const entry of definitions) {
    if (entry.path.length !== 1) report(entry, 'nested-definition', 'Footnote definition ' + entry.id + ' must be a top-level document block.');
    if (definitionIds.get(entry.id)! > 1) report(entry, 'duplicate-definition', 'Footnote ' + entry.id + ' has more than one definition.');
    if (!referencedIds.has(entry.id)) report(entry, 'unreferenced-definition', 'Footnote definition ' + entry.id + ' has no reference.');
  }
  for (const entry of references) {
    if (!definitionIds.has(entry.id)) report(entry, 'missing-definition', 'Footnote reference ' + entry.id + ' has no definition.');
  }

  return Object.freeze({
    references: Object.freeze(references),
    definitions: Object.freeze(definitions),
    issues: Object.freeze(issues),
    valid: issues.length === 0,
  });
}

export function assertFootnotes(document: Node): void {
  const report = inspectFootnotes(document);
  if (!report.valid) throw new Error(report.issues.map((issue) => issue.detail).join(' '));
}

export interface InsertFootnoteOptions {
  readonly id?: string;
  readonly content?: string | readonly Node[];
  /** Note IDs in sibling documents, excluding the current document. Local
   * definitions take precedence. External destinations must be unique. */
  readonly otherSections?: readonly {
    readonly references: ReadonlySet<string>;
    readonly definitions: ReadonlySet<string>;
  }[];
}

export interface PagesExtensionOptions {
  /** Supplies collision-resistant portable IDs. Defaults to `crypto.randomUUID`. */
  readonly footnoteIdFactory?: (editor: Editor) => string;
}

function defaultFootnoteId(): string {
  if (typeof globalThis.crypto?.randomUUID !== 'function') {
    throw new Error('Footnote insertion requires crypto.randomUUID or an explicit id.');
  }
  return globalThis.crypto.randomUUID();
}

function uniqueFootnoteId(editor: Editor, { id: supplied, otherSections }: InsertFootnoteOptions, factory: (editor: Editor) => string): string | null {
  const report = inspectFootnotes(editor.state.doc);
  const occupied = new Set([
    ...report.references,
    ...report.definitions,
  ].map((entry) => entry.id));
  for (const section of otherSections ?? []) {
    for (const id of section.references) occupied.add(id);
    for (const id of section.definitions) occupied.add(id);
  }
  if (supplied !== undefined) return validFootnoteId(supplied) && !occupied.has(supplied) ? supplied : null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = factory(editor);
    if (!validFootnoteId(candidate)) throw new TypeError('footnoteIdFactory must return a valid 1-128 character portable id.');
    if (!occupied.has(candidate)) return candidate;
  }
  throw new Error('footnoteIdFactory returned an occupied id ten times.');
}

function footnoteContent(editor: Editor, value: InsertFootnoteOptions['content']): readonly Node[] | null {
  if (typeof value === 'string' || value === undefined) {
    const paragraph = editor.state.schema.nodes.paragraph;
    return paragraph ? Object.freeze([paragraph.create({}, [editor.state.schema.text(value ?? '')])]) : null;
  }
  if (!Array.isArray(value) || !value.length) return null;
  if (value.some((node) => node.type.schema !== editor.state.schema || !node.isBlock || node.type.name === 'footnote_definition')) return null;
  return Object.freeze([...value]);
}

/** Inserts a persisted manual page break after the current top-level block. */
export function insertPageBreak(editor: Editor): boolean {
  const type = editor.state.schema.nodes.page_break;
  if (!type || !editor.editable) return false;
  try {
    const rule = type.create(), { doc, selection } = editor.state;
    if (selection.kind === 'text') {
      const index = (selection.endPath[0] ?? doc.childCount - 1) + 1;
      const following = doc.content[index];
      const leaf = following && getTextLeaves(following)[0];
      if (leaf) {
        return editor.dispatch(editor.state.createTransaction()
          .replace(index, index, [rule])
          .setSelection(Selection.cursor([index + 1, ...leaf.path], 0)));
      }
    }
    return insertNode(editor, rule);
  } catch { return false; }
}

function insertFootnoteWithFactory(
  editor: Editor,
  options: InsertFootnoteOptions,
  idFactory: (editor: Editor) => string,
): boolean {
  if (!editor.editable || !(editor.state.selection instanceof Selection) || !editor.state.selection.isSingleText) return false;
  const referenceType = editor.state.schema.nodes.footnote_reference;
  const definitionType = editor.state.schema.nodes.footnote_definition;
  const content = footnoteContent(editor, options.content);
  const id = uniqueFootnoteId(editor, options, idFactory);
  if (!referenceType || !definitionType || !content || !id) return false;

  const definition = definitionType.create({ id }, content);
  try {
    const transaction = placeFootnoteReference(editor, editor.state.selection, referenceType.create({ id }), definition);
    if (!transaction) return false;
    editor.state.schema.validate(transaction.doc);
    const others = options.otherSections ?? [];
    for (const issue of inspectFootnotes(transaction.doc).issues) {
      if (issue.code === 'missing-definition' && others.filter(s => s.definitions.has(issue.id)).length === 1) continue;
      if (issue.code === 'unreferenced-definition' && others.some(s => s.references.has(issue.id) && !s.definitions.has(issue.id))) continue;
      return false;
    }
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** Inserts an inline reference and its top-level definition in one transaction. */
export function insertFootnote(editor: Editor, options: InsertFootnoteOptions = {}): boolean {
  return insertFootnoteWithFactory(editor, options, defaultFootnoteId);
}

function placeFootnoteReference(editor: Editor, selection: Selection, reference: Node, definition?: Node) {
  const target = getNodeAtPath(editor.state.doc, selection.path);
  if (!target.isText) return null;
  const text = target.text ?? '';
  const before = text.slice(0, selection.from);
  const inlineIndex = selection.path.at(-1)!;
  const referencePath = [...selection.path.slice(0, -1), inlineIndex + (before ? 1 : 0)];
  const transaction = editor.state.createTransaction().replaceNode(selection.path, [
    ...(before ? [target.withText(before)] : []),
    reference,
    target.withText(text.slice(selection.to)),
  ]);
  if (definition) transaction.replace(transaction.doc.childCount, transaction.doc.childCount, [definition]);
  return transaction.setSelection(new NodeSelection(transaction.doc, referencePath));
}

/** Links a unique, unreferenced definition to a collapsed cursor in the document body. */
export function reconnectFootnote(editor: Editor, id: string): boolean {
  const { doc, schema, selection } = editor.state;
  const reference = schema.nodes.footnote_reference;
  if (!editor.editable || !reference || !validFootnoteId(id)
    || !(selection instanceof Selection) || !selection.isCollapsed) return false;
  const { definitions, references } = inspectFootnotes(doc);
  const matches = definitions.filter(entry => entry.id === id);
  if (matches.length !== 1 || matches[0]!.path.length !== 1 || references.some(entry => entry.id === id)) return false;
  try {
    for (let length = 1; length < selection.path.length; length += 1) {
      const type = getNodeAtPath(doc, selection.path.slice(0, length)).type.name;
      if (type === 'footnote_definition' || type === 'page_header' || type === 'page_footer') return false;
    }
    const transaction = placeFootnoteReference(editor, selection, reference.create({ id }));
    if (!transaction) return false;
    schema.validate(transaction.doc);
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** Selects the first editable text position in a footnote definition. */
export function selectFootnoteDefinition(editor: Editor, id: string): boolean {
  if (!validFootnoteId(id)) return false;
  const definition = inspectFootnotes(editor.state.doc).definitions.find((entry) => entry.id === id);
  if (!definition) return false;
  let node: Node;
  try { node = getNodeAtPath(editor.state.doc, definition.path); }
  catch { return false; }
  const leaf = getTextLeaves(node)[0];
  if (!leaf) return false;
  try {
    return editor.dispatch(editor.state.createTransaction().setSelection(
      Selection.cursor([...definition.path, ...leaf.path], 0),
    ));
  } catch { return false; }
}

/** Removes every reference and the definition for one footnote atomically. */
export function removeFootnote(editor: Editor, id: string): boolean {
  if (!editor.editable || !validFootnoteId(id)) return false;
  const report = inspectFootnotes(editor.state.doc);
  const paths = [
    ...report.references.filter((entry) => entry.id === id),
    ...report.definitions.filter((entry) => entry.id === id),
  ].map((entry) => entry.path).sort((a, b) => comparePaths(b, a));
  if (!paths.length) return false;
  try {
    const transaction = editor.state.createTransaction();
    paths.forEach((path) => transaction.replaceNode(path, []));
    editor.state.schema.validate(transaction.doc);
    return editor.dispatch(transaction);
  } catch { return false; }
}

/** Creates the optional portable page-intent extension. Automatic page boundaries are never persisted. */
export function createPagesExtension(options: PagesExtensionOptions = {}): FountainExtension {
  const idFactory = options.footnoteIdFactory ?? defaultFootnoteId;
  return defineExtension({
    name: 'pages',
    plugins: [createFootnoteClipboardPlugin({ idFactory })],
    nodes: {
      page_break: pageBreakNode,
      footnote_reference: footnoteReferenceNode,
      footnote_definition: footnoteDefinitionNode,
      page_header: pageHeaderNode,
      page_footer: pageFooterNode,
      page_field: pageFieldNode,
    },
    commands: {
      insertPageBreak,
      insertFootnote: (editor, insertOptions: InsertFootnoteOptions = {}) => insertFootnoteWithFactory(editor, insertOptions, idFactory),
      reconnectFootnote,
      selectFootnoteDefinition,
      removeFootnote,
      setPageTemplate,
      removePageTemplate,
      selectPageTemplate,
      insertPageField,
    },
    services: {
      pages: Object.freeze({ inspectFootnotes, assertFootnotes, inspectPageTemplates, assertPageTemplates }),
    },
  });
}

export const PagesExtension = createPagesExtension();
