import { JsonPipe } from '@angular/common';
import { Component, computed, ElementRef, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, type ValidatorFn } from '@angular/forms';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  Schema, canRedo, canUndo, redo, undo, createHistoryPlugin, doc, isMarkActive, paragraph, strong, text, toggleMark, type Editor, type NodeJSON,
} from 'fountainjs-editor';
import { fountainState } from 'fountainjs-editor/angular';
import { FountainDocumentField } from 'fountainjs-editor/angular/forms';

const schemaSpec = { nodes: { doc, paragraph, text }, marks: { strong } };
const schema = new Schema(schemaSpec);
const storageKey = 'fountainjs-angular-handoff-v1';

function parseHandoff(raw: string): { incident: string; notes?: NodeJSON | null } {
  const saved = JSON.parse(raw);
  if (typeof saved?.incident !== 'string' || saved.incident.length > 140
    || Object.keys(saved).some(key => key !== 'incident' && key !== 'notes')) throw Error('Invalid handoff');
  return saved;
}

function hasText(node: NodeJSON | null): boolean {
  return Boolean(node?.text?.trim() || node?.content?.some(hasText));
}

const requiredIncident: ValidatorFn = control => control.value.trim() ? null : { required: true };
const requiredNotes: ValidatorFn = control => hasText(control.value) ? null : { required: true };

