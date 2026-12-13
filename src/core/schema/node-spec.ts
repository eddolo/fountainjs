import type { Node } from './node';
import type { GlobalConstructorInstance } from '../platform';

export type Attributes = Record<string, unknown>;
export type DOMOutputSpec = string | [string, ...(Attributes | DOMOutputSpec | 0)[]];

/** Immutable model context supplied while a node is serialized for a view or HTML. */
export interface NodeDOMContext {
  readonly document: Node;
  readonly path: readonly number[];
}

function freezeAttributeValue(value: unknown, ancestors?: ReadonlySet<object>): unknown {
  if (!value || typeof value !== 'object') return value;
  if (ancestors?.has(value)) throw new TypeError('Node and mark attributes cannot contain circular values.');
  const nextAncestors = new Set(ancestors).add(value);
  if (Array.isArray(value)) return Object.freeze(value.map((item) => freezeAttributeValue(item, nextAncestors)));
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.freeze(Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([name, item]) => [name, freezeAttributeValue(item, nextAncestors)]),
  ));
}

const emptyAttributes: Readonly<Attributes> = Object.freeze({});
// Default paragraphs can share the frozen model value. Each collaborative
// paragraph still owns its alignment register, including during offline edits.
const leftAlignment = Object.freeze({ align: 'left' });

/** Clones and recursively freezes portable attribute arrays and plain objects. */
export function freezeAttributes(attrs: Attributes): Readonly<Attributes> {
  const entries = Object.entries(attrs);
  if (!entries.length) return emptyAttributes;
  if (entries.length === 1) {
    // A computed key defines an own data property even for "__proto__".
    const [key, value] = entries[0]!;
    if (key === 'align' && value === 'left') return leftAlignment;
    return Object.freeze({ [key]: freezeAttributeValue(value) });
  }
  return Object.freeze(Object.fromEntries(entries.map(([name, value]) => [name, freezeAttributeValue(value)])));
}

export interface AttributeSpec {
  /** An explicit undefined default makes this optional; unset values are omitted. */
  default?: unknown;
  validate?: (value: unknown) => boolean;
  /** Set to false to use the default on the new text block after Enter. */
  keepOnSplit?: false;
}

/** Import-time lexical data, never permission to create a live HTML element. */
export interface HTMLSourceTokens {
  readonly startTag: string;
  /** Null when the parser has no explicit closing token; never synthesized. */
  readonly endTag: string | null;
  /** Markdown adapters reconstruct input; these tokens are not file coordinates. */
  readonly origin: 'html-input' | 'markdown-projection';
}

/** Read-only parser inspection, without layout, events, mutation or DOM identity. */
export interface HTMLParseElement {
  readonly tagName: string;
  readonly namespaceURI?: string | null;
  readonly textContent: string;
  readonly style: Readonly<Record<string, string>>;
  readonly dataset: Readonly<Record<string, string | undefined>>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  /** Optional enumeration for rules that must decline unsupported attributes. */
  getAttributeNames?(): readonly string[];
  /** Optional portable descendant inspection for validating structural carriers. */
  querySelectorAll?(selector: string): ArrayLike<HTMLParseElement>;
  /**
   * Optional opt-in lexical inspection. Null for disabled/implied/recovered
   * elements without an opening token; absent on ordinary browser DOM inputs.
   * Does not expose offsets or promise full source/semantic/layout retention.
   */
  getSourceTokens?(): HTMLSourceTokens | null;
}

/** Declarative HTML rule that can run without browser globals or a fake DOM. */
export interface HTMLParseRule {
  /** CSS selector matched against the candidate element. */
  tag: string;
  /** Higher-priority rules are tried first. Defaults to 50. */
  priority?: number;
  /** A fallback follows existing block/inline classification and preserves configured inline marks. */
  flowFallback?: boolean;
  /** Extract portable attributes, use defaults, or decline this match. */
  getAttrs?: (element: HTMLParseElement) => Attributes | null | false;
  /** Optional descendant selector whose children provide the node content. */
  contentElement?: string;
}

/**
 * Declarative, schema-owned rule for reconstructing a node or mark from HTML.
 * Returning `false` from `getAttrs` declines the rule. Parsed attributes still
 * pass through the normal schema validators before a node enters a document.
 */
