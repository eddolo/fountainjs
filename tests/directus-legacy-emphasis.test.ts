// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { EditorState, Schema, Selection, StarterKit, createEditor, toggleMark, undo } from '../src';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { legacyEmphasisMarks } from '../integrations/directus/legacy-emphasis.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';

const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, ...legacyEmphasisMarks } });

it('retains each authored emphasis wrapper after model and JSON reopening', () => {
  const source = '<p><b>Hot <i>off</i> the press</b> <strong>new</strong> <em>release</em></p>';
  const result = inspectFieldHTML(source, schema);
  expect(result.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(source);
  expect(inspectFieldHTML(source, new Schema(StarterKit.schema)).exact).toBe(false);
  expect(inspectFieldHTML('<p><b class="old">Keep me</b></p>', schema).exact).toBe(false);
});

it.each([['strong', 'b'], ['em', 'i']])('extends the existing %s mark and retains its tag through undo', (name, tag) => {
  const source = '<p><' + tag + '>Release</' + tag + '> notes</p>';
  const { doc } = inspectFieldHTML(source, schema);
  const editor = createEditor({ schema: schema.spec, plugins: StarterKit.plugins,
    state: EditorState.create({ schema, doc, plugins: StarterKit.plugins, selection: Selection.range([0, 0], 0, [0, 1], 6) }) });
  expect(toggleMark(editor, name)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe('<p><' + tag + '>Release notes</' + tag + '></p>');
  expect(undo(editor)).toBe(true);
  expect(serializeField(editor.state.doc)).toBe(source);
});
