// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import * as Y from 'yjs';
import { CoreExtension, MathExtension, Selection, composeExtensions, createEditor, defineExtension, getCollaborationState, insertText, setMark, toggleQuote } from '../src';
import { defineStructuredAttribute, setStructuredAttribute } from '../src/structured-attributes';
import { createYjsCollaborationExtension } from '../src/yjs/legacy';
import { createRetainedYjsCollaborationExtension } from '../src/yjs/retained-adapter';
import { captureLegacyCheckpoint, restoreLegacyCheckpoint, type LegacyCheckpoint } from '../src/yjs/legacy-checkpoint';
import { captureRetainedCheckpoint, restoreRetainedCheckpoint, type RetainedCheckpoint } from '../src/yjs/retained-checkpoint';
import { CoordinatedDocumentRoom, type DocumentCheckpoint, type DocumentProtocol } from '../src/yjs/document-room';
import { CrossFormatRoomHandoff, type CrossFormatRepository } from '../src/yjs/cross-format-handoff';
import { CoordinatedRetainedRoom } from '../src/yjs/retained-room-coordinator';
import { RetainedRoomHandoff, type RetainedHandoffPolicy } from '../src/yjs/retained-handoff';
import type { RetainedMigrationOptions } from '../src/yjs/retained-migration';
import { retainedStructuredRootMigrator } from '../src/yjs/retained-migration';
import { SQLiteRetainedRoomRepository } from '../examples/backends/retained-sqlite';
import { RetainedTextRecovery } from '../examples/backends/retained-text-recovery';

const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
const key = 'project:cross-format', version = 'schema-1', uuid = () => crypto.randomUUID();
const options = (): RetainedMigrationOptions => ({ history: 'reset-with-source-checkpoint', offline: 'reconcile-before-activation', externalState: 'host-coordinated', migrators: [] });
const policy = (): RetainedHandoffPolicy => ({ history: 'reset-with-source-archive', offline: 'retain-retired-room-branches', externalReceipt: 'host-coordination-1' });
const content = { type: 'doc', attrs: { metadata: { title: 'Existing paper', edition: 2 } }, content: [
  { type: 'paragraph', attrs: { nodeId: 'intro' }, content: [{ type: 'text', text: 'Alpha α 😀' }] },
  { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Keep both histories recoverable.' }] }] },
  { type: 'image_super', attrs: { nodeId: 'figure', src: '/figure.png', alt: 'Original figure' } },
  { type: 'math_block', attrs: { latex: 'x^2+y^2', label: 'eq:one' } },
  { type: 'code_block', attrs: { language: 'lean' }, content: [{ type: 'text', text: 'example : 1 + 1 = 2 := by decide' }] },
] };
function client(document = new Y.Doc(), protocol: DocumentProtocol = 'legacy', name = 'Ada') {
  const extension = (protocol === 'legacy' ? createYjsCollaborationExtension : createRetainedYjsCollaborationExtension)({ document, captureTimeout: 0, user: { id: name, name, color: '#7048e8' } });
  const kit = composeExtensions([CoreExtension, MathExtension, extension]), editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  cleanup.push(() => { editor.destroy(); document.destroy(); }); return { document, editor, schema: editor.state.schema };
}
async function fixture(compressLiveCheckpoints = false, extraText = '') {
  const directory = mkdtempSync(join(tmpdir(), 'fountain-cross-format-'));
  cleanup.push(() => { if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('fountain-cross-format-')) throw new Error('Unsafe cleanup target.'); rmSync(directory, { recursive: true, force: true }); });
  const path = join(directory, 'rooms.sqlite');
  const a = new SQLiteRetainedRoomRepository(path, Date.now, { compressLiveCheckpoints });
  const b = new SQLiteRetainedRoomRepository(path);
  cleanup.push(() => b.close()); cleanup.push(() => a.close());
  const source = client();
  if (extraText) type(source, extraText);
  const checkpoint = await captureLegacyCheckpoint(source.document, source.schema, version), room = new CoordinatedDocumentRoom(a, key, source.schema, version), other = new CoordinatedDocumentRoom(b, key, source.schema, version), handoff = new CrossFormatRoomHandoff(a, key, source.schema, version), second = new CrossFormatRoomHandoff(b, key, source.schema, version), initial = await room.initialize(checkpoint);
  return { ...source, path, a, b, checkpoint, room, other, handoff, second, initial };
}
async function restore(checkpoint: DocumentCheckpoint, pair: Awaited<ReturnType<typeof fixture>>) {
  return checkpoint.manifest.format === 'fountain-legacy-checkpoint/1' ? restoreLegacyCheckpoint(checkpoint as LegacyCheckpoint, pair.schema, version) : restoreRetainedCheckpoint(checkpoint as RetainedCheckpoint, pair.schema, version);
}
async function model(checkpoint: DocumentCheckpoint, pair: Awaited<ReturnType<typeof fixture>>) { const value = await restore(checkpoint, pair); try { return value.baseDocument.toJSON(); } finally { value.document.destroy(); } }
async function open(checkpoint: DocumentCheckpoint, pair: Awaited<ReturnType<typeof fixture>>, name = 'Grace') { const value = await restore(checkpoint, pair); return client(value.document, checkpoint.manifest.format === 'fountain-legacy-checkpoint/1' ? 'legacy' : 'retained', name); }
function type(pair: ReturnType<typeof client>, text: string) { pair.editor.dispatch(pair.editor.createTransaction().setSelection(Selection.cursor([0, 0], 2))); expect(insertText(pair.editor, text)).toBe(true); return Y.encodeStateAsUpdate(pair.document); }
async function migrate(pair: Awaited<ReturnType<typeof fixture>>) { const ticket = await pair.room.freeze(await pair.room.snapshot()), operation = uuid(), result = await pair.handoff.migrateLegacy(ticket, operation, options(), policy()); return { ticket, operation, result }; }
function gate(base: CrossFormatRepository, method: 'installCrossArchive' | 'compareCrossBranch' | 'compareDocument' | 'readCrossArchive' = 'installCrossArchive') {
  let release!: () => void, reached!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { reached = resolve; });
  const repository: CrossFormatRepository = { readDocument: base.readDocument.bind(base), createDocument: base.createDocument.bind(base), compareDocument: base.compareDocument.bind(base), readCrossArchive: base.readCrossArchive.bind(base), readRetiredEpoch: base.readRetiredEpoch.bind(base), installCrossArchive: base.installCrossArchive.bind(base), compareCrossBranch: base.compareCrossBranch.bind(base), readCrossBatch: base.readCrossBatch.bind(base), findCrossBatch: base.findCrossBatch.bind(base), readCrossDraft: base.readCrossDraft.bind(base), createCrossDraft: base.createCrossDraft.bind(base) };
  const original = repository[method] as (...args: any[]) => Promise<any>; (repository as any)[method] = async (...args: any[]) => { reached(); await waiting; return original(...args); }; return { repository, ready, release };
}

