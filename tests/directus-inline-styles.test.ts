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
import { styleTagNode, withInlineStyleMarks, withStyledTextBlock } from '../integrations/directus/inline-styles.js';
// @ts-expect-error Standalone Directus interface.
import { directusLink } from '../integrations/directus/links.js';

const marks = { ...StarterKit.schema.marks, ...fieldColors, link: directusLink };
const spec = { ...StarterKit.schema, marks: { ...marks, ...withInlineStyleMarks(marks) },
  nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks, directus_stylesheet: styleTagNode,
    paragraph: withStyledTextBlock(directedTextBlocks.paragraph, 'paragraph'),
    heading: withStyledTextBlock(directedTextBlocks.heading, 'heading') } };
const schema = new Schema(spec);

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
])('round-trips the supported CSS in %s', html => {
  const result = inspectFieldHTML(html, schema);
  expect(result?.output).toBe(html);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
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
