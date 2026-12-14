// @vitest-environment node
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { AllSelection, CellSelection, CoreExtension, GapSelection, NodeSelection, Plugin, RangeSelection, Selection, composeExtensions, createEditor,
  canRedoCollaboration, canUndoCollaboration, createCollaborationExtension, defineExtension, deleteBackward, disconnectCollaboration, getCollaborationState, insertDocument, insertInlineImage, insertText, reconnectCollaboration,
  redoCollaboration, replaceCollaborationAdapter, splitBlock, setMark, startImageUpload, toggleList, toggleQuote, undoCollaboration, moveBlock,
  type NodeJSON } from '../src';
import { createYjsCollaborationExtension, type YjsAwareness, type YjsCollaborationExtensionOptions, type YjsProvider } from '../src/yjs/legacy';
import { createRetainedYjsCollaborationExtension, RetainedYjsCollaborationAdapter } from '../src/yjs/retained-adapter';
import { captureRetainedCheckpoint, restoreRetainedCheckpoint } from '../src/yjs/retained-checkpoint';
import { defineStructuredAttribute, setStructuredAttribute } from '../src/structured-attributes';
import { retainedNameKey } from '../src/yjs/retained-nodes';
import { RetainedDocumentStore } from '../src/yjs/retained-document';
import { createStableNodeIdsExtension, inspectStableNodeIds } from '../src/node-ids';
import { createTrailingEditableBlockExtension } from '../src';

for(const kind of ['duplicate','divider'] as const)it(`keeps an authored ${kind} undoable when history-neutral repairs are appended locally`,()=>{
  const document=new Y.Doc(),kit=composeExtensions([CoreExtension,createStableNodeIdsExtension(),createTrailingEditableBlockExtension(),createRetainedYjsCollaborationExtension({document,captureTimeout:0,user:{id:'author',name:'Author',color:'#7048e8'}})]);
  const editor=createEditor({schema:kit.schema,plugins:kit.plugins,content:{type:'doc',content:[{type:'paragraph',attrs:{nodeId:'intro'},content:[{type:'text',text:'Original'}]}]}});
  try{
    const initial=editor.getJSON(),node=kind==='duplicate'?editor.state.doc.child(0):editor.state.schema.node('horizontal_rule');
    expect(editor.dispatch(editor.createTransaction().replace(1,1,[node]))).toBe(true);expect(inspectStableNodeIds(editor.state.doc)).toEqual([]);
    const authored=editor.getJSON();expect(undoCollaboration(editor)).toBe(true);expect(editor.getJSON()).toEqual(initial);
    expect(redoCollaboration(editor)).toBe(true);expect(editor.getJSON()).toEqual(authored);expect(getCollaborationState(editor)?.status).toBe('connected');
  }finally{editor.destroy();document.destroy();}
});

for(const reverse of [false,true])it(`rebroadcasts remote stable-ID repairs without replaying the inbound document (reverse: ${reverse})`,()=>{
  const base:NodeJSON={type:'doc',content:[{type:'paragraph',attrs:{nodeId:'shared-id'},content:[{type:'text',text:'Shared'}]}]};
  const legacyDoc=new Y.Doc(),stableDoc=new Y.Doc();
  const make=(document:Y.Doc,stable:boolean)=>{const kit=composeExtensions([CoreExtension,...(stable?[createStableNodeIdsExtension()]:[]),createRetainedYjsCollaborationExtension({document,captureTimeout:0,user:{id:stable?'stable':'plain',name:'Author',color:'#a855f7'}})]);return createEditor({schema:kit.schema,plugins:kit.plugins,content:base});};
  const plain=make(legacyDoc,false);Y.applyUpdate(stableDoc,Y.encodeStateAsUpdate(legacyDoc));const stable=make(stableDoc,true);
  const sync=()=>{const a=Y.encodeStateAsUpdate(legacyDoc),b=Y.encodeStateAsUpdate(stableDoc);if(reverse){Y.applyUpdate(stableDoc,a);Y.applyUpdate(legacyDoc,b);}else{Y.applyUpdate(legacyDoc,b);Y.applyUpdate(stableDoc,a);}};
  try{
    expect(plain.dispatch(plain.createTransaction().replace(1,1,[plain.state.doc.child(0)]))).toBe(true);
    sync();sync();expect(plain.getJSON()).toEqual(stable.getJSON());expect(inspectStableNodeIds(stable.state.doc)).toEqual([]);
    expect(stable.state.doc.child(0).attrs.nodeId).toBe('shared-id');expect(stable.state.doc.child(1).attrs.nodeId).toMatch(/^fjs-/);
    expect(getCollaborationState(stable)?.status).toBe('connected');expect(getCollaborationState(plain)?.status).toBe('connected');
    expect(undoCollaboration(stable)).toBe(false);
    expect(undoCollaboration(plain)).toBe(true);sync();sync();expect(plain.getJSON()).toEqual(stable.getJSON());expect(stable.state.doc.childCount).toBe(1);
    expect(redoCollaboration(plain)).toBe(true);sync();sync();expect(plain.getJSON()).toEqual(stable.getJSON());expect(inspectStableNodeIds(stable.state.doc)).toEqual([]);
  }finally{plain.destroy();stable.destroy();legacyDoc.destroy();stableDoc.destroy();}
});

const source: NodeJSON = { type: 'doc', attrs: { audit: 'root' }, content: [
  { type: 'paragraph', content: [{ type: 'text', text: 'Alpha' }] }, { type: 'image_super', attrs: { src: '/figure.png', alt: 'Figure' } },
] };
function peers(content = source, extensions: Parameters<typeof composeExtensions>[0] = [CoreExtension], options: Partial<YjsCollaborationExtensionOptions> = {},
  clientIDs?: readonly [number, number]) {
  const states = new Map<number, Record<string, unknown>>(), listeners = new Set<() => void>();
  const create = (document: Y.Doc, id: string) => {
    const awareness: YjsAwareness = { clientID: document.clientID,
      getStates: () => states, getLocalState: () => states.get(document.clientID) ?? null,
      setLocalStateField: (key, value) => { states.set(document.clientID, { ...states.get(document.clientID), [key]: value }); listeners.forEach(listener => listener()); },
      on: (_event, listener) => { listeners.add(listener); }, off: (_event, listener) => { listeners.delete(listener); },
    };
    const kit = composeExtensions([...extensions, createRetainedYjsCollaborationExtension({ ...options, document, awareness, presenceThrottleMs: 0, captureTimeout: 0,
      user: { id, name: id, color: '#a855f7' } })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content });
    expect(getCollaborationState(editor)?.status).toBe('connected'); return editor;
  };
  const leftDoc = new Y.Doc(), rightDoc = new Y.Doc();
  if (clientIDs) [leftDoc.clientID, rightDoc.clientID] = clientIDs;
  const left = create(leftDoc, 'left');
  Y.applyUpdate(rightDoc, Y.encodeStateAsUpdate(leftDoc), 'seed'); const right = create(rightDoc, 'right');
  return { left, right, leftDoc, rightDoc, states, listeners, create, sync: (reverse = false) => {
    const a = Y.encodeStateAsUpdate(leftDoc), b = Y.encodeStateAsUpdate(rightDoc);
    if (reverse) { Y.applyUpdate(rightDoc, a, 'peer'); Y.applyUpdate(leftDoc, b, 'peer'); }
    else { Y.applyUpdate(leftDoc, b, 'peer'); Y.applyUpdate(rightDoc, a, 'peer'); }
    expect(getCollaborationState(left)?.status, getCollaborationState(left)?.error?.message).toBe('connected');
    expect(getCollaborationState(right)?.status, getCollaborationState(right)?.error?.message).toBe('connected');
    expect(left.getJSON()).toEqual(right.getJSON());
  }, destroy: () => { left.destroy(); right.destroy(); leftDoc.destroy(); rightDoc.destroy(); } };
}

it.each([false, true])('allows both peers to undo typing into the same blank paragraph (reverse %s)', reverse => {
  const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] },
    [CoreExtension], {}, reverse ? [202, 101] : [101, 202]);
  const { left, right } = pair;
  try {
    const original = left.getJSON();
    left.dispatch(left.createTransaction().insertText([0, 0], 0, 'A'));
    right.dispatch(right.createTransaction().insertText([0, 0], 0, 'B'));
    pair.sync(reverse);
    const merged = left.getJSON();
    expect(['AB', 'BA']).toContain(left.state.doc.textContent);
    expect(undoCollaboration(left)).toBe(true);
    pair.sync(reverse);
    expect(left.state.doc.textContent).toBe('B');
    expect(undoCollaboration(right)).toBe(true);
    pair.sync(reverse);
    expect(left.getJSON()).toEqual(original);
    expect(redoCollaboration(right)).toBe(true);
    pair.sync(reverse);
    expect(redoCollaboration(left)).toBe(true);
    pair.sync(reverse);
    expect(left.getJSON()).toEqual(merged);
  } finally { pair.destroy(); }
});

for (const empty of [true, false]) {
  const label = empty ? 'paste into empty text' : 'paste over selected text';
  it.each([false, true])(`preserves concurrent typing on ${label} (reverse %s)`, reverse => {
    const pair = peers({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: empty ? '' : 'ABxxCD' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] },
    ] }, [CoreExtension], {}, reverse ? [202, 101] : [101, 202]);
    const { left, right } = pair;
    const sync = () => {
      pair.sync(reverse);
      return left.state.doc.content.map(node => node.textContent);
    };
    try {
      const selection = empty ? Selection.cursor([0, 0], 0) : Selection.range([0, 0], 2, [0, 0], 4);
      left.dispatch(left.createTransaction().setSelection(selection));
      const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] },
      ] });
      expect(left.runCommandBatch(() => insertDocument(left, slice))).toBe(true);
      right.dispatch(right.createTransaction().insertText([0, 0], empty ? 0 : 5, '!'));
      const merged = sync();
      if (empty) {
        expect(['Title!', '!Title']).toContain(merged[0]);
        expect(merged.slice(1)).toEqual(['Body', 'Tail']);
      } else expect(merged).toEqual(['AB', 'Title', 'Body', 'C!D', 'Tail']);
      expect(undoCollaboration(left)).toBe(true);
      expect(sync()).toEqual([empty ? '!' : 'ABxxC!D', 'Tail']);
      expect(redoCollaboration(left)).toBe(true);
      expect(sync()).toEqual(merged);
      expect(undoCollaboration(right)).toBe(true);
      expect(sync()).toEqual(empty ? ['Title', 'Body', 'Tail'] : ['AB', 'Title', 'Body', 'CD', 'Tail']);
      expect(redoCollaboration(right)).toBe(true);
      expect(sync()).toEqual(merged);
    } finally { pair.destroy(); }
  });
}

