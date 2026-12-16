import { Plugin } from './plugin';
import { Node, type NodeJSON, Schema, type SchemaSpec } from './schema';
import { EditorState } from './state';
import { Transaction } from './transaction';

export interface EditorConfig {
  /** Pass the owning Schema instance when content is a native Node. */
  schema: SchemaSpec | Schema;
  content?: Node | NodeJSON;
  state?: EditorState;
  plugins?: readonly Plugin<any>[];
  editable?: boolean;
  onUpdate?: (state: EditorState, transaction: Transaction) => void;
}

export type StateChangeCallback = (state: EditorState, transaction: Transaction) => void;

export interface CommandBatchOptions {
  /** Evaluate the commands against temporary state and always restore the editor. */
  dryRun?: boolean;
}

interface CommandBatch {
  transactions: Transaction[];
}

function composeAppliedTransactions(initialState: EditorState, transactions: readonly Transaction[]): Transaction {
  if (transactions.length === 1) return transactions[0] as Transaction;
  const combined = initialState.createTransaction();
  transactions.forEach((transaction) => {
    transaction.steps.forEach((step) => combined.step(step));
    if (transaction.selectionSet) combined.setSelection(transaction.selection);
    if (transaction.storedMarksSet) combined.setStoredMarks(transaction.storedMarks);
    transaction.getMetaEntries().forEach(([key, value]) => combined.setMeta(key, value));
  });
  // Appended maintenance must not erase the originating author's history intent
  // in the combined notification consumed by external collaboration histories.
  combined.setMeta('addToHistory', transactions.some(transaction => transaction.docChanged && transaction.getMeta('addToHistory') !== false));
  return combined;
}

export class Editor {
  private currentState: EditorState;
  private readonly subscribers = new Set<StateChangeCallback>();
  private destroyed = false;
  private started = false;
  private commandBatch?: CommandBatch;
  private editableValue: boolean;

  constructor(state: EditorState, private readonly onUpdate?: EditorConfig['onUpdate'], editable = true, deferStart?: (start: () => void) => void) {
    this.currentState = state;
    this.editableValue = editable;
    if (deferStart) deferStart(() => this.start());
    else this.start();
  }

  private start(): void {
    if (this.destroyed || this.started) return;
    this.started = true;
    this.currentState.plugins.forEach((plugin) => plugin.spec.props?.onCreate?.(this));
  }

  get state(): EditorState { return this.currentState; }
  get editable(): boolean { return this.editableValue; }
  get isDestroyed(): boolean { return this.destroyed; }

  /** Changes interaction mode without replacing document state or history. */
  setEditable(editable: boolean): boolean {
    this.assertAlive();
    if (typeof editable !== 'boolean') throw new TypeError('Editability must be a boolean.');
    if (this.commandBatch) throw new Error('Editability cannot change during a command batch.');
    const previous = this.editableValue;
    if (previous === editable) return false;
    const previousState = this.currentState;
    this.editableValue = editable;
    try {
      const accepted = this.dispatch(this.createTransaction().setMeta('force', true).setMeta('addToHistory', false));
      if (!accepted) this.editableValue = previous;
      return accepted;
    } catch (error) {
      if (this.currentState === previousState) this.editableValue = previous;
      throw error;
    }
  }

  createTransaction(): Transaction {
    this.assertAlive();
    return this.currentState.createTransaction();
  }

