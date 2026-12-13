import {
  type Decoration,
  type DecorationSet,
  Node,
  Plugin,
  PluginKey,
  REBROADCAST_APPEND_TRANSACTION_META,
  SelectionBookmark,
  isSafeURL,
  isTextSelection,
  textPointToPosition,
  type AnySelection,
  type Editor,
  type NodeJSON,
  type Transaction,
} from '../core';
import { Transaction as RepairTransaction } from '../core';
import { viewSelection } from '../core/view-selection';
import { defineExtension, type FountainExtension } from './extension';

export type CollaborationStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface CollaborationUser {
  readonly id: string;
  readonly name: string;
  /** Six-digit CSS hex colour used only after validation. */
  readonly color: string;
  readonly avatar?: string;
}

/** Structural positions use the same units as `Node.nodeSize`. */
export interface CollaborationSelection {
  readonly anchor: number;
  readonly head: number;
}

export interface CollaborationPresence {
  readonly clientId: string;
  readonly user: CollaborationUser;
  readonly selection?: CollaborationSelection;
}

export interface CollaborationError {
  readonly message: string;
  readonly recoverable: boolean;
}

export interface CollaborationState {
  readonly status: CollaborationStatus;
  readonly presences: readonly CollaborationPresence[];
  readonly error?: CollaborationError;
}

export interface RemoteDocumentOptions {
  /** An adapter-resolved selection for the local user after the remote update. */
  readonly selection?: AnySelection;
  /** Provider/CRDT-specific provenance exposed as transaction metadata. */
  readonly origin?: unknown;
}

export interface CollaborationAdapterContext {
  readonly editor: Editor;
  /** Applies a validated, current-state transaction without serializing the document. */
  applyRemoteTransaction(transaction: Transaction, options?: RemoteDocumentOptions): boolean;
  applyRemoteDocument(document: Node | NodeJSON, options?: RemoteDocumentOptions): boolean;
  setPresences(presences: readonly CollaborationPresence[]): void;
  setStatus(status: CollaborationStatus, error?: CollaborationError | string): void;
}

export interface CollaborationLocalUpdate {
  readonly before: Node;
  readonly document: Node;
  readonly beforeSelection: AnySelection;
  readonly selection: AnySelection;
  readonly transaction: Transaction;
}

/**
 * Transport/CRDT boundary. Implementations may use Yjs, Automerge, a local
 * worker, WebSocket, WebRTC, IndexedDB, or a managed service.
 */
export interface CollaborationAdapter {
  connect(context: CollaborationAdapterContext): void | Promise<void>;
  disconnect?(): void | Promise<void>;
  onLocalUpdate?(update: CollaborationLocalUpdate): void | Promise<void>;
  onLocalSelection?(document: Node, selection: AnySelection): void | Promise<void>;
  /** Capture an opaque portable range bound to the current shared room. */
  captureRelativeRange?(document: Node, from: number, to: number): string | undefined;
  /** Undefined means another coordinate space. Null means a lost range. */
  resolveRelativeRange?(document: Node, range: string): { from: number; to: number } | null | undefined;
  undo?(): boolean;
  redo?(): boolean;
  canUndo?(): boolean;
  canRedo?(): boolean;
  stopCapturing?(): void;
  /** Final resource cleanup, called once when the editor is destroyed. */
  destroy?(): void;
}

export interface CollaborationExtensionOptions {
  /** A fresh adapter is created for each editor instance. */
  adapter: (editor: Editor) => CollaborationAdapter;
  autoConnect?: boolean;
}

export interface ReplaceCollaborationAdapterOptions {
  /** Connect the replacement. Defaults to preserving the current connection intent. */
  readonly connect?: boolean;
}

/**
 * Optional platform renderer for remote selections and carets. The collaboration
 * lifecycle itself is platform-neutral; DOM views install this hook separately.
 */
export type CollaborationPresenceRenderer = (
  state: CollaborationState,
  document: Node,
) => DecorationSet | readonly Decoration[] | null | undefined;

interface CollaborationRuntime {
  readonly editor: Editor;
  adapter: CollaborationAdapter;
  context?: CollaborationAdapterContext;
  unsubscribe: () => void;
  generation: number;
  connected: boolean;
  destroyed: boolean;
  readonly destroyedAdapters: WeakSet<CollaborationAdapter>;
  inboundTransaction?: Transaction;
}

