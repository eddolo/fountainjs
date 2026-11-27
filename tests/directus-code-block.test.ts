// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createEditor, HTMLImporter, RangeSelection, Schema, Selection, StarterKit, undo } from '../src';
// @ts-expect-error The Directus field is authored in JavaScript.
import { fieldCodeBlock, toggleFieldCode } from '../integrations/directus/code-block.js';
// @ts-expect-error The Directus field is authored in JavaScript.
import { serializeField } from '../integrations/directus/field-html.js';

const spec = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, code_block: fieldCodeBlock } };
const schema = new Schema(spec);
function mount(html: string) {
  const editor = createEditor({ schema: spec, plugins: StarterKit.plugins, content: HTMLImporter.parse(html, schema).toJSON() });
  return editor;
}

it('round-trips stock language classes, text escapes, blank lines and empty samples beside native Fountain code', () => {
  const sample = '<pre><code class="language-c++">  a &lt; "b" &amp;&amp;\n\n\treturn;&nbsp;</code></pre>';
  const html = '<pre><code></code></pre>' + sample + '<pre><code class="language-text">plain</code></pre>'
    + '<pre data-language="python" data-line-numbers="false"><code class="language-python">print(1)</code></pre>';
  expect(serializeField(HTMLImporter.parse(html, schema))).toBe(html);
});

it('maps a backward selection across a hard break and strips prose formatting only in the explicit conversion', () => {
  const html = '<p><strong>one</strong><br>two</p>';
  const editor = mount(html);
  editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, 8, 2)));
  expect(toggleFieldCode(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<pre><code>one\ntwo</code></pre>');
  expect(editor.state.selection).toMatchObject({ kind: 'range', backward: true, anchor: 7, head: 2 });
  expect(toggleFieldCode(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<p>one<br>two</p>');
  expect(editor.state.selection).toMatchObject({ kind: 'range', backward: true, anchor: 8, head: 2 });
  undo(editor);
  undo(editor);
  expect(serializeField(editor.state.doc)).toBe(html);
  editor.destroy();
});

it('refuses a conversion that would discard inline content', () => {
  const editor = mount('<p>Label<img src="/image.png">end</p>');
  const before = editor.getJSON();
  editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
  expect(toggleFieldCode(editor)).toBe(false);
  expect(editor.getJSON()).toEqual(before);
  editor.destroy();
});