for (const offset of [0, 2, 4]) {
  it.each([false, true])(`keeps edits around block paste at offset ${offset} (reverse %s)`, reverse => {
    const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ABCD' }] }] },
      [CoreExtension], {}, reverse ? [202, 101] : [101, 202]);
    const { left, right } = pair;
    const sync = (...expected: string[]) => {
      pair.sync(reverse);
      expect(left.state.doc.content.map(n => n.textContent)).toEqual(expected);
    };
    try {
      left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], offset)));
      const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Body', marks: [{ type: 'strong' }] }] },
      ] });
      expect(insertDocument(left, slice)).toBe(true);
      right.dispatch(right.createTransaction().insertText([0, 0], 3, '!').insertText([0, 0], 1, '?'));
      const amended = 'A?BC!D', cut = offset === 2 ? 3 : offset ? amended.length : 0;
      const merged = [amended.slice(0, cut), 'Title', 'Body', amended.slice(cut)];
      sync(...merged);
      expect(left.state.doc.child(1).type.name).toBe('heading');
      expect(left.state.doc.child(2).child(0).marks[0]?.type.name).toBe('strong');
      expect(undoCollaboration(left)).toBe(true);
      sync(amended);
      expect(redoCollaboration(left)).toBe(true);
      sync(...merged);
      expect(undoCollaboration(right)).toBe(true);
      sync('ABCD'.slice(0, offset), 'Title', 'Body', 'ABCD'.slice(offset));
      expect(redoCollaboration(right)).toBe(true);
      sync(...merged);
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(pair.leftDoc));
      const reopened = pair.create(copy, 'reader');
      try { expect(reopened.getJSON()).toEqual(left.getJSON()); }
      finally { reopened.destroy(); copy.destroy(); }
    } finally { pair.destroy(); }
  });
}

for (const paste of [false, true]) for (const reverse of [false, true]) {
  it.each([101, 202])('keeps peer brackets around a replacement (writer %s, paste ' + paste + ', reverse ' + reverse + ')', writer => {
    const original = 'A\ud83c\udf31BD';
    const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: original }] }] },
      [CoreExtension], {}, [writer, 303 - writer]);
    const { left, right } = pair;
    const check = (expected: string) => {
      pair.sync(reverse);
      expect(left.state.doc.child(0).textContent).toBe(expected);
      expect(right.getJSON()).toEqual(left.getJSON());
    };
    try {
      left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 1, [0, 0], 4)));
      if (paste) {
        const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
          { type: 'text', text: 'new', marks: [{ type: 'strong' }] }, { type: 'text', text: ' label' },
        ] }] });
        expect(insertDocument(left, slice)).toBe(true);
      } else expect(insertText(left, 'new label')).toBe(true);
      right.dispatch(right.createTransaction().insertText([0, 0], 4, ']'));
      right.dispatch(right.createTransaction().insertText([0, 0], 1, '['));
      check('A[new label]D');
      expect(undoCollaboration(left)).toBe(true);
      check('A[\ud83c\udf31B]D');
      expect(redoCollaboration(left)).toBe(true);
      check('A[new label]D');
      expect(undoCollaboration(right)).toBe(true);
      check('Anew label]D');
      expect(redoCollaboration(right)).toBe(true);
      check('A[new label]D');
    } finally { pair.destroy(); }
  });
}

it.each([false, true])('keeps peer punctuation after a rich replacement (reverse %s)', reverse => {
  const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ABCD' }] }] },
    [CoreExtension], {}, reverse ? [101, 202] : [202, 101]);
  const { left, right } = pair;
  const sync = (expected: string) => {
    pair.sync(reverse);
    expect(left.state.doc.child(0).textContent).toBe(expected);
  };
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 1, [0, 0], 3)));
    const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'new', marks: [{ type: 'strong' }] }, { type: 'text', text: ' label' },
    ] }] });
    expect(insertDocument(left, slice)).toBe(true);
    right.dispatch(right.createTransaction().insertText([0, 0], 3, '!'));
    sync('Anew label!D');
    expect(left.state.doc.child(0).child(1).marks[0]?.type.name).toBe('strong');
    expect(undoCollaboration(left)).toBe(true);
    sync('ABC!D');
    expect(redoCollaboration(left)).toBe(true);
    sync('Anew label!D');
    expect(undoCollaboration(right)).toBe(true);
    sync('Anew labelD');
  } finally { pair.destroy(); }
});

for (const action of ['pasting', 'typing'] as const) {
  it.each([false, true])(`keeps a peer suffix after ${action} across formatting (reverse %s)`, reverse => {
    const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'AB', marks: [{ type: 'strong' }] }, { type: 'text', text: 'CD' },
    ] }] }, [CoreExtension], {}, [202, 101]);
    const { left, right } = pair;
    const sync = (expected: string) => {
      pair.sync(reverse);
      expect(left.state.doc.child(0).textContent).toBe(expected);
    };
    try {
      left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 1], 2)));
      if (action === 'pasting') {
        const fragment = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
          { type: 'text', text: 'new', marks: [{ type: 'em' }] }, { type: 'text', text: ' label' },
        ] }] });
        expect(insertDocument(left, fragment)).toBe(true);
      } else expect(insertText(left, 'new label')).toBe(true);
      right.dispatch(right.createTransaction().insertText([0, 1], 2, '!'));
      sync('new label!');
      const restored = new Y.Doc();
      try {
        Y.applyUpdate(restored, Y.encodeStateAsUpdate(pair.leftDoc));
        const reader = pair.create(restored, 'reader');
        try { expect(reader.getJSON()).toEqual(left.getJSON()); }
        finally { reader.destroy(); }
      } finally { restored.destroy(); }
      const runs = left.state.doc.child(0).content;
      if (action === 'typing') expect(runs[0].marks[0]?.type.name).toBe('strong');
      if (action === 'pasting') expect(runs[0].marks[0]?.type.name).toBe('em');
      expect(runs.find(run => run.text?.includes('!'))?.marks).toEqual([]);
      expect(undoCollaboration(left)).toBe(true);
      sync('ABCD!');
      expect(redoCollaboration(left)).toBe(true);
      sync('new label!');
      expect(undoCollaboration(right)).toBe(true);
      sync('new label');
    } finally { pair.destroy(); }
  });
}

it.each([false, true])('preserves peer edits inside the original run around rich paste (reverse %s)', reverse => {
  const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ABCD' }] }] },
    [CoreExtension], {}, reverse ? [202, 101] : [101, 202]);
  const { left, right } = pair;
  const sync = (expected: string) => {
    pair.sync(reverse);
    expect(left.state.doc.child(0).textContent).toBe(expected);
  };
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    const slice = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'rich', marks: [{ type: 'strong' }] },
      { type: 'text', text: ' text' },
    ] }] });
    expect(insertDocument(left, slice)).toBe(true);
    right.dispatch(right.createTransaction().insertText([0, 0], 3, '!').insertText([0, 0], 1, '?'));
    sync('A?Brich textC!D');
    expect(left.state.doc.child(0).content.find(n => n.text === 'rich')?.marks[0]?.type.name).toBe('strong');
    expect(undoCollaboration(left)).toBe(true);
    sync('A?BC!D');
    expect(redoCollaboration(left)).toBe(true);
    sync('A?Brich textC!D');
    expect(undoCollaboration(right)).toBe(true);
    sync('ABrich textCD');
    expect(redoCollaboration(right)).toBe(true);
    sync('A?Brich textC!D');
  } finally { pair.destroy(); }
});

