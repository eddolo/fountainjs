// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { AllSelection, CoreExtension, EditorView, Plugin, RangeSelection, Selection, composeExtensions, createEditor, createHistoryPlugin,
  defineExtension, selectNode, undo, type Editor, type Node, type NodeJSON } from '../src';

const mime = 'application/x-fountainjs+json';
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
function clipboard(type: 'copy' | 'cut' | 'paste', values: Record<string, string> = {}) {
  const data = new Map(Object.entries(values)), event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: (key: string) => data.get(key) ?? '',
    setData: (key: string, value: string) => data.set(key, value) } });
  return { event, data };
}
function mount(plugins: NonNullable<Parameters<typeof createEditor>[0]['plugins']> = [], options: ConstructorParameters<typeof EditorView>[2] = {},
  content: NodeJSON = { type: 'doc', content: [p('Original')] }) {
  const editor = createEditor({ schema: composeExtensions([CoreExtension]).schema, plugins, content });
  const target = document.createElement('div'); document.body.append(target);
  const view = new EditorView(target, editor, options);
  editor.dispatch(editor.createTransaction().setSelection(new AllSelection(editor.state.doc)));
  return { editor, view, cleanup: () => { view.destroy(); editor.destroy(); target.remove(); } };
}

it('keeps whole-table geometry on internal paste and through clipboard HTML without custom data attributes', () => {
  const attrs = { preferredWidth: { unit: 'percent', value: 60 }, placement: 'center' };
  const source = mount([], {}, { type: 'doc', content: [p('Before'), {
    type: 'table', attrs, content: [{ type: 'table_row', content: [
      { type: 'table_cell', content: [p('Term')] }, { type: 'table_cell', content: [p('Meaning')] },
    ] }],
  }, p('After')] });
  try {
    expect(selectNode(source.editor, [1])).toBe(true);
    const copy = clipboard('copy');
    source.view.dom.dispatchEvent(copy.event);
    const html = copy.data.get('text/html')!.replace(/ data-fountain-[\w-]+="[^"]*"/g, '');
    expect(html).not.toContain('data-fountain');
    for (const values of [Object.fromEntries(copy.data), { 'text/html': html }]) {
      const target = mount();
      try {
        target.view.dom.dispatchEvent(clipboard('paste', values).event);
        expect(target.editor.state.doc.childCount).toBe(1);
        expect(target.editor.state.doc.child(0).attrs).toMatchObject(attrs);
        expect(target.editor.state.doc.child(0).textContent).toBe('TermMeaning');
      } finally { target.cleanup(); }
    }
  } finally { source.cleanup(); }
});

it('keeps the level of a complete heading and omits it for a phrase', () => {
  const original = mount([], {}, { type: 'doc', content: [
    { ...p('Stock ingredients'), type: 'heading', attrs: { level: 3 } },
  ] });
  try {
    const copy = (from: number) => {
      original.editor.dispatch(original.editor.createTransaction().setSelection(Selection.range([0, 0], from, [0, 0], 17)));
      const copied = clipboard('copy');
      original.view.dom.dispatchEvent(copied.event);
      return copied.data;
    };
    const phrase = copy(6);
    expect(phrase.get('text/plain')).toBe('ingredients');
    expect(phrase.get('text/html')).not.toContain('<h3');
    expect(JSON.parse(phrase.get(mime)!).document.content).toMatchObject([p('ingredients')]);
    const whole = copy(0);
    expect(whole.get('text/html')).toContain('<h3');
    expect(JSON.parse(whole.get(mime)!).document.content).toMatchObject([{ type: 'heading', attrs: { level: 3 } }]);
  } finally { original.cleanup(); }
});

