# Release review with Vue 3

Open this folder in a terminal with Node.js 20.19+ on the 20.x line, or 22.12+.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Enter a release name and review notes. Select a phrase and choose **Bold**. Expand **Document JSON** to inspect the text and its mark. Choose **Save review** and reload to reopen the saved title, paragraphs and formatting.

Try **Undo** and **Redo** on the notes before saving. The release title stays unchanged. Reloading restores the saved document and starts a fresh undo history.

`ReviewForm.vue` binds a `FountainDocumentField` to a Vue shallow ref using `v-model`. The field owns its editor. Its schema uses the supplied paragraph, text and bold definitions, with the history plugin for undo and redo. The toolbar uses the exposed editor handle to run the standard Fountain command. Keep the field options stable so Vue updates preserve the editing surface.

The form stores one review in this browser’s local storage for this origin. Saving replaces the previous review. In a shared application, send the title and document JSON to your persistence service from `saveReview`. Run `npm run build` to compile the single-file component for production.

## Recover a draft

This form recognizes only `title` and `notes` at the top level. It refuses
to open a draft or overwrite a saved record with extra fields. When extending
the form, update the reader and writer together so those fields survive.

If the saved record cannot be opened or has changed since this tab last
read or saved it, the form blocks saving. Choose **Download draft JSON**
to keep a copy of the current form before reloading. The file contains
the release title and notes. Keep it private.

Choose **Open draft JSON** and select a draft downloaded from this starter.
The form checks the file before asking whether to replace your working copy.
Cancel to keep your current edits. Opening starts fresh undo history and
leaves browser storage untouched. If saving is blocked, reload the latest
record before opening the draft, then review the changes before saving.

The browser storage check catches changes visible before a save. Two tabs
can still write simultaneously. For shared editing, enforce version checks
atomically in the storage service.
