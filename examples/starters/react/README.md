# FountainJS React starter

Use Node.js 20.19+ or 22.12+. Run these commands in this directory.

```sh
npm install
npm run dev
```

Open the address Vite prints. Select text and use **Bold** in the toolbar.
Open **Document JSON** to see the resulting mark, then try **Undo** and **Redo**.
Choose **Download document**, reload the starter, then choose the saved file
with **Open document**. The formatting returns and remains editable. Use
**Undo** to return to the preceding draft.

In `main.jsx`, `useFountain` manages the editor and `FountainComposer` mounts
the supplied toolbar and editing surface. The `onUpdate` callback reads
portable document JSON. Download writes a versioned document envelope.
Opening a file validates its format and schema before updating the editor.
Undo and redo belong to the current editor session.

Use `npm run build` to create the static site in `dist/`. This project uses
the published FountainJS beta pinned in `package.json`.

[React demo](https://eddolo.github.io/fountainjs/demos/react-article.html) · [Developer guide](https://eddolo.github.io/fountainjs/developers.html#surfaces)
