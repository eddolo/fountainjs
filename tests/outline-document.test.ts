import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { EditorState, NodeSelection, Selection, Transaction, addTableRow, createEditor, deleteTable, indentListItem, insertDocument, insertPlainText,
  joinBackward, outdentListItem, replaceAllText, resizeTableColumn, setNodeAttributes, splitBlock, textPointToPosition,
  toggleTaskItem, type Node } from '../src';
// @ts-expect-error Standalone Outline adapter code is JavaScript.
import { outlineSchema, readOutlineDocument, writeOutlineDocument } from '../integrations/outline/document.js';
// @ts-expect-error Standalone Outline adapter code is JavaScript.
import { OUTLINE_PASTE, applyOutlineTransaction, captureOutlineCaret, captureOutlineMathSelection, createOutlineUndoManager, readOutlineRoom, resolveOutlineCaret, resolveOutlineMathSelection } from '../integrations/outline/room.js';
// @ts-expect-error Standalone Outline adapter code is JavaScript.
import { createOutlineCommentAnchor } from '../integrations/outline/comment-anchor.js';
import baseline from '../artifacts/outline-stock/83d0e808-51fd-469a-832b-3d284f0cd22b/report.json';

it('retains both Outline code block types and native template prompt marks', () => {
  const code = { attrs: { language: 'text', wrap: false }, content: [{ type: 'text', text: '  keep\n    indentation' }] };
  const source = { type: 'doc', content: [
    { type: 'code_block', ...code }, { type: 'code_fence', ...code },
    { type: 'paragraph', content: [{ type: 'text', text: 'Enter owner', marks: [{ type: 'placeholder' }] }] },
  ] };
  const doc: Node = readOutlineDocument(source);
  expect(doc.child(0).type).toBe(doc.child(1).type);
  expect(doc.child(2).child(0).marks.map(mark => mark.type.name)).toEqual(['outline_placeholder']);
  expect(writeOutlineDocument(doc)).toEqual(source);
});

it('round-trips a native Outline embed and keeps an unsafe stored source inert', () => {
  const source = { type: 'doc', content: [
    { type: 'embed', attrs: { href: 'https://codepen.io/sample/pen/seed', width: '260', height: null },
      content: [{ type: 'text', text: 'Legacy text', marks: [{ type: 'strong' }] }] },
    { type: 'embed', attrs: { href: 'javascript:alert(1)' } },
  ] };
  const doc: Node = readOutlineDocument(source);
  expect(writeOutlineDocument(doc)).toEqual(source);
  const valid = doc.child(0);
  const inert = doc.child(1);
  expect(valid.type.spec.toDOM?.(valid)).toEqual(['a', expect.objectContaining({ href: source.content[0].attrs.href }), source.content[0].attrs.href]);
  expect(inert.type.spec.toDOM?.(inert)).toEqual(['span', { class: 'fountain-outline-embed-link' }, 'javascript:alert(1)']);
  const invalid = valid.withAttrs({ ...valid.attrs, legacyContent: [{ type: 'paragraph' }] });
  expect(() => writeOutlineDocument(doc.copy([invalid]))).toThrow('expected legacy inline embed content');
});

it('preserves legacy emoji children in Outline while exposing one inline atom', () => {
  const nativeEmoji = { type: 'emoji', attrs: { 'data-name': 'thumbs_up' },
    content: [{ type: 'text', text: 'older stored representation' }] };
  const source = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Before ' }, nativeEmoji, { type: 'text', text: ' after' },
  ] }] };
  const doc: Node = readOutlineDocument(source);
  const emoji = doc.child(0).child(1);
  expect(emoji.type.spec.atom).toBe(true);
  expect(emoji.childCount).toBe(0);
  expect(emoji.textContent).toBe(':thumbs_up:');
  expect(writeOutlineDocument(doc)).toEqual(source);

  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc, selection: Selection.cursor([0, 0], 7),
  }) });
  try {
    expect(splitBlock(editor)).toBe(true);
    expect(writeOutlineDocument(editor.state.doc).content[1].content[0]).toEqual(nativeEmoji);
  } finally { editor.destroy(); }
});

it('round-trips native mention metadata and only projects safe destinations', () => {
  const source = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'mention', attrs: { type: 'document', label: 'Runbook', modelId: 'abc-123',
      id: 'occurrence', actorId: 'author', anchorId: 'recovery steps', href: null, display: 'card',
      unfurl: { title: 'Archived title' } } },
    { type: 'mention', attrs: { type: 'url', label: 'External reference', modelId: 'url-123', href: 'javascript:alert(1)' } },
    { type: 'mention', attrs: { type: 'collection', label: 'Invalid path', modelId: '..' } },
  ] }] };
  const doc: Node = readOutlineDocument(source);
  expect(writeOutlineDocument(doc)).toEqual(source);
  const project = (index: number) => {
    const node = doc.child(0).child(index);
    return node.type.spec.toDOM?.(node);
  };
  expect(project(0)).toEqual(['a', expect.objectContaining({ href: '/doc/abc-123#recovery%20steps' }), 'Runbook']);
  expect(project(1)).toEqual(['span', expect.objectContaining({ href: undefined }), 'External reference']);
  expect(project(2)).toEqual(['span', expect.objectContaining({ href: undefined }), 'Invalid path']);
});

it('keeps a native Outline caret with marked text when a peer inserts before it and moves its block index', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const paragraph = fragment.get(1) as Y.XmlElement;
  const run = paragraph.get(0) as Y.XmlText;
  const last = run.length;
  const caret = captureOutlineCaret(fragment, readOutlineRoom(room), Selection.cursor([1, 0], last));
  expect(caret).toBeDefined();
  try {
    room.transact(() => {
      fragment.insert(1, [new Y.XmlElement('paragraph')]);
      run.insert(0, 'Note. ');
      run.format(run.length - 4, 4, { em: {} });
    });
    expect(resolveOutlineCaret(fragment, readOutlineRoom(room), caret)).toEqual(Selection.cursor([2, 1], 4));
    fragment.delete(2, 1);
    expect(resolveOutlineCaret(fragment, readOutlineRoom(room), caret)).toBeUndefined();
  } finally { room.destroy(); }
});

