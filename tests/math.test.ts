/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import katex from 'katex';
import {
  AllSelection,
  EditorView,
  GapSelection,
  HTMLExporter,
  HTMLImporter,
  MathExtension,
  MarkdownExporter,
  MarkdownImporter,
  NodeSelection,
  Schema,
  Selection,
  StarterKit,
  TextExporter,
  composeExtensions,
  createEditor,
  createKaTeXRenderer,
  createMathExtension,
  getActiveMath,
  insertInlineMath,
  insertMathBlock,
  selectText,
  setMathSource,
  splitBlock,
  undo,
} from '../src';

function mathKit(extension = MathExtension) {
  return composeExtensions([...StarterKit.extensions, extension]);
}

describe('first-party mathematics extension', () => {
  it('renders actual KaTeX and reports unsupported source through the node-view fallback', () => {
    const onRenderError = vi.fn();
    const kit = mathKit(createMathExtension({ renderer: createKaTeXRenderer(katex), onRenderError }));
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [{ type: 'math_block', attrs: { latex: '\\frac{1}{2}', ariaLabel: 'One half' } }],
    } });
    const view = new EditorView(document.createElement('div'), editor);
    expect(view.dom.querySelector('.katex math')).not.toBeNull();
    expect(view.dom.querySelector('annotation')?.textContent).toBe('\\frac{1}{2}');
    expect(onRenderError).not.toHaveBeenCalled();
    const unsupported = '\\begin{equation}\\label{eq:one}x=1\\end{equation}';
    expect(setMathSource(editor, unsupported, '', [0])).toBe(true);
    expect(onRenderError).toHaveBeenCalledWith(expect.any(Error), unsupported);
    expect(view.dom.querySelector('[data-fountain-math-error="true"] code')?.textContent).toBe(unsupported);
    expect(view.dom.querySelector('.katex-error')).toBeNull();
    expect(editor.state.doc.child(0).attrs.latex).toBe(unsupported);
    expect(setMathSource(editor, '\\sqrt{x}', '', [0])).toBe(true);
    expect(view.dom.querySelector('.katex math')).not.toBeNull();
    expect(view.dom.querySelector('[data-fountain-math-error]')).toBeNull();
    view.destroy();
  });

  it('keeps real KaTeX trust disabled even when a caller requests trusted commands', () => {
    const renderer = createKaTeXRenderer(katex, { trust: true });
    expect(() => renderer('\\href{javascript:alert(1)}{unsafe}', { document, displayMode: false })).toThrow('command requiring trust');
  });

  it('retains imported equation structure when correcting its description and invalidates it on source edits', () => {
    const kit = mathKit();
    const expression = { type: 'fraction', numerator: { type: 'text', value: 'x' }, denominator: { type: 'text', value: 'y' } };
    const latex = '\\frac{x}{y}';
    const editor = createEditor({
      schema: kit.schema, plugins: kit.plugins,
      content: { type: 'doc', content: [{ type: 'math_block', attrs: { latex, expression, ariaLabel: 'Ratio' } }] },
    });
    expect(setMathSource(editor, latex, 'x over y', [0])).toBe(true);
    expect(editor.state.doc.child(0).attrs).toMatchObject({ expression, ariaLabel: 'x over y' });
    expect(setMathSource(editor, latex, 'x over y', [0])).toBe(false);
    expect(setMathSource(editor, 'z', '', [0])).toBe(true);
    expect(editor.state.doc.child(0).attrs.expression).toBeUndefined();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.child(0).attrs).toMatchObject({ expression, ariaLabel: 'x over y' });
    editor.destroy();
  });

  it('inserts and updates portable inline and display TeX', () => {
    const kit = mathKit();
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Euler wrote ' }] }],
      },
    });
    selectText(editor, [0, 0], 12);
    expect(insertInlineMath(editor, 'e^{i\\pi}+1=0', 'Euler identity')).toBe(true);
    expect(editor.state.doc.child(0).child(1).toJSON()).toEqual({
      type: 'inline_math',
      attrs: { latex: 'e^{i\\pi}+1=0', ariaLabel: 'Euler identity' },
    });
    expect(setMathSource(editor, 'e^{i\\pi}=-1')).toBe(true);
    expect(editor.state.doc.child(0).child(1).attrs.latex).toBe('e^{i\\pi}=-1');

    selectText(editor, [0, 2], 0);
    expect(insertMathBlock(editor, '\\int_0^1 x^2 \\, dx = \\frac{1}{3}')).toBe(true);
    expect(editor.state.doc.child(1).type.name).toBe('math_block');
    expect(editor.state.selection.kind).toBe('node');
    expect(editor.state.doc.child(2).type.name).toBe('paragraph');
    expect(splitBlock(editor)).toBe(true);
    expect(editor.state.selection.eq(Selection.cursor([2, 0], 0))).toBe(true);
    expect(editor.getText()).toContain('e^{i\\pi}=-1');
    expect(editor.getText()).toContain('\\int_0^1 x^2');
  });

  it('inserts display math across structural selection types', () => {
    const kit = mathKit();
    const create = () => createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
        ],
      },
    });

    const atGap = create();
    atGap.dispatch(atGap.state.createTransaction().setSelection(
      new GapSelection(atGap.state.doc, atGap.state.doc.child(0).nodeSize),
    ));
    expect(insertMathBlock(atGap, 'a=b')).toBe(true);
    expect(atGap.state.doc.content.map((node) => node.type.name)).toEqual([
      'paragraph', 'math_block', 'paragraph', 'paragraph',
    ]);

    const all = create();
    all.dispatch(all.state.createTransaction().setSelection(new AllSelection(all.state.doc)));
    expect(insertMathBlock(all, 'x=y')).toBe(true);
    expect(all.state.doc.content.map((node) => node.type.name)).toEqual(['math_block', 'paragraph']);
    expect(all.state.selection).toBeInstanceOf(NodeSelection);
  });

  it('round-trips math through JSON-safe HTML, Markdown, and plain text', () => {
    const schema = new Schema(mathKit().schema);
    const markdown = 'Energy is $E=mc^2$.\n\n$$\n\\sum_{i=1}^{n} i\n$$';
    const document = MarkdownImporter.parse(markdown, schema);
    expect(document.child(0).child(1).type.name).toBe('inline_math');
    expect(document.child(1).type.name).toBe('math_block');
    expect(MarkdownExporter.export(document)).toBe(markdown);
    expect(TextExporter.export(document)).toBe('Energy is E=mc^2.\n\\sum_{i=1}^{n} i');

    const html = HTMLExporter.export(document, { document: false });
    expect(html).toContain('data-fountain-math="inline"');
    expect(html).toContain('data-latex="E=mc^2"');
    expect(HTMLExporter.export(document)).not.toContain('.fountain-math--display{overflow:auto;margin:1em 0;padding:1em;text-align:center;background:');
    const imported = HTMLImporter.parse(html, schema);
    expect(imported.toJSON()).toEqual(document.toJSON());

    const hostile = schema.node('doc', {}, [schema.node('math_block', {
      latex: '<img src=x onerror="alert(1)"> & y',
      ariaLabel: 'A "quoted" formula',
    })]);
    const hostileHTML = HTMLExporter.export(hostile, { document: false });
    expect(hostileHTML).not.toContain('<img src=x');
    expect(hostileHTML).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; y');
    expect(HTMLImporter.parse(hostileHTML, schema).toJSON()).toEqual(hostile.toJSON());

    const semantic = schema.node('doc', {}, [schema.node('math_block', {
      latex: '\\frac{x}{y}', ariaLabel: '',
      expression: { type: 'fraction', numerator: { type: 'text', value: 'x' }, denominator: { type: 'text', value: 'y' } },
    })]);
    const semanticHTML = HTMLExporter.export(semantic, { document: false });
    expect(semanticHTML).toContain('data-fountain-math-expression=');
    expect(HTMLImporter.parse(semanticHTML, schema).toJSON()).toEqual(semantic.toJSON());
    expect(MarkdownExporter.exportWithReport(semantic).losses).toContainEqual(expect.objectContaining({
      kind: 'attribute', type: 'math_block',
    }));
  });

  it('rejects empty, NUL-containing, and oversized command input', () => {
    const kit = mathKit();
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    expect(insertInlineMath(editor, '')).toBe(false);
    expect(insertInlineMath(editor, 'x\0y')).toBe(false);
    expect(insertMathBlock(editor, 'x'.repeat(20_001))).toBe(false);
    expect(editor.state.doc.childCount).toBe(1);
  });

  it('converts typed math delimiters and restores the literal input on Backspace', () => {
    const kit = mathKit();
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const type = (value: string) => view.dom.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: value,
    }));

    '$x^2$'.split('').forEach(type);
    expect(editor.state.doc.child(0).child(0).type.name).toBe('inline_math');
    expect(editor.state.doc.child(0).child(0).attrs.latex).toBe('x^2');
    const undo = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    view.dom.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(true);
    expect(editor.getText()).toBe('$x^2$');
    view.destroy();

    const displayEditor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const displayMount = document.createElement('div');
    document.body.appendChild(displayMount);
    const displayView = new EditorView(displayMount, displayEditor);
    const typeDisplay = (value: string) => displayView.dom.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: value,
    }));
    '$$x+y$$'.split('').forEach(typeDisplay);
    expect(displayEditor.state.doc.child(0).type.name).toBe('math_block');
    expect(displayEditor.state.doc.child(0).attrs.latex).toBe('x+y');
    expect(displayEditor.state.doc.child(1).type.name).toBe('paragraph');
    displayView.destroy();
  });

  it('parses pasted math Markdown through its independent paste rule', () => {
    const kit = mathKit();
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/plain' ? 'Mass is $m$.' : '',
    } });
    view.dom.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    let source = '';
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'inline_math') source = String(node.attrs.latex);
    });
    expect(source).toBe('m');
    view.destroy();
  });

  it('uses caller-owned renderers safely and falls back to editable source on errors', () => {
    const katex = { render: vi.fn((latex: string, element: HTMLElement) => {
      const output = element.ownerDocument.createElement('b');
      output.textContent = `rendered:${latex}`;
      element.appendChild(output);
    }) };
    const extension = createMathExtension({ renderer: createKaTeXRenderer(katex) });
    const kit = mathKit(extension);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: { type: 'doc', content: [{ type: 'math_block', attrs: { latex: 'x+y', ariaLabel: 'x plus y' } }] },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    expect(view.dom.querySelector('[role="math"]')?.getAttribute('aria-label')).toBe('x plus y');
    expect(view.dom.querySelector('.fountain-math')?.textContent).toBe('rendered:x+y');
    expect(katex.render).toHaveBeenCalledWith('x+y', expect.any(HTMLElement), expect.objectContaining({
      displayMode: true,
      output: 'htmlAndMathml',
      trust: expect.any(Function),
    }));
    view.destroy();

    const onRenderError = vi.fn();
    const broken = mathKit(createMathExtension({
      renderer: () => { throw new Error('bad formula'); },
      onRenderError,
    }));
    const brokenEditor = createEditor({
      schema: broken.schema,
      plugins: broken.plugins,
      content: { type: 'doc', content: [{ type: 'math_block', attrs: { latex: '\\bad', ariaLabel: '' } }] },
    });
    const brokenMount = document.createElement('div');
    document.body.appendChild(brokenMount);
    const brokenView = new EditorView(brokenMount, brokenEditor);
    expect(brokenView.dom.querySelector('[data-fountain-math-error="true"] code')?.textContent).toBe('\\bad');
    expect(onRenderError).toHaveBeenCalledOnce();
    brokenView.destroy();
  });

  it('uses a plain math surface by default and lets hosts opt into visual containers', () => {
    const plain = mathKit();
    const plainEditor = createEditor({
      schema: plain.schema,
      plugins: plain.plugins,
      content: { type: 'doc', content: [{ type: 'math_block', attrs: { latex: 'x+y', ariaLabel: '' } }] },
    });
    const plainView = new EditorView(document.createElement('div'), plainEditor);
    expect(plainView.dom.querySelector('[data-fountain-math]')?.getAttribute('data-fountain-math-appearance')).toBe('plain');

    const outlined = mathKit(createMathExtension({ appearance: 'outlined' }));
    const outlinedEditor = createEditor({
      schema: outlined.schema,
      plugins: outlined.plugins,
      content: { type: 'doc', content: [{ type: 'math_block', attrs: { latex: 'x+y', ariaLabel: '' } }] },
    });
    const outlinedView = new EditorView(document.createElement('div'), outlinedEditor);
    expect(outlinedView.dom.querySelector('[data-fountain-math]')?.getAttribute('data-fountain-math-appearance')).toBe('outlined');
    expect(() => createMathExtension({ appearance: 'neon' as 'plain' })).toThrow('Unknown math appearance');
    plainView.destroy();
    outlinedView.destroy();
  });

  it('edits selected math directly inside its node view and supports explicit-path updates', () => {
    const kit = mathKit();
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: {
        type: 'doc',
        content: [
          { type: 'math_block', attrs: { latex: 'x^2', ariaLabel: '' } },
          { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
        ],
      },
    });
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor);
    editor.dispatch(editor.state.createTransaction().setSelection(new NodeSelection(editor.state.doc, [0])));

    const input = view.dom.querySelector<HTMLTextAreaElement>('[aria-label="Edit math source"]')!;
    expect(input.closest<HTMLElement>('.fountain-math__source-editor')?.hidden).toBe(false);
    expect(input.value).toBe('x^2');
    input.value = 'x^3 + y^3';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(getActiveMath(editor)?.node.attrs.latex).toBe('x^3 + y^3');
    expect(getActiveMath(editor)?.node.attrs.ariaLabel).toBe('');
    expect(view.dom.querySelector('[data-fountain-math]')?.getAttribute('aria-label')).toBe('Math expression: x^3 + y^3');
    expect(view.dom.querySelector('[data-fountain-math] code')?.textContent).toBe('x^3 + y^3');

    input.focus();
    input.setSelectionRange(2, 2);
    expect(setMathSource(editor, 'x^3 + y^3 + z', undefined, [0])).toBe(true);
    expect(input.value).toBe('x^3 + y^3 + z');
    expect(input.selectionStart).toBe(2);

    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([1, 0], 0)));
    expect(input.closest<HTMLElement>('.fountain-math__source-editor')?.hidden).toBe(true);
    expect(setMathSource(editor, 'z^4', undefined, [0])).toBe(true);
    expect(editor.state.doc.child(0).attrs.latex).toBe('z^4');
    view.destroy();
  });

  it('invalidates retained imported semantics on source edits and restores them with undo', () => {
    const kit = mathKit();
    const expression = { type: 'fraction', numerator: { type: 'text', value: 'x' }, denominator: { type: 'text', value: 'y' } } as const;
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [{ type: 'math_block', attrs: { latex: '\\frac{x}{y}', expression } }],
    } });
    expect(setMathSource(editor, '\\frac{x}{z}', undefined, [0])).toBe(true);
    expect(editor.state.doc.child(0).attrs.expression).toBeUndefined();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.child(0).attrs.expression).toEqual(expression);
  });

  it.each(['math_block', 'inline_math'])('preserves multiline %s source and its description when inspected without editing', type => {
    const kit = mathKit();
    const latex = '\\begin{aligned}\r\nx &= y \\\\\r\nz &= w\r\n\\end{aligned}';
    const math = { type, attrs: { latex, ariaLabel: 'Two related equations' } };
    const content = type === 'math_block' ? [math] : [{ type: 'paragraph', content: [math] }];
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [...content, { type: 'paragraph', content: [{ type: 'text', text: 'After' }] }],
    } });
    const mount = document.createElement('div');
    document.body.append(mount);
    const view = new EditorView(mount, editor);
    const before = editor.state.doc;
    editor.dispatch(editor.state.createTransaction().setSelection(new NodeSelection(editor.state.doc, type === 'math_block' ? [0] : [0, 0])));
    const input = view.dom.querySelector<HTMLTextAreaElement>('[aria-label="Edit math source"]')!;
    expect(input.value).toBe(latex.replace(/\r\n/g, '\n'));
    expect(input.tagName).toBe('TEXTAREA');
    input.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(type === 'inline_math');
    const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    input.dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(false);
    const shiftEnter = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(shiftEnter);
    expect(shiftEnter.defaultPrevented).toBe(false);
    input.blur();
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([1, 0], 0)));
    expect(editor.state.doc.eq(before)).toBe(true);
    view.destroy();
  });
});
