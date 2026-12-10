import { createEditor, StarterKit } from 'fountainjs-editor';
import { EditorState, Schema } from 'fountainjs-editor/core';
import { createSharedWhiteboardSchema, createWhiteboard, exportWhiteboardJSON } from 'fountainjs-editor/whiteboard';
import { openYjsRoom, type DocumentRoomAdmission, type DocumentRoomSnapshot } from 'fountainjs-editor/yjs/room';
import { decodeBase64, encodeBase64 } from '../../../src/core/base64';
import { createRetainedHttpProvider } from '../../backends/retained-http-provider';
import type { RetainedDeltaBasis, RetainedHttpReceipt, RetainedHttpReceiptJSON, RetainedHttpSnapshotJSON } from '../../backends/retained-http-delta';
import { boardRoomKey, boardSchemaVersion, checklistRoomKey, checklistSchemaVersion, type BoardUser } from '../../backends/whiteboard-room-sample';
import { openRoomRecovery } from './whiteboard-room-recovery';

interface Access { admission: DocumentRoomAdmission; user: BoardUser; editable: boolean }
type RecoveryStore = Awaited<ReturnType<typeof openRoomRecovery>>;
function decodeSnapshot({ checkpoint, ...snapshot }: RetainedHttpSnapshotJSON): DocumentRoomSnapshot {
  const update = typeof checkpoint?.update === 'string' ? decodeBase64(checkpoint.update) : undefined;
  const manifest = checkpoint?.manifest;
  if (!update || manifest?.format !== 'fountain-retained-checkpoint/1') throw new Error('The room sent an invalid checkpoint.');
  return { ...snapshot, checkpoint: { manifest, update } };
}

function decodeReceipt(receipt: RetainedHttpReceiptJSON): RetainedHttpReceipt {
  if (!('delta' in receipt)) return decodeSnapshot(receipt);
  // Let the provider handle an invalid delta with its one full-receipt fallback.
  const delta = typeof receipt.delta === 'string' ? decodeBase64(receipt.delta) : undefined;
  return { ...receipt, delta: delta ?? new Uint8Array() };
}

function encodeBasis({ updateSha256, vector }: RetainedDeltaBasis) {
  return { updateSha256, vector: encodeBase64(vector) };
}

async function recoveryStore(options: Parameters<typeof openRoomRecovery>[0]): Promise<RecoveryStore | undefined> {
  try { return await openRoomRecovery(options); }
  catch {
    options.signal?.throwIfAborted();
    options.onStatus('Local recovery storage is unavailable. Keep this tab open until the room saves your changes.');
    return undefined;
  }
}

