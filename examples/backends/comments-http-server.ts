import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import {
  reduceCommentOperation, type CommentAdapterResult, type CommentAuthor, type CommentMessage,
  type CommentOperation, type CommentThread,
} from '../../src/comments';
import { commentNotification, prepareCommentOutbox } from './comments-notifications';
import { encodeStoredDraft, maxDraftBytes, prepareDraftStore, type DraftSchema } from './draft-sqlite';

export interface CommentAccess {
  readonly user: CommentAuthor;
  readonly role: 'reader' | 'reviewer' | 'moderator';
  readonly canSaveDocument?: boolean;
}

const maxRequestBytes = 256 * 1024;
const maxSnapshotBytes = 2 * 1024 * 1024;
const maxReceiptBytes = 32 * 1024 * 1024;
const id = /^[\w.:@/-]{1,200}$/u;

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const forbidden = () => new RequestError(403, 'This session cannot perform that comment operation.');

function send(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function readJSON(request: IncomingMessage, maximum: number, label: string) {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Expected an application/json request.');
  }
  const tooLarge = () => new RequestError(413, label + ' request is too large.');
  if (Number(request.headers['content-length']) > maximum) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maximum) throw tooLarge();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  try { return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown, bytes }; }
  catch { throw new RequestError(400, 'Expected valid JSON.'); }
}

async function body(request: IncomingMessage) {
  const { value, bytes } = await readJSON(request, maxRequestBytes, 'Comment');
  const input = value as CommentOperation;
  if (typeof input?.operationId !== 'string' || !id.test(input.operationId)) {
    throw new RequestError(400, 'Expected a valid comment operation and operation ID.');
  }
  return { input, fingerprint: createHash('sha256').update(bytes).digest('hex') };
}

function expectedDraftRevision(request: IncomingMessage): number | 'new' {
  const match = request.headers['if-match'];
  const none = request.headers['if-none-match'];
  if (match === undefined && none === undefined) throw new RequestError(428, 'Supply the revision you opened.');
  if (match === undefined && none === '*') return 'new';
  const revision = typeof match === 'string' ? Number(/^"draft-([1-9]\d*)"$/u.exec(match)?.[1]) : NaN;
  if (none !== undefined || !Number.isSafeInteger(revision)) throw new RequestError(400, 'Invalid draft precondition.');
  return revision;
}

function authorizeOperation(input: CommentOperation, threads: readonly CommentThread[], access: CommentAccess): CommentOperation {
  const base = { actor: access.user, at: new Date().toISOString(), operationId: input.operationId };
  const ownMessage = (comment?: CommentMessage): CommentMessage => {
    if (!comment) throw new RequestError(400, 'Expected a comment.');
    const { id, content, data } = comment;
    return { id, content, data, author: base.actor, createdAt: base.at, reactions: [] };
  };
  if (input.type === 'create-thread') {
    const { id: threadId, anchor, comments, data } = input.thread ?? {};
    if (typeof threadId !== 'string' || !id.test(threadId) || !Array.isArray(comments) || comments.length !== 1) {
      throw new RequestError(400, 'Expected a thread with one initial comment.');
    }
    if (threads.some(thread => thread.id === threadId)) throw new RequestError(409, 'That thread ID is already in use.');
    return { ...base, type: 'create-thread', thread: {
      id: threadId, anchor, data, comments: [ownMessage(comments[0])], author: base.actor,
      createdAt: base.at, updatedAt: base.at, revision: 1, archived: false, resolved: false,
    } };
  }
  const thread = threads.find(thread => thread.id === input.threadId);
  if (!thread) throw new RequestError(404, 'Comment thread was not found.');
  const comment = 'commentId' in input && thread.comments.find(comment => comment.id === input.commentId);
  const managesThread = access.role === 'moderator' || thread.author.id === base.actor.id;
  switch (input.type) {
    case 'add-comment': {
      const added = ownMessage(input.comment);
      if (thread.comments.some(comment => comment.id === added.id)) throw new RequestError(409, 'That comment ID is already in use.');
      return { ...input, ...base, comment: added };
    }
    case 'update-comment':
    case 'remove-comment':
      if (!comment) throw new RequestError(404, 'Comment was not found.');
      if (comment.author.id !== base.actor.id && !(input.type === 'remove-comment' && access.role === 'moderator')) throw forbidden();
      return { ...input, ...base };
    case 'toggle-reaction':
      if (!comment) throw new RequestError(404, 'Comment was not found.');
      return { ...input, ...base };
    case 'set-resolved':
    case 'set-archived':
      if (!managesThread) throw forbidden();
      if (typeof (input.type === 'set-resolved' ? input.resolved : input.archived) !== 'boolean') break;
      return { ...input, ...base };
    case 'remove-thread':
      if (!managesThread) throw forbidden();
      return { ...input, ...base };
    case 'update-anchor':
      if (input.reason === 'mapped' ? access.role !== 'moderator' : !managesThread) throw forbidden();
      if (input.reason !== 'mapped' && input.reason !== 'reattached') break;
      return { ...input, ...base };
  }
  throw new RequestError(400, 'Invalid comment operation.');
}