it('projects an Outline comment across formatting and enough context to identify a repeated phrase', () => {
  const context = 'the same introduction before ';
  const ending = ' and the same explanation after';
  const first = 'Early: ' + context + 'verify this' + ending;
  const last = 'Late: ' + context + 'verify this' + ending;
  const document = readOutlineDocument({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: first }] },
    { type: 'paragraph', content: [
      { type: 'text', text: 'Late: ' + context },
      { type: 'text', text: 'verify', marks: [{ type: 'strong' }] },
      { type: 'text', text: ' this' + ending },
    ] },
  ] });
  const anchor = createOutlineCommentAnchor(document, Selection.range([1, 1], 0, [1, 2], ' this'.length));
  expect(anchor.anchorText).toBe('verify this');
  const match = anchor.anchorPrefix + anchor.anchorText + anchor.anchorSuffix;
  const full = first + '\n' + last;
  expect(full.indexOf(match) + anchor.anchorPrefix.length).toBe(full.lastIndexOf('verify this'));
  expect(full.lastIndexOf(match)).toBe(full.indexOf(match));
  expect(createOutlineCommentAnchor(document, Selection.cursor([1, 1], 0))).toBeUndefined();
});

it('opens the captured stock document, applies a Fountain transaction, and writes the stock structure', () => {
  const saved = baseline.workflow.content;
  const document = readOutlineDocument(saved);
  expect(writeOutlineDocument(document)).toEqual(saved);
  const text = saved.content[1].content[0].text;
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: document, selection: Selection.cursor([1, 0], text.length),
  }) });
  try {
    const expected = structuredClone(saved);
    expected.content[1].content[0].text += ' Ready to publish.';
    expect(editor.dispatch(editor.createTransaction().replaceText([1, 0], text.length, text.length, ' Ready to publish.'))).toBe(true);
    expect(writeOutlineDocument(editor.state.doc)).toEqual(expected);
  } finally { editor.destroy(); }
});

it('preserves text a remote peer added to a paragraph created by a local split when undoing the split', () => {
  const room = new Y.Doc();
  const peer = new Y.Doc();
  const origin = Symbol('local');
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const original = readOutlineRoom(room);
  const paragraph = original.child(1).textContent;
  const history = createOutlineUndoManager(room, origin);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: Selection.cursor([1, 0], paragraph.length - 1),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, origin); } });
  try {
    expect(splitBlock(editor)).toBe(true);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room));
    const newParagraph = peer.getXmlFragment('default').get(2) as Y.XmlElement;
    const remoteText = newParagraph.get(0) as Y.XmlText;
    remoteText.insert(remoteText.length, 'Remote peer’s note.');
    Y.applyUpdate(room, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(room)));

    expect(history.undo()).not.toBeNull();
    const undone = readOutlineRoom(room);
    expect(undone.child(1).textContent).toBe(paragraph);
    expect(undone.child(2).textContent).toBe('Remote peer’s note.');
    expect(history.canUndo()).toBe(false);

    expect(history.redo()).not.toBeNull();
    const redone = readOutlineRoom(room);
    expect(redone.child(1).textContent).toBe(paragraph.slice(0, -1));
    expect(redone.child(2).textContent).toBe(paragraph.slice(-1) + 'Remote peer’s note.');
  } finally {
    editor.destroy();
    history.destroy();
    peer.destroy();
    room.destroy();
  }
});

it('reads an actual Outline Yjs room saved and reopened by stock', () => {
  const room = new Y.Doc();
  try {
    Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
    const document = readOutlineRoom(room);
    expect(writeOutlineDocument(document)).toEqual(baseline.savedAfterRestart);
  } finally { room.destroy(); }
});

it('retains default and custom native highlight values while rendering only validated colors', () => {
  const colors = [null, '#123a', '#3CBEFC', 'rgba(1, 2, 3, 1);color:red'];
  const stock = { type: 'doc', content: [{ type: 'paragraph', content: colors.map((color, index) => ({
    type: 'text', text: String(index), marks: [{ type: 'highlight', attrs: { color } }],
  })) }] };
  const document = readOutlineDocument(stock);
  expect(writeOutlineDocument(document)).toEqual(stock);
  const styles = [
    'background-color:#FDEA9B66;color:inherit',
    'background-color:#11223366;color:inherit',
    'background-color:#3CBEFC66;color:inherit',
    'background-color:#FDEA9B66;color:inherit',
  ];
  document.child(0).content.forEach((node: Node, index: number) => {
    const mark = node.marks[0]!;
    expect(mark.type.spec.toDOM?.(mark)).toEqual(['mark', { 'data-color': colors[index], style: styles[index] }, 0]);
  });
});

it('changes a native callout style without replacing the callout, its text, or its text anchors', () => {
  const room = new Y.Doc();
  const origin = Symbol('callout-edit');
  const fragment = room.getXmlFragment('default');
  const callout = new Y.XmlElement('container_notice');
  const paragraph = new Y.XmlElement('paragraph');
  const text = new Y.XmlText();
  text.insert(0, 'Check this.');
  paragraph.insert(0, [text]);
  callout.setAttribute('style', 'warning');
  callout.insert(0, [paragraph]);
  fragment.insert(0, [callout]);
  const history = createOutlineUndoManager(room, origin);
  try {
    const document = readOutlineRoom(room);
    const cursor = Selection.cursor([0, 0, 0], 5);
    const bookmark = captureOutlineCaret(fragment, document, cursor);
    const changed = new Transaction(document, cursor).setNodeAttrs([0], { style: 'tip' });
    expect(applyOutlineTransaction(room, changed, origin)).toBe(true);
    const updated = readOutlineRoom(room);
    expect(writeOutlineDocument(updated).content[0]).toEqual({
      type: 'container_notice', attrs: { style: 'tip' },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Check this.' }] }],
    });
    expect(fragment.get(0)).toBe(callout);
    expect(paragraph.get(0)).toBe(text);
    expect(resolveOutlineCaret(fragment, updated, bookmark)).toEqual(cursor);
    expect(history.undo()).not.toBeNull();
    expect(callout.getAttribute('style')).toBe('warning');
    expect(history.redo()).not.toBeNull();
    expect(callout.getAttribute('style')).toBe('tip');
  } finally {
    history.destroy();
    room.destroy();
  }
});