it('keeps complete blocks and breaks between two clipped text endpoints', () => {
  const original = mount([], {}, { type: 'doc', content: [
    p('before'), { type: 'blockquote', content: [p('skip first'), p('start here')] },
    { type: 'paragraph', content: [{ type: 'text', text: 'line one' }, { type: 'hard_break' }, { type: 'text', text: 'line two' }] },
    { type: 'ordered_list', content: [{ type: 'list_item', content: [p('end here'), p('skip last')] }] }, p('after'),
  ] });
  try {
    original.editor.dispatch(original.editor.createTransaction().setSelection(Selection.range([1, 1, 0], 6, [3, 0, 0, 0], 3)));
    const copied = clipboard('copy');
    original.view.dom.dispatchEvent(copied.event);
    const blocks = JSON.parse(copied.data.get(mime)!).document.content;
    expect(blocks).toMatchObject([
      { type: 'blockquote', content: [p('here')] },
      { type: 'paragraph', content: [{ text: 'line one' }, { type: 'hard_break' }, { text: 'line two' }] },
      { type: 'ordered_list', content: [{ type: 'list_item', content: [p('end')] }] },
    ]);
    expect(copied.data.get('text/html')).not.toMatch(/skip|before|after/);
  } finally { original.cleanup(); }
});

