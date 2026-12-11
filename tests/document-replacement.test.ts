import { describe, expect, it } from 'vitest';
import { CoreSchemaSpec, Selection, Plugin, createEditor, historyPlugin, undo, redo, ReplaceDocumentStep, setContent } from '../src';

function setup() {
  return createEditor({ schema: CoreSchemaSpec, plugins: [historyPlugin], content: {
    type: 'doc', attrs: { notebook: 'original' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
  } });
}
describe('whole-document replacement', () => {
  it('routes the public setContent command through whole-document replacement', () => {
    const editor = setup();
    const original = editor.getJSON();
    const next = editor.state.doc.withAttrs({ experiment: 'replacement' });
    expect(setContent(editor, next)).toBe(true);
    expect(editor.getJSON()).toEqual(next.toJSON());
    expect(undo(editor)).toBe(true);
    expect(editor.getJSON()).toEqual(original);
    editor.destroy();
  });
  it('reports rejected setContent commands instead of claiming a replacement happened', () => {
    const editor = createEditor({ schema: CoreSchemaSpec, plugins: [new Plugin({ filterTransaction: () => false })] });
    const original = editor.getJSON();
    expect(setContent(editor, editor.state.doc.withAttrs({ rejected: true }))).toBe(false);
    expect(editor.getJSON()).toEqual(original);
    editor.destroy();
  });
  it('replaces rather than merges root attributes, and restores the entire snapshot with history', () => {
    const editor = setup();
    const original = editor.getJSON();
    const doc = editor.state.schema.node('doc', { experiment: 'next' }, [editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Second')])]);
    editor.dispatch(editor.state.createTransaction().replaceDocument(doc));
    expect(editor.getJSON()).toEqual(doc.toJSON());
    expect(undo(editor)).toBe(true);
    expect(editor.getJSON()).toEqual(original);
    expect(redo(editor)).toBe(true);
    expect(editor.getJSON()).toEqual(doc.toJSON());
    editor.destroy();
  });
  it('does not move text selections when only root attributes change', () => {
    const editor = setup();
    const selection = Selection.cursor([0, 0], 2);
    editor.dispatch(editor.state.createTransaction().setSelection(selection));
    const doc = editor.state.doc.withAttrs({ notebook: 'renamed' });
    const transaction = editor.state.createTransaction().replaceDocument(doc);
    expect(transaction.selection.eq(selection)).toBe(true);
    expect(transaction.mapping.map(3)).toBe(3);
    editor.dispatch(transaction);
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.attrs.notebook).toBe('original');
    expect(editor.state.selection.eq(selection)).toBe(true);
    editor.destroy();
  });
  it('maps around shared blocks between disjoint edits in a replacement snapshot', () => {
    const editor = setup();
    const { schema } = editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const image = schema.node('image_super', { src: '/figure.png' });
    const before = schema.node('doc', {}, [paragraph('a'), image, paragraph('b')]);
    const after = schema.node('doc', {}, [paragraph('long'), image, paragraph('longer')]);
    const map = new ReplaceDocumentStep(after).getMap(before);
    expect(map.ranges).toEqual([0, 3, 6, 5, 3, 8]);
    expect(map.map(3, 1)).toBe(6);
    expect(map.map(5, -1)).toBe(8);
    expect(new ReplaceDocumentStep(schema.nodeFromJSON(before.toJSON())).getMap(before).ranges).toEqual([]);
    editor.destroy();
  });
  it('maps text inside an unchanged block shifted by an insertion and a deletion', () => {
    const editor = setup();
    const { schema } = editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const block = paragraph('Keep this text');
    const before = schema.node('doc', {}, [block, paragraph('Remove')]);
    const inserted = paragraph('New');
    const after = schema.node('doc', {}, [inserted, block]);
    const map = new ReplaceDocumentStep(after).getMap(before);
    const old = 4, next = old + inserted.nodeSize;
    expect(map.mapResult(old)).toMatchObject({ position: next, deleted: false });
    expect(map.invert().mapResult(next)).toMatchObject({ position: old, deleted: false });
    editor.destroy();
  });
  it('preserves unambiguous blocks around moves and duplicate references in a replacement snapshot', () => {
    const editor = setup();
    const { schema } = editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const first = paragraph('A'), left = paragraph('B'), repeated = paragraph('C'), right = paragraph('D'), last = paragraph('E');
    const before = schema.node('doc', {}, [paragraph('x'), first, left, repeated, right, repeated, last, paragraph('y')]);
    const after = schema.node('doc', {}, [paragraph('xx'), first, right, repeated, left, repeated, last, paragraph('yy')]);
    const map = new ReplaceDocumentStep(after).getMap(before);
    expect(map.ranges).toEqual([0, 3, 4, 6, 12, 12, 21, 3, 4]);
    expect(map.mapResult(4)).toMatchObject({ position: 5, deleted: false });
    expect(map.mapResult(19)).toMatchObject({ position: 20, deleted: false });
    expect(map.mapResult(10).deleted).toBe(true);
    editor.destroy();
  });
  it('rejects foreign roots, non-root nodes and invalid content before mutating a transaction', () => {
    const editor = setup();
    const foreign = setup();
    const transaction = editor.state.createTransaction();
    const before = transaction.doc;
    for (const candidate of [foreign.state.doc, before.child(0), before.copy([editor.state.schema.text('invalid')])]) {
      expect(() => transaction.step(new ReplaceDocumentStep(candidate))).toThrow();
      expect(transaction.doc).toBe(before);
      expect(transaction.steps).toHaveLength(0);
    }
    editor.destroy(); foreign.destroy();
  });
});
