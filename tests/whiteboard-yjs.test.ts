// @vitest-environment node
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { getCollaborationState, insertText, Selection, splitBlock, toggleMark } from '../src/headless';
import { YjsCollaborationAdapter } from '../src/yjs';
import { addWhiteboardItem, createWhiteboard, createWhiteboardCardEditor, exportWhiteboardJSON, exportWhiteboardSelection, moveWhiteboardItems, openWhiteboard, parseWhiteboard, pasteWhiteboard,
  redoWhiteboard, removeWhiteboardItems, saveWhiteboardCardDraft, undoWhiteboard, updateWhiteboardCard, updateWhiteboardCustomShape, whiteboardItems,
  type WhiteboardCard, type WhiteboardCustomShape, type WhiteboardItem } from '../src/whiteboard';
import type { NodeJSON } from '../src/core';

const body = (text: string): NodeJSON => ({ type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text }] },
] });
const a: WhiteboardCard = { kind: 'note', id: 'brief', text: 'Check the dates.', x: 0, y: 0,
  width: 190, height: 120, color: 'sun', body: body('Check the dates.') };
const b: WhiteboardCard = { kind: 'rectangle', id: 'review', text: 'Review', x: 280, y: 30,
  width: 180, height: 100, color: 'mint' };
const link = { kind: 'connector', id: 'handoff', from: a.id, to: b.id } as const;

function peers(items: readonly WhiteboardItem[] = [a, b, link], reverse = false) {
  const first = new Y.Doc(), second = new Y.Doc();
  const left = createWhiteboard({ items, collaboration: { adapter: () => new YjsCollaborationAdapter({
    document: first, captureTimeout: 0, user: { id: 'left', name: 'Ada', color: '#6342cf' },
  }) } });
  Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
  const right = createWhiteboard({ collaboration: { adapter: () => new YjsCollaborationAdapter({
    document: second, captureTimeout: 0, user: { id: 'right', name: 'Grace', color: '#007668' },
  }) } });
  return {
    left, right,
    sync() {
      const across = () => Y.applyUpdate(second, Y.encodeStateAsUpdate(first, Y.encodeStateVector(second)), 'peer');
      const back = () => Y.applyUpdate(first, Y.encodeStateAsUpdate(second, Y.encodeStateVector(first)), 'peer');
      if (reverse) { back(); across(); } else { across(); back(); }
      for (const editor of [left, right]) {
        expect(getCollaborationState(editor)?.status, getCollaborationState(editor)?.error?.message).toBe('connected');
      }
      expect(exportWhiteboardJSON(left.state.doc)).toEqual(exportWhiteboardJSON(right.state.doc));
      return whiteboardItems(left.state.doc);
    },
    destroy() { left.destroy(); right.destroy(); first.destroy(); second.destroy(); },
  };
}

it('syncs a pasted group and only undoes the pasting author’s work', () => {
  const room = peers();
  const { left, right } = room;
  try {
    const data = JSON.stringify(exportWhiteboardSelection(left.state.doc, new Set([a.id, b.id])));
    const pasted = pasteWhiteboard(left, data);
    expect(pasted?.ids).toHaveLength(2);
    expect(moveWhiteboardItems(right, new Set([b.id]), 32, 0)).toBe(true);
    const changed = { ...b, x: 312 };
    expect(room.sync()).toMatchObject([a, changed, link,
      { id: pasted!.ids[0], body: a.body }, { id: pasted!.ids[1] }, { from: pasted!.ids[0], to: pasted!.ids[1] }]);
    expect(undoWhiteboard(left)).toBe(true);
    expect(room.sync()).toEqual([a, changed, link]);
    expect(redoWhiteboard(left)).toBe(true);
    expect(room.sync().at(-1)).toMatchObject({ from: pasted!.ids[0], to: pasted!.ids[1] });
  } finally { room.destroy(); }
});

it.each([false, true])('merges a custom component edit with a peer’s shape move (reverse %s)', reverse => {
  const shape: WhiteboardCustomShape = { kind: 'custom', id: 'approval', shapeType: 'release-approval', label: 'Pending review',
    x: 220, y: 42, width: 218, height: 140, data: { approved: false } };
  const room = peers([a, shape, { ...link, to: shape.id }], reverse);
  try {
    expect(moveWhiteboardItems(room.left, new Set([shape.id]), 40, 0)).toBe(true);
    expect(updateWhiteboardCustomShape(room.right, shape.id, { data: { approved: true }, label: 'Approved' })).toBe(true);
    expect(room.sync()[1]).toMatchObject({ x: 260, label: 'Approved', data: { approved: true } });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[1]).toMatchObject({ x: 220, label: 'Approved', data: { approved: true } });
  } finally { room.destroy(); }
});

