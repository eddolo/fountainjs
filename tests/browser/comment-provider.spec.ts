import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from '@playwright/test';
import { startCommentsServer, type CommentAccess } from '../../examples/backends/comments-http-server';
import { openCommentDelivery, type CommentNotification } from '../../examples/backends/comments-notifications';
import { Schema } from '../../src/core';
import { StarterKit } from '../../src/extensions';

test('preserves a stale draft while reopening the latest authorized version', async ({ page, browser, baseURL, request }, info) => {
  const filename = info.outputPath('drafts.sqlite');
  await mkdir(dirname(filename), { recursive: true });
  const origin = new URL(baseURL!).origin;
  const token = randomUUID(), readerToken = randomUUID();
  const user = { id: 'editor', name: 'Editor' };
  const schema = new Schema(StarterKit.schema);
  const config = {
    filename, origin,
    documents: () => ({ schema }),
    authorize: (credential: string, documentId: string): CommentAccess | undefined => {
      if (documentId !== 'field-report') return undefined;
      if (credential === token) return { user, role: 'reviewer', canSaveDocument: true };
      if (credential === readerToken) return { user, role: 'reader' };
    },
  };
  let service: Awaited<ReturnType<typeof startCommentsServer>> | undefined = await startCommentsServer(config);
  const port = service.port;
  const api = `http://127.0.0.1:${port}/documents/field-report/draft`;
  const demo = `/draft-storage-test.html?draftPort=${port}`;
  const initial = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Water level', marks: [{ type: 'strong' }] }, { type: 'text', text: ' at noon.' },
  ] }] };
  const headers = (credential: string) => ({ Authorization: 'Bearer ' + credential, 'Content-Type': 'application/json' });
  const saved = await request.put(api, { headers: { ...headers(token), 'If-None-Match': '*' }, data: initial });
  const other = await browser.newContext();
  try {
    expect(saved.status()).toBe(201);
    expect(saved.headers().etag).toBe('"draft-1"');
    expect(await saved.json()).toEqual({ format: 'fountainjs', version: 1, document: initial });
    expect((await request.put(api, { headers: headers(token), data: initial })).status()).toBe(428);
    expect((await request.put(api, { headers: { ...headers(token), 'If-Match': '*' }, data: initial })).status()).toBe(400);
    expect((await request.put(api, { headers: { ...headers(token), 'If-None-Match': '*' }, data: initial })).status()).toBe(412);
    expect((await request.put(api, { headers: { ...headers(readerToken), 'If-Match': '"draft-1"' }, data: initial })).status()).toBe(403);
    expect((await request.get(api.replace('field-report', 'private-report'), { headers: headers(token) })).status()).toBe(403);
    const invalid = { ...initial, content: [{ type: 'unregistered_block' }] };
    expect((await request.put(api, { headers: { ...headers(token), 'If-Match': '"draft-1"' }, data: invalid })).status()).toBe(422);

    await page.addInitScript(value => sessionStorage.setItem('fountain-review-token', value), token);
    await other.addInitScript(value => sessionStorage.setItem('fountain-review-token', value), token);
    const stale = await other.newPage();
    await Promise.all([page.goto(demo), stale.goto(demo)]);
    const editor = page.getByRole('textbox', { name: 'Field report' });
    const staleEditor = stale.getByRole('textbox', { name: 'Field report' });
    await expect(editor).toHaveText('Water level at noon.');
    await expect(editor.locator('strong')).toHaveText('Water level');
    await expect(staleEditor).toHaveText('Water level at noon.');
    await editor.press('End');
    await page.keyboard.insertText(' Confirmed on the gauge.');
    await staleEditor.press('End');
    await stale.keyboard.insertText(' Recheck after lunch.');
    await page.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Draft saved.');
    await stale.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(stale.getByRole('status')).toContainText('A newer version is saved. Your draft is still open.');
    await expect(staleEditor).toHaveText('Water level at noon. Recheck after lunch.');
    await stale.screenshot({ path: info.outputPath('preserved-conflicting-draft.png') });
    const pending = stale.waitForEvent('download');
    await stale.getByRole('button', { name: 'Download draft', exact: true }).click();
    const downloaded = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
    expect(schema.nodeFromJSON(downloaded.document).textContent).toBe('Water level at noon. Recheck after lunch.');

    await service.close();
    service = undefined;
    service = await startCommentsServer({ ...config, port });
    stale.once('dialog', dialog => void dialog.accept());
    await stale.getByRole('button', { name: 'Open saved version', exact: true }).click();
    await expect(staleEditor).toHaveText('Water level at noon. Confirmed on the gauge.');
    await expect(staleEditor.locator('strong')).toHaveText('Water level');
    const actual = await request.get(api, { headers: headers(readerToken) });
    expect(actual.headers().etag).toBe('"draft-2"');
    expect(schema.nodeFromJSON((await actual.json()).document).textContent).toBe('Water level at noon. Confirmed on the gauge.');

    const secondHost = await startCommentsServer(config);
    try {
      const put = (endpoint: string, text: string) => request.put(endpoint, {
        headers: { ...headers(token), 'If-Match': '"draft-2"' },
        data: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
      });
      const outcomes = await Promise.all([
        put(api, 'First host saved.'), put(api.replace(`:${port}/`, `:${secondHost.port}/`), 'Second host saved.'),
      ]);
      expect(outcomes.map(response => response.status()).sort()).toEqual([200, 412]);
      const latest = await request.get(api, { headers: headers(readerToken) });
      expect(latest.headers().etag).toBe('"draft-3"');
      expect(await latest.json()).toEqual(await outcomes.find(response => response.ok())!.json());
    } finally { await secondHost.close(); }
  } finally {
    await other.close();
    await service?.close();
  }
});

