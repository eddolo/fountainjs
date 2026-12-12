<script>
  import { Schema, createHistoryPlugin, doc, paragraph, text, strong, toggleMark, isMarkActive, canUndo, canRedo, undo, redo } from 'fountainjs-editor';
  import { createFountain, fountainState, fountainEditor } from 'fountainjs-editor/svelte';

  const schemaSpec = { nodes: { doc, paragraph, text }, marks: { strong } };
  const schema = new Schema(schemaSpec);
  const options = { ariaLabel: 'Handoff notes', placeholder: 'Add your handoff notes…' };
  const storageKey = 'fountainjs-svelte-handoff-v1';
  let shift = $state('');
  let status = $state('');
  let host;

  function openHandoff() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === null) return undefined;
      const saved = JSON.parse(raw);
      if (typeof saved.shift !== 'string' || saved.notes?.type !== 'doc') throw new Error('Invalid handoff');
      const document = schema.nodeFromJSON(saved.notes);
      shift = saved.shift;
      status = 'Opened your saved handoff.';
      return document.toJSON();
    } catch {
      status = 'Could not open the saved handoff in this browser.';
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
    try {
      const data = new FormData(event.currentTarget);
      const document = schema.nodeFromJSON(JSON.parse(data.get('notes')));
      localStorage.setItem(storageKey, JSON.stringify({ shift: data.get('shift'), notes: document.toJSON() }));
      status = 'Handoff saved in this browser.';
    } catch {
      status = 'Could not save in this browser. Your edits are still open.';
    }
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
    <button type="submit" disabled={!notes}>Save handoff</button>
  </form>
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
