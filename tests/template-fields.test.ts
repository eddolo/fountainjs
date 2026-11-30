// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { CoreExtension, HistoryExtension, HTMLExporter, HTMLImporter, NodeSelection, RangeSelection, Schema,
  composeExtensions, createEditor, redo, textPointToPosition, undo, type NodeJSON } from '../src';
import { ServerHTMLImporter } from '../src/html/server';
import { insertTemplateField, resolveTemplateFields, TemplateFieldExtension } from '../src/template-fields';

const kit = composeExtensions([CoreExtension, HistoryExtension, TemplateFieldExtension, {
  name: 'incident-caption',
  nodes: { incident_caption: { group: 'block', content: 'inline*', attrs: { id: {} } } },
}]);
const field = (key: string): NodeJSON => ({ type: 'template_field', attrs: { key } });

test('replaces a backward selection inside a custom caption and keeps outside marks and history', () => {
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [
    { type: 'incident_caption', attrs: { id: 'handoff-01' }, content: [
      { type: 'text', text: 'Contact TBC', marks: [{ type: 'strong' }] },
      { type: 'text', text: ' today.', marks: [{ type: 'em' }] },
    ] },
    { type: 'paragraph' },
  ] } });
  const original = editor.state.doc;
  const from = textPointToPosition(original, [0, 0], 8);
  const to = textPointToPosition(original, [0, 1], 1);
  editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(original, to, from)));
  expect(insertTemplateField(editor, 'constructor')).toBe(false);
  expect(insertTemplateField(editor, 'owner')).toBe(true);
  const caption = editor.state.doc.child(0);
  expect(caption.attrs.id).toBe('handoff-01');
  expect(caption.textContent).toBe('Contact {{owner}}today.');
  expect(caption.child(1).marks[0]?.type.name).toBe('strong');
  expect(caption.child(2).marks[0]?.type.name).toBe('em');
  expect(undo(editor)).toBe(true);
  expect(editor.state.doc.eq(original)).toBe(true);
  expect(redo(editor)).toBe(true);
  editor.dispatch(editor.createTransaction().setSelection(new NodeSelection(editor.state.doc, [1])));
  expect(insertTemplateField(editor, 'owner')).toBe(true);
  expect(editor.state.doc.child(1).textContent).toBe('{{owner}}');
  editor.destroy();
});

test('projects repeated text once, with optional formatting and strict missing-value handling', () => {
  const schema = new Schema(kit.schema);
  const draft = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'incident_caption', attrs: { id: 'handoff-01' }, content: [{ ...field('owner'), marks: [{ type: 'strong' }] }] },
    { type: 'paragraph', content: [field('owner'), field('shift')] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Untouched' }] },
  ] });
  expect(() => resolveTemplateFields(draft, () => undefined)).toThrow('No value supplied');
  expect(resolveTemplateFields(draft, () => undefined, { keepUnresolved: true })).toBe(draft);
  let calls = 0;
  const published = resolveTemplateFields(draft, (key) => {
    if (key === 'shift') return '';
    calls++;
    return [schema.text('Ada', [schema.mark('em')])];
  });
  expect(calls).toBe(1);
  expect(published.child(0).child(0).marks.map((mark) => mark.type.name)).toEqual(['strong', 'em']);
  expect(published.child(1).textContent).toBe('Ada');
  expect(published.child(2)).toBe(draft.child(2));
  expect(draft.child(0).textContent).toBe('{{owner}}');
  expect(() => resolveTemplateFields(draft, () => [new Schema(kit.schema).text('Foreign')])).toThrow('document schema');
});

test('retains author fields in browser and server HTML and escapes resolved text', () => {
  const schema = new Schema(kit.schema);
  const author = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [field('owner')] }] });
  const html = HTMLExporter.export(author);
  expect(new ServerHTMLImporter().parse(html, schema).eq(author)).toBe(true);
  expect(HTMLImporter.parse(html, schema).eq(author)).toBe(true);
  const invalid = '<p><span data-template-field="constructor">Literal</span></p>';
  expect(new ServerHTMLImporter().parse(invalid, schema).child(0).child(0).isText).toBe(true);
  const resolved = HTMLExporter.export(resolveTemplateFields(author, () => '<code>Owner</code>'));
  expect(resolved).toContain('&lt;code&gt;Owner&lt;/code&gt;');
  expect(resolved).not.toContain('data-template-field');
});