it.each([
  ['blockquote'], ['ordered_list', 'list_item'], ['table', 'table_row', 'table_cell'],
].map(types => ({ types })))('copies text inside $types without inserting its containers', ({ types }) => {
  const nested = types.reduceRight<NodeJSON>((child, type) => ({ type, content: [child] }), p('Soup-chicken stock'));
  const original = mount([], {}, { type: 'doc', content: [nested] });
  const target = mount([], {}, { type: 'doc', content: [p('Tare seasoning')] });
  const path = [0, ...types.map(() => 0), 0];
  try {
    original.editor.dispatch(original.editor.createTransaction().setSelection(Selection.range(path, 4, path, 12)));
    const copied = clipboard('copy');
    original.view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('-chicken');
    expect(copied.data.get('text/html')).not.toMatch(/<(ol|blockquote|table)\b/);
    target.editor.dispatch(target.editor.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    target.view.dom.dispatchEvent(clipboard('paste', Object.fromEntries(copied.data)).event);
    expect(target.editor.state.doc.childCount).toBe(1);
    expect(target.editor.getText()).toBe('Tare-chicken seasoning');
    original.editor.dispatch(original.editor.createTransaction().setSelection(Selection.range(path, 0, path, 18)));
    const whole = clipboard('copy');
    original.view.dom.dispatchEvent(whole.event);
    expect(JSON.parse(whole.data.get(mime)!).document.content[0].type).toBe(types[0]);
  } finally { original.cleanup(); target.cleanup(); }
});

const phrases = ['fountain', 'html'].flatMap(source => ['text', 'forward', 'backward'].map(direction => ({ source, direction })));
it.each(phrases)('pastes a partial styled paragraph inline but keeps the full block via $source ($direction)', ({ source, direction }) => {
  const original = mount([], {}, { type: 'doc', content: [{ type: 'paragraph', attrs: { align: 'center' }, content: [
    { type: 'text', text: 'Soup-chicken' }, { type: 'text', text: ' stock and soy', marks: [{ type: 'strong' }] },
  ] }] });
  const target = mount([createHistoryPlugin()], {}, { type: 'doc', content: [p('Tare seasoning')] });
  try {
    const doc = original.editor.state.doc;
    const selection = direction === 'text' ? Selection.range([0, 0], 4, [0, 1], 6)
      : direction === 'forward' ? new RangeSelection(doc, 5, 19) : new RangeSelection(doc, 19, 5);
    original.editor.dispatch(original.editor.createTransaction().setSelection(selection));
    const copied = clipboard('copy');
    original.view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('-chicken stock');
    expect(copied.data.get('text/html')).toBe('-chicken<strong> stock</strong>');
    target.editor.dispatch(target.editor.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    const paste = clipboard('paste', source === 'fountain' ? { [mime]: copied.data.get(mime)! }
      : { 'text/html': copied.data.get('text/html')! });
    target.view.dom.dispatchEvent(paste.event);
    expect(target.editor.state.doc.childCount).toBe(1);
    expect(target.editor.getText()).toBe('Tare-chicken stock seasoning');
    expect(target.view.dom.querySelector('strong')?.textContent).toBe(' stock');
    expect(undo(target.editor)).toBe(true);
    expect(target.editor.getText()).toBe('Tare seasoning');
    original.editor.dispatch(original.editor.createTransaction().setSelection(direction === 'text'
      ? Selection.range([0, 0], 0, [0, 1], 14) : new RangeSelection(doc, doc.child(0).nodeSize, 0)));
    const whole = clipboard('copy');
    original.view.dom.dispatchEvent(whole.event);
    expect(JSON.parse(whole.data.get(mime)!).document.content[0].attrs.align).toBe('center');
    expect(whole.data.get('text/html')).toMatch(/^<p\b/);
  } finally { original.cleanup(); target.cleanup(); }
});

it('keeps the cut ownership marker inline for a phrase and restores it through HTML paste', () => {
  const source = mount([], {}, { type: 'doc', content: [p('Soup-chicken stock seasoning')] });
  try {
    source.editor.dispatch(source.editor.createTransaction().setSelection(Selection.range([0, 0], 4, [0, 0], 18)));
    const cut = clipboard('cut');
    source.view.dom.dispatchEvent(cut.event);
    const html = cut.data.get('text/html')!;
    const token = JSON.parse(cut.data.get(mime)!).cutToken;
    expect(token).toBeTruthy();
    expect(html).toBe(`<span data-fountain-cut="${token}">-chicken stock</span>`);
    expect(source.editor.getText()).toBe('Soup seasoning');
    source.view.dom.dispatchEvent(clipboard('paste', { 'text/html': html }).event);
    expect(source.editor.state.doc.childCount).toBe(1);
    expect(source.editor.getText()).toBe('Soup-chicken stock seasoning');
  } finally { source.cleanup(); }
});

it('preserves the heading when a directed range explicitly includes its opening boundary', () => {
  const original = mount([], {}, { type: 'doc', content: [
    { ...p('Stock ingredients'), type: 'heading', attrs: { level: 3 } },
  ] });
  try {
    original.editor.dispatch(original.editor.createTransaction().setSelection(new RangeSelection(original.editor.state.doc, 6, 0)));
    const copied = clipboard('copy');
    original.view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('Stock');
    expect(copied.data.get('text/html')).toContain('<h3');
  } finally { original.cleanup(); }
});

it.each(['fountain', 'html'] as const)('pastes clipped isolated text inline via %s without copying its RTL paragraph', source => {
  const original = mount([], {}, { type: 'doc', content: [{ type: 'paragraph', attrs: { dir: 'rtl' }, content: [
    { type: 'text', text: 'פרטי ' },
    { type: 'inline_direction', attrs: { dir: 'ltr' }, content: [
      { type: 'text', text: 'API', marks: [{ type: 'strong' }] },
      { type: 'text', text: '-17 extra' },
    ] },
    { type: 'text', text: ' סיום' },
  ] }] });
  const target = mount([createHistoryPlugin()], {}, { type: 'doc', content: [p('Before .')] });
  try {
    const before = original.editor.getJSON();
    original.editor.dispatch(original.editor.createTransaction().setSelection(Selection.range([0, 1, 0], 0, [0, 1, 1], 3)));
    const copied = clipboard('copy');
    original.view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('API-17');
    expect(copied.data.get('text/html')).toContain('<bdi dir="ltr"><strong>API</strong>-17</bdi>');
    target.editor.dispatch(target.editor.createTransaction().setSelection(Selection.cursor([0, 0], 7)));
    const paste = clipboard('paste', {
      'text/html': copied.data.get('text/html')!,
      ...(source === 'fountain' ? { [mime]: copied.data.get(mime)! } : {}),
    });
    target.view.dom.dispatchEvent(paste.event);
    expect(paste.event.defaultPrevented).toBe(true);
    expect(target.editor.state.doc.childCount).toBe(1);
    expect(target.editor.getText()).toBe('Before API-17.');
    expect(target.editor.state.doc.child(0).attrs.dir).toBeUndefined();
    expect(target.view.dom.querySelector('bdi strong')?.textContent).toBe('API');
    expect(original.editor.getJSON()).toEqual(before);
    expect(undo(target.editor)).toBe(true);
    expect(target.editor.getText()).toBe('Before .');
    original.editor.dispatch(original.editor.createTransaction().setSelection(new AllSelection(original.editor.state.doc)));
    const whole = clipboard('copy');
    original.view.dom.dispatchEvent(whole.event);
    expect(whole.data.get('text/html')).toContain('<p dir="rtl"');
    expect(whole.data.get('text/plain')).toBe('פרטי API-17 extra סיום');
  } finally { target.cleanup(); original.cleanup(); }
});

it('keeps explicit line breaks in the plain representation of an isolated phrase', () => {
  const source = mount([], {}, { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'inline_direction', content: [
      { type: 'text', text: 'Alpha' }, { type: 'hard_break' }, { type: 'text', text: 'Beta' },
    ] },
  ] }] });
  try {
    const copied = clipboard('copy');
    source.view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('Alpha\nBeta');
  } finally { source.cleanup(); }
});

