import { ChangeDetectionStrategy, Component, ElementRef, NgZone, booleanAttribute, computed, effect, forwardRef, inject, input, signal, untracked } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { EditorState, Plugin, type EditorConfig, type NodeJSON, type Transaction } from 'fountainjs-editor/core';
import type { EditorViewOptions } from 'fountainjs-editor';
import { createFountain, FountainEditorDirective } from './index.js';

/** An Angular Forms control whose value is portable Fountain document JSON. */
@Component({
  selector: 'fountain-document-field',
  standalone: true,
  imports: [FountainEditorDirective],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => FountainDocumentField), multi: true }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(focusout)': 'handleFocusOut($event)', '[attr.aria-disabled]': 'disabled() ? "true" : null' },
  template: '<div [inert]="disabled()" [fountainEditor]="editor()" [fountainOptions]="viewOptions()"></div>',
})
export class FountainDocumentField implements ControlValueAccessor {
  readonly fountainConfig = input.required<Pick<EditorConfig, 'schema' | 'plugins'>>();
  readonly fountainOptions = input<EditorViewOptions>();
  readonly fountainReadOnly = input(false, { transform: booleanAttribute });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly disabledState = signal(false);
  private pending: NodeJSON | null = null;
  private writing?: Transaction;
  private change: (value: NodeJSON) => void = () => {};
  private touched: () => void = () => {};
  readonly disabled = this.disabledState.asReadonly();
  protected readonly viewOptions = computed(() => {
    const options = this.fountainOptions();
    if (!options?.attributes) return options;
    // The form control owns editability and the textbox's read-only state.
    const attributes = Object.fromEntries(Object.entries(options.attributes)
      .filter(([name]) => !/^(contenteditable|aria-readonly)$/i.test(name)));
    return { ...options, attributes };
  });
  readonly editor = createFountain(() => {
    const { schema, plugins = [] } = this.fountainConfig();
    const content = this.pending ?? undefined;
    this.pending = null;
    return {
      schema, content, editable: this.allowsEditing(),
      plugins: [new Plugin({ filterTransaction: tx => tx === this.writing || this.allowsEditing() || !tx.docChanged }), ...plugins],
      onUpdate: (state, tx) => {
        if (tx.docChanged && !this.writing && this.allowsEditing()) this.zone.run(() => this.change(state.doc.toJSON()));
      },
    };
  });

  constructor() {
    effect(() => {
      const editor = this.editor();
      const editable = this.allowsEditing();
      untracked(() => editor?.setEditable(editable));
    });
  }

  private allowsEditing(): boolean { return !this.disabled() && !this.fountainReadOnly(); }

  writeValue(value: NodeJSON | null): void {
    const editor = this.editor();
    if (!editor) { this.pending = value; return; }
    const schema = editor.state.schema;
    const next = EditorState.create({ schema, doc: value == null ? undefined : schema.nodeFromJSON(value) });
    const tx = editor.createTransaction();
    if (!next.doc.eq(editor.state.doc)) tx.replaceDocument(next.doc);
    tx.setSelection(next.selection).setStoredMarks(next.storedMarks)
      .setMeta('content$replace', true).setMeta('addToHistory', false).setMeta('history$reset', true);
    const previous = this.writing;
    this.writing = tx;
    try {
      if (!editor.dispatch(tx)) throw new Error('The Fountain form field rejected the document.');
    } finally { this.writing = previous; }
  }

  registerOnChange(change: (value: NodeJSON) => void): void { this.change = change; }
  registerOnTouched(touched: () => void): void { this.touched = touched; }
  setDisabledState(disabled: boolean): void {
    this.disabledState.set(disabled);
    this.editor()?.setEditable(this.allowsEditing());
  }

  protected handleFocusOut(event: FocusEvent): void {
    const host = this.host.nativeElement;
    const NodeClass = host.ownerDocument.defaultView?.Node;
    if (!this.disabled() && !(NodeClass && event.relatedTarget instanceof NodeClass && host.contains(event.relatedTarget))) {
      this.touched();
    }
  }
}