it('only removes the selected characters when inserting an inline image alongside peer edits', () => {
  const pair = peers({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ABxxCD' }] }] });
  const { left, right } = pair;
  try {
    expect(insertInlineImage(left, { src: '/figure.png', alt: 'Plot' }, Selection.range([0, 0], 2, [0, 0], 4))).toBe(true);
    right.dispatch(right.createTransaction().insertText([0, 0], 5, '!').insertText([0, 0], 1, '?'));
    pair.sync();
    // Retained authorship can split adjacent unmarked text into separate runs.
    const check = () => {
      const nodes = left.state.doc.child(0).content;
      const images = nodes.filter(node => !node.isText);
      expect(images).toHaveLength(1);
      expect(images[0].type.name).toBe('inline_image');
      expect(images[0].attrs.alt).toBe('Plot');
      const index = nodes.indexOf(images[0]);
      expect(nodes.slice(0, index).map(n => n.text).join('')).toBe('A?B');
      expect(nodes.slice(index + 1).map(n => n.text).join('')).toBe('C!D');
    };
    check();
    expect(undoCollaboration(left)).toBe(true);
    pair.sync(true);
    expect(left.state.doc.child(0).textContent).toBe('A?BxxC!D');
    expect(redoCollaboration(left)).toBe(true);
    pair.sync();
    check();
  } finally { pair.destroy(); }
});

for (const concurrent of ['caption', 'alt']) {
  it.each([false, true])('keeps one figure through caption promotion alongside peer ' + concurrent + ' (reverse %s)', reverse => {
    const pair = peers({ type: 'doc', content: [
      { type: 'image_super', attrs: { nodeId: 'fig', src: '/plot.png', caption: 'Original', alt: 'Plot' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] },
    ] }, [CoreExtension], {}, reverse ? [202, 101] : [101, 202]);
    const { left, right } = pair;
    const caption = (editor: typeof left, text: string) => {
      const figure = editor.state.doc.child(0);
      const next = figure.withAttrs({ ...figure.attrs, caption: '' }).copy([editor.state.schema.text(text)]);
      editor.dispatch(editor.createTransaction().replaceNode([0], [next]));
    };
    const sync = () => {
      pair.sync(reverse);
      const doc = left.state.doc;
      expect(doc.childCount).toBe(2);
      expect(doc.child(1).textContent).toBe('Tail');
      expect(doc.child(0).attrs).toMatchObject({ nodeId: 'fig', src: '/plot.png', alt: concurrent === 'alt' ? 'Updated' : 'Plot' });
      return doc.child(0);
    };
    try {
      caption(left, 'First');
      if (concurrent === 'caption') caption(right, 'Second');
      else right.dispatch(right.createTransaction().setNodeAttrs([0], { alt: 'Updated' }));
      const merged = sync();
      expect(merged.content.map(child => child.text).sort()).toEqual(concurrent === 'caption' ? ['First', 'Second'] : ['First']);
      expect(undoCollaboration(left)).toBe(true);
      const other = sync();
      if (concurrent === 'caption') expect(other.content.map(child => child.text)).toEqual(['Second']);
      else expect(other.attrs.caption).toBe('Original');
      expect(redoCollaboration(left)).toBe(true);
      expect(sync().toJSON()).toEqual(merged.toJSON());
    } finally { pair.destroy(); }
  });
}

it.each([false, true])('does not write inferred defaults over a concurrent alignment change (reverse: %s)', reverse => {
  const content = { type: 'doc', content: ['One', 'Two'].map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
  const pair = peers(content, [CoreExtension], {}, [101, 202]);
  const { left, right, leftDoc, rightDoc, sync } = pair;
  const align = 'attr:' + retainedNameKey('align');
  const paragraphs = (doc: Y.Doc) => [...doc.getMap<Y.Map<unknown>>('fountain-nodes:nodes').values()]
    .filter(record => record.get('type') === 'paragraph');
  const alignments = () => left.state.doc.content.map(node => node.attrs.align);
  try {
    // A room written without the alignment extension relies on the reader's default.
    leftDoc.transact(() => paragraphs(leftDoc).forEach(record => record.delete(align)), 'peer');
    sync(reverse);
    expect(alignments()).toEqual(['left', 'left']);
    left.dispatch(left.createTransaction().setNodeAttrs([0], { align: 'center' }));
    right.dispatch(right.createTransaction().setNodeAttrs([1], { align: 'right' }));
    expect(paragraphs(rightDoc).filter(record => record.has(align))).toHaveLength(1);
    sync(reverse);
    expect(alignments()).toEqual(['center', 'right']);
    expect(undoCollaboration(right)).toBe(true); sync(!reverse);
    expect(alignments()).toEqual(['center', 'left']);
    expect(redoCollaboration(right)).toBe(true); sync(reverse);
    expect(alignments()).toEqual(['center', 'right']);
    left.dispatch(left.createTransaction().setNodeAttrs([0], { align: 'left' }));
    sync(!reverse);
    expect(alignments()).toEqual(['left', 'right']);
  } finally { pair.destroy(); }
});

it('keeps compact seed identities separate from later edits by the original writer and a peer', () => {
  const { left, right, leftDoc, rightDoc, sync, destroy } = peers(source, [CoreExtension], {}, [36, 37]);
  const keys = (doc: Y.Doc) => [...doc.getMap('fountain-nodes:nodes').keys()];
  try {
    const seed = keys(leftDoc);
    expect(seed).toHaveLength(3);
    expect([...leftDoc.getMap('fountain-nodes:identities').keys()]).toEqual(['s']);
    expect(leftDoc.getMap('fountain-nodes:placements').size).toBe(seed.length);
    expect(seed.every(key => /^s10-[0-9a-z]+$/.test(key))).toBe(true);
    for (const editor of [left, right]) {
      editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], editor === left ? 1 : 4)));
      expect(splitBlock(editor)).toBe(true);
    }
    const additions = [leftDoc, rightDoc].map(doc => keys(doc).filter(key => !seed.includes(key)));
    for (const ids of additions) {
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.every(key => /^[a-z0-9]{26,}$/.test(key))).toBe(true);
    }
    expect(new Set(additions.flat()).size).toBe(additions.flat().length);
    sync();
    expect(left.state.doc.childCount).toBe(4);
    expect(undoCollaboration(left)).toBe(true);
    sync(true);
    expect(undoCollaboration(right)).toBe(true);
    sync();
    expect(keys(leftDoc).filter(key => seed.includes(key))).toEqual(seed);
    expect(left.state.doc.child(0).textContent).toBe('Alpha');
  } finally { destroy(); }
});

function threePeers(reverse: boolean, content?: NodeJSON, clientIDs?: readonly [number, number, number?]) {
  const pair = peers(content, undefined, undefined, clientIDs && [clientIDs[0], clientIDs[1]]);
  const thirdDoc = new Y.Doc();
  if (clientIDs?.[2] !== undefined) thirdDoc.clientID = clientIDs[2];
  Y.applyUpdate(thirdDoc, Y.encodeStateAsUpdate(pair.leftDoc), 'seed');
  const third = pair.create(thirdDoc, 'third');
  const authors = [pair.left, pair.right, third];
  const documents = [pair.leftDoc, pair.rightDoc, thirdDoc];
  const otherBlocks = pair.left.state.doc.content.filter(node => node.type.name !== 'paragraph').map(node => node.toJSON());
  const exchange = () => {
    const updates = documents.map(document => Y.encodeStateAsUpdate(document));
    if (reverse) updates.reverse();
    for (const document of documents) for (const update of updates) Y.applyUpdate(document, update, 'peer');
    for (const editor of authors) {
      const status = getCollaborationState(editor);
      expect(status?.status, status?.error?.message).toBe('connected');
      expect(editor.getJSON()).toEqual(pair.left.getJSON());
    }
  };
  const sync = (paragraphs: string[]) => {
    exchange();
    for (const editor of authors) {
      expect(editor.state.doc.content.filter(node => node.type.name === 'paragraph').map(node => node.textContent)).toEqual(paragraphs);
      expect(editor.state.doc.content.filter(node => node.type.name !== 'paragraph').map(node => node.toJSON()))
        .toEqual(otherBlocks);
    }
  };
  return { ...pair, third, exchange, sync, destroy() { third.destroy(); thirdDoc.destroy(); pair.destroy(); } };
}

it.each(['before', 'after', 'both', 'insert block', 'insert on both sides offline'] as const)(
  'keeps a pending image replacement attached across an unrelated peer update (%s)', async kind => {
    const content: NodeJSON = { type: 'doc', content: [...source.content!, {
      type: 'paragraph', content: [{ type: 'text', text: 'After' }],
    }] };
    const { left, right, leftDoc, rightDoc, sync, destroy } = peers(content);
    let finishUpload!: (src: string) => void;
    const upload = new Promise<string>(resolve => { finishUpload = resolve; });
    const task = startImageUpload(left, new File(['replacement'], 'review.png', { type: 'image/png' }), {
      replacePath: [1], upload: () => upload,
    });
    try {
      const tx = right.createTransaction();
      if (kind === 'before' || kind === 'both') tx.insertText([0, 0], 0, 'Peer ');
      if (kind === 'after' || kind === 'both') tx.insertText([2, 0], 0, 'Peer ');
      if (kind === 'insert block') tx.replace(0, 0, [right.state.schema.node('paragraph', {}, [right.state.schema.text('Peer note')])]);
      if (kind === 'insert on both sides offline') {
        const note = (text: string) => right.state.schema.node('paragraph', {}, [right.state.schema.text(text)]);
        expect(right.dispatch(tx.replace(1, 1, [note('Before the image')]))).toBe(true);
        expect(right.dispatch(right.createTransaction().replace(3, 3, [note('After the image')]))).toBe(true);
      } else expect(right.dispatch(tx)).toBe(true);
      Y.applyUpdate(leftDoc, Y.encodeStateAsUpdate(rightDoc, Y.encodeStateVector(leftDoc)), 'peer');
      expect(left.getJSON()).toEqual(right.getJSON());
      finishUpload('/review.png');
      await expect(task.completion).resolves.toBe(true);
      sync();
      const images = left.state.doc.content.filter(node => node.type.name === 'image_super');
      expect(images.map(node => node.attrs.src)).toEqual(['/review.png']);
      expect(images[0].attrs.alt).toBe('Figure');
    } finally { task.cancel(); destroy(); }
  },
);

it('refuses a finished image upload when a peer removed its target beside an identical image', async () => {
  const content: NodeJSON = { type: 'doc', content: [...source.content!, source.content![1]] };
  const { left, right, sync, destroy } = peers(content);
  let finishUpload!: (src: string) => void;
  const upload = new Promise<string>(resolve => { finishUpload = resolve; });
  const task = startImageUpload(left, new File(['replacement'], 'review.png', { type: 'image/png' }), {
    replacePath: [1], upload: () => upload,
  });
  try {
    expect(right.dispatch(right.createTransaction().replace(1, 2, []))).toBe(true);
    sync();
    finishUpload('/review.png');
    await expect(task.completion).rejects.toThrow('no longer exists');
    expect(left.state.doc.content.filter(node => node.type.name === 'image_super').map(node => node.attrs.src)).toEqual(['/figure.png']);
  } finally { task.cancel(); destroy(); }
});

it.each([false, true])('preserves third-author typing through two independent cuts and author undo (reverse: %s)', reverse => {
  const { left, right, third, sync, destroy } = threePeers(reverse);
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(splitBlock(left)).toBe(true);
    right.dispatch(right.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    expect(splitBlock(right)).toBe(true);
    third.dispatch(third.createTransaction().setSelection(Selection.cursor([0, 0], 3)));
    expect(insertText(third, 'X')).toBe(true);
    sync(['Al', 'pXh', 'a']);

    expect(undoCollaboration(left)).toBe(true);
    sync(['AlpXh', 'a']);
    expect(redoCollaboration(left)).toBe(true);
    sync(['Al', 'pXh', 'a']);

    expect(undoCollaboration(right)).toBe(true);
    sync(['Al', 'pXha']);
    expect(redoCollaboration(right)).toBe(true);
    sync(['Al', 'pXh', 'a']);

    expect(undoCollaboration(third)).toBe(true);
    sync(['Al', 'ph', 'a']);
    expect(redoCollaboration(third)).toBe(true);
    sync(['Al', 'pXh', 'a']);
  } finally { destroy(); }
});