it('keeps the exact offline legacy draft even when the archived branch hides its text', async () => {
  const pair = await fixture();
  const offline = await open(pair.checkpoint, pair);
  const update = type(offline, 'OFFLINE ');
  const draft = await captureLegacyCheckpoint(offline.document, pair.schema, version);
  pair.editor.dispatch(pair.editor.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
  expect(toggleQuote(pair.editor)).toBe(true);
  await pair.room.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: Y.encodeStateAsUpdate(pair.document) });
  const { operation, result } = await migrate(pair);
  const request = { archiveId: operation, sourceEpoch: pair.initial.epoch, draftId: uuid(), checkpoint: draft };
  const branch = await pair.handoff.retainLateUpdate({ archiveId: operation, sourceEpoch: pair.initial.epoch, update });
  expect(JSON.stringify(await model(branch.branch, pair))).not.toContain('OFFLINE');
  const accepted = await Promise.all([pair.handoff.saveRetiredDraft(request), pair.second.saveRetiredDraft(request)]);
  expect(accepted).toEqual([draft, draft]);
  accepted[0].update.fill(0);
  const saved = await pair.second.readRetiredDraft(operation, pair.initial.epoch, request.draftId);
  expect(saved).toEqual(draft);
  expect(await model(saved!, pair)).toEqual(offline.editor.getJSON());
  expect(await pair.other.snapshot()).toEqual(result.snapshot);
  expect(await pair.b.readCrossArchive(key, operation)).toEqual(branch);
  expect(pair.b.readStorageUsage(key)).toMatchObject({ draftCount: 1, batchCount: 1 });

  type(offline, 'NEWER ');
  const newer = await captureLegacyCheckpoint(offline.document, pair.schema, version);
  await expect(pair.second.saveRetiredDraft({ ...request, checkpoint: newer })).rejects.toMatchObject({ code: 'invalid-ticket' });
  expect(await pair.second.readRetiredDraft(operation, pair.initial.epoch, request.draftId)).toEqual(draft);
});

it('applies a reviewed legacy draft as a new retained edit without replacing the live paragraph structure', async () => {
  const pair = await fixture();
  const offline = await open(pair.checkpoint, pair);
  type(offline, 'OFFLINE ');
  const draft = await captureLegacyCheckpoint(offline.document, pair.schema, version);
  const { operation, result } = await migrate(pair);
  const request = { archiveId: operation, sourceEpoch: pair.initial.epoch, draftId: uuid(), nodeId: 'intro' };
  await pair.handoff.saveRetiredDraft({ ...request, checkpoint: draft });
  const recovery = new RetainedTextRecovery({ crossFormat: pair.b }, key, pair.schema, version);
  const review = await recovery.preview(request);
  expect(review).toMatchObject({ currentText: 'Alpha α 😀', draftText: 'AlOFFLINE pha α 😀', revision: result.snapshot.revision });
  const active = await open(result.snapshot.checkpoint, pair, 'RetainedWriter');
  active.editor.dispatch(active.editor.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
  expect(toggleQuote(active.editor)).toBe(true);
  expect(getCollaborationState(active.editor)?.status).toBe('connected');
  const wrapped = await pair.room.write({ epoch: result.snapshot.epoch, protocol: 'retained', update: Y.encodeStateAsUpdate(active.document) });
  expect(wrapped.revision).toBe(result.snapshot.revision + 1);
  await expect(pair.other.write({ epoch: result.snapshot.epoch, protocol: 'retained', expectedRevision: review.revision,
    update: new Uint8Array([0]) })).rejects.toMatchObject({ code: 'revision-conflict' });
  await expect(recovery.apply(review, review.draftText)).rejects.toMatchObject({ code: 'revision-conflict' });
  expect(await pair.other.snapshot()).toEqual(wrapped);
  const refreshed = await recovery.preview(request);
  expect(refreshed.currentLocation).toBe('blockquote · block 1');
  const applied = await recovery.apply(refreshed, 'Reviewed offline paragraph.');
  expect(applied.revision).toBe(wrapped.revision + 1);
  const saved = await model(applied.checkpoint, pair);
  expect(saved.content?.[0]).toMatchObject({ type: 'blockquote', content: [
    { type: 'paragraph', attrs: { nodeId: 'intro' }, content: [{ type: 'text', text: 'Reviewed offline paragraph.' }] },
  ] });
  expect(saved.content?.slice(1)).toEqual((await model(wrapped.checkpoint, pair)).content?.slice(1));
  expect(await pair.handoff.readRetiredDraft(operation, request.sourceEpoch, request.draftId)).toEqual(draft);
  expect(await pair.other.snapshot()).toEqual(applied);
  const latest = await recovery.preview(request);
  expect(await recovery.apply(latest, latest.currentText)).toEqual(applied);
  await expect(recovery.preview({ ...request, sourceEpoch: uuid() })).rejects.toMatchObject({ code: 'stale-epoch' });
});

it('lists formatting-only changes and excludes a paragraph whose ID is ambiguous', async () => {
  const pair = await fixture();
  const offline = await open(pair.checkpoint, pair);
  const { operation } = await migrate(pair);
  const request = { archiveId: operation, sourceEpoch: pair.initial.epoch, draftId: uuid() };
  const recovery = new RetainedTextRecovery({ crossFormat: pair.b }, key, pair.schema, version);
  const save = async (draftId: string) => pair.handoff.saveRetiredDraft({
    ...request, draftId, checkpoint: await captureLegacyCheckpoint(offline.document, pair.schema, version),
  });
  await save(request.draftId);
  expect(await recovery.listChangedParagraphs(request)).toEqual({ total: 0, paragraphs: [] });

  offline.editor.dispatch(offline.editor.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 0], 5)));
  expect(setMark(offline.editor, 'strong')).toBe(true);
  const marked = { ...request, draftId: uuid(), nodeId: 'intro' };
  await save(marked.draftId);
  expect(await recovery.listChangedParagraphs(marked)).toEqual({ total: 1, paragraphs: [{ nodeId: 'intro', excerpt: 'Alpha α 😀' }] });
  const review = await recovery.preview(marked);
  expect(review.canEditPlainText).toBe(false);
  const applied = await recovery.apply(review, { useSavedFormatting: true });
  expect((await model(applied.checkpoint, pair)).content?.[0]?.content).toEqual(review.draftParagraph.content);
  expect(await recovery.listChangedParagraphs(marked)).toEqual({ total: 0, paragraphs: [] });

  type(offline, 'CHANGED ');
  offline.editor.dispatch(offline.editor.createTransaction().setNodeAttrs([1, 0], { nodeId: 'intro' }));
  const duplicate = { ...marked, draftId: uuid() };
  await save(duplicate.draftId);
  expect(await recovery.listChangedParagraphs(duplicate)).toEqual({ total: 0, paragraphs: [] });
  await expect(recovery.preview(duplicate)).rejects.toThrow('one identifiable text-only paragraph');
});

it('atomically records one reviewed edit and acknowledges exact retries at the latest revision', async () => {
  const pair = await fixture();
  const offline = await open(pair.checkpoint, pair);
  type(offline, 'OFFLINE ');
  const { operation, result } = await migrate(pair);
  const request = { archiveId: operation, sourceEpoch: pair.initial.epoch, draftId: uuid(), nodeId: 'intro' };
  await pair.handoff.saveRetiredDraft({ ...request, checkpoint: await captureLegacyCheckpoint(offline.document, pair.schema, version) });
  const recovery = new RetainedTextRecovery({ crossFormat: pair.a }, key, pair.schema, version);
  const second = new RetainedTextRecovery({ crossFormat: pair.b }, key, pair.schema, version);
  const review = await recovery.preview(request);
  const id = uuid(), proposal = 'Recovered from the archived draft.';
  const usage = pair.a.readStorageUsage(key)!;
  const capped = new SQLiteRetainedRoomRepository(pair.path, Date.now, { maxRecoveryBytesPerRoom: usage.recoveryBytes });
  cleanup.push(() => capped.close());
  const limited = new RetainedTextRecovery({ crossFormat: capped }, key, pair.schema, version);
  await expect(limited.apply(review, proposal, id)).rejects.toMatchObject({ code: 'recovery-capacity' });
  expect(await pair.a.readDocumentReview(key, id)).toBeUndefined();
  expect(await pair.other.snapshot()).toEqual(result.snapshot);

  const [first, replay] = await Promise.all([
    recovery.apply(review, proposal, id), second.apply(review, proposal, id),
  ]);
  expect(replay).toEqual(first);
  expect(first.revision).toBe(review.revision + 1);
  expect(pair.a.readStorageUsage(key)).toMatchObject({ reviewCount: 1, reviewBytes: 144, recoveryBytes: usage.recoveryBytes + 144 });
  await expect(second.apply(review, 'Different proposal.', id)).rejects.toMatchObject({ code: 'invalid-ticket' });
  await expect(second.apply(review, proposal, uuid())).rejects.toMatchObject({ code: 'revision-conflict' });
  const active = await open(first.checkpoint, pair, 'RetainedWriter');
  type(active, 'PEER ');
  const latest = await pair.other.write({ epoch: first.epoch, protocol: 'retained', update: Y.encodeStateAsUpdate(active.document) });
  const frozen = await pair.room.freeze(latest);
  await expect(second.apply(review, proposal, id)).rejects.toMatchObject({ code: 'frozen' });
  await pair.room.abort(frozen);
  const reopened = new SQLiteRetainedRoomRepository(pair.path);
  cleanup.push(() => reopened.close());
  const afterRestart = new RetainedTextRecovery({ crossFormat: reopened }, key, pair.schema, version);
  expect(await afterRestart.apply(review, proposal, id)).toEqual(latest);
  const noChange = await afterRestart.preview(request), noChangeId = uuid();
  expect(await afterRestart.apply(noChange, noChange.currentText, noChangeId)).toEqual(latest);
  expect(await reopened.readDocumentReview(key, noChangeId)).toMatchObject({ epoch: latest.epoch, revision: latest.revision });
});

