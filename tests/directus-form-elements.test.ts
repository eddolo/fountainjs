// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createEditor, EditorState, EditorView, insertText, Schema, Selection, StarterKit } from '../src';
// @ts-expect-error Standalone Directus interface.
import { directedTextBlocks, inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { formLabelMarks, formNodes } from '../integrations/directus/form-elements.js';
// @ts-expect-error Standalone Directus interface.
import { directusLink } from '../integrations/directus/links.js';
// @ts-expect-error Standalone Directus interface.
import { tableNodes } from '../integrations/directus/tables.js';

const spec = { ...StarterKit.schema,
  nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks, ...tableNodes, ...formNodes([]) },
  marks: { ...StarterKit.schema.marks, ...formLabelMarks, link: directusLink },
};
const schema = new Schema(spec);
const form = '<form action="/search" method="get" class="search-form" id="site-search">'
  + '<label for="q">Search</label><input type="text" id="q" name="q" placeholder="Keywords" required="">'
  + '<select name="scope"><option value="all" selected="">All</option></select><textarea name="note" rows="3"></textarea>'
  + '<button type="submit" name="go" value="go" formaction="/search/advanced">Go</button></form>';

it.each([
  '<p>Intro.</p>' + form + '<p>End.</p>',
  '<p>Click <button type="button">here</button> now</p>',
  '<p><label for="q"><strong>Key</strong>words<input id="q" type="search"></label></p>',
  '<p><label for="q" form="f"><em>Name</em> <a href="/info">info</a></label><input name="q"></p>',
  '<p><a href="/info">Name <select><option>One</option></select> help</a></p>',
  '<p>Intro.</p><input type="hidden" name="locale" value="en"><p>End.</p>',
  '<button type="button"><em>One</em><em>Two</em></button>',
  '<table style="min-width: 25px;"><colgroup><col style="min-width: 25px;"></colgroup><tbody>'
    + '<tr><td colspan="1" rowspan="1">' + form + '</td></tr></tbody></table>',
])('retains form source and inline label structure in %s', html => {
  const result = inspectFieldHTML(html, schema);
  expect(result?.output).toBe(html);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
});

it('keeps standalone label text editable and all form controls inert in the DOM', () => {
  const html = '<p><label for="q">Name</label> <input id="q" name="q"></p>' + form;
  const { doc } = inspectFieldHTML(html, schema);
  const editor = createEditor({ schema: spec, state: EditorState.create({
    schema, doc, selection: Selection.cursor([0, 0], 2),
  }) });
  const mount = document.createElement('div');
  document.body.append(mount);
  const view = new EditorView(mount, editor);
  try {
    expect(view.dom.querySelector('form,input,select,textarea,button,label')).toBeNull();
    expect(view.dom.querySelectorAll('.fountain-directus-form[contenteditable=false]')).toHaveLength(2);
    expect(insertText(editor, '-')).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(html.replace('Name', 'Na-me'));
  } finally { view.destroy(); editor.destroy(); mount.remove(); }
});

it('routes forms with unsupported attributes through source review', () => {
  const html = '<p>Intro.</p>' + form.replace('method="get"', 'method="get" style="display: grid;"');
  expect(inspectFieldHTML(html, schema)?.exact).toBe(false);
  expect(inspectFieldHTML(form, new Schema(StarterKit.schema))?.exact).toBe(false);
  expect(() => schema.node('directus_form', { source: '<form action="file:///example"></form>' })).toThrow();
});
