import { expect, it, vi } from 'vitest';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { clipboardAction } from '../integrations/directus/clipboard.js';

function field(readText: () => Promise<string>) {
  const state = { doc: {}, selection: { eq: (selection: unknown) => selection === state.selection } };
  const editor = { editable: true, state, isDestroyed: false };
  const doc = { activeElement: {}, execCommand: vi.fn(() => false), defaultView: {
    navigator: { platform: 'Win32', clipboard: { readText } },
    DataTransfer: class {
      data = new Map<string, string>();
      get types() { return [...this.data.keys()]; }
      setData(type: string, value: string) { this.data.set(type, value); }
    },
  } };
  const surface = { ownerDocument: doc, contains: () => true, isConnected: true, dispatchEvent: vi.fn() };
  return { doc, editor, surface };
}

it('leaves the field intact if the browser refuses a toolbar cut', async () => {
  const { doc, editor, surface } = field(async () => '');
  const original = editor.state;
  expect(await clipboardAction('cut', editor, surface)).toContain('Ctrl+X');
  expect(doc.execCommand).toHaveBeenCalledExactlyOnceWith('cut');
  expect(editor.state).toBe(original);
  expect(surface.dispatchEvent).not.toHaveBeenCalled();
});

it('does not deliver a delayed paste after an edit changes its destination', async () => {
  let resolve!: (text: string) => void;
  const { editor, surface } = field(() => new Promise<string>(done => { resolve = done; }));
  const pending = clipboardAction('paste', editor, surface);
  editor.state = { ...editor.state, doc: {} };
  resolve('Clipboard contents');
  expect(await pending).toContain('position changed');
  expect(surface.dispatchEvent).not.toHaveBeenCalled();
});