it('fences cross-format drafts by epoch and identity and includes them in the existing recovery cap', async () => {
  const pair = await fixture(), { operation } = await migrate(pair);
  const request = { archiveId: operation, sourceEpoch: pair.initial.epoch, draftId: uuid(), checkpoint: pair.checkpoint };
  const forbidden = vi.fn(() => { throw new Error('Read of a foreign checkpoint'); });
  await expect(pair.handoff.saveRetiredDraft({ ...request, sourceEpoch: uuid(), get checkpoint() { return forbidden(); } })).rejects.toMatchObject({ code: 'stale-epoch' });
  expect(forbidden).not.toHaveBeenCalled();
  const foreign = client();
  const foreignCheckpoint = await captureLegacyCheckpoint(foreign.document, pair.schema, version);
  await expect(pair.handoff.saveRetiredDraft({ ...request, checkpoint: foreignCheckpoint })).rejects.toMatchObject({ code: 'stale-epoch' });
  const usage = pair.b.readStorageUsage(key)!;
  const capped = new SQLiteRetainedRoomRepository(pair.path, Date.now, { maxRecoveryBytesPerRoom: usage.recoveryBytes });
  cleanup.push(() => capped.close());
  const authority = new CrossFormatRoomHandoff(capped, key, pair.schema, version);
  await expect(authority.saveRetiredDraft(request)).rejects.toMatchObject({ code: 'recovery-capacity' });
  expect(await pair.second.readRetiredDraft(operation, pair.initial.epoch, request.draftId)).toBeUndefined();
  expect(capped.readStorageUsage(key)).toEqual(usage);
});

it('reopens an exact retained draft after rollback to legacy', async () => {
  const pair = await fixture(), moved = await migrate(pair);
  const active = moved.result.snapshot, offline = await open(active.checkpoint, pair);
  type(offline, 'RETAINED DRAFT ');
  const checkpoint = await captureRetainedCheckpoint(offline.document, pair.schema, version);
  const ticket = await pair.room.freeze(active);
  const rolled = await pair.handoff.rollback(ticket, uuid(), moved.operation, 'frozen-source', policy());
  const request = { archiveId: rolled.archive.id, sourceEpoch: active.epoch, draftId: uuid(), checkpoint };
  await expect(pair.handoff.saveRetiredDraft({ ...request, checkpoint: pair.checkpoint })).rejects.toMatchObject({ code: 'stale-epoch' });
  await pair.handoff.saveRetiredDraft(request);
  const saved = await pair.second.readRetiredDraft(request.archiveId, request.sourceEpoch, request.draftId);
  expect(await model(saved!, pair)).toEqual(offline.editor.getJSON());
  expect(await pair.other.snapshot()).toEqual(rolled.snapshot);
  expect((await pair.b.readCrossArchive(key, request.archiveId))?.branchRevision).toBe(0);
});

it('uses one persisted live row for old and new protocols and archives the exact original atomically', async () => {
  // Small retained rooms can fall below the 4 KiB compression threshold
  // depending on the length of the initial writer's base-36 ID.
  const pair = await fixture(true, 'Existing chapter text. '.repeat(200)), expected = pair.editor.getJSON(), moved = await migrate(pair), current = await pair.other.snapshot();
  expect(typeof globalThis.document).toBe('undefined'); expect(pair.initial.protocol).toBe('legacy'); expect(current.protocol).toBe('retained'); expect(current).toEqual(moved.result.snapshot); expect(current.epoch).not.toBe(pair.initial.epoch); expect(current.revision).toBe(1);
  expect(await model(current.checkpoint, pair)).toEqual(expected); const archive = await pair.b.readCrossArchive(key, moved.operation); expect(archive!.source.checkpoint).toEqual(pair.checkpoint); expect(archive!.destination.checkpoint).toEqual(current.checkpoint); expect(archive!.branchRevision).toBe(0);
  const retained = new CoordinatedRetainedRoom(pair.b, key, pair.schema, version); expect((await retained.snapshot()).checkpoint).toEqual(current.checkpoint);
  const usage = pair.b.readStorageUsage(key)!;
  expect(usage.liveCheckpointBytes).toBe(current.checkpoint.manifest.bytes);
  expect(usage.liveCheckpointBytes).toBeGreaterThanOrEqual(4_096);
  expect(usage.liveBytes).toBeLessThan(usage.liveCheckpointBytes);
  const db = new DatabaseSync(pair.path); cleanup.push(() => db.close()); expect(db.prepare('SELECT count(*) AS total FROM fountain_retained_rooms_v1').get()!.total).toBe(1);
  moved.result.archive.source.checkpoint.update.fill(0); expect((await pair.b.readCrossArchive(key, moved.operation))!.source.checkpoint).toEqual(pair.checkpoint);
});

it('accepts real legacy edits before migration and never allows a plain CAS to change protocols', async () => {
  const pair = await fixture(), accepted = await pair.other.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: type(pair, 'OLD') }); expect(accepted.revision).toBe(1); expect(await model(accepted.checkpoint, pair)).toEqual(pair.editor.getJSON());
  const moved = await migrate(pair), row = (await pair.a.readDocument(key))!;
  await expect(pair.b.compareDocument(key, row.generation, { ...row, generation: uuid(), checkpoint: pair.checkpoint })).rejects.toThrow('atomic recovery archive');
  expect(await pair.room.snapshot()).toEqual(moved.result.snapshot);
});

it('keeps a rehearsed legacy revision current after a lost write receipt and retry', async () => {
  const pair = await fixture();
  const update = type(pair, 'RETRY ');
  const request = { epoch: pair.initial.epoch, protocol: 'legacy' as const, update };
  const accepted = await pair.room.write(request);
  const rehearsed = await pair.handoff.preflightLegacy(accepted, options());
  const saved = await pair.a.readDocument(key);

  const replay = await pair.other.write(request);

  expect(replay).toEqual(accepted);
  expect(await pair.b.readDocument(key)).toEqual(saved);
  const ticket = await pair.room.freeze(rehearsed);
  expect(ticket.checkpointSha256).toBe(rehearsed.sourceCheckpointSha256);
  const moved = await pair.handoff.migrateLegacy(ticket, uuid(), options(), policy());
  expect(await model(moved.snapshot.checkpoint, pair)).toEqual(pair.editor.getJSON());
});

it('fences a legacy replay acknowledgement against a concurrent migration freeze', async () => {
  const pair = await fixture();
  const request = { epoch: pair.initial.epoch, protocol: 'legacy' as const, update: type(pair, 'RETRY ') };
  const accepted = await pair.room.write(request);
  vi.spyOn(pair.a, 'readDocumentHeader').mockImplementationOnce(async roomKey => {
    await pair.other.freeze(accepted);
    return pair.b.readDocumentHeader(roomKey);
  });

  await expect(pair.room.write(request)).rejects.toMatchObject({ code: 'revision-conflict' });
  expect(await pair.other.snapshot()).toEqual({ ...accepted, phase: 'frozen' });
});

