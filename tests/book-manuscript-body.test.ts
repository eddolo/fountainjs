// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { CoreExtension, TrailingEditableBlockExtension, composeExtensions, createEditor, Node } from 'fountainjs-editor';
import { manuscriptBody, manuscriptWriter } from '../examples/react-app/src/book-studio/manuscript-body';
import { schema } from '../examples/react-app/src/book-studio/project';

const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);

it('serializes only the edited paragraph in a 500-block draft and keeps the prior snapshot intact', () => {
  const save = manuscriptWriter();
  const blocks = Array.from({ length: 500 }, (_, index) => paragraph('Station ' + index));
  const original = schema.node('doc', {}, blocks);
  const first = save(original);
  const before = JSON.stringify(first);
  blocks[250] = paragraph('Station 250 revised');
  const edited = original.copy(blocks);
  const calls = vi.spyOn(Node.prototype, 'toJSON');
  try {
    const second = save(edited);
    expect(calls.mock.instances.filter(node => node instanceof Node && node.type.name === 'paragraph')).toEqual([blocks[250]]);
    expect(second.content![249]).toBe(first.content![249]);
    expect(second.content![251]).toBe(first.content![251]);
    expect(second).toEqual(edited.toJSON());
    expect(JSON.stringify(first)).toBe(before);
  } finally { calls.mockRestore(); }
});

it('matches full snapshots through insert, delete, root metadata changes, repeated blocks and undo', () => {
  const save = manuscriptWriter();
  const a = paragraph('A'), b = paragraph('B'), blank = paragraph('');
  const original = schema.node('doc', {}, [a, b, a]);
  const inserted = original.copy([a, blank, b, a]);
  const renamed = inserted.withAttrs({ ...inserted.attrs, edition: 'winter' });
  const first = save(original);
  const second = save(inserted);
  expect(second).toEqual(inserted.toJSON());
  expect(second.content![2]).toBe(first.content![1]);
  expect(second.content![3]).toBe(first.content![2]);
  expect(second.content![0]).not.toBe(second.content![3]);
  for (const doc of [renamed, original, original.copy([b, a]), original.copy([]), original])
    expect(save(doc)).toEqual(doc.toJSON());
});

it('omits only automatic caret repairs through repeated edits and preserves authored blank lines', () => {
  const kit = composeExtensions([CoreExtension, TrailingEditableBlockExtension]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins,
    content: { type: 'doc', content: [{ type: 'horizontal_rule' }] } });
  try {
    const save = manuscriptWriter();
    const doc = editor.state.doc;
    expect(doc.childCount).toBe(2);
    const authored = editor.state.schema.nodeFromJSON(doc.toJSON());
    for (const state of [doc, authored, doc, authored]) {
      const body = save(state);
      expect(body).toEqual(manuscriptBody(state));
      expect(body.content).toHaveLength(state === doc ? 1 : 2);
    }
  } finally { editor.destroy(); }
});
