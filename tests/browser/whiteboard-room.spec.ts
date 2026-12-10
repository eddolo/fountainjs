import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test as base } from '@playwright/test';
import type { BrowserContext, Page, Response } from '@playwright/test';
import { startWhiteboardRoomServer } from '../../examples/backends/whiteboard-room-server';
import { boardRoomKey, boardUsers, checklistFrame, checklistRoomKey, launchNote } from '../../examples/backends/whiteboard-room-sample';
import { parseWhiteboard } from '../../src/whiteboard';

const reader = { id: 'reader', name: 'Reader', color: '#4f5b6c' };
const status = (page: Page) => page.locator('#sync-state');
const draft = (page: Page) => page.getByRole('textbox', { name: 'Launch note' });
const card = (page: Page) => page.locator('button[data-board-id="launch-note"]');
const save = (page: Page) => page.getByRole('button', { name: 'Save note' });
const recovery = (page: Page) => page.locator('#board-recovery-status');

async function createRoomFixture(origin: string, filename: string) {
  await mkdir(dirname(filename), { recursive: true });
  const adaToken = randomUUID(), graceToken = randomUUID(), readerToken = randomUUID(), boardOnlyToken = randomUUID();
  const documentAccess = (permission: 'read' | 'write') => new Map([[checklistFrame.documentId, permission]]);
  const access = new Map([
    [adaToken, { user: boardUsers[0], editable: true, documents: documentAccess('write') }],
    [graceToken, { user: boardUsers[1], editable: true, documents: documentAccess('write') }],
    [readerToken, { user: reader, editable: false, documents: documentAccess('read') }],
    [boardOnlyToken, { user: reader, editable: true }],
  ]);
  let server: Awaited<ReturnType<typeof startWhiteboardRoomServer>> | undefined =
    await startWhiteboardRoomServer({ filename, origin, access });
  const port = server.port;
  const authority = `http://127.0.0.1:${port}`;
  const url = `${origin}/whiteboard-collaboration.html?roomPort=${port}`;
  return { adaToken, graceToken, readerToken, boardOnlyToken, authority, url,
    async restart(next = filename) {
      await server?.close();
      server = undefined;
      server = await startWhiteboardRoomServer({ filename: next, origin, access, port });
    },
    async close() { await server?.close(); },
  };
}

const test = base.extend<{
  room: Awaited<ReturnType<typeof createRoomFixture>>;
  openBoard: (token: string) => Promise<Page>;
}>({
  room: async ({ baseURL }, use, info) => {
    const room = await createRoomFixture(new URL(baseURL!).origin, info.outputPath('room.sqlite'));
    try { await use(room); } finally { await room.close(); }
  },
  openBoard: async ({ browser, room }, use) => {
    const contexts: BrowserContext[] = [];
    try {
      await use(async token => {
        const context = await browser.newContext();
        contexts.push(context);
        await context.addInitScript(value => sessionStorage.setItem('fountain-whiteboard-room-token', value), token);
        const page = await context.newPage();
        await page.goto(room.url);
        await expect(status(page)).toContainText('Connected to the local room.');
        return page;
      });
    } finally { await Promise.all(contexts.map(context => context.close())); }
  },
});

