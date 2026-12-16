/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { Selection, createEditor } from '../src/core';
import { CoreExtension, composeExtensions } from '../src/extensions';
import { InvisibleCharacterExtension } from '../src/integrity/dom';
import { FountainIntegrityInspector } from '../src/react/integrity';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('shows late warnings with original offsets when ordinary spaces fill the list', () => {
  const kit = composeExtensions([CoreExtension, InvisibleCharacterExtension]);
  const text = 'a '.repeat(51) + '🌱\u202e';
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  });
  const mount = document.createElement('div');
  const root = createRoot(mount);
  try {
    editor.dispatch(editor.createTransaction().setSelection(new Selection([0, 0], 0, text.length)));
    act(() => root.render(<FountainIntegrityInspector editor={editor} />));
    expect(mount.textContent).toContain('52 invisible characters found; 1 warning.');
    expect(mount.textContent).toContain('Warnings only');
    expect(mount.querySelectorAll('li')).toHaveLength(1);
    expect(mount.querySelector('li')?.textContent).toContain('U+202E · UTF-16 offset 104');
    expect(editor.state.doc.textContent).toBe(text);
  } finally {
    act(() => root.unmount());
    editor.destroy();
  }
});

it('retires stale previews on selection and document changes, including identical passages', () => {
  const kit = composeExtensions([CoreExtension, InvisibleCharacterExtension]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A\u200bB A\u200bB' }] }] },
  });
  const mount = document.body.appendChild(document.createElement('div'));
  const root = createRoot(mount);
  const button = (name: string) => Array.from(mount.querySelectorAll('button')).find(b => b.textContent === name);
  const select = (start: number, end: number) => act(() => {
    editor.dispatch(editor.createTransaction().setSelection(new Selection([0, 0], start, end)));
  });
  const review = () => {
    const choice = mount.querySelector('input')!;
    expect(choice.checked).toBe(false);
    act(() => choice.click());
    act(() => button('Preview cleanup')!.click());
    expect(button('Apply reviewed cleanup')?.disabled).toBe(false);
  };
  try {
    select(0, 3);
    act(() => root.render(<FountainIntegrityInspector editor={editor} />));
    review();
    act(() => button('Show invisibles')!.click());
    expect(button('Apply reviewed cleanup')?.disabled).toBe(false);
    act(() => button('Hide invisibles')!.click());
    select(4, 7);
    expect(button('Apply reviewed cleanup')).toBeUndefined();
    expect(mount.textContent).not.toContain('ready to review');
    review();
    act(() => { editor.dispatch(editor.createTransaction().replaceText([0, 0], 4, 5, 'C')); });
    expect(button('Apply reviewed cleanup')).toBeUndefined();
    select(5, 6);
    review();
    act(() => button('Apply reviewed cleanup')!.click());
    expect(editor.state.doc.textContent).toBe('A\u200bB CB');
    expect(mount.textContent).toContain('Reviewed cleanup applied.');
    expect(document.activeElement).toBe(button('Show invisibles'));
  } finally {
    act(() => root.unmount());
    mount.remove();
    editor.destroy();
  }
});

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
    expect(document.activeElement).toBe(button('Preview cleanup'));
    expect(first.state.doc.textContent).toBe('A\u200bB');
  } finally {
    act(() => root.unmount());
    mount.remove();
    first.destroy();
    second.destroy();
  }
});