it.each([false, true])('merges a shared card move and text edit with only the mover’s undo (reverse %s)', reverse => {
  const room = peers(undefined, reverse);
  const { left, right } = room;
  try {
    expect(moveWhiteboardItems(left, new Set([a.id]), 60, 18)).toBe(true);
    expect(updateWhiteboardCard(right, a.id, { body: body('Check the launch dates.') })).toBe(true);
    const ink = { kind: 'stroke', id: 'ink', width: 4, color: 'teal', points: [[10, 40], [21, 53]] } as const;
    expect(addWhiteboardItem(right, ink)).toBe(true);
    expect(room.sync()).toEqual([{ ...a, x: 60, y: 18, text: 'Check the launch dates.', body: body('Check the launch dates.') }, b, link, ink]);
    expect(undoWhiteboard(left)).toBe(true);
    expect(room.sync()).toEqual([{ ...a, text: 'Check the launch dates.', body: body('Check the launch dates.') }, b, link, ink]);
    expect(redoWhiteboard(left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ x: 60, y: 18, text: 'Check the launch dates.' });
  } finally { room.destroy(); }
});

it.each([false, true])('hides a concurrent link with a deleted endpoint and restores it after undo (reverse %s)', reverse => {
  const room = peers([link, a, b], reverse);
  const { left, right } = room;
  const newLink = { ...link, id: 'feedback', from: b.id, to: a.id };
  try {
    expect(removeWhiteboardItems(left, new Set([a.id]))).toBe(true);
    expect(addWhiteboardItem(right, newLink)).toBe(true);
    expect(room.sync()).toEqual([b]);
    expect(addWhiteboardItem(left, { ...newLink, id: 'bad' })).toBe(false);
    const snapshot = JSON.stringify(exportWhiteboardJSON(left.state.doc));
    expect(parseWhiteboard(snapshot)).toEqual([b]);
    expect(openWhiteboard(left, snapshot)).toBe(false);
    expect(undoWhiteboard(left)).toBe(true);
    expect(room.sync()).toEqual([link, a, b, newLink]);
  } finally { room.destroy(); }
});

it.each([false, true])('merges text edits at separate positions in the same card (reverse %s)', reverse => {
  const room = peers(undefined, reverse);
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: body('Please check the dates.') })).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check the launch dates.') })).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Please check the launch dates.' });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check the launch dates.' });
    expect(redoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Please check the launch dates.' });
  } finally { room.destroy(); }
});

it('keeps a peer’s card placement when formatting the same card', () => {
  const room = peers();
  try {
    const formatted: NodeJSON = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Check the ' },
      { type: 'text', text: 'dates', marks: [{ type: 'strong' }] },
      { type: 'text', text: '.' },
    ] }] };
    expect(moveWhiteboardItems(room.left, new Set([a.id]), 60, 18)).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: formatted })).toBe(true);
    expect(room.sync()[0]).toMatchObject({ x: 60, y: 18, body: formatted });
    expect(undoWhiteboard(room.right)).toBe(true);
    expect(room.sync()[0]).toEqual({ ...a, x: 60, y: 18 });
  } finally { room.destroy(); }
});

it.each([false, true])('merges formatting and offline typing on the same paragraph (reverse %s)', reverse => {
  const room = peers(undefined, reverse);
  const formatted = (prefix: string): NodeJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: prefix },
    { type: 'text', text: 'dates', marks: [{ type: 'strong' }] },
    { type: 'text', text: '.' },
  ] }] });
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: formatted('Check the ') })).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check all the dates.') })).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: formatted('Check all the '), text: 'Check all the dates.' });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: body('Check all the dates.') });
    expect(redoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: formatted('Check all the ') });
    expect(undoWhiteboard(room.right)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: formatted('Check the ') });
  } finally { room.destroy(); }
});

