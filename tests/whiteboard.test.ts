import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { addWhiteboardItem, createWhiteboard, createWhiteboardCardEditor, exportWhiteboardSelection, moveWhiteboardCards, moveWhiteboardItems, openWhiteboard, parseWhiteboard, pasteWhiteboard,
  prepareWhiteboardImage, redoWhiteboard, removeWhiteboardItems, undoWhiteboard, updateWhiteboardCard, updateWhiteboardCustomShape, updateWhiteboardDocumentFrame, updateWhiteboardImage, whiteboardItems,
  WHITEBOARD_IMAGE_BYTE_LIMIT, WHITEBOARD_STROKE_POINT_LIMIT, type WhiteboardCard, type WhiteboardCustomShape, type WhiteboardDocumentFrame, type WhiteboardImage, type WhiteboardStroke } from '../src/whiteboard';

const a: WhiteboardCard = { kind: 'note', id: 'a', x: 0, y: 0, width: 140, height: 100, color: 'sun', text: 'Draft' };
const b: WhiteboardCard = { ...a, kind: 'ellipse', id: 'b', x: 250, text: 'Publish' };
const connector = { kind: 'connector', id: 'link', from: 'a', to: 'b' } as const;

it('preserves unregistered custom shape data and rejects nonportable or oversized payloads atomically', () => {
  const seed = { stages: ['internal', 'public'], decision: { approved: false } };
  const custom: WhiteboardCustomShape = { kind: 'custom', id: 'custom', shapeType: 'app.release', label: 'Release status',
    x: 120, y: 200, width: 218, height: 140, data: seed };
  const link = { ...connector, to: custom.id };
  const board = createWhiteboard({ items: [a, custom, link] });
  const saved = JSON.stringify(board.getJSON());
  seed.decision.approved = true;
  expect(JSON.stringify(board.getJSON())).toBe(saved);
  const shape = parseWhiteboard(saved)[1];
  expect(shape).toMatchObject({ shapeType: 'app.release', data: { decision: { approved: false }, stages: ['internal', 'public'] } });
  expect(shape.kind === 'custom' && Object.isFrozen(shape.data.decision)).toBe(true);
  const before = board.state;
  expect(updateWhiteboardCustomShape(board, custom.id, { data: JSON.parse('{"__proto__":{"approved":true}}') })).toBe(false);
  expect(updateWhiteboardCustomShape(board, custom.id, { data: { invalid: [Infinity] } })).toBe(false);
  expect(updateWhiteboardCustomShape(board, custom.id, { data: { huge: 'a'.repeat(4097) } })).toBe(false);
  expect(board.state).toBe(before);
  expect(removeWhiteboardItems(board, new Set([custom.id]))).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a]);
  expect(undoWhiteboard(board)).toBe(true);
  expect(JSON.stringify(board.getJSON())).toBe(saved);
  board.setEditable(false);
  expect(updateWhiteboardCustomShape(board, custom.id, { data: { approved: true } })).toBe(false);
  board.destroy();
});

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

it('round-trips document frames by reference and keeps connectors through frame geometry and undo', () => {
  const frame: WhiteboardDocumentFrame = { kind: 'document-frame', id: 'frame', documentId: 'work-plan',
    title: 'Launch checklist', x: 320, y: -24, width: 420, height: 300 };
  const link = { ...connector, to: frame.id };
  const board = createWhiteboard({ items: [a, frame, link] });
  expect(parseWhiteboard(JSON.stringify(board.getJSON()))).toEqual([a, frame, link]);
  expect(addWhiteboardItem(board, { ...frame, id: 'other', documentId: '../other-room' })).toBe(false);
  expect(updateWhiteboardDocumentFrame(board, frame.id, { width: 1 })).toBe(false);
  expect(() => parseWhiteboard(JSON.stringify(board.getJSON()).replace('"title":"Launch checklist"', '"title":"Launch checklist","heightMode":"large"'))).toThrow();
  expect(updateWhiteboardDocumentFrame(board, frame.id, { width: 490, title: 'QA checklist', heightMode: 'auto' })).toBe(true);
  expect(moveWhiteboardItems(board, new Set([frame.id]), 8, 0)).toBe(true);
  const moved = [a, { ...frame, width: 490, title: 'QA checklist', x: 328, heightMode: 'auto' }, link];
  expect(whiteboardItems(board.state.doc)).toEqual(moved);
  expect(parseWhiteboard(JSON.stringify(board.getJSON()))).toEqual(moved);
  expect(removeWhiteboardItems(board, new Set([frame.id]))).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a]);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc)[2]).toEqual(link);
  board.setEditable(false);
  expect(updateWhiteboardDocumentFrame(board, frame.id, { title: 'Readonly bypass' })).toBe(false);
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

