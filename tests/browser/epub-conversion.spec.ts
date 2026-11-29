import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { chartAlt, firstChapter, imagePath, makeEPUB } from '../fixtures/epub-fixture';

test('reads, edits and exports the chapters and embedded chart of a real EPUB file', async ({ page }, info) => {
  const source = Buffer.from(makeEPUB());
  const parts = unzipSync(source);
  const prefix = '/epub-source-reference/';
  await page.route(`**${prefix}**`, async route => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(prefix.length));
    const bytes = parts[name];
    if (!bytes) return route.abort();
    await route.fulfill({ body: Buffer.from(bytes), contentType: name === imagePath ? 'image/png' : 'application/xhtml+xml' });
  });
  await page.goto(prefix + firstChapter);
  await expect(page.getByRole('heading', { name: 'Creek discharge observations' })).toBeVisible();
  await expect(page.getByRole('img', { name: chartAlt })).toHaveJSProperty('naturalWidth', 320);
  await page.screenshot({ path: info.outputPath('01-source-xhtml.png') });

  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'creek-discharge.epub', mimeType: 'application/epub+zip', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: creek-discharge.epub', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(workspace.getByText('epub-package-link-omitted', { exact: true })).toBeVisible();
  await expect(editor.locator('h1,h2')).toHaveText(['Creek discharge observations', 'Sampling method']);
  await expect(editor.locator('p').filter({ hasText: 'Read the sampling method' }))
    .toHaveJSProperty('textContent', 'Read the sampling method or see the USGS reference.');
  const importedImage = editor.getByRole('img', { name: chartAlt });
  await importedImage.scrollIntoViewIfNeeded();
  await expect(importedImage).toHaveJSProperty('naturalWidth', 320);
  await expect(editor.locator('figcaption')).toHaveText('Creek discharge across five readings.');
  await editor.screenshot({ path: info.outputPath('02-imported-editor.png') });

  const paragraph = editor.locator('p').filter({ hasText: 'The readings are ready for review.' });
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Checked by Mina.');
  await expect(paragraph).toHaveText('The readings are ready for review. Checked by Mina.');
  const original = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download untouched original' }).click();
  expect(await readFile((await (await original).path())!)).toEqual(source);
  await writeFile(info.outputPath('creek-discharge.epub'), source);

  const selector = workspace.getByRole('combobox', { name: 'Export format', exact: true });
  await expect(selector).toHaveValue('epub');
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const exportPath = info.outputPath('creek-discharge.converted.epub');
  await (await download).saveAs(exportPath);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('h1,h2')).toHaveText(['Creek discharge observations', 'Sampling method']);
  const reopenedImage = preview.getByRole('img', { name: chartAlt });
  await reopenedImage.scrollIntoViewIfNeeded();
  await expect(reopenedImage).toHaveJSProperty('naturalWidth', 320);
  await expect(preview).toContainText('Checked by Mina.');
  await preview.screenshot({ path: info.outputPath('03-reopened-export.png') });

  const output = unzipSync(await readFile(exportPath));
  const exportedPrefix = '/epub-export-reference/';
  await page.route(`**${exportedPrefix}**`, async route => {
    const asset = new URL(route.request().url()).pathname.slice(exportedPrefix.length);
    const bytes = output[asset];
    if (!bytes) return route.abort();
    const contentType = asset.endsWith('.png') ? 'image/png' : asset.endsWith('.css') ? 'text/css' : 'application/xhtml+xml';
    await route.fulfill({ body: Buffer.from(bytes), contentType });
  });
  await page.goto(exportedPrefix + 'EPUB/nav.xhtml');
  await page.getByRole('link', { name: 'Sampling method', exact: true }).click();
  await expect(page).toHaveURL(/\/book\.xhtml#heading-2$/);
  await expect(page.locator(':target')).toHaveText('Sampling method');
  await expect(page.getByText('The readings are ready for review. Checked by Mina.')).toBeVisible();
  await expect(page.getByRole('img', { name: chartAlt })).toHaveJSProperty('naturalWidth', 320);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('04-downloaded-epub.png'), fullPage: true });
});
