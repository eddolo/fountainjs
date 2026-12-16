<script>
  import { EditorState, Schema, createHistoryPlugin, doc, paragraph, text, strong, toggleMark, isMarkActive, canUndo, canRedo, undo, redo } from 'fountainjs-editor';
  import { createFountain, fountainState, fountainEditor } from 'fountainjs-editor/svelte';

  const schemaSpec = { nodes: { doc, paragraph, text }, marks: { strong } };
  const schema = new Schema(schemaSpec);
  const options = { ariaLabel: 'Handoff notes', placeholder: 'Add your handoff notes…' };
  const storageKey = 'fountainjs-svelte-handoff-v1';
  let shift = $state('');
  let baseline = null;
  let warning = $state('');
  let status = $state('');
  let host;

  function parseHandoff(raw) {
    const saved = JSON.parse(raw);
    if (typeof saved?.shift !== 'string' || saved.notes?.type !== 'doc'
      || Object.keys(saved).some(key => key !== 'shift' && key !== 'notes')) throw Error('Invalid handoff');
    return saved;
  }

  function openHandoff() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === null) return undefined;
      const saved = parseHandoff(raw);
      const document = schema.nodeFromJSON(saved.notes);
      shift = saved.shift;
      baseline = raw;
      status = 'Opened your saved handoff.';
      return document.toJSON();
    } catch {
      warning = 'The saved handoff could not be opened. Saving is disabled to protect the original. Download your draft before reloading.';
      return undefined;
    }
  }

  const editor = createFountain(() => ({
    schema: schemaSpec,
    plugins: [createHistoryPlugin()],
    content: openHandoff(),
    onUpdate: (_state, transaction) => {
      if (transaction.docChanged) status = '';
    },
  }));
  const snapshot = fountainState(editor);
  const notes = $derived($snapshot?.doc.toJSON());

  function saveHandoff(event) {
    event.preventDefault();
    if (warning) return;
    try {
      const data = new FormData(event.currentTarget);
      const document = schema.nodeFromJSON(JSON.parse(data.get('notes')));
      const next = JSON.stringify({ shift: data.get('shift'), notes: document.toJSON() });
      if (localStorage.getItem(storageKey) !== baseline) {
        warning = 'The saved handoff changed in another tab or was removed. Download your draft before reloading.';
        return;
      }
      localStorage.setItem(storageKey, next);
      baseline = next;
      status = 'Handoff saved in this browser.';
    } catch {
      status = 'Could not save in this browser. Your edits are still open.';
    }
  }

  async function openDraft(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    input.disabled = true;
    try {
      const draft = parseHandoff(await file.text());
      const current = $editor.state.schema;
      const next = EditorState.create({ schema: current, doc: current.nodeFromJSON(draft.notes) });
      if (!window.confirm('Replace the current form with this draft? Unsaved edits will be lost. Saved browser data will stay unchanged.')) return;
      const transaction = $editor.createTransaction().replaceDocument(next.doc)
        .setSelection(next.selection).setStoredMarks(next.storedMarks)
        .setMeta('content$replace', true).setMeta('addToHistory', false).setMeta('history$reset', true);
      if (!$editor.dispatch(transaction)) throw Error('Rejected draft');
      shift = draft.shift;
      status = 'Draft opened. Saved browser data is unchanged.';
    } catch {
      status = 'Could not open this draft. Choose a JSON file from this starter.';
    } finally {
      input.disabled = false;
    }
  }

  function downloadDraft() {
    const json = JSON.stringify({ shift, notes: $editor.getJSON() }, null, 2);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.download = 'handoff-draft.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function keepSelection(event) { event.preventDefault(); }

  function run(command) {
    if (!$editor) return;
    command($editor);
    host.querySelector('[contenteditable="true"]')?.focus();
  }
</script>

<main>
  <h1>Shift handoff</h1>
  <form onsubmit={saveHandoff}>
    <label>Shift <input name="shift" bind:value={shift} required oninput={() => { status = ''; }}></label>
    <section aria-labelledby="notes-label">
      <h2 id="notes-label">Handoff notes</h2>
      <div role="group" aria-label="Notes formatting">
        <button type="button" disabled={!$snapshot || !canUndo($editor)}
          onmousedown={keepSelection} onclick={() => run(undo)}>Undo</button>
        <button type="button" disabled={!$snapshot || !canRedo($editor)}
          onmousedown={keepSelection} onclick={() => run(redo)}>Redo</button>
        <button type="button" disabled={!$editor} aria-pressed={$snapshot ? isMarkActive($editor, 'strong') : false}
          onmousedown={keepSelection} onclick={() => run(editor => toggleMark(editor, 'strong'))}>Bold</button>
      </div>
      <div bind:this={host} use:fountainEditor={{ editor: $editor, options }}></div>
    </section>
    <input type="hidden" name="notes" value={notes ? JSON.stringify(notes) : ''}>
    <button type="submit" disabled={!notes || !!warning}>Save handoff</button>
    <button type="button" disabled={!notes} onclick={downloadDraft}>Download draft JSON</button>
  </form>
  <label>Open draft JSON <input type="file" accept=".json,application/json" onchange={openDraft}></label>
  {#if warning}<p role="alert">{warning}</p>{/if}
  <p role="status">{status}</p>
  <details>
    <summary>Document JSON</summary>
    <pre>{JSON.stringify(notes, null, 2)}</pre>
  </details>
</main>

<style>
  :global(body) { margin: 0; color: #202921; background: #f6f7f3; font: 1rem/1.5 system-ui, sans-serif; }
  main { max-width: 42rem; margin: 3rem auto; padding: 0 1rem; }
  h1 { margin: 0 0 1.5rem; }
  h2 { font-size: 1rem; margin: 0 0 .5rem; }
  label, input { display: block; }
  input, button { font: inherit; }
  input { box-sizing: border-box; width: 100%; padding: .5rem; }
  section { margin: 1rem 0; padding: 1rem; background: white; border: 1px solid #aab6ab; border-radius: .5rem; }
  section :global([contenteditable]) { min-height: 7rem; padding: .65rem; }
  [role="group"] { display: flex; flex-wrap: wrap; gap: .5rem; }
  button { min-height: 44px; padding: .35rem .8rem; cursor: pointer; }
  button:disabled { cursor: default; }
  button[aria-pressed="true"] { color: white; background: #245643; }
  button[type=submit] { color: white; background: #245643; border: 1px solid #245643; border-radius: .3rem; }
  pre { overflow: auto; max-height: 18rem; }
</style>
