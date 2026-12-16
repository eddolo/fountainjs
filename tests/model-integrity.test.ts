import { describe, expect, it, vi } from 'vitest';
import {
  CoreSchemaSpec, EditorState, Mark, Node, Plugin, Schema, Selection, Step, createEditor, createHistoryPlugin,
  insertText, redo, undo,
} from '../src';
import { freezeAttributes } from '../src/core/schema/node-spec';
import { isDeeplyImmutable } from '../src/core/schema/attributes';

describe('editor document ownership', () => {
  it('accepts a native document with its owning schema and keeps identity through initialization', () => {
    const schema = new Schema(CoreSchemaSpec);
    const doc = schema.node('doc', { source: 'Draft' }, [
      schema.node('paragraph', {}, [schema.text('Notes', [schema.mark('strong')])]),
    ]);
    const editor = createEditor({ schema, content: doc, plugins: [createHistoryPlugin()] });
    try {
      expect(editor.state.schema).toBe(schema);
      expect(editor.state.doc).toBe(doc);
      expect(insertText(editor, 'New ')).toBe(true);
      expect(undo(editor)).toBe(true);
      expect(editor.getJSON()).toEqual(doc.toJSON());
      expect(() => createEditor({ schema: new Schema(CoreSchemaSpec), content: doc })).toThrow('Foreign node');
      expect(() => createEditor({ schema: CoreSchemaSpec, content: doc })).toThrow('Foreign node');
    } finally { editor.destroy(); }
  });

  it('rejects a valid fragment as an editor root before plugins initialize', () => {
    const schema = new Schema(CoreSchemaSpec);
    const paragraph = schema.node('paragraph', {}, [schema.text('Fragment')]);
    const init = vi.fn();
    const plugins = [new Plugin({ props: { onCreate: init } })];
    expect(() => schema.validate(paragraph)).not.toThrow();
    expect(() => EditorState.create({ schema, doc: paragraph })).toThrow(/root/i);
    expect(() => createEditor({ schema: CoreSchemaSpec, content: paragraph.toJSON(), plugins })).toThrow(/root/i);
    expect(init).not.toHaveBeenCalled();
  });

  it('uses the configured top node and rejects a step that replaces it with a subtree', () => {
    const spec = { ...CoreSchemaSpec, topNode: 'manuscript', nodes: {
      ...CoreSchemaSpec.nodes, manuscript: { content: 'paragraph+' },
    } };
    const editor = createEditor({ schema: spec });
    try {
      const before = editor.state;
      expect(before.doc.type.name).toBe('manuscript');
      class Unwrap extends Step {
        apply(doc: Node) { return doc.child(0); }
      }
      expect(() => editor.dispatch(editor.createTransaction().step(new Unwrap()))).toThrow(/root/i);
      expect(editor.state).toBe(before);
      expect(insertText(editor, 'Still editable')).toBe(true);
    } finally { editor.destroy(); }
  });
});

