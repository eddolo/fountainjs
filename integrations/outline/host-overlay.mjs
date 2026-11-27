import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const document = 'app/scenes/Document/components';
for (const name of ['FountainDocumentBody.tsx', 'fountain-outline.mjs', 'fountain-outline.d.mts']) {
  await copyFile(join('/input', name), join(document, name));
}

function replaceOnce(source, from, to) {
  if (source.split(from).length !== 2) throw new Error('Unexpected Outline source at ' + from);
  return source.replace(from, to);
}

const editorFile = join(document, 'MultiplayerEditor.tsx');
let editor = await readFile(editorFile, 'utf8');
editor = replaceOnce(editor, '  useState,', '  lazy,\n  Suspense,\n  useState,');
editor = replaceOnce(editor, 'import type { AwarenessChangeEvent }', `import { useLocationSelector } from "~/hooks/useLocationSelector";
import type { AwarenessChangeEvent }`);
editor = replaceOnce(editor, 'function MultiplayerEditor(', `const FountainDocumentBody = lazy(async () => ({
  default: (await import("./FountainDocumentBody")).FountainDocumentBody,
}));

function MultiplayerEditor(`);
editor = replaceOnce(editor, '  const documentId = props.id;', `  const documentId = props.id;
  const useFountain = useLocationSelector(
    ({ search }) => new URLSearchParams(search).get("editor") === "fountain"
  );`);
editor = replaceOnce(editor, '  // while the collaborative document is loading', `  if (useFountain) {
    return (
      <Suspense fallback={<p role="status">Loading the Outline document…</p>}>
        <FountainDocumentBody
          key={documentId}
          room={ydoc}
          provider={remoteProvider}
          ready={isRemoteSynced}
          editable={!props.readOnly && !editorVersionBehind}
        />
      </Suspense>
    );
  }

  // while the collaborative document is loading`);
await writeFile(editorFile, editor);

// These packages are build-only and absent from the official runtime image.
// Use Vite's default target and skip the analytics output for the local build.
const configFile = 'vite.config.mts';
let config = await readFile(configFile, 'utf8');
for (const line of [
  'import browserslistToEsbuild from "browserslist-to-esbuild";\n',
  'import webpackStats from "rollup-plugin-webpack-stats";\n',
  '      // Generate a stats.json file for webpack that will be consumed by RelativeCI\n      webpackStats(),\n',
  '      target: browserslistToEsbuild(),\n',
]) config = replaceOnce(config, line, '');
await writeFile(configFile, config);
