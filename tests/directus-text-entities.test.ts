// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { HTMLExporter, Schema, StarterKit } from '../src';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { tableNodes } from '../integrations/directus/tables.js';
// @ts-expect-error The standalone Directus adapter is authored in JavaScript.
import { fieldCodeBlock } from '../integrations/directus/code-block.js';

const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...tableNodes, code_block: fieldCodeBlock } });
const stock = `<strong>Mina's "A&amp;B" costs 12&nbsp;kg. &lt;draft&gt; &amp;quot;</strong>`;
const legacy = stock.replaceAll("'", '&#39;').replaceAll('"', '&quot;').replace('&nbsp;', '\u00a0');
const table = (text: string) => '<table style="min-width: 25px;"><colgroup><col style="min-width: 25px;"></colgroup><tbody>'
  + '<tr><td colspan="1" rowspan="1"><p>' + text + '</p></td></tr></tbody></table>';

it.each([stock, legacy])('preserves the input spelling across the JSON boundary, including inside a Directus table', content => {
  const html = '<p>' + content + '</p>' + table(content);
  const result = inspectFieldHTML(html, schema);
  expect(result?.exact).toBe(true);
  expect(serializeField(schema.nodeFromJSON(result.doc.toJSON()))).toBe(html);
  expect(HTMLExporter.export(result.doc, { document: false })).toContain(legacy);
});

it('retains a literal carriage return in technical text across an HTML reopen', () => {
  const html = '<pre><code>name="a"&#13;\n</code></pre>';
  const result = inspectFieldHTML(html, schema);
  expect(result?.exact).toBe(true);
  expect(result.doc.child(0).textContent).toBe('name="a"\r\n');
});

it('keeps unrepresented markup in the protected-source path even when old text entities are present', () => {
  expect(inspectFieldHTML('<p data-note="retain">' + legacy + '</p>', schema)?.exact).toBe(false);
});