describe('attribute allocation and deep immutability', () => {
  it('shares frozen left alignment without folding explicit alignment or other attributes into it', () => {
    const supplied = { align: 'left' };
    const first = freezeAttributes(supplied);
    supplied.align = 'right';
    expect(Object.isFrozen(first)).toBe(true);
    expect(first).toBe(freezeAttributes({ align: 'left' }));
    expect(first).toEqual({ align: 'left' });
    expect(freezeAttributes(supplied)).toEqual({ align: 'right' });
    expect(freezeAttributes({ align: 'left', alignExplicit: true })).toEqual({ align: 'left', alignExplicit: true });
    expect(freezeAttributes({ align: 'left', dir: 'rtl' })).toEqual({ align: 'left', dir: 'rtl' });
  });

  it('shares immutable empty snapshots and preserves single special keys as data', () => {
    const schema = new Schema({ ...CoreSchemaSpec, marks: { bold: {} } });
    const attrs: Record<string, string> = {};
    const marks: Mark[] = [];
    const text = new Node(schema.nodes.text, attrs, [], 'first', marks);
    const other = schema.text('second');
    attrs.name = 'later';
    marks.push(schema.mark('bold'));
    expect(text.attrs).toBe(other.attrs);
    expect(text.content).toBe(other.content);
    expect(text.marks).toBe(other.marks);
    expect(text.marks).toEqual([]);
    expect(text.attrs).toEqual({});
    for (const value of [text.attrs, text.content, text.marks]) expect(Object.isFrozen(value)).toBe(true);
    const nested = { array: [1] };
    const special = freezeAttributes({ ['__proto__']: nested });
    nested.array.push(2);
    expect(Object.getPrototypeOf(special)).toBe(Object.prototype);
    expect(Object.hasOwn(special, '__proto__')).toBe(true);
    expect(special['__proto__']).toEqual({ array: [1] });
    expect(isDeeplyImmutable(special)).toBe(true);
  });

  it('checks required fields and validators on manually constructed nodes and marks', () => {
    const schema = new Schema({
      nodes: { doc: {}, text: { inline: true }, box: { attrs: { id: {} } } },
      marks: { tag: { attrs: { level: { default: 1, validate: value => value === 1 } } } },
    });
    expect(() => schema.validate(new Node(schema.nodes.box))).toThrow('Missing required attribute: id');
    const marked = (attrs: Record<string, unknown>) => schema.text('name', [new Mark(schema.marks.tag, attrs)]);
    expect(() => schema.validate(marked({ level: 0 }))).toThrow('Invalid value for attribute: level');
    expect(() => schema.validate(marked({}))).not.toThrow();
  });

  it('does not allocate ancestor sets for primitive attribute values', () => {
    const OriginalSet = globalThis.Set;
    let allocations = 0;
    globalThis.Set = new Proxy(OriginalSet, { construct(target, args) {
      allocations++;
      return Reflect.construct(target, args);
    } });
    let attrs, immutable;
    try {
      attrs = freezeAttributes({ text: 'Literal', zero: 0, flag: false, nil: null, optional: undefined });
      immutable = isDeeplyImmutable(attrs);
    }
    finally { globalThis.Set = OriginalSet; }
    expect(allocations).toBe(0);
    expect(immutable).toBe(true);
    expect(attrs).toEqual({ text: 'Literal', zero: 0, flag: false, nil: null, optional: undefined });
    expect(Object.isFrozen(attrs)).toBe(true);
  });

  it('honors active ancestors for owned flat and nested attribute snapshots', () => {
    const flat = freezeAttributes({ value: 'Frozen' });
    const nested = freezeAttributes({ child: { value: 'Nested' } });
    expect(isDeeplyImmutable(flat, new Set([flat]))).toBe(false);
    expect(isDeeplyImmutable(nested, new Set([nested.child as object]))).toBe(false);
    expect(isDeeplyImmutable(flat)).toBe(true);
    expect(isDeeplyImmutable(nested)).toBe(true);
  });

  it('inspects foreign frozen accessors and proxy wrappers on every check', () => {
    let value: unknown = 'Scalar', reads = 0;
    const foreign = Object.freeze({ get value() { reads++; return value; } });
    expect(isDeeplyImmutable(foreign)).toBe(true);
    value = { mutable: true };
    expect(isDeeplyImmutable(foreign)).toBe(false);
    expect(reads).toBe(2);
    let revoked = false;
    const wrapper = new Proxy(freezeAttributes({ value: 'Owned' }), { getPrototypeOf(target) {
      if (revoked) throw new Error('Host revoked inspection');
      return Reflect.getPrototypeOf(target);
    } });
    expect(isDeeplyImmutable(wrapper)).toBe(true);
    revoked = true;
    expect(() => isDeeplyImmutable(wrapper)).toThrow('Host revoked inspection');
  });

  it.each([Symbol('host'), 1n, () => 'host'])('does not certify nonportable primitive/function attributes: %s', value => {
    expect(isDeeplyImmutable(freezeAttributes({ value }))).toBe(false);
  });

  it('clones/freezes portable aliases without freezing the caller or mistaking siblings for cycles', () => {
    const shared = { nested: ['α', { literal: 'value\r\n\u200b' }] };
    const supplied = { first: shared, second: shared };
    const attrs = freezeAttributes(supplied) as typeof supplied;
    expect(attrs).toEqual(supplied);
    expect(attrs.first).not.toBe(shared);
    expect(attrs.second).not.toBe(shared);
    expect(Object.isFrozen(attrs.first)).toBe(true);
    expect(Object.isFrozen(attrs.first.nested)).toBe(true);
    expect(Object.isFrozen(attrs.first.nested[1])).toBe(true);
    expect(isDeeplyImmutable({ first: attrs.first, second: attrs.first })).toBe(false);
    expect(isDeeplyImmutable(Object.freeze({ first: attrs.first, second: attrs.first }))).toBe(true);
    expect(Object.isFrozen(supplied)).toBe(false);
    expect(Object.isFrozen(shared)).toBe(false);
    shared.nested.push('Caller change');
    expect(attrs.first.nested).toHaveLength(2);
    expect(attrs.second.nested).toHaveLength(2);
  });

  it('still rejects real object/array cycles and preserves non-portable instance identity', () => {
    const object: Record<string, unknown> = {}; object.self = object;
    const array: unknown[] = []; array.push(array);
    expect(() => freezeAttributes({ value: object })).toThrow('cannot contain circular values');
    expect(() => freezeAttributes({ value: array })).toThrow('cannot contain circular values');
    expect(isDeeplyImmutable(Object.freeze(object))).toBe(false);
    expect(isDeeplyImmutable(Object.freeze(array))).toBe(false);
    class MutableState { value = 'Original'; }
    const state = new MutableState();
    const attrs = freezeAttributes({ state });
    expect(attrs.state).toBe(state);
    expect(Object.isFrozen(state)).toBe(false);
    state.value = 'Changed';
    expect((attrs.state as MutableState).value).toBe('Changed');
  });
});

