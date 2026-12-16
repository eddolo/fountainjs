/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { get, writable } from 'svelte/store';
import { canUndo, createEditor, insertText, StarterKit, undo, type Editor, type ExternalPasteReport, type NodeJSON } from '../src';
import { fountainDocumentField, fountainEditor, fountainState } from '../src/svelte';

it('subscribes lazily, switches sources and releases listeners after the last store subscriber', () => {
  const first = createEditor({ schema: StarterKit.schema });
  const second = createEditor({ schema: StarterKit.schema });
  const source = writable<Editor | null>(first);
  const subscribe = vi.spyOn(first, 'subscribe');
  const snapshot = fountainState(source);
  expect(subscribe).not.toHaveBeenCalled();
  const values: unknown[] = [];
  const stop = snapshot.subscribe(state => values.push(state));
  const stopOther = snapshot.subscribe(() => undefined);
  expect(subscribe).toHaveBeenCalledTimes(1);
  insertText(first, 'First'); expect(values.at(-1)).toBe(first.state);
  source.set(second); expect(values.at(-1)).toBe(second.state);
  const count = values.length;
  insertText(first, ' detached'); expect(values).toHaveLength(count);
  insertText(second, 'Second'); expect(values.at(-1)).toBe(second.state);
  source.set(null); expect(values.at(-1)).toBeNull();
  source.set(first);
  stop(); stopOther();
  const before = values.length;
  insertText(first, ' unobserved'); expect(values).toHaveLength(before);
  expect(get(snapshot)).toBe(first.state);
  expect(first.isDestroyed || second.isDestroyed).toBe(false);
  first.destroy(); second.destroy();
});

it('retains a view for equivalent action updates, forwards focus/options, and never owns external engines', () => {
  const element = document.createElement('div'); document.body.append(element);
  const first = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins });
  const second = createEditor({ schema: StarterKit.schema, editable: false });
  const options = { ariaLabel: 'Svelte action editor' };
  const action = fountainEditor(element, { editor: first, options });
  const dom = action.view!.dom;
  action.focus('start'); expect(document.activeElement).toBe(dom);
  insertText(first, 'Stored edit');
  action.update({ editor: first, options }); expect(action.view!.dom).toBe(dom);
  action.update({ editor: null }); expect(action.view).toBeNull();
  expect(dom.isConnected).toBe(false);
  action.update({ editor: first, options });
  expect(action.view!.dom.textContent).toBe('Stored edit');
  undo(first); expect(action.view!.dom.textContent).toBe('');
  action.update({ editor: second, options });
  expect(action.view!.dom.contentEditable).toBe('false');
  action.update({ editor: second, options: { ariaLabel: 'Read only report' } });
  expect(action.view!.dom.getAttribute('aria-label')).toBe('Read only report');
  action.destroy(); action.destroy(); action.update({ editor: first });
  expect(action.view).toBeNull(); expect(element.children).toHaveLength(0);
  expect(first.isDestroyed || second.isDestroyed).toBe(false);
  first.destroy(); second.destroy(); element.remove();
});

it('does not mount a destroyed editor and forwards source-aware paste reporting', () => {
  const element = document.createElement('div'); document.body.append(element);
  const editor = createEditor({ schema: StarterKit.schema });
  const reports: ExternalPasteReport[] = [];
  const action = fountainEditor(element, { editor, options: { paste: { onReport: report => reports.push(report) } } });
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: {
    files: [], getData: (type: string) => type === 'text/html' ? '<p>Svelte <strong>paste</strong></p>' : 'Svelte paste',
  } });
  action.view!.dom.dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  expect(editor.state.doc.textContent).toContain('Svelte paste');
  expect(reports).toHaveLength(1);
  action.destroy(); editor.destroy();
  const disposed = fountainEditor(element, { editor });
  expect(disposed.view).toBeNull(); expect(get(fountainState(writable(editor)))).toBeNull();
  disposed.destroy(); element.remove();
});

