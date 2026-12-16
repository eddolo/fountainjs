// Local diagnostic for trusted, editable EPUBs. Never modify the source file.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import { createServer } from 'vite';

const [, , file, phrase, section] = process.argv;
if (!file || !phrase?.trim()) throw Error('Pass an EPUB path, a paragraph phrase and optionally the exact section title.');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const insertion = 'Edited ';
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
      if (section) {
        const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
        const target = outline.getByRole('button', { name: section, exact: true });
        await target.click({ timeout: 30000 });
        await expect(target).toHaveAttribute('aria-current', 'page');
      }
      const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
      const paragraph = writer.locator('p').filter({ hasText: phrase }).first();
      await paragraph.waitFor({ timeout: 30000 });
      if (!baseline) {
        const prior = await paragraph.textContent();
        // Clicking the paragraph center can put Home on a later visual line.
        await paragraph.scrollIntoViewIfNeeded();
        const position = await paragraph.evaluate(element => {
          const box = element.getBoundingClientRect();
          const range = document.createRange();
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          let text = walker.nextNode();
          while (text && !text.textContent.trim()) text = walker.nextNode();
          if (!text) throw Error('The paragraph has no visible text');
          range.selectNodeContents(text);
          const line = [...range.getClientRects()].find(rect => rect.width && rect.height);
          if (!line) throw Error('The opening line is not visible');
          return { x: line.left - box.left + 1, y: line.top - box.top + line.height / 2 };
        });
        await paragraph.click({ position });
        await page.keyboard.press('Home');
        await page.keyboard.insertText(insertion);
        editedText = await paragraph.textContent();
        assert.ok(editedText === insertion + prior,
          'The edit must prefix the first line of the chosen paragraph');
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
                style.margin, style.padding, style.textIndent, style.textAlign, style.fontFamily,
                style.fontSize, style.lineHeight, style.fontWeight, style.fontStyle];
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
  const source = Buffer.from(before[changes[0]]), revised = Buffer.from(after[changes[0]]);
  // A new plain run before an existing styled span can require its own inline wrapper.
  const added = [insertion, '<span>' + insertion + '</span>'].map(value => Buffer.from(value))
    .find(bytes => revised.length - source.length === bytes.length);
  assert.ok(added, 'Unexpected byte count change in the edited chapter');
  // Prefix and suffix can overlap when the source repeats the inserted letters.
  let prefix = 0, suffix = 0;
  while (prefix < source.length && source[prefix] === revised[prefix]) prefix++;
  while (suffix < source.length && source.at(-1 - suffix) === revised.at(-1 - suffix)) suffix++;
  const at = revised.indexOf(added, source.length - suffix);
  assert.ok(at >= 0 && at <= prefix, 'The edited chapter changed outside the inserted text');
  console.log(browser.version(), 'Inserted', JSON.stringify(added.toString()), 'All other uncompressed bytes matched.');
} finally {
  await browser?.close();
  await server.close();
}
