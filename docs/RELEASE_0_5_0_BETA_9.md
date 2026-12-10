# FountainJS 0.5.0-beta.9

The GitLab, Directus and Outline showcases link to the real integrations,
identify the editor build used in each, and explain how to reproduce the verified
workflows. The local qualifications and their environment limits are documented
with the evidence. [Integration showcases](https://eddolo.github.io/fountainjs/workflows.html).

Tracked insertions now preserve relative comment anchors when they split a text
run in a shared document. The browser regression checks include continued lists
and tables. The Vue 3 runbook and review form also use a separate runtime from
the GitLab Vue 2 fixture when Vite pre-bundles their dependencies.

From beta.8, opening **Text styles** with the keyboard focuses **Font family**.
From beta.7, the whiteboard declarations work in pure Node TypeScript projects.
[Beta.8 notes](./RELEASE_0_5_0_BETA_8.md).

## Installing and upgrading

To reproduce this build, run `npm install fountainjs-editor@0.5.0-beta.9`.
At publication, a clean install using the default npm tag loaded the ESM editor,
applied a text edit, loaded the CommonJS entry and resolved the stylesheet.
The package and GitHub tag identify commit `fe4a99701655`. The November 30
site deployment used the same commit. The website now serves development
previews, and its [build information](https://eddolo.github.io/fountainjs/build-info.json)
reports the deployed source commit and the published npm version separately.
[npm package](https://www.npmjs.com/package/fountainjs-editor/v/0.5.0-beta.9) · [Website deployment](https://github.com/eddolo/fountainjs/actions/runs/46533421533).

If your application has existing XML collaboration rooms, keep using
`fountainjs-editor/yjs/legacy` for those rooms until you migrate their stored data.
The default `fountainjs-editor/yjs` entry in the 0.5 series uses retained storage.
[Collaboration upgrade and recovery guide](YJS_DEFAULT_ADOPTION.md).

The package verification, performance, Lean integration, recorded UI and browser
jobs passed on the release commit. The browser run recorded 18 skips and one
Mermaid clipboard test that passed on retry. The three application showcases
identify their own qualified builds and local test environments.
[Release CI](https://github.com/eddolo/fountainjs/actions/runs/46501800079) · [Integration evidence](https://eddolo.github.io/fountainjs/workflows.html).