it('copies model dependencies without editing the original document', () => {
  const { editor, view, cleanup } = mount([new Plugin({ props: { transformCopiedDocument: (editor, fragment) =>
    fragment.copy([...fragment.content, editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Owned dependency')])]) } })]);
  try {
    const before = editor.state.doc, copied = clipboard('copy'); view.dom.dispatchEvent(copied.event);
    expect(editor.state.doc).toBe(before);
    expect(copied.data.get('text/plain')).toBe('Original\nOwned dependency');
    expect(JSON.parse(copied.data.get(mime)!).document.content).toHaveLength(2);
  } finally { cleanup(); }
});

it.each(['copy', 'cut', 'paste', 'keydown', 'beforeinput', 'composition'] as const)('refuses stale %s when a plugin rejects the new visible selection', type => {
  const { editor, view, cleanup } = mount([new Plugin({
    filterTransaction: tr => !tr.getMeta('fountain$selectionFromDOM'),
  })]);
  try {
    editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 3)));
    view.focus();
    expect(document.getSelection()!.toString()).toBe('Ori');
    const text = view.dom.querySelector('[data-fountain-text-path]')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 4, text, 8);
    const before = editor.state.doc;
    const options = { bubbles: true, cancelable: true };
    if (type === 'composition') {
      view.dom.dispatchEvent(new CompositionEvent('compositionstart', options));
      view.dom.dispatchEvent(new CompositionEvent('compositionend', { ...options, data: '東京' }));
    } else {
      const event = type === 'keydown' ? new KeyboardEvent(type, { ...options, key: 'Backspace' })
        : type === 'beforeinput' ? new InputEvent(type, { ...options, inputType: 'insertText', data: 'x' })
        : clipboard(type, type === 'paste' ? { 'text/plain': 'X', 'text/html': '<b>X</b>' } : {}).event;
      view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      if (type === 'copy' || type === 'cut') expect((event as ClipboardEvent).clipboardData!.getData('text/plain')).toBe('');
    }
    expect(editor.state.doc).toBe(before);
  } finally { cleanup(); }
});

it('does not paste over old text when the new empty paragraph selection is refused', () => {
  const { editor, view, cleanup } = mount([new Plugin({
    filterTransaction: tr => !tr.getMeta('fountain$selectionFromDOM'),
  })], {}, { type: 'doc', content: [p('Keep me'), { type: 'paragraph' }] });
  try {
    editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 4)));
    view.focus();
    document.getSelection()!.collapse(view.dom.querySelector('[data-fountain-empty-text-block]')!, 0);
    const before = editor.state.doc, paste = clipboard('paste', { 'text/plain': 'New' });
    view.dom.dispatchEvent(paste.event);
    expect(paste.event.defaultPrevented).toBe(true);
    expect(editor.state.doc).toBe(before);
  } finally { cleanup(); }
});