test('shares a document frame independently of the board through an outage and server restart', async ({ room, openBoard, request }, info) => {
  test.setTimeout(85_000);
  const ada = await openBoard(room.adaToken);
  const grace = await openBoard(room.graceToken);
  const surface = (page: Page) => page.getByRole('region', { name: checklistFrame.title, exact: true });
  const document = (page: Page) => surface(page).getByRole('textbox', { name: checklistFrame.title });
  const owner = (page: Page, name: string) => document(page).locator('td').getByText(name, { exact: true });
  const documentStatus = (page: Page) => surface(page).getByRole('status');
  const child = `${room.authority}/documents/${checklistFrame.documentId}`;

  async function openChecklist(page: Page) {
    await page.getByRole('button', { name: 'Open launch checklist' }).click();
    await expect(document(page)).toBeFocused();
  }
  async function appendToOwner(page: Page, name: string, suffix: string) {
    await owner(page, name).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(suffix);
    await expect(owner(page, name + suffix)).toBeVisible();
  }
  const openRoom = (endpoint: string, token: string) => request.post(`${endpoint}/open`, {
    headers: { Authorization: `Bearer ${token}` }, data: { protocols: ['retained'] },
  });

  await openChecklist(ada);
  await expect(documentStatus(ada)).toHaveText('Document connected.');
  await openChecklist(grace);
  await expect(documentStatus(grace)).toHaveText('Document connected.');
  const boardLease = (await (await openRoom(room.authority, room.adaToken)).json()).admission;
  expect(boardLease.key).toBe(boardRoomKey);
  const documentLease = (await (await openRoom(child, room.adaToken)).json()).admission;
  expect(documentLease.key).toBe(checklistRoomKey);
  expect(documentLease.epoch).not.toBe(boardLease.epoch);
  expect((await openRoom(room.authority, room.boardOnlyToken)).ok()).toBe(true);
  expect((await openRoom(child, room.boardOnlyToken)).status()).toBe(403);
  const wrongLease = await request.post(`${child}/poll`, {
    headers: { Authorization: `Bearer ${room.adaToken}` }, data: { lease: boardLease },
  });
  expect(wrongLease.ok()).toBe(false);

  await ada.route(`${child}/**`, route => route.abort());
  await expect(documentStatus(ada)).toContainText('Document reconnecting');
  await appendToOwner(ada, 'Mina', ' Patel');
  await ada.keyboard.press('Escape');
  await expect(surface(ada)).toHaveCount(0);
  const x = Number.parseFloat(await card(ada).evaluate(button => button.style.left));
  await card(ada).press('Enter');
  await card(ada).press('ArrowRight');
  await expect(card(grace)).toHaveCSS('left', `${x + 8}px`);
  await expect(status(grace)).toHaveAttribute('data-revision', '1');
  await appendToOwner(grace, 'Ada', ' Chen');
  await expect.poll(async () => (await (await openRoom(child, room.graceToken)).json()).admission?.revision).toBe(1);

  // The author can reopen the same document while its transport is still offline.
  await openChecklist(ada);
  await expect(owner(ada, 'Mina Patel')).toBeVisible();
  await expect(owner(ada, 'Ada')).toBeVisible();
  await expect(owner(grace, 'Mina')).toBeVisible();
  await room.restart();
  await ada.unroute(`${child}/**`);
  for (const page of [ada, grace]) {
    await expect(owner(page, 'Mina Patel')).toBeVisible({ timeout: 12_000 });
    await expect(owner(page, 'Ada Chen')).toBeVisible({ timeout: 12_000 });
    await expect(status(page)).toHaveAttribute('data-revision', '1');
  }
  await ada.screenshot({ path: info.outputPath('shared-document-frame.png'), fullPage: true });

  await document(ada).press('ControlOrMeta+z');
  await expect(owner(grace, 'Mina')).toBeVisible();
  await expect(owner(grace, 'Ada Chen')).toBeVisible();
  await ada.keyboard.press('Escape');
  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(card(grace)).toHaveCSS('left', `${x}px`);
  await expect(owner(grace, 'Ada Chen')).toBeVisible();

  const read = await openBoard(room.readerToken);
  await openChecklist(read);
  await expect(document(read)).toHaveAttribute('contenteditable', 'false');
  await expect(owner(read, 'Ada Chen')).toBeVisible();
  const readerLease = (await (await openRoom(child, room.readerToken)).json()).admission;
  expect(readerLease.epoch).toBe(documentLease.epoch);
  const rejected = await request.post(`${child}/write`, {
    headers: { Authorization: `Bearer ${room.readerToken}` }, data: { lease: readerLease, update: 'AA==' },
  });
  expect(rejected.status()).toBe(403);

  // A browser reload must recover the child, independently of the board's slot.
  await openChecklist(ada);
  let childBlocked = true;
  let reopening = false;
  await ada.route(`${child}/**`, route => {
    if (reopening && route.request().url() === `${child}/open`) childBlocked = false;
    return childBlocked ? route.abort() : route.continue();
  });
  await expect(documentStatus(ada)).toContainText('Document reconnecting');
  await appendToOwner(ada, 'Mina', ' Rao');
  await expect(documentStatus(ada)).toContainText('Pending document changes saved in this browser.');
  await expect(owner(grace, 'Mina')).toBeVisible();
  reopening = true;
  await ada.reload();
  await expect(status(ada)).toContainText('Connected to the local room.');
  await openChecklist(ada);
  await expect(documentStatus(ada)).toContainText('Document changes saved to the room.');
  for (const page of [ada, grace, read]) {
    await expect(owner(page, 'Mina Rao')).toBeVisible();
    await expect(owner(page, 'Ada Chen')).toBeVisible();
    await expect(status(page)).toHaveAttribute('data-revision', '2');
  }

  const graceHeight = () => surface(grace).evaluate(element => element.getBoundingClientRect().height);
  const beforeGrowth = await graceHeight();
  await document(ada).getByText('Add review notes here.', { exact: true }).click();
  await ada.keyboard.press('End');
  for (let line = 1; line <= 3; line++) {
    await ada.keyboard.press('Enter');
    await ada.keyboard.insertText(`Shared review note ${line}`);
  }
  await expect(document(grace).getByText('Shared review note 3', { exact: true })).toBeVisible();
  await expect.poll(graceHeight).toBeGreaterThan(beforeGrowth + 10);
  await expect(status(grace)).toHaveAttribute('data-revision', '2');
});

