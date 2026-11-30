// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { CoreExtension, EditorState, HistoryExtension, HTMLExporter, HTMLImporter, NodeSelection, RangeSelection, Schema,
  composeExtensions, createEditor, redo, textPointToPosition, undo, type NodeJSON } from '../src';
import { ServerHTMLImporter } from '../src/html/server';
import { createTemplateSlotBindings, createTemplateSlotProtection, createTemplateSlotValidator, fillTemplateSlots, insertTemplateField,
  insertTemplateSlot, resolveTemplateFields, TemplateFieldExtension } from '../src/template-fields';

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

test('authors and fills named block slots with atomic history and HTML round trips', () => {
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
  const { schema } = editor.state;
  const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
  expect(insertTemplateSlot(editor, 'notes', [paragraph('Original notes')])).toBe(true);
  expect(insertTemplateSlot(editor, 'notes')).toBe(false);
  expect(insertTemplateSlot(editor, 'follow_up')).toBe(true);
  const original = editor.state.doc;
  expect(fillTemplateSlots(editor, new Map([['notes', [paragraph('New notes')]], ['absent', [paragraph('Extra')]]]))).toBe(false);
  expect(editor.state.doc).toBe(original);
  const caption = schema.node('incident_caption', { id: 'summary-1' }, [schema.text('Mitigation held', [schema.mark('strong')])]);
  expect(fillTemplateSlots(editor, new Map([['notes', [paragraph('New notes'), caption]], ['follow_up', [paragraph('Next shift')]]]))).toBe(true);
  const updated = editor.state.doc;
  expect(updated.child(1).child(1)).toBe(caption);
  expect(updated.child(2).textContent).toBe('Next shift');
  expect(undo(editor)).toBe(true);
  expect(editor.state.doc.eq(original)).toBe(true);
  expect(redo(editor)).toBe(true);
  expect(editor.state.doc.eq(updated)).toBe(true);
  const html = HTMLExporter.export(original);
  expect(new ServerHTMLImporter().parse(html, schema).eq(original)).toBe(true);
  expect(HTMLImporter.parse(html, schema).eq(original)).toBe(true);
  editor.destroy();
});

test('protects issued structure during local editing and validates independently decoded responses', () => {
  const schema = new Schema(kit.schema);
  const p = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
  const slot = (key: string, text: string) => schema.node('template_slot', { key }, [p(text)]);
  const template = schema.node('doc', {}, [p('Fixed instructions'), slot('notes', 'Draft'), slot('approval', 'Locked'), p('Fixed footer')]);
  expect(() => createTemplateSlotValidator(template, ['unknown'])).toThrow('Unknown editable template slot');
  expect(() => createTemplateSlotValidator(template.copy([...template.content, slot('notes', 'Duplicate')]))).toThrow('unique keys');
  const accepts = createTemplateSlotValidator(template, ['notes']);
  const editor = createEditor({ schema: kit.schema, state: EditorState.create({ schema, doc: template,
    plugins: [...kit.plugins, createTemplateSlotProtection(template, ['notes'])] }) });
  expect(editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'Forbidden'))).toBe(false);
  expect(editor.dispatch(editor.createTransaction().setSelection(new NodeSelection(template, [0])))).toBe(true);
  expect(fillTemplateSlots(editor, new Map([['notes', [p('New notes')]], ['approval', [p('Override')]]]))).toBe(false);
  expect(editor.state.doc).toBe(template);
  expect(editor.dispatch(editor.createTransaction().insertText([1, 0, 0], 5, ' complete'))).toBe(true);
  const response = schema.nodeFromJSON(editor.getJSON());
  expect(accepts(response)).toBe(true);
  expect(response.child(1).textContent).toBe('Draft complete');
  expect(accepts(response.copy([response.child(1), response.child(0), ...response.content.slice(2)]))).toBe(false);
  expect(accepts(response.copy([response.child(0), response.child(1).withAttrs({ key: 'new_key' }), ...response.content.slice(2)]))).toBe(false);
  expect(accepts(response.copy([response.child(0), response.child(1).copy([slot('nested', 'Invalid')]), ...response.content.slice(2)]))).toBe(false);
  expect(undo(editor)).toBe(true);
  expect(editor.state.doc.eq(template)).toBe(true);
  editor.destroy();
});