it('refuses a cut when dependency projection fails, leaving the selected document intact', () => {
  const onError = vi.fn();
  const { editor, view, cleanup } = mount([new Plugin({ props: { transformCopiedDocument: () => { throw new Error('Missing dependency'); } } })], { onError });
  try {
    const before = editor.state.doc, cut = clipboard('cut'); view.dom.dispatchEvent(cut.event);
    expect(cut.event.defaultPrevented).toBe(true); expect(editor.state.doc).toBe(before);
    expect(cut.data.size).toBe(0); expect(onError).toHaveBeenCalledOnce();
  } finally { cleanup(); }
});

it.each(['fountain', 'html'] as const)('atomically refuses a %s document without a lossy second paste', source => {
  const onError = vi.fn(), reports: unknown[] = [];
  const handler = vi.fn((editor: Editor, _document: Node, _context: { readonly source: 'fountain' | 'html' }) => {
    editor.dispatch(editor.createTransaction().replaceDocument(editor.state.schema.node('doc', {},
      [editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Must be rolled back')])])));
    if (source === 'html') throw new Error('Host validation refused');
    return false;
  });
  const { editor, view, cleanup } = mount([new Plugin({ props: { handlePasteDocument: handler } })],
    { onError, paste: { onReport: report => reports.push(report) } });
  try {
    const before = editor.state, changed = vi.fn(); editor.subscribe(changed);
    const pasted = clipboard('paste', { 'text/plain': 'Lossy fallback', 'text/html': '<p>Rich source</p>',
      ...(source === 'fountain' ? { [mime]: JSON.stringify({ version: 1, document: { type: 'doc', content: [p('Native source')] } }) } : {}) });
    view.dom.dispatchEvent(pasted.event);
    expect(editor.state).toBe(before); expect(changed).not.toHaveBeenCalled(); expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0]![2]).toEqual({ source });
    expect(reports).toEqual([expect.objectContaining({ outcome: 'rejected' })]);
    expect(onError).toHaveBeenCalledTimes(source === 'html' ? 1 : 0);
  } finally { cleanup(); }
});

it('delegates undefined to later model handlers without running legacy text paste rules on native content', () => {
  const legacy = vi.fn(() => true), model = vi.fn(() => undefined);
  const { editor, view, cleanup } = mount([new Plugin({ props: { handlePaste: legacy, handlePasteDocument: model } })]);
  try {
    const pasted = clipboard('paste', { [mime]: JSON.stringify({ version: 1, document: { type: 'doc', content: [p('Native source')] } }) });
    view.dom.dispatchEvent(pasted.event);
    expect(model).toHaveBeenCalledOnce(); expect(legacy).not.toHaveBeenCalled();
    expect(editor.getText()).toBe('Native source');
  } finally { cleanup(); }
});

it('uses the declared plain-text representation of custom atoms', () => {
  const kit = composeExtensions([CoreExtension, defineExtension({ name: 'copy-atom', nodes: {
    copy_atom: { inline: true, group: 'inline', atom: true, toDOM: () => ['span', {}, 'Visual'], toText: () => 'Verbatim source' },
  } })]);
  const editor = createEditor({ schema: kit.schema, content: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Before ' }, { type: 'copy_atom' }, { type: 'text', text: ' after' },
  ] }] } });
  const target = document.createElement('div'); document.body.append(target); const view = new EditorView(target, editor);
  try {
    editor.dispatch(editor.createTransaction().setSelection(new AllSelection(editor.state.doc)));
    const copied = clipboard('copy'); view.dom.dispatchEvent(copied.event);
    expect(copied.data.get('text/plain')).toBe('Before Verbatim source after');
  } finally { view.destroy(); editor.destroy(); target.remove(); }
});