async function addLaunch(page: Page) {
  await draft(page).press('Home');
  for (let index = 0; index < 10; index++) await draft(page).press('ArrowRight');
  await page.keyboard.insertText('launch ');
  await save(page).click();
}

async function addPlease(page: Page) {
  await draft(page).press('Home');
  await draft(page).press('Shift+ArrowRight');
  await page.keyboard.insertText('Please c');
  await save(page).click();
}

test('sends small board receipts and recovers once from a rejected delta', async ({ room, openBoard, request }, info) => {
  const ada = await openBoard(room.adaToken);
  const grace = await openBoard(room.graceToken);
  const headers = { Authorization: `Bearer ${room.readerToken}` };
  const open = await request.post(`${room.authority}/open`, { headers, data: { protocols: ['retained'] } });
  expect(open.ok()).toBe(true);
  const { admission: originalLease } = await open.json();
  const isReply = (url: string, revision: number) => async (response: Response) => {
    if (response.url() !== url || response.request().method() !== 'POST' || !response.ok()) return false;
    const receipt = await response.json();
    return (receipt?.snapshot?.revision ?? receipt?.revision) === revision;
  };
  const watchSaved = ada.waitForResponse(isReply(`${room.authority}/write`, 1));
  const watchPeer = grace.waitForResponse(isReply(`${room.authority}/poll`, 1));
  await addLaunch(ada);
  const [saved, peer] = await Promise.all([watchSaved, watchPeer]);
  await expect(card(grace)).toHaveText('Check the launch dates.');
  const [savedBody, peerBody] = await Promise.all([saved.json(), peer.json()]);
  for (const receipt of [savedBody, peerBody]) {
    expect(receipt.baseUpdateSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt.delta).toBeTruthy();
    expect(receipt).not.toHaveProperty('checkpoint');
  }
  const olderClient = await request.post(`${room.authority}/poll`, { headers, data: { lease: originalLease } });
  expect(await olderClient.json()).toMatchObject({ revision: 1, checkpoint: { update: expect.any(String) } });

  let rejected = 0;
  let fullReads = 0;
  grace.on('request', request => {
    if (request.url() === `${room.authority}/admit` && request.method() === 'POST') fullReads++;
  });
  await grace.route(`${room.authority}/poll`, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    const receipt = await response.json();
    if (!rejected && receipt?.snapshot?.revision === 2 && receipt.delta) {
      rejected++;
      await route.fulfill({ response, json: { ...receipt, baseUpdateSha256: '0'.repeat(64) } });
    } else await route.fulfill({ response });
  });
  const fallback = grace.waitForResponse(isReply(`${room.authority}/admit`, 2));
  await addPlease(ada);
  const full = await fallback;
  const fullBody = await full.json();
  expect(fullBody.checkpoint?.update).toBeTruthy();
  expect(rejected).toBe(1);
  await expect(card(grace)).toHaveText('Please check the launch dates.');
  await expect(status(grace)).toHaveAttribute('data-revision', '2');
  expect(fullReads).toBe(1);

  const [writeBytes, pollBytes, fullBytes, fallbackBytes] = await Promise.all([saved.body(), peer.body(), olderClient.body(), full.body()]);
  expect(writeBytes.length).toBeLessThan(fullBytes.length / 2);
  expect(pollBytes.length).toBeLessThan(fullBytes.length / 2);
  await info.attach('receipt-sizes', { body: JSON.stringify({ write: writeBytes.length, poll: pollBytes.length, full: fullBytes.length, fallback: fallbackBytes.length }), contentType: 'application/json' });
  await grace.screenshot({ path: info.outputPath('restored-after-full-receipt.png'), fullPage: true });
});