it('round-trips nested Outline toggles and legacy toggles without an ID', () => {
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const document = { type: 'doc', content: [{
    type: 'container_toggle',
    attrs: { id: '9bff4852-4659-4976-95c4-c32908a0e221' },
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Open issues' }] },
      { type: 'container_toggle', attrs: {}, content: [paragraph('Details'), paragraph('An older section')] },
    ],
  }] };
  expect(writeOutlineDocument(readOutlineDocument(document))).toEqual(document);
});

it('updates native equation text in place and retains selection across a remote paragraph insertion', () => {
  const room = new Y.Doc();
  const root = room.getXmlFragment('default');
  const paragraph = new Y.XmlElement('paragraph');
  const atom = new Y.XmlElement('math_inline');
  const leading = new Y.XmlText();
  leading.insert(0, 'Proof: ');
  leading.format(0, 5, { strong: {} });
  const source = new Y.XmlText();
  source.insert(0, 'x + 𝒜 + y');
  atom.insert(0, [source]);
  paragraph.insert(0, [leading, atom]);
  root.insert(0, [paragraph]);
  const origin = Symbol('math-source');
  const history = createOutlineUndoManager(room, origin);
  try {
    const original: Node = readOutlineRoom(room);
    const selected = new NodeSelection(original, [0, 2]);
    const bookmark = captureOutlineMathSelection(root, original, selected);
    const replacement = original.child(0).child(2).withAttrs({ ...original.child(0).child(2).attrs, latex: 'x + 𝒵 + y' });
    const transaction = new Transaction(original, selected).replaceNode([0, 2], [replacement]);
    expect(applyOutlineTransaction(room, transaction, origin)).toBe(true);
    expect(paragraph.get(1)).toBe(atom);
    expect(atom.get(0)).toBe(source);
    expect(source.toString()).toBe('x + 𝒵 + y');
    root.insert(0, [new Y.XmlElement('paragraph')]);
    const latest = readOutlineRoom(room);
    expect(resolveOutlineMathSelection(root, latest, bookmark).nodePath).toEqual([1, 2]);
    expect(history.undo()).not.toBeNull();
    expect(source.toString()).toBe('x + 𝒜 + y');
    expect(root.length).toBe(2);
  } finally {
    history.destroy();
    room.destroy();
  }
});

it('writes a Fountain text transaction into the native room without replacing unchanged blocks', () => {
  const update = Buffer.from(baseline.nativeRoom.updateBase64, 'base64');
  const room = new Y.Doc();
  const peer = new Y.Doc();
  try {
    Y.applyUpdate(room, update);
    Y.applyUpdate(peer, update);
    const heading = room.getXmlFragment('default').get(0);
    const before = readOutlineRoom(room);
    const textLength = before.child(1).child(0).text!.length;
    const transaction = new Transaction(before, Selection.cursor([1, 0], textLength))
      .insertText([1, 0], textLength, ' Ready to publish.');
    expect(applyOutlineTransaction(room, transaction, 'fountain')).toBe(true);
    expect(room.getXmlFragment('default').get(0)).toBe(heading);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room, Y.encodeStateVector(peer)));
    const actual = writeOutlineDocument(readOutlineRoom(peer));
    expect(actual).toEqual(writeOutlineDocument(transaction.doc));
    expect(() => applyOutlineTransaction(room, transaction, 'fountain')).toThrow(/changed before/);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(actual);
  } finally {
    room.destroy();
    peer.destroy();
  }
});