async function joinRoom(options: {
  endpoint: string; token: string; schema: Schema; key: string; schemaVersion: string; signal?: AbortSignal;
}) {
  const { endpoint, token, schema, key, schemaVersion } = options;
  async function request<T>(route: string, payload: object, signal?: AbortSignal): Promise<T> {
    let response: Response;
    let value: T;
    try {
      response = await fetch(`${endpoint}/${route}`, {
        method: 'POST', signal, body: JSON.stringify(payload),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      value = await response.json() as T;
    } catch (error) {
      signal?.throwIfAborted();
      throw Object.assign(new Error('The local room server is unavailable.', { cause: error }), { code: 'network' });
    }
    if (!response.ok) {
      const { code, message } = value as { code: string; message: string };
      throw Object.assign(new Error(message), { code });
    }
    return value;
  }

  let access!: Access;
  let admitted!: DocumentRoomSnapshot;
  const room = await openYjsRoom({
    schema, schemaVersion, expected: { key, protocol: 'retained' }, signal: options.signal,
    async open(protocols, signal) {
      access = await request<Access>('open', { protocols }, signal);
      return access.admission;
    },
    async admit(lease, signal) {
      admitted = decodeSnapshot(await request<RetainedHttpSnapshotJSON>('admit', { lease }, signal));
      return admitted;
    },
  });
  function createProvider(hooks: Pick<Parameters<typeof createRetainedHttpProvider>[0], 'onStatus' | 'onSnapshot' | 'onSynchronized'>) {
    return createRetainedHttpProvider({
      ...hooks,
      document: room.document,
      bound: () => ({ lease: { ...room.lease, protocol: 'retained' }, snapshot: admitted, admittedSnapshot: admitted }),
      async poll(lease, signal, basis) {
        if (!basis) return decodeSnapshot(await request<RetainedHttpSnapshotJSON>('admit', { lease }, signal));
        const value = await request<RetainedHttpReceiptJSON | null>('poll', { lease, basis: encodeBasis(basis) }, signal);
        return value && decodeReceipt(value);
      },
      async write(lease, update, signal, basis) {
        return decodeReceipt(await request<RetainedHttpReceiptJSON>('write', {
          lease, update: encodeBase64(update), basis: encodeBasis(basis),
        }, signal));
      },
      merge: room.mergeRetainedCheckpoint,
    });
  }
  return { room, access, admitted, createProvider };
}

export async function openWhiteboardRoom(port: number, token: string,
  onStatus: (message: string, snapshot?: DocumentRoomSnapshot) => void,
  onRecoveryStatus: (message: string) => void) {
  const origin = `http://127.0.0.1:${port}`;
  const schema = createSharedWhiteboardSchema();
  const { room, access, admitted, createProvider } = await joinRoom({ endpoint: origin, token, schema,
    key: boardRoomKey, schemaVersion: boardSchemaVersion,
  });
  let snapshot = admitted;
  let recovery: ReturnType<RecoveryStore['attach']> | undefined;
  const stored = access.editable ? await recoveryStore({ room, schema, schemaVersion: boardSchemaVersion, admitted, authority: origin,
    author: access.user.id, onStatus: onRecoveryStatus, label: 'Board', exportModel: editor => exportWhiteboardJSON(editor.state.doc),
  }) : undefined;
  const provider = createProvider({
    onSnapshot: value => { snapshot = value; },
    onSynchronized: () => recovery?.acknowledge(),
    onStatus(state, error) {
      if (state === 'connected') onStatus(access.editable ? 'Connected to the local room.' : 'Connected to the local room. View only.', snapshot);
      else if (state === 'reconnecting') onStatus('Reconnecting. Local edits remain available.');
      else onStatus((error as Error).message);
    },
  });

  try {
    const editor = createWhiteboard({
      document: room.baseDocument, editable: access.editable,
      collaboration: { adapter: () => room.createAdapter({ user: access.user, provider, captureTimeout: 0 }) },
    });
    recovery = stored?.attach(editor);
    return { editor, user: access.user, preserved: stored?.preserved,
      dispose() { recovery?.close(); editor.destroy(); room.document.destroy(); },
    };
  } catch (error) {
    stored?.close();
    room.document.destroy();
    throw error;
  }
}

export async function openChecklistRoom(port: number, token: string, documentId: string, signal: AbortSignal,
  onStatus: (message: string) => void, onRecoveryStatus: (message: string) => void) {
  const origin = `http://127.0.0.1:${port}`;
  const schema = new Schema(StarterKit.schema);
  const { room, access, admitted, createProvider } = await joinRoom({
    endpoint: `${origin}/documents/${encodeURIComponent(documentId)}`, token, schema,
    key: checklistRoomKey, schemaVersion: checklistSchemaVersion, signal,
  });
  let stored: RecoveryStore | undefined;
  let recovery: ReturnType<RecoveryStore['attach']> | undefined;
  try {
    if (access.editable) stored = await recoveryStore({ room, schema, schemaVersion: checklistSchemaVersion, admitted,
      authority: origin, author: access.user.id, label: 'Document', exportModel: editor => editor.getJSON(), signal,
      onStatus: onRecoveryStatus,
    });
    signal.throwIfAborted();
    const provider = createProvider({
      onSynchronized: () => recovery?.acknowledge(),
      onStatus(state, error) {
        if (state === 'connected') onStatus(access.editable ? 'Document connected.' : 'Document connected. View only.');
        else if (state === 'reconnecting') onStatus('Document reconnecting.');
        else onStatus((error as Error).message);
      },
    });
    const collaboration = room.createExtension({ user: access.user, provider, captureTimeout: 0 });
    const editor = createEditor({ schema: StarterKit.schema, editable: access.editable, state: EditorState.create({
      schema, doc: room.baseDocument, plugins: [...StarterKit.plugins, ...(collaboration.plugins ?? [])],
    }) });
    recovery = stored?.attach(editor);
    return { editor, writable: access.editable, preserved: stored?.preserved,
      dispose() { recovery?.close(); editor.destroy(); room.document.destroy(); },
    };
  } catch (error) {
    stored?.close();
    room.document.destroy();
    throw error;
  }
}
