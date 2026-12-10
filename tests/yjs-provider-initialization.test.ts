// @vitest-environment node

import { afterEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CoreExtension, canRedoCollaboration, canUndoCollaboration, composeExtensions, connectCollaboration,
  createEditor, disconnectCollaboration, getCollaborationState, insertText, reconnectCollaboration,
  redoCollaboration, undoCollaboration, type NodeJSON } from '../src';
import { createYjsCollaborationExtension, type YjsProvider } from '../src/yjs';
import { createYjsCollaborationExtension as legacy } from '../src/yjs/legacy';
import { createRetainedYjsCollaborationExtension } from '../src/yjs/retained-adapter';
import { captureRetainedCheckpoint } from '../src/yjs/retained-checkpoint';

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
const user = { id: 'author', name: 'Author', color: '#7048e8' };
const content = (text: string): NodeJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
function doc() { const value = new Y.Doc(); cleanup.push(() => value.destroy()); return value; }
function editor(document: Y.Doc, text: string, factory = createYjsCollaborationExtension,
  extra: Partial<Parameters<typeof createYjsCollaborationExtension>[0]> = {}) {
  const kit = composeExtensions([CoreExtension, factory({ ...extra, document, user })]);
  const value = createEditor({ schema: kit.schema, plugins: kit.plugins, content: content(text) });
  cleanup.push(() => value.destroy());
  return value;
}

it.each([
  { name: 'default', factory: createYjsCollaborationExtension, autoConnect: true },
  { name: 'default', factory: createYjsCollaborationExtension, autoConnect: false },
  { name: 'experimental', factory: createRetainedYjsCollaborationExtension, autoConnect: true },
  { name: 'experimental', factory: createRetainedYjsCollaborationExtension, autoConnect: false },
])('$name never seeds a fresh provider client into an existing legacy remote (autoConnect=$autoConnect)', ({ factory, autoConnect }) => {
  const remote = doc(), saved = editor(remote, 'Stored legacy document', legacy);
  const local = doc(), remoteBytes = Y.encodeStateAsUpdate(remote), localBytes = Y.encodeStateAsUpdate(local);
  // Some provider implementations subscribe before connect. Even a locally
  // generated seed must be absent, not merely withheld by provider.connect().
  const eagerForward = vi.fn((update: Uint8Array) => Y.applyUpdate(remote, update, 'eager-provider'));
  local.on('update', eagerForward);
  const provider = { connect: vi.fn(() => {
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(local), 'provider');
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote), 'provider');
  }), disconnect: vi.fn() };
  const opened = editor(local, 'Private draft', factory, { provider, autoConnect });
  if (!autoConnect) {
    expect(getCollaborationState(opened)?.status).toBe('disconnected');
    expect(reconnectCollaboration(opened)).toBe(false);
  }
  expect(getCollaborationState(opened)?.status).toBe('error');
  expect(getCollaborationState(opened)?.error?.message).toContain('before admission');
  expect(opened.getText()).toBe('Private draft');
  expect(insertText(opened, 'Unsent ')).toBe(true);
  const privateDraft = opened.getJSON();
  expect(reconnectCollaboration(opened)).toBe(false);
  expect(getCollaborationState(opened)?.status).toBe('error');
  expect(opened.getJSON()).toEqual(privateDraft);
  expect(undoCollaboration(opened)).toBe(false);
  expect(provider.connect).not.toHaveBeenCalled();
  expect(eagerForward).not.toHaveBeenCalled();
  expect(Y.encodeStateAsUpdate(local)).toEqual(localBytes);
  expect(Y.encodeStateAsUpdate(remote)).toEqual(remoteBytes);
  expect(getCollaborationState(saved)?.status).toBe('connected');
  expect(saved.getText()).toBe('Stored legacy document');
});

it('starts a fresh provider client only after its retained checkpoint has been admitted', async () => {
  const remote = doc(), source = editor(remote, 'Authoritative retained document');
  const checkpoint = await captureRetainedCheckpoint(remote, source.state.schema, 'provider-init-v1');
  const local = doc(), before = Y.encodeStateAsUpdate(local);
  let allow!: () => void;
  const waiting = new Promise<void>(resolve => { allow = resolve; });
  const provider = { connect: vi.fn(() => {
    expect(local.getXmlFragment('fountain').length).toBe(1);
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(local), 'provider');
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote), 'provider');
  }) };
  const opened = editor(local, 'Local template', createYjsCollaborationExtension, {
    provider, admission: { schemaVersion: 'provider-init-v1', load: async () => { await waiting; return checkpoint; } },
  });
  expect(getCollaborationState(opened)?.status).toBe('connecting');
  expect(Y.encodeStateAsUpdate(local)).toEqual(before);
  expect(provider.connect).not.toHaveBeenCalled();
  allow();
  await vi.waitFor(() => expect(getCollaborationState(opened)?.status).toBe('connected'));
  expect(provider.connect).toHaveBeenCalledOnce();
  expect(opened.getJSON()).toEqual(source.getJSON());
  expect(remote.getXmlFragment('fountain').length).toBe(1);
});