it.each([false, 0, ''])('rejects malformed document input %j on creation and update without clearing the draft', invalid => {
  const host = document.createElement('div');
  const initial = { config: { schema: StarterKit.schema, plugins: StarterKit.plugins }, value: null, onChange: vi.fn() };
  const malformed = { ...initial, value: invalid as unknown as NodeJSON };
  expect(() => fountainDocumentField(host, malformed)).toThrow('Invalid node JSON');
  const field = fountainDocumentField(host, initial);
  try {
    insertText(field.editor, 'Keep this draft');
    expect(() => field.update(malformed)).toThrow('Invalid node JSON');
    expect(field.editor.getText()).toBe('Keep this draft');
    expect(initial.onChange).toHaveBeenCalledTimes(1);
    expect(undo(field.editor)).toBe(true);
    expect(field.editor.getText()).toBe('');
  } finally { field.destroy(); }
});

it.each(['readOnly', 'disabled'] as const)('keeps %s in force when a simultaneous replacement fails', mode => {
  const host = document.createElement('div');
  const initial = { config: { schema: StarterKit.schema, plugins: StarterKit.plugins }, value: null, onChange: vi.fn() };
  const field = fountainDocumentField(host, initial);
  const dom = host.querySelector<HTMLElement>('[role=textbox]')!;
  try {
    insertText(field.editor, 'Saved notes');
    const broken = { ...initial, value: { type: 'unknown' } };
    expect(() => field.update({ ...broken, [mode]: true })).toThrow();
    expect(field.editor.editable).toBe(false);
    expect(dom.contentEditable).toBe('false');
    expect(dom.getAttribute('aria-readonly')).toBe('true');
    expect(dom.inert).toBe(mode === 'disabled');
    expect(() => field.update(broken)).toThrow();
    expect(insertText(field.editor, 'Unwanted')).toBe(false);
    expect(field.editor.getText()).toBe('Saved notes');
    expect(initial.onChange).toHaveBeenCalledTimes(1);
    field.update(initial);
    expect(field.editor.editable).toBe(true);
    expect(undo(field.editor)).toBe(true);
    expect(dom.textContent).toBe('');
  } finally { field.destroy(); }
});

it('keeps history through value reflection and resets it on external document replacement', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const config = { schema: StarterKit.schema, plugins: StarterKit.plugins };
  const options = { ariaLabel: 'Handoff' };
  const onChange = vi.fn<(value: NodeJSON) => void>();
  const onBlur = vi.fn();
  const initial = { config, options, onChange, onBlur, value: null };
  const field = fountainDocumentField(host, initial);
  const dom = host.querySelector('[role="textbox"]')!;
  insertText(field.editor, 'Report');
  expect(onChange).toHaveBeenCalledTimes(1);
  const value = onChange.mock.calls[0][0];
  field.update({ ...initial, value });
  expect(canUndo(field.editor)).toBe(true);
  field.update({ ...initial, value, readOnly: true });
  expect(host.querySelector('[role="textbox"]')).toBe(dom);
  expect(dom.getAttribute('aria-readonly')).toBe('true');
  expect(insertText(field.editor, ' rewritten')).toBe(false);
  expect(field.editor.state.doc.textContent).toBe('Report');
  dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: dom.firstElementChild }));
  expect(onBlur).not.toHaveBeenCalled();
  dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
  expect(onBlur).toHaveBeenCalledTimes(1);

  const other = field.editor.state.schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Nested edit' }] },
  ] });
  const nested = vi.fn(() => field.editor.dispatch(field.editor.createTransaction().replaceDocument(other)));
  const stop = field.editor.subscribe(() => { stop(); nested(); });
  field.update({ ...initial, disabled: true });
  expect(nested).toHaveReturnedWith(false);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(dom.textContent).toBe('');
  expect(dom.getAttribute('aria-disabled')).toBe('true');
  expect(dom.getAttribute('tabindex')).toBe('-1');
  expect(canUndo(field.editor)).toBe(false);
  field.update(initial);
  expect(dom.hasAttribute('aria-disabled')).toBe(false);
  expect(dom.getAttribute('tabindex')).toBe('0');
  field.destroy(); field.destroy();
  expect(field.editor.isDestroyed).toBe(true);
  expect(host.children).toHaveLength(0);
  host.remove();
});
