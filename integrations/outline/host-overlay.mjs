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
          documentId={documentId}
          room={ydoc}
          provider={remoteProvider}
          ready={isRemoteSynced}
          editable={!props.readOnly && !editorVersionBehind}
          onOpenComment={props.onClickCommentMark}
          onCreateComment={props.onCreateCommentMark}
          onOpenCommentsSidebar={props.onOpenCommentsSidebar}
          userId={props.userId}
          onInit={props.onInit}
          onDestroy={props.onDestroy}
        />
      </Suspense>
    );
  }

  // while the collaborative document is loading`);
await writeFile(editorFile, editor);

const contextFile = 'app/components/DocumentContext.tsx';
let context = await readFile(contextFile, 'utf8');
context = replaceOnce(context, 'import type { Node } from "prosemirror-model";', `import type { Node } from "prosemirror-model";
import type { ProsemirrorData } from "@shared/types";`);
context = replaceOnce(context, 'class DocumentContext {', `interface FountainBody {
  documentId: string;
  empty: boolean;
  read: () => ProsemirrorData | undefined;
  focus: () => void;
}

class DocumentContext {
  @observable.ref
  fountainBody?: FountainBody;

  @action
  setFountainBody = (body: FountainBody) => {
    this.fountainBody = body;
  };

  @action
  clearFountainBody = (read: FountainBody["read"]) => {
    if (this.fountainBody?.read === read) this.fountainBody = undefined;
  };
`);
context = replaceOnce(context, '  /** Whether the editor has been initialized */', `  /** Anchored comments in the document order reported by Fountain. */
  @observable.ref
  fountainCommentOrder: string[] = [];

  @action
  setFountainCommentOrder = (ids: string[]) => {
    this.fountainCommentOrder = ids;
  };

  /** Whether the editor has been initialized */`);
await writeFile(contextFile, context);

const saveFile = 'app/scenes/Document/hooks/useDocumentSave.ts';
let save = await readFile(saveFile, 'utf8');
save = replaceOnce(save, 'import { TextHelper }', `import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import { useDocumentContext } from "~/components/DocumentContext";
import { useLocationSelector } from "~/hooks/useLocationSelector";
import { TextHelper }`);
save = replaceOnce(save, '  // State\n', `  const documentContext = useDocumentContext();
  const fountainRequested = useLocationSelector(({ search }) => new URLSearchParams(search).get("editor") === "fountain");
  const fountainRequestedRef = useRef(fountainRequested);
  fountainRequestedRef.current = fountainRequested;
  const fountain = fountainRequested && documentContext.fountainBody?.documentId === document.id
    ? documentContext.fountainBody : undefined;

  // State
`);
save = replaceOnce(save, '    const dirty = !isEqual(doc?.toJSON(), document.data);',
  '    const dirty = !isEqual(doc?.toJSON() ?? fountain?.read(), document.data);');
save = replaceOnce(save, `    const empty = (!doc || ProsemirrorHelper.isEmpty(doc)) && !titleRef.current;
    setIsEmpty(empty);
  }, [document, editorRef]);`, `    const empty = (doc ? ProsemirrorHelper.isEmpty(doc) : fountain?.empty ?? true) && !titleRef.current;
    setIsEmpty(empty);
  }, [document, editorRef, fountain]);

  useEffect(() => {
    if (fountain) updateIsDirty();
  }, [fountain, updateIsDirty]);`);
save = replaceOnce(save, `      if (!doc) {
        return;
      }

      // prevent save before anything has been written (single hash is empty doc)
      if (ProsemirrorHelper.isEmpty(doc) && document.title.trim() === "") {
        return;
      }

      document.data = doc.toJSON();
      document.tasks = ProsemirrorHelper.getTasksSummary(doc);`, `      const data = doc?.toJSON() ?? fountain?.read();
      if (!data) return;

      // Preserve Outline's empty-draft rule for either document body.
      const empty = doc ? ProsemirrorHelper.isEmpty(doc) : ProsemirrorDataHelper.isEmpty(data);
      if (empty && document.title.trim() === "") return;

      document.data = data;
      if (doc) document.tasks = ProsemirrorHelper.getTasksSummary(doc);`);
save = replaceOnce(save, `            pathname: savedDocument.path,\n`, `            pathname: savedDocument.path,
            search: fountain ? "?editor=fountain" : undefined,
`);
save = replaceOnce(save, `            pathname: documentEditPath(savedDocument),\n`, `            pathname: documentEditPath(savedDocument),
            search: fountain ? "?editor=fountain" : undefined,
`);
save = replaceOnce(save, '[document, editorRef, history, sidebarContext, ui]', '[document, editorRef, fountain, history, sidebarContext, ui]');
save = replaceOnce(save, `      const isEditorEmpty =
        !currentDoc || ProsemirrorHelper.isEmpty(currentDoc);`, `      const currentFountain = documentContext.fountainBody;
      const isEditorEmpty = currentDoc ? ProsemirrorHelper.isEmpty(currentDoc)
        : fountainRequestedRef.current
          ? currentFountain?.documentId === document.id && currentFountain.empty
          : true;`);
await writeFile(saveFile, save);

const loaderFile = join(document, 'DataLoader.tsx');
let loader = await readFile(loaderFile, 'utf8');
loader = replaceOnce(loader, '            pathname: canonicalUrl,', `            pathname: canonicalUrl,
            search: new URLSearchParams(location.search).get("editor") === "fountain" ? location.search : undefined,`);
await writeFile(loaderFile, loader);

const titleEditorFile = join(document, 'Editor.tsx');
let titleEditor = await readFile(titleEditorFile, 'utf8');
titleEditor = replaceOnce(titleEditor, '  const { setFocusedCommentId } = useDocumentContext();',
  '  const documentContext = useDocumentContext();\n  const { setFocusedCommentId } = documentContext;');
titleEditor = replaceOnce(titleEditor, `    if (editorRef.current) {
      editorRef.current.focusAtStart();
    }
  }, []);`, `    if (editorRef.current) {
      editorRef.current.focusAtStart();
    } else if (documentContext.fountainBody?.documentId === document.id) {
      documentContext.fountainBody.focus();
    }
  }, [documentContext, document.id]);`);
await writeFile(titleEditorFile, titleEditor);

const sidebarFile = join(document, 'Comments', 'Comments.tsx');
let sidebar = await readFile(sidebarFile, 'utf8');
sidebar = replaceOnce(sidebar, 'const { editor, isEditorInitialized, setFocusedCommentId }',
  'const { editor, isEditorInitialized, setFocusedCommentId, fountainCommentOrder }');
sidebar = replaceOnce(sidebar, 'editor?.getComments().map((c) => c.id) ?? []',
  'editor?.getComments().map((c) => c.id) ?? fountainCommentOrder');
await writeFile(sidebarFile, sidebar);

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