it('keeps host-managed initialized retained rooms usable with a disconnected provider', () => {
  const remote = doc(), source = editor(remote, 'Already prepared room'), local = doc();
  Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
  const provider = { connect: vi.fn() };
  const opened = editor(local, 'Unused template', createYjsCollaborationExtension, { provider });
  expect(getCollaborationState(opened)?.status).toBe('connected');
  expect(provider.connect).toHaveBeenCalledOnce();
  expect(opened.getJSON()).toEqual(source.getJSON());
});

const providerAdapters = [
  { name: 'retained', factory: createYjsCollaborationExtension },
  { name: 'legacy', factory: legacy },
];
type ProviderListener = Parameters<NonNullable<YjsProvider['on']>>[1];

it.each(providerAdapters.flatMap(adapter => [false, true].map(asyncConnect => ({ ...adapter, asyncConnect }))))(
  '$name honors a provider handshake after connect returns (async=$asyncConnect)', async ({ factory, asyncConnect }) => {
    const remote = doc(), local = doc();
    editor(remote, 'Shared notes', factory);
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    let receiveStatus!: ProviderListener;
    const complete = Promise.resolve();
    const provider: YjsProvider = {
      on(_event, listener) { receiveStatus = listener; },
      connect() {
        receiveStatus({ status: 'connecting' });
        if (asyncConnect) return complete;
      },
    };
    const opened = editor(local, 'Unused template', factory, { provider });
    if (asyncConnect) await complete;
    expect(getCollaborationState(opened)?.status).toBe('connecting');
    receiveStatus('connected');
    expect(getCollaborationState(opened)?.status).toBe('connected');
  },
);

it.each(providerAdapters)('$name keeps transport status during offline undo and replay', ({ factory }) => {
  const remote = doc(), peer = editor(remote, 'Shared notes', factory), local = doc();
  Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
  let receiveStatus!: ProviderListener;
  const provider: YjsProvider = { on(_event, listener) { receiveStatus = listener; } };
  const opened = editor(local, 'Unused template', factory, { provider });
  receiveStatus('disconnected');
  expect(insertText(opened, 'Local ')).toBe(true);
  expect(undoCollaboration(opened)).toBe(true);
  expect(opened.getText()).toBe('Shared notes');
  expect(getCollaborationState(opened)?.status).toBe('disconnected');
  expect(redoCollaboration(opened)).toBe(true);
  expect(getCollaborationState(opened)?.status).toBe('disconnected');
  expect(peer.getText()).toBe('Shared notes');

  expect(insertText(peer, 'Remote ')).toBe(true);
  receiveStatus({ status: 'reconnecting' });
  Y.applyUpdate(local, Y.encodeStateAsUpdate(remote, Y.encodeStateVector(local)));
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(local, Y.encodeStateVector(remote)));
  expect(getCollaborationState(opened)?.status).toBe('reconnecting');
  expect(opened.getText()).toContain('Local ');
  expect(opened.getText()).toContain('Remote ');
  expect(opened.getJSON()).toEqual(peer.getJSON());
  receiveStatus('connected');
  expect(getCollaborationState(opened)?.status).toBe('connected');
  expect(undoCollaboration(opened)).toBe(true);
  expect(opened.getText()).toBe('Remote Shared notes');
});