it('changes native Outline list structure while retaining untouched items and marked text at a split', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const list = new Y.XmlElement<{ order: number; listStyle: string }>('ordered_list');
  // Stock Outline uses numeric XML attributes at runtime. Yjs types child elements with string attributes.
  fragment.push([list as unknown as Y.XmlElement]);
  list.setAttribute('order', 4);
  list.setAttribute('listStyle', 'number');
  const items = ['Plan the release.', 'Write the handoff.', 'Notify the team.'].map((text, index) => {
    const item = new Y.XmlElement('list_item');
    const paragraph = new Y.XmlElement('paragraph');
    const run = new Y.XmlText();
    list.push([item]);
    item.push([paragraph]);
    paragraph.push([run]);
    run.insert(0, text);
    if (index === 1) run.format('Write the '.length, 'handoff'.length, { em: {} });
    return { item, run };
  });
  const original = readOutlineRoom(room);
  const anchor = Y.createRelativePositionFromTypeIndex(items[1]!.run, 4);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: Selection.cursor([0, 1, 0, 0], 'Write the '.length),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'fountain'); } });
  function matchModel() {
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    expect(fragment.get(0)).toBe(list);
    expect(list.get(0)).toBe(items[0]!.item);
    expect(list.get(1)).toBe(items[1]!.item);
    expect(list.get(list.length - 1)).toBe(items[2]!.item);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)?.type).toBe(items[1]!.run);
  }
  try {
    expect(splitBlock(editor)).toBe(true);
    matchModel();
    expect(list.length).toBe(4);
    expect(readOutlineRoom(room).child(0).child(2).child(0).child(0).marks[0].type.name).toBe('em');
    expect(indentListItem(editor)).toBe(true);
    matchModel();
    expect(list.length).toBe(3);
    expect(readOutlineRoom(room).child(0).child(1).child(1).textContent).toBe('handoff.');
    expect(outdentListItem(editor)).toBe(true);
    matchModel();
    expect(list.length).toBe(4);
    expect(joinBackward(editor)).toBe(true);
    matchModel();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('splits and joins an Outline paragraph while retaining the leading text and preserving marked inline content', () => {
  const room = new Y.Doc();
  const peer = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const heading = fragment.get(0);
  const paragraph = fragment.get(1) as Y.XmlElement;
  const lead = paragraph.get(0) as Y.XmlText;
  const end = lead.length;
  const anchor = Y.createRelativePositionFromTypeIndex(lead, end - 2);
  const emphasized = new Y.XmlText();
  paragraph.push([new Y.XmlElement('br'), emphasized]);
  emphasized.insert(0, 'Details', { strong: {} });
  const original = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: Selection.cursor([1, 0], end - 1),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'fountain'); } });
  function matchPeer() {
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room, Y.encodeStateVector(peer)));
    expect(writeOutlineDocument(readOutlineRoom(peer))).toEqual(writeOutlineDocument(editor.state.doc));
  }
  try {
    expect(splitBlock(editor)).toBe(true);
    expect(fragment.length).toBe(3);
    expect(fragment.get(1)).toBe(paragraph);
    expect(paragraph.get(0)).toBe(lead);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)?.index).toBe(end - 2);
    expect(writeOutlineDocument(readOutlineRoom(room)).content[2].content).toEqual([
      { type: 'text', text: original.child(1).child(0).text!.slice(-1) },
      { type: 'br' },
      { type: 'text', text: 'Details', marks: [{ type: 'strong' }] },
    ]);
    matchPeer();

    expect(joinBackward(editor)).toBe(true);
    expect(fragment.length).toBe(2);
    expect(fragment.get(0)).toBe(heading);
    expect(fragment.get(1)).toBe(paragraph);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
    matchPeer();
    // The right text now shares a native run with Fountain's preceding leaf.
    expect(editor.dispatch(editor.createTransaction().replaceText([1, 1], 0, 1, ' again.'))).toBe(true);
    matchPeer();
    expect(readOutlineRoom(room).child(1).textContent).toContain(' again.');
  } finally {
    editor.destroy();
    peer.destroy();
    room.destroy();
  }
});

it('keeps numbered lists, supported marks, and empty paragraph caret positions through a round trip', () => {
  const source = { type: 'doc', content: [
    { type: 'ordered_list', attrs: { order: 4, listStyle: 'number' }, content: [
      { type: 'list_item', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Handoff', marks: [{ type: 'strong' }] },
        { type: 'br' },
        { type: 'text', text: 'Details', marks: [{ type: 'link', attrs: { href: '/doc/details', title: null } }] },
        { type: 'text', text: ' command', marks: [{ type: 'code_inline' }] },
      ] }] },
    ] },
    { type: 'hr', attrs: { markup: '---' } },
    { type: 'paragraph' },
  ] };
  const document = readOutlineDocument(source);
  expect(document.child(2).child(0).text).toBe('');
  expect(writeOutlineDocument(document)).toEqual(source);
});

it('keeps the leading native block and marked suffix when replacing text across three Outline paragraphs', () => {
  const room = new Y.Doc();
  const peer = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const start = fragment.get(1) as Y.XmlElement;
  const startText = start.get(0) as Y.XmlText;
  const firstAnchor = Y.createRelativePositionFromTypeIndex(startText, 3);
  function append(text: string, suffix?: string) {
    const block = new Y.XmlElement('paragraph');
    const content = new Y.XmlText();
    fragment.push([block]);
    block.push([content]);
    content.insert(0, text);
    if (suffix) content.insert(text.length, suffix, { strong: {} });
    return block;
  }
  append('Remove the middle paragraph.');
  append('Discard ', 'retain the emphasis.');
  const untouched = append('Keep the last paragraph.');

  const original: Node = readOutlineRoom(room);
  const from = textPointToPosition(original, [1, 0], 6);
  const to = textPointToPosition(original, [3, 0], 'Discard '.length);
  const edit = new Transaction(original, Selection.cursor([1, 0], 6)).replaceRange(from, to, 'ship: ');
  const history = createOutlineUndoManager(room, 'fountain');
  try {
    expect(applyOutlineTransaction(room, edit, 'fountain')).toBe(true);
    expect(fragment.get(1)).toBe(start);
    expect(fragment.get(2)).toBe(untouched);
    expect(Y.createAbsolutePositionFromRelativePosition(firstAnchor, room)?.type).toBe(startText);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room));
    expect(writeOutlineDocument(readOutlineRoom(peer))).toEqual(writeOutlineDocument(edit.doc));
    expect(writeOutlineDocument(readOutlineRoom(peer)).content[1].content).toEqual([
      { type: 'text', text: 'Ready ship: ' },
      { type: 'text', text: 'retain the emphasis.', marks: [{ type: 'strong' }] },
    ]);
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    history.destroy();
    peer.destroy();
    room.destroy();
  }
});

it('keeps the native quote prefix and a following list item after replacing a range across their parents', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const quote = new Y.XmlElement('blockquote'), list = new Y.XmlElement('bullet_list');
  fragment.push([quote, list]);
  function appendText(parent: Y.XmlFragment, prefix: string, bold = '') {
    const paragraph = new Y.XmlElement('paragraph'), text = new Y.XmlText();
    parent.push([paragraph]);
    paragraph.push([text]);
    text.insert(0, prefix);
    if (bold) text.insert(prefix.length, bold, { strong: {} });
    return text;
  }
  const start = appendText(quote, 'Keep this and drop this.');
  const first = new Y.XmlElement('list_item'), retained = new Y.XmlElement('list_item');
  list.push([first, retained]);
  appendText(first, 'Drop this too, ', 'and keep this.');
  appendText(retained, 'Leave this item alone.');
  const untouched = appendText(fragment, 'Keep the last paragraph.');
  const leading = Y.createRelativePositionFromTypeIndex(start, 3);
  const original: Node = readOutlineRoom(room);
  const path = [0, 0, 0];
  const offset = 'Keep this '.length;
  const from = textPointToPosition(original, path, offset);
  const to = textPointToPosition(original, [1, 0, 0, 0], 'Drop this too, '.length);
  const edit = new Transaction(original, Selection.cursor(path, offset)).replaceRange(from, to, 'here ');
  const history = createOutlineUndoManager(room, 'fountain');
  try {
    expect(applyOutlineTransaction(room, edit, 'fountain')).toBe(true);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(edit.doc));
    expect(fragment.get(0)).toBe(quote);
    expect(fragment.get(1)).toBe(list);
    expect(list.get(0)).toBe(retained);
    expect((fragment.get(2) as Y.XmlElement).get(0)).toBe(untouched);
    expect(Y.createAbsolutePositionFromRelativePosition(leading, room)?.type).toBe(start);
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    history.destroy();
    room.destroy();
  }
});