const STATE_META = 'fountain$collaborationState';
export const COLLABORATION_REMOTE_META = 'fountain$collaborationRemote';
export const COLLABORATION_ORIGIN_META = 'fountain$collaborationOrigin';
export const collaborationKey = new PluginKey<CollaborationState>('collaboration');
const runtimes = new WeakMap<Editor, CollaborationRuntime>();

function immutableError(error?: CollaborationError | string): CollaborationError | undefined {
  if (!error) return undefined;
  const value = typeof error === 'string' ? { message: error, recoverable: true } : error;
  return Object.freeze({ message: String(value.message).slice(0, 2_000), recoverable: Boolean(value.recoverable) });
}

function validText(value: unknown, maximum: number): value is string {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.length <= maximum
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function normalizePresence(value: CollaborationPresence, maximum: number): CollaborationPresence | null {
  if (!validText(value?.clientId, 200)
    || !/^[\w.:@/-]+$/.test(value.clientId)
    || !validText(value?.user?.id, 200)
    || !/^[\w.:@/-]+$/.test(value.user.id)
    || !validText(value?.user?.name, 200)
    || !/^#[\da-f]{6}$/i.test(value?.user?.color ?? '')) return null;
  const avatar = value.user.avatar;
  const user = Object.freeze({
    id: value.user.id.trim(),
    name: value.user.name.trim(),
    color: value.user.color.toLowerCase(),
    ...(typeof avatar === 'string' && avatar.length <= 2_048 && isSafeURL(avatar, { allowDataImage: true })
      ? { avatar: avatar.trim() }
      : {}),
  });
  const selection = value.selection;
  const normalizedSelection = selection
    && Number.isInteger(selection.anchor)
    && Number.isInteger(selection.head)
    && selection.anchor >= 0
    && selection.head >= 0
    ? Object.freeze({
      anchor: Math.min(selection.anchor, maximum),
      head: Math.min(selection.head, maximum),
    })
    : undefined;
  return Object.freeze({
    clientId: value.clientId.trim(),
    user,
    ...(normalizedSelection ? { selection: normalizedSelection } : {}),
  });
}

const emptyPresences = Object.freeze([]);

function normalizePresences(values: readonly CollaborationPresence[], document: Node): readonly CollaborationPresence[] {
  if (!Array.isArray(values) || !values.length) return emptyPresences;
  const maximum = Math.max(0, document.nodeSize - 2);
  const unique = new Map<string, CollaborationPresence>();
  values.slice(0, 1_000).forEach((value) => {
    const normalized = normalizePresence(value, maximum);
    if (normalized) unique.set(normalized.clientId, normalized);
  });
  return Object.freeze([...unique.values()].sort((left, right) => left.clientId.localeCompare(right.clientId)));
}

function snapshot(
  status: CollaborationStatus,
  presences: readonly CollaborationPresence[],
  error?: CollaborationError,
): CollaborationState {
  return Object.freeze({ status, presences, ...(error ? { error } : {}) });
}

const disconnected = snapshot('disconnected', emptyPresences);

function setState(editor: Editor, value: CollaborationState): void {
  if (editor.isDestroyed) return;
  editor.dispatch(editor.state.createTransaction()
    .setMeta(STATE_META, value)
    .setMeta('addToHistory', false)
    .setMeta('force', true));
}

function preserveTextSelection(editor: Editor, next: Node): AnySelection | undefined {
  const selection = editor.state.selection;
  if (!isTextSelection(selection)) return undefined;
  try {
    const from = textPointToPosition(editor.state.doc, selection.path, selection.from);
    const bookmark = selection.isCollapsed
      ? SelectionBookmark.cursor(from)
      : SelectionBookmark.fromSelection(editor.state.doc, selection);
    return bookmark.resolve(next);
  } catch { return undefined; }
}

function dispatchRemote(runtime: CollaborationRuntime, transaction: Transaction): boolean {
  const previous = runtime.inboundTransaction;
  runtime.inboundTransaction = transaction;
  try { return runtime.editor.dispatch(transaction); }
  finally { runtime.inboundTransaction = previous; }
}

/** The adapter already owns the incoming state. Only appended repairs are new
 * local work; replaying the remote prefix loses provenance in strict adapters. */
function localRepairTransaction(incoming: Transaction, combined: Transaction): Transaction {
  if (combined.originalDoc !== incoming.originalDoc || combined.steps.length < incoming.steps.length
    || !incoming.steps.every((step, index) => combined.steps[index] === step)) {
    throw new Error('Appended collaboration repair has an unrelated remote prefix.');
  }
  const repair = new RepairTransaction(incoming.doc, incoming.selection, incoming.storedMarks);
  combined.steps.slice(incoming.steps.length).forEach(step => repair.step(step));
  if (!repair.doc.eq(combined.doc)) throw new Error('Appended collaboration repair changed its resulting document.');
  repair.setSelection(combined.selection);
  if (combined.storedMarksSet) repair.setStoredMarks(combined.storedMarks);
  combined.getMetaEntries().forEach(([key, value]) => repair.setMeta(key, value));
  return repair;
}

function applyRemoteDocument(
  runtime: CollaborationRuntime,
  context: CollaborationAdapterContext,
  document: Node | NodeJSON,
  options: RemoteDocumentOptions = {},
): boolean {
  if (runtime.destroyed || runtime.editor.isDestroyed) return false;
  try {
    const schema = runtime.editor.state.schema;
    const next = document instanceof Node ? document : schema.nodeFromJSON(document);
    schema.validate(next);
    if (next.type !== schema.topNodeType) throw new Error('A collaborative document must use the configured top node type.');
    const currentDocument = runtime.editor.state.doc;
    const selection = options.selection ?? (next.eq(currentDocument) ? undefined : preserveTextSelection(runtime.editor, next));
    if (next.eq(currentDocument)) {
      if (!selection || selection.eq(runtime.editor.state.selection)) return false;
      return dispatchRemote(runtime, runtime.editor.state.createTransaction()
        .setSelection(selection)
        .setMeta(COLLABORATION_REMOTE_META, true)
        .setMeta(COLLABORATION_ORIGIN_META, options.origin)
        .setMeta('addToHistory', false));
    }
    const transaction = runtime.editor.state.createTransaction()
      .replaceDocument(next)
      .setMeta(COLLABORATION_REMOTE_META, true)
      .setMeta(COLLABORATION_ORIGIN_META, options.origin)
      .setMeta('addToHistory', false);
    const adapter = runtime.adapter;
    if (adapter.resolveRelativeRange) transaction.setMeta('fountain$collaborationRange', adapter);
    if (selection) transaction.setSelection(selection);
    return dispatchRemote(runtime, transaction);
  } catch (error) {
    context.setStatus('error', {
      message: error instanceof Error ? error.message : String(error),
      recoverable: true,
    });
    return false;
  }
}

function applyRemoteTransaction(
  runtime: CollaborationRuntime,
  context: CollaborationAdapterContext,
  transaction: Transaction,
  options: RemoteDocumentOptions = {},
): boolean {
  if (runtime.destroyed || runtime.editor.isDestroyed) return false;
  try {
    const editor = runtime.editor;
    if (transaction.originalDoc !== editor.state.doc) {
      throw new Error('A remote transaction must start from the editor current document.');
    }
    editor.state.schema.validate(transaction.doc);
    if (transaction.doc.type !== editor.state.schema.topNodeType) {
      throw new Error('A collaborative transaction must retain the configured top node type.');
    }
    if (options.selection) transaction.setSelection(options.selection);
    transaction
      .setMeta(COLLABORATION_REMOTE_META, true)
      .setMeta(COLLABORATION_ORIGIN_META, options.origin)
      .setMeta('addToHistory', false);
    return dispatchRemote(runtime, transaction);
  } catch (error) {
    context.setStatus('error', {
      message: error instanceof Error ? error.message : String(error),
      recoverable: true,
    });
    return false;
  }
}

function reportRuntimeError(runtime: CollaborationRuntime, error: unknown, generation: number): void {
  if (runtime.destroyed || runtime.editor.isDestroyed || runtime.generation !== generation) return;
  const current = collaborationKey.get(runtime.editor.state) ?? disconnected;
  setState(runtime.editor, snapshot('error', current.presences, immutableError({
    message: error instanceof Error ? error.message : String(error), recoverable: true,
  })));
}

function contain(
  runtime: CollaborationRuntime,
  operation: () => void | Promise<void>,
  generation = runtime.generation,
): void {
  try {
    const result = operation();
    if (result && typeof result.then === 'function') {
      void result.catch((error) => reportRuntimeError(runtime, error, generation));
    }
  } catch (error) {
    reportRuntimeError(runtime, error, generation);
  }
}

function adapterFrom(
  editor: Editor,
  source: CollaborationAdapter | ((editor: Editor) => CollaborationAdapter),
): CollaborationAdapter {
  const adapter = typeof source === 'function' ? source(editor) : source;
  if (!adapter || typeof adapter !== 'object' || typeof adapter.connect !== 'function') {
    throw new TypeError('A collaboration adapter must provide connect(context).');
  }
  return adapter;
}

function createContext(
  runtime: CollaborationRuntime,
  adapter: CollaborationAdapter,
  generation: number,
  onStatus: () => void,
): CollaborationAdapterContext {
  let context!: CollaborationAdapterContext;
  const active = () => !runtime.destroyed
    && !runtime.editor.isDestroyed
    && runtime.connected
    && runtime.generation === generation
    && runtime.adapter === adapter
    && runtime.context === context;
  context = Object.freeze({
    editor: runtime.editor,
    applyRemoteTransaction: (transaction: Transaction, options?: RemoteDocumentOptions) => (
      active() ? applyRemoteTransaction(runtime, context, transaction, options) : false
    ),
    applyRemoteDocument: (document: Node | NodeJSON, options?: RemoteDocumentOptions) => (
      active() ? applyRemoteDocument(runtime, context, document, options) : false
    ),
    setPresences: (presences: readonly CollaborationPresence[]) => {
      if (!active()) return;
      const current = collaborationKey.get(runtime.editor.state) ?? disconnected;
      const next = normalizePresences(presences, runtime.editor.state.doc);
      if (next.length === current.presences.length && next.every((peer, index) => {
        const previous = current.presences[index]!;
        return peer.clientId === previous.clientId && peer.user.id === previous.user.id
          && peer.user.name === previous.user.name && peer.user.color === previous.user.color
          && peer.user.avatar === previous.user.avatar && peer.selection?.anchor === previous.selection?.anchor
          && peer.selection?.head === previous.selection?.head;
      })) return;
      setState(runtime.editor, snapshot(current.status, next, current.error));
    },
    setStatus: (status: CollaborationStatus, error?: CollaborationError | string) => {
      if (!active()) return;
      onStatus();
      const current = collaborationKey.get(runtime.editor.state) ?? disconnected;
      if (current.status === status && !current.error && !error) return;
      setState(runtime.editor, snapshot(status, current.presences, immutableError(error)));
    },
  });
  return context;
}

function destroyAdapter(runtime: CollaborationRuntime, adapter: CollaborationAdapter, generation = runtime.generation): void {
  if (runtime.destroyedAdapters.has(adapter)) return;
  runtime.destroyedAdapters.add(adapter);
  contain(runtime, () => adapter.destroy?.(), generation);
}

function start(runtime: CollaborationRuntime, reconnecting = false): boolean {
  if (runtime.destroyed || runtime.connected) return false;
  runtime.connected = true;
  const generation = ++runtime.generation;
  const adapter = runtime.adapter;
  let reportedStatus = false;
  const context = createContext(runtime, adapter, generation, () => { reportedStatus = true; });
  const current = () => !runtime.destroyed && runtime.generation === generation;
  const publishSelection = () => {
    if (runtime.context === context) {
      contain(runtime, () => adapter.onLocalSelection?.(runtime.editor.state.doc, viewSelection(runtime.editor)), generation);
    }
  };
  const fail = (error: unknown) => {
    if (!current() || !runtime.connected) return;
    const attached = runtime.context === context;
    runtime.connected = false;
    runtime.context = undefined;
    if (attached) contain(runtime, () => adapter.disconnect?.(), generation);
    reportRuntimeError(runtime, error, generation);
  };
  try {
    const previous = collaborationKey.get(runtime.editor.state) ?? disconnected;
    setState(runtime.editor, snapshot(reconnecting ? 'reconnecting' : 'connecting', previous.presences));
    // Synchronous state observers may cancel or replace a requested connection.
    if (!current()) return true;
    runtime.context = context;
    const result = adapter.connect(context);
    if (result && typeof result.then === 'function') {
      void result.then(() => {
        if (runtime.context !== context || collaborationKey.get(runtime.editor.state)?.status === 'error') return;
        if (!reportedStatus) context.setStatus('connected');
        publishSelection();
      }).catch(fail);
    } else if (!reportedStatus && runtime.context === context && collaborationKey.get(runtime.editor.state)?.status !== 'error') {
      context.setStatus('connected');
    }
    publishSelection();
    return true;
  } catch (error) {
    if (!current()) return true;
    fail(error);
    return false;
  }
}

function retire(runtime: CollaborationRuntime, replacement?: CollaborationAdapter): number {
  const adapter = runtime.adapter;
  const attached = runtime.context !== undefined;
  const generation = ++runtime.generation;
  runtime.connected = false;
  runtime.context = undefined;
  if (replacement) runtime.adapter = replacement;
  let failure: CollaborationError | undefined;
  try {
    if (attached || runtime.destroyed) {
      const cleanup = adapter.disconnect?.();
      if (cleanup) void cleanup.catch(error => reportRuntimeError(runtime, error, generation));
    }
  } catch (error) {
    failure = immutableError({ message: error instanceof Error ? error.message : String(error), recoverable: true });
  } finally {
    if (replacement) destroyAdapter(runtime, adapter, generation);
  }
  // Hosts may reconnect as soon as they observe this state.
  if (!runtime.destroyed && runtime.generation === generation) {
    setState(runtime.editor, snapshot(failure ? 'error' : 'disconnected', emptyPresences, failure));
  }
  return generation;
}

export function getCollaborationState(editor: Editor): CollaborationState | undefined {
  return collaborationKey.get(editor.state);
}

export function connectCollaboration(editor: Editor): boolean {
  const runtime = runtimes.get(editor);
  return runtime ? start(runtime) : false;
}

export function disconnectCollaboration(editor: Editor): boolean {
  const runtime = runtimes.get(editor);
  if (!runtime?.connected) return false;
  retire(runtime);
  return true;
}

export function reconnectCollaboration(editor: Editor): boolean {
  const runtime = runtimes.get(editor);
  if (!runtime || runtime.destroyed) return false;
  const generation = runtime.connected ? retire(runtime) : runtime.generation;
  return runtime.generation !== generation || start(runtime, true);
}

export function undoCollaboration(editor: Editor): boolean {
  return runtimes.get(editor)?.adapter.undo?.() ?? false;
}

export function redoCollaboration(editor: Editor): boolean {
  return runtimes.get(editor)?.adapter.redo?.() ?? false;
}

export function canUndoCollaboration(editor: Editor): boolean {
  return runtimes.get(editor)?.adapter.canUndo?.() ?? false;
}

export function canRedoCollaboration(editor: Editor): boolean {
  return runtimes.get(editor)?.adapter.canRedo?.() ?? false;
}

export function closeCollaborationHistory(editor: Editor): boolean {
  const adapter = runtimes.get(editor)?.adapter;
  if (!adapter?.stopCapturing) return false;
  adapter.stopCapturing();
  return true;
}

export function getCollaborationAdapter(editor: Editor): CollaborationAdapter | undefined {
  return runtimes.get(editor)?.adapter;
}

/**
 * Atomically retires the current adapter and binds a fresh document/provider
 * session to the same editor. Callbacks retained by the old adapter become
 * inert before its disconnect and destroy hooks run.
 */
export function replaceCollaborationAdapter(
  editor: Editor,
  source: CollaborationAdapter | ((editor: Editor) => CollaborationAdapter),
  options: ReplaceCollaborationAdapterOptions = {},
): boolean {
  const runtime = runtimes.get(editor);
  if (!runtime || runtime.destroyed) return false;
  let replacement: CollaborationAdapter;
  try { replacement = adapterFrom(editor, source); }
  catch (error) {
    reportRuntimeError(runtime, error, runtime.generation);
    return false;
  }
  if (replacement === runtime.adapter) {
    return options.connect === true && !runtime.connected ? start(runtime) : false;
  }
  const shouldConnect = options.connect ?? runtime.connected;
  const wasConnected = runtime.connected;
  const generation = retire(runtime, replacement);
  return runtime.generation !== generation || !shouldConnect || start(runtime, wasConnected);
}

export function createCoreCollaborationExtension(
  options: CollaborationExtensionOptions,
  renderPresence?: CollaborationPresenceRenderer,
): FountainExtension {
  if (typeof options?.adapter !== 'function') throw new TypeError('Collaboration requires an adapter factory.');
  const plugin = new Plugin<CollaborationState>({
    key: collaborationKey,
    state: {
      init: () => disconnected,
      apply: (transaction, value, _oldState, newState) => {
        const next = transaction.getMeta<CollaborationState>(STATE_META);
        if (next) return snapshot(next.status, normalizePresences(next.presences, newState.doc), next.error);
        if (!transaction.docChanged || !value.presences.some((presence) => presence.selection)) return value;
        return snapshot(value.status, normalizePresences(value.presences, newState.doc), value.error);
      },
    },
    props: {
      decorations: renderPresence
        ? (state) => renderPresence(collaborationKey.get(state) ?? disconnected, state.doc)
        : undefined,
      onCreate: (editor) => {
        let adapter: CollaborationAdapter;
        try { adapter = adapterFrom(editor, options.adapter); }
        catch (error) {
          setState(editor, snapshot('error', emptyPresences, immutableError({
            message: error instanceof Error ? error.message : String(error), recoverable: false,
          })));
          return;
        }
        const runtime: CollaborationRuntime = {
          editor,
          adapter,
          unsubscribe: () => {},
          generation: 0,
          connected: false,
          destroyed: false,
          destroyedAdapters: new WeakSet(),
        };
        runtime.unsubscribe = editor.subscribe((state, transaction) => {
          const context = runtime.context;
          if (!context || transaction.getMeta(STATE_META)) return;
          const activeAdapter = runtime.adapter;
          const generation = runtime.generation;
          const rebroadcastRepair = transaction.getMeta(REBROADCAST_APPEND_TRANSACTION_META) === true;
          if (transaction.docChanged
            && (transaction.getMeta(COLLABORATION_REMOTE_META) !== true || rebroadcastRepair)) {
            contain(runtime, () => {
              const outgoing = rebroadcastRepair && transaction.getMeta(COLLABORATION_REMOTE_META) === true && runtime.inboundTransaction
                ? localRepairTransaction(runtime.inboundTransaction, transaction) : transaction;
              return activeAdapter.onLocalUpdate?.({
                before: outgoing.originalDoc,
                document: state.doc,
                beforeSelection: outgoing.originalSelection,
                selection: state.selection,
                transaction: outgoing,
              });
            }, generation);
          }
          if (runtime.context === context && (transaction.docChanged || transaction.selectionSet)) {
            contain(runtime, () => activeAdapter.onLocalSelection?.(state.doc, viewSelection(editor, state.selection, transaction)), generation);
          }
        });
        runtimes.set(editor, runtime);
        if (options.autoConnect !== false) start(runtime);
      },
      onDestroy: (editor) => {
        const runtime = runtimes.get(editor);
        if (!runtime) return;
        runtime.unsubscribe();
        runtime.destroyed = true;
        retire(runtime);
        destroyAdapter(runtime, runtime.adapter);
        runtimes.delete(editor);
      },
    },
  });
  return defineExtension({
    name: 'collaboration',
    plugins: [plugin],
    commands: {
      connectCollaboration,
      disconnectCollaboration,
      reconnectCollaboration,
      undoCollaboration,
      redoCollaboration,
      canUndoCollaboration,
      canRedoCollaboration,
      closeCollaborationHistory,
      replaceCollaborationAdapter,
    },
    services: { collaboration: Object.freeze({ key: collaborationKey }) },
  });
}
