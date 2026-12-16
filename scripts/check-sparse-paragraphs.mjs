// Run against a local library build. This diagnostic never connects to a provider.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';
import { sparseExperiment } from './sparse-paragraph-experiment.mjs';
const core = await import(pathToFileURL(resolve(process.argv[2] ?? 'dist', 'index.js')).href);
const publicPaste = process.argv.includes('--retained-paste');
const experiment = publicPaste
  ? await import(pathToFileURL(resolve(process.argv[2] ?? 'dist', 'yjs.js')).href)
  : sparseExperiment(core, Y);
const block = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const open = (document, seed) => {
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    experiment.createYjsCollaborationExtension({
      document, captureTimeout: 0,
      user: { id: String(document.clientID), name: 'Author', color: '#7048e8' },
    }),
  ]);
  const editor = core.createEditor({
    schema: kit.schema,
    plugins: kit.plugins,
    ...(seed
      ? { content: { type: 'doc', content: Array.isArray(seed) ? seed : ['A', 'B', 'C'].map(block) } }
      : {}),
  });
  assert.equal(
    core.getCollaborationState(editor).status,
    'connected',
    core.getCollaborationState(editor).error?.message
  );
  return editor;
};
const send = (a, b) => Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
const insert = (editor, i, ...strings) =>
  editor.dispatch(
    editor.createTransaction().replace(
      i,
      i,
      strings.map((text) => editor.state.schema.nodeFromJSON(block(text)))
    )
  );
const remove = (editor, i) => editor.dispatch(editor.createTransaction().replace(i, i + 1, []));
const type = (editor, i) => editor.dispatch(editor.createTransaction().insertText([i, 0], 1, '!'));
const undo = (editor) => assert.ok(core.undoCollaboration(editor));
const redo = (editor) => assert.ok(core.redoCollaboration(editor));
const content = (editor) => editor.state.doc.content.map((n) => n.textContent);
function pair(reverse, run, seed = true) {
  const a = new Y.Doc(),
    b = new Y.Doc();
  a.clientID = 101;
  b.clientID = 202;
  const left = open(a, seed);
  send(a, b);
  const right = open(b, false);
  const sync = (expected) => {
    if (reverse) {
      send(b, a);
      send(a, b);
    } else {
      send(a, b);
      send(b, a);
    }
    assert.deepEqual(left.getJSON(), right.getJSON());
    for (const editor of [left, right])
      assert.equal(
        core.getCollaborationState(editor).status,
        'connected',
        core.getCollaborationState(editor).error?.message
      );
    if (expected) assert.deepEqual(content(left), expected);
    const copy = new Y.Doc();
    try {
      send(a, copy);
      const reopened = open(copy, false);
      try {
        assert.deepEqual(reopened.getJSON(), left.getJSON());
      } finally {
        reopened.destroy();
      }
    } finally {
      copy.destroy();
    }
    return content(left);
  };
  try {
    run(left, right, sync, a);
  } finally {
    left.destroy();
    right.destroy();
    a.destroy();
    b.destroy();
  }
}
function caret(editor, index, offset, leaf = 0) {
  editor.dispatch(editor.createTransaction().setSelection(core.Selection.cursor([index, leaf], offset)));
}
function mark(editor, range, name, attrs) {
  const [start, from, end, to] = range;
  editor.dispatch(editor.createTransaction().setSelection(core.Selection.range([1, start], from, [1, end], to)));
  assert.ok(core.setMark(editor, name, attrs));
}
const marked = (editor) =>
  editor.getJSON().content[1].content.map((leaf) => [leaf.text, ...(leaf.marks ?? []).map((m) => m.type)]);
const cell = (editor, r, c, offset = 0) =>
  editor.dispatch(editor.createTransaction().setSelection(core.Selection.cursor([1, r, c, 0, 0], offset)));
const grid = (editor) =>
  editor.state.doc.child(1).content.map((row) => row.content.map((item) => item.textContent));
if (!publicPaste) for (const version of [1, 2]) {
  // Recreate the original layouts on an otherwise plain seed.
  const doc = new Y.Doc();
  try {
    open(doc, true).destroy();
    const gate = doc.getArray('experiment:gate');
    assert.match(gate.get(0), /^compact-v3:/);
    gate.delete(0, 1);
    gate.push(['compact-v' + version + ':' + crypto.randomUUID()]);
    const layouts = doc.getMap('experiment:layouts');
    layouts.set('0/unit', '["pt"]');
    if (version === 1) layouts.set('0/spacingBefore', '[4,7,"both",null,null]');
    else {
      layouts.set('0/spacingBefore', '[4,true]');
      layouts.set('0/spacingAfter', '[7,true]');
    }
    const editor = open(doc, false);
    try {
      const attrs = editor.state.doc.child(0).attrs;
      assert.deepEqual(attrs.layout, { unit: 'pt', spacingBefore: 4, spacingAfter: 7, innerSpacing: 'both' });
      editor.dispatch(editor.createTransaction().setNodeAttrs([0], {
        ...attrs, layout: { ...attrs.layout, spacingAfter: 9 },
      }));
      assert.equal(layouts.get('0/spacingBefore'), version === 1 ? '[4,9,"both",null,null]' : '[4,true]');
      assert.equal(layouts.get('0/spacingAfter'), version === 1 ? undefined : '[9,true]');
      assert.equal(layouts.size, version === 1 ? 2 : 3);
    } finally { editor.destroy(); }
  } finally { doc.destroy(); }
}