it('deletes from a structural divider boundary into text without replacing the native suffix', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const preceding = fragment.get(1);
  const divider = new Y.XmlElement('hr'), following = new Y.XmlElement('paragraph');
  const text = new Y.XmlText();
  fragment.push([divider, following]);
  divider.setAttribute('markup', '---');
  following.push([text]);
  const prefix = 'Discard this phrase. ';
  const suffix = 'Keep these instructions.';
  text.insert(0, prefix);
  text.insert(prefix.length, suffix, { strong: {} });
  const anchor = Y.createRelativePositionFromTypeIndex(text, prefix.length + 2);
  const original: Node = readOutlineRoom(room);
  const from = original.child(0).nodeSize + original.child(1).nodeSize;
  const to = textPointToPosition(original, [3, 0], prefix.length);
  const edit = new Transaction(original, Selection.cursor([3, 0], prefix.length)).replaceRange(from, to);
  const history = createOutlineUndoManager(room, 'fountain');
  try {
    expect(applyOutlineTransaction(room, edit, 'fountain')).toBe(true);
    expect(fragment.get(1)).toBe(preceding);
    expect(fragment.get(2)).toBe(following);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)).toMatchObject({ type: text, index: 2 });
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(edit.doc));
    expect(writeOutlineDocument(edit.doc).content[2].content).toEqual([{ type: 'text', text: suffix, marks: [{ type: 'strong' }] }]);
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    history.destroy();
    room.destroy();
  }
});

it('deletes an inline range across a hard break without recreating the unselected native suffix', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const paragraph = room.getXmlFragment('default').get(1) as Y.XmlElement;
  const suffix = new Y.XmlText();
  paragraph.push([new Y.XmlElement('br'), suffix]);
  suffix.insert(0, 'Remove this, keep this.', { em: {} });
  const anchor = Y.createRelativePositionFromTypeIndex(suffix, 15);
  const original: Node = readOutlineRoom(room);
  const edit = new Transaction(original, Selection.cursor([1, 0], 6))
    .replaceTextRange([1, 0], 6, [1, 2], 'Remove this, '.length, '');
  try {
    expect(applyOutlineTransaction(room, edit, 'fountain')).toBe(true);
    expect(paragraph.get(1)).toBe(suffix);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)).toMatchObject({ type: suffix, index: 2 });
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(edit.doc));
  } finally {
    room.destroy();
  }
});

it('formats text across Outline paragraphs without replacing native text or comment marks', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const first = (fragment.get(1) as Y.XmlElement).get(0) as Y.XmlText;
  const second = new Y.XmlText();
  const paragraph = new Y.XmlElement('paragraph');
  fragment.push([paragraph]);
  paragraph.push([second]);
  second.insert(0, 'Release notes.');
  const originalComment = { id: '46304bcc-98e1-4ab9-9768-4d8c3df6c669', userId: '1808cd89-e516-4063-841d-c081cb7ddad6' };
  first.format(6, 6, { 'comment--abcdabcd': originalComment });
  const anchor = Y.createRelativePositionFromTypeIndex(first, 9);
  const original: Node = readOutlineRoom(room);
  const selection = Selection.range([1, 1], 0, [2, 0], 7);
  const bold = outlineSchema.mark('strong');
  const add = new Transaction(original, selection).addMarkRange([1, 1], 0, [2, 0], 7, bold);
  const remove = new Transaction(add.doc, selection).removeMarkRange([1, 1], 0, [2, 0], 7, bold.type);
  try {
    expect(applyOutlineTransaction(room, add, 'fountain')).toBe(true);
    expect(first.toDelta()[1].attributes).toEqual({ 'comment--abcdabcd': originalComment, strong: {} });
    expect(second.toDelta()[0].attributes).toEqual({ strong: {} });
    const retained = Y.createAbsolutePositionFromRelativePosition(anchor, room);
    expect(retained?.type).toBe(first);
    expect(retained?.index).toBe(9);
    expect(applyOutlineTransaction(room, remove, 'fountain')).toBe(true);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    room.destroy();
  }
});

it('keeps legacy Outline code metadata, line endings and comments in native text', () => {
  const comment = { id: '46304bcc-98e1-4ab9-9768-4d8c3df6c669', userId: '1808cd89-e516-4063-841d-c081cb7ddad6', resolved: false, draft: false };
  const room = new Y.Doc();
  const block = new Y.XmlElement('code_fence');
  const run = new Y.XmlText();
  const origin = Symbol('code settings');
  room.transact(() => {
    room.getXmlFragment('default').push([block]);
    block.setAttribute('language', null as unknown as string);
    block.setAttribute('wrap', true as unknown as string);
    block.push([run]);
    run.applyDelta([{ insert: '  pending\n', attributes: { 'comment--abcdabcd': comment } }, { insert: '\n  return value;\n' }]);
  });
  const original: Node = readOutlineRoom(room);
  expect(writeOutlineDocument(original).content[0]).toEqual({
    type: 'code_fence', attrs: { language: null, wrap: true },
    content: [{ type: 'text', text: '  pending\n', marks: [{ type: 'comment', attrs: comment }] },
      { type: 'text', text: '\n  return value;\n' }],
  });
  const history = createOutlineUndoManager(room, origin);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original,
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, origin); } });
  const anchor = Y.createRelativePositionFromTypeIndex(run, 18);
  try {
    expect(setNodeAttributes(editor, [0], { language: 'typescript', wrap: false })).toBe(true);
    history.stopCapturing();
    expect(replaceAllText(editor, 'pending', 'ready')).toBe(1);
    expect(block.get(0)).toBe(run);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)).toMatchObject({ type: run, index: 16 });
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    expect(history.undo()).not.toBeNull();
    expect(readOutlineRoom(room).textContent).toBe('  pending\n\n  return value;\n');
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
  } finally {
    editor.destroy();
    history.destroy();
    room.destroy();
  }
});