it('rehearses the exact saved legacy revision without freezing, archiving or exposing a candidate identity', async () => {
  const pair = await fixture();
  const before = await pair.a.readDocument(key);
  const checked = await pair.handoff.preflightLegacy(pair.initial, { ...options(), destinationRoom: 'review-copy' });
  expect(checked).toMatchObject({
    key, epoch: pair.initial.epoch, revision: pair.initial.revision,
    sourceCheckpointSha256: pair.checkpoint.manifest.checkpointSha256,
    documentSha256: pair.checkpoint.manifest.documentSha256,
    report: { sourceRoom: 'fountain', destinationRoom: 'review-copy', sourceBytes: pair.checkpoint.manifest.bytes },
  });
  expect(checked.report).not.toHaveProperty('destinationRoomId');
  expect(checked).not.toHaveProperty('checkpoint');
  expect(await pair.b.readDocument(key)).toEqual(before);
  expect(await pair.b.readRetiredEpoch(key, pair.initial.epoch)).toBeUndefined();
  const edited = await pair.other.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: type(pair, 'AFTER') });
  await expect(pair.handoff.preflightLegacy(checked, options())).rejects.toMatchObject({ code: 'revision-conflict' });
  await expect(pair.room.freeze(checked)).rejects.toMatchObject({ code: 'revision-conflict' });
  expect((await pair.room.snapshot()).phase).toBe('active');
  const fresh = await pair.handoff.preflightLegacy(edited, options());
  expect(fresh.documentSha256).not.toBe(checked.documentSha256);
  expect((await pair.room.freeze(fresh)).checkpointSha256).toBe(fresh.sourceCheckpointSha256);
});

it('reports unclaimed data before the room stops accepting edits', async () => {
  const pair = await fixture();
  pair.document.getMap('unclaimed').set('comment', 'Preserve me');
  const accepted = await pair.room.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: Y.encodeStateAsUpdate(pair.document) });
  await expect(pair.handoff.preflightLegacy(accepted, options())).rejects.toThrow('Unclaimed legacy migration roots: unclaimed');
  expect(await pair.other.snapshot()).toEqual(accepted);
  const later = await pair.other.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: type(pair, 'STILL LIVE') });
  expect(later.phase).toBe('active');
  expect(later.revision).toBe(accepted.revision + 1);
});

it.each(['write', 'freeze and abort'] as const)('refuses preflight when another authority performs a %s during conversion', async action => {
  const pair = await fixture();
  let entered!: () => void, release!: () => void;
  const atFence = new Promise<void>(resolve => { entered = resolve; });
  const proceed = new Promise<void>(resolve => { release = resolve; });
  const read = pair.a.readDocumentHeader.bind(pair.a);
  vi.spyOn(pair.a, 'readDocumentHeader').mockImplementation(async roomKey => {
    entered();
    await proceed;
    return read(roomKey);
  });
  const check = pair.handoff.preflightLegacy(pair.initial, options());
  try {
    await atFence;
    if (action === 'write') await pair.other.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: type(pair, 'RACE') });
    else await pair.other.abort(await pair.other.freeze(pair.initial));
  } finally { release(); }
  await expect(check).rejects.toMatchObject({ code: 'revision-conflict' });
  expect((await pair.other.snapshot()).phase).toBe('active');
});

it.each(['epoch', 'protocol', 'frozen'] as const)('rejects an incorrect %s before reading update bytes', async kind => {
  const pair = await fixture(); if (kind === 'frozen') await pair.room.freeze(pair.initial); const getter = vi.fn(() => { throw new Error('Unread'); });
  await expect(pair.other.write({ epoch: kind === 'epoch' ? uuid() : pair.initial.epoch, protocol: kind === 'protocol' ? 'retained' : 'legacy', get update() { return getter(); } })).rejects.toMatchObject({ code: kind === 'frozen' ? 'frozen' : 'stale-epoch' }); expect(getter).not.toHaveBeenCalled();
});

it.each(['invalid-wire', 'foreign-wire', 'missing-dependency', 'root-replacement'] as const)('keeps the original legacy row intact after %s rejection', async kind => {
  const pair = await fixture(); let update: Uint8Array;
  if (kind === 'invalid-wire') update = new Uint8Array([255]);
  else if (kind === 'foreign-wire') { const foreign = client(); foreign.document.guid = pair.document.guid; update = Y.encodeStateAsUpdate(foreign.document); }
  else if (kind === 'missing-dependency') { const updates: Uint8Array[] = []; pair.document.on('update', update => updates.push(update)); type(pair, 'X'); type(pair, 'Y'); update = updates[1]!; }
  else { pair.editor.destroy(); const fragment = pair.document.getXmlFragment('fountain'), copy = (fragment.get(0) as Y.XmlElement).clone(); fragment.delete(0, 1); fragment.insert(0, [copy]); update = Y.encodeStateAsUpdate(pair.document); }
  const before = await pair.a.readDocument(key); await expect(pair.room.write({ epoch: pair.initial.epoch, protocol: 'legacy', update })).rejects.toMatchObject({ code: 'invalid-update' }); expect(await pair.b.readDocument(key)).toEqual(before);
});

it.each(['active', 'prepared', 'stale-ticket'] as const)('does not install from an %s source', async kind => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), operation = uuid();
  if (kind === 'active') await pair.room.abort(ticket);
  if (kind === 'prepared') { const row = (await pair.a.readDocument(key))!; await pair.a.compareDocument(key, row.generation, { ...row, generation: uuid(), preparationId: uuid() }); }
  const before = await pair.a.readDocument(key); await expect(pair.handoff.migrateLegacy(kind === 'stale-ticket' ? { ...ticket, revision: 5 } : ticket, operation, options(), policy())).rejects.toMatchObject({ code: 'invalid-ticket' }); expect(await pair.b.readDocument(key)).toEqual(before); expect(await pair.b.readCrossArchive(key, operation)).toBeUndefined();
});

it('leaves an unclaimed auxiliary root and frozen original untouched after conversion refusal', async () => {
  const pair = await fixture(); pair.document.getMap('unclaimed').set('record', 'Must survive'); await pair.room.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: Y.encodeStateAsUpdate(pair.document) });
  const ticket = await pair.room.freeze(await pair.room.snapshot()), before = await pair.a.readDocument(key), operation = uuid(); await expect(pair.handoff.migrateLegacy(ticket, operation, options(), policy())).rejects.toThrow('Unclaimed'); expect(await pair.a.readDocument(key)).toEqual(before); expect(await pair.b.readCrossArchive(key, operation)).toBeUndefined();
});

it('rolls back the live format flip when archive insertion fails after the live SQL update', async () => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), operation = uuid(), before = await pair.a.readDocument(key), db = new DatabaseSync(pair.path); cleanup.push(() => db.close());
  db.exec("CREATE TRIGGER fail_cross BEFORE INSERT ON fountain_cross_format_archives_v1 BEGIN SELECT RAISE(ABORT, 'injected cross archive failure'); END");
  await expect(pair.handoff.migrateLegacy(ticket, operation, options(), policy())).rejects.toThrow('injected cross archive failure'); expect(await pair.b.readDocument(key)).toEqual(before); expect(await pair.b.readCrossArchive(key, operation)).toBeUndefined();
  db.exec('DROP TRIGGER fail_cross'); expect((await pair.handoff.migrateLegacy(ticket, operation, options(), policy())).snapshot.protocol).toBe('retained');
});

