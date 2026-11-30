import { createSharedWhiteboardSchema, createWhiteboard } from 'fountainjs-editor/whiteboard';
import { openYjsRoom, type DocumentRoomAdmission, type DocumentRoomSnapshot, type RetainedCheckpoint } from 'fountainjs-editor/yjs/room';
import { decodeBase64, encodeBase64 } from '../../../src/core/base64';
import { createRetainedHttpProvider } from '../../backends/retained-http-provider';
import { boardRoomKey, boardSchemaVersion, type BoardUser } from '../../backends/whiteboard-room-sample';
import { openBoardRecovery } from './whiteboard-room-recovery';

interface Access { admission: DocumentRoomAdmission; user: BoardUser; editable: boolean }
type SnapshotWire = Omit<DocumentRoomSnapshot, 'checkpoint'> & {
  checkpoint: { manifest: RetainedCheckpoint['manifest']; update: string };
};

function decodeSnapshot({ checkpoint, ...snapshot }: SnapshotWire): DocumentRoomSnapshot {
  const update = typeof checkpoint.update === 'string' ? decodeBase64(checkpoint.update) : undefined;
  if (!update) throw new Error('The room sent an invalid checkpoint.');
  return { ...snapshot, checkpoint: { manifest: checkpoint.manifest, update } };
}

export async function openWhiteboardRoom(port: number, token: string,
  onStatus: (message: string, snapshot?: DocumentRoomSnapshot) => void,
  onRecoveryStatus: (message: string) => void) {
  const origin = `http://127.0.0.1:${port}`;
  async function request<T>(route: string, payload: object, signal?: AbortSignal): Promise<T> {
    let response: Response;
    let value: T;
    try {
      response = await fetch(`${origin}/${route}`, {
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

  const schema = createSharedWhiteboardSchema();
  let access!: Access;
  let admitted!: DocumentRoomSnapshot;
  const room = await openYjsRoom({
    schema, schemaVersion: boardSchemaVersion, expected: { key: boardRoomKey },
    async open(protocols, signal) {
      access = await request<Access>('open', { protocols }, signal);
      return access.admission;
    },
    async admit(lease, signal) {
      admitted = decodeSnapshot(await request<SnapshotWire>('admit', { lease }, signal));
      return admitted;
    },
  });
  const { lease } = room;
  if (lease.protocol !== 'retained') {
    room.document.destroy();
    throw new Error('The board requires a retained room.');
  }
  let snapshot = admitted;
  let recovery: ReturnType<Awaited<ReturnType<typeof openBoardRecovery>>['attach']> | undefined;
  const stored = access.editable ? await openBoardRecovery({ room, schema, admitted, authority: origin,
    author: access.user.id, onStatus: onRecoveryStatus,
  }).catch(() => {
    onRecoveryStatus('Local recovery storage is unavailable. Keep this tab open until the room saves your changes.');
    return undefined;
  }) : undefined;
  const provider = createRetainedHttpProvider({
    document: room.document,
    bound: () => ({ lease: { ...lease, protocol: 'retained' }, snapshot: admitted, admittedSnapshot: admitted }),
    async poll(lease, signal) {
      const value = await request<SnapshotWire | null>('poll', { lease }, signal);
      return value && decodeSnapshot(value);
    },
    async write(lease, update, signal) {
      return decodeSnapshot(await request<SnapshotWire>('write', { lease, update: encodeBase64(update) }, signal));
    },
    merge: room.mergeRetainedCheckpoint,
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