it('merges additions and removals of marks across a hard break inside a later card', () => {
  const cardBody = (before: string, after: string | undefined, suffix: string): NodeJSON => ({
    type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Check', marks: [{ type: before }] },
      { type: 'hard_break' },
      { type: 'text', text: 'dates', ...(after ? { marks: [{ type: after }] } : {}) },
      { type: 'text', text: suffix },
    ] }],
  });
  const source = cardBody('strong', 'underline', '.');
  const room = peers([b, { ...a, text: 'Check\ndates.', body: source }, link]);
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: cardBody('em', undefined, '.') })).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: cardBody('strong', 'underline', ' today.') })).toBe(true);
    expect(room.sync()[1]).toMatchObject({
      text: 'Check\ndates today.', body: cardBody('em', undefined, ' today.'),
    });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[1]).toMatchObject({ body: cardBody('strong', 'underline', ' today.') });
  } finally { room.destroy(); }
});

it.each([false, true])('keeps offline typing through a paragraph split and author undo (reverse %s)', reverse => {
  const room = peers(undefined, reverse);
  const split = (right: string): NodeJSON => ({
    type: 'doc', content: [body('Check').content![0], body(right).content![0]],
  });
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: split(' the dates.') })).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check the launch dates.') })).toBe(true);
    const merged = (item: WhiteboardItem) => {
      if (!('body' in item) || !item.body) throw new Error('Expected a formatted card.');
      expect(item.body.content?.map(block => block.type)).toEqual(['paragraph', 'paragraph']);
      expect(item.text).toBe('Check\n the launch dates.');
    };
    merged(room.sync()[0]);
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check the launch dates.' });
    expect(redoWhiteboard(room.left)).toBe(true);
    merged(room.sync()[0]);
    expect(undoWhiteboard(room.right)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check\n the dates.', body: split(' the dates.') });
  } finally { room.destroy(); }
});

it('keeps a new empty paragraph when a peer edits earlier marked text', () => {
  const original: NodeJSON = { type: 'doc', content: [
    { type: 'paragraph', content: [
      { type: 'text', text: 'Check ' },
      { type: 'text', text: 'dates', marks: [{ type: 'strong' }] },
    ] },
  ] };
  const room = peers([{ ...a, body: original, text: 'Check dates' }]);
  try {
    const markedTail: NodeJSON = { type: 'paragraph', content: [{ type: 'text', text: '', marks: [{ type: 'strong' }] }] };
    const changed: NodeJSON = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Check all ' }, original.content![0].content![1]] },
    ] };
    expect(updateWhiteboardCard(room.left, a.id, { body: { type: 'doc', content: [...original.content!, markedTail] } })).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: changed })).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check all dates\n', body: { type: 'doc', content: [...changed.content!, markedTail] } });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: changed });
  } finally { room.destroy(); }
});

it.each([false, true])('keeps offline typing on both sides of a paragraph join and during undo (reverse %s)', reverse => {
  const twoParagraphs = (first: string, second: string): NodeJSON => ({
    type: 'doc', content: [body(first).content![0], body(second).content![0]],
  });
  const original = twoParagraphs('Check the ', 'dates.');
  const room = peers([b, { ...a, body: original, text: 'Check the \ndates.' }, link], reverse);
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: body('Check the dates.') })).toBe(true);
    const typed = twoParagraphs('Check all the ', 'launch dates.');
    expect(updateWhiteboardCard(room.right, a.id, { body: typed })).toBe(true);
    expect(room.sync()[1]).toMatchObject({ text: 'Check all the launch dates.' });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[1]).toMatchObject({ text: 'Check all the \nlaunch dates.' });
    expect(redoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[1]).toMatchObject({ text: 'Check all the launch dates.' });
    expect(undoWhiteboard(room.right)).toBe(true);
    expect(room.sync()[1]).toMatchObject({ text: 'Check the dates.' });
  } finally { room.destroy(); }
});

it('joins after an empty marked paragraph while retaining the later paragraph’s text and marks', () => {
  const markedText = (text: string): NodeJSON => ({
    type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'em' }] }],
  });
  const empty: NodeJSON = { type: 'paragraph', content: [{ type: 'text', text: '', marks: [{ type: 'strong' }] }] };
  const original: NodeJSON = { type: 'doc', content: [empty, markedText('Check the dates.')] };
  const room = peers([{ ...a, text: '\nCheck the dates.', body: original }]);
  try {
    expect(updateWhiteboardCard(room.left, a.id, { body: { type: 'doc', content: [markedText('Check the dates.')] } })).toBe(true);
    const edited = markedText('Check all the dates.');
    expect(updateWhiteboardCard(room.right, a.id, { body: { type: 'doc', content: [empty, edited] } })).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check all the dates.', body: { type: 'doc', content: [edited] } });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ body: { type: 'doc', content: [empty, edited] } });
  } finally { room.destroy(); }
});

