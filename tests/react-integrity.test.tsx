/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { Selection, createEditor } from '../src/core';
import { CoreExtension, composeExtensions } from '../src/extensions';
import { InvisibleCharacterExtension } from '../src/integrity/dom';
import { FountainIntegrityInspector } from '../src/react/integrity';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('keeps inspection available but discards cleanup when locking or switching documents', () => {
  const kit = composeExtensions([CoreExtension, InvisibleCharacterExtension]);
  function open() {
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A\u200bB' }] }] },
    });
    editor.dispatch(editor.createTransaction().setSelection(new Selection([0, 0], 0, 3)));
    return editor;
  }
  const first = open(), second = open();
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  const button = (name: string) => Array.from(mount.querySelectorAll('button')).find(b => b.textContent === name);
  const preview = () => {
    act(() => mount.querySelector<HTMLInputElement>('input')!.click());
    act(() => button('Preview cleanup')!.click());
    expect(button('Apply reviewed cleanup')?.disabled).toBe(false);
  };
  try {
    act(() => root.render(<FountainIntegrityInspector editor={first} />));
    preview();
    act(() => root.render(<FountainIntegrityInspector editor={second} />));
    expect(button('Apply reviewed cleanup')).toBeUndefined();
    preview();
    act(() => { second.setEditable(false); });
    expect(mount.textContent).toContain('U+200B');
    expect(button('Show invisibles')?.disabled).toBe(false);
    expect(button('Apply reviewed cleanup')).toBeUndefined();
    expect(button('Preview cleanup')).toBeUndefined();
    act(() => { second.setEditable(true); });
    expect(button('Apply reviewed cleanup')).toBeUndefined();
    preview();
    act(() => button('Apply reviewed cleanup')!.click());
    expect(second.state.doc.textContent).toBe('AB');
    expect(first.state.doc.textContent).toBe('A\u200bB');
  } finally {
    act(() => root.unmount());
    mount.remove();
    first.destroy();
    second.destroy();
  }
});
