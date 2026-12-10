import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import * as Y from 'yjs';
import { decodeBase64 } from '../../src/core/base64';
import { createEditor, Schema, type Editor } from '../../src/core';
import { StarterKit } from '../../src/extensions';
import { createCoreCollaborationExtension } from '../../src/extensions/collaboration-core';
import { createSharedWhiteboardSchema, createWhiteboard } from '../../src/whiteboard';
import { YjsCollaborationAdapter } from '../../src/yjs';
import { captureRetainedCheckpoint, type DocumentRoomAdmission, type DocumentRoomSnapshot } from '../../src/yjs/room';
import { CoordinatedDocumentRoom } from '../../src/yjs/document-room';
import { SQLiteRetainedRoomRepository } from './retained-sqlite';
import { maxRetainedDeltaVectorBytes, retainedHttpReceipt, type RetainedDeltaBasis, type RetainedHttpReceiptJSON, type RetainedHttpSnapshotJSON } from './retained-http-delta';
import { boardRoomKey, boardSchemaVersion, boardUsers, checklistFrame, checklistRoomKey, checklistSchemaVersion, launchBoard, launchChecklist } from './whiteboard-room-sample';

interface Access {
  user: (typeof boardUsers)[number];
  editable: boolean;
  documents?: ReadonlyMap<string, 'read' | 'write'>;
}
const maxBody = 8 * 1024 * 1024;
const maxEncodedVectorLength = Math.ceil(maxRetainedDeltaVectorBytes / 3) * 4;

function json(response: ServerResponse, status: number, payload: unknown) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw new RangeError('Whiteboard request is too large.');
    chunks.push(chunk);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected a request object.');
  return value as Record<string, unknown>;
}

function snapshotWire(snapshot: DocumentRoomSnapshot): RetainedHttpSnapshotJSON {
  const { checkpoint, ...metadata } = snapshot;
  return { ...metadata, checkpoint: { manifest: checkpoint.manifest, update: Buffer.from(checkpoint.update).toString('base64') } };
}

function receiptWire(snapshot: DocumentRoomSnapshot, basisInput: unknown): RetainedHttpReceiptJSON {
  let basis: RetainedDeltaBasis | undefined;
  if (basisInput && typeof basisInput === 'object') {
    const { updateSha256, vector } = basisInput as Record<string, unknown>;
    if (typeof updateSha256 === 'string' && typeof vector === 'string' && vector.length <= maxEncodedVectorLength) {
      const bytes = decodeBase64(vector);
      if (bytes) basis = { updateSha256, vector: bytes };
    }
  }
  const receipt = retainedHttpReceipt(snapshot, basis);
  return 'delta' in receipt ? { ...receipt, delta: Buffer.from(receipt.delta).toString('base64') } : snapshotWire(receipt);
}

/** Node/SQLite loopback reference. The caller supplies membership and a private database. */
export async function startWhiteboardRoomServer(options: {
  filename: string;
  origin: string;
  access: ReadonlyMap<string, Access>;
  port?: number;
}) {
  const repository = new SQLiteRetainedRoomRepository(options.filename);
  function seed(schemaVersion: string, makeEditor: (adapter: YjsCollaborationAdapter) => Editor) {
    let initial: ReturnType<typeof captureRetainedCheckpoint> | undefined;
    return () => initial ??= (async () => {
      const document = new Y.Doc();
      let editor: Editor | undefined;
      try {
        editor = makeEditor(new YjsCollaborationAdapter({ document, user: boardUsers[0] }));
        return await captureRetainedCheckpoint(document, editor.state.schema, schemaVersion);
      } finally { editor?.destroy(); document.destroy(); }
    })();
  }
  const boardRoom = new CoordinatedDocumentRoom(repository, boardRoomKey, createSharedWhiteboardSchema(), boardSchemaVersion);
  const checklistRoom = new CoordinatedDocumentRoom(repository, checklistRoomKey, new Schema(StarterKit.schema), checklistSchemaVersion);
  const loadBoard = seed(boardSchemaVersion, adapter => createWhiteboard({ items: [...launchBoard, checklistFrame],
    collaboration: { adapter: () => adapter },
  }));
  const loadChecklist = seed(checklistSchemaVersion, adapter => createEditor({ schema: StarterKit.schema, content: launchChecklist,
    plugins: createCoreCollaborationExtension({ adapter: () => adapter }).plugins,
  }));
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.headers.origin && request.headers.origin !== options.origin) {
      json(response, 403, { code: 'forbidden', message: 'Origin is outside this loopback example.' });
      return;
    }
    response.setHeader('Access-Control-Allow-Origin', options.origin);
    response.setHeader('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' });
      response.end();
      return;
    }
    const authorization = request.headers.authorization;
    const access = authorization?.startsWith('Bearer ') ? options.access.get(authorization.slice(7)) : undefined;
    const match = /^(?:\/documents\/([\w-]{1,80}))?\/(open|admit|poll|write)$/u.exec(request.url ?? '');
    const documentId = match?.[1], operation = match?.[2];
    const permission = documentId ? access?.documents?.get(documentId) : access && (access.editable ? 'write' : 'read');
    if (!access || !permission || request.method !== 'POST' || operation === 'write' && permission !== 'write') {
      json(response, 403, { code: 'forbidden', message: 'This session cannot perform that room operation.' });
      return;
    }
    if (!operation || documentId && documentId !== checklistFrame.documentId) {
      json(response, 404, { code: 'route', message: 'Unknown whiteboard room route.' });
      return;
    }
    const room = documentId ? checklistRoom : boardRoom;
    const loadCheckpoint = documentId ? loadChecklist : loadBoard;
    try {
      const input = await body(request);
      if (operation === 'open') {
        if (!Array.isArray(input.protocols) || input.protocols.length !== 1 || input.protocols[0] !== 'retained') {
          throw new TypeError('This example uses retained rooms.');
        }
        const { admission } = await room.openForEditing({ protocols: ['retained'], loadCheckpoint });
        json(response, 200, { admission, user: access.user, editable: permission === 'write' });
        return;
      }
      const lease = input.lease as DocumentRoomAdmission;
      if (operation === 'admit') json(response, 200, snapshotWire(await room.admit(lease)));
      else if (operation === 'poll') {
        const snapshot = await room.pollRetained(lease);
        json(response, 200, snapshot ? receiptWire(snapshot, input.basis) : null);
      } else {
        await room.fenceRetainedPresence(lease);
        if (typeof input.update !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(input.update)) throw new TypeError('Expected a base64 update.');
        const snapshot = await room.write({ epoch: lease.epoch, protocol: lease.protocol, update: Buffer.from(input.update, 'base64') });
        json(response, 200, receiptWire(snapshot, input.basis));
      }
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'invalid-request';
      if (!response.destroyed) json(response, code === 'invalid-request' ? 400 : 409, {
        code, message: (error as Error).message,
      });
    }
  });
  try {
    server.listen(options.port ?? 0, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) { repository.close(); throw error; }
  return {
    port: (server.address() as AddressInfo).port,
    async close() {
      try {
        if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      } finally { repository.close(); }
    },
  };
}