it('rejects a prevalidated legacy writer after another authority commits the format switch', async () => {
  const pair = await fixture(), held = gate(pair.a, 'compareDocument'), delayed = new CoordinatedDocumentRoom(held.repository, key, pair.schema, version), update = type(pair, 'PENDING');
  const pending = delayed.write({ epoch: pair.initial.epoch, protocol: 'legacy', update }); await held.ready; const moved = await migrate(pair); held.release(); await expect(pending).rejects.toMatchObject({ code: 'revision-conflict' }); expect(await pair.other.snapshot()).toEqual(moved.result.snapshot);
  const saved = await pair.second.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update }); expect(await model(saved.branch, pair)).toEqual(pair.editor.getJSON());
});

it('rejects a candidate whose frozen source was aborted and frozen again during conversion', async () => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), operation = uuid(), held = gate(pair.a), service = new CrossFormatRoomHandoff(held.repository, key, pair.schema, version), pending = service.migrateLegacy(ticket, operation, options(), policy());
  await held.ready; await pair.other.abort(ticket); await pair.other.freeze(pair.initial); const before = await pair.b.readDocument(key); held.release(); await expect(pending).rejects.toMatchObject({ code: 'revision-conflict' }); expect(await pair.a.readDocument(key)).toEqual(before); expect(await pair.a.readCrossArchive(key, operation)).toBeUndefined();
});

it('admits exactly one competing migration and permits an explicit idempotent replay', async () => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), operation = uuid(), results = await Promise.allSettled([pair.handoff.migrateLegacy(ticket, operation, options(), policy()), pair.second.migrateLegacy(ticket, operation, options(), policy())]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1); expect(results.filter(result => result.status === 'rejected')).toHaveLength(1); const replay = await pair.second.migrateLegacy(ticket, operation, options(), policy()); expect(replay).toMatchObject({ replayed: true, current: true }); expect(replay.snapshot.revision).toBe(1);
});

it('retains late old-format data in its original codec, never in the live retained room', async () => {
  const pair = await fixture(), moved = await migrate(pair), before = await pair.room.snapshot(), update = type(pair, 'LATE'); const saved = await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update });
  expect(saved.branch.manifest.format).toBe('fountain-legacy-checkpoint/1'); expect(saved.source.checkpoint).toEqual(pair.checkpoint); expect(saved.destination.checkpoint).toEqual(before.checkpoint); expect(await model(saved.branch, pair)).toEqual(pair.editor.getJSON()); expect(await pair.room.snapshot()).toEqual(before); expect(await pair.second.retiredEpoch(pair.initial.epoch)).toEqual(saved); expect(await pair.second.retiredEpoch(uuid())).toBeUndefined();
  const getter = vi.fn(() => update); await expect(pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: uuid(), get update() { return getter(); } })).rejects.toMatchObject({ code: 'stale-epoch' }); expect(getter).not.toHaveBeenCalled();
});

it('preserves concurrent old-source batches through branch CAS and explicit retry', async () => {
  const pair = await fixture(), peer = await open(pair.checkpoint, pair), moved = await migrate(pair), held = gate(pair.a, 'compareCrossBranch'), service = new CrossFormatRoomHandoff(held.repository, key, pair.schema, version), a = type(pair, 'A'), b = type(peer, 'B');
  const pending = service.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: a }); await held.ready; await pair.second.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: b }); held.release(); await expect(pending).rejects.toMatchObject({ code: 'revision-conflict' });
  const saved = await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: a }); Y.applyUpdate(pair.document, b); expect(await model(saved.branch, pair)).toEqual(pair.editor.getJSON()); expect(saved.branchRevision).toBe(2);
});

it.each(['frozen-source', 'source-branch'] as const)('rolls back to the legacy %s and archives all accepted retained edits', async restore => {
  const pair = await fixture(), moved = await migrate(pair); await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, ' OLD ') });
  const fresh = await open(moved.result.snapshot.checkpoint, pair), accepted = await pair.room.write({ epoch: moved.result.snapshot.epoch, protocol: 'retained', update: type(fresh, ' NEW ') }), ticket = await pair.room.freeze(accepted), operation = uuid(), result = await pair.second.rollback(ticket, operation, moved.operation, restore, policy());
  expect(result.snapshot.protocol).toBe('legacy'); expect(result.snapshot.revision).toBe(3); expect(result.archive.source.checkpoint).toEqual(accepted.checkpoint); expect(await model(result.archive.source.checkpoint, pair)).toEqual(fresh.editor.getJSON()); expect(await model(result.snapshot.checkpoint, pair)).toEqual(restore === 'source-branch' ? pair.editor.getJSON() : await model(pair.checkpoint, pair));
  for (const [epoch, protocol] of [[pair.initial.epoch, 'legacy'], [accepted.epoch, 'retained']] as const) await expect(pair.room.write({ epoch, protocol, update: pair.checkpoint.update })).rejects.toMatchObject({ code: 'stale-epoch' });
  const retained = new CoordinatedRetainedRoom(pair.b, key, pair.schema, version), getter = vi.fn(() => accepted.checkpoint.update); await expect(retained.write({ epoch: accepted.epoch, get update() { return getter(); } })).rejects.toMatchObject({ code: 'stale-epoch' }); expect(getter).not.toHaveBeenCalled();
  expect(await pair.handoff.rollback(ticket, operation, moved.operation, restore, policy())).toMatchObject({ replayed: true, current: true });
});

it('can undo a cross-format rollback without discarding newer legacy edits', async () => {
  const pair = await fixture(), moved = await migrate(pair), fresh = await open(moved.result.snapshot.checkpoint, pair), accepted = await pair.room.write({ epoch: moved.result.snapshot.epoch, protocol: 'retained', update: type(fresh, 'NEW') }), ticket = await pair.room.freeze(accepted);
  const rolled = await pair.handoff.rollback(ticket, uuid(), moved.operation, 'frozen-source', policy()), old = await open(rolled.snapshot.checkpoint, pair, 'Old-peer'), oldAccepted = await pair.room.write({ epoch: rolled.snapshot.epoch, protocol: 'legacy', update: type(old, 'LATER') }), nextTicket = await pair.room.freeze(oldAccepted);
  const undone = await pair.handoff.rollback(nextTicket, uuid(), rolled.archive.id, 'frozen-source', policy()); expect(undone.snapshot.protocol).toBe('retained'); expect(await model(undone.snapshot.checkpoint, pair)).toEqual(fresh.editor.getJSON()); expect(await model(undone.archive.source.checkpoint, pair)).toEqual(old.editor.getJSON());
});

it('fences branch changes after rollback validation and preserves the frozen current room on refusal', async () => {
  const pair = await fixture(), moved = await migrate(pair), ticket = await pair.room.freeze(moved.result.snapshot), held = gate(pair.a), operation = uuid(), service = new CrossFormatRoomHandoff(held.repository, key, pair.schema, version), pending = service.rollback(ticket, operation, moved.operation, 'source-branch', policy());
  await held.ready; await pair.second.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'LATE') }); const before = await pair.b.readDocument(key); held.release(); await expect(pending).rejects.toMatchObject({ code: 'revision-conflict' }); expect(await pair.a.readDocument(key)).toEqual(before); expect(await pair.a.readCrossArchive(key, operation)).toBeUndefined();
});

it('replays a lost acknowledgement after restart without rotating twice or overwriting later retained edits', async () => {
  const pair = await fixture(), moved = await migrate(pair), fresh = await open(moved.result.snapshot.checkpoint, pair), accepted = await pair.room.write({ epoch: moved.result.snapshot.epoch, protocol: 'retained', update: type(fresh, 'AFTER') }), repository = new SQLiteRetainedRoomRepository(pair.path); cleanup.push(() => repository.close());
  const restarted = new CrossFormatRoomHandoff(repository, key, pair.schema, version), replay = await restarted.migrateLegacy(moved.ticket, moved.operation, options(), policy()); expect(replay).toMatchObject({ replayed: true, current: true }); expect(replay.snapshot).toEqual(accepted);
  const ticket = await pair.room.freeze(accepted), rolled = await pair.handoff.rollback(ticket, uuid(), moved.operation, 'frozen-source', policy()), historical = await restarted.migrateLegacy(moved.ticket, moved.operation, options(), policy()); expect(historical).toMatchObject({ replayed: true, current: false }); expect(historical.snapshot).toEqual(rolled.snapshot);
});

