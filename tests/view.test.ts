// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import {
  CoreExtension,
  CoreSchemaSpec,
  COLLABORATION_REMOTE_META,
  StarterKit,
  EditorView,
  HTMLExporter,
  Selection as EditorSelection,
  NodeSelection,
  Plugin,
  PluginKey,
  Decoration,
  DecorationSet,
  closeHistory,
  composeExtensions,
  createHistoryPlugin,
  createEditor,
  defineExtension,
  insertImageFile,
  insertText,
  registerFountainElement,
  redo,
  selectNode,
  selectText,
  setNodeAttributes,
  undo,
} from '../src';
import { reconcileDocument, renderDocument } from '../src/view/dom-renderer';

describe('EditorView', () => {
  it('mounts single runs with the same paths, custom markup and styles as decorated traversal', () => {
    const editor = createEditor({
      schema: { ...CoreSchemaSpec, nodes: { ...CoreSchemaSpec.nodes, paragraph: {
        ...CoreSchemaSpec.nodes.paragraph,
        toDOM: (node, context) => context?.path[0] === 0
          ? ['section', ['i', 'Prefix'], 0]
          : CoreSchemaSpec.nodes.paragraph.toDOM!(node, context),
      } } },
      content: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: '<&> 🌱' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'plain' }] },
        { type: 'paragraph', attrs: { layout: { unit: 'pt', spacingAfter: 12 } },
          content: [{ type: 'text', text: 'spaced' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'marked', marks: [{ type: 'strong' }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: '' }] },
      ] },
    });
    const root = document.createElement('div'), control = document.createElement('div');
    renderDocument(root, editor.state.doc);
    renderDocument(control, editor.state.doc, { decorations: DecorationSet.empty });
    expect(root.isEqualNode(control)).toBe(true);
    expect(root.querySelector('section i + span')?.textContent).toBe('<&> 🌱');
    expect(root.querySelector('[data-fountain-text-path="1.0"]')?.textContent).toBe('plain');
    expect(root.querySelector('strong')?.textContent).toBe('marked');
    editor.destroy();
  });

  it('updates only affected inline highlights and matches a fresh render after edits and widget transitions', () => {
    let ranges: Decoration[] = [];
    const plugin = new Plugin({ props: { decorations: state => DecorationSet.create(state.doc, ranges) } });
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [plugin], content: { type: 'doc',
      content: ['alpha', 'bravo', 'third', 'delta', 'final'].map(text => ({
        type: 'paragraph', content: [{ type: 'text', text }],
      })),
    } });
    const view = new EditorView(document.createElement('div'), editor);
    const control = document.createElement('div');
    const check = () => {
      renderDocument(control, editor.state.doc, { decorations: DecorationSet.create(editor.state.doc, ranges) });
      expect(view.dom.innerHTML).toBe(control.innerHTML);
    };
    function paint(...next: Decoration[]) {
      ranges = next;
      editor.dispatch(editor.createTransaction().setMeta('force', true));
      check();
    }
    const highlight = (from: number, to: number) => Decoration.inline(from, to, { class: 'peer' });
    try {
      const first = view.dom.children[0], last = view.dom.children[4];
      paint(highlight(8, 11), highlight(22, 25));
      const stable = view.dom.children[3];
      paint(highlight(15, 18), highlight(22, 25));
      expect(view.dom.children[0]).toBe(first);
      expect(view.dom.children[3]).toBe(stable);
      expect(view.dom.children[4]).toBe(last);
      paint(highlight(2, 17), highlight(10, 12), highlight(16, 24));
      editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'longer prefix'));
      check();
      expect(view.dom.children[4]).toBe(last);
      paint();
      paint(Decoration.widget(0, () => document.createElement('hr')));
      paint(highlight(1, 5));
      const text = view.dom.children[4].querySelector('[data-fountain-text-path]')!.firstChild!;
      text.nodeValue = 'native mutation';
      paint(highlight(2, 4));
      view.dom.children[4].append('unexpected');
      paint(highlight(2, 6));
      paint();
    } finally { view.destroy(); editor.destroy(); }
  });

  it('renders identical marks, links, paths and empty caret runs with absent and empty decorations', () => {
    const link = { type: 'link', attrs: { href: '/chapter' } };
    const editor = createEditor({ schema: CoreSchemaSpec, content: { type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: 'Read ' },
        { type: 'text', text: 'the ', marks: [link] },
        { type: 'text', text: 'chapter', marks: [link, { type: 'strong' }] },
        { type: 'text', text: ' <&> ' },
      ] },
      { type: 'paragraph', content: [{ type: 'text', text: '', marks: [{ type: 'em' }] }] },
    ] } });
    const root = document.createElement('div'), control = document.createElement('div');
    renderDocument(root, editor.state.doc);
    renderDocument(control, editor.state.doc, { decorations: DecorationSet.empty });
    expect(root.isEqualNode(control)).toBe(true);
    expect(root.querySelector('a')?.textContent).toBe('the chapter');
    expect(root.querySelector('strong')?.textContent).toBe('chapter');
    expect(root.querySelector('p')?.textContent).toBe('Read the chapter <&> ');
    expect(root.querySelector('em')).not.toBeNull();
    editor.destroy();
  });

  describe('Shift+Enter browser intent', () => {
    function setup(type = 'paragraph', plugins: Plugin[] = [], editable = true) {
      document.getSelection()?.removeAllRanges();
      const editor = createEditor({ schema: CoreSchemaSpec, plugins: [createHistoryPlugin(), ...plugins], editable,
        content: { type: 'doc', content: [{ type, content: [
          { type: 'text', text: 'After', ...(type === 'paragraph' ? { marks: [{ type: 'strong' }] } : {}) },
        ] }] },
      });
      const mount = document.createElement('div');
      document.body.appendChild(mount);
      const view = new EditorView(mount, editor);
      const key = (options: KeyboardEventInit = {}) => view.dom.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, key: 'Enter', shiftKey: true, ...options,
      }));
      const input = (inputType = 'insertParagraph', options: InputEventInit = {}) => view.dom.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, cancelable: true, inputType, ...options,
      }));
      const destroy = () => { view.destroy(); mount.remove(); document.getSelection()?.removeAllRanges(); };
      return { editor, view, key, input, destroy };
    }

    it.each(['insertParagraph', 'insertLineBreak'])('normalizes Shift+Enter %s once with marks and undo/redo', inputType => {
      const { editor, key, input, destroy } = setup();
      const original = editor.getJSON();
      expect(key()).toBe(true); // beforeinput remains available to extensions.
      expect(input(inputType)).toBe(false);
      expect(editor.state.doc.childCount).toBe(1);
      const paragraph = editor.state.doc.child(0);
      expect(paragraph.child(0).type.name).toBe('hard_break');
      expect(paragraph.child(0).marks.map(mark => mark.type.name)).toEqual(['strong']);
      expect(paragraph.child(1).text).toBe('After');
      const changed = editor.getJSON();
      expect(undo(editor)).toBe(true);
      expect(editor.getJSON()).toEqual(original);
      expect(redo(editor)).toBe(true);
      expect(editor.getJSON()).toEqual(changed);
      input('insertParagraph');
      expect(editor.state.doc.childCount).toBe(2);
      destroy();
    });

    it.each(['insertParagraph', 'insertLineBreak'])('keeps Shift+Enter %s literal inside code', inputType => {
      const { editor, key, input, destroy } = setup('code_block');
      key(); input(inputType);
      expect(editor.state.doc.childCount).toBe(1);
      expect(editor.state.doc.child(0).textContent).toBe('\nAfter');
      expect(editor.state.doc.child(0).content.every(node => node.isText)).toBe(true);
      destroy();
    });

    it.each(['keydown', 'beforeinput'])('preserves %s plugin precedence without leaking intent', intercepted => {
      const calls: string[] = [];
      let intercept = true;
      const plugin = new Plugin({ props: {
        handleKeyDown: () => { calls.push('keydown'); return intercept && intercepted === 'keydown'; },
        handleBeforeInput: () => { calls.push('beforeinput'); return intercept && intercepted === 'beforeinput'; },
      } });
      const { editor, view, key, input, destroy } = setup('paragraph', [plugin]);
      const original = editor.getJSON();
      key();
      if (intercepted === 'beforeinput') input();
      view.dom.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
      expect(editor.getJSON()).toEqual(original);
      expect(calls).toEqual(intercepted === 'keydown' ? ['keydown'] : ['keydown', 'beforeinput']);
      intercept = false;
      input();
      expect(editor.state.doc.childCount).toBe(2);
      destroy();
    });

    it.each(['keyup', 'blur', 'other-input'])('clears pending Shift+Enter on %s', cleared => {
      const { editor, view, key, input, destroy } = setup();
      key();
      if (cleared === 'other-input') input('insertText', { data: 'X' });
      else view.dom.dispatchEvent(cleared === 'keyup'
        ? new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' })
        : new FocusEvent('blur'));
      input();
      expect(editor.state.doc.childCount).toBe(2);
      expect(editor.state.doc.content.flatMap(node => node.content).some(node => node.type.name === 'hard_break')).toBe(false);
      destroy();
    });

    it('leaves ordinary Enter as a paragraph split', () => {
      const { editor, key, input, destroy } = setup();
      key({ shiftKey: false }); input();
      expect(editor.state.doc.childCount).toBe(2);
      destroy();
    });

    it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])('does not reinterpret modified Enter (%j)', modifier => {
      const { editor, key, input, destroy } = setup();
      key(modifier); input();
      expect(editor.state.doc.childCount).toBe(2);
      destroy();
    });

    it.each(['keyboard-flag', 'composition-session'])('does not reinterpret an IME Enter (%s)', mode => {
      const { editor, view, key, input, destroy } = setup();
      const original = editor.getJSON();
      if (mode === 'composition-session') view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      key({ isComposing: mode === 'keyboard-flag' });
      input('insertParagraph', { isComposing: true });
      expect(editor.getJSON()).toEqual(original);
      destroy();
    });

    it('does not modify a read-only document', () => {
      const { editor, key, input, destroy } = setup('paragraph', [], false);
      const original = editor.getJSON();
      key(); input();
      expect(editor.getJSON()).toEqual(original);
      destroy();
    });
  });

  it('renders an accessible editor and handles beforeinput', () => {
    const editor = createEditor({ schema: CoreSchemaSpec });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor, { ariaLabel: 'Story editor', placeholder: 'Begin…' });
    expect(view.dom.getAttribute('role')).toBe('textbox');
    expect(view.dom.getAttribute('aria-label')).toBe('Story editor');
    expect(view.dom.dataset.placeholder).toBe('Begin…');

    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'Hello' }));
    expect(editor.getText()).toBe('Hello');
    expect(view.dom.textContent).toBe('Hello');
    view.destroy();
    expect(mount.childElementCount).toBe(0);
  });

  it('renders only semantically necessary empty-text caret placeholders', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [
            { type: 'text', text: '' },
            { type: 'text', text: '' },
            { type: 'text', text: 'Visible' },
          ] },
          { type: 'paragraph', content: [{ type: 'text', text: '' }, { type: 'text', text: '' }] },
          { type: 'paragraph', content: [
            { type: 'text', text: 'Break' },
            { type: 'hard_break' },
            { type: 'text', text: '' },
          ] },
        ],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const paragraphs = view.dom.querySelectorAll(':scope > p');
    expect(paragraphs[0]?.querySelectorAll('[data-fountain-caret-placeholder]')).toHaveLength(0);
    expect(paragraphs[1]?.querySelectorAll('[data-fountain-caret-placeholder]')).toHaveLength(1);
    expect(paragraphs[2]?.querySelectorAll('[data-fountain-caret-placeholder]')).toHaveLength(1);
    view.destroy();
  });

  it('reconciles a small edit without replacing unrelated block DOM', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: Array.from({ length: 100 }, (_, index) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: `Line ${index}` }],
        })),
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const before = [...view.dom.children];

    expect(editor.dispatch(editor.state.createTransaction().insertText([50, 0], 7, '!'))).toBe(true);
    const after = [...view.dom.children];
    expect(after[0]).toBe(before[0]);
    expect(after[49]).toBe(before[49]);
    expect(after[50]).not.toBe(before[50]);
    expect(after[51]).toBe(before[51]);
    expect(after[99]).toBe(before[99]);
    expect(after[50]?.textContent).toBe('Line 50!');
    view.destroy();
  });

  it('maps a reused identity even when only one top-level position changes', () => {
    const editor = createEditor({ schema: CoreSchemaSpec, content: {
      type: 'doc', content: ['First', 'Second', 'Third'].map(text => ({
        type: 'paragraph', content: [{ type: 'text', text }],
      })),
    } });
    const { schema, doc } = editor.state;
    const root = document.createElement('div');
    const previous = renderDocument(root, doc);
    const result = reconcileDocument(root, schema.node('doc', {}, [doc.child(1), doc.child(1), doc.child(2)]), previous);
    expect(result[0].dom).toBe(previous[1].dom);
    expect(result[1].dom).not.toBe(previous[1].dom);
    expect(result[2].dom).toBe(previous[2].dom);
    expect([...root.children].map(element => element.getAttribute('data-fountain-path'))).toEqual(['0', '1', '2']);
    expect([...root.children].map(element => element.textContent)).toEqual(['Second', 'Second', 'Third']);
    editor.destroy();
  });

  it.each(['paragraph', 'heading', 'code_block'])('renders and fills a childless %s without altering its type or attributes', type => {
    const editor = createEditor({ schema: CoreSchemaSpec, content: {
      type: 'doc', content: [{ type, attrs: type === 'heading' ? { level: 3, align: 'center' } : type === 'code_block' ? { language: 'typescript', lineNumbers: false } : { align: 'right' } }],
    } });
    const original = editor.getJSON();
    const originalAttrs = editor.state.doc.child(0).attrs;
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const block = view.dom.querySelector<HTMLElement>('[data-fountain-empty-text-block]')!;
    expect(block).not.toBeNull();
    expect(block.querySelector('[data-fountain-caret-placeholder]')).not.toBeNull();
    expect(editor.getJSON()).toEqual(original);
    block.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'Filled' }));
    expect(editor.state.doc.child(0).type.name).toBe(type);
    expect(editor.state.doc.child(0).attrs).toEqual(originalAttrs);
    expect(editor.state.doc.child(0).textContent).toBe('Filled');
    expect(view.dom.querySelector('[data-fountain-empty-text-block]')).toBeNull();
    view.destroy();
    mount.remove();
  });

  it('captures a keyboard-positioned caret in a childless block rather than typing in the previous text', () => {
    const editor = createEditor({ schema: CoreSchemaSpec, content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
      { type: 'heading', attrs: { level: 2 } },
    ] } });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const block = view.dom.querySelector('h2')!;
    const range = document.createRange();
    range.setStart(block, 0);
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'Heading' }));
    expect(editor.state.doc.child(0).textContent).toBe('Before');
    expect(editor.state.doc.child(1).type.name).toBe('heading');
    expect(editor.state.doc.child(1).textContent).toBe('Heading');
    view.destroy();
    mount.remove();
  });

  it.each(['paragraph', 'heading', 'code_block'])('clicks into a replaced childless %s instead of leaving typing at a gap', type => {
    const editor = createEditor({ schema: CoreSchemaSpec, content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Previous document' }] },
    ] } });
    const mount = document.createElement('div'); document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const replacement = editor.state.schema.nodeFromJSON({ type: 'doc', content: [{ type }] });
    editor.dispatch(editor.createTransaction().replaceDocument(replacement));
    const block = view.dom.querySelector<HTMLElement>('[data-fountain-empty-text-block]')!;
    block.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).nodePath).toEqual([0]);
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'Filled' }));
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.child(0).type.name).toBe(type);
    expect(editor.state.doc.child(0).textContent).toBe('Filled');
    view.destroy(); mount.remove();
  });

  it('preserves and rebases unchanged block DOM across leading insertion and deletion', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: Array.from({ length: 100 }, (_, index) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: `Line ${index}` }],
        })),
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const original = [...view.dom.children];
    const leading = editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Before')]);

    expect(editor.dispatch(editor.state.createTransaction().replace(0, 0, [leading]))).toBe(true);
    const inserted = [...view.dom.children];
    expect(inserted).toHaveLength(101);
    expect(inserted[0]).not.toBe(original[0]);
    original.forEach((block, index) => expect(inserted[index + 1]).toBe(block));
    expect(inserted[100]?.getAttribute('data-fountain-path')).toBe('100');
    expect(inserted[100]?.querySelector('[data-fountain-text-path]')?.getAttribute('data-fountain-text-path')).toBe('100.0');

    expect(editor.dispatch(editor.state.createTransaction().replace(0, 1))).toBe(true);
    const restored = [...view.dom.children];
    expect(restored).toHaveLength(100);
    original.forEach((block, index) => expect(restored[index]).toBe(block));
    expect(restored[99]?.getAttribute('data-fountain-path')).toBe('99');
    expect(restored[99]?.querySelector('[data-fountain-text-path]')?.getAttribute('data-fountain-text-path')).toBe('99.0');
    view.destroy();
  });

  it('adds focus to atomic chains while keeping capability checks side-effect free', () => {
    const updates: string[] = [];
    const editor = createEditor({
      schema: StarterKit.schema,
      plugins: StarterKit.plugins,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] },
        ],
      },
      onUpdate: (state) => updates.push(state.doc.textContent),
    });
    const initialSelection = editor.state.selection;
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const commands = view.commandManager(StarterKit.commands);

    expect(commands.can().focus('end')).toBe(true);
    expect(editor.state.selection.eq(initialSelection)).toBe(true);
    expect(document.activeElement).not.toBe(view.dom);

    expect(commands.chain().focus('end').insertText('!').run()).toBe(true);
    expect(editor.getText()).toBe('First\nSecond!');
    expect(document.activeElement).toBe(view.dom);
    expect(updates).toEqual(['FirstSecond!']);
    view.destroy();
  });

  it.each([false, true])('does not let an unfocused editor update steal another editor DOM selection (remote: %s)', async remote => {
    const content = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared' }] }],
    } as const;
    const first = createEditor({ schema: CoreSchemaSpec, content });
    const second = createEditor({ schema: CoreSchemaSpec, content });
    const firstMount = document.createElement('div');
    const secondMount = document.createElement('div');
    document.body.append(firstMount, secondMount);
    const firstView = new EditorView(firstMount, first);
    const secondView = new EditorView(secondMount, second);

    firstView.focus('end');
    expect(document.activeElement).toBe(firstView.dom);
    expect(firstView.dom.contains(document.getSelection()?.anchorNode ?? null)).toBe(true);

    second.dispatch(second.state.createTransaction()
      .insertText([0, 0], 0, 'Remote ')
      .setSelection(EditorSelection.cursor([0, 0], 7))
      .setMeta(COLLABORATION_REMOTE_META, remote));
    await Promise.resolve();
    expect(document.activeElement).toBe(firstView.dom);
    expect(firstView.dom.contains(document.getSelection()?.anchorNode ?? null)).toBe(true);

    firstView.dom.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertText', data: '!',
    }));
    expect(first.getText()).toBe('Shared!');
    secondView.focus();
    expect(document.activeElement).toBe(secondView.dom);
    expect(secondView.dom.contains(document.getSelection()?.anchorNode ?? null)).toBe(true);
    expect(document.getSelection()?.anchorOffset).toBe(7);

    firstView.destroy();
    secondView.destroy();
  });

  it('captures and replaces a selection across differently marked text fragments', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [
            { type: 'text', text: 'A ' },
            { type: 'text', text: 'rough', marks: [{ type: 'strong' }] },
            { type: 'text', text: ' draft' },
          ],
        }],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const wrappers = view.dom.querySelectorAll<HTMLElement>('[data-fountain-text-path]');
    const start = wrappers[0]?.firstChild;
    const end = wrappers[2]?.firstChild;
    expect(start).toBeTruthy();
    expect(end).toBeTruthy();
    const range = document.createRange();
    range.setStart(start as Node, 2);
    range.setEnd(end as Node, 6);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);

    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'clean' }));

    expect(editor.getText()).toBe('A clean');
    // The DOM start is the end of "A ", but the first selected character
    // belongs to the strong run. Preserve that formatting, not the preceding
    // unselected run's marks or its old merged-leaf cursor representation.
    expect(editor.state.selection.path).toEqual([0, 1]);
    expect(editor.state.selection.from).toBe(5);
    expect(editor.state.doc.child(0).child(1).marks.map(mark => mark.type.name)).toEqual(['strong']);
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'er' }));
    expect(editor.getText()).toBe('A cleaner');
    expect(editor.state.doc.child(0).child(1).textContent).toBe('cleaner');
    expect(editor.state.doc.child(0).child(1).marks.map(mark => mark.type.name)).toEqual(['strong']);
    view.destroy();
  });

  it('captures and replaces a DOM selection across paragraphs', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'First paragraph' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Second paragraph' }] },
        ],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const wrappers = view.dom.querySelectorAll<HTMLElement>('[data-fountain-text-path]');
    const range = document.createRange();
    range.setStart(wrappers[0]?.firstChild as Node, 6);
    range.setEnd(wrappers[1]?.firstChild as Node, 7);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);

    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'joined ' }));

    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.getText()).toBe('First joined paragraph');
    expect(editor.state.selection.eq(EditorSelection.cursor([0, 0], 13))).toBe(true);
    view.destroy();
  });

  it('preserves rich HTML from the clipboard', () => {
    const editor = createEditor({ schema: CoreSchemaSpec });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html' ? '<p><strong>Rich</strong> paste</p>' : 'Rich paste',
    } });
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(HTMLExporter.export(editor.state, { document: false })).toBe('<p><strong>Rich</strong> paste</p>');
    view.destroy();
  });

  it('embeds local images or delegates them to an upload adapter', async () => {
    const embedded = createEditor({ schema: CoreSchemaSpec });
    const file = new File(['image bytes'], 'launch.png', { type: 'image/png' });
    expect(await insertImageFile(embedded, file)).toBe(true);
    expect(embedded.state.doc.child(1).attrs.src).toMatch(/^data:image\/png;base64,/);
    expect(embedded.state.doc.child(1).attrs.alt).toBe('launch');

    const uploaded = createEditor({ schema: CoreSchemaSpec });
    expect(await insertImageFile(uploaded, file, { upload: async () => ({
      src: 'https://cdn.example.com/launch.png',
      alt: 'Uploaded launch',
      caption: 'A real storage adapter response',
    }) })).toBe(true);
    expect(uploaded.state.doc.child(1).attrs).toMatchObject({
      src: 'https://cdn.example.com/launch.png',
      alt: 'Uploaded launch',
      caption: 'A real storage adapter response',
    });
  });

  it('renders task controls that update the document model', () => {
    const editor = createEditor({
      schema: CoreSchemaSpec,
      content: {
        type: 'doc',
        content: [{
          type: 'task_list',
          content: [{
            type: 'task_item',
            attrs: { checked: false },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Test the editor' }] }],
          }],
        }],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const checkbox = view.dom.querySelector<HTMLInputElement>('[data-fountain-task-toggle]');
    expect(checkbox?.checked).toBe(false);
    expect(checkbox?.getAttribute('aria-label')).toBe('Test the editor');
    if (checkbox) checkbox.checked = true;
    checkbox?.dispatchEvent(new Event('change', { bubbles: true }));
    expect(editor.state.doc.child(0).child(0).attrs.checked).toBe(true);
    expect(view.dom.querySelector<HTMLInputElement>('[data-fountain-task-toggle]')?.checked).toBe(true);
    view.destroy();
  });

  it.each(['reader', 'filtered editor'])('keeps the task checkbox in sync when an edit is unavailable in the %s', mode => {
    const reader = mode === 'reader';
    const editor = createEditor({
      schema: CoreSchemaSpec,
      editable: !reader,
      plugins: reader ? [] : [new Plugin({ filterTransaction: transaction => !transaction.docChanged })],
      content: { type: 'doc', content: [{ type: 'task_list', content: [
        { type: 'task_item', attrs: { checked: true }, content: [{ type: 'paragraph' }] },
      ] }] },
    });
    const mount = document.body.appendChild(document.createElement('div'));
    const view = new EditorView(mount, editor);
    try {
      const checkbox = view.dom.querySelector<HTMLInputElement>('[data-fountain-task-toggle]')!;
      expect(view.dom.getAttribute('aria-readonly')).toBe(reader ? 'true' : null);
      expect(checkbox.disabled).toBe(reader);
      expect(checkbox.checked).toBe(true);
      checkbox.click();
      expect(checkbox.checked).toBe(true);
      expect(editor.state.doc.child(0).child(0).attrs.checked).toBe(true);
    } finally {
      view.destroy();
      editor.destroy();
      mount.remove();
    }
  });

  it('mounts and cleans up interactive node views supplied by extensions', () => {
    let destroyed = false;
    class PollNodeView {
      dom = document.createElement('section');
      constructor() {
        const button = document.createElement('button');
        button.textContent = 'Vote';
        button.dataset.pollVote = '';
        this.dom.appendChild(button);
      }
      destroy() { destroyed = true; }
    }
    const kit = composeExtensions([CoreExtension, defineExtension({
      name: 'poll',
      nodes: { poll: { group: 'block', atom: true, nodeView: PollNodeView } },
    })]);
    const editor = createEditor({
      schema: kit.schema,
      content: { type: 'doc', content: [{ type: 'poll' }] },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    expect(view.dom.querySelector('[data-poll-vote]')?.textContent).toBe('Vote');
    expect((view.dom.querySelector('[data-fountain-node="poll"]') as HTMLElement | null)?.contentEditable).toBe('false');
    view.destroy();
    expect(destroyed).toBe(true);
  });

  it('updates and remaps NodeViews with selection, event, and mutation contracts', async () => {
    let instances = 0;
    let updates = 0;
    let destroyed = 0;
    let selected = 0;
    let deselected = 0;
    let currentPath: number[] = [];
    let pluginClicks = 0;

    class CounterNodeView {
      dom = document.createElement('section');
      button = document.createElement('button');

      constructor(node: import('../src').Node, _view: unknown, getPath: () => number[]) {
        instances += 1;
        this.dom.dataset.counterView = '';
        this.button.dataset.counterButton = '';
        this.dom.appendChild(this.button);
        this.render(node);
        currentPath = getPath();
        this.button.addEventListener('click', () => { currentPath = getPath(); });
      }

      update(node: import('../src').Node): boolean {
        updates += 1;
        this.render(node);
        return true;
      }

      selectNode(): void {
        selected += 1;
        this.dom.dataset.hookSelected = 'true';
      }

      deselectNode(): void {
        deselected += 1;
        delete this.dom.dataset.hookSelected;
      }

      stopEvent(event: Event): boolean { return this.button.contains(event.target as globalThis.Node); }
      ignoreMutation(mutation: MutationRecord): boolean {
        return mutation.target === this.button || this.button.contains(mutation.target);
      }
      destroy(): void { destroyed += 1; }

      private render(node: import('../src').Node): void {
        this.button.textContent = `Count ${String(node.attrs.count)}`;
      }
    }

    const clickPlugin = new Plugin({ props: {
      handleClick: () => { pluginClicks += 1; return true; },
      handlePointerDown: () => { pluginClicks += 1; return true; },
    } });
    const visualPlugin = new Plugin({
      props: {
        decorations: (state) => state.doc.child(0).type.name === 'counter' && state.doc.child(0).attrs.count === 0
          ? [Decoration.node(0, state.doc.child(0).nodeSize, {
            class: 'counter-pending',
            'data-counter-state': 'pending',
            style: 'outline-color: red',
          }, { key: 'counter-state' })]
          : [],
      },
    });
    const kit = composeExtensions([CoreExtension, defineExtension({
      name: 'counter-node',
      nodes: {
        counter: {
          group: 'block',
          atom: true,
          attrs: { count: { default: 0, validate: (value) => Number.isInteger(value) } },
          nodeView: CounterNodeView,
        },
      },
      plugins: [clickPlugin, visualPlugin],
    })]);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: {
        type: 'doc',
        content: [{ type: 'counter', attrs: { count: 0 } }, { type: 'paragraph', content: [{ type: 'text', text: 'After' }] }],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const original = view.dom.querySelector<HTMLElement>('[data-counter-view]');
    const button = original?.querySelector<HTMLButtonElement>('[data-counter-button]');
    expect(instances).toBe(1);
    expect(original?.classList.contains('counter-pending')).toBe(true);
    expect(original?.dataset.counterState).toBe('pending');

    button?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    button?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(pluginClicks).toBe(0);
    expect(currentPath).toEqual([0]);
    const beforeControlInput = editor.getJSON();
    button?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', shiftKey: true }));
    button?.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertParagraph' }));
    button?.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
    expect(editor.getJSON()).toEqual(beforeControlInput);

    expect(selectNode(editor, [0])).toBe(true);
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    expect(selected).toBe(1);
    expect(original?.dataset.hookSelected).toBe('true');

    expect(setNodeAttributes(editor, [0], { count: 1 })).toBe(true);
    expect(view.dom.querySelector('[data-counter-view]')).toBe(original);
    expect(button?.textContent).toBe('Count 1');
    expect(updates).toBe(1);
    expect(original?.classList.contains('counter-pending')).toBe(false);
    expect(original?.dataset.counterState).toBeUndefined();
    expect(original?.style.outlineColor).toBe('');

    const leading = editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Before')]);
    editor.dispatch(editor.state.createTransaction().replace(0, 0, [leading]));
    expect(view.dom.querySelector('[data-counter-view]')).toBe(original);
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(currentPath).toEqual([1]);

    editor.dispatch(editor.state.createTransaction().replace(0, 1));
    expect(view.dom.querySelector('[data-counter-view]')).toBe(original);
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(currentPath).toEqual([0]);

    expect(selectText(editor, [1, 0], 0)).toBe(true);
    expect(deselected).toBe(1);
    expect(original?.dataset.hookSelected).toBeUndefined();

    if (button) button.dataset.localState = 'kept';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.dom.querySelector('[data-counter-view]')).toBe(original);

    const rogue = document.createElement('span');
    rogue.dataset.rogue = '';
    original?.appendChild(rogue);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.dom.querySelector('[data-rogue]')).toBeNull();
    expect(view.dom.querySelector('[data-counter-view]')).not.toBe(original);
    expect(instances).toBe(2);
    expect(destroyed).toBe(1);

    view.destroy();
    expect(destroyed).toBe(2);
  });

  it('recreates and destroys a NodeView when its update hook declines a changed node', () => {
    let instances = 0;
    let destroyed = 0;
    class StrictNodeView {
      dom = document.createElement('div');
      constructor(node: import('../src').Node) {
        instances += 1;
        this.dom.dataset.strictView = String(node.attrs.version);
      }
      update(): boolean { return false; }
      destroy(): void { destroyed += 1; }
    }
    const kit = composeExtensions([CoreExtension, defineExtension({
      name: 'strict-node',
      nodes: {
        strict: {
          group: 'block', atom: true,
          attrs: { version: { default: 1, validate: (value) => Number.isInteger(value) } },
          nodeView: StrictNodeView,
        },
      },
    })]);
    const editor = createEditor({
      schema: kit.schema,
      content: { type: 'doc', content: [{ type: 'strict', attrs: { version: 1 } }] },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const first = view.dom.querySelector('[data-strict-view]');

    expect(setNodeAttributes(editor, [0], { version: 2 })).toBe(true);
    const second = view.dom.querySelector('[data-strict-view]');
    expect(second).not.toBe(first);
    expect(second?.getAttribute('data-strict-view')).toBe('2');
    expect(instances).toBe(2);
    expect(destroyed).toBe(1);

    view.destroy();
    expect(destroyed).toBe(2);
  });

  it('preserves NodeViews for page-placement mutations but recovers unrelated inline styles', async () => {
    let instances = 0;
    let destroyed = 0;
    class PageNodeView {
      dom = document.createElement('section');
      constructor() {
        instances += 1;
        this.dom.dataset.pageNodeView = '';
      }
      destroy(): void { destroyed += 1; }
    }
    const kit = composeExtensions([CoreExtension, defineExtension({
      name: 'page-node-view',
      nodes: { page_atom: { group: 'block', atom: true, nodeView: PageNodeView } },
    })]);
    const editor = createEditor({
      schema: kit.schema,
      content: { type: 'doc', content: [{ type: 'page_atom' }] },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const original = view.dom.querySelector<HTMLElement>('[data-page-node-view]');
    expect(original).not.toBeNull();

    original?.setAttribute('data-fountain-editable-page', '2');
    original?.style.setProperty('--fountain-editable-page-shift', '20px');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.dom.querySelector('[data-page-node-view]')).toBe(original);
    expect(instances).toBe(1);
    expect(destroyed).toBe(0);

    original?.removeAttribute('data-fountain-editable-page');
    original?.style.removeProperty('--fountain-editable-page-shift');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.dom.querySelector('[data-page-node-view]')).toBe(original);

    if (original) original.style.color = 'red';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.dom.querySelector('[data-page-node-view]')).not.toBe(original);
    expect(instances).toBe(2);
    expect(destroyed).toBe(1);

    view.destroy();
    expect(destroyed).toBe(2);
  });

  it('reuses a NodeView contentDOM while refreshing its model-owned children', () => {
    let updates = 0;
    class CalloutNodeView {
      dom = document.createElement('aside');
      contentDOM = document.createElement('div');
      constructor() {
        this.dom.dataset.calloutView = '';
        this.contentDOM.dataset.calloutContent = '';
        this.dom.appendChild(this.contentDOM);
      }
      update(): boolean { updates += 1; return true; }
      stopEvent(event: Event): boolean { return !this.contentDOM.contains(event.target as globalThis.Node); }
    }
    const kit = composeExtensions([CoreExtension, defineExtension({
      name: 'callout-node',
      nodes: { callout: { group: 'block', content: 'block+', nodeView: CalloutNodeView } },
    })]);
    const editor = createEditor({
      schema: kit.schema,
      content: {
        type: 'doc',
        content: [{ type: 'callout', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inside' }] }] }],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const original = view.dom.querySelector('[data-callout-view]');

    expect(insertText(editor, '!')).toBe(true);
    expect(view.dom.querySelector('[data-callout-view]')).toBe(original);
    expect(view.dom.querySelector('[data-callout-content]')?.textContent).toBe('!Inside');
    expect(view.dom.querySelectorAll('[data-fountain-node="paragraph"]')).toHaveLength(1);
    expect(updates).toBe(1);
    view.destroy();
  });

  it('lets plugins intercept browser input, paste, drop, pointer-down, and click events', () => {
    const calls: string[] = [];
    const plugin = new Plugin({
      props: {
        handleBeforeInput: (editor, event) => {
          calls.push(`beforeinput:${event.inputType}`);
          insertText(editor, 'extension');
          return true;
        },
        handlePaste: () => { calls.push('paste'); return true; },
        handleDrop: () => { calls.push('drop'); return true; },
        handlePointerDown: () => { calls.push('pointerdown'); return true; },
        handleClick: () => { calls.push('click'); return true; },
      },
    });
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [plugin] });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const beforeInput = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'ignored' });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    const pointer = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    view.dom.dispatchEvent(beforeInput);
    view.dom.dispatchEvent(paste);
    view.dom.dispatchEvent(drop);
    view.dom.dispatchEvent(pointer);
    view.dom.dispatchEvent(click);
    expect(editor.getText()).toBe('extension');
    expect(calls).toEqual(['beforeinput:insertText', 'paste', 'drop', 'pointerdown', 'click']);
    expect([beforeInput, paste, drop, pointer, click].every((event) => event.defaultPrevented)).toBe(true);
    view.destroy();
  });

  it('dispatches pointer plugins in order, respects cancellation, and detaches on destruction', () => {
    const calls: string[] = [];
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [
      new Plugin({ props: { handlePointerDown: () => { calls.push('first'); return false; } } }),
      new Plugin({ props: { handlePointerDown: () => { calls.push('second'); return true; } } }),
      new Plugin({ props: { handlePointerDown: () => { calls.push('third'); return true; } } }),
    ] });
    const mount = document.body.appendChild(document.createElement('div'));
    const view = new EditorView(mount, editor);
    try {
      const cancelled = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
      cancelled.preventDefault(); view.dom.dispatchEvent(cancelled);
      expect(calls).toEqual([]);
      const pointer = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
      view.dom.dispatchEvent(pointer);
      expect(pointer.defaultPrevented).toBe(true);
      expect(calls).toEqual(['first', 'second']);
      view.destroy();
      view.dom.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      expect(calls).toEqual(['first', 'second']);
    } finally { view.destroy(); editor.destroy(); mount.remove(); }
  });

  it('renders mapped inline, node, and widget decorations without changing document JSON', () => {
    const decorationKey = new PluginKey<DecorationSet>('decorations');
    const caret = () => {
      const element = document.createElement('span');
      element.textContent = 'Remote';
      element.setAttribute('aria-label', 'Remote collaborator');
      return element;
    };
    const plugin = new Plugin<DecorationSet>({
      key: decorationKey,
      state: {
        init: (_config, state) => DecorationSet.create(state.doc, [
          Decoration.node(0, 12, { class: 'reviewed-block' }, { key: 'reviewed' }),
          Decoration.inline(1, 6, { class: 'search-match' }, { key: 'search' }),
          Decoration.inline(4, 10, { class: 'comment-range' }, { key: 'comment' }),
          Decoration.widget(6, caret, { key: 'remote-caret', side: 1 }),
        ]),
        apply: (transaction, value, _oldState, newState) => value.map(transaction.mapping, newState.doc),
      },
      props: { decorations: (state) => decorationKey.get(state) },
    });
    const editor = createEditor({
      schema: CoreSchemaSpec,
      plugins: [plugin],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alpha Beta' }] }] },
    });
    const before = editor.getJSON();
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    expect(view.dom.querySelector('.reviewed-block')?.textContent).toContain('Alpha');
    expect([...view.dom.querySelectorAll('.search-match')].map((node) => node.textContent)).toEqual(['Alp', 'ha']);
    expect([...view.dom.querySelectorAll('.comment-range')].map((node) => node.textContent)).toEqual(['ha', ' Bet']);
    expect(view.dom.querySelector('[data-fountain-widget="remote-caret"]')?.textContent).toBe('Remote');
    expect(editor.getJSON()).toEqual(before);

    insertText(editor, '!');
    expect([...view.dom.querySelectorAll('.search-match')].map((node) => node.textContent)).toEqual(['Alp', 'ha']);
    expect([...view.dom.querySelectorAll('.comment-range')].map((node) => node.textContent)).toEqual(['ha', ' Bet']);
    expect(view.dom.textContent).toContain('!AlphaRemote Beta');
    expect(editor.getText()).toBe('!Alpha Beta');
    view.destroy();
  });

  it('commits IME composition as one model update', () => {
    const update = vi.fn();
    const editor = createEditor({ schema: CoreSchemaSpec, onUpdate: update });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const text = view.dom.querySelector<HTMLElement>('[data-fountain-text-path]')?.firstChild;
    const range = document.createRange();
    range.setStart(text as Node, 0);
    range.collapse(true);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' }));
    expect(editor.getText()).toBe('東京');
    expect(update).toHaveBeenCalledTimes(1);
    expect(editor.state.selection.eq(EditorSelection.cursor([0, 0], 2))).toBe(true);
    view.destroy();
  });

  it('groups adjacent browser typing and respects explicit and timed history boundaries', () => {
    vi.useFakeTimers();
    try {
      const editor = createEditor({
        schema: CoreSchemaSpec,
        plugins: [createHistoryPlugin({ depth: 10, newGroupDelay: 500 })],
      });
      const mount = document.createElement('div');
      document.body.appendChild(mount);
      const view = new EditorView(mount, editor);
      const type = (value: string) => view.dom.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, cancelable: true, inputType: 'insertText', data: value,
      }));

      type('a');
      vi.advanceTimersByTime(100);
      type('b');
      expect(editor.getText()).toBe('ab');
      expect(undo(editor)).toBe(true);
      expect(editor.getText()).toBe('');
      expect(redo(editor)).toBe(true);
      expect(editor.getText()).toBe('ab');

      closeHistory(editor);
      type('c');
      vi.advanceTimersByTime(501);
      type('d');
      expect(editor.getText()).toBe('abcd');
      expect(undo(editor)).toBe(true);
      expect(editor.getText()).toBe('abc');
      expect(undo(editor)).toBe(true);
      expect(editor.getText()).toBe('ab');
      view.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports both standard redo keyboard chords', () => {
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [createHistoryPlugin()] });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const type = (value: string) => view.dom.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertText', data: value,
    }));
    const key = (value: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, key: value, ctrlKey: true, shiftKey,
      });
      view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    };

    type('A');
    key('z');
    expect(editor.getText()).toBe('');
    key('y');
    expect(editor.getText()).toBe('A');
    key('z');
    key('z', true);
    expect(editor.getText()).toBe('A');
    view.destroy();
  });

  it('keeps a blocked spelling replacement off the caret and exposes the target to input plugins', () => {
    const seen: number[][] = [];
    const editor = createEditor({ schema: CoreSchemaSpec, content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'The grean field' }] },
    ] }, plugins: [new Plugin({ props: {
      handleBeforeInput: ({ state }) => { seen.push([state.selection.from, state.selection.to]); return true; },
    } })] });
    const mount = document.createElement('div');
    document.body.append(mount);
    const view = new EditorView(mount, editor);
    const text = view.dom.querySelector('[data-fountain-text-path]')!.firstChild!;
    const before = editor.state;
    for (const node of [text, document.createTextNode('The grean field')]) {
      const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertReplacementText', data: 'green' });
      Object.defineProperty(event, 'getTargetRanges', { value: () => [
        { startContainer: node, startOffset: 4, endContainer: node, endOffset: 9 },
      ] });
      view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(editor.state).toBe(before);
    }
    expect(seen).toEqual([[4, 9]]);
    view.destroy();
    editor.destroy();
    mount.remove();
  });

  it('accepts composition commit ordering and mobile beforeinput variants exactly once', () => {
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [createHistoryPlugin()] });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' }));
    view.dom.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertFromComposition', data: '東京',
    }));
    expect(editor.getText()).toBe('東京');

    editor.dispatch(editor.state.createTransaction().setSelection(new EditorSelection([0, 0], 0, 2)));
    const replacement = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertReplacementText', data: '京都',
    });
    view.dom.dispatchEvent(replacement);
    expect(replacement.defaultPrevented).toBe(true);
    expect(editor.getText()).toBe('京都');

    const undoEvent = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'historyUndo',
    });
    view.dom.dispatchEvent(undoEvent);
    expect(undoEvent.defaultPrevented).toBe(true);
    expect(editor.getText()).toBe('東京');
    view.destroy();
  });

  it('applies Markdown input rules and restores their literal trigger on Backspace', () => {
    const editor = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: '#' }));
    view.dom.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: ' ' }));
    expect(editor.state.doc.child(0).type.name).toBe('heading');
    expect(editor.getText()).toBe('');

    view.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Backspace' }));
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
    expect(editor.getText()).toBe('# ');
    expect(editor.state.selection.eq(EditorSelection.cursor([0, 0], 2))).toBe(true);
    view.destroy();
  });

  it('uses stored formatting for IME composition', () => {
    const editor = createEditor({ schema: CoreSchemaSpec });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    editor.dispatch(editor.state.createTransaction().setStoredMarks([editor.state.schema.mark('strong')]));
    view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' }));
    expect(editor.state.doc.child(0).child(0).marks[0]?.type.name).toBe('strong');
    view.destroy();
  });

  it('exposes the editor as a framework-neutral custom element', () => {
    registerFountainElement({ tagName: 'test-fountain-editor' });
    const element = document.createElement('test-fountain-editor') as HTMLElement & {
      value: { type: string; content?: unknown[] };
      editor?: ReturnType<typeof createEditor>;
    };
    element.value = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Portable' }] }] };
    let changed = false;
    element.addEventListener('fountain-change', () => { changed = true; });
    document.body.appendChild(element);
    const textbox = element.querySelector<HTMLElement>('[role="textbox"]');
    expect(textbox?.textContent).toBe('Portable');
    textbox?.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: '!' }));
    expect(changed).toBe(true);
    expect(element.editor?.getText()).toContain('!');
    element.remove();
  });
});
