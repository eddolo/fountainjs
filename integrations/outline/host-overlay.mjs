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
editor = replaceOnce(editor, '  const [isLocalSynced, setLocalSynced] = useState(false);', `  const [isLocalSynced, setLocalSynced] = useState(false);
  const [fountainCacheReady, setFountainCacheReady] = useState(false);`);
editor = replaceOnce(editor, '        setLocalSynced(!!ydoc.get("default")._start);', `        setLocalSynced(!!ydoc.get("default")._start);
        // A completed IndexedDB read can legitimately return an empty cache.
        setFountainCacheReady(true);`);
editor = replaceOnce(editor, `    if ((!hasLocalPersistence || isLocalSynced) && isRemoteSynced) {`,
  `    if (!useFountain && (!hasLocalPersistence || isLocalSynced) && isRemoteSynced) {`);
editor = replaceOnce(editor, '[hasLocalPersistence, isLocalSynced, isRemoteSynced]);',
  '[hasLocalPersistence, isLocalSynced, isRemoteSynced, useFountain]);');
editor = replaceOnce(editor, '  // while the collaborative document is loading', `  if (useFountain) {
    return (
      <Suspense fallback={<p role="status">Loading the Outline document…</p>}>
        <FountainDocumentBody
          key={documentId}
          documentId={documentId}
          room={ydoc}
          provider={remoteProvider}
          ready={(!hasLocalPersistence || fountainCacheReady) && isRemoteSynced}
          editable={!props.readOnly && !editorVersionBehind}
          embedsDisabled={props.embedsDisabled}
          onOpenComment={props.onClickCommentMark}
          onCreateComment={props.onCreateCommentMark}
          onOpenCommentsSidebar={props.onOpenCommentsSidebar}
          userId={props.userId}
          onInit={props.onInit}
          onDestroy={props.onDestroy}
          onSynced={onSynced}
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
  openFindAndReplace: () => void;
  insertTemplate: (data: ProsemirrorData) => boolean;
  restore: (data: ProsemirrorData) => boolean;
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

const headerFile = join(document, 'Header.tsx');
let header = await readFile(headerFile, 'utf8');
header = replaceOnce(header, 'const { hasHeadings, editor } = useDocumentContext();',
  'const { hasHeadings, editor, fountainBody } = useDocumentContext();');
header = replaceOnce(header, 'onFindAndReplace={editor?.commands.openFindAndReplace}',
  'onFindAndReplace={fountainBody?.documentId === document.id ? fountainBody.openFindAndReplace : editor?.commands.openFindAndReplace}');
await writeFile(headerFile, header);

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
  const pendingTemplate = useRef<{ documentId: string; templateId: string } | undefined>(undefined);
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
      document.tasks = ProsemirrorHelper.getTasksSummary(doc);`, `      const body = documentContext.fountainBody;
      const data = doc?.toJSON() ?? (fountainRequestedRef.current && body?.documentId === document.id ? body.read() : undefined);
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
save = replaceOnce(save, '[document, editorRef, history, sidebarContext, ui]', '[document, documentContext, editorRef, fountain, history, sidebarContext, ui]');
save = replaceOnce(save, '      // prevent autosave if nothing has changed', `      const appliedTemplate = pendingTemplate.current?.documentId === document.id ? pendingTemplate.current : undefined;

      // prevent autosave if nothing has changed`);
save = replaceOnce(save, '        options.autosave &&\n', '        options.autosave &&\n        !appliedTemplate &&\n');
save = replaceOnce(save, '        const savedDocument = await document.save(undefined, {', `        const fields = appliedTemplate ? { ...document.toAPI(), templateId: appliedTemplate.templateId } : undefined;
        const savedDocument = await document.save(fields, {`);
save = replaceOnce(save, '        isEditorDirtyRef.current = false;', `        if (appliedTemplate && pendingTemplate.current === appliedTemplate && savedDocument.templateId === appliedTemplate.templateId) {
          pendingTemplate.current = undefined;
        }
        isEditorDirtyRef.current = false;`);
save = replaceOnce(save, '    (template: Template | Revision, selection?: Selection) => {',
  '    (template: Template | Revision, selection?: Selection, applyingTemplate = template instanceof Template) => {');
save = replaceOnce(save, `      const editor = editorRef.current;

      if (!editor) {
        return;
      }

      const { view, schema } = editor;
      const sel = selection ?? TextSelection.near(view.state.doc.resolve(0));
      const doc = Node.fromJSON(
        schema,
        ProsemirrorHelper.replaceTemplateVariables(template.data, auth.user!)
      );

      if (doc) {
        view.dispatch(
          view.state.tr.setSelection(sel).replaceSelectionWith(doc)
        );
      }`, `      const editor = editorRef.current;
      const body = documentContext.fountainBody;
      if (!editor && (body?.documentId !== document.id || selection)) return;
      const data = ProsemirrorHelper.replaceTemplateVariables(cloneDeep(template.data), auth.user!);
      if (editor) {
        const { view, schema } = editor;
        const sel = selection ?? TextSelection.near(view.state.doc.resolve(0));
        const doc = Node.fromJSON(schema, data);
        if (doc) view.dispatch(view.state.tr.setSelection(sel).replaceSelectionWith(doc));
      } else if (applyingTemplate) {
        if (!body?.insertTemplate(data)) {
          toast.error("This template could not be applied in Fountain.");
          return;
        }
      } else if (!body?.restore(data)) return;`);
save = replaceOnce(save, `      if (template instanceof Template) {
        document.templateId = template.id;
        document.fullWidth = template.fullWidth;
      }`, `      if (applyingTemplate) {
        document.templateId = template.id;
        if ("fullWidth" in template) document.fullWidth = template.fullWidth;
        if (!editor) pendingTemplate.current = { documentId: document.id, templateId: template.id };
      }`);
save = replaceOnce(save, '      document.data = cloneDeep(template.data);',
  '      document.data = editor ? data : body?.read() ?? document.data;');
save = replaceOnce(save, `      return onSaveRef.current({
        autosave: true,
        publish: false,
        done: false,
      });`, `      if (!editor && applyingTemplate) autosave();
      return onSaveRef.current({
        autosave: true,
        publish: false,
        done: false,
      });`);
save = replaceOnce(save, `    async (template: Template | Revision) => {
      const editor = editorRef.current;
      if (!editor) {
        return;
      }
`, `    async (template: Template | Revision) => {
      const editor = editorRef.current;
      if (!editor) {
        if (fountainRequestedRef.current) return replaceSelection(template, undefined, true);
        return;
      }
`);
save = replaceOnce(save, '[auth, document, editorRef]', '[auth, autosave, document, documentContext, editorRef]');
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
titleEditor = replaceOnce(titleEditor, `                : documentHistoryPath(document as Document),
            state: { sidebarContext },`, `                : documentHistoryPath(document as Document),
            search: params.get("editor") === "fountain" ? "?editor=fountain" : undefined,
            state: { sidebarContext },`);
await writeFile(titleEditorFile, titleEditor);

const revisionActionFile = 'app/actions/definitions/revisions.tsx';
let revisionAction = await readFile(revisionActionFile, 'utf8');
revisionAction = replaceOnce(revisionAction, `      pathname: document.path,
      state: { restore: true, revisionId },`, `      pathname: document.path,
      search: new URLSearchParams(context.location.search).get("editor") === "fountain" ? "?editor=fountain" : undefined,
      state: { restore: true, revisionId },`);
await writeFile(revisionActionFile, revisionAction);

const sceneFile = join(document, 'Document.tsx');
let scene = await readFile(sceneFile, 'utf8');
scene = replaceOnce(scene, `    if (!editor) {
      return;
    }

    // Highlight search term when navigating from search results
    const params = new URLSearchParams(history.location.search);
    const searchTerm = params.get("q");
    if (searchTerm) {`, `    const params = new URLSearchParams(history.location.search);
    const source = documentContext.fountainBody;
    const fountain = params.get("editor") === "fountain" && source?.documentId === document.id ? source : undefined;
    if (!editor && !fountain) return;

    // Highlight search term when navigating from search results
    const searchTerm = params.get("q");
    if (searchTerm && editor) {`);
scene = replaceOnce(scene, `    history.replace(document.path, {
      ...history.location.state,
      restore: undefined,
      revisionId: undefined,
    });`, `    history.replace({
      pathname: document.path,
      search: fountain ? "?editor=fountain" : undefined,
      state: { ...history.location.state, restore: undefined, revisionId: undefined },
    });`);
scene = replaceOnce(scene, `    const response = await client.post("/revisions.info", {
      id: revisionId,
    });

    if (response) {
      await replaceSelection(
        response.data,
        new AllSelection(editor.view.state.doc)
      );
      toast.success(t("Document restored"));
    }
  }, [replaceSelection, t, history, document.path]);`, `    try {
      const response = await client.post("/revisions.info", { id: revisionId });
      if (fountain && documentContext.fountainBody?.restore !== fountain.restore) return;
      if (response?.data?.documentId !== document.id || response.data.deletedAt) return;
      const saved = replaceSelection(response.data, editor ? new AllSelection(editor.view.state.doc) : undefined);
      if (!saved && fountain) {
        toast.error("This revision could not be restored in Fountain.");
        return;
      }
      await saved;
      toast.success(t("Document restored"));
    } catch (error) {
      if (!fountain) throw error;
      toast.error("This revision could not be restored in Fountain.");
    }
  }, [replaceSelection, t, history, document.id, document.path, documentContext]);`);
await writeFile(sceneFile, scene);

const sidebarAppFile = 'app/components/Sidebar/App.tsx';
let sidebarApp = await readFile(sidebarAppFile, 'utf8');
sidebarApp = replaceOnce(sidebarApp, 'import usePolicy from "~/hooks/usePolicy";', `import usePolicy from "~/hooks/usePolicy";
import { useLocationSelector } from "~/hooks/useLocationSelector";`);
sidebarApp = replaceOnce(sidebarApp, `  const handleSearchClick = useCallback(() => {
    const basePath = searchPath();
    const { pathname, search } = history.location;
    if (pathname.startsWith(basePath) && (search || pathname !== basePath)) {
      history.push(basePath);
    }
  }, [history]);`, `  const retainFountain = useLocationSelector(({ search }) => new URLSearchParams(search).get("editor") === "fountain");
  const searchRoute = searchPath() + (retainFountain ? "?editor=fountain" : "");
  const handleSearchClick = useCallback(() => {
    const { pathname, search } = history.location;
    if (pathname.startsWith(searchPath()) && pathname + search !== searchRoute) {
      history.push(searchRoute);
    }
  }, [history, searchRoute]);`);
sidebarApp = replaceOnce(sidebarApp, '              to={searchPath()}', '              to={searchRoute}');
await writeFile(sidebarAppFile, sidebarApp);

const documentItemFile = 'app/components/DocumentListItem.tsx';
let documentItem = await readFile(documentItemFile, 'utf8');
documentItem = replaceOnce(documentItem, '  highlight?: string | undefined;', '  highlight?: string | undefined;\n  useFountain?: boolean;');
documentItem = replaceOnce(documentItem, '    highlight,\n    context,', '    highlight,\n    useFountain,\n    context,');
documentItem = replaceOnce(documentItem, '        search: highlight ? `?q=${encodeURIComponent(highlight)}` : undefined,', `        search: useFountain
          ? "?" + new URLSearchParams({ editor: "fountain", ...(highlight ? { q: highlight } : {}) }).toString()
          : highlight ? "?q=" + encodeURIComponent(highlight) : undefined,`);
await writeFile(documentItemFile, documentItem);

const searchFile = 'app/scenes/Search/Search.tsx';
let search = await readFile(searchFile, 'utf8');
search = replaceOnce(search, '                            highlight={query}',
  '                            highlight={query}\n                            useFountain={params.get("editor") === "fountain"}');
await writeFile(searchFile, search);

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