export interface DOMParseRule<ElementType = GlobalConstructorInstance<'HTMLElement', any>> {
  /** CSS selector matched against the candidate element. */
  tag: string;
  /** Higher-priority rules are tried first. Defaults to 50. */
  priority?: number;
  /** Extract portable attributes, use defaults, or decline this match. */
  getAttrs?: (element: ElementType) => Attributes | null | false;
  /** Optional descendant selector whose children provide the node content. */
  contentElement?: string;
}

/**
 * Renderer-owned node-view contract.
 *
 * The default parameters deliberately remain permissive for compatibility
 * with the original DOM API. Platform-specific entries can narrow all three
 * types without making the document engine depend on browser declarations.
 */
export interface NodeViewLike<
  RenderNode = GlobalConstructorInstance<'HTMLElement', any>,
  ViewEvent = GlobalConstructorInstance<'Event', any>,
  ViewMutation = GlobalConstructorInstance<'MutationRecord', any>,
> {
  dom: RenderNode;
  contentDOM?: RenderNode;
  update?(node: Node): boolean;
  /** Update interaction controls synchronously. Return true to retain this view on an editor mode change. */
  updateEditable?(editable: boolean): boolean;
  /**
   * Optional synchronous view refresh after paths and DOM are reconciled,
   * including reused equal nodes. Called once per mounted view/document identity.
   * Read the supplied snapshot; do not dispatch transactions from this hook.
   * DOM views report failures through EditorViewOptions.onError.
   */
  updateDocument?(document: Node): void;
  selectNode?(): void;
  deselectNode?(): void;
  stopEvent?(event: ViewEvent): boolean;
  ignoreMutation?(mutation: ViewMutation): boolean;
  destroy?(): void;
}

export type NodeViewConstructor<
  RenderNode = GlobalConstructorInstance<'HTMLElement', any>,
  ViewEvent = GlobalConstructorInstance<'Event', any>,
  ViewMutation = GlobalConstructorInstance<'MutationRecord', any>,
> = new (
  node: Node,
  view: unknown,
  getPath: () => number[],
) => NodeViewLike<RenderNode, ViewEvent, ViewMutation>;

export interface NodeSpec {
  /** Additional application schemes permitted on anchors emitted by this node's DOM spec. */
  readonly linkProtocols?: readonly string[];
  /** Paragraph-spacing flow. Unknown/custom blocks are isolated by default.
   * Text carriers use a typed ParagraphLayout; transparent containers contribute
   * no independent block gap at edges owned by those carriers.
   */
  paragraphFlow?: 'text' | 'transparent' | 'isolated';
  content?: string;
  attrs?: Record<string, AttributeSpec>;
  group?: string;
  inline?: boolean;
  atom?: boolean;
  /** Allow whole-node pointer/keyboard selection even when the node owns editable content. */
  selectable?: boolean;
  /** Code context. HTML rules on text*-only code nodes keep Unicode text as
   * text, without emoji atoms. Representable formatting remains intact. */
  code?: boolean;
  /** Optional plain-text projection for atoms or other non-text content. */
  toText?: (node: Node) => string;
  /** Optional whole-node invariant for relationships between attributes. */
  validate?: (node: Node) => boolean;
  /** Safe HTML-import rules owned by this node extension. */
  parseDOM?: readonly DOMParseRule[];
  /** Add attributes while the browser importer retains native quote/list structure. */
  readContainerDOMAttributes?: (element: GlobalConstructorInstance<'HTMLElement', any>) => Attributes;
  /** HTML-import rules usable by both browser and server parsers. */
  parseHTML?: readonly HTMLParseRule[];
  /**
   * Opt this node into sanitized HTML projection during canonical Markdown
   * export. Reopening requires an HTML-enabled reader and matching parse rules;
   * this is not a promise to retain arbitrary attributes or original lexemes.
   * The ordinary HTML exporter policy still applies, including tag/URL filters.
   */
  markdown?: 'html';
  /** Re-evaluate otherwise unchanged ancestors when model context affects their DOM. */
  contextualDOM?: boolean | ((node: Node) => boolean);
  toDOM?: (node: Node, context?: NodeDOMContext) => DOMOutputSpec;
  nodeView?: NodeViewConstructor;
}
