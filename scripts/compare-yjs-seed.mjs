import { build } from 'vite';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';

import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
// Fresh shared room creation, including seed verification. No snapshot load.
const sha = (b) => createHash('sha256').update(b).digest('hex');
const structured = process.argv.includes('--structured');
const revision = process.argv[2] || '24c98be1';
if (!/^[0-9a-f]{7,40}$/.test(revision)) throw Error('Pass the baseline commit hash.');
const entry = resolve('scripts/fresh-room-probe.mjs');
const code = {};
for (const mode of ['base', 'candidate']) {
  const out = await build({
    configFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'compare',
        load(id) {
          if (
            mode === 'base' &&
            /\/src\/yjs\/retained-(document|adapter)\.ts$/.test(id.replaceAll('\\', '/'))
          )
            return execFileSync(
              'git',
              ['show', revision + ':src/yjs/' + id.replaceAll('\\', '/').split('/').at(-1)],
              { encoding: 'utf8' },
            );
        },
      },
    ],
    build: {
      write: false,
      minify: true,
      target: 'esnext',
      rollupOptions: { input: entry, output: { format: 'iife' } },
    },
  });
  code[mode] = [out].flat()[0].output.find((c) => c.isEntry).code;
}
if (code.base === code.candidate) throw Error('same bundle');
const browser = await chromium.launch({ headless: true });
const results = { base: [], candidate: [] };
let html;
try {
  for (let i = 0; i < 12; i++)
    for (const key of i % 2 ? ['candidate', 'base'] : ['base', 'candidate']) {
      const page = await browser.newPage();
      await page.route('https://fixture.local/**', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
      );
      await page.goto('https://fixture.local/');
      page.on('pageerror', (e) => console.error(e.message));
      await page.addScriptTag({ content: code[key] });
      const { html: markup, ...timing } = await page.evaluate(enabled => window.probe(enabled), structured);
      if (html && html !== sha(markup)) throw Error('Room bytes or DOM changed');
      html = sha(markup);
      if (i >= 2) results[key].push(timing);
      await page.close();
    }
  const evidence = {
    revision, structured,
    chromium: browser.version(),
    wireAndDOM: html,
    base: sha(code.base),
    candidate: sha(code.candidate),
    results,
  };

  evidence.medians = {};
  for (const [k, rows] of Object.entries(results))
    evidence.medians[k] = Object.fromEntries(
      Object.keys(rows[0]).map((f) => {
        const a = rows.map((r) => r[f]).sort((a, b) => a - b);
        return [f, (a[4] + a[5]) / 2];
      }),
    );
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await browser.close();
}
