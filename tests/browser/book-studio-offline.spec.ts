import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

test('reopen a manuscript and use the publishing adapters for the first time offline', async ({
  page,
  context,
  browser,
}, info) => {
  await page.goto('./book-studio.html');
  const address = page.url();
  await page.getByLabel('Book title', { exact: true }).fill('Offline field notes');
  await page.getByLabel('Author', { exact: true }).fill('Field editor');
  await page.locator('.sheet [contenteditable=true]').first().fill('Notes written at the harbour.');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Make Studio available offline' }).click();
  await expect(page.getByText('Book Studio is ready to reopen offline on this device.')).toBeVisible();

  // Some static hosts attach Vary: Origin. The worker installs modules
  // without Origin, but the browser's module request includes it.
  await page.evaluate(async () => {
    const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
    const prefix = 'fountain-book-studio:' + location.pathname + ':';
    const name = (await caches.keys()).find(key => key.startsWith(prefix));
    if (!entry || !name) throw Error('The installed Book Studio entry was not found.');
    const cache = await caches.open(name);
    const response = await cache.match(entry.src, { ignoreVary: true });
    if (!response) throw Error('The Book Studio module was not cached.');
    await cache.put(entry.src, new Response(await response.arrayBuffer(), {
      headers: { 'Content-Type': response.headers.get('Content-Type') ?? 'text/javascript', Vary: 'Origin' },
    }));
  });

  // A warm HTTP cache can make a single reload pass even without an offline application.
  const devtools = await context.newCDPSession(page);
  await devtools.send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.close();
  const offline = await context.newPage();
  const response = await offline.goto(address + '?reopen');
  expect(response?.fromServiceWorker()).toBe(true);
  const editor = offline.locator('.sheet [contenteditable=true]').first();
  await expect(editor).toContainText('Notes written at the harbour.');
  await editor.click();
  await offline.keyboard.press('End');
  await offline.keyboard.type(' Edited at sea.');
  await expect(offline.getByText('Saved locally', { exact: true })).toBeVisible();
  await offline.reload();
  await expect(editor).toContainText('Edited at sea.');
  // The archive writer must be available on first use without a connection.
  await offline.getByRole('button', { name: 'Quick guide' }).click();
  await offline.getByRole('dialog', { name: 'Using Book Studio' }).getByRole('button', { name: 'Library and backups' }).click();
  const library = offline.getByRole('region', { name: 'Manuscript library' });
  await library.getByText('Saved versions of this manuscript').click();
  await library.getByLabel('Version name').fill('Offshore notes');
  await library.getByRole('button', { name: 'Save version' }).click();
  const backup = offline.waitForEvent('download');
  await library.getByRole('button', { name: 'Back up draft and versions (ZIP)' }).click();
  const backupBytes = await readFile(await (await backup).path());
  const snapshots = unzipSync(backupBytes);
  expect(strFromU8(snapshots['version-0001.fbook'])).toContain('Edited at sea.');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await offline.getByLabel('Open book project file').setInputFiles({
    name: 'offshore.zip', mimeType: 'application/zip', buffer: backupBytes,
  });
  const backupDialog = offline.getByRole('dialog', { name: 'Open a backup' });
  await expect(backupDialog.getByRole('combobox')).toHaveValue('current.fbook');
  await backupDialog.getByRole('button', { name: 'Open copy' }).click();
  await expect(offline.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button')).toHaveCount(2);
  await expect(editor).toContainText('Edited at sea.');
  await offline
    .getByLabel('Word chapter file')
    .setInputFiles('tests/fixtures/native-docx/cooling-report.docx');
  await offline.getByRole('button', { name: 'Add to manuscript' }).click();
  await expect(editor.getByRole('heading', { name: 'Experimental setup' })).toBeVisible();
  // Exercise the large-file reader with only the explicitly installed offline assets.
  const projectDownload = offline.waitForEvent('download');
  await offline.getByRole('button', { name: 'Save project file' }).click();
  const projectPath = info.outputPath('illustrated.fbook');
  await (await projectDownload).saveAs(projectPath);
  const project = JSON.parse(await readFile(projectPath, 'utf8'));
  project.title = 'Restored illustrated copy';
  const projectFile = (contents: unknown) => ({
    name: 'illustrated.fbook',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(contents).padEnd(1024 * 1024 + 1)),
  });
  const picker = offline.getByLabel('Open book project file');
  await picker.setInputFiles(projectFile({ ...project, sections: [] }));
  await expect(offline.getByText(/the project is missing manuscript data/i)).toBeVisible();
  await expect(editor.getByRole('heading', { name: 'Experimental setup' })).toBeVisible();
  const worker = offline.waitForEvent('worker');
  await picker.setInputFiles(projectFile(project));
  await worker;
  await expect(offline.getByLabel('Book title', { exact: true })).toHaveValue(project.title);
  await offline.getByRole('button', { name: 'cooling-report', exact: true }).click();
  const illustrations = editor.locator('img[src^="data:image/"]');
  await expect(illustrations).toHaveCount(3);
  await expect(editor.getByRole('img', { name: 'Two vessels with temperature probes' })).toBeVisible();
  await expect(editor.getByRole('img', { name: 'Cooling plot comparing two temperature series' })).toBeVisible();
  await expect(editor.getByRole('group', { name: 'Header template (default)' }).getByRole('img', { name: 'Embedded image' })).toBeVisible();
  for (const picture of await illustrations.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  for (const [button, extension] of [
    ['Export EPUB ↓', 'epub'],
    ['Export Word document', 'docx'],
  ]) {
    const event = offline.waitForEvent('download');
    const action = offline.getByRole('button', { name: button });
    await action.click();
    await expect(action).toBeEnabled();
    const confirm = offline.getByRole('button', { name: 'Download with these changes' });
    if (await confirm.isVisible()) await confirm.click();
    const path = info.outputPath('offline.' + extension);
    await (await event).saveAs(path);
    const files = unzipSync(await readFile(path));
    const chapters = Object.entries(files).filter(([name]) =>
      extension === 'epub' ? name.endsWith('.xhtml') : name === 'word/document.xml'
    );
    const text = chapters.map(([, bytes]) => strFromU8(bytes)).join('');
    expect(text).toContain('Edited at sea.');
    expect(text).toContain('Experimental setup');
  }
  // A different profile has no access to the original draft or version store.
  const destination = await browser.newContext();
  try {
    const copy = await destination.newPage();
    await copy.goto(address);
    const libraryButton = copy.getByRole('button', { name: 'Library', exact: true });
    await libraryButton.click();
    await copy.getByRole('button', { name: 'Make Studio available offline' }).click();
    await expect(copy.getByText('Book Studio is ready to reopen offline on this device.')).toBeVisible();
    await destination.setOffline(true);
    await copy.reload();
    await copy.getByLabel('Open book project file').setInputFiles({
      name: 'transfer.zip', mimeType: 'application/zip', buffer: backupBytes,
    });
    await copy.getByRole('button', { name: 'Restore with version history (1)' }).click();
    await expect(copy.getByLabel('Book title', { exact: true })).toHaveValue('Offline field notes');
    await copy.reload();
    await expect(copy.locator('.sheet [contenteditable=true]').first()).toContainText('Edited at sea.');
    await libraryButton.click();
    await copy.getByText('Saved versions of this manuscript').click();
    await expect(copy.getByText('Offshore notes', { exact: true })).toBeVisible();
  } finally {
    await destination.close();
  }
});

test('detects an incomplete offline copy and repairs it without replacing the manuscript', async ({ page, context }, info) => {
  await page.goto('./book-studio.html');
  const address = page.url();
  const title = page.getByLabel('Book title', { exact: true });
  await title.fill('A voyage home');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  const library = page.getByRole('button', { name: 'Library', exact: true });
  await library.click();
  await page.getByRole('button', { name: 'Make Studio available offline' }).click();
  const ready = page.getByText('Book Studio is ready to reopen offline on this device.');
  await expect(ready).toBeVisible();
  await page.getByRole('region', { name: 'Manuscript library' }).getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith('fountain-book-studio:' + location.pathname + ':'));
    const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
    if (!name || !entry) throw Error('No offline copy');
    const cache = await caches.open(name);
    if (!await cache.delete(entry.src, { ignoreVary: true })) throw Error('No editor module');
  });
  await context.setOffline(true);
  await library.click();
  const repair = page.getByRole('button', { name: 'Repair offline copy' });
  await expect(repair).toBeVisible();
  await expect(ready).toHaveCount(0);
  await page.locator('.offline-access').screenshot({ path: info.outputPath('offline-repair.png') });
  await repair.click();
  await expect(page.getByText(/Reconnect and try repairing/)).toBeVisible();
  await context.setOffline(false);
  await repair.click();
  await expect(ready).toBeVisible();
  await expect(title).toHaveValue('A voyage home');
  // The launch page needs its own revision check before it can be restored.
  await page.getByRole('region', { name: 'Manuscript library' }).getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith('fountain-book-studio:' + location.pathname + ':'));
    if (!name || !await (await caches.open(name)).delete(location.href, { ignoreVary: true })) {
      throw Error('No cached launch page');
    }
  });
  await library.click();
  await repair.click();
  await expect(ready).toBeVisible();
  const devtools = await context.newCDPSession(page);
  await devtools.send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.close();
  const reopened = await context.newPage();
  expect((await reopened.goto(address))?.fromServiceWorker()).toBe(true);
  await expect(reopened.getByLabel('Book title', { exact: true })).toHaveValue('A voyage home');
});