it.each(['ticket', 'receipt', 'kind'] as const)('rejects operation UUID reuse with a different %s', async kind => {
  const pair = await fixture(), moved = await migrate(pair), before = await pair.room.snapshot(); const pending = kind === 'kind' ? pair.handoff.rollback(moved.ticket, moved.operation, uuid(), 'frozen-source', policy()) : pair.handoff.migrateLegacy(kind === 'ticket' ? { ...moved.ticket, id: uuid() } : moved.ticket, moved.operation, options(), kind === 'receipt' ? { ...policy(), externalReceipt: 'other' } : policy());
  await expect(pending).rejects.toMatchObject({ code: 'invalid-ticket' }); expect(await pair.room.snapshot()).toEqual(before);
});

it('does not allow operation UUID reuse between retained and cross-format archive APIs', async () => {
  const pair = await fixture(), moved = await migrate(pair), retainedRoom = new CoordinatedRetainedRoom(pair.a, key, pair.schema, version), retainedHandoff = new RetainedRoomHandoff(pair.a, key, pair.schema, version), ticket = await retainedRoom.freeze(await retainedRoom.snapshot());
  await expect(retainedHandoff.migrate(ticket, moved.operation, options(), policy())).rejects.toMatchObject({ code: 'invalid-ticket' });
  const retainedMove = await retainedHandoff.migrate(ticket, uuid(), options(), policy()), nextTicket = await pair.room.freeze(await pair.room.snapshot()), before = await pair.a.readDocument(key);
  await expect(pair.handoff.migrateLegacy(nextTicket, retainedMove.archive.id, options(), policy())).rejects.toMatchObject({ code: 'invalid-ticket' }); expect(await pair.a.readDocument(key)).toEqual(before);
  await expect(pair.handoff.rollback(nextTicket, uuid(), moved.operation, 'frozen-source', policy())).rejects.toMatchObject({ code: 'invalid-ticket' });
});

it.each(['source_wire', 'destination_wire', 'branch_wire'] as const)('refuses corrupt archived %s before changing any authoritative or branch bytes', async field => {
  const pair = await fixture(), moved = await migrate(pair); if (field === 'branch_wire') await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'X') });
  const db = new DatabaseSync(pair.path); cleanup.push(() => db.close()); db.prepare(`UPDATE fountain_cross_format_archives_v1 SET ${field} = ? WHERE room_key = ? AND archive_id = ?`).run(new Uint8Array([255]), key, moved.operation);
  const before = await pair.a.readCrossArchive(key, moved.operation), current = await pair.room.snapshot(), getter = vi.fn(() => type(pair, 'Y'));
  await expect(pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, get update() { return getter(); } })).rejects.toThrow(); expect(getter).not.toHaveBeenCalled(); expect(await pair.b.readCrossArchive(key, moved.operation)).toEqual(before); expect(await pair.room.snapshot()).toEqual(current);
});

it('owns ticket, options and policy before the first storage await', async () => {
  const pair = await fixture(), ticket = { ...await pair.room.freeze(pair.initial) }, held = gate(pair.a, 'readCrossArchive'), service = new CrossFormatRoomHandoff(held.repository, key, pair.schema, version), settings = { ...options(), migrators: [] as any[] }, host = { ...policy() }, pending = service.migrateLegacy(ticket, uuid(), settings, host);
  await held.ready; ticket.revision = 99; settings.migrators.push({ name: 'bad' }); host.externalReceipt = 'changed'; held.release(); const result = await pending; expect(result.archive.source.revision).toBe(0); expect(result.archive.policy.externalReceipt).toBe(policy().externalReceipt);
});

it('recovers a persistent legacy freeze without unfreezing, rejects duplicate initialization, and can abort explicitly', async () => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), repository = new SQLiteRetainedRoomRepository(pair.path); cleanup.push(() => repository.close());
  const restarted = new CoordinatedDocumentRoom(repository, key, pair.schema, version); expect(await restarted.recoverFrozen(pair.initial)).toEqual(ticket); expect((await restarted.snapshot()).phase).toBe('frozen');
  await expect(restarted.initialize(pair.checkpoint)).rejects.toMatchObject({ code: 'revision-conflict' }); expect(await restarted.abort(ticket)).toEqual(pair.initial); await expect(pair.room.abort(ticket)).rejects.toMatchObject({ code: 'invalid-ticket' });
});

it('retains late retained-format edits after rollback and restores that branch while archiving newer legacy edits', async () => {
  const pair = await fixture(), moved = await migrate(pair), fresh = await open(moved.result.snapshot.checkpoint, pair), accepted = await pair.room.write({ epoch: moved.result.snapshot.epoch, protocol: 'retained', update: type(fresh, 'NEW') }), ticket = await pair.room.freeze(accepted);
  const rolled = await pair.handoff.rollback(ticket, uuid(), moved.operation, 'frozen-source', policy());
  const request = { archiveId: rolled.archive.id, sourceEpoch: accepted.epoch, update: type(fresh, 'LATE-NEW') };
  const branch = await pair.handoff.retainLateUpdate(request);
  expect(branch.branch.manifest.format).toBe('fountain-retained-checkpoint/1');
  expect(await pair.second.retainLateUpdate(request)).toEqual(branch);
  const old = await open(rolled.snapshot.checkpoint, pair, 'Old-peer'), oldAccepted = await pair.room.write({ epoch: rolled.snapshot.epoch, protocol: 'legacy', update: type(old, 'AFTER-ROLLBACK') }), nextTicket = await pair.room.freeze(oldAccepted), restored = await pair.second.rollback(nextTicket, uuid(), rolled.archive.id, 'source-branch', policy());
  expect(restored.snapshot.protocol).toBe('retained'); expect(await model(restored.snapshot.checkpoint, pair)).toEqual(fresh.editor.getJSON()); expect(await model(restored.archive.source.checkpoint, pair)).toEqual(old.editor.getJSON()); expect((await pair.b.readCrossArchive(key, rolled.archive.id))!.source.checkpoint).toEqual(accepted.checkpoint);
});

it('requires explicit host coordination policy before any format change', async () => {
  const pair = await fixture(), ticket = await pair.room.freeze(pair.initial), before = await pair.a.readDocument(key), operation = uuid();
  await expect(pair.handoff.migrateLegacy(ticket, operation, options(), { ...policy(), externalReceipt: '' })).rejects.toThrow('explicit'); expect(await pair.b.readDocument(key)).toEqual(before); expect(await pair.a.readCrossArchive(key, operation)).toBeUndefined();
});

