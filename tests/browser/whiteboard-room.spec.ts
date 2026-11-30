import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { startWhiteboardRoomServer } from '../../examples/backends/whiteboard-room-server';
import { boardUsers, launchNote } from '../../examples/backends/whiteboard-room-sample';

const reader = { id: 'reader', name: 'Reader', color: '#4f5b6c' };
const status = (page: Page) => page.locator('#sync-state');
const draft = (page: Page) => page.getByRole('textbox', { name: 'Launch note' });
const card = (page: Page) => page.locator('button[data-board-id="launch-note"]');
const save = (page: Page) => page.getByRole('button', { name: 'Save note' });

test('recovers independent browser sessions and a pending board edit after the SQLite room restarts', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(75_000);
  const origin = new URL(baseURL!).origin;
  const filename = info.outputPath('room.sqlite');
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
  const contexts: BrowserContext[] = [];
  async function openBoard(token: string) {
    const context = await browser.newContext();
    contexts.push(context);
    await context.addInitScript(value => sessionStorage.setItem('fountain-whiteboard-room-token', value), token);
    const page = await context.newPage();
    await page.goto(url);
    await expect(status(page)).toContainText('Connected to the local room.');
    return page;
  }
  async function openRoom(token: string) {
    const response = await request.post(`${authority}/open`, {
      headers: { Authorization: `Bearer ${token}` }, data: { protocols: ['retained'] },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).admission;
  }

  try {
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
    await draft(ada).press('Home');
    await draft(ada).press('Shift+ArrowRight');
    await ada.keyboard.insertText('Please c');
    await save(ada).click();
    await expect(card(ada)).toHaveText('Please check the dates.');

    await draft(grace).press('Home');
    for (let index = 0; index < 10; index++) await draft(grace).press('ArrowRight');
    await grace.keyboard.insertText('launch ');
    await save(grace).click();
    await expect(status(grace)).toHaveAttribute('data-revision', '1');
    await expect(card(ada)).toHaveText('Please check the dates.');
    const saved = await openRoom(graceToken);

    await server.close();
    server = undefined;
    server = await startWhiteboardRoomServer({ filename, origin, access, port });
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
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await server?.close();
  }
});