it.each(['Local draft', 'Stored room'])('cancels a retained provider from connecting with "%s" open', (draft) => {
  const remote = doc();
  editor(remote, 'Stored room');
  const local = doc();
  Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
  const provider = { connect: vi.fn(), disconnect: vi.fn(), on: vi.fn(), off: vi.fn() };
  const opened = editor(local, draft, createYjsCollaborationExtension, { provider, autoConnect: false });
  const unsubscribe = opened.subscribe(() => {
    if (getCollaborationState(opened)?.status !== 'connecting') return;
    unsubscribe();
    expect(disconnectCollaboration(opened)).toBe(true);
  });

  expect(connectCollaboration(opened)).toBe(true);
  expect(getCollaborationState(opened)?.status).toBe('disconnected');
  expect(opened.getText()).toBe(draft);
  expect(provider.connect).not.toHaveBeenCalled();
  expect(provider.on).not.toHaveBeenCalled();

  expect(connectCollaboration(opened)).toBe(true);
  expect(getCollaborationState(opened)?.status).toBe('connected');
  expect(opened.getText()).toBe('Stored room');
  expect(provider.connect).toHaveBeenCalledOnce();
});

it.each(['previous', 'current'] as const)('keeps a detached draft until the host chooses the %s room state', (resolution) => {
  const shared = doc(), peer = editor(shared, 'Shared notes');
  const local = doc();
  Y.applyUpdate(local, Y.encodeStateAsUpdate(shared));
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  const opened = editor(local, 'Unused template', createYjsCollaborationExtension, { provider });
  const baseline = opened.state.doc;

  expect(disconnectCollaboration(opened)).toBe(true);
  expect(insertText(opened, 'Private ')).toBe(true);
  const draft = opened.getJSON();
  expect(insertText(peer, 'Peer ')).toBe(true);
  Y.applyUpdate(local, Y.encodeStateAsUpdate(shared));
  const before = Y.encodeStateAsUpdate(local);

  for (let attempt = 0; attempt < 2; attempt++) {
    expect(reconnectCollaboration(opened)).toBe(false);
    expect(getCollaborationState(opened)).toMatchObject({ status: 'error', error: { recoverable: true } });
    expect(getCollaborationState(opened)?.error?.message).toContain('local draft');
    expect(opened.getJSON()).toEqual(draft);
    expect(Y.encodeStateAsUpdate(local)).toEqual(before);
    expect(provider.connect).toHaveBeenCalledOnce();
  }

  const choice = resolution === 'previous' ? baseline : opened.state.schema.nodeFromJSON(peer.getJSON());
  expect(opened.dispatch(opened.createTransaction().replaceDocument(choice))).toBe(true);
  expect(reconnectCollaboration(opened)).toBe(true);
  expect(getCollaborationState(opened)?.status).toBe('connected');
  expect(opened.getJSON()).toEqual(peer.getJSON());
  expect(provider.connect).toHaveBeenCalledTimes(2);
  expect(Y.encodeStateAsUpdate(local)).toEqual(before);
});

it.each(['undo', 'redo'] as const)('suspends shared %s while detached and restores it after reconnect', (direction) => {
  const document = doc(), opened = editor(document, 'Shared notes');
  expect(insertText(opened, 'Authored ')).toBe(true);
  const canAct = direction === 'undo' ? canUndoCollaboration : canRedoCollaboration;
  const act = direction === 'undo' ? undoCollaboration : redoCollaboration;
  if (direction === 'redo') expect(undoCollaboration(opened)).toBe(true);
  expect(canAct(opened)).toBe(true);
  const visible = opened.getJSON(), bytes = Y.encodeStateAsUpdate(document);

  expect(disconnectCollaboration(opened)).toBe(true);
  expect(canAct(opened)).toBe(false);
  expect(act(opened)).toBe(false);
  expect(opened.getJSON()).toEqual(visible);
  expect(Y.encodeStateAsUpdate(document)).toEqual(bytes);

  expect(reconnectCollaboration(opened)).toBe(true);
  expect(canAct(opened)).toBe(true);
  expect(act(opened)).toBe(true);
  expect(opened.getText()).toBe(direction === 'undo' ? 'Shared notes' : 'Authored Shared notes');
});

it('honors a host cancellation during the legacy adapter initial sync', () => {
  const remote = doc();
  editor(remote, 'Saved legacy room', legacy);
  const local = doc();
  Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  const opened = editor(local, 'Private draft', legacy, { provider, autoConnect: false });
  const unsubscribe = opened.subscribe(state => {
    if (state.doc.child(0).textContent !== 'Saved legacy room') return;
    unsubscribe();
    expect(disconnectCollaboration(opened)).toBe(true);
  });
  expect(reconnectCollaboration(opened)).toBe(true);
  expect(getCollaborationState(opened)?.status).toBe('disconnected');
  expect(provider.connect).not.toHaveBeenCalled();
  expect(provider.disconnect).not.toHaveBeenCalled();
});
