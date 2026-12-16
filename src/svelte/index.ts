import { onMount } from 'svelte';
import { derived, readonly, writable, type Readable } from 'svelte/store';
import { createEditor, type Editor, type EditorConfig, type EditorState, type NodeJSON } from '../core';
import { EditorView, type EditorFocusPosition, type EditorViewOptions } from '../view';
import { createDocumentFieldBinding } from '../view/document-field';

/** Call during component initialization. Owns one client editor until unmount. */
export function createFountain(config: EditorConfig | (() => EditorConfig)): Readable<Editor | null> {
  const editor = writable<Editor | null>(null);
  onMount(() => {
    const owned = createEditor(typeof config === 'function' ? config() : config);
    editor.set(owned);
    return () => { editor.set(null); owned.destroy(); };
  });
  return readonly(editor);
}

/** Lazily subscribes while observed, switching and releasing engine subscriptions. */
export function fountainState(source: Readable<Editor | null>): Readable<EditorState | null> {
  return derived<Readable<Editor | null>, EditorState | null>(source, (editor, set) => {
    if (!editor || editor.isDestroyed) { set(null); return; }
    set(editor.state);
    return editor.subscribe(state => set(state));
  }, null);
}

export interface FountainEditorParameters {
  editor: Editor | null;
  options?: EditorViewOptions;
}

export interface FountainEditorAction {
  readonly view: EditorView | null;
  focus(position?: EditorFocusPosition): void;
  update(parameters: FountainEditorParameters): void;
  destroy(): void;
}

/** Svelte use: action. Owns only the DOM view, never the supplied editor. */
export function fountainEditor(element: HTMLElement, initial: FountainEditorParameters): FountainEditorAction {
  let currentEditor: Editor | null = null;
  let currentOptions: EditorViewOptions | undefined;
  let view: EditorView | null = null;
  let destroyed = false;
  const action: FountainEditorAction = {
    get view() { return view; },
    focus: position => view?.focus(position),
    update(parameters) {
      if (destroyed) return;
      if (parameters.editor === currentEditor && parameters.options === currentOptions) return;
      view?.destroy(); view = null;
      currentEditor = parameters.editor;
      currentOptions = parameters.options;
      if (currentEditor && !currentEditor.isDestroyed) view = new EditorView(element, currentEditor, currentOptions);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      view?.destroy(); view = null; currentEditor = null; currentOptions = undefined;
    },
  };
  action.update(initial);
  return action;
}

export interface FountainDocumentFieldParameters {
  /** Schema and plugins for this field's lifetime. Use a keyed host to change them. */
  config: Pick<EditorConfig, 'schema' | 'plugins'>;
  value: NodeJSON | null;
  onChange(value: NodeJSON): void;
  onBlur?(event: FocusEvent): void;
  disabled?: boolean;
  readOnly?: boolean;
  options?: EditorViewOptions;
}

export interface FountainDocumentFieldAction {
  readonly editor: Editor;
  focus(position?: EditorFocusPosition): void;
  update(parameters: FountainDocumentFieldParameters): void;
  destroy(): void;
}

/** Svelte use: action with a portable JSON value. Owns the editor and its view. */
export function fountainDocumentField(element: HTMLElement, initial: FountainDocumentFieldParameters): FountainDocumentFieldAction {
  let parameters = initial;
  let destroyed = false;
  const allowsEditing = () => !parameters.disabled && !parameters.readOnly;
  const binding = createDocumentFieldBinding(allowsEditing);
  const editor = createEditor({
    schema: initial.config.schema, plugins: [binding.guard, ...(initial.config.plugins ?? [])],
    content: initial.value ?? undefined, editable: allowsEditing(),
    onUpdate: (state, transaction) => {
      if (binding.shouldPublish(state, transaction)) parameters.onChange(state.doc.toJSON());
    },
  });
  let surface: FountainEditorAction;
  try { surface = fountainEditor(element, { editor, options: initial.options }); }
  catch (error) { editor.destroy(); throw error; }
  const syncMode = () => {
    const dom = surface.view!.dom;
    const attrs = parameters.options?.attributes;
    const disabled = Boolean(parameters.disabled);
    const editable = allowsEditing() && editor.editable;
    dom.inert = disabled;
    dom.contentEditable = String(editable);
    dom.tabIndex = disabled ? -1 : Number(attrs?.tabindex ?? 0);
    dom.ariaDisabled = disabled ? 'true' : null;
    dom.ariaReadOnly = editable ? attrs?.['aria-readonly'] ?? null : 'true';
  };
  const focusOut = (event: FocusEvent) => {
    const NodeClass = element.ownerDocument.defaultView?.Node;
    if (!parameters.disabled && !(NodeClass && event.relatedTarget instanceof NodeClass && element.contains(event.relatedTarget))) {
      parameters.onBlur?.(event);
    }
  };
  element.addEventListener('focusout', focusOut);
  syncMode();
  return {
    editor,
    focus(position) { if (!parameters.disabled) surface.focus(position); },
    update(next) {
      if (destroyed) return;
      const previous = parameters;
      parameters = next;
      try { if (next.value !== previous.value) binding.replace(editor, next.value); }
      catch (error) {
        // Keep the last accepted value and callbacks. A failed load must
        // neither undo a new restriction nor unlock the previous draft.
        parameters = { ...previous, disabled: previous.disabled || next.disabled,
          readOnly: previous.readOnly || next.readOnly };
        editor.setEditable(allowsEditing());
        syncMode();
        throw error;
      }
      editor.setEditable(allowsEditing());
      surface.update({ editor, options: next.options });
      syncMode();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      element.removeEventListener('focusout', focusOut);
      surface.destroy();
      editor.destroy();
    },
  };
}
