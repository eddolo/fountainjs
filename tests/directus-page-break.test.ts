// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit } from '../src';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { parseFieldHTML, pageBreakNode } from '../integrations/directus/page-break.js';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { serializeField } from '../integrations/directus/field-html.js';

const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, directus_page_break: pageBreakNode } });

it('retains leading, consecutive, nested and trailing markers including their original spaces', () => {
  const html = '<!--pagebreak--><!--  pagebreak --><blockquote><p>One</p><!-- pagebreak --><p>Two</p></blockquote><!-- pagebreak -->';
  const doc = parseFieldHTML(html, schema);
  expect(doc.child(0).type.name).toBe('directus_page_break');
  expect(doc.child(2).child(1).type.name).toBe('directus_page_break');
  expect(serializeField(doc)).toBe(html);
});

it('recognizes actual comments without interpreting attributes, quoted examples or a longer comment', () => {
  const html = '<p title="<!-- pagebreak -->">Reference</p><pre><code>&lt;!-- pagebreak --&gt;</code></pre><!-- pagebreak example --><!-- pagebreak -->';
  const doc = parseFieldHTML(html, schema);
  expect(doc.content.filter((node: {type: {name: string}}) => node.type.name === 'directus_page_break')).toHaveLength(1);
  expect(doc.child(1).textContent).toBe('<!-- pagebreak -->');
});
