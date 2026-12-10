import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { startCommentsServer } from '../examples/backends/comments-http-server';
import { createCommentWebhook, openCommentDelivery, type CommentNotification } from '../examples/backends/comments-notifications';
import type { CommentOperation } from '../src/comments';

const author = { id: 'ada', name: 'Ada' };
const forged = { id: 'other', name: 'Other' };
const at = '2001-01-01T00:00:00.000Z';
const base = { actor: forged, at };
const initial: CommentOperation = { ...base, type: 'create-thread', operationId: 'create', thread: {
  id: 'discussion', author: forged, anchor: { type: 'document', status: 'attached' },
  comments: [{ id: 'first', author: forged, content: 'Private manuscript note', createdAt: at, reactions: [] }],
  createdAt: at, updatedAt: at, revision: 1, archived: false, resolved: false,
} };

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'fountain-comment-notifications-'));
  const filename = join(directory, 'review.sqlite');
  const service = await startCommentsServer({
    filename, origin: 'http://127.0.0.1',
    authorize: (token, room) => token === 'fixture-token' && room === 'manuscript' ? { user: author, role: 'moderator' } : undefined,
  });
  const url = `http://127.0.0.1:${service.port}/documents/manuscript/comments`;
  const headers = { Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' };
  return {
    filename, read: () => fetch(url, { headers }),
    post: (operation: CommentOperation) => fetch(url + '/operations', { method: 'POST', headers, body: JSON.stringify(operation) }),
    async close() { await service.close(); await rm(directory, { recursive: true, force: true }); },
  };
}

test('rolls back the comment and receipt when the outbox insert fails', async () => {
  const room = await fixture();
  const db = new DatabaseSync(room.filename);
  const worker = openCommentDelivery(room.filename);
  try {
    db.exec(`CREATE TRIGGER fail_events BEFORE INSERT ON comment_events
      BEGIN SELECT raise(ABORT, 'test outbox failure'); END`);
    const failed = await room.post(initial);
    expect(failed.status).toBe(500);
    await failed.text();
    expect(await (await room.read()).json()).toEqual({ revision: 0, threads: [] });
    db.exec('DROP TRIGGER fail_events');
    const [applied, replay] = await Promise.all([room.post(initial), room.post(initial)]);
    expect(applied.status).toBe(200);
    expect(await applied.json()).toEqual(await replay.json());
    expect((await (await room.read()).json()).revision).toBe(1);
    const seen: string[] = [];
    expect(await worker.drain({ documentId: 'manuscript', subscriptionId: 'audit', deliver: event => { seen.push(event.id); } })).toBe(1);
    expect(seen).toEqual(['manuscript:1']);
  } finally {
    worker.close();
    db.close();
    await room.close();
  }
});

test('retries signed webhooks after restart with a stable ID and no comment content', async () => {
  const room = await fixture();
  const secret = randomBytes(32);
  const deliveries: CommentNotification[] = [];
  const ids = new Set<string>();
  const sink = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');
    const timestamp = request.headers['fountain-event-timestamp'];
    const expected = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
    const event = JSON.parse(body) as CommentNotification;
    if (typeof timestamp !== 'string' || Math.abs(Date.now() / 1000 - Number(timestamp)) > 15
      || request.headers['fountain-event-signature'] !== 'sha256=' + expected
      || request.headers['fountain-event-id'] !== event.id) {
      response.writeHead(401).end();
      return;
    }
    deliveries.push(event);
    ids.add(event.id);
    response.writeHead(deliveries.length === 1 ? 503 : 204).end();
  });
  sink.listen(0, '127.0.0.1');
  await once(sink, 'listening');
  const send = createCommentWebhook(`http://127.0.0.1:${(sink.address() as AddressInfo).port}/notifications`, secret);
  const destination = { documentId: 'manuscript', subscriptionId: 'review-webhook', deliver: send };
  let worker: ReturnType<typeof openCommentDelivery> | undefined;
  try {
    const operations: CommentOperation[] = [
      initial,
      { ...base, type: 'add-comment', operationId: 'reply', threadId: 'discussion',
        comment: { id: 'second', author: forged, content: 'Private reply', reactions: [], createdAt: at } },
      { ...base, type: 'update-anchor', operationId: 'mapped', threadId: 'discussion',
        anchor: { type: 'inline', status: 'attached', from: 1, to: 3, quote: 'Private anchor' }, reason: 'mapped' },
      { ...base, type: 'set-resolved', operationId: 'resolved', threadId: 'discussion', resolved: true },
      { ...base, type: 'set-resolved', operationId: 'already-resolved', threadId: 'discussion', resolved: true },
      { ...base, type: 'set-resolved', operationId: 'reopened', threadId: 'discussion', resolved: false },
      { ...base, type: 'remove-thread', operationId: 'removed', threadId: 'discussion' },
    ];
    for (const operation of operations) {
      const response = await room.post(operation);
      expect(response.status).toBe(200);
      await response.json();
    }
    worker = openCommentDelivery(room.filename);
    await expect(worker.drain(destination)).rejects.toThrow('HTTP 503');
    expect(deliveries.map(event => event.id)).toEqual(['manuscript:1']);
    worker.close();
    worker = undefined;

    worker = openCommentDelivery(room.filename);
    expect(await worker.drain(destination)).toBe(5);
    expect(deliveries.map(event => event.type)).toEqual([
      'thread.created', 'thread.created', 'reply.created', 'thread.resolved', 'thread.reopened', 'thread.removed',
    ]);
    expect([...ids]).toEqual(['manuscript:1', 'manuscript:2', 'manuscript:4', 'manuscript:6', 'manuscript:7']);
    expect(deliveries[0]).toEqual(deliveries[1]);
    expect(deliveries.every(event => event.actorId === author.id && event.occurredAt !== at)).toBe(true);
    expect(JSON.stringify(deliveries)).not.toMatch(/Private|Ada|author/);
    worker.close();
    worker = undefined;

    worker = openCommentDelivery(room.filename);
    expect(await worker.drain(destination)).toBe(0);
    const audit: string[] = [];
    expect(await worker.drain({ ...destination, subscriptionId: 'audit', deliver: event => { audit.push(event.id); } })).toBe(5);
    expect(audit).toEqual([...ids]);
    expect(await worker.drain({ ...destination, documentId: 'another-document' })).toBe(0);
  } finally {
    worker?.close();
    await new Promise<void>(resolve => sink.close(() => resolve()));
    await room.close();
  }
});
