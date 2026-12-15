// Local diagnostic for trusted, editable EPUBs. Never modify the source file.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import { createServer } from 'vite';

const [, , file, phrase] = process.argv;
if (!file || !phrase?.trim()) throw Error('Pass an EPUB path and a phrase in a paragraph of its opening section.');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const original = await readFile(resolve(file));
const server = await createServer({
  configFile: 'vite.input-audit.config.ts',
  server: { host: '127.0.0.1', open: false, port: 4293, strictPort: true },
  logLevel: 'error',
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const origin = 'http://127.0.0.1:4293';
  const copies = [{ name: 'source.epub', buffer: original }];
  let baseline;
  let editedText;
  // The first pass appends two downloads. Each subsequent pass opens a fresh context.
  for (let index = 0; index < copies.length; index++) {
    const input = copies[index];
    const page = await browser.newPage({ viewport: { width: 1480, height: 950 }, serviceWorkers: 'block' });
    try {
      await page.route('**/*', route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      const button = name => page.getByRole('button', { name, exact: true });
      await page.goto(origin + '/book-studio.html');
      await page.getByLabel('Open book project file').setInputFiles({
        ...input, mimeType: input.name.endsWith('.epub') ? 'application/epub+zip' : 'application/json',
      });
      const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
      const paragraph = writer.locator('p').filter({ hasText: phrase }).first();
      await paragraph.waitFor({ timeout: 30000 });
      if (!baseline) {
        const prior = await paragraph.textContent();
        await paragraph.click();
        await page.keyboard.press('Home');
        await page.keyboard.insertText('Edited ');
        editedText = await paragraph.textContent();
        const offset = editedText.indexOf('Edited ');
        assert.ok(offset >= 0 && editedText.slice(0, offset) + editedText.slice(offset + 7) === prior,
          'The edit must add exactly one prefix without replacing any original text');
        for (const [action, name] of [['Save project file', 'draft.fbook'], ['Export EPUB with original layout', 'revision.epub']]) {
          const [download] = await Promise.all([page.waitForEvent('download'), button(action).click()]);
          copies.push({ name, buffer: await readFile(await download.path()) });
        }
      }
      assert.ok(await paragraph.textContent() === editedText, input.name + ' did not preserve the edit');
      await button('Page layout').click();
      await page.getByLabel('Paper size').selectOption('a5');
      await expect(page.getByRole('status').filter({ hasText: /pages? · A5/ })).toBeVisible({ timeout: 60000 });
      const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
      const pages = await sheets.evaluateAll(async elements => {
        await elements[0].ownerDocument.fonts.ready;
        await Promise.all(elements.flatMap(sheet => [...sheet.querySelectorAll('img')].map(image => image.decode())));
        return elements.map(sheet => {
          const images = [...sheet.querySelectorAll('img')];
          return JSON.stringify([
            sheet.innerText, sheet.offsetWidth, sheet.offsetHeight,
            [...sheet.querySelectorAll('p,h1,h2,h3,h4,h5,h6,figure,img,blockquote,li,table')].map(node => {
              const style = getComputedStyle(node);
              return [node.tagName, node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight,
                style.textAlign, style.fontSize, style.lineHeight, style.fontWeight, style.fontStyle];
            }),
            images.map(image => [image.naturalWidth, image.naturalHeight]),
          ]);
        });
      });
      const fingerprints = pages.map(hash);
      if (baseline) {
        assert.equal(fingerprints.length, baseline.length, input.name + ' page count changed');
        const changed = fingerprints.flatMap((value, i) => value === baseline[i] ? [] : [i + 1]);
        assert.deepEqual(changed, [], input.name + ' changed A5 pages ' + changed.join(', '));
      } else baseline = fingerprints;
      console.log(input.name, fingerprints.length, 'A5 pages', hash(fingerprints.join('')));
    } finally { await page.close(); }
  }
  const before = unzipSync(original), after = unzipSync(copies[2].buffer);
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort(), 'EPUB archive entries changed');
  const changes = Object.keys(before).filter(key => hash(before[key]) !== hash(after[key]));
  assert.equal(changes.length, 1, 'Expected exactly one changed EPUB entry');
  assert.match(changes[0], /\.x?html?$/i);
  console.log(browser.version(), 'One changed content file. All other entries matched.');
} finally {
  await browser?.close();
  await server.close();
}