it('resizes and extends a native Outline table without replacing existing cells or dropping their metadata', () => {
  const room = new Y.Doc();
  const origin = Symbol('table actions');
  const fragment = room.getXmlFragment('default');
  function add(parent: Y.XmlFragment, name: string, attrs: Record<string, unknown> = {}) {
    const element = new Y.XmlElement(name);
    parent.push([element]);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value as string);
    return element;
  }
  const color = [{ type: 'background', attrs: { color: '#fbcfe8' } }];
  const table = add(fragment, 'table', { layout: 'full-width' });
  const firstRow = add(table, 'tr'), lastRow = add(table, 'tr');
  const retainedCell = add(firstRow, 'th', { rowspan: 2, colwidth: [160], alignment: 'center', marks: color });
  const run = new Y.XmlText();
  add(retainedCell, 'paragraph').push([run]);
  run.insert(0, 'Launch');
  add(add(firstRow, 'td', { colwidth: [200] }), 'paragraph');
  add(add(lastRow, 'td', { colwidth: [200], alignment: 'right' }), 'paragraph');
  const history = createOutlineUndoManager(room, origin);
  const original: Node = readOutlineRoom(room);
  const anchor = Y.createRelativePositionFromTypeIndex(run, 2);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: Selection.cursor([0, 0, 0, 0, 0], 2),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, origin); } });
  try {
    const stock = writeOutlineDocument(original);
    expect(stock.content[0].content[0].content[0].attrs).toEqual({
      colspan: 1, rowspan: 2, colwidth: [160], alignment: 'center', marks: color,
    });
    expect(() => readOutlineDocument({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tr' }] }] })).toThrow();
    expect(resizeTableColumn(editor, 180)).toBe(true);
    expect(retainedCell.getAttributes()).toMatchObject({ colwidth: [180], alignment: 'center', marks: color });
    history.stopCapturing();
    expect(addTableRow(editor)).toBe(true);
    expect(table.length).toBe(3);
    expect(table.get(2)).toBe(lastRow);
    expect(firstRow.get(0)).toBe(retainedCell);
    expect(retainedCell.getAttribute('rowspan')).toBe(3);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)).toMatchObject({ type: run, index: 2 });
    expect(history.undo()).not.toBeNull();
    expect(table.length).toBe(2);
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(stock);
  } finally {
    editor.destroy();
    history.destroy();
    room.destroy();
  }
});

it('deletes a table and adds an editable caret without deleting an unrelated divider', () => {
  const room = new Y.Doc();
  const origin = Symbol('table deletion');
  const fragment = room.getXmlFragment('default');
  const [table, row, cell, paragraph, divider] = ['table', 'tr', 'td', 'paragraph', 'hr'].map(name => new Y.XmlElement(name));
  room.transact(() => {
    fragment.push([table!, divider!]);
    table!.push([row!]);
    row!.push([cell!]);
    cell!.push([paragraph!]);
  });
  const initial: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: initial, selection: Selection.cursor([0, 0, 0, 0, 0], 0),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, origin); } });
  const history = createOutlineUndoManager(room, origin);
  try {
    expect(deleteTable(editor)).toBe(true);
    expect(fragment.toArray().map(node => (node as Y.XmlElement).nodeName)).toEqual(['hr', 'paragraph']);
    expect(fragment.get(0)).toBe(divider);
    expect(editor.state.selection).toEqual(Selection.cursor([1, 0], 0));
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(initial));
    expect(fragment.get(1)).toBe(divider);
  } finally {
    editor.destroy();
    history.destroy();
    room.destroy();
  }
});

