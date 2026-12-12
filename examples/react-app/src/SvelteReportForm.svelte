<script lang="ts">
  import { canRedo, canUndo, isMarkActive, Plugin, redo, StarterKit, toggleMark, undo, type Editor, type NodeJSON } from 'fountainjs-editor';
  import { fountainDocumentField, fountainState } from 'fountainjs-editor/svelte';
  import { writable } from 'svelte/store';

  const initial: NodeJSON = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Availability review', marks: [{ type: 'strong' }] },
    { type: 'text', text: ' is ready.' },
  ] }] };
  const editor = writable<Editor | null>(null);
  const snapshot = fountainState(editor);
  const config = { schema: StarterKit.schema, plugins: [...StarterKit.plugins, new Plugin({ props: {
    onCreate: editor.set,
    onDestroy: () => editor.set(null),
  } })] };
  const options = { ariaLabel: 'Handoff notes' };
  let notes = $state.raw<NodeJSON>(initial);
  let mode = $state<'edit' | 'read' | 'disabled'>('edit');
  let session = $state(0);
  let touched = $state(false);
  let submitted = $state<{ ticket: FormDataEntryValue | null; notes?: NodeJSON }>();
  let controls = $derived.by(() => {
    const current = $editor;
    if (!$snapshot || !current || mode !== 'edit') {
      return { undo: false, redo: false, bold: false, editable: false };
    }
    return { undo: canUndo(current), redo: canRedo(current), bold: isMarkActive(current, 'strong'), editable: true };
  });

  function run(command: (current: Editor) => boolean) {
    if ($editor?.editable && mode === 'edit') command($editor);
  }
  function keepSelection(event: MouseEvent) { event.preventDefault(); }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const value = data.get('notes');
    submitted = { ticket: data.get('ticket'), ...(typeof value === 'string' ? { notes: JSON.parse(value) } : {}) };
  }

  function reset() {
    session++;
    notes = initial;
    mode = 'edit';
    touched = false;
    submitted = undefined;
  }
</script>

<details class="svelte-report-form">
  <summary>Use the editor in a form</summary>
  <form aria-label="Report handoff" onsubmit={submit} onreset={reset}>
    <div class="demo-controls">
      <label>Ticket <input name="ticket" value="OPS-42" required /></label>
      <label>Notes mode <select bind:value={mode}>
        <option value="edit">Editable</option>
        <option value="read">Read only</option>
        <option value="disabled">Disabled</option>
      </select></label>
    </div>
    <div class="demo-controls" role="group" aria-label="Notes formatting">
      <button type="button" disabled={!controls.undo} onmousedown={keepSelection} onclick={() => run(undo)}>Undo</button>
      <button type="button" disabled={!controls.redo} onmousedown={keepSelection} onclick={() => run(redo)}>Redo</button>
      <button type="button" disabled={!controls.editable} aria-pressed={controls.bold}
        onmousedown={keepSelection} onclick={() => run(current => toggleMark(current, 'strong'))}>Bold</button>
    </div>
    {#key session}
      <div class="bare-editor" use:fountainDocumentField={{ config, options, value: notes,
        onChange: value => { notes = value; }, onBlur: () => { touched = true; },
        disabled: mode === 'disabled', readOnly: mode === 'read',
      }}></div>
    {/key}
    <input type="hidden" name="notes" value={JSON.stringify(notes)} disabled={mode === 'disabled'} />
    <div class="demo-controls">
      <button type="submit">Preview submission</button>
      <button type="reset">Reset form</button>
      {#if touched}<span role="status">Notes field visited</span>{/if}
    </div>
    {#if submitted}
      <section aria-label="Submitted form data">
        <h3>Submitted form data</h3>
        <pre><code>{JSON.stringify(submitted, null, 2)}</code></pre>
      </section>
    {/if}
  </form>
</details>
