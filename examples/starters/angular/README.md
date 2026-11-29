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
Bold applies to the text you select. Save and reload to reopen the handoff.
**Angular form value** shows the submitted shape. Clearing **Include notes in
the handoff** disables that control and omits it from the value.

`src/main.ts` contains the form, field configuration, validation, and local
storage. `angular.json` uses Angular's application builder to compile the
templates and link the published FountainJS Angular library. The starter
uses the same JSON value contract you would send to your own backend.