@Component({
  selector: 'incident-handoff',
  standalone: true,
  imports: [ReactiveFormsModule, FountainDocumentField, JsonPipe],
  template: `
    <main>
      <h1>Incident handoff</h1>
      <p>Save the incident and the notes the next shift needs. This example stores the handoff in this browser.</p>
      <form [formGroup]="form" (ngSubmit)="save()">
        <label class="field">Incident
          <input formControlName="incident" maxlength="140" autocomplete="off" aria-required="true"
            [attr.aria-invalid]="submitted() && form.controls.incident.invalid ? 'true' : null"
            [attr.aria-describedby]="submitted() && form.controls.incident.invalid ? 'incident-error' : null">
        </label>
        @if (submitted() && form.controls.incident.invalid) {
          <p class="error" id="incident-error">Enter an incident name.</p>
        }
        <section class="notes" aria-labelledby="notes-heading">
          <h2 id="notes-heading">Handoff notes</h2>
          <label class="include"><input type="checkbox" [checked]="includeNotes()" (change)="setNotesIncluded($event)"> Include notes in the handoff</label>
          <div class="actions" role="group" aria-label="Notes formatting">
            <button type="button" [disabled]="!controls().undo"
              (mousedown)="$event.preventDefault()" (click)="run(undo)">Undo</button>
            <button type="button" [disabled]="!controls().redo"
              (mousedown)="$event.preventDefault()" (click)="run(redo)">Redo</button>
            <button type="button" [disabled]="!controls().editable" [attr.aria-pressed]="controls().bold"
              (mousedown)="$event.preventDefault()" (click)="run(bold)">Bold</button>
          </div>
          <fountain-document-field formControlName="notes" [fountainConfig]="config" [fountainOptions]="options" />
          @if (submitted() && form.controls.notes.invalid) {
            <p class="error" role="alert">Add handoff notes or clear the checkbox to omit them.</p>
          }
        </section>
        <div class="actions">
          <button type="submit" [disabled]="!!warning()">Save handoff</button>
          <button type="button" (click)="downloadDraft()">Download draft JSON</button>
          <button type="button" (click)="reset()">Reset form</button>
        </div>
      </form>
      <label class="field">Open draft JSON <input type="file" accept=".json,application/json" #draftFile (change)="openDraft(draftFile)"></label>
      @if (warning()) { <p class="error" role="alert">{{warning()}}</p> }
      <p role="status">{{status()}}</p>
      <details>
        <summary>Angular form value</summary>
        <pre>{{value() | json}}</pre>
      </details>
    </main>
  `,
})
export class IncidentHandoff {
  readonly form = new FormGroup({
    incident: new FormControl('', { nonNullable: true, validators: [requiredIncident] }),
    notes: new FormControl<NodeJSON | null>(null, { validators: [requiredNotes] }),
  });
  readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  readonly config = { schema: schemaSpec, plugins: [createHistoryPlugin()] };
  readonly options = { ariaLabel: 'Handoff notes', placeholder: 'Add findings and next steps…' };
  private baseline: string | null = null;
  readonly warning = signal('');
  readonly status = signal('');
  readonly submitted = signal(false);
  readonly includeNotes = signal(true);
  readonly notesField = viewChild(FountainDocumentField);
  readonly editor = computed(() => this.notesField()?.editor() ?? null);
  readonly state = fountainState(this.editor);
  private readonly notesHost = viewChild<FountainDocumentField, ElementRef<HTMLElement>>(FountainDocumentField, { read: ElementRef });
  readonly undo = undo;
  readonly redo = redo;
  readonly bold = (editor: Editor) => toggleMark(editor, 'strong');
  readonly controls = computed(() => {
    const editor = this.editor();
    if (!editor || !this.state() || !this.includeNotes()) {
      return { editable: false, undo: false, redo: false, bold: false };
    }
    return { editable: true, undo: canUndo(editor), redo: canRedo(editor), bold: isMarkActive(editor, 'strong') };
  });

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.status.set(''));
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored === null) return;
      const saved = parseHandoff(stored);
      if (!saved.incident.trim() || saved.notes === null) throw Error('Invalid saved handoff');
      const notes = saved.notes === undefined ? null : schema.nodeFromJSON(saved.notes).toJSON();
      if (notes && (notes.type !== 'doc' || !hasText(notes))) throw new Error('Invalid handoff notes');
      this.form.setValue({ incident: saved.incident, notes });
      this.updateNotesMode(notes !== null);
      this.baseline = stored;
      this.status.set('Opened your saved handoff.');
    } catch {
      this.warning.set('The saved handoff could not be opened. Saving is disabled to protect the original. Download your draft before reloading.');
    }
  }

  setNotesIncluded(event: Event) {
    this.updateNotesMode((event.currentTarget as HTMLInputElement).checked);
  }

  private updateNotesMode(include: boolean) {
    this.includeNotes.set(include);
    if (include) this.form.controls.notes.enable();
    else this.form.controls.notes.disable();
  }

  run(command: (editor: Editor) => boolean) {
    const editor = this.editor();
    if (!editor?.editable || !this.includeNotes()) return;
    command(editor);
    this.notesHost()?.nativeElement.querySelector<HTMLElement>('[role="textbox"]')?.focus();
  }

  save() {
    this.submitted.set(true);
    if (this.warning()) return;
    if (this.form.invalid) {
      this.status.set('Check the required fields before saving.');
      return;
    }
    try {
      const incident = this.form.controls.incident.value.trim();
      const next = JSON.stringify({ ...this.form.value, incident });
      if (localStorage.getItem(storageKey) !== this.baseline) {
        this.warning.set('The saved handoff changed in another tab or was removed. Download your draft before reloading.');
        return;
      }
      localStorage.setItem(storageKey, next);
      this.baseline = next;
      this.status.set('Handoff saved in this browser.');
    } catch {
      this.status.set('Could not save in this browser. Your edits are still open.');
    }
  }

  async openDraft(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    input.disabled = true;
    try {
      const draft = parseHandoff(await file.text());
      const include = draft.notes !== undefined;
      if (draft.notes !== undefined && draft.notes !== null && draft.notes.type !== 'doc') throw Error('Invalid notes');
      const notes = draft.notes == null ? null : schema.nodeFromJSON(draft.notes).toJSON();
      if (!window.confirm('Replace the current form with this draft? Unsaved edits will be lost. Saved browser data will stay unchanged.')) return;
      this.form.reset({ incident: draft.incident, notes });
      this.updateNotesMode(include);
      this.submitted.set(false);
      this.status.set('Draft opened. Saved browser data is unchanged.');
    } catch {
      this.status.set('Could not open this draft. Choose a JSON file from this starter.');
    } finally {
      input.disabled = false;
    }
  }

  downloadDraft() {
    const json = JSON.stringify(this.form.value, null, 2);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.download = 'handoff-draft.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  reset() {
    this.form.reset({ incident: '', notes: null });
    this.updateNotesMode(true);
    this.submitted.set(false);
    this.status.set('Form reset. Saved data is unchanged.');
  }
}

bootstrapApplication(IncidentHandoff).catch(console.error);
