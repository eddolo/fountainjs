import type { Editor } from './editor';
import type { EditorState } from './state';
import type { Transaction } from './transaction';
import type { Decoration, DecorationSet } from './decoration';
import type { Node } from './schema';
import type { GlobalConstructorInstance } from './platform';

let pluginId = 0;

/**
 * Marks an appended structural repair that must be published even when the
 * transaction that triggered it came from a remote collaboration adapter.
 */
export const REBROADCAST_APPEND_TRANSACTION_META = 'fountain$rebroadcastAppendTransaction';

export class PluginKey<T = unknown> {
  readonly id: string;

  constructor(name = 'plugin') {
    this.id = `${name}$${pluginId++}`;
  }

  get(state: EditorState): T | undefined {
    return state.getPluginState(this);
  }
}

export interface PluginStateSpec<T> {
  init: (config: unknown, state: EditorState) => T;
  apply: (transaction: Transaction, value: T, oldState: EditorState, newState: EditorState) => T;
}

export interface PluginProps {
  decorations?: (state: EditorState) => DecorationSet | readonly Decoration[] | null | undefined;
  /** Browser projects infer native event types; no-DOM projects receive an opaque compatibility payload. */
  handleKeyDown?: (editor: Editor, event: GlobalConstructorInstance<'KeyboardEvent', any>) => boolean;
  handleBeforeInput?: (editor: Editor, event: GlobalConstructorInstance<'InputEvent', any>) => boolean;
  handleTextInput?: (editor: Editor, from: number, to: number, text: string) => boolean;
  handleCopy?: (editor: Editor, event: GlobalConstructorInstance<'ClipboardEvent', any>) => boolean;
  handleCut?: (editor: Editor, event: GlobalConstructorInstance<'ClipboardEvent', any>) => boolean;
  handlePaste?: (editor: Editor, event: GlobalConstructorInstance<'ClipboardEvent', any>) => boolean;
  /** Adds owned model dependencies to a copied fragment without changing the selection or document. */
  transformCopiedDocument?: (editor: Editor, document: Node) => Node;
  /** Overrides this node's clipboard text; use serialize on children, leaving model textContent unchanged. */
  serializeCopiedNode?: (editor: Editor, node: Node, serialize: (child: Node) => string) => string | undefined;
  /** Undefined delegates; true consumes the parsed paste; false refuses it atomically, without a text fallback. */
  handlePasteDocument?: (editor: Editor, document: Node, context: { readonly source: 'fountain' | 'html'; /** Verified, one-use cut from this live editor. */ readonly move?: boolean }) => boolean | undefined;
  handleDrop?: (editor: Editor, event: GlobalConstructorInstance<'DragEvent', any>) => boolean;
  /** Handle document chrome before the browser places a caret or changes focus. */
  handlePointerDown?: (editor: Editor, event: GlobalConstructorInstance<'PointerEvent', any>) => boolean;
  handleClick?: (editor: Editor, event: GlobalConstructorInstance<'MouseEvent', any>) => boolean;
  onCreate?: (editor: Editor) => void;
  onDestroy?: (editor: Editor) => void;
}

export interface PluginSpec<T = unknown> {
  key?: PluginKey<T>;
  state?: PluginStateSpec<T>;
  props?: PluginProps;
  /** May prepare a user transaction before filters and state see it. */
  prepareTransaction?: (transaction: Transaction, state: EditorState) => Transaction | undefined;
  /** Return false to reject a transaction before it changes editor state. */
  filterTransaction?: (transaction: Transaction, state: EditorState) => boolean;
  /** May return a follow-up transaction after a state update (for example, structural repair). */
  appendTransaction?: (
    transactions: readonly Transaction[],
    oldState: EditorState,
    newState: EditorState,
  ) => Transaction | null | undefined;
}

export class Plugin<T = unknown> {
  readonly key: PluginKey<T>;

  constructor(public readonly spec: PluginSpec<T>) {
    this.key = spec.key ?? new PluginKey<T>();
  }
}