  dispatch(transaction: Transaction): boolean {
    this.assertAlive();
    if (!transaction.docChanged && !transaction.selectionSet && !transaction.storedMarksSet && transaction.getMeta('force') !== true) return false;
    if (this.commandBatch) {
      this.currentState = this.currentState.apply(transaction);
      this.commandBatch.transactions.push(transaction);
      return true;
    }
    const oldState = this.currentState;
    for (const plugin of oldState.plugins) transaction = plugin.spec.prepareTransaction?.(transaction, oldState) ?? transaction;
    if (oldState.plugins.some((plugin) => plugin.spec.filterTransaction?.(transaction, oldState) === false)) return false;
    this.currentState = this.currentState.apply(transaction);
    const applied: Transaction[] = [transaction];
    for (let pass = 0; pass < 20; pass += 1) {
      let appended = false;
      for (const plugin of this.currentState.plugins) {
        const followUp = plugin.spec.appendTransaction?.(Object.freeze([...applied]), oldState, this.currentState);
        if (!followUp) continue;
        if (!followUp.docChanged && !followUp.selectionSet && !followUp.storedMarksSet && followUp.getMeta('force') !== true) continue;
        if (this.currentState.plugins.some((candidate) => candidate.spec.filterTransaction?.(followUp, this.currentState) === false)) continue;
        this.currentState = this.currentState.apply(followUp);
        applied.push(followUp);
        appended = true;
      }
      if (!appended) break;
      if (pass === 19) throw new Error('Plugin appendTransaction loop exceeded 20 passes.');
    }
    const notification = composeAppliedTransactions(oldState, applied);
    this.subscribers.forEach((callback) => callback(this.currentState, notification));
    this.onUpdate?.(this.currentState, notification);
    return true;
  }

  /**
   * Runs command functions against a temporary state and commits their work as one
   * transaction. A false result or thrown error restores the original state.
   */
  runCommandBatch(execute: () => boolean, options: CommandBatchOptions = {}): boolean {
    this.assertAlive();
    if (this.commandBatch) {
      if (options.dryRun) return false;
      return execute();
    }
    const initialState = this.currentState;
    const batch: CommandBatch = { transactions: [] };
    this.commandBatch = batch;
    try {
      const accepted = execute();
      if (!accepted || options.dryRun) return accepted;
      if (!batch.transactions.length) {
        this.currentState = initialState;
        this.commandBatch = undefined;
        return true;
      }
      const combined = initialState.createTransaction();
      batch.transactions.forEach((transaction) => {
        transaction.steps.forEach((step) => combined.step(step));
        if (transaction.selectionSet) combined.setSelection(transaction.selection);
        if (transaction.storedMarksSet) combined.setStoredMarks(transaction.storedMarks);
        transaction.getMetaEntries().forEach(([key, value]) => combined.setMeta(key, value));
      });
      this.currentState = initialState;
      this.commandBatch = undefined;
      return this.dispatch(combined);
    } finally {
      if (this.commandBatch === batch) {
        this.currentState = initialState;
        this.commandBatch = undefined;
      }
    }
  }

  subscribe(callback: StateChangeCallback): () => void {
    this.assertAlive();
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  getJSON(): NodeJSON { return this.state.doc.toJSON(); }
  getText(separator = '\n'): string { return this.state.doc.content.map((node) => node.textContent).join(separator); }

  destroy(): void {
    if (this.destroyed) return;
    if (this.started) this.currentState.plugins.forEach((plugin) => plugin.spec.props?.onDestroy?.(this));
    this.subscribers.clear();
    this.destroyed = true;
  }

  private assertAlive(): void {
    if (this.destroyed) throw new Error('This FountainJS editor has been destroyed.');
  }
}

function editorState(config: EditorConfig): EditorState {
  if (config.state) return config.state;
  const schema = config.schema instanceof Schema ? config.schema : new Schema(config.schema);
  const doc = config.content instanceof Node
    ? config.content
    : config.content != null
      ? schema.nodeFromJSON(config.content)
      : undefined;
  return EditorState.create({ schema, doc, plugins: config.plugins });
}

export function createEditor(config: EditorConfig): Editor {
  return new Editor(editorState(config), config.onUpdate, config.editable);
}

/** Framework renderers can prepare a model without starting external services. */
export function prepareEditor(config: EditorConfig): { editor: Editor; start: () => void } {
  let start!: () => void;
  const editor = new Editor(editorState(config), config.onUpdate, config.editable, activate => { start = activate; });
  return { editor, start };
}
