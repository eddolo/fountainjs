import { expect, it, vi } from 'vitest';
import { AllSelection, CoreSchemaSpec, GapSelection, NodeSelection, RangeSelection, Schema, Selection, StarterKit, StepMap, createEditor,
  createHistoryPlugin, mapSelection, redo, resolveDocumentPoint, selectionAtPosition, setMark, undo } from '../src';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const image = { type: 'image_super', attrs: { src: '/figure.png', alt: 'Figure' } };
const schema = new Schema(StarterKit.schema);
const doc = schema.nodeFromJSON({ type: 'doc', content: [p('ab'), image,
  { type: 'blockquote', content: [p('cd')] }, p('ef')] });

it.each([
  [0, { kind: 'boundary', parentPath: [], index: 0 }],
  [1, { kind: 'text', path: [0, 0], offset: 0 }],
  [2, { kind: 'text', path: [0, 0], offset: 1 }],
  [3, { kind: 'text', path: [0, 0], offset: 2 }],
  [4, { kind: 'boundary', parentPath: [], index: 1 }],
  [5, { kind: 'boundary', parentPath: [1], index: 0 }], // Editable image-caption content.
  [6, { kind: 'boundary', parentPath: [], index: 2 }],
  [7, { kind: 'boundary', parentPath: [2], index: 0 }],
  [8, { kind: 'text', path: [2, 0, 0], offset: 0 }],
  [10, { kind: 'text', path: [2, 0, 0], offset: 2 }],
  [11, { kind: 'boundary', parentPath: [2], index: 1 }],
  [12, { kind: 'boundary', parentPath: [], index: 3 }],
  [16, { kind: 'boundary', parentPath: [], index: 4 }],
] as const)('resolves position %s without moving a structural endpoint into nearby text', (position, expected) => {
  const point = resolveDocumentPoint(doc, position);
  expect(point).toEqual({ ...expected, position });
  expect(Object.isFrozen(point)).toBe(true);
  expect(Object.isFrozen(point.kind === 'text' ? point.path : point.parentPath)).toBe(true);
});

it.each([-1, 17, .5, NaN, Infinity])('rejects invalid document position %s', position => {
  expect(() => resolveDocumentPoint(doc, position)).toThrow(RangeError);
  expect(() => new RangeSelection(doc, 0, position)).toThrow(RangeError);
});

it('resolves wide containers backwards across empty runs and moved subtree boundaries', () => {
  const leaves = Array.from({ length: 200 }, (_, i) => schema.text(i >= 64 && i < 130 ? '' : 'ab'));
  const paragraph = schema.node('paragraph', {}, leaves);
  const first = schema.node('doc', {}, [paragraph]);
  const moved = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('x')]), paragraph]);
  for (const [document, index, start] of [[first, 0, 1], [moved, 1, 4]] as const) {
    expect(resolveDocumentPoint(document, start + 267)).toMatchObject({ path: [index, 199], offset: 1 });
    expect(resolveDocumentPoint(document, start + 128, -1)).toMatchObject({ path: [index, 63], offset: 2 });
    expect(resolveDocumentPoint(document, start + 128, 1)).toMatchObject({ path: [index, 64], offset: 0 });
    expect(resolveDocumentPoint(document, start + 129)).toMatchObject({ path: [index, 130], offset: 1 });
  }
});

it('keeps wide document offsets local to each edited snapshot', () => {
  const original = schema.nodeFromJSON({ type: 'doc', content: Array.from({ length: 200 }, () => p('a')) });
  expect(resolveDocumentPoint(original, 598)).toMatchObject({ path: [199, 0], offset: 0 });
  const edited = original.copy([schema.nodeFromJSON(p('abc')), ...original.content.slice(1)]);
  expect(resolveDocumentPoint(edited, 600)).toMatchObject({ path: [199, 0], offset: 0 });
  expect(resolveDocumentPoint(edited, 386)).toMatchObject({ kind: 'boundary', index: 128 });
  expect(resolveDocumentPoint(original, 384)).toMatchObject({ kind: 'boundary', index: 128 });
});