for (const reverse of [false, true]) {
  pair(
    reverse,
    (left, right, sync) => {
      caret(left, 0, 0);
      const slice = left.state.schema.nodeFromJSON({
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] },
        ],
      });
      assert.ok(core.insertDocument(left, slice));
      right.dispatch(right.createTransaction().insertText([0, 0], 0, '!'));
      const merged = sync();
      assert.ok(['Title!', '!Title'].includes(merged[0]));
      assert.deepEqual(merged.slice(1), ['Body', 'Tail']);
      right.dispatch(right.createTransaction().insertText([1, 0], 4, '?'));
      const expected = [merged[0], 'Body?', 'Tail'];
      sync(expected);
      for (let cycle = 0; cycle < 2; cycle++) {
        undo(left);
        sync(['!', 'Tail']);
        assert.equal(left.state.doc.child(0).type.name, 'paragraph');
        redo(left);
        sync(expected);
        assert.equal(left.state.doc.child(0).type.name, 'heading');
        assert.equal(right.state.doc.child(1).child(0).marks[0].type.name, 'strong');
      }
      undo(right);
      sync(merged);
      undo(right);
      sync(['Title', 'Body', 'Tail']);
    },
    [block(''), block('Tail')]
  );
  for (const mode of ['inline', 'blocks', 'whole', 'marked']) {
    const whole = mode === 'whole', marked = mode === 'marked', inline = mode === 'inline';
    pair(
      reverse,
      (left, right, sync) => {
        const from = whole ? 0 : 2;
        const selection = core.Selection.range([0, 0], from, [0, marked ? 1 : 0], marked ? 1 : 4);
        left.dispatch(left.createTransaction().setSelection(selection));
        const bold = { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] };
        const slice = left.state.schema.nodeFromJSON({
          type: 'doc', content: inline ? [bold] : [block('Title'), bold],
        });
        assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
        const state = core.getCollaborationState(left);
        assert.equal(state.status, 'connected', mode + ' ' + state.error?.message);
        right.dispatch(right.createTransaction().insertText([0, marked ? 1 : 0], whole ? 2 : marked ? 2 : 5, '!'));
        if (marked) assert.equal(left.state.doc.child(3).child(0).text, 'CD');
        const merged = sync();
        if (whole) {
          assert.ok(['Title!', '!Title'].includes(merged[0]));
          assert.deepEqual(merged.slice(1), ['Body', 'Tail']);
        } else assert.deepEqual(merged, inline ? ['ABBodyC!D', 'Tail'] : ['AB', 'Title', 'Body', 'C!D', 'Tail']);
        for (let cycle = 0; cycle < 2; cycle++) {
          undo(left);
          sync([whole ? 'AB!CD' : 'ABxxC!D', 'Tail']);
          if (marked) assert.equal(left.state.doc.child(0).child(1).marks[0].type.name, 'em');
          redo(left);
          sync(merged);
          assert.equal(left.state.doc.child(inline ? 0 : whole ? 1 : 2).child(inline ? 1 : 0).marks[0].type.name, 'strong');
        }
        undo(right);
        sync(whole ? ['Title', 'Body', 'Tail'] : inline ? ['ABBodyCD', 'Tail'] : ['AB', 'Title', 'Body', 'CD', 'Tail']);
        redo(right);
        sync(merged);
      },
      [marked ? { type: 'paragraph', content: [
        { type: 'text', text: 'ABx' }, { type: 'text', text: 'xCD', marks: [{ type: 'em' }] },
      ] } : block(whole ? 'ABCD' : 'ABxxCD'), block('Tail')]
    );
  }
  for (const starts of [false, true]) for (const inline of [false, true]) {
    const prefix = starts ? '' : 'AB';
    const expected = suffix => inline ? [prefix + 'Body' + suffix, 'Tail'] : [prefix, 'Title', 'Body', suffix, 'Tail'];
    pair(
      reverse,
      (left, right, sync) => {
        left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 0], starts ? 0 : 2, [2, 0], starts ? 0 : 1)));
        const bold = { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] };
        const slice = left.state.schema.nodeFromJSON({
          type: 'doc', content: inline ? [bold] : [block('Title'), bold],
        });
        assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
        const state = core.getCollaborationState(left);
        assert.equal(state.status, 'connected', state.error?.message);
        right.dispatch(right.createTransaction().insertText([1, 0], 6, '?'));
        right.dispatch(right.createTransaction().insertText([2, 0], 2, '!'));
        const merged = expected(starts ? 'xC!D' : 'C!D');
        sync(merged);
        for (let cycle = 0; cycle < 2; cycle++) {
          undo(left);
          sync(['ABx', 'Middle?', 'xC!D', 'Tail']);
          redo(left);
          sync(merged);
          assert.equal(left.state.doc.child(inline ? 0 : 2).child(inline && !starts ? 1 : 0).marks[0].type.name, 'strong');
        }
        undo(right);
        sync(expected(starts ? 'xCD' : 'CD'));
        redo(right);
        sync(merged);
      },
      [block('ABx'), block('Middle'), block('xCD'), block('Tail')]
    );
  }
  for (const embedded of [true, false]) for (const inlinePaste of [true, false]) {
    const attrs = { src: '/figure.png', alt: 'Plot' };
    const original = embedded ? [{ type: 'paragraph', content: [
      { type: 'text', text: 'ABx' }, { type: 'inline_image', attrs }, { type: 'text', text: 'xCD' },
    ] }] : [block('ABx'), { type: 'image_super', attrs }, block('xCD')];
    pair(
      reverse,
      (left, right, sync) => {
        const end = embedded ? [0, 2] : [2, 0], imagePath = embedded ? [0, 1] : [1];
        left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 0], 2, end, 1)));
        const slice = left.state.schema.nodeFromJSON({
          type: 'doc', content: inlinePaste ? [block('Body')] : [block('Title'), block('Body')],
        });
        assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
        const state = core.getCollaborationState(left);
        assert.equal(state.status, 'connected', state.error?.message);
        assert.ok(core.setImageAttributes(right, { alt: 'Edited plot' }, imagePath));
        right.dispatch(right.createTransaction().insertText(end, 2, '!'));
        const expected = inlinePaste ? ['ABBodyC!D', 'Tail'] : ['AB', 'Title', 'Body', 'C!D', 'Tail'];
        sync(expected);
        for (let cycle = 0; cycle < 2; cycle++) {
          undo(left);
          sync();
          const restored = left.state.doc;
          assert.equal((embedded ? restored.child(0).child(1) : restored.child(1)).attrs.alt, 'Edited plot');
          assert.equal(restored.child(end[0]).child(end[1]).text, 'xC!D');
          redo(left);
          sync(expected);
        }
      },
      [...original, block('Tail')]
    );
  }
  for (const list of [false, true]) for (const inlinePaste of [false, true]) {
    const content = [block('ABx'), block('Middle'), block('xCD')];
    const wrapper = list
      ? { type: 'bullet_list', content: [{ type: 'list_item', content }] }
      : { type: 'blockquote', content };
    const parent = list ? [0, 0] : [0];
    pair(
      reverse,
      (left, right, sync) => {
        const paragraphs = () => {
          const root = left.state.doc.child(0);
          assert.equal(root.type.name, wrapper.type);
          assert.equal(left.state.doc.childCount, 2);
          if (list) assert.equal(root.childCount, 1);
          return (list ? root.child(0) : root).content.map(node => node.textContent);
        };
        const end = [...parent, 2, 0];
        left.dispatch(left.createTransaction().setSelection(core.Selection.range([...parent, 0, 0], 2, end, 1)));
        const slice = left.state.schema.nodeFromJSON({
          type: 'doc', content: inlinePaste ? [block('Body')] : [block('Title'), block('Body')],
        });
        assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
        const state = core.getCollaborationState(left);
        assert.equal(state.status, 'connected', state.error?.message);
        right.dispatch(right.createTransaction().insertText(end, 2, '!'));
        sync();
        const expected = inlinePaste ? ['ABBodyC!D'] : ['AB', 'Title', 'Body', 'C!D'];
        assert.deepEqual(paragraphs(), expected);
        undo(left);
        sync();
        assert.deepEqual(paragraphs(), ['ABx', 'Middle', 'xC!D']);
        redo(left);
        sync();
        assert.deepEqual(paragraphs(), expected);
      },
      [wrapper, block('Tail')]
    );
  }
  for (const table of [false, true]) for (const multi of [false, true]) {
    const values = ['ABx', 'Middle', 'xCD', 'Outside'];
    const children = values.map(text => ({ type: table ? 'table_cell' : 'list_item', content: [block(text)] }));
    if (!table) children[2].content.push(block('Continuation'));
    const wrapper = table
      ? { type: 'table', content: [children.slice(0, 2), children.slice(2)].map(content => ({ type: 'table_row', content })) }
      : { type: 'bullet_list', content: children };
    const path = index => table ? [0, Math.floor(index / 2), index % 2, 0, 0] : [0, index, 0, 0];
    pair(reverse, (left, right, sync) => {
      const read = () => {
        const outer = left.state.doc.child(0);
        assert.equal(outer.type.name, wrapper.type);
        assert.equal(left.state.doc.child(1).textContent, 'Tail');
        if (table) assert.deepEqual(outer.content.map(row => row.childCount), [2, 2]);
        const parts = table ? outer.content.flatMap(row => row.content) : outer.content;
        return parts.map(child => child.content.map(p => p.textContent));
      };
      left.dispatch(left.createTransaction().setSelection(core.Selection.range(path(0), 2, path(2), 1)));
      const slice = left.state.schema.nodeFromJSON({
        type: 'doc', content: multi ? [block('Title'), block('Body')] : [block('Body')],
      });
      assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
      const state = core.getCollaborationState(left);
      assert.equal(state.status, 'connected', state.error?.message);
      right.dispatch(right.createTransaction().insertText(path(2), 2, '!'));
      const expected = table
        ? [multi ? ['AB', 'Title', 'Body', ''] : ['ABBody'], [''], ['C!D'], ['Outside']]
        : [multi ? ['AB', 'Title', 'Body', 'C!D', 'Continuation'] : ['ABBodyC!D', 'Continuation'], ['Outside']];
      sync();
      assert.deepEqual(read(), expected);
      undo(left);
      sync();
      assert.deepEqual(read(), [['ABx'], ['Middle'], table ? ['xC!D'] : ['xC!D', 'Continuation'], ['Outside']]);
      redo(left);
      sync();
      assert.deepEqual(read(), expected);
    }, [wrapper, block('Tail')]);
  }
  // Keep both peer brackets outside the replacement in either client order.
  for (const swap of [false, true]) for (const [prefix, suffix, marked] of [
    ['', ''], ['AB', 'CD'], ['', 'CD'], ['AB', ''], ['AB', 'CD', true], ['', '', true],
  ]) {
    const original = marked ? { type: 'paragraph', content: [
      { type: 'text', text: prefix + 'o' }, { type: 'text', text: 'l', marks: [{ type: 'em' }] },
      { type: 'text', text: 'd' + suffix },
    ] } : block(prefix + 'old' + suffix);
    pair(reverse, (left, right, sync) => {
      const [writer, peer] = swap ? [right, left] : [left, right];
      const last = [0, marked ? 2 : 0], end = marked ? 1 : prefix.length + 3;
      writer.dispatch(writer.createTransaction().setSelection(core.Selection.range([0, 0], prefix.length, last, end)));
      const slice = writer.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'new', marks: [{ type: 'strong' }] }, { type: 'text', text: ' text' },
      ] }] });
      assert.ok(writer.runCommandBatch(() => core.insertDocument(writer, slice)));
      peer.dispatch(peer.createTransaction().insertText(last, end, ']'));
      peer.dispatch(peer.createTransaction().insertText([0, 0], prefix.length, '['));
      const check = (pasted, punctuated) => {
        sync([prefix + (punctuated ? '[' : '') + (pasted ? 'new text' : 'old') + ']' + suffix]);
        const bold = writer.state.doc.child(0).content.filter(node => node.marks.some(mark => mark.type.name === 'strong'));
        assert.deepEqual(bold.map(node => node.text), pasted ? ['new'] : []);
        const italic = writer.state.doc.child(0).content.filter(node => node.marks.some(mark => mark.type.name === 'em'));
        assert.deepEqual(italic.map(node => node.text), !pasted && marked ? ['l'] : []);
      };
      check(true, true);
      undo(writer); check(false, true);
      redo(writer); check(true, true);
      undo(peer); check(true, false);
      undo(peer); sync([prefix + 'new text' + suffix]);
      redo(peer); check(true, false);
      redo(peer); check(true, true);
    }, [original]);
  }
  for (const swap of [false, true]) for (const search of [false, true]) {
    pair(reverse, (left, right, sync) => {
      const [writer, peer] = swap ? [right, left] : [left, right];
      if (search) assert.equal(core.replaceAllText(writer, '\ud83c\udf31B', 'new'), 1);
      else {
        writer.dispatch(writer.createTransaction().setSelection(core.Selection.range([0, 0], 1, [0, 0], 4)));
        assert.ok(core.insertText(writer, 'new'));
      }
      peer.dispatch(peer.createTransaction().insertText([0, 0], 4, ']'));
      peer.dispatch(peer.createTransaction().insertText([0, 0], 1, '['));
      sync(['A[new]D']);
      undo(writer); sync(['A[\ud83c\udf31B]D']);
      redo(writer); sync(['A[new]D']);
    }, [block('A\ud83c\udf31BD')]);
  }
  for (const swap of [false, true]) for (const search of [false, true]) {
    // Only the first character of each match shares the opening style.
    // A peer also inserts a separator exactly between adjacent matches.
    pair(reverse, (left, right, sync) => {
      const [writer, peer] = swap ? [right, left] : [left, right];
      if (search) assert.equal(core.replaceAllText(writer, 'old', 'new'), 2);
      else {
        writer.dispatch(writer.createTransaction().setSelection(core.Selection.range([0, 0], 1, [0, 1], 2)));
        assert.ok(core.insertText(writer, 'new'));
      }
      peer.dispatch(peer.createTransaction().insertText([0, 2], 2, ']'));
      peer.dispatch(peer.createTransaction().insertText([0, 1], 2, '|'));
      peer.dispatch(peer.createTransaction().insertText([0, 0], 1, '['));
      const check = (changed) => {
        sync([changed ? (search ? 'A[new|new]Z' : 'A[new|old]Z') : 'A[old|old]Z']);
        const marked = mark => writer.state.doc.child(0).content
          .filter(node => node.marks.some(item => item.type.name === mark)).map(node => node.text).join('');
        assert.equal(marked('strong'), changed ? 'A[new' : 'A[o');
        assert.equal(marked('em'), changed && search ? ']Z' : 'ld]Z');
      };
      check(true);
      undo(writer); check(false);
      redo(writer); check(true);
    }, [{ type: 'paragraph', content: [
      { type: 'text', text: 'Ao', marks: [{ type: 'strong' }] },
      { type: 'text', text: 'ldo' },
      { type: 'text', text: 'ldZ', marks: [{ type: 'em' }] },
    ] }]);
  }
  const directionalSeed = [{ type: 'paragraph', content: [
    { type: 'text', text: 'See ' },
    { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [{ type: 'text', text: 'שלום' }] },
    { type: 'text', text: ' now' },
  ] }, block('Tail')];
  pair(reverse, (left, right, sync) => {
    assert.equal(core.replaceAllText(left, 'ID', 'ISBN'), 4);
    right.dispatch(right.createTransaction().insertText([0, 1, 1], 4, '!'));
    sync(['ISBN ISBN ISBN! ISBN']);
    const phrase = left.state.doc.child(0).child(1);
    assert.equal(phrase.attrs.dir, 'rtl');
    assert.equal(phrase.child(0).marks[0].type.name, 'strong');
    undo(left);
    sync(['ID ID ID! ID']);
    redo(left);
    sync(['ISBN ISBN ISBN! ISBN']);
  }, [{ type: 'paragraph', content: [
    { type: 'text', text: 'ID ' },
    { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [
      { type: 'text', text: 'I', marks: [{ type: 'strong' }] },
      { type: 'text', text: 'D ID' },
    ] },
    { type: 'text', text: ' ID' },
  ] }]);
  for (const [text, at] of [['', 0], ['XY', 0], ['XY', 1], ['XY', 2]]) {
    pair(reverse, (left, right, sync) => {
      const place = (path, offset) =>
        left.dispatch(left.createTransaction().setSelection(core.Selection.cursor(path, offset)));
      place([0, 1, 0], 2);
      assert.ok(core.splitBlock(left));
      place([1, 0, 0], 0);
      assert.ok(core.joinBackward(left));
      if (text) assert.ok(core.insertText(left, text));
      place([0, 2], at);
      sync();
      assert.ok(core.splitBlock(left));
      right.dispatch(right.createTransaction().insertText([0, 3, 0], 2, '!'));
      sync(['See של' + text.slice(0, at), text.slice(at) + 'ום! now', 'Tail']);
      assert.ok(core.insertText(left, 'A'));
      sync(['See של' + text.slice(0, at), 'A' + text.slice(at) + 'ום! now', 'Tail']);
      undo(left);
      sync();
      undo(left);
      sync(['See של' + text + 'ום! now', 'Tail']);
      redo(left);
      sync(['See של' + text.slice(0, at), text.slice(at) + 'ום! now', 'Tail']);
      place([1, 0], 0);
      assert.ok(core.joinBackward(left));
      sync(['See של' + text + 'ום! now', 'Tail']);
      assert.ok(core.insertText(left, 'B'));
      sync(['See של' + text.slice(0, at) + 'B' + text.slice(at) + 'ום! now', 'Tail']);
    }, directionalSeed);
  }
  for (const selected of [false, true]) {
    pair(reverse, (left, right, sync) => {
      const place = (path, at) => left.dispatch(left.createTransaction().setSelection(core.Selection.cursor(path, at)));
      place([0, 1, 0], 2);
      assert.ok(core.splitBlock(left));
      place([1, 0, 0], 0);
      assert.ok(core.joinBackward(left));
      if (selected) {
        assert.ok(core.insertText(left, 'AoldB'));
        left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 2], 1, [0, 2], 4)));
      }
      sync();
      const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'new', marks: [{ type: 'strong' }] }, { type: 'text', text: ' text' },
      ] }] });
      assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
      right.dispatch(right.createTransaction().insertText([0, 3, 0], 2, '!'));
      const check = pasted => {
        const gap = pasted ? (selected ? 'Anew textB' : 'new text') : (selected ? 'AoldB' : '');
        sync(['See של' + gap + 'ום! now', 'Tail']);
        const leaves = left.state.doc.child(0).content;
        assert.deepEqual(leaves.filter(node => node.type.name === 'inline_direction').map(node => node.attrs.dir), ['rtl', 'rtl']);
        assert.deepEqual(leaves.filter(node => node.marks.some(mark => mark.type.name === 'strong')).map(node => node.text), pasted ? ['new'] : []);
      };
      check(true);
      undo(left);
      check(false);
      redo(left);
      check(true);
    }, directionalSeed);
  }
  for (const second of [false, true]) {
    pair(reverse, (left, right, sync) => {
      const first = [0, 1, 0], last = [1, 0, 0];
      left.dispatch(left.createTransaction().setSelection(core.Selection.cursor(first, 2)));
      assert.ok(core.splitBlock(left));
      sync(['See של', 'ום now', 'Tail']);
      const selected = second ? last : first;
      left.dispatch(left.createTransaction().setSelection(core.Selection.range(selected, 0, selected, 2)));
      const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'ABC', marks: [{ type: 'em' }] },
      ] }] });
      assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
      right.dispatch(right.createTransaction().insertText(selected, 2, '!'));
      const check = pasted => {
        const expected = (pasted ? 'ABC' : second ? 'ום' : 'של') + '!';
        sync([second ? 'See של' : 'See ' + expected, second ? expected + ' now' : 'ום now', 'Tail']);
        const span = left.state.doc.child(selected[0]).child(selected[1]);
        assert.equal(span.attrs.dir, 'rtl');
        assert.equal(span.child(0).marks[0]?.type.name, pasted ? 'em' : undefined);
      };
      check(true);
      undo(left);
      check(false);
      redo(left);
      check(true);
    }, directionalSeed);
  }
  for (const intoQuote of [false, true]) pair(reverse, (left, right, sync) => {
    const start = intoQuote ? [0, 0] : [0, 0, 0], end = intoQuote ? [1, 0, 0] : [1, 0];
    left.dispatch(left.createTransaction().setSelection(core.Selection.range(start, 2, end, 1)));
    assert.ok(core.insertPlainText(left, 'first\n\nlast'));
    assert.equal(core.getCollaborationState(left).status, 'connected', core.getCollaborationState(left).error?.message);
    right.dispatch(right.createTransaction().insertText(end, 2, '!'));
    const check = (suffix) => {
      const lines = ['ABfirst', '', 'last' + suffix];
      sync(intoQuote ? [...lines, 'Tail'] : [lines.join('\n'), 'Tail']);
      const parent = intoQuote ? left.state.doc : left.state.doc.child(0);
      assert.equal(parent.type.name, intoQuote ? 'doc' : 'blockquote');
      assert.deepEqual(parent.content.slice(0, 3).map(node => node.textContent), intoQuote ? lines : [lines.join('\n')]);
    };
    check('C!D');
    undo(left);
    sync(['ABx', 'yC!D', 'Tail']);
    assert.equal(left.state.doc.child(intoQuote ? 1 : 0).type.name, 'blockquote');
    redo(left);
    check('C!D');
    undo(right);
    check('CD');
  }, [intoQuote ? block('ABx') : { type: 'blockquote', content: [block('ABx')] },
    intoQuote ? { type: 'blockquote', content: [block('yCD')] } : block('yCD'), block('Tail')]);
  for (const intoQuote of [false, true]) for (const multi of [false, true]) {
    const quote = text => ({ type: 'blockquote', content: text === 'yCD' ? [block(text), block('Continuation')] : [block(text)] });
    const seed = [intoQuote ? block('ABx') : quote('ABx'), intoQuote ? quote('yCD') : block('yCD'), block('Tail')];
    const start = intoQuote ? [0, 0] : [0, 0, 0], end = intoQuote ? [1, 0, 0] : [1, 0];
    pair(reverse, (left, right, sync) => {
      left.dispatch(left.createTransaction().setSelection(core.Selection.range(start, 2, end, 1)));
      const first = { type: 'paragraph', content: [{ type: 'text', text: 'X', marks: [{ type: 'strong' }] }] };
      const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: multi ? [first, block('Y')] : [first] });
      assert.ok(left.runCommandBatch(() => core.insertDocument(left, slice)));
      assert.equal(core.getCollaborationState(left).status, 'connected', core.getCollaborationState(left).error?.message);
      right.dispatch(right.createTransaction().insertText(end, 2, '!'));
      const rest = intoQuote ? ['Continuation', 'Tail'] : ['Tail'];
      const check = () => {
        sync(multi && intoQuote ? ['AB', 'X', 'Y', 'C!D', ...rest] : [multi ? 'ABXYC!D' : 'ABXC!D', ...rest]);
        assert.equal(left.state.doc.child(0).type.name, intoQuote ? 'paragraph' : 'blockquote');
        const parent = intoQuote ? left.state.doc : left.state.doc.child(0);
        assert.equal(parent.child(multi ? 1 : 0).child(multi ? 0 : 1).marks[0]?.type.name, 'strong');
      };
      check();
      undo(left);
      sync(['ABx', intoQuote ? 'yC!DContinuation' : 'yC!D', 'Tail']);
      assert.equal(left.state.doc.child(intoQuote ? 1 : 0).type.name, 'blockquote');
      redo(left);
      check();
      undo(right);
      sync(multi && intoQuote ? ['AB', 'X', 'Y', 'CD', ...rest] : [multi ? 'ABXYCD' : 'ABXCD', ...rest]);
    }, seed);
  }
  for (const [replace, expected] of [
    [core.insertHardBreak, ['ABCD']],
    [core.splitBlock, ['AB', 'CD']],
    [editor => core.insertText(editor, 'new'), ['ABnewCD']],
    [editor => core.insertPlainText(editor, 'new\r\n\r\nlast'), ['ABnew', '', 'lastCD']],
    [editor => core.insertPlainText(editor, '\nline\n'), ['AB', 'line', 'CD']],
  ]) for (const across of [false, true]) pair(reverse, (left, right, sync) => {
    const saved = left.getJSON();
    const selection = core.Selection.range([0, 0], 2, [across ? 1 : 0, 0], across ? 1 : 4);
    left.dispatch(left.createTransaction().setSelection(selection));
    assert.ok(replace(left));
    assert.equal(core.getCollaborationState(left).status, 'connected', core.getCollaborationState(left).error?.message);
    // The compact stream has no character for a zero-width split caret.
    const changed = !publicPaste && across && expected.at(-1) === 'CD'
      ? { type: 'doc', content: expected.map(text => left.state.schema.nodeFromJSON(block(text)).toJSON()) }
      : left.getJSON();
    assert.ok(right.dispatch(right.createTransaction().insertText([across ? 1 : 0, 0], across ? 2 : 5, '!')));
    const check = replaced => {
      sync(replaced ? expected.map(line => line.replace('CD', 'C!D')) : across ? ['ABx', 'yC!D'] : ['ABxyC!D']);
      assert.equal(left.state.doc.child(0).content.some(n => n.type.name === 'hard_break'), replaced && replace === core.insertHardBreak);
    };
    check(true);
    undo(left); check(false);
    redo(left); check(true);
    undo(right); sync(expected);
    assert.deepEqual(left.getJSON(), changed);
    undo(left); sync();
    assert.deepEqual(left.getJSON(), saved);
  }, across ? [block('ABx'), block('yCD')] : [block('ABxyCD')]);
  // History must follow surrounding peer text even if the writer moves
  // the caret before Undo and Redo.
  pair(reverse, (left, right, sync) => {
    const select = core.Selection.range([0, 0], 3, [1, 0], 2);
    left.dispatch(left.createTransaction().setSelection(select));
    assert.ok(core.insertPlainText(left, 'first\n\nlast'));
    assert.ok(right.dispatch(right.createTransaction().insertText([0, 0], 1, '!')));
    sync(['w!atfirst', '', 'lastll']);
    caret(left, 0, 0);
    undo(left);
    sync(['w!ater', 'fall']);
    assert.ok(left.state.selection.eq(core.Selection.range([0, 0], 4, [1, 0], 2)));
    caret(left, 0, 0);
    redo(left);
    sync(['w!atfirst', '', 'lastll']);
    assert.ok(core.insertText(left, 'Z'));
    sync(['w!atfirst', '', 'lastZll']);
    undo(right);
    sync(['watfirst', '', 'lastZll']);
  }, [block('water'), block('fall')]);
  pair(reverse, (left, right, sync) => {
    left.dispatch(left.createTransaction().setSelection(new core.NodeSelection(left.state.doc, [1])));
    assert.ok(core.deleteSelection(left));
    assert.equal(core.getCollaborationState(left).status, 'connected', core.getCollaborationState(left).error?.message);
    assert.ok(insert(right, 0, 'Intro'));
    sync(['Intro', 'Before', 'After']);
    caret(left, 0, 0);
    undo(left);
    sync(['Intro', 'Before', '[Image: Plot]', 'After']);
    assert.equal(left.state.selection.kind, 'node');
    assert.deepEqual(left.state.selection.nodePath, [2]);
    assert.equal(left.state.doc.child(2).attrs.alt, 'Plot');
    redo(left);
    sync(['Intro', 'Before', 'After']);
  }, [block('Before'), { type: 'image_super', attrs: { src: '/figure.png', alt: 'Plot' } }, block('After')]);
  for (const kind of ['gap', 'all']) pair(reverse, (left, right, sync) => {
    const doc = left.state.doc;
    const selection = kind === 'all' ? new core.AllSelection(doc)
      : new core.GapSelection(doc, core.nodeRangeAtPath(doc, [1]).from, -1);
    left.dispatch(left.createTransaction().setSelection(selection));
    assert.ok(kind === 'gap' ? core.insertText(left, 'Note') : insert(left, 2, 'Note'));
    assert.ok(insert(right, 0, 'Intro'));
    sync(kind === 'gap' ? ['Intro', 'Before', 'Note', 'After'] : ['Intro', 'Before', 'After', 'Note']);
    caret(left, 0, 0);
    undo(left);
    sync(['Intro', 'Before', 'After']);
    assert.equal(left.state.selection.kind, kind);
    if (kind === 'gap') {
      assert.equal(left.state.selection.position, core.nodeRangeAtPath(left.state.doc, [2]).from);
      assert.equal(left.state.selection.association, -1);
    }
  }, [block('Before'), block('After')]);
  pair(reverse, (left, right, sync) => {
    assert.ok(core.insertTable(left, { rows: 2, columns: 2, headerRow: false }));
    sync();
    const anchor = reverse ? [1, 1, 1] : [1, 0, 0];
    const head = reverse ? [1, 0, 0] : [1, 1, 1];
    left.dispatch(left.createTransaction().setSelection(new core.CellSelection(left.state.doc, anchor, head)));
    assert.ok(core.mergeTableCells(left));
    cell(right, 1, 1);
    assert.ok(core.insertText(right, 'Last'));
    sync();
    assert.deepEqual(grid(left), [['Last'], []]);
    assert.deepEqual(right.state.selection.path, [1, 0, 0, 3, 0]);
    undo(left);
    sync();
    assert.equal(left.state.selection.kind, 'cell');
    assert.deepEqual(left.state.selection.anchorCellPath, anchor);
    assert.deepEqual(left.state.selection.headCellPath, head);
    assert.deepEqual(grid(left), [
      ['', ''],
      ['', 'Last'],
    ]);
    redo(left);
    sync();
    cell(left, 0, 0);
    assert.ok(core.splitTableCell(left));
    sync();
    assert.deepEqual(grid(left), [
      ['Last', ''],
      ['', ''],
    ]);
  });
  if (publicPaste) continue;
  pair(reverse, (left, right, sync) => {
    const set = (editor, path, dir) => {
      editor.dispatch(editor.createTransaction().setSelection(core.Selection.cursor(path, 0)));
      assert.ok(core.setInlineDirection(editor, dir));
    };
    const split = (path, at) => {
      left.dispatch(left.createTransaction().setSelection(core.Selection.cursor(path, at)));
      assert.ok(core.splitBlock(left));
    };
    const check = (...expected) => {
      sync();
      assert.deepEqual(left.state.doc.content.flatMap(block => block.content
        .filter(node => node.type.name === 'inline_direction')
        .map(node => [node.textContent, node.attrs.dir])), expected);
    };
    const first = [0, 1, 0], second = [1, 0, 0];
    set(left, first, 'auto');
    check(['שלום', 'auto']);
    split(first, 2);
    check(['של', 'auto'], ['ום', 'auto']);
    set(left, first, 'rtl');
    set(right, second, 'ltr');
    check(['של', 'rtl'], ['ום', 'ltr']);
    undo(left);
    check(['של', 'auto'], ['ום', 'ltr']);
    undo(right);
    check(['של', 'auto'], ['ום', 'auto']);
    redo(right);
    check(['של', 'auto'], ['ום', 'ltr']);
    split(second, 1);
    check(['של', 'auto'], ['ו', 'ltr'], ['ם', 'ltr']);
    set(right, second, 'rtl');
    check(['של', 'auto'], ['ו', 'rtl'], ['ם', 'ltr']);
    undo(left);
    check(['של', 'auto'], ['ום', 'rtl']);
    redo(left);
    check(['של', 'auto'], ['ו', 'rtl'], ['ם', 'ltr']);
  }, directionalSeed);
  pair(reverse, (left, right, sync) => {
    const path = [0, 1, 0];
    for (const [editor, at] of [[left, 3], [right, 1]]) {
      editor.dispatch(editor.createTransaction().setSelection(core.Selection.cursor(path, at)));
      assert.ok(core.splitBlock(editor));
    }
    sync(['See ש', 'לו', 'ם now', 'Tail']);
    undo(right);
    sync(['See שלו', 'ם now', 'Tail']);
    redo(right);
    sync(['See ש', 'לו', 'ם now', 'Tail']);
    left.dispatch(left.createTransaction().insertText([2, 1], 4, '!'));
    sync(['See ש', 'לו', 'ם now!', 'Tail']);
  }, directionalSeed);
  pair(reverse, (left, right, sync) => {
    const path = [0, 1, 0];
    left.dispatch(left.createTransaction().setSelection(core.Selection.cursor(path, 2)));
    assert.ok(core.splitBlock(left));
    assert.equal(core.getCollaborationState(left).status, 'connected', core.getCollaborationState(left).error?.message);
    right.dispatch(right.createTransaction().insertText(path, 4, '!'));
    sync(['See של', 'ום! now', 'Tail']);
    undo(left);
    sync(['See שלום! now', 'Tail']);
    redo(left);
    sync(['See של', 'ום! now', 'Tail']);
    right.dispatch(right.createTransaction().insertText([1, 0, 0], 1, 'ג'));
    sync(['See של', 'וגם! now', 'Tail']);
    undo(left);
    sync(['See שלוגם! now', 'Tail']);
    redo(left);
    sync(['See של', 'וגם! now', 'Tail']);
    left.dispatch(left.createTransaction().setSelection(core.Selection.cursor([1, 0, 0], 0)));
    assert.ok(core.joinBackward(left));
    right.dispatch(right.createTransaction().insertText([1, 0, 0], 4, '?'));
    sync(['See שלוגם!? now', 'Tail']);
    assert.ok(core.insertText(left, 'X'));
    sync(['See שלXוגם!? now', 'Tail']);
    undo(left);
    sync(['See שלוגם!? now', 'Tail']);
    undo(left);
    sync(['See של', 'וגם!? now', 'Tail']);
  }, directionalSeed);
  pair(reverse, (left, right, sync) => {
    const path = [0, 0, 1, 0];
    const phrase = () => left.getJSON().content[0].content[0].content[1];
    right.dispatch(right.createTransaction().setSelection(core.Selection.cursor(path, 2)));
    left.dispatch(left.createTransaction().insertText(path, 0, 'א'));
    sync(['See אשלום now', 'Tail']);
    assert.deepEqual(right.state.selection.path, path);
    assert.equal(right.state.selection.from, 3);
    right.dispatch(right.createTransaction().insertText(path, 5, '!'));
    left.dispatch(left.createTransaction().setNodeAttrs([0, 0, 1], { dir: 'auto' }));
    sync(['See אשלום! now', 'Tail']);
    assert.equal(phrase().attrs.dir, 'auto');
    undo(left);
    sync(['See אשלום! now', 'Tail']);
    assert.equal(phrase().attrs.dir, 'rtl');
    undo(left);
    sync(['See שלום! now', 'Tail']);
    redo(left);
    sync(['See אשלום! now', 'Tail']);
    left.dispatch(left.createTransaction().setSelection(core.Selection.range(path, 1, path, 3)));
    assert.ok(core.toggleMark(left, 'strong'));
    sync();
    assert.equal(phrase().content[1].marks[0].type, 'strong');
    undo(left);
    sync(['See אשלום! now', 'Tail']);
    left.dispatch(left.createTransaction().insertText(path, 0, 'ב'));
    right.dispatch(right.createTransaction().insertText(path, 6, '?'));
    sync(['See באשלום!? now', 'Tail']);
    undo(left);
    sync(['See אשלום!? now', 'Tail']);
    right.dispatch(right.createTransaction().replaceText(path, 0, 7, ''));
    sync(['See  now', 'Tail']);
    left.dispatch(left.createTransaction().insertText(path, 0, 'שוב'));
    sync(['See שוב now', 'Tail']);
    left.dispatch(left.createTransaction().setSelection(core.Selection.range(path, 1, path, 2)));
    const fragment = left.state.schema.nodeFromJSON({
      type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'אב', marks: [{ type: 'strong' }] },
      ] }],
    });
    assert.ok(left.runCommandBatch(() => core.insertDocument(left, fragment)));
    right.dispatch(right.createTransaction().insertText(path, 3, '!'));
    sync(['See שאבב! now', 'Tail']);
    assert.equal(phrase().content[1].marks[0].type, 'strong');
    undo(left);
    sync(['See שוב! now', 'Tail']);
    redo(left);
    sync(['See שאבב! now', 'Tail']);
    assert.equal(phrase().content[1].marks[0].type, 'strong');
  }, [{ type: 'blockquote', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'See ' },
    { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [{ type: 'text', text: 'שלום' }] },
    { type: 'text', text: ' now' },
  ] }] }, block('Tail')]);
  for (const scopeFirst of [false, true]) {
    const auto = { dir: 'auto', directionGroup: 'opening' };
    const seed = [
      { type: 'direction_scope', attrs: { ...auto, nodeId: 'scope' }, content: [block('123'), block('שלום')] },
      { ...block('Next'), attrs: auto },
    ];
    pair(reverse, (left, right, sync) => {
      const tr = left.createTransaction();
      for (const path of scopeFirst ? [[0], [0, 0], [1]] : [[1], [0, 0], [0]])
        tr.setNodeAttrs(path, { dir: path.length > 1 || path[0] ? 'ltr' : 'rtl', directionGroup: undefined });
      assert.ok(left.dispatch(tr));
      assert.ok(right.dispatch(right.createTransaction().insertText([0, 0, 0], 0, 'A')));
      const check = (changed) => {
        sync(['A123שלום', 'Next']);
        const [scope, next] = left.getJSON().content;
        assert.deepEqual(scope.attrs, { nodeId: 'scope', ...(changed ? { dir: 'rtl' } : auto) });
        assert.deepEqual(scope.content[0].attrs, { align: 'left', ...(changed ? { dir: 'ltr' } : {}) });
        assert.deepEqual(next.attrs, { align: 'left', ...(changed ? { dir: 'ltr' } : auto) });
      };
      check(true);
      undo(left);
      check(false);
      redo(left);
      check(true);
    }, seed);
  }
  pair(reverse, (left, right, sync) => {
    const set = (editor, layout) => {
      const attrs = { ...editor.state.doc.child(0).attrs, layout: { unit: 'pt', ...layout } };
      assert.ok(editor.dispatch(editor.createTransaction().setNodeAttrs([0], attrs)));
    };
    const check = layout => {
      sync();
      assert.deepEqual(left.getJSON().content[0].attrs.layout, { unit: 'pt', ...layout });
    };
    const before = { spacingBefore: 0, innerSpacing: 'before' };
    const after = { spacingAfter: 12, innerSpacing: 'after' };
    set(left, before);
    set(right, after);
    check({ spacingBefore: 0, spacingAfter: 12, innerSpacing: 'both' });
    undo(left);
    check(after);
    redo(left);
    check({ spacingBefore: 0, spacingAfter: 12, innerSpacing: 'both' });
    set(left, { spacingAfter: 12, spacingGroup: 'Body', contextualSpacing: true });
    set(right, { spacingBefore: 0, spacingAfter: 18, innerSpacing: 'both' });
    check({ spacingAfter: 18, spacingGroup: 'Body', contextualSpacing: true });
    set(left, { spacingAfter: 18 });
    check({ spacingAfter: 18 });
    set(left, { spacingAfter: 18, spacingGroup: 'Body' });
    check({ spacingAfter: 18, spacingGroup: 'Body' });
    set(right, { spacingAfter: 18 });
    set(left, { spacingAfter: 24, spacingGroup: 'Body' });
    check({ spacingAfter: 24 });
  });
  pair(reverse, (left, right, sync) => {
    const update = (editor, attrs) => {
      const current = editor.state.doc.child(0).attrs;
      const layout = { ...current.layout, ...attrs };
      for (const name of Object.keys(layout)) if (layout[name] === undefined) delete layout[name];
      assert.ok(editor.dispatch(editor.createTransaction().setNodeAttrs([0], { ...current, layout })));
    };
    const check = fields => {
      sync();
      assert.deepEqual(left.state.doc.child(0).attrs.layout, { unit: 'pt', ...fields });
    };
    const margins = { spacingBefore: 6, spacingAfter: 12 };
    update(left, { spacingAfter: 12 });
    update(right, { spacingBefore: 6 });
    check(margins);
    update(left, { firstLineIndent: 8 });
    update(right, { hangingIndent: 6 });
    sync();
    const winner = left.state.doc.child(0).attrs.layout.firstLineIndent ? left : right;
    const loser = winner === left ? right : left;
    const indent = editor => editor === left ? { firstLineIndent: 8 } : { hangingIndent: 6 };
    check({ ...margins, ...indent(winner) });
    undo(loser);
    check({ ...margins, ...indent(winner) });
    redo(loser);
    check({ ...margins, ...indent(winner) });
    undo(winner);
    check({ ...margins, ...indent(loser) });
    undo(loser);
    check(margins);
    redo(winner);
    check({ ...margins, ...indent(winner) });
    update(loser, { firstLineIndent: undefined, hangingIndent: undefined });
    check(margins);
    update(winner, { firstLineIndent: 9 });
    check({ ...margins, firstLineIndent: 9 });
    update(winner, { firstLineIndent: 10 });
    check({ ...margins, firstLineIndent: 10 });
    undo(winner);
    check({ ...margins, firstLineIndent: 9 });
    undo(winner);
    check(margins);
    undo(loser);
    check({ ...margins, ...indent(winner) });
  }, [{ ...block('First'), attrs: { layout: { unit: 'pt' } } }]);
  pair(reverse, (left, right, sync) => {
    const spacing = { unit: 'pt', innerSpacing: 'both', spacingBefore: 4, spacingAfter: 4 };
    const paging = { unit: 'pt', keepLinesTogether: true };
    const apply = (editor, layout) => {
      const tr = editor.createTransaction();
      for (const index of [0, 1]) tr.setNodeAttrs([index], { ...editor.state.doc.child(index).attrs, layout });
      assert.ok(editor.dispatch(tr));
    };
    const check = (expected) => {
      sync();
      for (const i of [0, 1]) assert.deepEqual(left.getJSON().content[i].attrs?.layout, expected);
    };
    apply(left, spacing);
    apply(right, paging);
    check({ ...spacing, ...paging });
    undo(left);
    check(paging);
    redo(left);
    check({ ...spacing, ...paging });
    apply(left, undefined);
    type(right, 1);
    check(undefined);
    undo(left);
    check({ ...spacing, ...paging });
    assert.equal(left.state.doc.child(1).textContent, 'B!');
    const exact = { unit: 'pt', lineHeight: 18, lineHeightUnit: 'pt', lineHeightRule: 'exact', firstLineIndent: 5 };
    const normal = { unit: 'pt', lineHeightRule: 'normal', hangingIndent: 7 };
    apply(left, exact);
    apply(right, normal);
    sync();
    for (const { attrs: { layout } } of left.getJSON().content.slice(0, 2)) {
      assert.deepEqual(layout, layout.lineHeight ? exact : normal);
    }
  });
  for (const offset of [0, 2, 4])
    pair(
      reverse,
      (left, right, sync) => {
        caret(left, 0, offset);
        const slice = left.state.schema.nodeFromJSON({
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
            { type: 'blockquote', content: [block('Quote')] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] },
          ],
        });
        assert.ok(core.insertDocument(left, slice));
        right.dispatch(right.createTransaction().insertText([0, 0], 3, '!'));
        const cut = offset === 4 ? 5 : offset;
        const expected = ['ABC!D'.slice(0, cut), 'Title', 'Quote', 'Body', 'ABC!D'.slice(cut), 'Tail'];
        sync(expected);
        assert.equal(right.state.doc.child(2).type.name, 'blockquote');
        assert.equal(right.state.doc.child(3).child(0).marks[0].type.name, 'strong');
        right.dispatch(right.createTransaction().insertText([3, 0], 4, '?'));
        expected[3] = 'Body?';
        sync(expected);
        undo(left);
        sync(['ABC!D', 'Tail']);
        redo(left);
        sync(expected);
        undo(right);
        expected[3] = 'Body';
        sync(expected);
        undo(right);
        sync(['ABCD'.slice(0, offset), 'Title', 'Quote', 'Body', 'ABCD'.slice(offset), 'Tail']);
      },
      [block('ABCD'), block('Tail')]
    );
  const icon = { src: '/figure.png', alt: 'Plot', width: '2em', height: '1em' };
  pair(
    reverse,
    (left, right, sync) => {
      caret(left, 1, 2);
      const slice = left.state.schema.nodeFromJSON({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'AB', marks: [{ type: 'strong' }] },
              { type: 'inline_image', attrs: icon },
              { type: 'text', text: 'CD', marks: [{ type: 'em' }] },
            ],
          },
        ],
      });
      assert.ok(core.insertDocument(left, slice));
      right.dispatch(right.createTransaction().insertText([1, 0], 3, '!'));
      sync();
      const parts = () =>
        left.state.doc.child(1).content.map((n) => [n.text ?? n.attrs.alt, ...n.marks.map((m) => m.type.name)]);
      const expected = [['AB'], ['AB', 'strong'], ['Plot'], ['CD', 'em'], ['C!D']];
      assert.deepEqual(parts(), expected);
      undo(left);
      sync(['A', 'ABC!D', 'Z']);
      redo(left);
      sync();
      assert.deepEqual(parts(), expected);
    },
    [block('A'), block('ABCD'), block('Z')]
  );
  pair(
    reverse,
    (left, right, sync) => {
      caret(left, 1, 2);
      assert.ok(core.insertInlineImage(left, icon));
      right.dispatch(right.createTransaction().insertText([1, 0], 4, '!'));
      sync();
      const parts = () => left.state.doc.child(1).content.map((n) => n.text ?? n.attrs.alt);
      assert.deepEqual(parts(), ['AB', 'Plot', 'CD!']);
      assert.ok(core.setImageAttributes(left, { alt: 'Revised' }, [1, 1]));
      assert.ok(core.setImageAttributes(right, { width: '3em' }, [1, 1]));
      sync();
      assert.equal(left.state.doc.child(1).child(1).attrs.width, '3em');
      assert.deepEqual(parts(), ['AB', 'Revised', 'CD!']);
      undo(left);
      sync();
      assert.deepEqual(parts(), ['AB', 'Plot', 'CD!']);
      redo(left);
      sync();
      caret(left, 1, 0, 2);
      assert.ok(core.deleteBackward(left));
      sync();
      assert.equal(left.state.doc.child(1).textContent, 'ABCD!');
      undo(left);
      sync();
      assert.deepEqual(parts(), ['AB', 'Revised', 'CD!']);
      assert.equal(left.state.doc.child(1).child(1).attrs.width, '3em');
      caret(left, 1, 1, 2);
      assert.ok(core.splitBlock(left));
      assert.ok(core.setImageAttributes(right, { alt: 'Split' }, [1, 1]));
      sync();
      assert.deepEqual(parts(), ['AB', 'Split', 'C']);
      assert.equal(right.state.doc.child(2).textContent, 'D!');
      undo(left);
      sync();
      assert.deepEqual(parts(), ['AB', 'Split', 'CD!']);
    },
    [block('A'), block('ABCD'), block('Z')]
  );
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 1);
    assert.ok(core.insertInlineImage(left, icon));
    sync();
    assert.equal(right.state.doc.child(1).child(2).text, '');
    caret(right, 1, 0, 2);
    assert.ok(core.insertText(right, 'next'));
    sync();
    assert.equal(left.state.doc.child(1).child(2).text, 'next');
    undo(right);
    sync();
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync();
    assert.equal(right.state.doc.child(1).child(1).attrs.alt, 'Plot');
  });
  pair(reverse, (left, right, sync, source) => {
    assert.ok(core.insertTable(left, { rows: 2, columns: 2 }));
    sync();
    cell(left, 0, 0);
    cell(right, 1, 0);
    assert.ok(core.addTableRow(left));
    assert.ok(core.addTableColumn(right));
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', ''],
      ['', '', ''],
    ]);
    cell(left, 1, 1);
    cell(right, 1, 1);
    assert.ok(core.insertText(left, 'L'));
    assert.ok(core.insertText(right, 'R'));
    sync();
    const both = grid(left)[1][1];
    assert.ok(both === 'LR' || both === 'RL');
    undo(left);
    sync();
    assert.equal(grid(left)[1][1], 'R');
    undo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', ''],
    ]);
    redo(left);
    sync();
    assert.equal(grid(left)[1][1], 'R');
    redo(left);
    sync();
    assert.equal(grid(left)[1][1], both);
    cell(left, 1, 1);
    assert.ok(core.addTableColumn(left, 'before'));
    sync();
    assert.deepEqual(grid(left), [
      ['', '', '', ''],
      ['', '', both, ''],
      ['', '', '', ''],
    ]);
    cell(left, 1, 1);
    assert.ok(core.insertText(left, 'before'));
    sync();
    assert.deepEqual(grid(left)[1], ['', 'before', both, '']);
    undo(left);
    sync();
    undo(left);
    sync();
    assert.equal(grid(left)[1][1], both);
    cell(right, 1, 1);
    assert.ok(core.deleteTableColumn(right));
    sync();
    assert.deepEqual(grid(left), [
      ['', ''],
      ['', ''],
      ['', ''],
    ]);
    undo(right);
    sync();
    assert.equal(grid(left)[1][1], both);
    const copy = new Y.Doc();
    send(source, copy);
    const reopened = open(copy, false);
    try {
      cell(reopened, 1, 1, both.length);
      assert.ok(core.insertText(reopened, '!'));
      send(copy, source);
      sync();
      assert.equal(grid(right)[1][1], both + '!');
      undo(reopened);
      send(copy, source);
      sync();
      assert.equal(grid(right)[1][1], both);
    } finally {
      reopened.destroy();
      copy.destroy();
    }
  });
  pair(reverse, (left, right, sync) => {
    assert.ok(core.insertTable(left, { rows: 2, columns: 2 }));
    sync();
    cell(left, 1, 0);
    cell(right, 1, 1);
    assert.ok(core.addTableColumn(left, 'before'));
    assert.ok(core.addTableColumn(right, 'after'));
    assert.ok(core.insertText(left, 'Left'));
    assert.ok(core.insertText(right, 'Right'));
    sync();
    assert.equal(left.state.doc.childCount, 4);
    assert.deepEqual(grid(left), [
      ['', '', '', ''],
      ['Left', '', '', 'Right'],
    ]);
    undo(left);
    sync();
    undo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', 'Right'],
    ]);
    redo(left);
    sync();
    redo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', '', '', ''],
      ['Left', '', '', 'Right'],
    ]);
  });
  pair(reverse, (left, right, sync) => {
    assert.ok(core.insertTable(left, { rows: 2, columns: 2 }));
    sync();
    cell(right, 1, 1);
    assert.ok(core.addTableColumn(left, 'before'));
    assert.ok(core.insertText(right, 'Value'));
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', 'Value'],
    ]);
    assert.deepEqual(right.state.selection.path, [1, 1, 2, 0, 0]);
    assert.ok(core.addTableRow(left));
    assert.ok(core.insertText(right, '!'));
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', ''],
      ['', '', 'Value!'],
    ]);
    assert.deepEqual(right.state.selection.path, [1, 2, 2, 0, 0]);
    undo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', 'Value!'],
    ]);
    redo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', ''],
      ['', '', 'Value!'],
    ]);
    cell(left, 1, 0);
    assert.ok(core.deleteTableRow(left));
    sync();
    assert.deepEqual(grid(left), [
      ['', '', ''],
      ['', '', 'Value!'],
    ]);
    cell(left, 0, 0);
    assert.ok(core.deleteTableColumn(left));
    sync();
    assert.deepEqual(grid(left), [
      ['', ''],
      ['', 'Value!'],
    ]);
    cell(left, 1, 1);
    assert.ok(core.resizeTableColumn(left, 144));
    sync();
    assert.deepEqual(right.state.doc.child(1).child(1).child(1).attrs.colwidth, [144]);
    assert.ok(core.deleteTable(left));
    sync(['A', 'B', 'C']);
    undo(left);
    sync();
    assert.deepEqual(grid(left), [
      ['', ''],
      ['', 'Value!'],
    ]);
  });
  pair(
    reverse,
    (left, right, sync) => {
      sync();
      const task = [0, 0, 0, 1, 0, 0, 0];
      right.dispatch(right.createTransaction().setSelection(core.Selection.cursor(task, 4)));
      assert.ok(core.toggleTaskItem(right));
      left.dispatch(left.createTransaction().insertText(task, 4, '!'));
      sync();
      const list = left.state.doc.child(0).child(0);
      assert.equal(list.attrs.start, 7);
      const item = list.child(0).child(1).child(0);
      assert.equal(item.attrs.checked, false);
      assert.equal(item.textContent, 'Plan!');
      undo(right);
      sync();
      assert.equal(left.state.doc.child(0).child(0).child(0).child(1).child(0).attrs.checked, true);
    },
    [
      {
        type: 'blockquote',
        content: [
          {
            type: 'ordered_list',
            attrs: { start: 7 },
            content: [
              {
                type: 'list_item',
                content: [
                  block('Chapter'),
                  {
                    type: 'task_list',
                    content: [{ type: 'task_item', attrs: { checked: true }, content: [block('Plan')] }],
                  },
                ],
              },
            ],
          },
        ],
      },
      block('After'),
    ]
  );
  pair(reverse, (left, right, sync) => {
    left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 0], 0, [1, 0], 1)));
    assert.ok(core.toggleList(left, 'bullet'));
    caret(right, 1, 1);
    assert.ok(core.insertText(right, '!'));
    sync(['AB!', 'C']);
    assert.deepEqual(right.state.selection.path, [0, 1, 0, 0]);
    assert.ok(core.toggleList(left, 'ordered'));
    sync();
    assert.equal(right.state.doc.child(0).attrs.start, 1);
    assert.ok(core.toggleList(left, 'task'));
    sync();
    left.dispatch(left.createTransaction().setSelection(core.Selection.cursor([0, 1, 0, 0], 1)));
    assert.ok(core.toggleTaskItem(right));
    assert.ok(core.indentListItem(left));
    sync(['AB!', 'C']);
    assert.equal(left.state.doc.child(0).child(0).child(1).child(0).attrs.checked, true);
    assert.ok(core.outdentListItem(left));
    sync();
    assert.equal(left.state.doc.child(0).child(1).attrs.checked, true);
    undo(right);
    sync();
    assert.equal(left.state.doc.child(0).child(1).attrs.checked, false);
    redo(right);
    sync();
    left.dispatch(left.createTransaction().setSelection(core.Selection.cursor([0, 1, 0, 0], 1)));
    assert.ok(core.splitBlock(left));
    sync();
    assert.equal(right.state.doc.child(0).child(2).attrs.checked, false);
    assert.equal(right.state.doc.child(0).child(1).attrs.checked, true);
    assert.ok(core.deleteBackward(left));
    right.dispatch(right.createTransaction().insertText([0, 2, 0, 0], 1, '?'));
    sync(['AB!?', 'C']);
    undo(left);
    sync(['AB!?', 'C']);
    assert.equal(right.state.doc.child(0).child(2).textContent, '!?');
    redo(left);
    sync(['AB!?', 'C']);
    assert.equal(right.state.doc.child(0).childCount, 2);
  });
  pair(reverse, (left, right, sync) => {
    left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 0], 0, [1, 0], 1)));
    assert.ok(core.toggleQuote(left));
    caret(right, 1, 1);
    assert.ok(core.insertText(right, '!'));
    sync(['AB!', 'C']);
    assert.deepEqual(right.state.selection.path, [0, 1, 0]);
    assert.equal(right.state.selection.from, 2);
    assert.ok(core.moveBlock(left, 0, 1));
    assert.ok(core.insertText(right, '?'));
    sync(['C', 'AB!?', '']);
    assert.deepEqual(right.state.selection.path, [1, 1, 0]);
    right.dispatch(right.createTransaction().insertText([2, 0], 0, 'tail'));
    sync(['C', 'AB!?', 'tail']);
    undo(left);
    sync(['AB!?', 'C', 'tail']);
    redo(left);
    sync(['C', 'AB!?', 'tail']);
    right.dispatch(right.createTransaction().setSelection(core.Selection.cursor([1, 1, 0], 1)));
    assert.ok(core.splitBlock(right));
    sync(['C', 'AB!?', 'tail']);
    assert.equal(left.state.doc.child(1).childCount, 3);
    assert.ok(core.deleteBackward(right));
    sync(['C', 'AB!?', 'tail']);
    assert.equal(left.state.doc.child(1).childCount, 2);
    assert.ok(core.toggleQuote(right));
    sync(['C', 'A', 'B!?', 'tail']);
    undo(right);
    sync(['C', 'AB!?', 'tail']);
    redo(right);
    sync(['C', 'A', 'B!?', 'tail']);
  });
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 1);
    assert.ok(core.toggleQuote(left));
    sync(['A', 'B', 'C']);
    assert.equal(right.state.doc.child(1).type.name, 'blockquote');
    right.dispatch(right.createTransaction().setSelection(core.Selection.range([1, 0, 0], 0, [1, 0, 0], 1)));
    assert.ok(core.setMark(right, 'strong'));
    assert.ok(core.toggleQuote(left));
    sync(['A', 'B', 'C']);
    assert.deepEqual(marked(left), [['B', 'strong']]);
    undo(left);
    sync();
    assert.equal(core.replaceAllText(right, 'B', 'Book'), 1);
    sync(['A', 'Book', 'C']);
    assert.equal(left.state.doc.child(1).child(0).child(0).marks[0].type.name, 'strong');
    assert.ok(core.setTextAlignment(right, 'center'));
    sync();
    assert.equal(left.state.doc.child(1).child(0).attrs.align, 'center');
  });
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 1);
    caret(right, 1, 1);
    assert.ok(core.setBlockType(left, 'heading', { level: 2 }));
    assert.ok(core.setTextAlignment(right, 'center'));
    sync(['A', 'B', 'C']);
    const check = (i, type, attrs) => {
      const node = left.state.doc.child(i);
      assert.equal(node.type.name, type);
      assert.deepEqual({ ...node.attrs }, attrs);
    };
    check(1, 'heading', { level: 2, align: 'center' });
    undo(left);
    sync();
    check(1, 'paragraph', { align: 'center' });
    redo(left);
    sync();
    assert.ok(core.setTextDirection(right, 'rtl'));
    assert.ok(core.moveBlock(left, 1, 2));
    sync(['A', 'C', 'B']);
    check(2, 'heading', { level: 2, align: 'center', dir: 'rtl' });
    caret(left, 2, 1);
    assert.ok(core.splitBlock(left));
    sync(['A', 'C', 'B', '']);
    check(3, 'paragraph', { align: 'center', dir: 'rtl' });
    undo(left);
    sync(['A', 'C', 'B']);
    check(2, 'heading', { level: 2, align: 'center', dir: 'rtl' });
    left.dispatch(left.createTransaction().setSelection(core.Selection.range([0, 0], 0, [2, 0], 1)));
    assert.ok(core.setTextAlignment(left, 'left'));
    sync();
    check(2, 'heading', { level: 2, align: 'left', alignExplicit: true, dir: 'rtl' });
    undo(left);
    sync();
    check(2, 'heading', { level: 2, align: 'center', dir: 'rtl' });
  });

  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'A');
    sync(['A', 'A', 'B', 'C']);
    caret(right, 0, 1);
    // Two real moves with a different intermediate order. The combined
    // update has identical paragraph text but swaps the two A identities.
    assert.ok(core.moveBlock(left, 0, 2));
    assert.ok(core.moveBlock(left, 2, 1));
    sync(['A', 'A', 'B', 'C']);
    assert.ok(right.state.selection.eq(core.Selection.cursor([1, 0], 1)));
    assert.ok(core.moveBlock(left, 1, 0));
    type(right, 1);
    sync(['A!', 'A', 'B', 'C']);
    undo(left);
    sync(['A', 'A!', 'B', 'C']);
    redo(left);
    sync(['A!', 'A', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    caret(right, 1, 1);
    assert.ok(core.moveBlock(left, 1, 2));
    sync(['A', 'C', 'B']);
    assert.ok(right.state.selection.eq(core.Selection.cursor([2, 0], 1)));
    left.dispatch(left.createTransaction().insertText([2, 0], 0, 'word'));
    sync(['A', 'C', 'wordB']);
    assert.ok(right.state.selection.eq(core.Selection.cursor([2, 0], 5)));
    caret(left, 2, 2);
    assert.ok(core.splitBlock(left));
    sync(['A', 'C', 'wo', 'rdB']);
    assert.ok(right.state.selection.eq(core.Selection.cursor([3, 0], 3)));
    undo(left);
    sync(['A', 'C', 'wordB']);
    assert.ok(right.state.selection.eq(core.Selection.cursor([2, 0], 5)));
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'rain rain');
    mark(left, [0, 1, 0, 3], 'strong');
    sync();
    assert.equal(core.replaceAllText(left, 'ai', ''), 2);
    sync(['A', 'rn rn', 'B', 'C']);
    undo(left);
    sync(['A', 'rain rain', 'B', 'C']);
  });
  pair(reverse, (left, right, sync, a) => {
    insert(left, 1, 'rain rain', 'rain');
    mark(left, [0, 1, 0, 3], 'strong');
    sync();
    let updates = 0;
    const count = () => updates++;
    a.on('update', count);
    assert.equal(core.replaceAllText(left, 'rain', 'sun'), 3);
    a.off('update', count);
    assert.equal(updates, 1);
    type(right, 0);
    sync(['A!', 'sun sun', 'sun', 'B', 'C']);
    undo(left);
    sync(['A!', 'rain rain', 'rain', 'B', 'C']);
    assert.deepEqual(marked(left), [['r'], ['ai', 'strong'], ['n rain']]);
    redo(left);
    sync(['A!', 'sun sun', 'sun', 'B', 'C']);
    assert.equal(core.replaceAllText(left, 'sun', ''), 3);
    sync(['A!', ' ', '', 'B', 'C']);
    undo(left);
    sync(['A!', 'sun sun', 'sun', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    const paragraph = left.state.schema.nodeFromJSON({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Three ', marks: [{ type: 'em' }, { type: 'strong' }] },
        { type: 'text', text: 'runs' },
        { type: 'text', text: '!', marks: [{ type: 'underline' }] },
      ],
    });
    left.dispatch(left.createTransaction().replace(1, 1, [paragraph]));
    sync(['A', 'Three runs!', 'B', 'C']);
    assert.deepEqual(marked(right), [['Three ', 'em', 'strong'], ['runs'], ['!', 'underline']]);
    caret(right, 1, 4, 1);
    assert.ok(core.insertText(right, ' here'));
    sync(['A', 'Three runs here!', 'B', 'C']);
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync(['A', 'Three runs here!', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    mark(left, [0, 0, 0, 1], 'strong');
    sync();
    caret(left, 1, 1);
    assert.ok(core.deleteBackward(left));
    sync(['A', '', 'C']);
    assert.deepEqual(marked(right), [['', 'strong']]);
    caret(right, 1, 0);
    assert.ok(core.insertText(right, 'X'));
    sync();
    assert.deepEqual(marked(left), [['X', 'strong']]);
  });

  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    mark(left, [0, 1, 0, 5], 'strong');
    caret(right, 1, 3);
    assert.ok(core.insertText(right, '!'));
    sync(['A', 'abc!def', 'B', 'C']);
    assert.deepEqual(marked(left), [['a'], ['bc!de', 'strong'], ['f']]);
    undo(left);
    sync();
    assert.deepEqual(marked(right), [['abc!def']]);
    redo(left);
    sync();
    undo(right);
    sync();
    assert.deepEqual(marked(right), [['a'], ['bcde', 'strong'], ['f']]);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    mark(left, [0, 1, 0, 5], 'strong');
    sync();
    left.dispatch(left.createTransaction().setSelection(core.Selection.range([1, 1], 0, [1, 1], 4)));
    assert.ok(core.unsetMark(left, 'strong'));
    sync();
    assert.deepEqual(marked(right), [['a'], ['bcde'], ['f']]);
    undo(left);
    sync();
    caret(left, 1, 2, 1);
    assert.ok(core.splitBlock(left));
    sync(['A', 'abc', 'def', 'B', 'C']);
    assert.deepEqual(marked(right), [['a'], ['bc', 'strong']]);
    caret(right, 2, 0);
    assert.ok(core.deleteBackward(right));
    sync();
    assert.deepEqual(marked(right), [['a'], ['bc', 'strong'], ['de', 'strong'], ['f']]);
  });

  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    mark(left, [0, 0, 0, 4], 'strong');
    mark(right, [0, 2, 0, 6], 'em');
    sync();
    assert.deepEqual(marked(left), [
      ['ab', 'strong'],
      ['cd', 'em', 'strong'],
      ['ef', 'em'],
    ]);
    undo(left);
    sync();
    assert.deepEqual(marked(left), [['ab'], ['cdef', 'em']]);
    redo(left);
    sync();
    assert.deepEqual(marked(left), [
      ['ab', 'strong'],
      ['cd', 'em', 'strong'],
      ['ef', 'em'],
    ]);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    mark(left, [0, 1, 0, 5], 'link', { href: 'https://example.org/' });
    sync();
    assert.equal(right.getJSON().content[1].content[1].marks[0].attrs.href, 'https://example.org/');
    mark(right, [0, 0, 2, 1], 'strong');
    sync();
    caret(left, 1, 2, 1);
    assert.ok(core.insertText(left, '!'));
    sync(['A', 'abc!def', 'B', 'C']);
    assert.deepEqual(marked(right), [
      ['a', 'strong'],
      ['bc!de', 'link', 'strong'],
      ['f', 'strong'],
    ]);
  });
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 1);
    assert.ok(core.toggleMark(left, 'strong'));
    assert.ok(core.insertText(left, 'hi'));
    sync();
    assert.deepEqual(marked(right), [['B'], ['hi', 'strong']]);
  });

  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    caret(left, 1, 2);
    assert.ok(core.splitBlock(left));
    sync(['A', 'ab', 'cdef', 'B', 'C']);
    caret(right, 2, 2);
    assert.ok(core.splitBlock(right));
    sync(['A', 'ab', 'cd', 'ef', 'B', 'C']);
    undo(left);
    sync(['A', 'abcd', 'ef', 'B', 'C']);
    redo(left);
    sync(['A', 'ab', 'cd', 'ef', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 1);
    assert.ok(core.splitBlock(left));
    sync(['A', 'B', '', 'C']);
    caret(left, 2, 0);
    assert.ok(core.splitBlock(left));
    sync(['A', 'B', '', '', 'C']);
    caret(left, 3, 0);
    assert.ok(core.deleteBackward(left));
    sync(['A', 'B', '', 'C']);
    caret(left, 2, 0);
    assert.ok(core.deleteBackward(left));
    sync(['A', 'B', 'C']);
  });

  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'waterfall');
    sync(['A', 'waterfall', 'B', 'C']);
    caret(left, 1, 5);
    assert.ok(core.splitBlock(left));
    caret(right, 1, 9);
    assert.ok(core.insertText(right, '!'));
    sync(['A', 'water', 'fall!', 'B', 'C']);
    undo(left);
    sync(['A', 'waterfall!', 'B', 'C']);
    redo(left);
    sync(['A', 'water', 'fall!', 'B', 'C']);
    caret(left, 2, 0);
    assert.ok(core.deleteBackward(left));
    sync(['A', 'waterfall!', 'B', 'C']);
    caret(right, 1, 4, 1);
    assert.ok(core.insertText(right, 's'));
    sync(['A', 'waterfalls!', 'B', 'C']);
    undo(left);
    sync(['A', 'water', 'falls!', 'B', 'C']);
    redo(left);
    sync(['A', 'waterfalls!', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    caret(left, 1, 0);
    assert.ok(core.deleteBackward(left));
    type(right, 1);
    sync(['AB!', 'C']);
    undo(left);
    sync(['A', 'B!', 'C']);
    redo(left);
    sync(['AB!', 'C']);
    caret(left, 0, 1, 1);
    assert.ok(core.splitBlock(left));
    sync(['AB', '!', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'abcdef');
    sync();
    caret(left, 1, 2);
    assert.ok(core.splitBlock(left));
    caret(right, 1, 4);
    assert.ok(core.splitBlock(right));
    sync(['A', 'ab', 'cd', 'ef', 'B', 'C']);
    undo(right);
    sync(['A', 'ab', 'cdef', 'B', 'C']);
    redo(right);
    sync(['A', 'ab', 'cd', 'ef', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    remove(left, 0);
    remove(left, 0);
    remove(right, 2);
    sync(['']);
    left.dispatch(left.createTransaction().insertText([0, 0], 0, 'New'));
    sync(['New']);
    undo(right);
    sync(['C', 'New']);
    undo(left);
    sync(['C']);
    redo(left);
    sync(['C', 'New']);
  });
  pair(reverse, (left, right, sync) => {
    assert.ok(core.moveBlock(left, 0, 2));
    sync(['B', 'C', 'A']);
    insert(left, 3, 'D');
    sync(['B', 'C', 'A', 'D']);
    undo(left);
    sync(['B', 'C', 'A']);
    redo(left);
    sync(['B', 'C', 'A', 'D']);
  });

  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    type(right, 1);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'B!', 'C']);
    redo(left);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'B!', 'C']);
    undo(right);
    sync(['A', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'D', 'E');
    sync(['A', 'D', 'E', 'B', 'C']);
    type(right, 1);
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync(['A', 'D!', 'E', 'B', 'C']);
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync(['A', 'D!', 'E', 'B', 'C']);
    undo(right);
    sync(['A', 'D', 'E', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    remove(right, 1);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'C']);
    undo(right);
    sync(['A', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'D');
    insert(right, 1, 'E');
    const both = sync();
    assert.deepEqual(both.slice(1, 3).sort(), ['D', 'E']);
    undo(right);
    sync(['A', 'D', 'B', 'C']);
    redo(right);
    sync(both);
  });
  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    assert.ok(core.moveBlock(right, 2, 1));
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'C', 'B']);
  });
}
console.log(
  publicPaste ? 'Passed retained paste and concurrent editing in both sync orders.' :
  'Passed block paste, inline images, table structure, list conversion, indent, checkboxes, block quotes, headings, alignment, direction, caret mapping, Replace All, rich formatting, concurrent split, join, insertion, deletion, typing, move, undo, redo and reopen checks in both sync orders.'
);