test('shares HTTP comments and preserves an acknowledged retry across a restart', async ({ page, browser, baseURL, request }, info) => {
  const filename = info.outputPath('comments.sqlite');
  await mkdir(dirname(filename), { recursive: true });
  const origin = new URL(baseURL!).origin;
  const ada = { id: 'ada', name: 'Ada' }, grace = { id: 'grace', name: 'Grace' };
  const adaToken = randomUUID(), graceToken = randomUUID(), readerToken = randomUUID();
  const access = new Map<string, CommentAccess>([
    [adaToken, { user: ada, role: 'moderator' }], [graceToken, { user: grace, role: 'reviewer' }],
    [readerToken, { user: grace, role: 'reader' }],
  ]);
  const authorize = (token: string, room: string) => room === 'field-guide' ? access.get(token) : undefined;
  let service: Awaited<ReturnType<typeof startCommentsServer>> | undefined =
    await startCommentsServer({ filename, origin, authorize });
  const port = service.port;
  const endpoint = `http://127.0.0.1:${port}/documents/field-guide/comments`;
  const link = `/comment-send-test.html?reviewPort=${port}`;
  const options = (token: string) => ({ headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
  const other = await browser.newContext();
  try {
    await page.addInitScript(token => sessionStorage.setItem('fountain-review-token', token), adaToken);
    const peer = await other.newPage();
    await peer.addInitScript(token => sessionStorage.setItem('fountain-review-token', token), graceToken);
    await Promise.all([page.goto(link), peer.goto(link + '&reviewer=grace')]);
    const panel = page.getByLabel('Shared review');
    const peerPanel = peer.getByLabel('Shared review');
    const create = panel.getByRole('button', { name: 'Create thread', exact: true });
    const receiptBodies: string[] = [];
    await page.route(endpoint + '/operations', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      receiptBodies.push(route.request().postData()!);
      if (receiptBodies.length > 1) return route.continue();
      // Let SQLite commit the first request, then drop its response to the author.
      expect((await route.fetch()).status()).toBe(200);
      await route.abort('connectionreset');
    });
    await panel.getByRole('button', { name: 'New comment', exact: true }).click();
    await panel.getByLabel('Comment target').selectOption('document');
    await panel.getByRole('textbox', { name: 'New comment', exact: true }).fill('Check the seasonal reading.');
    await create.click();
    const discussion = peerPanel.getByRole('region', { name: 'Thread by Ada' });
    await expect(discussion).toContainText('Check the seasonal reading.');
    await expect(panel.getByRole('region', { name: 'Thread by Ada' })).toHaveCount(1);
    expect(receiptBodies).toHaveLength(2);
    expect(receiptBodies[1]).toBe(receiptBodies[0]);

    await discussion.getByRole('button', { name: 'document Whole document' }).click();
    const reply = discussion.getByRole('textbox', { name: 'Reply to thread by Ada' });
    const sendReply = discussion.getByRole('button', { name: 'Reply', exact: true });
    await reply.fill('Checked against the original field log.');
    access.set(graceToken, { user: grace, role: 'reader' });
    await sendReply.click();
    const rejection = peerPanel.getByRole('alert');
    await expect(rejection).toContainText('This session cannot perform that comment operation.');
    await peer.waitForResponse(response => response.url() === endpoint && response.request().method() === 'GET' && response.ok());
    await expect(rejection).toBeVisible();
    await expect(reply).toHaveValue('Checked against the original field log.');
    access.set(graceToken, { user: grace, role: 'reviewer' });
    await sendReply.click();
    await expect(panel.getByText('Checked against the original field log.')).toBeVisible();
    const current = await (await request.get(endpoint, options(readerToken))).json();
    expect(current.revision).toBe(2);
    const [thread] = current.threads;
    expect(thread.comments.map((comment: { author: { id: string } }) => comment.author.id)).toEqual(['ada', 'grace']);

    const forged = { type: 'update-comment', operationId: randomUUID(), actor: ada, at: '2000-01-01T00:00:00.000Z',
      threadId: thread.id, commentId: thread.comments[0].id, content: 'Changed by someone else.' };
    const post = (token: string, data: object | string) => request.post(endpoint + '/operations', { ...options(token), data });
    expect((await post(graceToken, forged)).status()).toBe(403);
    expect((await post(readerToken, forged)).status()).toBe(403);
    expect((await request.get(endpoint.replace('field-guide', 'another-document'), options(adaToken))).status()).toBe(403);
    expect((await post(adaToken, 'x'.repeat(256 * 1024 + 1))).status()).toBe(413);
    const resolve = { type: 'set-resolved', operationId: randomUUID(), actor: grace, at: forged.at, threadId: thread.id, resolved: true };
    const result = await (await post(adaToken, resolve)).json();
    expect(result.result.thread.resolvedBy).toEqual(ada);
    expect(result.result.thread.resolvedAt).not.toBe(forged.at);
    expect((await post(adaToken, { ...resolve, resolved: false })).status()).toBe(409);

    await service.close();
    service = undefined;
    await expect(panel.getByText('1 thread · reconnecting', { exact: true })).toBeVisible();
    service = await startCommentsServer({ filename, origin, authorize, port });
    const duplicate = await (await post(adaToken, receiptBodies[0])).json();
    expect(duplicate.revision).toBe(1);
    const saved = await (await request.get(endpoint, options(readerToken))).json();
    expect(saved.revision).toBe(3);
    expect(saved.threads[0].comments).toHaveLength(2);
    const delivery = openCommentDelivery(filename);
    try {
      const events: CommentNotification[] = [];
      await delivery.drain({ documentId: 'field-guide', subscriptionId: 'review-audit', deliver: event => { events.push(event); } });
      expect(events.map(({ type, revision, actorId }) => [type, revision, actorId])).toEqual([
        ['thread.created', 1, 'ada'], ['reply.created', 2, 'grace'], ['thread.resolved', 3, 'ada'],
      ]);
    } finally { delivery.close(); }
    await expect(panel.getByText('1 thread · connected', { exact: true })).toBeVisible();

    const reader = await other.newPage();
    await reader.addInitScript(token => sessionStorage.setItem('fountain-review-token', token), readerToken);
    await reader.goto(link + '&reviewer=grace&mode=reader');
    const readPanel = reader.getByLabel('Shared review');
    await expect(readPanel.getByText('Checked against the original field log.')).toBeVisible();
    await expect(readPanel.getByRole('button', { name: 'New comment', exact: true })).toBeDisabled();
    await readPanel.screenshot({ path: info.outputPath('restored-review-thread.png') });
  } finally {
    await other.close();
    await service?.close();
  }
});

test('posts formatted threads and replies with isolated drafts and a retry', async ({ page }, info) => {
  await page.goto('/comment-send-test.html');
  const panel = page.getByLabel('Shared review');
  const accept = page.getByRole('button', { name: 'Accept pending comment' });
  const reject = page.getByRole('button', { name: 'Reject pending comment' });
  const target = panel.getByLabel('Comment target');
  const comment = panel.getByRole('textbox', { name: 'New comment', exact: true });
  const send = panel.getByRole('button', { name: /Create thread|Posting/ });

  await panel.getByRole('button', { name: 'New comment', exact: true }).click();
  await target.selectOption('document');
  await comment.fill('First sentence\nSecond sentence');
  await panel.getByRole('button', { name: 'Format text', exact: true }).click();
  await expect(comment).toBeFocused();
  await expect(comment.locator('p')).toHaveText(['First sentence', 'Second sentence']);
  await comment.press('Control+a');
  await panel.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(comment.locator('strong')).toHaveText(['First sentence', 'Second sentence']);
  await send.click();
  await expect(page.getByText('Requests: 1', { exact: true })).toBeVisible();

  await comment.press('Control+End');
  await page.keyboard.insertText(' with more detail');
  await target.selectOption('block');
  await accept.click();
  const original = panel.getByRole('region', { name: 'Thread by Ada' })
    .filter({ has: page.getByRole('button', { name: 'document Whole document' }) });
  await expect(original.locator('article p strong')).toHaveText(['First sentence', 'Second sentence']);
  await expect(original.getByRole('button', { name: 'document Whole document' })).toBeVisible();
  await expect(comment.locator('strong').last()).toHaveText('Second sentence with more detail');
  await expect(target).toHaveValue('block');
  await send.click();
  await expect(page.getByText('Requests: 2', { exact: true })).toBeVisible();
  await accept.click();
  const newer = panel.getByRole('region', { name: 'Thread by Ada' }).filter({ hasText: 'Second sentence with more detail' });
  await expect(newer.getByRole('button', { name: /block Review this paragraph/ })).toBeVisible();
  await expect(comment).toHaveCount(0);

  await original.getByRole('button', { name: 'document Whole document' }).click();
  const reply = original.getByRole('textbox', { name: 'Reply to thread by Ada' });
  const sendReply = original.getByRole('button', { name: 'Reply', exact: true });
  await reply.fill('Source confirmed.');
  await original.getByRole('button', { name: 'Format text', exact: true }).click();
  await expect(reply).toBeFocused();
  await reply.press('Control+a');
  const italic = original.getByRole('button', { name: 'Italic', exact: true });
  await italic.click();
  await expect(italic).toHaveAttribute('aria-pressed', 'true');
  await reply.hover();
  await expect(italic).toHaveCSS('border-top-color', await italic.evaluate(element => getComputedStyle(element).color));
  await expect(reply.locator('em')).toHaveText('Source confirmed.');
  await sendReply.click();
  await expect(sendReply).toBeDisabled();
  await reply.evaluate(element => element.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await expect(page.getByText('Requests: 3', { exact: true })).toBeVisible();
  await reject.click();
  await expect(panel.getByRole('alert')).toContainText('The provider declined this comment.');
  await expect(reply.locator('em')).toHaveText('Source confirmed.');
  await original.screenshot({ path: info.outputPath('formatted-reply-after-rejection.png') });
  await sendReply.click();
  await expect(page.getByText('Requests: 4', { exact: true })).toBeVisible();
  await reply.press('Control+End');
  await page.keyboard.insertText(' Use the latest copy.');
  await accept.click();
  await expect(original.locator('article em')).toHaveText('Source confirmed.');
  await expect(reply.locator('em')).toHaveText('Source confirmed. Use the latest copy.');
  await expect(sendReply).toBeEnabled();
});

test('posts only the submitted comment while preserving a newer draft and target', async ({ page }, info) => {
  await page.goto('/comment-send-test.html');
  const panel = page.getByLabel('Shared review');
  await panel.getByRole('button', { name: 'New comment', exact: true }).click();
  const input = panel.getByRole('textbox', { name: 'New comment', exact: true });
  const target = panel.getByLabel('Comment target');
  const send = panel.getByRole('button', { name: /Create thread|Posting/ });
  const accept = page.getByRole('button', { name: 'Accept pending comment' });
  await target.selectOption('document');
  await input.fill('Original outgoing comment');
  await send.press('Enter');
  await expect(page.getByText('Requests: 1', { exact: true })).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill('Newer comment draft');
  await target.selectOption('block');
  await target.focus();
  await accept.evaluate((button: HTMLButtonElement) => button.click());
  const original = panel.getByRole('region', { name: 'Thread by Ada' }).filter({ hasText: 'Original outgoing comment' });
  await expect(original.getByRole('button', { name: 'document Whole document' })).toBeVisible();
  await expect(target).toBeFocused();
  await expect(input).toHaveValue('Newer comment draft');
  await expect(target).toHaveValue('block');
  await expect(send).toBeEnabled();
  await panel.screenshot({ path: info.outputPath('newer-comment-draft-retained.png') });

  await send.click();
  await expect(send).toBeDisabled();
  await input.evaluate((element: HTMLTextAreaElement) => element.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await expect(page.getByText('Requests: 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reject pending comment' }).click();
  await expect(panel.getByRole('alert')).toContainText('The provider declined this comment.');
  await expect(input).toHaveValue('Newer comment draft');
  await expect(target).toHaveValue('block');
  await send.click();
  const existingThread = original.getByRole('button', { name: 'document Whole document' });
  await existingThread.focus();
  await accept.evaluate((button: HTMLButtonElement) => button.click());
  const newer = panel.getByRole('region', { name: 'Thread by Ada' }).filter({ hasText: 'Newer comment draft' });
  await expect(newer.getByRole('button', { name: /block Review this paragraph/ })).toBeVisible();
  await expect(input).toHaveCount(0);
  await expect(existingThread).toBeFocused();
  await expect(page.getByText('Requests: 3', { exact: true })).toBeVisible();
});

test('keeps a thread saving until both responses arrive and keeps its newest revision', async ({ page }, info) => {
  await page.goto('/comment-send-test.html?reorder');
  const panel = page.getByLabel('Shared review');
  const accept = page.getByRole('button', { name: 'Accept pending comment' });
  await panel.getByRole('button', { name: 'New comment', exact: true }).click();
  await panel.getByLabel('Comment target').selectOption('document');
  await panel.getByRole('textbox', { name: 'New comment', exact: true }).fill('Original review comment');
  await panel.getByRole('button', { name: 'Create thread' }).click();
  await accept.click();

  const thread = panel.getByRole('region', { name: 'Thread by Ada' });
  const reaction = thread.getByRole('button', { name: 'React 👍 to comment by Ada' });
  await thread.getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = thread.getByRole('textbox', { name: 'Edit comment' });
  const save = thread.getByRole('button', { name: 'Save', exact: true });
  const saving = thread.getByRole('status').filter({ hasText: 'Saving…' });
  await edit.fill('Edited in the first request');
  await save.click();
  await reaction.click();
  await expect(page.getByText('Requests: 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Deliver newest receipt' }).click();
  await expect(reaction).toHaveText('👍 1');
  await expect(saving).toBeVisible();
  await expect(save).toBeDisabled();
  await edit.fill('Text entered while the edit is still pending');
  await panel.screenshot({ path: info.outputPath('second-receipt-arrived.png') });

  await accept.click();
  await expect(saving).toHaveCount(0);
  await expect(edit).toHaveValue('Text entered while the edit is still pending');
  await thread.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(thread).toContainText('Edited in the first request');
  await expect(reaction).toHaveText('👍 1');
});
