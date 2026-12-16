# Shift handoff with Svelte 5 and FountainJS

Use Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Enter a shift and some notes. Select text and click **Bold**, then add a
second paragraph. Save the handoff and reload to see the formatting and
paragraph structure restored. **Document JSON** shows what the form submits.

Try **Undo** and **Redo** on the notes before saving. The shift stays unchanged.
Reloading restores the saved document and starts a fresh undo history.

`npm run build` creates a static site in `dist/`.

`HandoffForm.svelte` uses the published `fountainjs-editor/svelte` lifecycle
helper and action, plus a hidden input to submit the document through native
`FormData`. The form validates the saved document against its schema before
opening it. Saving stores one handoff in this browser's local storage. In an
application, send the form data to your backend and validate it there.

## Recover a draft

This form recognizes only `shift` and `notes` at the top level. It refuses
to open a draft or overwrite a saved record with extra fields. When extending
the form, update the reader and writer together so those fields survive.

If the saved record cannot be opened or has changed since this tab last
read or saved it, the form blocks saving. Choose **Download draft JSON**
to keep a copy of the current form before reloading. The file contains
the shift and notes. Keep it private.

Choose **Open draft JSON** and select a draft downloaded from this starter.
The form checks the file before asking whether to replace your working copy.
Cancel to keep your current edits. Opening starts fresh undo history and
leaves browser storage untouched. If saving is blocked, reload the latest
record before opening the draft, then review the changes before saving.

The browser storage check catches changes visible before a save. Two tabs
can still write simultaneously. For shared editing, enforce version checks
atomically in the storage service.