it.each([false, true])('preserves an offline paragraph join, split, and insertion from three authors (reverse: %s)', reverse => {
  const content: NodeJSON = { type: 'doc', content: ['Alpha', 'Beta', 'Tail'].map(text => ({
    type: 'paragraph', content: [{ type: 'text', text }],
  })) };
  const { left, right, third, sync, destroy } = threePeers(reverse, content);
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([1, 0], 0)));
    expect(deleteBackward(left)).toBe(true);
    expect(left.state.doc.child(0).textContent).toBe('AlphaBeta');
    right.dispatch(right.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(splitBlock(right)).toBe(true);
    third.dispatch(third.createTransaction().setSelection(Selection.cursor([0, 0], 3)));
    expect(insertText(third, 'X')).toBe(true);
    sync(['Al', 'pXhaBeta', 'Tail']);
    const moved = third.state.doc.child(1);
    const tail = moved.childCount - 1;
    third.dispatch(third.createTransaction().setSelection(Selection.cursor([1, tail], moved.child(tail).nodeSize)));
    expect(insertText(third, '!')).toBe(true);
    sync(['Al', 'pXhaBeta!', 'Tail']);
    expect(undoCollaboration(left)).toBe(true);
    sync(['Al', 'pXha', 'Beta!', 'Tail']);
    expect(redoCollaboration(left)).toBe(true);
    sync(['Al', 'pXhaBeta!', 'Tail']);
    expect(undoCollaboration(right)).toBe(true);
    sync(['AlpXhaBeta!', 'Tail']);
  } finally { destroy(); }
});

it.each([false, true])('retains both split boundaries after a third author deletes across them (reverse: %s)', reverse => {
  const { left, right, third, sync, destroy } = threePeers(reverse);
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(splitBlock(left)).toBe(true);
    right.dispatch(right.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    expect(splitBlock(right)).toBe(true);
    third.dispatch(third.createTransaction().setSelection(Selection.range([0, 0], 1, [0, 0], 4)));
    expect(deleteBackward(third)).toBe(true);
    sync(['A', '', 'a']);
    expect(undoCollaboration(third)).toBe(true);
    sync(['Al', 'ph', 'a']);
    expect(redoCollaboration(third)).toBe(true);
    sync(['A', '', 'a']);
    expect(undoCollaboration(right)).toBe(true);
    sync(['A', 'a']);
  } finally { destroy(); }
});

it.each([false, true])('keeps editing after concurrent quote and list wrapping with offline typing (reverse: %s)', async reverse => {
  const { left, right, leftDoc, third, exchange, destroy } = threePeers(reverse, undefined, reverse ? [101, 202] : [202, 101]);
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(toggleQuote(left)).toBe(true);
    right.dispatch(right.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(toggleList(right, 'bullet')).toBe(true);
    third.dispatch(third.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(insertText(third, 'X')).toBe(true);
    exchange();
    expect(left.state.doc.childCount).toBe(2);
    expect(left.state.doc.child(0).type.name).toBe(reverse ? 'bullet_list' : 'blockquote');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(left.state.doc.child(1).type.name).toBe('image_super');
    expect(undoCollaboration(third)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).textContent).toBe('Alpha');
    expect(redoCollaboration(third)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    const wrapper = left.state.doc.child(0).type.name;
    const winner = wrapper === 'blockquote' ? left : right;
    expect(undoCollaboration(winner)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(left.state.doc.childCount).toBe(2);
    const bytes = Y.encodeStateAsUpdate(leftDoc);
    const checkpoint = await captureRetainedCheckpoint(leftDoc, left.state.schema, 'wrap-test');
    const reopened = await restoreRetainedCheckpoint(checkpoint, left.state.schema, 'wrap-test');
    try {
      expect(reopened.baseDocument.toJSON()).toEqual(left.getJSON());
      expect(Y.encodeStateAsUpdate(leftDoc)).toEqual(bytes);
    } finally { reopened.document.destroy(); }
    expect(redoCollaboration(winner)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe(wrapper);
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(moveBlock(third, 0, 1)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('image_super');
    expect(left.state.doc.child(1).textContent).toBe('AlXpha');
    expect(undoCollaboration(third)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
  } finally { destroy(); }
});

it.each([false, true])('keeps third-author text in place after both competing wraps are undone (winner first: %s)', winnerFirst => {
  const { left, right, third, exchange, sync, destroy } = threePeers(winnerFirst, undefined, [202, 101]);
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(toggleQuote(left)).toBe(true);
    right.dispatch(right.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(toggleList(right, 'bullet')).toBe(true);
    third.dispatch(third.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(insertText(third, 'X')).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('blockquote');
    const [first, second] = winnerFirst ? [left, right] : [right, left];
    expect(undoCollaboration(first)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe(winnerFirst ? 'bullet_list' : 'blockquote');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(undoCollaboration(second)).toBe(true);
    sync(['AlXpha']);
    expect(left.state.doc.child(0).type.name).toBe('paragraph');
    expect(left.state.doc.child(1).type.name).toBe('image_super');
    expect(redoCollaboration(second)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe(winnerFirst ? 'bullet_list' : 'blockquote');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(redoCollaboration(first)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('blockquote');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
  } finally { destroy(); }
});

it('recovers the next surviving wrapper in native conflict order', () => {
  const roomIds = vi.spyOn(globalThis.crypto, 'randomUUID')
    .mockReturnValueOnce('00000000-0000-4000-8000-000000000003')
    .mockReturnValueOnce('00000000-0000-4000-8000-000000000002')
    .mockReturnValueOnce('00000000-0000-4000-8000-000000000001');
  let pair: ReturnType<typeof threePeers>;
  try { pair = threePeers(false, undefined, [303, 202, 101]); }
  finally { roomIds.mockRestore(); }
  const { left, right, third, exchange, sync, destroy } = pair;
  try {
    for (const editor of [left, right, third]) {
      editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    }
    expect(toggleQuote(left)).toBe(true);
    expect(toggleList(right, 'ordered')).toBe(true);
    expect(insertText(third, 'X')).toBe(true);
    expect(toggleList(third, 'bullet')).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('blockquote');
    expect(undoCollaboration(left)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('ordered_list');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(undoCollaboration(right)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('bullet_list');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(undoCollaboration(third)).toBe(true);
    sync(['AlXpha']);
    expect(redoCollaboration(third)).toBe(true);
    exchange();
    expect(left.state.doc.child(0).type.name).toBe('bullet_list');
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
  } finally { destroy(); }
});

for(const reverse of [false,true])it(`preserves a history-neutral shared update through author undo/redo (reverse: ${reverse})`,()=>{
  const pair=peers();try{
    pair.left.dispatch(pair.left.createTransaction().setNodeAttrs([0],{review:'first'}).setMeta('addToHistory',false));pair.sync(reverse);
    expect(undoCollaboration(pair.left)).toBe(false);
    pair.left.dispatch(pair.left.createTransaction().setSelection(Selection.cursor([0,0],2)));expect(insertText(pair.left,'X')).toBe(true);
    pair.left.dispatch(pair.left.createTransaction().setNodeAttrs([0],{review:'second'}).setMeta('addToHistory',false));pair.sync(reverse);
    expect(undoCollaboration(pair.left)).toBe(true);pair.sync(reverse);
    expect(pair.left.state.doc.child(0).textContent).toBe('Alpha');expect(pair.left.state.doc.child(0).attrs.review).toBe('second');
    expect(redoCollaboration(pair.left)).toBe(true);pair.sync(reverse);
    expect(pair.left.state.doc.child(0).textContent).toBe('AlXpha');expect(pair.left.state.doc.child(0).attrs.review).toBe('second');
  }finally{pair.destroy();}
});

for (const reverse of [false, true]) it('reflects observer metadata without undoing it with the author edit (reverse exchange: ' + reverse + ')', () => {
  const pair = peers();
  try {
    let written = false;
    const observer = () => {
      if (!written) { written = true; pair.leftDoc.getMap('fountain-nodes:root').set('attr:' + retainedNameKey('observer'), 'true'); }
    };
    pair.leftDoc.on('afterTransaction', observer);
    pair.left.dispatch(pair.left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(insertText(pair.left, 'X')).toBe(true);
    expect(pair.left.state.doc.attrs.observer).toBe(true);
    pair.sync(reverse); expect(pair.right.state.doc.attrs.observer).toBe(true);
    expect(undoCollaboration(pair.left)).toBe(true); pair.sync(reverse);
    expect(pair.left.state.doc.child(0).textContent).toBe('Alpha'); expect(pair.left.state.doc.attrs.observer).toBe(true);
    expect(redoCollaboration(pair.left)).toBe(true); pair.sync(reverse);
    expect(pair.left.state.doc.child(0).textContent).toBe('AlXpha'); expect(pair.left.state.doc.attrs.observer).toBe(true);
    pair.leftDoc.off('afterTransaction', observer);
  } finally { pair.destroy(); }
});

for (const reverse of [false, true]) it.each([false, true])(`follows a move between identical paragraphs during peer typing (concurrent: %s, reverse: ${reverse})`, concurrent => {
  const pair = peers({ type: 'doc', content: ['same', 'same'].map(text => ({
    type: 'paragraph', content: [{ type: 'text', text }],
  })) });
  try {
    pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([0, 0], 4)));
    expect(moveBlock(pair.left, 0, 1)).toBe(true);
    if (!concurrent) pair.sync(reverse);
    expect(insertText(pair.right, '!')).toBe(true);
    const check = (expected: string[]) => {
      pair.sync(reverse);
      for (const editor of [pair.left, pair.right]) {
        expect(editor.state.doc.content.map(node => node.textContent)).toEqual(expected);
        expect(getCollaborationState(editor)?.status).toBe('connected');
      }
    };
    check(['same', 'same!']);
    expect(undoCollaboration(pair.left)).toBe(true);
    check(['same!', 'same']);
    expect(redoCollaboration(pair.left)).toBe(true);
    check(['same', 'same!']);
  } finally { pair.destroy(); }
});

for (const reverse of [false, true]) it.each([false, true])(`retains a reordered sibling list, peer typing and author history (concurrent: %s, reverse exchange: ${reverse})`, concurrent => {
  const content: NodeJSON = { ...source, content: [...['Alpha','Beta','Gamma','Delta'].map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })), source.content![1]] };
  const pair = peers(content);
  try {
    expect(moveBlock(pair.left, 0, 3)).toBe(true);
    if (concurrent) { pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([0, 0], 2))); expect(insertText(pair.right, 'X')).toBe(true); }
    pair.sync(reverse);
    expect(pair.left.state.doc.content.slice(0,4).map(node=>node.textContent)).toEqual(['Beta','Gamma','Delta',concurrent?'AlXpha':'Alpha']);
    expect(pair.left.state.doc.attrs).toEqual({audit:'root'}); expect(pair.left.state.doc.child(4).type.name).toBe('image_super');
    expect(undoCollaboration(pair.left)).toBe(true); pair.sync(reverse);
    expect(pair.left.state.doc.content.slice(0,4).map(node=>node.textContent)).toEqual([concurrent?'AlXpha':'Alpha','Beta','Gamma','Delta']);
    expect(redoCollaboration(pair.left)).toBe(true); pair.sync(reverse);
    expect(pair.left.state.doc.content.slice(0,4).map(node=>node.textContent)).toEqual(['Beta','Gamma','Delta',concurrent?'AlXpha':'Alpha']);
  } finally {pair.destroy();}
});

for (const reverse of [false, true]) it('retains peer edits in other immutable paragraphs and untouched rich content (reverse exchange: ' + reverse + ')', () => {
  const content: NodeJSON = { ...source, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Alpha' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Beta' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Gam', marks: [{ type: 'strong' }] }, { type: 'text', text: 'ma' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Delta' }] }, source.content![1],
  ] };
  const pair = peers(content);
  try {
    const rich = pair.left.getJSON().content![2], image = pair.left.getJSON().content![4];
    pair.left.dispatch(pair.left.createTransaction().setSelection(Selection.cursor([1, 0], 2)));
    expect(insertText(pair.left, 'X')).toBe(true);
    pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(insertText(pair.right, 'Z')).toBe(true);
    pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([3, 0], 3)));
    expect(insertText(pair.right, 'Y')).toBe(true);
    pair.sync(reverse);
    const final = pair.left.getJSON();
    expect(pair.left.state.doc.content.slice(0, 4).map(node => node.textContent)).toEqual(['AlZpha', 'BeXta', 'Gamma', 'DelYta']);
    expect(final.content![2]).toEqual(rich); expect(final.content![4]).toEqual(image);
    expect(undoCollaboration(pair.left)).toBe(true); pair.sync(reverse);
    expect(pair.left.state.doc.content.slice(0, 4).map(node => node.textContent)).toEqual(['AlZpha', 'Beta', 'Gamma', 'DelYta']);
    expect(redoCollaboration(pair.left)).toBe(true); pair.sync(reverse); expect(pair.left.getJSON()).toEqual(final);
  } finally { pair.destroy(); }
});

