import { expect, it } from 'vitest';
import { addWhiteboardItem, createWhiteboard, createWhiteboardCardEditor, moveWhiteboardCards, openWhiteboard, parseWhiteboard,
  redoWhiteboard, removeWhiteboardItems, undoWhiteboard, updateWhiteboardCard, whiteboardItems,
  type WhiteboardCard } from '../src/whiteboard';

const a: WhiteboardCard = { kind: 'note', id: 'a', x: 0, y: 0, width: 140, height: 100, color: 'sun', text: 'Draft' };
const b: WhiteboardCard = { ...a, kind: 'ellipse', id: 'b', x: 250, text: 'Publish' };
const connector = { kind: 'connector', id: 'link', from: 'a', to: 'b' } as const;

it('uses one history event for a group move and retains object IDs and attached links', () => {
  const board = createWhiteboard({ items: [a, b, connector] });
  expect(moveWhiteboardCards(board, new Set(['a', 'b', 'link']), 48, -20)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([{ ...a, x: 48, y: -20 }, { ...b, x: 298, y: -20 }, connector]);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a, b, connector]);
  expect(redoWhiteboard(board)).toBe(true);
  expect(removeWhiteboardItems(board, new Set(['a']))).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([{ ...b, x: 298, y: -20 }]);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc).at(-1)).toEqual(connector);
  board.destroy();
});

it('fails atomically on malformed geometry, dangling references, and duplicate IDs', () => {
  const board = createWhiteboard({ items: [a, b] });
  const original = board.state;
  expect(addWhiteboardItem(board, { ...connector, to: 'missing' })).toBe(false);
  expect(addWhiteboardItem(board, a)).toBe(false);
  expect(updateWhiteboardCard(board, 'a', { height: NaN })).toBe(false);
  expect(moveWhiteboardCards(board, new Set(['a', 'b']), 99_900, 0)).toBe(false);
  expect(board.state).toBe(original);
  expect(() => createWhiteboard({ items: [a, connector] })).toThrow();
  board.destroy();
});

it('round-trips empty and populated native files, and keeps the active document on import failure', () => {
  const original = createWhiteboard({ items: [{ ...a, text: '<img src=x onerror=alert(1)>' }, b, connector] });
  const empty = createWhiteboard();
  const source = JSON.stringify(original.getJSON());
  expect(parseWhiteboard(JSON.stringify(empty.getJSON()))).toEqual([]);
  expect(parseWhiteboard(source)).toEqual(whiteboardItems(original.state.doc));
  expect(openWhiteboard(empty, source)).toBe(true);
  expect(empty.getJSON()).toEqual(original.getJSON());
  const before = empty.state;
  expect(openWhiteboard(empty, source)).toBe(true);
  expect(empty.state).toBe(before);
  expect(openWhiteboard(empty, source.replace('"to":"b"', '"to":"c"'))).toBe(false);
  expect(openWhiteboard(empty, '[]')).toBe(false);
  expect(empty.state).toBe(before);
  expect(undoWhiteboard(empty)).toBe(true);
  expect(whiteboardItems(empty.state.doc)).toEqual([]);
  original.destroy();
  empty.destroy();
});

it('keeps read-only sessions out of mutation and history', () => {
  const board = createWhiteboard({ items: [a], editable: false });
  const initial = board.state;
  expect(updateWhiteboardCard(board, 'a', { text: 'Changed' })).toBe(false);
  expect(addWhiteboardItem(board, b)).toBe(false);
  expect(removeWhiteboardItems(board, new Set(['a']))).toBe(false);
  expect(openWhiteboard(board, JSON.stringify(board.getJSON()))).toBe(false);
  expect(undoWhiteboard(board)).toBe(false);
  expect(board.state).toBe(initial);
  board.destroy();
});

it('opens a legacy plain board and saves a structured card without changing its identity or connections', () => {
  const legacy = JSON.stringify({ type: 'whiteboard', attrs: { version: 1 }, content: [
    { type: 'board_card', attrs: a }, { type: 'board_card', attrs: b },
    { type: 'board_connector', attrs: { id: 'link', from: 'a', to: 'b' } },
  ] });
  const board = createWhiteboard({ items: parseWhiteboard(legacy) });
  const content = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Draft' }] },
    { type: 'ordered_list', attrs: { start: 3 }, content: [{ type: 'list_item', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Check dates', marks: [{ type: 'strong' }] }] },
    ] }] },
  ] };
  const draft = createWhiteboardCardEditor(content);
  expect(updateWhiteboardCard(board, 'a', { body: draft.getJSON() })).toBe(true);
  expect(updateWhiteboardCard(board, 'a', { text: 'Plain rewrite' })).toBe(false);
  expect(moveWhiteboardCards(board, new Set(['a']), 48, 8)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([{ ...a, x: 48, y: 8, text: 'Draft\nCheck dates', body: content }, b, connector]);
  expect(parseWhiteboard(JSON.stringify(board.getJSON()))).toEqual(whiteboardItems(board.state.doc));
  expect(board.getJSON().attrs?.version).toBe(2);
  expect(undoWhiteboard(board)).toBe(true);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a, b, connector]);
  draft.destroy();
  board.destroy();
});

it('rejects unsupported, divergent, and oversized rich card files without replacing the current board', () => {
  const board = createWhiteboard({ items: [a] });
  const original = board.state;
  const code = { type: 'doc', content: [{ type: 'script' }] };
  const huge = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(2401) }] }] };
  const unsafe = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'unknown' }] }] }] };
  for (const body of [code, huge, unsafe]) {
    expect(updateWhiteboardCard(board, 'a', { body })).toBe(false);
    expect(() => createWhiteboardCardEditor(body)).toThrow();
  }
  const mixed = { ...board.getJSON(), content: [{ type: 'board_card', attrs: a, content: [{ type: 'paragraph' }] }] };
  expect(openWhiteboard(board, JSON.stringify(mixed))).toBe(false);
  expect(board.state).toBe(original);
  board.destroy();
});
