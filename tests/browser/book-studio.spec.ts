import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

test('write, rearrange, resume and publish a local manuscript', async ({ page, browserName }, info) => {
  test.setTimeout(90000);
  await page.goto('/book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('The Tidal Atlas');
  await page.getByLabel('Author', { exact: true }).fill('Ada Vale');
  await page.getByLabel('Description').fill('Field notes from the coast.');
  const title = page.getByRole('textbox', { name: 'Section title' });
  const body = page.locator('.sheet [contenteditable="true"]').first();
  await title.fill('Reading the tide');
  await body.click();
  await page.keyboard.type('The water rises against the harbour wall.');
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(body.locator('strong, b').first()).toContainText('harbour wall');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await title.fill('At the jetty');
  await body.click();
  await page.keyboard.type('We marked the line in chalk.');
  await page.getByRole('button', { name: 'Move up' }).click();
  await page.getByRole('button', { name: 'Add front matter' }).click();
  await title.fill('Preface');
  await body.click();
  await page.keyboard.type('For the harbour keeper.');
  await page.getByRole('button', { name: /At the jetty/ }).click();
  await expect(body).toContainText('line in chalk');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(body).toContainText('line in chalk');
  await page.screenshot({ path: info.outputPath('writing.png') });
  await page.getByRole('button', { name: 'Book preview' }).click();
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('navigation').getByRole('link')).toHaveText([
    'Preface',
    'At the jetty',
    'Reading the tide',
  ]);
  await frame.getByRole('link', { name: 'Reading the tide' }).click();
  await expect(frame.getByText('The water rises against the harbour wall.')).toBeInViewport();
  if (browserName === 'chromium') {
    const print = await page.context().newPage();
    await print.goto((await page.locator('iframe').getAttribute('src'))!);
    await print.pdf({ path: info.outputPath('manuscript.pdf'), preferCSSPageSize: true });
    await print.close();
  }
  const download = async (action: string, extension: string) => {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: action, exact: true }).click();
    const file = await event;
    const path = info.outputPath('manuscript.' + extension);
    await file.saveAs(path);
    return path;
  };
  const epub = unzipSync(await readFile(await download('Export EPUB ↓', 'epub')));
  const opf = strFromU8(epub['EPUB/package.opf']);
  expect(opf).toContain('Ada Vale');
  expect(opf).toContain('Field notes from the coast.');
  const nav = strFromU8(epub['EPUB/nav.xhtml']);
  expect(nav.indexOf('At the jetty')).toBeLessThan(nav.indexOf('Reading the tide'));
  const word = unzipSync(await readFile(await download('Export Word document', 'docx')));
  expect(strFromU8(word['word/document.xml'])).toContain('The water rises against the harbour wall.');
  expect(strFromU8(word['word/document.xml'])).toContain('w:pageBreakBefore');
  const project = await download('Save project file', 'fbook');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New manuscript' }).click();
  await expect(title).toHaveValue('Chapter 1');
  await page.getByLabel('Open book project file').setInputFiles(project);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('The Tidal Atlas');
  await page.getByRole('button', { name: /Reading the tide/ }).click();
  await expect(body).toContainText('harbour wall');
});
