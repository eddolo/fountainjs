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