it.each([false, true])('merges a single draft save containing typing, a split, and formatting (reverse %s)', reverse => {
  const room = peers(undefined, reverse);
  const draft = createWhiteboardCardEditor(a.body!);
  try {
    draft.dispatch(draft.createTransaction().setSelection(Selection.cursor([0, 0], 5)));
    expect(splitBlock(draft)).toBe(true);
    draft.dispatch(draft.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(insertText(draft, 'Please ')).toBe(true);
    draft.dispatch(draft.createTransaction().setSelection(new Selection([1, 0], 5, 10)));
    expect(toggleMark(draft, 'strong')).toBe(true);
    expect(saveWhiteboardCardDraft(room.left, a.id, draft)).toBe(true);

    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check all the dates.') })).toBe(true);
    const merged = room.sync()[0] as WhiteboardCard;
    expect(merged.text).toBe('Please Check\n all the dates.');
    expect(merged.body?.content?.[1].content?.filter(run => run.marks?.some(mark => mark.type === 'strong')))
      .toMatchObject([{ text: 'dates' }]);
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check all the dates.' });
    expect(redoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Please Check\n all the dates.' });
  } finally { draft.destroy(); room.destroy(); }
});

it('keeps a stale draft and the board intact when a peer saves first', () => {
  const room = peers();
  const draft = createWhiteboardCardEditor(a.body!);
  try {
    draft.dispatch(draft.createTransaction().setSelection(Selection.cursor([0, 0], 0)));
    expect(insertText(draft, 'Please ')).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check all the dates.') })).toBe(true);
    const shared = room.sync();
    expect(saveWhiteboardCardDraft(room.left, a.id, draft)).toBe(false);
    expect(draft.getText()).toBe('Please Check the dates.');
    expect(room.sync()).toEqual(shared);
    expect(undoWhiteboard(room.left)).toBe(false);
  } finally { draft.destroy(); room.destroy(); }
});

it('saves only the active draft history branch through an unrelated card move', () => {
  const room = peers();
  const draft = createWhiteboardCardEditor(a.body!);
  try {
    draft.dispatch(draft.createTransaction().setSelection(Selection.cursor([0, 0], 5)));
    expect(splitBlock(draft)).toBe(true);
    expect(undoWhiteboard(draft)).toBe(true);
    expect(redoWhiteboard(draft)).toBe(true);
    expect(undoWhiteboard(draft)).toBe(true);
    expect(insertText(draft, ' all')).toBe(true);
    expect(moveWhiteboardItems(room.right, new Set([a.id]), 60, 10)).toBe(true);
    room.sync();
    expect(saveWhiteboardCardDraft(room.left, a.id, draft)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ x: 60, y: 10, text: 'Check all the dates.' });
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ x: 60, y: 10, text: a.text });
  } finally { draft.destroy(); room.destroy(); }
});

it('merges typing after turning on bold with a peer’s edit in the same text run', () => {
  const room = peers();
  const draft = createWhiteboardCardEditor(a.body!);
  try {
    draft.dispatch(draft.createTransaction().setSelection(Selection.cursor([0, 0], 6)));
    expect(toggleMark(draft, 'strong')).toBe(true);
    expect(insertText(draft, 'all ')).toBe(true);
    expect(saveWhiteboardCardDraft(room.left, a.id, draft)).toBe(true);
    expect(updateWhiteboardCard(room.right, a.id, { body: body('Check the launch dates.') })).toBe(true);
    const merged = room.sync()[0] as WhiteboardCard;
    expect(merged.text).toBe('Check all the launch dates.');
    expect(merged.body?.content?.[0].content?.filter(run => run.marks?.length)).toMatchObject([{ text: 'all ', marks: [{ type: 'strong' }] }]);
    expect(undoWhiteboard(room.left)).toBe(true);
    expect(room.sync()[0]).toMatchObject({ text: 'Check the launch dates.' });
  } finally { draft.destroy(); room.destroy(); }
});