it('uses warmed position checkpoints for both ends of a late backward range', () => {
  const book = schema.nodeFromJSON({ type: 'doc', content: Array.from({ length: 5000 }, () => p('abcd')) });
  const late = 4999 * 6 + 1;
  resolveDocumentPoint(book, late + 3);
  const child = vi.spyOn(Object.getPrototypeOf(book), 'child');
  try {
    const selected = new RangeSelection(book, late + 3, late + 1);
    expect(selected.backward).toBe(true);
    expect(selected.textSelection?.eq(Selection.range([4999, 0], 1, [4999, 0], 3))).toBe(true);
    expect(child.mock.calls.length).toBeLessThan(160);
  } finally {
    child.mockRestore();
  }
});

it('keeps structural selections local around an image deep in a large document', () => {
  const content = Array.from({ length: 5000 }, () => p('abcd'));
  const book = schema.nodeFromJSON({ type: 'doc', content: [...content, image, p('after')] });
  const at = 5000 * 6;
  resolveDocumentPoint(book, at + 3);
  new NodeSelection(book, [5000]);
  const child = vi.spyOn(Object.getPrototypeOf(book), 'child');
  const descendants = vi.spyOn(Object.getPrototypeOf(book), 'descendants');
  const sizes = vi.spyOn(Object.getPrototypeOf(book), 'nodeSize', 'get');
  try {
    expect(new NodeSelection(book, [5000])).toMatchObject({ path: [5001, 0], structuralFrom: at });
    expect(new GapSelection(book, at, -1)).toMatchObject({ path: [4999, 0], from: 4 });
    expect(new GapSelection(book, at)).toMatchObject({ path: [5001, 0], from: 0 });
    expect(new RangeSelection(book, at, at + 2)).toMatchObject({ path: [5001, 0], textSelection: null });
    expect(new RangeSelection(book, at, at - 6).textSelection).toMatchObject({ path: [4999, 0], from: 0, to: 4 });
    expect(new AllSelection(book)).toMatchObject({ path: [0, 0], endPath: [5001, 0], to: 5 });
    expect(child.mock.calls.length + descendants.mock.calls.length + sizes.mock.calls.length).toBeLessThan(500);
  } finally {
    sizes.mockRestore();
    child.mockRestore();
    descendants.mockRestore();
  }
});

it('distinguishes an empty paragraph inside a range from an empty run on its boundary', () => {
  const book = schema.nodeFromJSON({ type: 'doc', content: [image, p(''), image, p('end')] });
  expect(new GapSelection(book, 4, -1)).toMatchObject({ path: [1, 0], from: 0 });
  expect(new GapSelection(book, 4)).toMatchObject({ path: [3, 0], from: 0 });
  expect(new RangeSelection(book, 6, 0).textSelection?.eq(Selection.cursor([1, 0], 0))).toBe(true);
  expect(new RangeSelection(book, 3, 6).textSelection).toBeNull();
  expect(new RangeSelection(book, 0, 3).textSelection).toBeNull();
});

it('keeps mixed range direction independently of its ordered text projection', () => {
  const forward = new RangeSelection(doc, 2, 6), backward = new RangeSelection(doc, 6, 2);
  expect(forward.structuralFrom).toBe(2);
  expect(forward.structuralTo).toBe(6);
  expect(forward.backward).toBe(false);
  expect(backward.backward).toBe(true);
  expect(forward.eq(backward)).toBe(false);
  expect(forward.textSelection?.eq(Selection.range([0, 0], 1, [0, 0], 2))).toBe(true);
  expect(backward.textSelection?.eq(forward.textSelection!)).toBe(true);
  expect(Object.isFrozen(forward)).toBe(true);
  expect(Object.isFrozen(forward.textSelection)).toBe(true);
});

it('does not claim editable text when only whole atoms or structural tokens are selected', () => {
  const selected = new RangeSelection(doc, 4, 6);
  expect(selected.textSelection).toBeNull();
  expect(selected.isCollapsed).toBe(false);
  const onlyAtoms = schema.nodeFromJSON({ type: 'doc', content: [image, image] });
  expect(new RangeSelection(onlyAtoms, 0, 4).textSelection).toBeNull();
  expect(new RangeSelection(doc, 3, 4).textSelection).toBeNull();
});

it('uses association to resolve adjoining marked and empty text leaves', () => {
  const document = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('ab'), schema.text('cd', [schema.mark('strong')])])]);
  expect(resolveDocumentPoint(document, 3, -1)).toEqual({ kind: 'text', position: 3, path: [0, 0], offset: 2 });
  expect(resolveDocumentPoint(document, 3, 1)).toEqual({ kind: 'text', position: 3, path: [0, 1], offset: 0 });
  const empty = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text(''), schema.text('ab')])]);
  expect(resolveDocumentPoint(empty, 1, 1)).toMatchObject({ kind: 'text', path: [0, 1], offset: 0 });
  expect(resolveDocumentPoint(empty, 1, -1)).toMatchObject({ kind: 'text', path: [0, 0], offset: 0 });
});

