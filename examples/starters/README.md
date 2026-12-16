# FountainJS starters

Download a project from the developer guide, or copy its directory from
this repository. Each is a standalone npm project that uses the published
FountainJS beta.

- [Plain DOM](plain-dom) uses `EditorView` and saves and reopens a custom callout.
- [React](react) uses the supplied toolbar and saves and reopens formatted text.
- [Vue](vue) binds rich-text release review notes with `v-model` and reopens saved reviews.
- [Svelte](svelte) submits rich-text handoff notes through native `FormData` and
  reopens the saved document in the browser.
- [Angular](angular) uses a standalone Angular CLI application with Reactive
  Forms. It validates and saves an incident handoff, restores its formatting,
  and shows disabled notes omitted from the submitted value.
- [Node.js](node) validates and converts local Markdown and HTML without a
  browser or build step. Install it with `npm install` and run `npm start`.
- [Document templates](templates) lets an author design a template, invite respondents,
  and review their completed documents. It uses SQLite on the local machine.
  With Node 24.12 or later, run `npm install` and `npm start` in the project.

The guide's browser test verifies that the downloads contain the same files
as these directories and that the demos link back to their starter cards.
To check a packed candidate, run the following from the FountainJS repository.
Preparation installs each starter in its own temporary project, builds the
browser applications, and exercises the Node converter and SQLite workflow.
The Angular audit checks the resolved library and Forms entry points in the
production build report.

```sh
pnpm audit:starters:prepare
pnpm audit:starters
```

To test the package pinned by the downloads, use
`pnpm audit:starters:prepare published` before the browser checks. Preparation
downloads the versioned archive from npm, checks its SHA-512 integrity against
the registry, and installs it in each temporary project. The build receipt
records the archive identity and the FountainJS modules used by each production
bundle.

The recorded workflows use the installed candidate in Chromium, Firefox,
and WebKit. They check typed edits, undo and redo, the custom block,
JSON updates, and a respondent submitting a rich-text document for review. The automation attaches navigation-to-editable and
click-to-callout timings. These exclude installation and measure this local
setup. One Windows run with Node 24 and npm 11.6.2 measured 224–651 ms to an
editable surface and 62–164 ms from clicking Insert callout to seeing it.
Independent developer onboarding trials remain open.

The beta.9 refresh used the registry archive with SHA-256
`f739440320698f0312aa2b6beff70365ec3092ff39bc1bc7d972af1cb37e8ca6`.
All seven starters installed outside the checkout. Chromium verified all seven
website ZIPs and ran each browser starter, including saving and reopening
the Vue, Svelte, and Angular forms and completing a template as a respondent.
The separate Node.js run converted Markdown and HTML without browser globals.

The plain DOM and React file workflows also passed in Chromium, Firefox, and
WebKit. They reopened a downloaded document after reload, kept the previous
draft available through Undo, and rejected a newer document version without
changing the current draft. The plain DOM check also held a file read while
typing and verified that the arriving file could not overwrite the new edit.

With the pinned beta.9 archive, the plain DOM and React production builds
emit main JavaScript chunks of about 562 kB and 809 kB before compression.
Both trigger Vite's chunk-size warning. The React starter includes the full
toolbar.