for (const reverse of [false, true]) it.each(['quote', 'bullet', 'ordered', 'task', 'mark', 'split'] as const)(
  `retains offline typing through the actual collaboration lifecycle and %s (reverse exchange: ${reverse})`, kind => {
    const pair = peers();
    try {
      const image = pair.left.state.doc.child(1).toJSON();
      pair.left.dispatch(pair.left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
      expect(insertText(pair.left, 'X')).toBe(true);
      pair.right.dispatch(pair.right.createTransaction().setSelection(kind === 'mark' ? Selection.range([0, 0], 1, [0, 0], 4) : Selection.cursor([0, 0], 3)));
      expect(kind === 'quote' ? toggleQuote(pair.right) : kind === 'mark' ? setMark(pair.right, 'strong')
        : kind === 'split' ? splitBlock(pair.right) : toggleList(pair.right, kind)).toBe(true);
      pair.sync(reverse);
      if (kind === 'split') expect(pair.left.state.doc.content.slice(0, 2).map(node => node.textContent)).toEqual(['AlXp', 'ha']);
      else expect(pair.left.state.doc.child(0).textContent).toBe('AlXpha');
      expect(pair.left.state.doc.content.at(-1)!.toJSON()).toEqual(image); expect(pair.left.state.doc.attrs).toEqual({ audit: 'root' });
      expect(undoCollaboration(pair.right)).toBe(true); pair.sync(reverse);
      expect(pair.left.state.doc.child(0).type.name).toBe('paragraph'); expect(pair.left.state.doc.child(0).textContent).toBe('AlXpha');
      expect(redoCollaboration(pair.right)).toBe(true); pair.sync(reverse);
    } finally { pair.destroy(); }
  });

it.each([false, true])('retains mixed range direction and awareness through remote text insertion (backward: %s)', backward => {
  const pair = peers();
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new RangeSelection(pair.left.state.doc, backward ? 9 : 2, backward ? 2 : 9)));
    expect(getCollaborationState(pair.right)?.presences[0]?.selection).toEqual({ anchor: backward ? 9 : 2, head: backward ? 2 : 9 });
    pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([0, 0], 0))); expect(insertText(pair.right, 'ZZ')).toBe(true); pair.sync();
    expect(pair.left.state.selection).toMatchObject({ kind: 'range', anchor: backward ? 11 : 4, head: backward ? 4 : 11 });
    expect(getCollaborationState(pair.right)?.presences[0]?.selection).toEqual({ anchor: backward ? 11 : 4, head: backward ? 4 : 11 });
  } finally { pair.destroy(); }
});

it.each([-1, 1] as const)('retains a root gap and its insertion association (%s)', association => {
  const pair = peers();
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new GapSelection(pair.left.state.doc, 9, association)));
    pair.right.dispatch(pair.right.createTransaction().replace(2, 2, [pair.right.state.schema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] })])); pair.sync();
    expect(pair.left.state.selection).toMatchObject({ kind: 'gap', position: association < 0 ? 9 : 15, association });
  } finally { pair.destroy(); }
});

it.each(['node', 'all'] as const)('retains a complete %s selection through remote edits', kind => {
  const pair = peers();
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(kind === 'node' ? new NodeSelection(pair.left.state.doc, [1]) : new AllSelection(pair.left.state.doc)));
    pair.right.dispatch(pair.right.createTransaction().insertText([0, 0], 0, 'ZZ')); pair.sync();
    expect(pair.left.state.selection.kind).toBe(kind);
    if (kind === 'node') expect(pair.left.state.selection).toMatchObject({ nodePath: [1], structuralFrom: 9, structuralTo: 11 });
  } finally { pair.destroy(); }
});

it('retains a cell selection when another peer inserts a block before its table', () => {
  const pair = peers({ type: 'doc', content: [{ type: 'table', content: [{ type: 'table_row', content: [
    { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
    { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
  ] }] }] });
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new CellSelection(pair.left.state.doc, [0, 0, 0], [0, 0, 1])));
    pair.right.dispatch(pair.right.createTransaction().replace(0, 0, [pair.right.state.schema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'text', text: 'Before' }] })])); pair.sync();
    expect(pair.left.state.selection).toMatchObject({ kind: 'cell', anchorCellPath: [1, 0, 0], headCellPath: [1, 0, 1] });
  } finally { pair.destroy(); }
});

it.each([-1, 1] as const)('retains a gap at the beginning with association %s', association => {
  const pair = peers();
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new GapSelection(pair.left.state.doc, 0, association)));
    pair.right.dispatch(pair.right.createTransaction().replace(0, 0, [pair.right.state.schema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] })])); pair.sync();
    expect(pair.left.state.selection).toMatchObject({ kind: 'gap', position: association < 0 ? 0 : 6, association });
  } finally { pair.destroy(); }
});

it('retains a gap inside a copied quote owner while a peer appends a block', () => {
  const pair = peers({ type: 'doc', content: [{ type: 'blockquote', content: source.content }] });
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new GapSelection(pair.left.state.doc, 10, -1)));
    const quote = pair.right.state.doc.child(0);
    pair.right.dispatch(pair.right.createTransaction().replaceNode([0], [quote.copy([...quote.content,
      pair.right.state.schema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] }),
    ])])); pair.sync();
    expect(pair.left.state.selection).toMatchObject({ kind: 'gap', position: 10, parentPath: [0], index: 2, association: -1 });
  } finally { pair.destroy(); }
});