describe('native model snapshot integrity', () => {
  it('compares shared sibling identity without invoking deep equality on every block', () => {
    const schema = new Schema(CoreSchemaSpec);
    const doc = schema.node('doc', {}, Array.from({ length: 1000 }, () =>
      schema.node('paragraph', {}, [schema.text('Original')])));
    const content = [...doc.content];
    content[999] = content[999]!.copy([schema.text('Changed')]);
    const edited = doc.copy(content);
    const eq = vi.spyOn(Node.prototype, 'eq');
    let equal; let calls;
    try { equal = doc.eq(edited); calls = eq.mock.calls.length; }
    finally { eq.mockRestore(); }
    expect(equal).toBe(false);
    expect(calls).toBe(3);
    expect(doc.eq(schema.nodeFromJSON(doc.toJSON()))).toBe(true);
    expect(doc.eq(doc.withAttrs({ title: 'Different' }))).toBe(false);
    const marked = [...doc.content];
    marked[999] = marked[999]!.copy([schema.text('Original', [schema.mark('em')])]);
    expect(doc.eq(doc.copy(marked))).toBe(false);
    expect(doc.eq(new Schema(CoreSchemaSpec).nodeFromJSON(doc.toJSON()))).toBe(false);
  });

  it('validates edited shared documents without per-child map allocations', () => {
    const schema = new Schema(CoreSchemaSpec);
    const doc = schema.node('doc', {}, Array.from({ length: 1000 }, () =>
      schema.node('paragraph', {}, [schema.text('Original')])));
    schema.validate(doc);
    const content = [...doc.content];
    content[999] = content[999]!.copy([schema.text('Changed')]);
    const edited = doc.copy(content);
    const map = vi.spyOn(Array.prototype, 'map');
    let allocations;
    try { schema.validate(edited); allocations = map.mock.calls.length; }
    finally { map.mockRestore(); }
    expect(allocations).toBe(0);
    expect(edited.child(0)).toBe(doc.child(0));
    expect(edited.child(999).textContent).toBe('Changed');
  });

  it('revalidates mutable host attributes and checks siblings after an uncacheable child', () => {
    const schema = new Schema({ nodes: {
      doc: { content: 'block*' }, text: { inline: true },
      paragraph: { group: 'block', content: 'text*', attrs: {
        hostDate: { default: undefined, validate: value => value instanceof Date && value.getTime() === 0 },
      } },
    } });
    const date = new Date(0);
    const mutable = schema.node('paragraph', { hostDate: date }, [schema.text('Host value')]);
    const doc = schema.node('doc', {}, [mutable]);
    schema.validate(doc);
    date.setTime(1);
    expect(() => schema.validate(doc)).toThrow('Invalid value for attribute: hostDate');
    date.setTime(0);
    const foreign = new Schema(CoreSchemaSpec);
    const bad = schema.node('doc', {}, [mutable, foreign.node('paragraph', {}, [foreign.text('Foreign')])]);
    expect(() => schema.validate(bad)).toThrow('Foreign node at 1.');
  });

  it('reports the exact nested path after siblings and reentrant validation', () => {
    const foreign = new Schema(CoreSchemaSpec);
    const schema = new Schema({
      nodes: {
        doc: { content: 'paragraph+' },
        paragraph: { content: 'text*', validate: () => {
          schema.validate(schema.text('separate validation'));
          return true;
        } },
        text: { inline: true },
      },
    });
    const good = schema.node('paragraph', {}, [schema.text('first')]);
    const bad = schema.node('paragraph', {}, [schema.text('second'), foreign.text('wrong schema')]);
    const document = schema.node('doc', {}, [good, bad]);
    expect(() => schema.validate(document)).toThrow('Foreign node at 1.1.');
    // A cached first sibling must leave the diagnostic path unchanged.
    expect(() => schema.validate(document)).toThrow('Foreign node at 1.1.');
  });

  const fields = ['type', 'attrs', 'content', 'text', 'marks'] as const;
  for (const field of fields) {
    it(`locks the node ${field} field against assignment, deletion and redefinition`, () => {
      const schema = new Schema(CoreSchemaSpec);
      const text = schema.text('Original', [schema.mark('em')]);
      const original = text.toJSON();
      const value = text[field];
      expect(Reflect.set(text, field, null)).toBe(false);
      expect(Reflect.deleteProperty(text, field)).toBe(false);
      expect(Reflect.defineProperty(text, field, { value: null })).toBe(false);
      expect(text[field]).toBe(value);
      expect(text.toJSON()).toEqual(original);
      expect(Object.isFrozen(text)).toBe(true);
    });
  }
  for (const field of ['type', 'attrs'] as const) {
    it(`locks the mark ${field} field`, () => {
      const schema = new Schema(CoreSchemaSpec);
      const mark = schema.mark('link', { href: '/allowed' });
      const original = mark.toJSON();
      expect(Reflect.set(mark, field, null)).toBe(false);
      expect(Reflect.deleteProperty(mark, field)).toBe(false);
      expect(Reflect.defineProperty(mark, field, { value: null })).toBe(false);
      expect(mark.toJSON()).toEqual(original);
      expect(Object.isFrozen(mark)).toBe(true);
    });
  }

  it('cannot change a cached child to a foreign schema, and still rejects genuinely foreign children/marks', () => {
    const schema = new Schema(CoreSchemaSpec);
    const foreign = new Schema(CoreSchemaSpec);
    const text = schema.text('Owned');
    schema.validate(schema.node('doc', {}, [schema.node('paragraph', {}, [text])]));
    expect(Reflect.set(text, 'type', foreign.nodes.text)).toBe(false);
    expect(() => schema.validate(schema.node('doc', {}, [schema.node('paragraph', {}, [text])]))).not.toThrow();
    expect(() => schema.validate(schema.node('doc', {}, [schema.node('paragraph', {}, [foreign.text('Foreign')])]))).toThrow('Foreign node');
    expect(() => schema.validate(schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('Foreign mark', [foreign.mark('em')])])]))).toThrow('Foreign mark');
  });

  it('preserves old state, normal editing, one-step undo/redo and native JSON reopening after attempted mutation', () => {
    const update = vi.fn();
    const editor = createEditor({
      schema: CoreSchemaSpec, plugins: [createHistoryPlugin()], onUpdate: update,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original' }] }] },
    });
    try {
      const snapshot = editor.state;
      const before = snapshot.doc.toJSON();
      expect(Reflect.set(snapshot.doc.child(0).child(0), 'text', 'Tampered')).toBe(false);
      expect(Reflect.set(snapshot.doc, 'content', [])).toBe(false);
      expect(update).not.toHaveBeenCalled();
      editor.dispatch(editor.state.createTransaction().setSelection(new Selection([0, 0], 8)));
      expect(insertText(editor, '!')).toBe(true);
      expect(editor.getText()).toBe('Original!');
      expect(snapshot.doc.toJSON()).toEqual(before);
      expect(undo(editor)).toBe(true);
      expect(editor.getText()).toBe('Original');
      expect(redo(editor)).toBe(true);
      expect(editor.getText()).toBe('Original!');
      expect(editor.state.schema.nodeFromJSON(editor.getJSON()).toJSON()).toEqual(editor.getJSON());
    } finally { editor.destroy(); }
  });

  it('keeps functional update methods usable without modifying their original node', () => {
    const schema = new Schema(CoreSchemaSpec);
    const original = schema.text('Original');
    expect(original.withText('Changed').text).toBe('Changed');
    expect(original.withMarks([schema.mark('strong')]).marks[0].type.name).toBe('strong');
    const paragraph = schema.node('paragraph', {}, [original]);
    expect(paragraph.withAttrs({ align: 'right' }).attrs.align).toBe('right');
    expect(paragraph.copy([schema.text('Replacement')]).textContent).toBe('Replacement');
    expect(original.text).toBe('Original');
    expect(original.marks).toEqual([]);
    expect(paragraph.attrs.align).toBe('left');
  });

  it('does not cache mutable non-portable values merely because their containing node is frozen', () => {
    class MutableFlag { valid = true; }
    const schema = new Schema({ nodes: {
      doc: { content: 'widget' }, text: { inline: true },
      widget: { attrs: { state: { validate: value => value instanceof MutableFlag } },
        validate: node => (node.attrs.state as MutableFlag).valid },
    } });
    const flag = new MutableFlag();
    const doc = schema.node('doc', {}, [schema.node('widget', { state: flag })]);
    schema.validate(doc);
    flag.valid = false;
    expect(() => schema.validate(doc)).toThrow('Invalid node invariant: widget');
  });
});

