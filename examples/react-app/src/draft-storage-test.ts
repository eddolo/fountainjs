import { createEditor, EditorView, StarterKit } from 'fountainjs-editor';
import { encodeFountainDocument } from 'fountainjs-editor/migrations';
import { createHttpDraftClient, DraftConflict } from '../../backends/draft-http-client';
import 'fountainjs-editor/styles.css';

const status = document.querySelector('#status')!;
const save = document.querySelector<HTMLButtonElement>('#save')!;
const reload = document.querySelector<HTMLButtonElement>('#reload')!;
const download = document.querySelector<HTMLButtonElement>('#download')!;
const mount = document.querySelector<HTMLElement>('#editor')!;
const search = new URLSearchParams(location.search);
const port = Number(search.get('draftPort'));
const token = sessionStorage.getItem('fountain-review-token');
const canEdit = search.get('mode') !== 'reader';
const configured = import.meta.env.DEV && location.hostname === '127.0.0.1' && Number.isInteger(port) && port > 0 && port <= 65535;

if (configured && token) {
  const client = createHttpDraftClient(`http://127.0.0.1:${port}/documents/field-report/draft`, token);
  let editor: ReturnType<typeof createEditor> | undefined;
  let view: EditorView | undefined;
  let baseline: NonNullable<typeof editor>['state']['doc'] | undefined;
  let etag: string | undefined;
  let busy = false;
  const dirty = () => !!editor && editor.state.doc !== baseline;
  const controls = () => {
    save.disabled = !canEdit || !dirty() || busy;
    reload.disabled = busy;
    download.disabled = !editor;
  };
  const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

  async function openSaved() {
    if (busy || (dirty() && !window.confirm('Replace this draft with the saved version?'))) return;
    busy = true;
    // Prevent new edits after the user has confirmed replacement.
    editor?.setEditable(false);
    controls();
    try {
      const loaded = await client.load();
      const next = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins, editable: canEdit, content: loaded.envelope.document });
      view?.destroy();
      editor?.destroy();
      editor = next;
      view = new EditorView(mount, editor, { ariaLabel: 'Field report' });
      baseline = editor.state.doc;
      etag = loaded.etag;
      editor.subscribe((_state, transaction) => {
        if (transaction.docChanged) controls();
      });
      status.textContent = 'Opened the saved version.';
    } catch (error) {
      editor?.setEditable(canEdit);
      status.textContent = errorMessage(error);
    } finally {
      busy = false;
      controls();
    }
  }

  save.onclick = async () => {
    if (busy || !editor || !etag) return;
    const sent = editor.state.doc;
    busy = true;
    controls();
    status.textContent = 'Saving draft…';
    try {
      const saved = await client.save(sent.toJSON(), etag);
      etag = saved.etag;
      baseline = sent;
      status.textContent = dirty() ? 'Saved. Newer edits are still open.' : 'Draft saved.';
    } catch (error) {
      status.textContent = error instanceof DraftConflict ? error.message + ' You can download it before opening the saved version.' : errorMessage(error);
    } finally {
      busy = false;
      controls();
    }
  };
  reload.onclick = () => void openSaved();
  download.onclick = () => {
    if (!editor) return;
    const data = JSON.stringify(encodeFountainDocument(editor.getJSON()));
    const href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = href;
    link.download = 'field-report.fountain.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
  };
  window.addEventListener('beforeunload', event => {
    if (dirty()) event.preventDefault();
  });
  void openSaved();
} else {
  status.textContent = 'Open this example with a local draft service and a review-session token.';
}