interface RoomRow {
  revision: number;
  snapshot: string;
  receipt_bytes: number;
}
interface Receipt {
  revision: number;
  result: CommentAdapterResult;
}

/** Local reference for the public comments contract. The host owns membership and session verification. */
export async function startCommentsServer(options: {
  filename: string;
  origin: string;
  authorize(token: string, room: string): CommentAccess | undefined;
  documents?(documentId: string): DraftSchema | undefined;
  port?: number;
}) {
  const db = new DatabaseSync(options.filename, { timeout: 1_000, allowExtension: false });
  let drafts: ReturnType<typeof prepareDraftStore> | undefined;
  try {
    db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS comment_rooms (
        room TEXT PRIMARY KEY, revision INTEGER NOT NULL, snapshot TEXT NOT NULL, receipt_bytes INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS comment_receipts (
        room TEXT NOT NULL, actor TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL, receipt TEXT NOT NULL,
        PRIMARY KEY (room, actor, id)
      ) STRICT;`);
    prepareCommentOutbox(db);
    if (options.documents) drafts = prepareDraftStore(db);
  } catch (error) { db.close(); throw error; }
  const readRoom = db.prepare('SELECT revision, snapshot, receipt_bytes FROM comment_rooms WHERE room = ?');
  const readReceipt = db.prepare('SELECT fingerprint, receipt FROM comment_receipts WHERE room = ? AND actor = ? AND id = ?');
  const saveRoom = db.prepare(`INSERT INTO comment_rooms VALUES (?, ?, ?, ?)
    ON CONFLICT(room) DO UPDATE SET revision = excluded.revision, snapshot = excluded.snapshot, receipt_bytes = excluded.receipt_bytes`);
  const saveReceipt = db.prepare('INSERT INTO comment_receipts VALUES (?, ?, ?, ?, ?)');
  const saveEvent = db.prepare('INSERT INTO comment_events (room, revision, event) VALUES (?, ?, ?)');
  const load = (room: string) => readRoom.get(room) as unknown as RoomRow | undefined;

  async function serveDraft(request: IncomingMessage, response: ServerResponse, token: string, room: string, access: CommentAccess) {
    const config = options.documents?.(room);
    if (!drafts || !config) throw new RequestError(404, 'Draft route was not found.');
    let draft: ReturnType<typeof drafts.read>;
    let status = 200;
    if (request.method === 'GET') {
      draft = drafts.read(room);
      if (!draft) throw new RequestError(404, 'No draft is saved yet.');
    } else {
      if (request.method !== 'PUT') throw new RequestError(405, 'Unsupported method.');
      if (!access.canSaveDocument) throw forbidden();
      const expected = expectedDraftRevision(request);
      const { value } = await readJSON(request, maxDraftBytes, 'Draft');
      const current = options.authorize(token, room);
      if (!current?.canSaveDocument || current.user.id !== access.user.id) throw forbidden();
      let envelope: string;
      try { envelope = encodeStoredDraft(value, config); }
      catch { throw new RequestError(422, 'The draft does not match the configured document schema or format version.'); }
      if (Buffer.byteLength(envelope) > maxDraftBytes) throw new RequestError(413, 'The migrated draft is too large.');
      draft = drafts.save(room, envelope, expected);
      if (!draft) throw new RequestError(412, 'A newer draft is saved. Your document was not changed.');
      if (expected === 'new') status = 201;
    }
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8', ETag: `"draft-${draft.revision}"`,
      'Access-Control-Expose-Headers': 'ETag',
    });
    response.end(draft.envelope);
  }

  function apply(room: string, access: CommentAccess, { input, fingerprint }: Awaited<ReturnType<typeof body>>): Receipt {
    db.exec('BEGIN IMMEDIATE');
    try {
      const prior = readReceipt.get(room, access.user.id, input.operationId);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new RequestError(409, 'The operation ID is already in use.');
        db.exec('COMMIT');
        return JSON.parse(prior.receipt as string) as Receipt;
      }
      const current = load(room);
      const threads = JSON.parse(current?.snapshot ?? '[]') as CommentThread[];
      const operation = authorizeOperation(input, threads, access);
      let result: CommentAdapterResult;
      try { result = reduceCommentOperation(threads, operation); }
      catch { throw new RequestError(400, 'Invalid comment content or anchor.'); }
      const changedId = result.removedThreadId ?? result.thread?.id;
      if (!changedId) throw Error('The comment reducer returned no affected thread.');
      const next = threads.filter(thread => thread.id !== changedId);
      if (result.thread) next.push(result.thread);
      const snapshot = JSON.stringify(next);
      const revision = (current?.revision ?? 0) + 1;
      const receipt = { revision, result };
      const encoded = JSON.stringify(receipt);
      const receiptBytes = (current?.receipt_bytes ?? 0) + Buffer.byteLength(encoded);
      if (Buffer.byteLength(snapshot) > maxSnapshotBytes || receiptBytes > maxReceiptBytes || next.length > 5_000) {
        throw new RequestError(507, 'This review room reached its storage limit.');
      }
      saveRoom.run(room, revision, snapshot, receiptBytes);
      saveReceipt.run(room, access.user.id, input.operationId, fingerprint, encoded);
      const event = commentNotification(room, revision, operation, threads.find(thread => thread.id === changedId));
      if (event) saveEvent.run(room, revision, JSON.stringify(event));
      db.exec('COMMIT');
      return receipt;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const server = createServer({ requestTimeout: 10_000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Origin');
    try {
      if (request.headers.origin && request.headers.origin !== options.origin) throw forbidden();
      response.setHeader('Access-Control-Allow-Origin', options.origin);
      const route = /^\/documents\/([\w-]{1,80})\/(draft|comments|comments\/operations)$/u.exec(request.url ?? '');
      if (!route) throw new RequestError(404, 'Review route was not found.');
      const [, room, resource] = route;
      if (request.method === 'OPTIONS') {
        const draft = resource === 'draft';
        response.writeHead(204, {
          'Access-Control-Allow-Methods': draft ? 'GET, PUT' : 'GET, POST',
          'Access-Control-Allow-Headers': draft ? 'Authorization, Content-Type, If-Match, If-None-Match' : 'Authorization, Content-Type',
        });
        response.end();
        return;
      }
      const token = /^Bearer (\S+)$/u.exec(request.headers.authorization ?? '')?.[1];
      if (!token) throw forbidden();
      const access = options.authorize(token, room);
      if (!access) throw forbidden();
      if (resource === 'draft') return await serveDraft(request, response, token, room, access);
      const writing = resource === 'comments/operations';
      if (request.method !== (writing ? 'POST' : 'GET')) throw new RequestError(405, 'Unsupported method.');
      if (writing && access.role === 'reader') throw forbidden();
      if (writing) {
        const input = await body(request);
        // Recheck membership after the body arrives. A revoked session may have been uploading.
        const current = options.authorize(token, room);
        if (!current || current.role === 'reader' || current.user.id !== access.user.id) throw forbidden();
        send(response, 200, apply(room, current, input));
      } else {
        const row = load(room);
        send(response, 200, { revision: row?.revision ?? 0, threads: JSON.parse(row?.snapshot ?? '[]') });
      }
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof RequestError) {
        if (error.status === 413) response.setHeader('Connection', 'close');
        send(response, error.status, { message: error.message });
      } else send(response, 500, { message: 'Could not complete the review request.' });
    }
  });
  try {
    server.listen(options.port ?? 0, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) { db.close(); throw error; }
  return {
    port: (server.address() as AddressInfo).port,
    async close() {
      try { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
      finally { db.close(); }
    },
  };
}