it.each([[false, false], [true, false], [false, true], [true, true]])('undoes restored formatting before an earlier edit (reverse %s, deleted typing %s)', (reverse, deletedTyping) => {
  const pair = peers({ type: 'doc', content: ['ABCD', 'Prior'].map(text => ({
    type: 'paragraph', content: [{ type: 'text', text }],
  })) }, [CoreExtension], {}, reverse ? [101, 202] : [202, 101]);
  const { left, right } = pair;
  const sync = (text: string, bold: boolean, prior = 'Prior!') => {
    pair.sync(reverse);
    const paragraph = left.state.doc.child(0);
    expect(paragraph.textContent).toBe(text);
    expect(paragraph.content.filter(node => node.marks.some(mark => mark.type.name === 'strong')).map(n => n.text)).toEqual(bold ? ['AB'] : []);
    expect(left.state.doc.child(1).textContent).toBe(prior);
  };
  try {
    right.dispatch(right.createTransaction().insertText([1, 0], 5, '!'));
    right.dispatch(right.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 2)));
    expect(setMark(right, 'strong')).toBe(true);
    sync('ABCD', true);
    left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 1], 2)));
    const paste = left.state.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'NEW', marks: [{ type: 'em' }] },
    ] }] });
    expect(insertDocument(left, paste)).toBe(true);
    sync('NEW', false);
    expect(undoCollaboration(left)).toBe(true);
    sync('ABCD', true);
    expect(redoCollaboration(left)).toBe(true);
    sync('NEW', false);
    expect(undoCollaboration(left)).toBe(true);
    sync('ABCD', true);
    if (deletedTyping) {
      right.dispatch(right.createTransaction().insertText([1, 0], 6, '?'));
      sync('ABCD', true, 'Prior!?');
      left.dispatch(left.createTransaction().replaceText([1, 0], 6, 7, ''));
      sync('ABCD', true);
    }
    expect(undoCollaboration(right)).toBe(true);
    sync('ABCD', false);
    expect(redoCollaboration(right)).toBe(true);
    sync('ABCD', true);
    expect(undoCollaboration(right)).toBe(true);
    sync('ABCD', false);
    expect(undoCollaboration(right)).toBe(true);
    sync('ABCD', false, 'Prior');
  } finally { pair.destroy(); }
});

it('leaves identical text pasted by a different author alone on format undo', () => {
  const pair = peers();
  const { left, right } = pair;
  try {
    right.dispatch(right.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 2)));
    expect(setMark(right, 'strong')).toBe(true);
    pair.sync();
    const copy = left.state.doc.child(0);
    left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 1], 3)));
    // A direct paste of an identical slice is a no-op. Replace the text
    // first so the second paste must allocate fresh character identities.
    expect(insertText(left, 'Other')).toBe(true);
    pair.sync();
    expect(right.state.doc.child(0).textContent).toBe('Other');
    left.dispatch(left.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 5)));
    expect(insertDocument(left, left.state.schema.node('doc', {}, [copy]))).toBe(true);
    pair.sync();
    expect(right.state.doc.child(0).toJSON()).toEqual(copy.toJSON());
    undoCollaboration(right);
    pair.sync();
    expect(left.state.doc.child(0).toJSON()).toEqual(copy.toJSON());
  } finally { pair.destroy(); }
});

it.each([false, true])('skips redundant format history after a peer deletes the last authored character (reverse: %s)', reverse => {
  const pair = peers();
  const { left, right } = pair;
  const select = (offset: number) => left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], offset)));
  try {
    select(2);
    expect(insertText(left, 'X')).toBe(true);
    select(5);
    expect(insertText(left, 'Y')).toBe(true);
    pair.sync(reverse);
    right.dispatch(right.createTransaction().replaceText([0, 0], 5, 6, ''));
    pair.sync(reverse);

    select(0);
    expect(undoCollaboration(left)).toBe(true);
    pair.sync(reverse);
    expect(left.state.doc.child(0).textContent).toBe('Alpha');
    expect(left.state.selection).toMatchObject({ path: [0, 0], from: 2, to: 2 });
    expect(canUndoCollaboration(left)).toBe(false);

    expect(redoCollaboration(left)).toBe(true);
    pair.sync(reverse);
    expect(left.state.doc.child(0).textContent).toBe('AlXpha');
    expect(left.state.selection).toMatchObject({ path: [0, 0], from: 3, to: 3 });
    expect(canRedoCollaboration(left)).toBe(false);
    expect(redoCollaboration(left)).toBe(false);
  } finally { pair.destroy(); }
});

it('leaves the caret and redo empty when only redundant format history remains', () => {
  const pair = peers();
  const { left, right } = pair;
  try {
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(insertText(left, 'X')).toBe(true);
    pair.sync();
    right.dispatch(right.createTransaction().replaceText([0, 0], 2, 3, ''));
    pair.sync();
    left.dispatch(left.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(undoCollaboration(left)).toBe(false);
    pair.sync();
    expect(left.state.doc.child(0).textContent).toBe('Alpha');
    expect(left.state.selection).toMatchObject({ path: [0, 0], from: 0, to: 0 });
    expect(canUndoCollaboration(left)).toBe(false);
    expect(canRedoCollaboration(left)).toBe(false);
  } finally { pair.destroy(); }
});

it('restores a backward range on author undo while retaining a remote insertion', () => {
  const pair = peers();
  try {
    pair.left.dispatch(pair.left.createTransaction().setSelection(new RangeSelection(pair.left.state.doc, 9, 2)));
    expect(insertText(pair.left, 'X')).toBe(true); pair.sync();
    pair.right.dispatch(pair.right.createTransaction().setSelection(Selection.cursor([0, 0], 0))); expect(insertText(pair.right, 'R')).toBe(true); pair.sync();
    expect(undoCollaboration(pair.left)).toBe(true);
    expect(pair.left.state.doc.child(0).textContent).toBe('RAlpha'); expect(pair.left.state.doc.child(1).type.name).toBe('image_super');
    expect(pair.left.state.selection).toMatchObject({ kind: 'range', anchor: 10, head: 3 }); pair.sync();
    expect(redoCollaboration(pair.left)).toBe(true); pair.sync(); expect(pair.left.state.doc.child(0).textContent).toBe('RAX');
  } finally { pair.destroy(); }
});

it('keeps legacy documents untouched and reports an incompatible room', () => {
  const document = new Y.Doc(), user = { id: 'test', name: 'Test', color: '#a855f7' };
  const oldKit = composeExtensions([CoreExtension, createYjsCollaborationExtension({ document, user })]);
  const legacy = createEditor({ schema: oldKit.schema, plugins: oldKit.plugins, content: source });
  const original = Y.encodeStateVector(document), fragment = document.getXmlFragment('fountain').toString();
  const kit = composeExtensions([CoreExtension, createRetainedYjsCollaborationExtension({ document, user })]);
  const next = createEditor({ schema: kit.schema, plugins: kit.plugins, content: source });
  try {
    expect(getCollaborationState(next)?.status).toBe('error'); expect(getCollaborationState(next)?.error?.message).toContain('original shared data preserved');
    expect(Y.encodeStateVector(document)).toEqual(original); expect(document.getXmlFragment('fountain').toString()).toBe(fragment);
    expect(legacy.getJSON()).toEqual(next.getJSON());
  } finally { legacy.destroy(); next.destroy(); document.destroy(); }
});

it.each([
  ['legacy', 'insert'], ['legacy', 'delete'], ['retained', 'insert'], ['retained', 'delete'],
] as const)('does not seed %s storage from an incomplete %s update', (protocol, operation) => {
  const factory = protocol === 'legacy' ? createYjsCollaborationExtension : createRetainedYjsCollaborationExtension;
  const original = new Y.Doc(), joining = new Y.Doc();
  const provider = { connect: vi.fn() };
  const make = (document: Y.Doc, text: string, transport?: YjsProvider) => {
    const kit = composeExtensions([CoreExtension, factory({
      document, provider: transport, user: { id: 'author', name: 'Author', color: '#7048e8' },
    })]);
    return createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    } });
  };
  const author = make(original, 'Alpha');
  const initial = Y.encodeStateAsUpdate(original);
  const vector = Y.encodeStateVector(original);
  author.dispatch(author.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
  expect(operation === 'insert' ? insertText(author, 'X') : deleteBackward(author)).toBe(true);
  Y.applyUpdate(joining, Y.encodeStateAsUpdate(original, vector));
  expect(operation === 'insert' ? joining.store.pendingStructs : joining.store.pendingDs).not.toBeNull();
  const staged = Y.encodeStateAsUpdate(joining);
  const waiting = make(joining, 'My draft', provider);
  try {
    expect(getCollaborationState(waiting)?.error?.message).toContain('unresolved update dependencies');
    expect(provider.connect).not.toHaveBeenCalled();
    expect(Y.encodeStateAsUpdate(joining)).toEqual(staged);
    waiting.dispatch(waiting.createTransaction().setSelection(Selection.cursor([0, 0], 8)));
    expect(insertText(waiting, '!')).toBe(true);
    Y.applyUpdate(joining, initial);
    expect(joining.store.pendingStructs).toBeNull();
    expect(joining.store.pendingDs).toBeNull();
    expect(reconnectCollaboration(waiting)).toBe(false);
    expect(waiting.state.doc.textContent).toBe('My draft!');
    expect(joining.getXmlFragment('fountain').length).toBe(1);

    const recovered = make(joining, 'Unused fallback', provider);
    try {
      expect(provider.connect).toHaveBeenCalledOnce();
      expect(recovered.getJSON()).toEqual(author.getJSON());
    } finally { recovered.destroy(); }
  } finally { waiting.destroy(); author.destroy(); joining.destroy(); original.destroy(); }
});

it('uses no browser globals for the connected adapter and removes awareness subscriptions on destroy', () => {
  const pair = peers();
  expect(typeof globalThis.document).toBe('undefined'); expect(typeof globalThis.window).toBe('undefined'); expect(pair.listeners.size).toBe(2);
  pair.left.destroy(); pair.right.destroy(); expect(pair.listeners.size).toBe(0);
  pair.leftDoc.destroy(); pair.rightDoc.destroy();
});

it('reads a complete structured join once and picks up observer edits during missing field repair', () => {
  const definition = defineStructuredAttribute({ nodeType: 'structured_panel', attribute: 'config', root: 'object' });
  const panel = defineExtension({ name: 'test-panel', nodes: { structured_panel: { group: 'block', atom: true } } });
  const pair = peers({ type: 'doc', content: [{ type: 'structured_panel', attrs: { nodeId: 'panel-1', config: { columns: 2 } } }] },
    [CoreExtension, panel], { structuredAttributes: { definitions: [definition] } });
  const doc = new Y.Doc();
  const read = vi.spyOn(RetainedDocumentStore.prototype, 'read');
  try {
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(pair.leftDoc));
    const map = doc.getMap('fountain:structured-attributes');
    expect(map.size).toBe(1);
    const first = pair.create(doc, 'first');
    expect(read).toHaveBeenCalledTimes(1);
    first.destroy();
    map.clear();
    map.observe(() => doc.getMap('fountain-nodes:root').set('attr:' + retainedNameKey('observer'), 'true'));
    const second = pair.create(doc, 'second');
    try {
      expect(map.size).toBe(1);
      expect(second.state.doc.attrs.observer).toBe(true);
      expect(setStructuredAttribute(second, [0], definition, ['columns'], 3)).toBe(true);
      expect(undoCollaboration(second)).toBe(true);
      expect(second.state.doc.child(0).attrs.config).toEqual({ columns: 2 });
      expect(second.state.doc.attrs.observer).toBe(true);
    } finally { second.destroy(); }
  } finally { read.mockRestore(); doc.destroy(); pair.destroy(); }
});