const inlineSchema = new Schema({ ...CoreSchemaSpec, nodes: { ...CoreSchemaSpec.nodes,
  chip: { group: 'inline', inline: true, atom: true, attrs: { source: { default: 'opaque' } } },
} });
const chip = { type: 'chip' };
const inlineDoc = inlineSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [chip, chip] }] });

it('keeps an exact caret between inline atoms and inside an empty text block', () => {
  const caret = selectionAtPosition(inlineDoc, 3);
  expect(caret).toBeInstanceOf(RangeSelection);
  expect(caret).toMatchObject({ kind: 'range', anchor: 3, head: 3, isCollapsed: true, textSelection: null });
  expect(resolveDocumentPoint(inlineDoc, 3)).toEqual({ kind: 'boundary', position: 3, parentPath: [0], index: 1 });
  const empty = schema.node('doc', {}, [schema.node('paragraph')]);
  expect(selectionAtPosition(empty, 1)).toMatchObject({ kind: 'range', anchor: 1, head: 1, isCollapsed: true });
  expect(selectionAtPosition(doc, 2)).toBeInstanceOf(Selection);
  expect(selectionAtPosition(doc, 4)).toBeInstanceOf(GapSelection);
});

it('treats atom interiors as opaque, without projecting source attributes as editable text', () => {
  expect(() => resolveDocumentPoint(inlineDoc, 2)).toThrow(RangeError);
  const selected = new RangeSelection(inlineDoc, 1, 3);
  expect(selected.textSelection).toBeNull();
  expect(selected.structuralFrom).toBe(1);
  expect(selected.structuralTo).toBe(3);
});

it.each([false, true])('maps both endpoints and direction through outside insertion (backward: %s)', backward => {
  const inserted = schema.nodeFromJSON(p('zz'));
  const after = doc.copy([inserted, ...doc.content]);
  const selection = new RangeSelection(doc, backward ? 6 : 2, backward ? 2 : 6);
  const mapped = mapSelection(selection, doc, after, new StepMap([0, 0, inserted.nodeSize]));
  expect(mapped).toBeInstanceOf(RangeSelection);
  expect(mapped).toMatchObject({ anchor: backward ? 10 : 6, head: backward ? 6 : 10, backward });
  expect((mapped as RangeSelection).textSelection?.path).toEqual([1, 0]);
});

it('collapses a deleted structural range at the actual gap', () => {
  const after = doc.copy([doc.child(0), ...doc.content.slice(2)]);
  const mapped = mapSelection(new RangeSelection(doc, 6, 4), doc, after, new StepMap([4, 2, 0]));
  expect(mapped).toBeInstanceOf(GapSelection);
  expect(mapped).toMatchObject({ position: 4 });
});

it('stores and restores directed structural ranges through document history', () => {
  const editor = createEditor({ schema: StarterKit.schema, content: doc.toJSON(), plugins: [createHistoryPlugin()] });
  try {
    editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, 6, 2)));
    expect(editor.state.selection).toMatchObject({ kind: 'range', anchor: 6, head: 2 });
    editor.dispatch(editor.createTransaction().replaceText([0, 0], 0, 1, 'ZZ'));
    expect(editor.state.selection).toMatchObject({ kind: 'range', anchor: 7, head: 3 });
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toJSON()).toEqual(doc.toJSON());
    expect(editor.state.selection).toMatchObject({ kind: 'range', anchor: 6, head: 2 });
    expect(redo(editor)).toBe(true);
    expect(editor.state.doc.textContent).toContain('ZZb');
    expect(editor.state.selection).toMatchObject({ kind: 'range', anchor: 7, head: 3 });
  } finally { editor.destroy(); }
});

it('does not format neighboring text through an atom-only range projection', () => {
  const editor = createEditor({ schema: StarterKit.schema, content: doc.toJSON() });
  try {
    editor.dispatch(editor.createTransaction().setSelection(new RangeSelection(editor.state.doc, 4, 6)));
    const before = editor.state.doc;
    expect(setMark(editor, 'strong')).toBe(false);
    expect(editor.state.doc).toBe(before);
  } finally { editor.destroy(); }
});