test('recovers independent browser sessions and a pending board edit after the SQLite room restarts', async ({ room, openBoard, request }, info) => {
  test.setTimeout(75_000);
  const { authority, adaToken, graceToken, readerToken } = room;
  async function openRoom(token: string) {
    const response = await request.post(`${authority}/open`, {
      headers: { Authorization: `Bearer ${token}` }, data: { protocols: ['retained'] },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).admission;
  }

  const ada = await openBoard(adaToken);
  const grace = await openBoard(graceToken);
  await expect(ada.getByRole('region', { name: 'Ada', exact: true })).toBeVisible();
  await expect(grace.getByRole('region', { name: 'Grace', exact: true })).toBeVisible();
  await expect(card(ada)).toHaveText(launchNote);
  await expect(card(grace)).toHaveText(launchNote);

  // Block only the authority connection for Ada. The page and editor stay mounted.
  const roomRequests = `${authority}/**`;
  await ada.route(roomRequests, route => route.abort());
  await expect(status(ada)).toContainText('Reconnecting');
  await addPlease(ada);
  await expect(card(ada)).toHaveText('Please check the dates.');

  await addLaunch(grace);
  await expect(status(grace)).toHaveAttribute('data-revision', '1');
  await expect(card(ada)).toHaveText('Please check the dates.');
  const saved = await openRoom(graceToken);

  await room.restart();
  const afterRestart = await openRoom(graceToken);
  expect(afterRestart).toEqual(saved);
  const reopened = await openBoard(readerToken);
  await expect(status(reopened)).toContainText('View only');
  await expect(card(reopened)).toHaveText('Check the launch dates.');
  await expect(save(reopened)).toBeDisabled();
  await expect(draft(reopened)).toHaveAttribute('contenteditable', 'false');
  const unauthorized = await request.post(`${authority}/write`, {
    headers: { Authorization: `Bearer ${readerToken}` }, data: { lease: afterRestart, update: 'AA==' },
  });
  expect(unauthorized.status()).toBe(403);

  await ada.unroute(roomRequests);
  for (const page of [ada, grace, reopened]) {
    await expect(card(page)).toHaveText('Please check the launch dates.', { timeout: 12_000 });
    await expect(status(page)).toHaveAttribute('data-revision', '2');
  }
  await ada.screenshot({ path: info.outputPath('room-recovered.png'), fullPage: true });
  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(card(reopened)).toHaveText('Check the launch dates.');
  await expect(status(reopened)).toHaveAttribute('data-revision', '3');
  await reopened.reload();
  await expect(card(reopened)).toHaveText('Check the launch dates.');
  expect((await openRoom(graceToken)).epoch).toBe(saved.epoch);
});

test('recovers a browser-saved edit after reload and keeps drafts from a replaced room separate', async ({ room, openBoard }, info) => {
  test.setTimeout(75_000);
  const ada = await openBoard(room.adaToken);
  const grace = await openBoard(room.graceToken);
  const roomRequests = `${room.authority}/**`;
  let blocked = true;
  let reopening = false;
  await ada.route(roomRequests, route => {
    if (reopening && route.request().url() === `${room.authority}/open`) blocked = false;
    return blocked ? route.abort() : route.continue();
  });
  await expect(status(ada)).toContainText('Reconnecting');
  await addPlease(ada);
  await expect(recovery(ada)).toHaveText('Pending board changes saved in this browser.');
  await addLaunch(grace);
  await expect(status(grace)).toHaveAttribute('data-revision', '1');
  await expect(card(ada)).toHaveText('Please check the dates.');
  await expect(card(grace)).toHaveText('Check the launch dates.');

  // Reopen the page with authority admission restored. The tab's IndexedDB
  // copy is the only source of Ada's pending insertion after navigation.
  reopening = true;
  await ada.reload();
  for (const page of [ada, grace]) {
    await expect(card(page)).toHaveText('Please check the launch dates.');
    await expect(status(page)).toHaveAttribute('data-revision', '2');
  }
  await expect(recovery(ada)).toHaveText('Board changes saved to the room.');
  await ada.screenshot({ path: info.outputPath('room-recovered-after-reload.png'), fullPage: true });

  reopening = false;
  blocked = true;
  await expect(status(ada)).toContainText('Reconnecting');
  await draft(ada).press('End');
  await ada.keyboard.insertText(' Old room only.');
  await save(ada).click();
  await expect(recovery(ada)).toHaveText('Pending board changes saved in this browser.');
  await grace.close();
  await room.restart(join(dirname(info.outputPath('room.sqlite')), 'replacement.sqlite'));
  reopening = true;
  await ada.reload();
  await expect(card(ada)).toHaveText(launchNote);
  const recovered = ada.getByRole('link', { name: 'Download a separate recovery copy' });
  await expect(recovered).toBeVisible();
  const downloaded = ada.waitForEvent('download');
  await recovered.click();
  const download = await downloaded;
  const stream = await download.createReadStream();
  let saved = '';
  for await (const chunk of stream) saved += chunk.toString();
  expect(download.suggestedFilename()).toBe('recovered-board.json');
  expect(parseWhiteboard(saved).find(item => item.id === 'launch-note')).toMatchObject({
    text: 'Please check the launch dates. Old room only.',
  });
  await expect(status(ada)).toHaveAttribute('data-revision', '0');
});