it('merges separate nested structured attributes and undoes only the author field', () => {
  const definition = defineStructuredAttribute({ nodeType: 'structured_panel', attribute: 'config', root: 'object' });
  const panel = defineExtension({ name: 'test-panel', nodes: { structured_panel: { group: 'block', atom: true } } });
  const pair = peers({ type: 'doc', content: [{ type: 'structured_panel', attrs: { nodeId: 'panel-1', config: { layout: { columns: 2, compact: false } } } }] },
    [CoreExtension, panel], { structuredAttributes: { definitions: [definition] } });
  try {
    expect(setStructuredAttribute(pair.left, [0], definition, ['layout', 'columns'], 4)).toBe(true);
    expect(setStructuredAttribute(pair.right, [0], definition, ['layout', 'compact'], true)).toBe(true); pair.sync();
    expect(pair.left.state.doc.child(0).attrs.config).toEqual({ layout: { columns: 4, compact: true } });
    expect(undoCollaboration(pair.left)).toBe(true); pair.sync(true);
    expect(pair.left.state.doc.child(0).attrs.config).toEqual({ layout: { columns: 2, compact: true } });
    expect(redoCollaboration(pair.left)).toBe(true); pair.sync();
    expect(pair.left.state.doc.child(0).attrs.config).toEqual({ layout: { columns: 4, compact: true } });
  } finally { pair.destroy(); }
});

it('keeps a pending figure replacement when a structured panel and surrounding blocks change offline', async () => {
  const definition = defineStructuredAttribute({ nodeType: 'structured_panel', attribute: 'config', root: 'object' });
  const panel = defineExtension({ name: 'test-panel', nodes: { structured_panel: { group: 'block', atom: true } } });
  const { left, right, sync, destroy } = peers({ type: 'doc', content: [...source.content!,
    { type: 'structured_panel', attrs: { nodeId: 'panel-1', config: { reviewed: false } } },
  ] }, [CoreExtension, panel], { structuredAttributes: { definitions: [definition] } });
  let finish!: (src: string) => void;
  const upload = new Promise<string>(resolve => { finish = resolve; });
  const original = left.state.doc.child(1);
  const task = startImageUpload(left, new File(['replacement'], 'review.png', { type: 'image/png' }), {
    replacePath: [1], upload: () => upload,
  });
  try {
    const paragraph = (text: string) => right.state.schema.node('paragraph', {}, [right.state.schema.text(text)]);
    expect(right.dispatch(right.createTransaction().replace(1, 1, [paragraph('Review the figure')]))).toBe(true);
    expect(right.dispatch(right.createTransaction().replace(3, 3, [paragraph('Source confirmed')]))).toBe(true);
    expect(setStructuredAttribute(right, [4], definition, ['reviewed'], true)).toBe(true);
    sync();
    const sharedFigure = left.state.doc.child(2);
    finish('/review.png');
    await expect(task.completion).resolves.toBe(true);
    expect(sharedFigure).toBe(original);
    sync();
    expect(left.state.doc.child(2).attrs.src).toBe('/review.png');
    expect(left.state.doc.child(4).attrs.config).toEqual({ reviewed: true });
    expect(left.state.doc.child(3).textContent).toBe('Source confirmed');
  } finally { task.cancel(); destroy(); }
});

function standalone(document: Y.Doc, text: string, provider?: YjsProvider, structured = false) {
  const structuredAttributes = structured ? { definitions: [
    defineStructuredAttribute({ nodeType: 'image_super', attribute: 'config', root: 'object' }),
  ] } : undefined;
  const adapter = new RetainedYjsCollaborationAdapter({ document, provider, structuredAttributes, user: { id: 'test', name: 'Test', color: '#a855f7' } });
  const kit = composeExtensions([CoreExtension, createCollaborationExtension({ adapter: () => adapter })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
  return { adapter, editor };
}

it.each([false, true])('uses one complete initial projection and keeps the first edit and undo indexed (structured fields enabled = %s)', structured => {
  const document = new Y.Doc();
  const read = vi.spyOn(RetainedDocumentStore.prototype, 'read');
  const { editor } = standalone(document, 'Hello', undefined, structured);
  try {
    expect(getCollaborationState(editor)?.status).toBe('connected');
    expect(read).toHaveBeenCalledTimes(1);
    editor.dispatch(editor.createTransaction().insertText([0, 0], 5, '!'));
    expect(editor.getText()).toBe('Hello!');
    expect(undoCollaboration(editor)).toBe(true);
    expect(editor.getText()).toBe('Hello');
    expect(redoCollaboration(editor)).toBe(true);
    expect(editor.getText()).toBe('Hello!');
  } finally { read.mockRestore(); editor.destroy(); document.destroy(); }
});

for (const phase of ['beforeObserverCalls', 'afterTransaction', 'afterAllTransactions'] as const)
  it.each([false, true])('reprojects a fresh room when a host writes during ' + phase + ' (structured fields enabled = %s)', structured => {
    const document = new Y.Doc();
    const metadata = document.getMap('fountain:document');
    const root = document.getMap('fountain-nodes:root');
    const observe = () => {
      if (metadata.get('seeded') !== true) return;
      document.off(phase, observe);
      root.set('attr:' + retainedNameKey('observer'), 'true');
    };
    document.on(phase, observe);
    const { editor } = standalone(document, 'Hello', undefined, structured);
    try {
      expect(getCollaborationState(editor)?.status).toBe('connected');
      expect(editor.state.doc.attrs.observer).toBe(true);
      editor.dispatch(editor.createTransaction().insertText([0, 0], 5, '!'));
      expect(undoCollaboration(editor)).toBe(true);
      expect(editor.state.doc.attrs.observer).toBe(true);
      expect(editor.getText()).toBe('Hello');
    } finally { editor.destroy(); document.destroy(); }
  });

it('retires an old provider and shared document when replacing the adapter on the same editor', () => {
  const firstDoc = new Y.Doc(), secondDoc = new Y.Doc(), firstListeners = new Set<(value: string | { status?: string }) => void>();
  standalone(firstDoc, 'First').editor.destroy();
  const firstProvider: YjsProvider = { connect: vi.fn(), disconnect: vi.fn(), on: (_event, listener) => { firstListeners.add(listener); }, off: (_event, listener) => { firstListeners.delete(listener); } };
  const secondProvider: YjsProvider = { connect: vi.fn(), disconnect: vi.fn() };
  const first = standalone(firstDoc, 'First', firstProvider), seed = standalone(secondDoc, 'Second'); seed.editor.destroy();
  const staleStatus = [...firstListeners][0];
  try {
    const replacement = new RetainedYjsCollaborationAdapter({ document: secondDoc, provider: secondProvider, user: { id: 'test', name: 'Test', color: '#a855f7' } });
    expect(replaceCollaborationAdapter(first.editor, replacement)).toBe(true); expect(first.editor.getText()).toBe('Second');
    expect(firstProvider.disconnect).toHaveBeenCalledTimes(1); expect(firstListeners.size).toBe(0); expect(secondProvider.connect).toHaveBeenCalledTimes(1);
    staleStatus('disconnected'); expect(getCollaborationState(first.editor)?.status).toBe('connected');
    const oldPeer = standalone(firstDoc, 'Unused');
    try { oldPeer.editor.dispatch(oldPeer.editor.createTransaction().insertText([0, 0], 0, 'Old ')); expect(first.editor.getText()).toBe('Second'); }
    finally { oldPeer.editor.destroy(); }
    const newPeer = standalone(secondDoc, 'Unused');
    try { newPeer.editor.dispatch(newPeer.editor.createTransaction().insertText([0, 0], 0, 'Fresh ')); expect(first.editor.getText()).toBe('Fresh Second'); }
    finally { newPeer.editor.destroy(); }
  } finally { first.editor.destroy(); firstDoc.destroy(); secondDoc.destroy(); }
  expect(secondProvider.disconnect).toHaveBeenCalledTimes(1);
});

it('does not revive a disconnected session after its pending provider connection resolves', async () => {
  const document = new Y.Doc(); let resolve!: () => void;
  standalone(document, 'Pending').editor.destroy();
  const provider: YjsProvider = { connect: vi.fn(() => new Promise<void>(done => { resolve = done; })), disconnect: vi.fn() };
  const { editor } = standalone(document, 'Pending', provider);
  try {
    expect(getCollaborationState(editor)?.status).toBe('connecting'); expect(disconnectCollaboration(editor)).toBe(true);
    resolve(); await Promise.resolve(); await Promise.resolve();
    expect(getCollaborationState(editor)?.status).toBe('disconnected'); expect(provider.disconnect).toHaveBeenCalledTimes(1);
  } finally { editor.destroy(); document.destroy(); }
});

it('coalesces awareness changes and cancels the retired timer through reconnect', () => {
  vi.useFakeTimers();
  const document = new Y.Doc(), states = new Map<number, Record<string, unknown>>(), listeners = new Set<() => void>();
  const write = vi.fn((field: string, value: unknown) => { states.set(document.clientID, { [field]: value }); });
  const awareness: YjsAwareness = { clientID: document.clientID, getLocalState: () => states.get(document.clientID) ?? null, getStates: () => states,
    setLocalStateField: write, on: (_event, listener) => { listeners.add(listener); }, off: (_event, listener) => { listeners.delete(listener); } };
  const kit = composeExtensions([CoreExtension, createRetainedYjsCollaborationExtension({ document, awareness, presenceThrottleMs: 32, user: { id: 'test', name: 'Test', color: '#a855f7' } })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: source });
  try {
    const initial = write.mock.calls.length;
    for (const offset of [1, 2, 3, 4]) editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], offset)));
    expect(write).toHaveBeenCalledTimes(initial); vi.advanceTimersByTime(32); expect(write).toHaveBeenCalledTimes(initial + 1);
    editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
    expect(reconnectCollaboration(editor)).toBe(true); const after = write.mock.calls.length;
    vi.advanceTimersByTime(64); expect(write).toHaveBeenCalledTimes(after); expect(listeners.size).toBe(1);
  } finally { editor.destroy(); document.destroy(); vi.useRealTimers(); }
  expect(listeners.size).toBe(0);
});

