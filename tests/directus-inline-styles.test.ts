// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createEditor, EditorState, EditorView, Schema, Selection, StarterKit } from '../src';
// @ts-expect-error Standalone Directus interface.
import { applyAlignment } from '../integrations/directus/alignment.js';
// @ts-expect-error Standalone Directus interface.
import { fieldColors } from '../integrations/directus/colors.js';
// @ts-expect-error Standalone Directus interface.
import { directedTextBlocks, inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { styleTagNode, withInlineStyleMarks, withStyledContainers, withStyledTextBlock } from '../integrations/directus/inline-styles.js';
// @ts-expect-error Standalone Directus interface.
import { directusLink } from '../integrations/directus/links.js';
// @ts-expect-error Standalone Directus interface.
import { createTableNodes } from '../integrations/directus/tables.js';
// @ts-expect-error Standalone Directus interface.
import { directusContainerNode } from '../integrations/directus/wrapper-elements.js';

const marks = { ...StarterKit.schema.marks, ...fieldColors, link: directusLink };
const spec = { ...StarterKit.schema, marks: { ...marks, ...withInlineStyleMarks(marks) },
  nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks, ...withStyledContainers(StarterKit.schema.nodes),
    ...createTableNodes(false, true), html_container: directusContainerNode(true, true), directus_stylesheet: styleTagNode,
    paragraph: withStyledTextBlock(directedTextBlocks.paragraph, 'paragraph'),
    heading: withStyledTextBlock(directedTextBlocks.heading, 'heading') } };
const schema = new Schema(spec);
const styledTable = '<table style="width: 100%; min-width: 25px;"><colgroup><col style="min-width: 25px;"></colgroup>'
  + '<tbody><tr style="height: 40px;"><td colspan="1" rowspan="1" style="padding: 4px; background-color: rgb(230, 240, 250);">'
  + '<p>Cell</p></td></tr></tbody></table>';

it.each([
  '<p style="margin-left: 40px;">Paragraph</p>',
  '<h2 style="text-align: center; letter-spacing: 2px;">Heading</h2>',
  '<p><strong style="text-transform: uppercase;">Heading</strong> <a style="text-decoration: none;" href="/help">Help</a></p>',
  '<p><span style="color: #ff0000; white-space: pre-wrap;">Styled <strong>text</strong></span></p>',
  '<style media="print">p { color: red; }</style><h2 style="letter-spacing: 2px;">Release brief</h2>'
    + '<p style="text-align: center; margin-left: 40px;">Review notes.</p>'
    + '<p><span style="color: rgb(255, 0, 0); white-space: pre-wrap;">Budget</span></p><p>End.</p>',
  '<h2><span style="font-weight: 400; letter-spacing: 2px;">Heading</span></h2>',
  '<style media="print">.brief > p::before { content: "Print"; }</style><p>Paragraph</p>',
  '<ul style="list-style-type: square;"><li style="margin-bottom: 4px;"><p>List</p></li></ul>',
  '<ol start="3" style="padding-left: 24px;"><li><p>Third</p></li></ol>',
  '<blockquote style="padding-left: 8px;"><p>Quote</p></blockquote>',
  '<aside class="layout" style="padding: 8px;"><p>Aside</p></aside>',
  styledTable,
  styledTable.replace('width: 100%; min-width: 25px;', 'min-width: 25px; width: 100%;'),
  styledTable.replace('width: 100%; min-width: 25px;', 'width: 100%;')
    .replace('<col style="min-width: 25px;">', '<col style="width: 120px;">')
    .replace('rowspan="1" style=', 'rowspan="1" colwidth="120" style='),
])('round-trips the supported CSS in %s', html => {
  const result = inspectFieldHTML(html, schema);
  expect(result?.output).toBe(html);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
});

it('keeps the table cell style through a visual text edit and view refresh', () => {
  const { doc } = inspectFieldHTML(styledTable, schema);
  const editor = createEditor({ schema: spec, state: EditorState.create({
    schema, doc, selection: Selection.cursor([0, 0, 0, 0, 0], 4),
  }) });
  const mount = document.createElement('div');
  document.body.append(mount);
  const view = new EditorView(mount, editor);
  try {
    const cell = view.dom.querySelector('td');
    expect(cell?.style.padding).toBe('4px');
    expect(editor.dispatch(editor.createTransaction().replaceText([0, 0, 0, 0, 0], 4, 4, ' checked'))).toBe(true);
    expect(cell?.style.padding).toBe('4px');
    expect(serializeField(editor.state.doc)).toBe(styledTable.replace('Cell', 'Cell checked'));
  } finally { view.destroy(); editor.destroy(); mount.remove(); }
});

it('keeps residual declarations through alignment changes and shows stylesheet text inertly', () => {
  const html = '<style>p { color: red; }</style><p style="text-align: center; margin-left: 40px;">Paragraph</p>';
  const { doc } = inspectFieldHTML(html, schema);
  const editor = createEditor({ schema: spec, state: EditorState.create({
    schema, doc, selection: Selection.cursor([1, 0], 1),
  }) });
  const mount = document.createElement('div');
  document.body.append(mount);
  const view = new EditorView(mount, editor);
  try {
    expect(view.dom.querySelector('style')).toBeNull();
    expect(view.dom.querySelector('.fountain-directus-stylesheet pre')?.textContent).toBe('p { color: red; }');
    expect(view.dom.querySelector('p')?.style.marginLeft).toBe('40px');
    expect(applyAlignment(editor, 'alignright')).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(html.replace('text-align: center', 'text-align: right'));
    expect(applyAlignment(editor, 'alignnone')).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(html.replace('text-align: center; ', ''));
  } finally { view.destroy(); editor.destroy(); mount.remove(); }
});

it('uses source review for inline styles outside the live projection', () => {
  const html = '<p style="background-image: url(&quot;/asset.png&quot;);">Paragraph</p>';
  expect(inspectFieldHTML(html, schema)?.exact).toBe(false);
  expect(inspectFieldHTML('<p style="margin-left: 40px;">Paragraph</p>', new Schema(StarterKit.schema))?.exact).toBe(false);
});
