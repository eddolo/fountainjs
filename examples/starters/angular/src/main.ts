import { JsonPipe } from '@angular/common';
import { Component, computed, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, type ValidatorFn } from '@angular/forms';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  Schema, createHistoryPlugin, doc, isMarkActive, paragraph, strong, text, toggleMark, type NodeJSON,
} from 'fountainjs-editor';
import { fountainState } from 'fountainjs-editor/angular';
import { FountainDocumentField } from 'fountainjs-editor/angular/forms';

const schemaSpec = { nodes: { doc, paragraph, text }, marks: { strong } };
const schema = new Schema(schemaSpec);
const storageKey = 'fountainjs-angular-handoff-v1';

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
          <button type="button" [disabled]="!includeNotes() || !editor()" [attr.aria-pressed]="boldActive()"
            (mousedown)="$event.preventDefault()" (click)="bold()">Bold</button>
          <fountain-document-field formControlName="notes" [fountainConfig]="config" [fountainOptions]="options" />
          @if (submitted() && form.controls.notes.invalid) {
            <p class="error" role="alert">Add handoff notes or clear the checkbox to omit them.</p>
          }
        </section>
        <div class="actions">
          <button type="submit">Save handoff</button>
          <button type="button" (click)="reset()">Reset form</button>
        </div>
      </form>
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
  readonly status = signal('');
  readonly submitted = signal(false);
  readonly includeNotes = signal(true);
  readonly notesField = viewChild(FountainDocumentField);
  readonly editor = computed(() => this.notesField()?.editor() ?? null);
  readonly state = fountainState(this.editor);
  readonly boldActive = computed(() => {
    this.state();
    const editor = this.editor();
    return editor ? isMarkActive(editor, 'strong') : false;
  });

  constructor() {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored === null) return;
      const saved = JSON.parse(stored);
      if (typeof saved?.incident !== 'string' || !saved.incident.trim() || saved.incident.length > 140) {
        throw new Error('Invalid incident name');
      }
      const notes = saved.notes === undefined ? null : schema.nodeFromJSON(saved.notes).toJSON();
      if (notes && (notes.type !== 'doc' || !hasText(notes))) throw new Error('Invalid handoff notes');
      this.form.setValue({ incident: saved.incident, notes });
      this.updateNotesMode(notes !== null);
      this.status.set('Opened your saved handoff.');
    } catch {
      this.status.set('Could not open the saved handoff in this browser.');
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

  bold() {
    const editor = this.editor();
    if (editor && this.includeNotes()) toggleMark(editor, 'strong');
  }

  save() {
    this.submitted.set(true);
    if (this.form.invalid) {
      this.status.set('Check the required fields before saving.');
      return;
    }
    try {
      const incident = this.form.controls.incident.value.trim();
      localStorage.setItem(storageKey, JSON.stringify({ ...this.form.value, incident }));
      this.status.set('Handoff saved in this browser.');
    } catch {
      this.status.set('Could not save in this browser. Your edits are still open.');
    }
  }

  reset() {
    this.form.reset({ incident: '', notes: null });
    this.updateNotesMode(true);
    this.submitted.set(false);
    this.status.set('Form reset. Your last saved handoff is still available.');
  }
}

bootstrapApplication(IncidentHandoff).catch(console.error);