it('carries actual granular widget state through migration, retained edits and cross-format rollback', async () => {
  const pair = await fixture(), widget = defineExtension({ name: 'cross-widget', nodes: { panel: { group: 'block', atom: true } } }), definition = defineStructuredAttribute({ nodeType: 'panel', attribute: 'config', root: 'object' }), structured = { definitions: [definition] }, projection = { structuredAttributes: structured }, document = new Y.Doc();
  const kit = composeExtensions([CoreExtension, MathExtension, widget, createYjsCollaborationExtension({ document, structuredAttributes: structured, user: { id: 'Widget-author', name: 'Widget author', color: '#7048e8' } })]), editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { ...content, content: [...content.content, { type: 'panel', attrs: { nodeId: 'panel-1', config: { columns: 2, compact: false } } }] } }); cleanup.push(() => { editor.destroy(); document.destroy(); });
  expect(setStructuredAttribute(editor, [5], definition, ['columns'], 7)).toBe(true);
  const room = new CoordinatedDocumentRoom(pair.a, 'widget-room', editor.state.schema, version, projection), handoff = new CrossFormatRoomHandoff(pair.b, 'widget-room', editor.state.schema, version, projection), initial = await room.initialize(await captureLegacyCheckpoint(document, editor.state.schema, version, projection)), ticket = await room.freeze(initial), moved = await handoff.migrateLegacy(ticket, uuid(), optionsWithWidget(), policy());
  function optionsWithWidget(): RetainedMigrationOptions { return { ...options(), migrators: [retainedStructuredRootMigrator(structured)] }; }
  const restored = await restoreRetainedCheckpoint(moved.snapshot.checkpoint as RetainedCheckpoint, editor.state.schema, version), nextKit = composeExtensions([CoreExtension, MathExtension, widget, createRetainedYjsCollaborationExtension({ document: restored.document, structuredAttributes: structured, user: { id: 'Retained-author', name: 'Retained author', color: '#7048e8' } })]), next = createEditor({ schema: nextKit.schema, plugins: nextKit.plugins, content: editor.getJSON() }); cleanup.push(() => { next.destroy(); restored.document.destroy(); });
  expect((next.state.doc.child(5).attrs.config as any).columns).toBe(7); expect(setStructuredAttribute(next, [5], definition, ['columns'], 9)).toBe(true); const accepted = await room.write({ epoch: moved.snapshot.epoch, protocol: 'retained', update: Y.encodeStateAsUpdate(restored.document) }), back = await handoff.rollback(await room.freeze(accepted), uuid(), moved.archive.id, 'frozen-source', policy());
  const old = await restoreLegacyCheckpoint(back.snapshot.checkpoint as LegacyCheckpoint, editor.state.schema, version, projection), archived = await restoreRetainedCheckpoint(back.archive.source.checkpoint as RetainedCheckpoint, editor.state.schema, version);
  try { expect((old.baseDocument.child(5).attrs.config as any).columns).toBe(7); expect((archived.baseDocument.child(5).attrs.config as any).columns).toBe(9); } finally { old.document.destroy(); archived.document.destroy(); }
});

it('retains exact raw legacy operations even when concurrent old-format wrapping can hide their intent', async () => {
  const pair = await fixture(), offline = await open(pair.checkpoint, pair), update = type(offline, 'OFFLINE');
  pair.editor.dispatch(pair.editor.createTransaction().setSelection(Selection.cursor([0, 0], 2))); expect(toggleQuote(pair.editor)).toBe(true); await pair.room.write({ epoch: pair.initial.epoch, protocol: 'legacy', update: Y.encodeStateAsUpdate(pair.document) });
  const moved = await migrate(pair), saved = await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update }), batch = await pair.second.retiredBatch(moved.operation, saved.branchRevision);
  expect(batch.update).toEqual(update); batch.update.fill(0); expect((await pair.second.retiredBatch(moved.operation, saved.branchRevision)).update).toEqual(update);
  const isolated = new Y.Doc(); isolated.getXmlFragment('fountain'); Y.applyUpdate(isolated, batch.update);
  try { const checkpoint = await captureLegacyCheckpoint(isolated, pair.schema, version); expect(await model(checkpoint, pair)).toEqual(offline.editor.getJSON()); } finally { isolated.destroy(); }
  expect((await pair.room.snapshot()).checkpoint).toEqual(moved.result.snapshot.checkpoint);
  const usage = pair.b.readStorageUsage(key)!;
  expect(usage).toMatchObject({ archiveCount: 1, draftCount: 0, batchCount: 1, batchBytes: update.length });
  expect(usage.archiveBytes).toBeGreaterThan(0);
  expect(usage.recoveryBytes).toBe(usage.archiveBytes + update.length);
});

it('commits neither a branch replacement nor a receipt if raw batch insertion fails', async () => {
  const pair = await fixture(), moved = await migrate(pair), before = await pair.a.readCrossArchive(key, moved.operation), db = new DatabaseSync(pair.path); cleanup.push(() => db.close());
  db.exec("CREATE TRIGGER fail_batch BEFORE INSERT ON fountain_cross_format_batches_v1 BEGIN SELECT RAISE(ABORT, 'injected raw batch failure'); END");
  const update = type(pair, 'LATE'); await expect(pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update })).rejects.toThrow('injected raw batch failure'); expect(await pair.b.readCrossArchive(key, moved.operation)).toEqual(before); expect(await pair.b.readCrossBatch(key, moved.operation, 1)).toBeUndefined();
  db.exec('DROP TRIGGER fail_batch'); await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update }); expect((await pair.second.retiredBatch(moved.operation, 1)).update).toEqual(update);
});

it('refuses an over-capacity migration without changing the frozen row or reserving its operation', async () => {
  const pair = await fixture();
  const limited = new SQLiteRetainedRoomRepository(pair.path, Date.now, { maxRecoveryBytesPerRoom: 0 });
  cleanup.push(() => limited.close());
  const handoff = new CrossFormatRoomHandoff(limited, key, pair.schema, version);
  const ticket = await pair.room.freeze(pair.initial);
  const before = await pair.a.readDocument(key);
  const operation = uuid();

  await expect(handoff.migrateLegacy(ticket, operation, options(), policy())).rejects.toMatchObject({ code: 'recovery-capacity' });
  expect(await pair.b.readDocument(key)).toEqual(before);
  expect(await pair.b.readCrossArchive(key, operation)).toBeUndefined();
  expect(limited.readStorageUsage(key)?.recoveryBytes).toBe(0);

  const retry = await pair.second.migrateLegacy(ticket, operation, options(), policy());
  expect(retry.replayed).toBe(false);
  expect(retry.snapshot.protocol).toBe('retained');
});

it('enforces the canonical live limit on provisioning and a growing cross-format replacement', async () => {
  const pair = await fixture(true);
  const limit = pair.initial.checkpoint.manifest.bytes;
  const capped = new SQLiteRetainedRoomRepository(pair.path, Date.now, { maxLiveCheckpointBytesPerRoom: limit, compressLiveCheckpoints: true });
  cleanup.push(() => capped.close());
  const room = new CoordinatedDocumentRoom(capped, key, pair.schema, version);
  const handoff = new CrossFormatRoomHandoff(capped, key, pair.schema, version);
  const checked = await handoff.preflightLegacy(pair.initial, options());
  expect(checked.report.destinationBytes).toBeGreaterThan(limit);
  const ticket = await room.freeze(checked);
  const operation = uuid();
  await expect(handoff.migrateLegacy(ticket, operation, options(), policy())).rejects.toMatchObject({ code: 'live-checkpoint-capacity' });
  expect(await room.snapshot()).toEqual({ ...pair.initial, phase: 'frozen' });
  expect(await pair.b.readCrossArchive(key, operation)).toBeUndefined();

  const moved = await pair.second.migrateLegacy(ticket, operation, options(), policy());
  const freshKey = 'new:room-over-capacity';
  const fresh = new CoordinatedDocumentRoom(capped, freshKey, pair.schema, version);
  await expect(fresh.initialize(moved.snapshot.checkpoint)).rejects.toMatchObject({ code: 'live-checkpoint-capacity' });
  expect(capped.readLiveCheckpointCapacity(freshKey)).toBeUndefined();
});

it('retains exact batch replays at capacity and rolls back a distinct batch and its branch together', async () => {
  const pair = await fixture();
  const peer = await open(pair.checkpoint, pair);
  const moved = await migrate(pair);
  const first = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'FIRST') };
  const accepted = await pair.handoff.retainLateUpdate(first);
  const usage = pair.a.readStorageUsage(key)!;
  const limited = new SQLiteRetainedRoomRepository(pair.path, Date.now, { maxRecoveryBytesPerRoom: usage.recoveryBytes });
  cleanup.push(() => limited.close());
  const handoff = new CrossFormatRoomHandoff(limited, key, pair.schema, version);
  const second = { ...first, update: type(peer, 'SECOND') };

  expect(await handoff.retainLateUpdate(first)).toEqual(accepted);
  await expect(handoff.retainLateUpdate(second)).rejects.toMatchObject({ code: 'recovery-capacity' });
  expect(limited.readStorageUsage(key)).toEqual(usage);
  expect(await pair.b.readCrossArchive(key, moved.operation)).toEqual(accepted);
  expect(await pair.b.readCrossBatch(key, moved.operation, 2)).toBeUndefined();
  expect((await handoff.retiredBatch(moved.operation, 1)).update).toEqual(first.update);
  expect(await pair.room.snapshot()).toEqual(moved.result.snapshot);
});

