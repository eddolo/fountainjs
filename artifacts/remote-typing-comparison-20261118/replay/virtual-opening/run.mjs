import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { createServer } from 'vite';

const [seedPath, outputPath, engine = 'chromium', manifestPath] = process.argv.slice(2);
const launcher = { chromium, firefox, webkit }[engine];
assert.ok(seedPath && outputPath && launcher, 'Supply a seed, output directory, optional browser name and optional checkpoint manifest.');
const directory = resolve(outputPath);
await mkdir(directory, { recursive: true });
const seed = await readFile(seedPath);
const manifest = manifestPath && await readFile(manifestPath);
const hash = createHash('sha256');
for (const name of (await readdir('dist')).filter(name => name.endsWith('.js') || name === 'styles.css').sort()) {
  hash.update(name).update(await readFile('dist/' + name));
}

const entry = '/artifacts/remote-typing-comparison-20261118/replay/virtual-opening/room.js';
const html = `<!doctype html><html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared document opening diagnostic</title><link rel="stylesheet" href="/dist/styles.css">
<style>body{margin:24px auto;max-width:780px;font:16px/1.5 system-ui,sans-serif}
main{height:650px;overflow:auto;border:1px solid #aaa}.fountain-editor{padding:24px}</style>
<h1>Shared document</h1><main></main><script type="module" src="${entry}"></script></html>`;

const server = await createServer({
  configFile: false, logLevel: 'error',
  optimizeDeps: { entries: [entry.slice(1)], include: ['yjs'] },
  server: { watch: null, host: '127.0.0.1', port: 43204, strictPort: true },
  plugins: [{ name: 'opening-fixture', configureServer(vite) {
    vite.middlewares.use('/room', (_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(html));
    vite.middlewares.use('/seed', (_request, response) => response.writeHead(200, { 'content-type': 'application/octet-stream' }).end(seed));
    if (manifest) vite.middlewares.use('/manifest', (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' }).end(manifest);
    });
  } }],
});

let browser;
const samples = [];
const modes = engine === 'chromium' && !manifest
  ? ['full', 'virtual', 'virtual', 'full', 'full', 'virtual', 'virtual', 'full'] : ['full', 'virtual'];
try {
  await server.listen();
  browser = await launcher.launch({ headless: true });
  for (const mode of modes) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const url = new URL('http://127.0.0.1:43204/room');
      if (mode === 'virtual') url.searchParams.set('virtual', '');
      if (manifest) url.searchParams.set('admission', '');
      await page.goto(url.href);
      const first = page.getByText('Paragraph 0', { exact: true });
      await page.waitForFunction(() => !!window.audit, undefined, { timeout: 20000 });
      const sample = await page.evaluate(() => window.audit.sample);
      assert.deepEqual(sample.vector, samples[0]?.vector ?? sample.vector);
      if (mode === 'virtual') assert.ok(sample.paragraphs < 100);
      else assert.equal(sample.paragraphs, 5000);
      if (!samples.some(sample => sample.mode === mode)) {
        await page.evaluate(() => window.audit.connectPeer());
        await first.click();
        await page.keyboard.press('Control+End');
        const last = page.getByText('Paragraph 4999', { exact: true });
        await last.waitFor();
        try {
          // Let measurement replace estimated spacers before checking visibility.
          await page.evaluate(() => new Promise(resolve => {
            let frames = 6;
            const next = () => { if (--frames) requestAnimationFrame(next); else resolve(); };
            requestAnimationFrame(next);
          }));
          assert.ok(await last.evaluate(end => {
            const block = end.getBoundingClientRect();
            const pane = document.querySelector('main').getBoundingClientRect();
            return block.top >= pane.top - 1 && block.bottom <= pane.bottom + 1;
          }));
        } catch (error) {
          await page.screenshot({ path: resolve(directory, engine + '-' + mode + '-offscreen.png') });
          const geometry = await last.evaluate(node => ({
            block: node.getBoundingClientRect().toJSON(),
            pane: document.querySelector('main').getBoundingClientRect().toJSON(),
            selection: document.getSelection()?.anchorNode?.textContent,
          }));
          throw new Error(`${engine} ${mode} keyboard navigation did not reveal the last paragraph: ${JSON.stringify(geometry)}`, { cause: error });
        }
        await page.keyboard.type('!');
        assert.deepEqual(await page.evaluate(() => window.audit.readLast()), ['Paragraph 4999!', 'Paragraph 4999!']);
        await page.getByText('Paragraph 4999!', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.audit.undo()), true);
        assert.deepEqual(await page.evaluate(() => window.audit.readLast()), ['Paragraph 4999', 'Paragraph 4999']);
        assert.equal(await page.evaluate(() => window.audit.redo()), true);
        assert.deepEqual(await page.evaluate(() => window.audit.readLast()), ['Paragraph 4999!', 'Paragraph 4999!']);
        await page.screenshot({ path: resolve(directory, engine + '-' + mode + '.png') });
      }
      assert.deepEqual(errors, []);
      samples.push({ mode, ...sample });
    } finally { await context.close(); }
  }
  const report = { engine, browser: browser.version(), packageFilesSha256: hash.digest('hex'),
    seedSha256: createHash('sha256').update(seed).digest('hex'),
    ...(manifest ? { manifestSha256: createHash('sha256').update(manifest).digest('hex') } : {}), samples };
  await writeFile(resolve(directory, engine + '-results.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser?.close();
  await server.close();
}
