import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test as base } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { startWhiteboardRoomServer } from '../../examples/backends/whiteboard-room-server';
import { boardUsers, launchNote } from '../../examples/backends/whiteboard-room-sample';
import { parseWhiteboard } from '../../src/whiteboard';

const reader = { id: 'reader', name: 'Reader', color: '#4f5b6c' };
const status = (page: Page) => page.locator('#sync-state');
const draft = (page: Page) => page.getByRole('textbox', { name: 'Launch note' });
const card = (page: Page) => page.locator('button[data-board-id="launch-note"]');
const save = (page: Page) => page.getByRole('button', { name: 'Save note' });
const recovery = (page: Page) => page.locator('#board-recovery-status');

async function createRoomFixture(origin: string, filename: string) {
  await mkdir(dirname(filename), { recursive: true });
  const adaToken = randomUUID(), graceToken = randomUUID(), readerToken = randomUUID();
  const access = new Map([
    [adaToken, { user: boardUsers[0], editable: true }],
    [graceToken, { user: boardUsers[1], editable: true }],
    [readerToken, { user: reader, editable: false }],
  ]);
  let server: Awaited<ReturnType<typeof startWhiteboardRoomServer>> | undefined =
    await startWhiteboardRoomServer({ filename, origin, access });
  const port = server.port;
  const authority = `http://127.0.0.1:${port}`;
  const url = `${origin}/whiteboard-collaboration.html?roomPort=${port}`;
  return { adaToken, graceToken, readerToken, authority, url,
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
