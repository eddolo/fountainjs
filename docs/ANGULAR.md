# Angular integration

The `fountainjs-editor/angular` entry is available in the
[published 0.4.0-beta.2 package](https://www.npmjs.com/package/fountainjs-editor/v/0.4.0-beta.2).

`fountainjs-editor/angular` provides `createFountain`, `fountainState` and the
standalone `FountainEditorDirective`. Angular 22 is an external optional peer;
other Fountain entry points do not load it. Angular owns the surrounding UI and
signals; Fountain owns document transactions, history and the editable DOM.

## A standalone component

```ts
import { Component } from '@angular/core';
import { StarterKit, toggleMark } from 'fountainjs-editor';
import { createFountain, fountainState, FountainEditorDirective } from 'fountainjs-editor/angular';

@Component({
  standalone: true,
  imports: [FountainEditorDirective],
  template: `
    <button [disabled]="!editor()" (mousedown)="$event.preventDefault()" (click)="bold()">Bold</button>
    <div [fountainEditor]="editor()" [fountainOptions]="options"></div>
    <p>{{snapshot()?.doc.textContent.length ?? 0}} characters</p>
  `,
})
export class ArticleEditor {
  readonly editor = createFountain(() => ({
    schema: StarterKit.schema,
    plugins: StarterKit.plugins,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
  }));
  readonly snapshot = fountainState(this.editor);
  readonly options = { ariaLabel: 'Article editor', placeholder: 'Start writing…' };
  bold() { const editor = this.editor(); if (editor) toggleMark(editor, 'strong'); }
}
```

Include `fountainjs-editor/styles.css` in your application's global styles, or
provide your own. The directive does not impose toolbar, theme or document CSS.
Use the ordinary Angular application build/linker, not a TypeScript-only
transpiler, for the directive and your templates.

## Use Fountain as a form field

Read-only mode and view retention during mode changes are available in the
development build.

For Angular 22 Reactive Forms, import `FountainDocumentField` from
`fountainjs-editor/angular/forms` and install the matching `@angular/forms`
version. This optional ESM entry keeps Forms out of the base Angular adapter.
The component follows Angular's value accessor contract.
[Angular ControlValueAccessor](https://angular.dev/api/forms/ControlValueAccessor)

```ts
import { Component } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { StarterKit, type NodeJSON } from 'fountainjs-editor';
import { FountainDocumentField } from 'fountainjs-editor/angular/forms';

@Component({
  standalone: true,
  imports: [FountainDocumentField, ReactiveFormsModule],
  template: `
    <fountain-document-field [formControl]="brief"
      [fountainConfig]="config" [fountainOptions]="options" />
    <button type="button" (click)="brief.reset()">Clear draft</button>
  `,
})
export class BriefEditor {
  readonly brief = new FormControl<NodeJSON | null>(null);
  readonly config = { schema: StarterKit.schema, plugins: StarterKit.plugins };
  readonly options = { ariaLabel: 'Campaign brief' };
}
```

The value is portable document JSON. The field reports accepted document edits
to Angular. Selection and focus changes preserve the value. Leaving the field
marks it touched, including when Angular uses `updateOn: 'blur'`. Moving focus
between controls inside the field keeps it untouched. `setValue()` and
`reset()` replace the document and clear Fountain's local undo history without
echoing a user edit. A null value displays the schema's default document.
Use `[fountainReadOnly]="true"` to let users focus, select and copy the brief
while preventing edits. The control stays enabled and its value stays in the
form. `disable()` also blocks focus and omits the field from an enabled form's
value. Both modes allow host `setValue()` and preserve the existing view. Use
the field's mode controls for editability and the textbox's `aria-readonly`
state. Other view options still pass through to Fountain.

In the development build, a disabled or read-only field accepts `setValue()`
but rejects a separate document edit dispatched from an editor subscriber
during that write. Apply any intended transformation to the JSON before
calling `setValue()` so the editor and the form receive the same document.
Use `null` for a reset. The development field rejects malformed writes such
as `false`, `0` and `""` while retaining the editor draft and undo history.
Validate external data before calling `setValue()` because Angular can
already have updated the control's value when the field rejects the write.

Keep validators, form submission and persistence in the application. Angular's
ordinary required validator checks value presence. Use a content validator if
an empty document should be rejected. This field is designed for local form
documents. Use the base directive and the application provider lifecycle for a
live collaborative editing session.

The campaign demo includes a brief form with validation, a JSON submission
preview, read-only and disabled modes, a sample value, and reset.

The [campaign controls](../examples/angular/campaign.ts) query the field with
`viewChild(FountainDocumentField)` and pass its editor signal through
`fountainState`. That keeps Bold, Undo and Redo tied to the brief even when
another editor is mounted. Check the form control's disabled state and the
read-only signal before enabling commands.

## Ownership and reactive state

- Call the helpers in an Angular injection context, normally component field
  initializers or constructors. Calls outside a context fail explicitly.
- `createFountain(configOrFactory)` returns a readonly `Signal<Editor | null>`.
  A client post-render callback creates the engine once; its owning `DestroyRef`
  disposes it. A factory is preferable when configuration reads component inputs.
- Configuration is initial, not a reactive document binding. Do not recreate an
  editor for every signal change. Dispatch commands/transactions; deliberately
  replace a keyed owner component when starting a different session.
- `fountainState(editorSignal)` returns a readonly signal of the final immutable
  `EditorState`, or null. Its Angular effect switches the engine subscription
  and cleans up on scope destruction. Signal/DOM updates follow Angular's
  scheduling; the engine transaction itself remains synchronous.
- No Angular proxy wraps the editor, schema or document. Store serializable
  data with `editor.getJSON()`, rather than attempting to serialize its signal.
- The directive accepts an externally owned editor too. Destroying the directive
  never destroys the supplied engine. The application's owner must do that.
- An `@if` around the directive host can hide/reopen the view without losing the
  owner's document or history. Destroying the owner ends the session. Route
  persistence requires application-owned storage or a longer-lived owner.

The directive's `fountainOptions` input forwards `EditorViewOptions`, including
paste reports, image/asset upload adapters, accessibility, block handles and
virtualization. Keep the options object stable. A new editor/options identity
rebuilds the DOM view, not the engine/history. Custom renderer signal reads do
not become accidental dependencies that rebuild the whole view.

The directive exports itself as `fountainEditor`. Use `#surface="fountainEditor"`
for its `view` getter and `focus('current' | 'start' | 'end')` method. Angular
owns the host element only: do not bind `innerHTML`, `ngModel`, or Angular child
templates inside it. Use the logical engine selection and commands. Formatting
buttons preserve native mouse selection with `preventDefault()` as above.

The supplied helpers initialize the editor/view outside `NgZone`; accepted
state updates notify Angular through signals. The campaign demo uses zoneless
change detection with `OnPush` components. This is not a guarantee about every
third-party zone-dependent plugin; test application-specific integrations.

## Persistence, providers and end-user policy

Save accepted changes through `EditorConfig.onUpdate`, checking
`transaction.docChanged`. Debouncing, storage, access control, conflict handling
and errors belong to the host. Supply collaboration plugins as for any Fountain
surface, and use adapter replacement when changing rooms instead of recreating
the whole engine during rendering.

`editable: false` is a presentation/input policy, not authorization. Enforce
permissions in your storage/provider backend. For a finished reader experience,
use a reader projection without the campaign demo's authoring controls.

Upload handlers belong to `fountainOptions`, not the document schema. Return a
validated persistent asset URL from your storage service. The demo embeds the
actual selected PNG/JPEG/GIF/WebP bytes locally; it does not send them to a server.
Other media uploads explicitly request a host adapter, rather than substituting
a stock file or weakening the engine's URL validation. Local-image files are
limited to 10 MiB. The existing remote audio, video and attachment fixtures can
be selected, edited and deleted independently of that upload boundary.

## Compilation and server rendering

The Angular entry is **ESM, partial-Ivy**, compiled by Angular's compiler.
Its declaration includes the directive/input metadata needed by Angular's
template checker. A normal consuming Angular application links it into its
own build. Fountain does not bundle Angular or the JIT compiler, and it does
not offer a separate CommonJS Angular build. Other Fountain entry points keep
their existing ESM/CommonJS contracts.

This follows Angular's [library distribution guidance](https://angular.dev/tools/libraries/creating-libraries#publishing-libraries).
The repository isolates Angular's TypeScript 6 compiler requirement in
`tools/angular-build`; the document engine still builds with TypeScript 7.
`pnpm build:angular` emits the partial library, then fully compiles the campaign
demo. A build-time Babel linker connects the demo consumer without shipping a
browser JIT compiler. These development tools do not become runtime dependencies.

Client-only [post-render callbacks](https://angular.dev/api/core/afterNextRender)
leave the editor and host inert during Angular server rendering: no editor
factory, view or provider is started. For document content in server HTML, use
Fountain's headless serializer/reader projection instead. The Angular SSR test
uses Angular's own server renderer (including its DOM emulation), not a claim
that Angular itself is a DOM-free document processor. Fountain's separate
`/core` entry remains the enforced no-DOM engine boundary.

## Demo and verification

The [Angular starter](https://eddolo.github.io/fountainjs/developers.html#starter-angular)
is a standalone incident handoff with Reactive Forms. It pins the published
version in its package manifest. Download and extract it, then run `npm install` and
`npm run dev`. The example shows validation, a disabled field omitted from
form data, and reopening saved notes with their formatting. Its production
build uses Angular's application builder and the installed library.
[Starter source](../examples/starters/angular)

The [Angular campaign demo](https://eddolo.github.io/fountainjs/demos/angular-media.html)
uses compiled Angular components, a directive and signals for the actual
editor, toolbar, metadata controls and inspector. React hosts the gallery
navigation only. Source: `examples/angular/campaign.ts` and
`campaign-editor.html`; generated application code is not committed.

`tests/angular-lifecycle.test.ts` checks client ownership, view remount/history,
custom-block disposal before engine destruction, external editor replacement,
options, signals and injection-context errors. `tests/angular-ssr.test.ts`
checks inert rendering with Angular's real server renderer. The browser journey
uses keyboard editing, reverse selection, formatting, attachment selection,
metadata editing, deletion/undo, exact local-image bytes, view remounts,
Markdown output and repeated owner resets. A separate recorded journey is
available under `tests/manual`.

The demo component host has explicit block layout; an inline custom host caused
intermittent WebKit control-visibility failures during the audit. Metadata
drafts track the selected node's metadata signature, not every selection update.
The external YouTube fixture can be unavailable: embed URL/sandbox validation
is not a guarantee of third-party playback or availability.

This binding does not provide an Angular version of every optional React panel,
or prove older Angular majors, every form-library integration, physical-device
IME, or screen-reader accessibility. Those remain explicit verification work.
