<script lang="ts">
  import { StarterKit, type NodeJSON } from 'fountainjs-editor';
  import { fountainDocumentField } from 'fountainjs-editor/svelte';

  const initial: NodeJSON = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Availability review', marks: [{ type: 'strong' }] },
    { type: 'text', text: ' is ready.' },
  ] }] };
  const config = { schema: StarterKit.schema, plugins: StarterKit.plugins };
  const options = { ariaLabel: 'Handoff notes' };
  let notes = $state.raw<NodeJSON>(initial);
  let mode = $state<'edit' | 'read' | 'disabled'>('edit');
  let touched = $state(false);
  let submitted = $state<{ ticket: FormDataEntryValue | null; notes?: NodeJSON }>();

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const value = data.get('notes');
    submitted = { ticket: data.get('ticket'), ...(typeof value === 'string' ? { notes: JSON.parse(value) } : {}) };
  }

  function reset() {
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
    <div class="bare-editor" use:fountainDocumentField={{ config, options, value: notes,
      onChange: value => { notes = value; }, onBlur: () => { touched = true; },
      disabled: mode === 'disabled', readOnly: mode === 'read',
    }}></div>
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
