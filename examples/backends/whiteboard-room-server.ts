import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import * as Y from 'yjs';
import { createSharedWhiteboardSchema, createWhiteboard } from '../../src/whiteboard';
import { YjsCollaborationAdapter } from '../../src/yjs';
import { captureRetainedCheckpoint, type DocumentRoomAdmission, type DocumentRoomSnapshot } from '../../src/yjs/room';
import { CoordinatedDocumentRoom } from '../../src/yjs/document-room';
import { SQLiteRetainedRoomRepository } from './retained-sqlite';
import { boardRoomKey, boardSchemaVersion, boardUsers, launchBoard } from './whiteboard-room-sample';

interface Access { user: (typeof boardUsers)[number]; editable: boolean }
const maxBody = 8 * 1024 * 1024;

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

function snapshotWire(snapshot: DocumentRoomSnapshot) {
  const { checkpoint, ...metadata } = snapshot;
  return { ...metadata, checkpoint: { manifest: checkpoint.manifest, update: Buffer.from(checkpoint.update).toString('base64') } };
}

/** Node/SQLite loopback reference. The caller supplies membership and a private database. */
export async function startWhiteboardRoomServer(options: {
  filename: string;
  origin: string;
  access: ReadonlyMap<string, Access>;
  port?: number;
}) {
  const schema = createSharedWhiteboardSchema();
  const repository = new SQLiteRetainedRoomRepository(options.filename);
  const room = new CoordinatedDocumentRoom(repository, boardRoomKey, schema, boardSchemaVersion);
  let initial: ReturnType<typeof captureRetainedCheckpoint> | undefined;
  function loadCheckpoint() {
    return initial ??= (async () => {
      const document = new Y.Doc();
      const editor = createWhiteboard({ items: launchBoard, collaboration: {
        adapter: () => new YjsCollaborationAdapter({ document, user: boardUsers[0] }),
      } });
      try { return await captureRetainedCheckpoint(document, editor.state.schema, boardSchemaVersion); }
      finally { editor.destroy(); document.destroy(); }
    })();
  }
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
    if (!access || request.method !== 'POST' || request.url === '/write' && !access.editable) {
      json(response, 403, { code: 'forbidden', message: 'This session cannot perform that room operation.' });
      return;
    }
    try {
      const input = await body(request);
      if (request.url === '/open') {
        if (!Array.isArray(input.protocols) || input.protocols.length !== 1 || input.protocols[0] !== 'retained') {
          throw new TypeError('This example uses retained rooms.');
        }
        const { admission } = await room.openForEditing({ protocols: ['retained'], loadCheckpoint });
        json(response, 200, { admission, ...access });
        return;
      }
      const lease = input.lease as DocumentRoomAdmission;
      if (request.url === '/admit') json(response, 200, snapshotWire(await room.admit(lease)));
      else if (request.url === '/poll') {
        const snapshot = await room.pollRetained(lease);
        json(response, 200, snapshot ? snapshotWire(snapshot) : null);
      } else if (request.url === '/write') {
        await room.fenceRetainedPresence(lease);
        if (typeof input.update !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(input.update)) throw new TypeError('Expected a base64 update.');
        const snapshot = await room.write({ epoch: lease.epoch, protocol: lease.protocol, update: Buffer.from(input.update, 'base64') });
        json(response, 200, snapshotWire(snapshot));
      } else json(response, 404, { code: 'route', message: 'Unknown whiteboard room route.' });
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