describe('owned portable model attributes', () => {
  it('retains native text attributes and validates supplied values rather than replacing them with defaults on reopen', () => {
    const schema = new Schema({ nodes: {
      doc: { content: 'paragraph' }, paragraph: { content: 'text*' },
      text: { inline: true, attrs: { sourceLanguage: { validate: value => value === 'verbatim' } } },
    } });
    const text = schema.nodes.text.create({ sourceLanguage: 'verbatim', metadata: { origin: 'author' } }, [], 'Literal\r\n\u200b');
    const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [text])]);
    expect(schema.nodeFromJSON(JSON.parse(JSON.stringify(doc.toJSON()))).toJSON()).toEqual(doc.toJSON());
    expect(() => schema.nodeFromJSON({ type: 'text', text: 'Literal', attrs: { sourceLanguage: 'wrong' } })).toThrow('Invalid value for attribute: sourceLanguage');
  });

  const keys = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf',
    'isPrototypeOf', 'propertyIsEnumerable', '__defineGetter__', '__defineSetter__',
    '__lookupGetter__', '__lookupSetter__', 'toLocaleString', 'toJSON', 'metadata', '', '标签'];
  const values = [null, false, 0, 'literal\u200b\r\ntext',
    JSON.parse('{"constructor":"nested","__proto__":{"ordinary":true}}'), ['α', '\ufeff', 'line\r\nend']];
  for (const key of keys) {
    it(`retains own ${JSON.stringify(key)} data in node/mark attributes and native JSON reopening`, () => {
      const schema = new Schema(CoreSchemaSpec);
      for (const value of values) {
        const supplied = Object.fromEntries([[key, value]]);
        const paragraph = schema.node('paragraph', supplied, [schema.text('Text')]);
        const mark = schema.mark('em', supplied);
        const text = schema.text('Literal\r\n\u200b').withAttrs(supplied);
        for (const [actual, expected] of [
          [paragraph.attrs, { align: 'left', ...supplied }],
          [mark.attrs, supplied],
          [schema.nodeFromJSON(JSON.parse(JSON.stringify(paragraph.toJSON()))).attrs, { align: 'left', ...supplied }],
          [schema.markFromJSON(JSON.parse(JSON.stringify(mark.toJSON()))).attrs, supplied],
          [text.attrs, supplied],
          [schema.nodeFromJSON(JSON.parse(JSON.stringify(text.toJSON()))).attrs, supplied],
        ]) {
          expect(actual).toEqual(expected);
          expect(Object.hasOwn(actual, key)).toBe(true);
          expect(Object.getPrototypeOf(actual)).toBe(Object.prototype);
          expect(Object.isFrozen(actual)).toBe(true);
        }
      }
    });
  }

  it('does not read inherited supplied attributes as default overrides or required values', () => {
    const schema = new Schema(CoreSchemaSpec);
    const heading = schema.node('heading', Object.create({ level: 6, align: 'right' }), [schema.text('Title')]);
    expect(heading.attrs).toMatchObject({ level: 1, align: 'left' });
    expect(() => schema.mark('link', Object.create({ href: '/inherited' }))).toThrow('Missing required attribute: href');
    expect(() => schema.node('image_super', Object.create({ src: '/inherited.png' }))).toThrow('Invalid value for attribute: src');
    const required = new Schema({ nodes: {
      doc: { content: 'widget' }, text: { inline: true }, widget: { attrs: { value: {} } },
    } });
    expect(() => required.node('widget', Object.create({ value: 'Inherited' }))).toThrow('Missing required attribute: value');
    expect(schema.mark('em', Object.create({ unknown: 'inherited' })).attrs).toEqual({});
  });

  it('validates declared reserved keys, uses their own defaults and preserves explicit optional absence', () => {
    const attrs = Object.fromEntries(keys.map(key => [key, { default: 'Default', validate: (value: unknown) => typeof value === 'string' }]));
    const schema = new Schema({ nodes: {
      doc: { content: 'widget' }, text: { inline: true }, widget: { attrs },
    }, marks: { tag: { attrs }, optional: { attrs: { value: { default: undefined } } } } });
    const expected = Object.fromEntries(keys.map(key => [key, 'Default']));
    expect(schema.node('widget').attrs).toEqual(expected);
    expect(schema.mark('tag').attrs).toEqual(expected);
    for (const key of keys) {
      expect(schema.node('widget', Object.fromEntries([[key, 'Own']])).attrs[key]).toBe('Own');
      expect(schema.mark('tag', Object.fromEntries([[key, 'Own']])).attrs[key]).toBe('Own');
      expect(() => schema.node('widget', Object.fromEntries([[key, false]]))).toThrow('Invalid value for attribute');
      expect(() => schema.mark('tag', Object.fromEntries([[key, false]]))).toThrow('Invalid value for attribute');
    }
    expect(schema.mark('optional').attrs).toEqual({});
    expect(Object.hasOwn(schema.mark('optional').attrs, 'value')).toBe(false);
  });
});