it('round-trips an Outline image and writes its caption to the correct native node after formatted text', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const paragraph = new Y.XmlElement('paragraph');
  const text = new Y.XmlText();
  const image = new Y.XmlElement('image');
  const caption = new Y.XmlText();
  const marks = [{ type: 'link', attrs: { href: '/doc/diagram' } }];
  room.transact(() => {
    fragment.push([paragraph]);
    paragraph.push([text, image]);
    text.applyDelta([{ insert: 'See ', attributes: { strong: {} } }, { insert: 'the figure. ' }]);
    image.setAttribute('src', '/api/attachments.redirect?id=asset');
    image.setAttribute('width', 220 as unknown as string);
    image.setAttribute('height', 120 as unknown as string);
    image.setAttribute('alt', 'Original caption');
    image.setAttribute('marks', marks as unknown as string);
    image.push([caption]);
    caption.insert(0, 'Legacy inline text');
  });
  const original: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({ schema: outlineSchema, doc: original }),
    onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'image edit'); } });
  try {
    const before = writeOutlineDocument(original);
    expect(before.content[0].content[2]).toMatchObject({ type: 'image', attrs: { width: 220, marks },
      content: [{ type: 'text', text: 'Legacy inline text' }] });
    expect(setNodeAttributes(editor, [0, 2], { alt: 'New caption', layoutClass: 'right-50' })).toBe(true);
    expect(paragraph.get(0)).toBe(text);
    expect(paragraph.get(1)).toBe(image);
    expect(image.getAttribute('alt')).toBe('New caption');
    expect(image.getAttribute('layoutClass')).toBe('right-50');
    expect(image.getAttribute('marks')).toEqual(marks);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    const unsafe = outlineSchema.node('outline_image', { src: 'javascript:alert(1)' });
    expect(JSON.stringify(unsafe.type.spec.toDOM(unsafe))).not.toContain('javascript:');
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('retains native attachment identity and PDF dimensions when updating its title and preview', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const attachment = new Y.XmlElement('attachment');
  const href = '/api/attachments.redirect?id=1808cd89-e516-4063-841d-c081cb7ddad6';
  const original = { href, title: 'report.pdf', contentType: 'application/pdf', preview: false, width: 460, height: 520, size: 12 };
  room.transact(() => {
    fragment.push([attachment, new Y.XmlElement('paragraph')]);
    for (const [key, value] of Object.entries(original)) attachment.setAttribute(key, value as string);
  });
  const before: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({ schema: outlineSchema, doc: before }),
    onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'attachment details'); } });
  try {
    expect(setNodeAttributes(editor, [0], { title: 'Published report.pdf', preview: true })).toBe(true);
    expect(fragment.get(0)).toBe(attachment);
    expect(attachment.getAttributes()).toEqual({ ...original, title: 'Published report.pdf', preview: true });
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    const unsafe = outlineSchema.node('outline_attachment', { title: 'File', href: 'javascript:alert(1)' });
    expect(JSON.stringify(unsafe.type.spec.toDOM(unsafe))).not.toContain('javascript:');
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('updates a native Outline video caption and dimensions without replacing the asset node', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const video = new Y.XmlElement('video');
  const original = { id: '1808cd89-e516-4063-841d-c081cb7ddad6', src: '/api/attachments.redirect?id=1808cd89-e516-4063-841d-c081cb7ddad6',
    title: 'Original clip', width: 480, height: 270 };
  room.transact(() => {
    fragment.push([video, new Y.XmlElement('paragraph')]);
    for (const [key, value] of Object.entries(original)) video.setAttribute(key, value as string);
  });
  const before: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({ schema: outlineSchema, doc: before }),
    onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'video details'); } });
  try {
    expect(setNodeAttributes(editor, [0], { title: 'Updated clip', width: 640, height: 360 })).toBe(true);
    expect(fragment.get(0)).toBe(video);
    expect(video.getAttributes()).toEqual({ ...original, title: 'Updated clip', width: 640, height: 360 });
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    const unsafe = outlineSchema.node('outline_video', { title: 'Video', src: 'javascript:alert(1)' });
    expect(JSON.stringify(unsafe.type.spec.toDOM(unsafe))).not.toContain('javascript:');
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('checks and splits a native checklist item while retaining its list ID and leading native text', () => {
  const room = new Y.Doc();
  const fragment = room.getXmlFragment('default');
  const list = new Y.XmlElement('checkbox_list'), item = new Y.XmlElement('checkbox_item');
  const paragraph = new Y.XmlElement('paragraph'), text = new Y.XmlText();
  room.transact(() => {
    fragment.push([list]);
    list.setAttribute('id', '1808cd89-e516-4063-841d-c081cb7ddad6');
    list.push([item]);
    item.push([paragraph]);
    paragraph.push([text]);
    text.insert(0, 'Confirm release');
  });
  const initial: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: initial, selection: Selection.cursor([0, 0, 0, 0], 8),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'checklist'); } });
  try {
    expect(toggleTaskItem(editor, true)).toBe(true);
    expect(splitBlock(editor)).toBe(true);
    expect(fragment.get(0)).toBe(list);
    expect(list.get(0)).toBe(item);
    expect(paragraph.get(0)).toBe(text);
    const result = writeOutlineDocument(readOutlineRoom(room));
    expect(result.content[0].attrs.id).toBe('1808cd89-e516-4063-841d-c081cb7ddad6');
    expect(result.content[0].content).toEqual([
      { type: 'checkbox_item', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Confirm ' }] }] },
      { type: 'checkbox_item', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'release' }] }] },
    ]);
    expect(result).toEqual(writeOutlineDocument(editor.state.doc));
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('replaces disjoint matches atomically without replacing native runs or unchanged marks', () => {
  const room = new Y.Doc();
  const origin = Symbol('find and replace');
  const fragment = room.getXmlFragment('default');
  const first = new Y.XmlElement('paragraph'), second = new Y.XmlElement('paragraph');
  const firstRun = new Y.XmlText(), secondRun = new Y.XmlText();
  room.transact(() => {
    fragment.push([first, second]);
    first.push([firstRun]);
    second.push([secondRun]);
    firstRun.applyDelta([{ insert: 'pen', attributes: { strong: {} } }, { insert: 'ding then pending.' }]);
    secondRun.applyDelta([{ insert: 'pending', attributes: { em: {} } }, { insert: ' stays.' }]);
  });
  const history = createOutlineUndoManager(room, origin);
  const original: Node = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original,
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, origin); } });
  const anchor = Y.createRelativePositionFromTypeIndex(secondRun, 10);
  try {
    expect(replaceAllText(editor, 'pending', 'pending')).toBe(0);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
    expect(replaceAllText(editor, 'pending', 'ready')).toBe(3);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(editor.state.doc));
    expect(first.get(0)).toBe(firstRun);
    expect(second.get(0)).toBe(secondRun);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)).toMatchObject({ type: secondRun, index: 8 });
    secondRun.insert(secondRun.length, ' Peer note.');
    expect(history.undo()).not.toBeNull();
    expect(history.canUndo()).toBe(false);
    expect(firstRun.toDelta()).toEqual([{ insert: 'pen', attributes: { strong: {} } }, { insert: 'ding then pending.' }]);
    expect(secondRun.toDelta()).toEqual([{ insert: 'pending', attributes: { em: {} } }, { insert: ' stays. Peer note.' }]);
  } finally {
    editor.destroy();
    history.destroy();
    room.destroy();
  }
});