it('acknowledges an exact retired batch retry after a later distinct batch without appending again', async () => {
  const pair = await fixture(), peer = await open(pair.checkpoint, pair), moved = await migrate(pair);
  const request = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'FIRST') };
  await pair.handoff.retainLateUpdate(request);
  const newer = await pair.second.retainLateUpdate({ ...request, update: type(peer, 'SECOND') });
  const retry = await pair.handoff.retainLateUpdate(request);
  expect(retry).toEqual(newer);
  expect((await pair.second.retiredBatch(moved.operation, 1)).update).toEqual(request.update);
  expect(await pair.a.readCrossBatch(key, moved.operation, 3)).toBeUndefined();
  expect(await pair.room.snapshot()).toEqual(moved.result.snapshot);
});

it('acknowledges two racing submissions of the same retired batch with one stored revision', async () => {
  const pair = await fixture(), moved = await migrate(pair), held = gate(pair.a, 'compareCrossBranch');
  const service = new CrossFormatRoomHandoff(held.repository, key, pair.schema, version);
  const request = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'SAME') };
  const pending = service.retainLateUpdate(request);
  await held.ready;
  let saved;
  try { saved = await pair.second.retainLateUpdate(request); }
  finally { held.release(); }
  await expect(pending).resolves.toEqual(saved);
  expect(saved.branchRevision).toBe(1);
  expect(await pair.a.readCrossBatch(key, moved.operation, 2)).toBeUndefined();
});

it('opens older archives with duplicate batch rows and preserves their historical revisions', async () => {
  const pair = await fixture(), moved = await migrate(pair);
  const request = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'OLD BATCH') };
  await pair.handoff.retainLateUpdate(request);
  const db = new DatabaseSync(pair.path);
  cleanup.push(() => db.close());
  db.exec('DROP INDEX fountain_cross_format_batch_digest_v1');
  db.prepare(`INSERT INTO fountain_cross_format_batches_v1 (room_key, archive_id, revision, source_epoch, sha256, wire)
    SELECT room_key, archive_id, 2, source_epoch, sha256, wire FROM fountain_cross_format_batches_v1
    WHERE room_key = ? AND archive_id = ? AND revision = 1`).run(key, moved.operation);
  db.prepare('UPDATE fountain_cross_format_archives_v1 SET branch_revision = 2, generation = ? WHERE room_key = ? AND archive_id = ?')
    .run(uuid(), key, moved.operation);
  const reopened = new SQLiteRetainedRoomRepository(pair.path);
  cleanup.push(() => reopened.close());
  const service = new CrossFormatRoomHandoff(reopened, key, pair.schema, version);
  expect((await service.retiredBatch(moved.operation, 2)).update).toEqual(request.update);
  expect((await service.retainLateUpdate(request)).branchRevision).toBe(2);
  expect(await reopened.readCrossBatch(key, moved.operation, 3)).toBeUndefined();
});

it('reopens the previous SQLite schema and mixes compressed batches with exact older raw batches', async () => {
  const pair = await fixture();
  const offline = await open(pair.checkpoint, pair);
  const moved = await migrate(pair);
  const first = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'OLDER RAW') };
  await pair.handoff.retainLateUpdate(first);
  const db = new DatabaseSync(pair.path);
  cleanup.push(() => db.close());
  db.exec('ALTER TABLE fountain_cross_format_batches_v1 DROP COLUMN raw_bytes');

  const compressed = new SQLiteRetainedRoomRepository(pair.path, Date.now, { compressRecoveryBatches: true });
  cleanup.push(() => compressed.close());
  const writer = new CrossFormatRoomHandoff(compressed, key, pair.schema, version);
  const second = { ...first, update: type(offline, 'Offline technical observation. '.repeat(512)) };
  const accepted = await writer.retainLateUpdate(second);
  const rows = db.prepare('SELECT raw_bytes, length(wire) AS stored FROM fountain_cross_format_batches_v1 WHERE room_key = ? ORDER BY revision').all(key);
  expect(rows[0]).toMatchObject({ raw_bytes: null, stored: first.update.length });
  expect(rows[1]).toMatchObject({ raw_bytes: second.update.length });
  expect(Number(rows[1]!.stored)).toBeLessThan(second.update.length / 2);
  expect(compressed.readStorageUsage(key)?.batchBytes).toBe(first.update.length + Number(rows[1]!.stored));

  const reopened = new SQLiteRetainedRoomRepository(pair.path);
  cleanup.push(() => reopened.close());
  const reader = new CrossFormatRoomHandoff(reopened, key, pair.schema, version);
  expect((await reader.retiredBatch(moved.operation, 1)).update).toEqual(first.update);
  expect((await reader.retiredBatch(moved.operation, 2)).update).toEqual(second.update);
  expect(await reader.retainLateUpdate(second)).toEqual(accepted);
  expect(await reopened.readCrossBatch(key, moved.operation, 3)).toBeUndefined();
  expect(await pair.room.snapshot()).toEqual(moved.result.snapshot);

  db.prepare('UPDATE fountain_cross_format_batches_v1 SET raw_bytes = ? WHERE room_key = ? AND revision = 2').run(second.update.length - 1, key);
  await expect(reader.retiredBatch(moved.operation, 2)).rejects.toMatchObject({ code: 'ERR_BUFFER_TOO_LARGE' });
  expect((await reader.retiredBatch(moved.operation, 1)).update).toEqual(first.update);
  expect(await reopened.readCrossArchive(key, moved.operation)).toEqual(accepted);
});

it('detects raw batch corruption independently of the merged recovery checkpoint', async () => {
  const pair = await fixture(), moved = await migrate(pair);
  const request = { archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update: type(pair, 'LATE') };
  const saved = await pair.handoff.retainLateUpdate(request);
  const db = new DatabaseSync(pair.path); cleanup.push(() => db.close()); db.prepare('UPDATE fountain_cross_format_batches_v1 SET wire = ? WHERE room_key = ? AND archive_id = ? AND revision = 1').run(new Uint8Array([255]), key, moved.operation);
  await expect(pair.handoff.retiredBatch(moved.operation, 1)).rejects.toThrow('checksum'); await expect(pair.handoff.retiredBatch(moved.operation, 2)).rejects.toThrow('Missing'); expect((await pair.room.snapshot()).protocol).toBe('retained');
  await expect(pair.second.retainLateUpdate(request)).rejects.toThrow('checksum');
  expect(await pair.a.readCrossArchive(key, moved.operation)).toEqual(saved);
});

it('can recover exact operations even if the independently merged branch checkpoint is corrupt', async () => {
  const pair = await fixture(), moved = await migrate(pair), update = type(pair, 'RECOVER'); await pair.handoff.retainLateUpdate({ archiveId: moved.operation, sourceEpoch: pair.initial.epoch, update });
  const db = new DatabaseSync(pair.path); cleanup.push(() => db.close()); db.prepare('UPDATE fountain_cross_format_archives_v1 SET branch_wire = ? WHERE room_key = ? AND archive_id = ?').run(new Uint8Array([255]), key, moved.operation);
  await expect(pair.handoff.retiredEpoch(pair.initial.epoch)).rejects.toThrow(); expect((await pair.second.retiredBatch(moved.operation, 1)).update).toEqual(update);
});
