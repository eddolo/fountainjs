# Angular incident handoff

This standalone Angular app uses the published FountainJS beta and Angular
Reactive Forms. The example was tested on Node 24.22.3. Angular's supported
Node ranges are listed in `package.json`.

```sh
npm install
npm run dev
```

Open the address printed by the Angular CLI. Run `npm run build` to compile a
production build into `dist/`.

Enter an incident name and use the rich-text field to prepare handoff notes.
Select a phrase and choose **Bold**. Try **Undo** and **Redo** to change the
formatting while keeping the incident name. Save and reload to reopen the
handoff with fresh history. Editing the form clears the save confirmation.
Use **Reset form** to clear the working copy without deleting saved data.
**Angular form value** shows the submitted shape. Clearing **Include notes in
the handoff** disables that control and omits it from the value.

`src/main.ts` contains the form, field configuration, validation, and local
storage. `angular.json` uses Angular's application builder to compile the
templates and link the published FountainJS Angular library. The starter
uses the same JSON value contract you would send to your own backend.

## Recover a draft

This form recognizes only `incident` and `notes` at the top level. It refuses
to open a draft or overwrite a saved record with extra fields. When extending
the form, update the reader and writer together so those fields survive.

If the saved record cannot be opened or has changed since this tab last
read or saved it, the form blocks saving. Choose **Download draft JSON**
to keep a copy of the current form before reloading. The file contains
the incident and any included notes. Keep it private.

Choose **Open draft JSON** and select a draft downloaded from this starter.
The form checks the file before asking whether to replace your working copy.
Cancel to keep your current edits. Opening starts fresh undo history and
leaves browser storage untouched. If saving is blocked, reload the latest
record before opening the draft, then review the changes before saving.

The browser storage check catches changes visible before a save. Two tabs
can still write simultaneously. For shared editing, enforce version checks
atomically in the storage service.
