// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit } from '../src';
// @ts-expect-error Standalone Directus interface.
import { withContainerParagraphs } from '../integrations/directus/container-paragraphs.js';
// @ts-expect-error Standalone Directus interface.
import { directedTextBlocks, inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface.
import { pageBreakNode } from '../integrations/directus/page-break.js';
// @ts-expect-error Standalone Directus interface.
import { directusContainerNode } from '../integrations/directus/wrapper-elements.js';

function fieldSchema(keepWrapperElements: boolean, noContainerParagraphs = false) {
  const paragraph = keepWrapperElements || noContainerParagraphs
    ? withContainerParagraphs(directedTextBlocks.paragraph, noContainerParagraphs, keepWrapperElements)
    : directedTextBlocks.paragraph;
  return new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks,
    paragraph, html_container: directusContainerNode(keepWrapperElements), directus_page_break: pageBreakNode } });
}

it.each([
  '<div class="outer" id="intro"><aside data-role="note" aria-label="Release">Note <strong>text</strong><p>Details</p></aside></div>',
  '<main><header><h1>Report</h1></header><nav><ul><li><p>Contents</p></li></ul></nav><footer>Credits</footer></main>',
  '<article><section><div>Notes</div></section></article>',
  '<div dir="rtl"><p>العربية</p></div><div dir="rtl">العربية</div>',
  '<div></div><!-- pagebreak --><div>Next page</div>',
  '<ul><li><p>An item</p><div>Nested layout</div></li></ul>',
])('round-trips opted-in layout tags in %s', html => {
  const schema = fieldSchema(true);
  const result = inspectFieldHTML(html, schema);
  expect(result?.output).toBe(html);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
});

it('allows typing in a preserved empty wrapper', () => {
  const schema = fieldSchema(true);
  const { doc } = inspectFieldHTML('<div></div>', schema);
  const wrapper = doc.child(0);
  const paragraph = wrapper.child(0);
  expect(paragraph.child(0).text).toBe('');
  const edited = doc.copy([wrapper.copy([paragraph.copy([schema.text('Added')])])]);
  expect(serializeField(edited)).toBe('<div>Added</div>');
});

it('keeps independent layout and container paragraph options', () => {
  const html = '<div>Layout</div><ul><li>Bare</li></ul><blockquote>Bare quote</blockquote>';
  expect(inspectFieldHTML(html, fieldSchema(true, true)).exact).toBe(true);
  expect(inspectFieldHTML(html, fieldSchema(true)).exact).toBe(false);
  expect(inspectFieldHTML(html, fieldSchema(false, true)).exact).toBe(false);
  expect(inspectFieldHTML('<section><p>Semantic</p></section>', fieldSchema(false)).exact).toBe(true);
});

it('requests source review for style metadata outside the layout option and wrappers that start a list item', () => {
  const schema = fieldSchema(true);
  expect(inspectFieldHTML('<div style="padding: 12px;">Text</div>', schema).exact).toBe(false);
  expect(inspectFieldHTML('<ul><li><div>Text</div></li></ul>', schema).exact).toBe(false);
});