const stroke: WhiteboardStroke = { kind: 'stroke', id: 'ink1', color: 'teal', width: 8, points: [[12, 18], [45, 61]] };

it('pastes a mixed selection in one undoable action with new objects, internal links, and forked documents', () => {
  const frame: WhiteboardDocumentFrame = { kind: 'document-frame', id: 'frame', documentId: 'checklist', title: 'QA checklist',
    x: 320, y: -24, width: 420, height: 300 };
  const secondFrame = { ...frame, id: 'second-frame', x: 800 };
  const external = { ...connector, id: 'external', to: frame.id };
  const internal = { ...connector, id: 'internal', from: b.id, to: frame.id };
  const source = createWhiteboard({ items: [a, b, frame, secondFrame, stroke, image, external, internal] });
  const target = createWhiteboard({ items: [a, { ...frame, id: 'existing-frame' }] });
  const data = JSON.stringify(exportWhiteboardSelection(source.state.doc, new Set([b.id, frame.id, secondFrame.id, stroke.id, image.id])));
  expect(parseWhiteboard(data)).toEqual([b, frame, secondFrame, stroke, image, internal]);
  const before = target.getJSON();
  let serial = 0;
  const result = pasteWhiteboard(target, data, { createId: () => `pasted-${++serial}` });
  expect(result?.ids).toEqual(['pasted-1', 'pasted-2', 'pasted-3', 'pasted-4', 'pasted-5']);
  expect(result?.documents).toEqual(new Map([['checklist', 'pasted-7']]));
  expect(whiteboardItems(target.state.doc).slice(2)).toEqual([
    { ...b, id: 'pasted-1', x: 274, y: 24 },
    { ...frame, id: 'pasted-2', documentId: 'pasted-7', x: 344, y: 0 },
    { ...secondFrame, id: 'pasted-3', documentId: 'pasted-7', x: 824, y: 0 },
    { ...stroke, id: 'pasted-4', points: [[36, 42], [69, 85]] },
    { ...image, id: 'pasted-5', x: 89, y: -8 },
    { ...internal, id: 'pasted-6', from: 'pasted-1', to: 'pasted-2' },
  ]);
  const after = target.getJSON();
  expect(undoWhiteboard(target)).toBe(true);
  expect(target.getJSON()).toEqual(before);
  expect(redoWhiteboard(target)).toBe(true);
  expect(target.getJSON()).toEqual(after);
  source.destroy();
  target.destroy();
});

it('bounds placement and rejects invalid clipboard data or IDs without changing the board', () => {
  const source = createWhiteboard({ items: [a, b, connector, stroke] });
  const data = JSON.stringify(source.getJSON());
  const board = createWhiteboard({ items: [a] });
  const before = board.state;
  expect(pasteWhiteboard(board, data.replace('"from":"a"', '"from":"missing"'))).toBeNull();
  expect(pasteWhiteboard(board, data, { createId: () => 'a' })).toBeNull();
  expect(pasteWhiteboard(board, data, { createId: () => 'repeated' })).toBeNull();
  expect(pasteWhiteboard(board, data, { at: { x: Infinity, y: 0 } })).toBeNull();
  expect(board.state).toBe(before);
  board.setEditable(false);
  const readOnly = board.state;
  expect(pasteWhiteboard(board, data)).toBeNull();
  expect(board.state).toBe(readOnly);
  board.setEditable(true);
  expect(pasteWhiteboard(board, data, { at: { x: 200_000, y: -200_000 } })).not.toBeNull();
  expect(whiteboardItems(board.state.doc).slice(1)).toMatchObject([
    { x: 99_750, y: -100_000 }, { x: 100_000, y: -100_000 },
    { kind: 'connector' }, { points: [[99_762, -99_982], [99_795, -99_939]] },
  ]);
  source.destroy();
  board.destroy();
});

it('moves cards and ink together and round-trips them as one document', () => {
  const board = createWhiteboard({ items: [a, b, connector, stroke] });
  expect(moveWhiteboardItems(board, new Set(['a', 'ink1']), -20, 8)).toBe(true);
  const moved = [{ ...a, x: -20, y: 8 }, b, connector, { ...stroke, points: [[-8, 26], [25, 69]] }];
  expect(whiteboardItems(board.state.doc)).toEqual(moved);
  expect(parseWhiteboard(JSON.stringify(board.getJSON()))).toEqual(moved);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a, b, connector, stroke]);
  expect(redoWhiteboard(board)).toBe(true);
  expect(removeWhiteboardItems(board, new Set(['ink1']))).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual(moved.slice(0, 3));
  board.destroy();
});