it('commits multiline plain-text paste as one local Yjs transaction and keeps a leading anchor', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const originalBlock = fragment.get(1) as Y.XmlElement;
  const lead = originalBlock.get(0) as Y.XmlText;
  const anchor = Y.createRelativePositionFromTypeIndex(lead, 2);
  const before: Node = readOutlineRoom(room);
  const history = createOutlineUndoManager(room, 'fountain');
  const reversibleUpdates: Uint8Array[] = [];
  room.on('update', (update, origin) => { if (origin === 'fountain') reversibleUpdates.push(update); });
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: before, selection: new Selection([1, 0], 6, 10),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'fountain'); } });
  try {
    expect(editor.runCommandBatch(() => insertPlainText(editor, 'Alpha\r\n\r\nOmega'))).toBe(true);
    expect(reversibleUpdates).toHaveLength(1);
    expect(fragment.get(1)).toBe(originalBlock);
    expect(Y.createAbsolutePositionFromRelativePosition(anchor, room)?.type).toBe(lead);
    const written = writeOutlineDocument(readOutlineRoom(room));
    expect(written).toEqual(writeOutlineDocument(editor.state.doc));
    expect(written.content[2]).toEqual({ type: 'paragraph' });
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(before));
    expect(history.redo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(written);
  } finally {
    history.destroy();
    editor.destroy();
    room.destroy();
  }
});

it.each([false, true])('pastes formatted inline text and preserves the original Yjs block (hard break: %s)', (hardBreak) => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const block = room.getXmlFragment('default').get(1) as Y.XmlElement;
  const native = block.get(0) as Y.XmlText;
  const leadingAnchor = Y.createRelativePositionFromTypeIndex(native, 2);
  const trailingAnchor = Y.createRelativePositionFromTypeIndex(native, 15);
  const original: Node = readOutlineRoom(room);
  const paste = readOutlineDocument({ type: 'doc', content: [
    { type: 'paragraph', content: [
      { type: 'text', text: 'bold', marks: [{ type: 'strong' }] },
      ...(hardBreak ? [{ type: 'br' }] : []),
      { type: 'text', text: 'italic', marks: [{ type: 'em' }] },
    ] },
  ] });
  const history = createOutlineUndoManager(room, 'fountain');
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: new Selection([1, 0], 6, 10),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'fountain'); } });
  try {
    expect(editor.runCommandBatch(() => insertDocument(editor, paste)
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)))).toBe(true);
    expect(room.getXmlFragment('default').get(1)).toBe(block);
    expect(Y.createAbsolutePositionFromRelativePosition(leadingAnchor, room)?.index).toBe(2);
    if (!hardBreak) {
      const retained = Y.createAbsolutePositionFromRelativePosition(trailingAnchor, room);
      expect(retained?.type).toBe(native);
      expect(retained?.index).toBe(21);
    }
    const written = writeOutlineDocument(readOutlineRoom(room));
    expect(written).toEqual(writeOutlineDocument(editor.state.doc));
    expect(history.undo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));
    expect(history.redo()).not.toBeNull();
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(written);
  } finally {
    editor.destroy();
    history.destroy();
    room.destroy();
  }
});

it('retains both native mark keys when overlapping Outline comments move into a new paragraph', () => {
  const room = new Y.Doc();
  Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
  const fragment = room.getXmlFragment('default');
  const text = (fragment.get(1) as Y.XmlElement).get(0) as Y.XmlText;
  const userId = '1808cd89-e516-4063-841d-c081cb7ddad6';
  const first = { id: '46304bcc-98e1-4ab9-9768-4d8c3df6c669', userId };
  const second = { id: '6d0def93-2924-4234-aa9f-f0d82e4b399a', userId, resolved: true, draft: false };
  text.format(5, 10, { 'comment--other123': second });
  text.format(0, 10, { 'comment--abcdabcd': first });
  const original = readOutlineRoom(room);
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: original, selection: Selection.cursor([1, 0], 0),
  }), onUpdate(_state, transaction) { applyOutlineTransaction(room, transaction, 'fountain'); } });
  try {
    expect(splitBlock(editor)).toBe(true);
    const moved = (fragment.get(2) as Y.XmlElement).get(0) as Y.XmlText;
    expect(moved.toDelta()[1].attributes).toEqual({ 'comment--abcdabcd': first, 'comment--other123': second });
    const actual: Node = readOutlineRoom(room);
    expect(writeOutlineDocument(actual)).toEqual(writeOutlineDocument(editor.state.doc));
    expect(actual.child(2).child(1).marks.map((mark) => mark.attrs.id)).toEqual([first.id, second.id]);
    expect(joinBackward(editor)).toBe(true);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(writeOutlineDocument(original));

    const paragraph = original.child(1);
    const overlap = paragraph.child(1);
    const reordered = paragraph.copy([paragraph.child(0), overlap.withMarks([...overlap.marks].reverse()), ...paragraph.content.slice(2)]);
    const snapshot = original.copy([original.child(0), reordered]);
    const insert = new Transaction(snapshot, Selection.cursor([1, 1], 1)).insertText([1, 1], 1, '!');
    expect(applyOutlineTransaction(room, insert, 'fountain')).toBe(true);
    expect(readOutlineRoom(room).child(1).textContent).toBe(insert.doc.child(1).textContent);
  } finally {
    editor.destroy();
    room.destroy();
  }
});

it('refuses to convert structures and metadata it cannot preserve', () => {
  expect(() => readOutlineDocument({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2, collapsed: true } },
  ] })).toThrow(/doc\.content\[0\]\.attrs.*collapsed/);
  expect(() => readOutlineDocument({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Reviewed', marks: [{ type: 'comment', attrs: { unknown: '1' } }] }] },
  ] })).toThrow(/doc\.content\[0\]\.content\[0\]\.marks\[0\].*unknown/);
  const aligned = outlineSchema.node('doc', {}, [outlineSchema.node('paragraph', { align: 'right' })]);
  expect(() => writeOutlineDocument(aligned)).toThrow(/doc\.content\[0\].*align/);
});