it('makes an older adapter refuse a retained room without overwriting it', () => {
  const document = new Y.Doc(), fresh = standalone(document, 'Retained'), state = Y.encodeStateVector(document);
  const kit = composeExtensions([CoreExtension, createYjsCollaborationExtension({ document, user: { id: 'old', name: 'Old', color: '#a855f7' } })]);
  const old = createEditor({ schema: kit.schema, plugins: kit.plugins, content: source });
  try { expect(getCollaborationState(old)?.status).toBe('error'); expect(Y.encodeStateVector(document)).toEqual(state); expect(fresh.editor.getText()).toBe('Retained'); }
  finally { old.destroy(); fresh.editor.destroy(); document.destroy(); }
});

it.each(['retained', 'legacy'] as const)('preserves a local draft after a malformed %s update is repaired by a peer', kind => {
  const document = new Y.Doc(), peer = new Y.Doc();
  const factory = kind === 'legacy' ? createYjsCollaborationExtension : createRetainedYjsCollaborationExtension;
  const prepared = composeExtensions([CoreExtension, factory({ document, user: { id: 'seed', name: 'Seed', color: '#7048e8' } })]);
  createEditor({ schema: prepared.schema, plugins: prepared.plugins, content: source }).destroy();
  const listeners = new Set<(status: string | { status?: string }) => void>();
  const provider: YjsProvider = { connect: vi.fn(), disconnect: vi.fn(),
    on: (_event, listener) => { listeners.add(listener); }, off: (_event, listener) => { listeners.delete(listener); } };
  const kit = composeExtensions([CoreExtension, factory({ document, provider, captureTimeout: 0, user: { id: 'local', name: 'Local', color: '#7048e8' } })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: source });
  try {
    editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'Shared '));
    expect(canUndoCollaboration(editor)).toBe(true);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(document));
    const receive = () => Y.applyUpdate(document, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(document)), 'remote-provider');
    const block = kind === 'legacy' ? (peer.getXmlFragment('fountain').get(0) as Y.XmlElement).get(0) as Y.XmlElement : undefined;
    const attrs = peer.getMap('fountain-nodes:root');
    const attribute = 'attr:' + retainedNameKey('bad');
    if (block) block.setAttribute('fountain:type', 'unknown');
    else attrs.set(attribute, '{');
    receive();
    expect(getCollaborationState(editor)).toMatchObject({ status: 'error', error: { recoverable: true } });
    expect(canUndoCollaboration(editor)).toBe(false);
    expect(undoCollaboration(editor)).toBe(false);
    const invalid = Y.encodeStateAsUpdate(document);
    for (const listener of listeners) listener('connected');
    expect(getCollaborationState(editor)?.status).toBe('error');
    editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'Local draft '));
    expect(Y.encodeStateAsUpdate(document)).toEqual(invalid);
    if (block) block.setAttribute('fountain:type', 'paragraph');
    else attrs.delete(attribute);
    receive();
    expect(editor.state.doc.child(0).textContent).toBe('Local draft Shared Alpha');
    expect(getCollaborationState(editor)?.error?.message).toContain('Preserve the local draft');
    const repaired = Y.encodeStateAsUpdate(document);
    expect(reconnectCollaboration(editor)).toBe(false);
    expect(provider.connect).toHaveBeenCalledTimes(1);
    expect(Y.encodeStateAsUpdate(document)).toEqual(repaired);
  } finally { editor.destroy(); document.destroy(); peer.destroy(); }
});

it.each(['retained', 'legacy'] as const)('stops %s synchronization when a host rejects a remote transaction', kind => {
  const document = new Y.Doc(), peer = new Y.Doc();
  const factory = kind === 'legacy' ? createYjsCollaborationExtension : createRetainedYjsCollaborationExtension;
  const make = (document: Y.Doc, guarded = false) => {
    const kit = composeExtensions([CoreExtension, factory({ document, user: { id: 'author', name: 'Author', color: '#7048e8' } })]);
    const filter = new Plugin({ filterTransaction: transaction => transaction.getMeta('fountain$collaborationRemote') !== true });
    return createEditor({ schema: kit.schema, plugins: guarded ? [...kit.plugins, filter] : kit.plugins, content: source });
  };
  const editor = make(document, true);
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(document));
  const remote = make(peer);
  try {
    remote.dispatch(remote.createTransaction().insertText([0, 0], 0, 'Remote '));
    Y.applyUpdate(document, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(document)), 'remote-provider');
    expect(editor.state.doc.child(0).textContent).toBe('Alpha');
    expect(getCollaborationState(editor)?.error?.message).toContain('Preserve the local draft');
    const rejected = Y.encodeStateAsUpdate(document);
    editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'Private '));
    expect(editor.state.doc.child(0).textContent).toBe('Private Alpha');
    expect(Y.encodeStateAsUpdate(document)).toEqual(rejected);
  } finally { editor.destroy(); remote.destroy(); document.destroy(); peer.destroy(); }
});

it.each(['retained', 'legacy'] as const)('detects conflicting offline initialization against a %s peer without discarding either root', kind => {
  const leftDoc = new Y.Doc(), rightDoc = new Y.Doc(), left = standalone(leftDoc, 'Left');
  const extension = kind === 'retained' ? createRetainedYjsCollaborationExtension : createYjsCollaborationExtension;
  const kit = composeExtensions([CoreExtension, extension({ document: rightDoc, user: { id: 'right', name: 'Right', color: '#a855f7' } })]);
  const right = createEditor({ schema: kit.schema, plugins: kit.plugins, content: source });
  try {
    const a = Y.encodeStateAsUpdate(leftDoc), b = Y.encodeStateAsUpdate(rightDoc);
    Y.applyUpdate(leftDoc, b, 'peer'); Y.applyUpdate(rightDoc, a, 'peer');
    expect(getCollaborationState(left.editor)?.status).toBe('error'); expect(getCollaborationState(right)?.status).toBe('error');
    expect(leftDoc.getXmlFragment('fountain').length).toBe(2); expect(rightDoc.getXmlFragment('fountain').length).toBe(2);
    expect(left.editor.getText()).toBe('Left'); expect(right.getJSON()).toMatchObject({ content: source.content });
    if (kind === 'legacy') {
      const state = Y.encodeStateVector(rightDoc), roots = rightDoc.getXmlFragment('fountain').toString();
      right.dispatch(right.createTransaction().insertText([0, 0], 0, 'Local draft '));
      expect(getCollaborationState(right)?.error?.message).toContain('refusing legacy writes');
      expect(Y.encodeStateVector(rightDoc)).toEqual(state); expect(rightDoc.getXmlFragment('fountain').toString()).toBe(roots);
    }
  } finally { left.editor.destroy(); right.destroy(); leftDoc.destroy(); rightDoc.destroy(); }
});

it.each(['retained', 'legacy'] as const)('keeps an established %s editor fenced after a mixed room appears to recover', kind => {
  const localDoc = new Y.Doc(), foreignDoc = new Y.Doc();
  const make = (document: Y.Doc, protocol: 'legacy' | 'retained', id: string) => {
    const extension = protocol === 'legacy' ? createYjsCollaborationExtension : createRetainedYjsCollaborationExtension;
    const kit = composeExtensions([CoreExtension, extension({document, captureTimeout:0, user:{id,name:id,color:'#7048e8'}})]);
    return createEditor({schema:kit.schema, plugins:kit.plugins, content:source});
  };
  const local = make(localDoc, kind, 'Local'), foreign = make(foreignDoc, kind === 'legacy' ? 'retained' : 'legacy', 'Foreign');
  try {
    local.dispatch(local.createTransaction().insertText([0,0], 0, 'Saved '));
    expect(canUndoCollaboration(local)).toBe(true);
    Y.applyUpdate(localDoc, Y.encodeStateAsUpdate(foreignDoc), 'wrong room');
    expect(getCollaborationState(local)?.status).toBe('error');
    const mixed = Y.encodeStateAsUpdate(localDoc);
    expect(canUndoCollaboration(local)).toBe(false);
    expect(undoCollaboration(local)).toBe(false);
    expect(redoCollaboration(local)).toBe(false);
    local.dispatch(local.createTransaction().insertText([0,0], 0, 'Draft '));
    expect(local.state.doc.child(0).textContent).toBe('Draft Saved Alpha');
    expect(Y.encodeStateAsUpdate(localDoc)).toEqual(mixed);

    // Removing the wrong root does not reconcile the editor's private draft.
    const fragment = localDoc.getXmlFragment('fountain');
    const own = kind === 'legacy' ? 'fountain-node' : 'fountain-retained-room';
    fragment.delete(fragment.toArray().findIndex(root => (root as Y.XmlElement).nodeName !== own), 1);
    const repaired = Y.encodeStateAsUpdate(localDoc);
    expect(getCollaborationState(local)?.status).toBe('error');
    expect(local.state.doc.child(0).textContent).toBe('Draft Saved Alpha');
    reconnectCollaboration(local);
    expect(getCollaborationState(local)?.status).toBe('error');
    expect(local.state.doc.child(0).textContent).toBe('Draft Saved Alpha');
    expect(Y.encodeStateAsUpdate(localDoc)).toEqual(repaired);
  } finally { local.destroy(); foreign.destroy(); localDoc.destroy(); foreignDoc.destroy(); }
});