it('rejects invalid or overflowing strokes without moving cards or discarding a board', () => {
  const board = createWhiteboard({ items: [a, stroke] });
  const initial = board.state;
  const tooMany = Array.from({ length: WHITEBOARD_STROKE_POINT_LIMIT + 1 }, (_, i) => [i, i] as const);
  for (const points of [[], [[0, 100_001]] as const, [[0.1, 0]] as const, tooMany]) {
    expect(addWhiteboardItem(board, { ...stroke, id: 'bad', points })).toBe(false);
  }
  expect(moveWhiteboardItems(board, new Set(['a', stroke.id]), 99_990, 0)).toBe(false);
  const file = board.getJSON();
  expect(openWhiteboard(board, JSON.stringify({ ...file, attrs: { version: 1 } }))).toBe(false);
  expect(openWhiteboard(board, JSON.stringify({
    ...file, content: [...file.content!, { type: 'board_stroke', attrs: { id: 'bad', points: [[1, null]], width: 4, color: 'teal' } }],
  }))).toBe(false);
  expect(board.state).toBe(initial);
  board.destroy();
});

const imageBytes = readFileSync(new URL('./fixtures/cross-container-figure.png', import.meta.url));
const image: WhiteboardImage = { kind: 'image', id: 'chart', x: 65, y: -32, width: 190, height: 140,
  name: 'launch.png', alt: 'Launch readiness chart', asset: prepareWhiteboardImage(imageBytes) };

it('preserves image bytes as an anchor moves, and removes attachments and restores them with undo', () => {
  const link = { kind: 'connector', id: 'image-link', from: 'a', to: 'chart' } as const;
  const board = createWhiteboard({ items: [image, a, link] });
  const retainedAsset = board.state.doc.child(0).child(0);
  expect(updateWhiteboardImage(board, image.id, { alt: 'Readiness by team', width: 220 })).toBe(true);
  expect(moveWhiteboardItems(board, new Set([image.id]), 16, 8)).toBe(true);
  expect(board.state.doc.child(0).child(0)).toBe(retainedAsset);
  const changed = { ...image, width: 220, alt: 'Readiness by team', x: 81, y: -24 };
  expect(parseWhiteboard(JSON.stringify(board.getJSON()))).toEqual([changed, a, link]);
  expect(Buffer.from(changed.asset.src.split(',')[1], 'base64')).toEqual(imageBytes);
  expect(removeWhiteboardItems(board, new Set([image.id]))).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([a]);
  expect(undoWhiteboard(board)).toBe(true);
  expect(whiteboardItems(board.state.doc)).toEqual([changed, a, link]);
  board.destroy();
});

it('rejects external, mislabeled and oversized image assets before replacing the board', () => {
  const board = createWhiteboard({ items: [image, a] });
  const original = board.state;
  const badAssets = [
    { ...image.asset, src: 'https://example.invalid/chart.png' },
    { ...image.asset, src: image.asset.src.replace('image/png', 'image/jpeg') },
    { ...image.asset, pixelHeight: image.asset.pixelHeight + 1 },
  ];
  for (const asset of badAssets) expect(addWhiteboardItem(board, { ...image, id: 'forged', asset })).toBe(false);
  expect(openWhiteboard(board, JSON.stringify(board.getJSON()).replace(image.asset.src, badAssets[0].src))).toBe(false);
  expect(() => prepareWhiteboardImage(new Uint8Array(WHITEBOARD_IMAGE_BYTE_LIMIT + 1))).toThrow(/512 KiB/);
  expect(() => prepareWhiteboardImage(Buffer.from('<svg />'))).toThrow(/PNG, JPEG, or WebP/);
  const largeHeader = Buffer.from(imageBytes);
  largeHeader.writeUInt32BE(4_000, 16);
  largeHeader.writeUInt32BE(3_000, 20);
  const large = prepareWhiteboardImage(largeHeader);
  expect(addWhiteboardItem(board, { ...image, id: 'large1', asset: large })).toBe(true);
  const lastAccepted = board.state;
  expect(addWhiteboardItem(board, { ...image, id: 'large2', asset: large })).toBe(false);
  expect(board.state).toBe(lastAccepted);
  expect(original.doc.childCount).toBe(2);
  board.destroy();
});