test('joins an existing binding and synchronizes marked blocks as one undoable edit', () => {
  const editor = createEditor({ schema: kit.schema, plugins: [...kit.plugins, createTemplateSlotBindings()] });
  const { schema } = editor.state;
  const initial = schema.node('paragraph', { nodeId: 'primary-note' }, [schema.text('Original')]);
  expect(insertTemplateSlot(editor, 'primary', [initial], 'notes')).toBe(true);
  expect(insertTemplateSlot(editor, 'repeat', undefined, 'notes')).toBe(true);
  const template = editor.state.doc;
  expect(template.child(2).textContent).toBe('Original');
  expect(template.child(2).child(0).attrs.nodeId).toBeUndefined();
  const bold = schema.node('paragraph', {}, [schema.text('Updated', [schema.mark('strong')])]);
  expect(fillTemplateSlots(editor, new Map([['repeat', [bold]]]))).toBe(true);
  const updated = editor.state.doc;
  expect(updated.child(1).child(0).child(0).marks[0]?.type.name).toBe('strong');
  expect(updated.child(1).textContent).toBe('Updated');
  expect(undo(editor)).toBe(true);
  expect(editor.state.doc.eq(template)).toBe(true);
  expect(redo(editor)).toBe(true);
  expect(editor.state.doc.eq(updated)).toBe(true);
  const html = HTMLExporter.export(updated);
  expect(new ServerHTMLImporter().parse(html, schema).child(2).attrs.binding).toBe('notes');
  expect(HTMLImporter.parse(html, schema).child(2).attrs.binding).toBe('notes');
  editor.destroy();
});

test('preserves per-occurrence stable identities and rejects conflicting or unauthorized bound values', () => {
  const schema = new Schema(kit.schema);
  const p = (value: string, nodeId: string) => schema.node('paragraph', { nodeId }, [schema.text(value)]);
  const slot = (key: string, id: string) => schema.node('template_slot', { key, binding: 'notes' }, [p('Same', id)]);
  const template = schema.node('doc', {}, [slot('left', 'left-value'), slot('right', 'right-value')]);
  const accepts = createTemplateSlotValidator(template);
  const setup = (keys?: readonly string[]) => createEditor({ schema: kit.schema, state: EditorState.create({
    schema, doc: template, plugins: [createTemplateSlotProtection(template, keys)],
  }) });
  const editor = setup();
  expect(editor.dispatch(editor.createTransaction().insertText([1, 0, 0], 4, ' answer'))).toBe(true);
  const edited = editor.state.doc;
  expect(edited.child(0).child(0).attrs.nodeId).toBe('left-value');
  expect(edited.child(1).child(0).attrs.nodeId).toBe('right-value');
  expect(edited.child(0).textContent).toBe('Same answer');
  expect(accepts(schema.nodeFromJSON(editor.getJSON()))).toBe(true);
  const forged = edited.copy([edited.child(0), edited.child(1).copy([p('Different', 'right-value')])]);
  expect(accepts(forged)).toBe(false);
  expect(fillTemplateSlots(editor, new Map([['left', [p('A', 'left-value')]], ['right', [p('B', 'right-value')]]]))).toBe(false);
  expect(editor.state.doc).toBe(edited);
  const movedBody = [p('New first paragraph', 'right-new'), edited.child(1).child(0)];
  expect(fillTemplateSlots(editor, new Map([['right', movedBody]]))).toBe(true);
  expect(editor.state.doc.child(0).child(1).attrs.nodeId).toBe('left-value');
  expect(editor.state.doc.child(0).child(0).attrs.nodeId).toBeUndefined();
  const restricted = setup(['left']);
  expect(fillTemplateSlots(restricted, new Map([['left', [p('Forbidden', 'left-value')]]]))).toBe(false);
  expect(restricted.state.doc).toBe(template);
  restricted.destroy();
  editor.destroy();
});
