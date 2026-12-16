import { build } from 'vite';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';

import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const compareReplay = process.argv.includes('--compare-replay');
const stock = process.argv.includes('--stock');
if (compareReplay && stock) throw Error('Choose --stock or --compare-replay.');
const reopen = compareReplay || stock || process.argv.includes('--reopen');
const blank = process.argv.includes('--blank');
const deleted = process.argv.includes('--deleted');
if (deleted && !reopen) throw Error('Use --deleted with a snapshot replay mode.');
const layout = process.argv.includes('--layout');
const highlights = process.argv.includes('--highlights');
const heap = process.argv.includes('--heap');
const edits = process.argv.includes('--edits');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const structured = process.argv.includes('--structured');
const revision = compareReplay ? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() : process.argv[2] || '24c98be1';
if (compareReplay && process.argv.slice(2).some(arg => !arg.startsWith('--')))
  throw Error('--compare-replay uses one current bundle. Omit the baseline revision.');
if (!/^[0-9a-f]{7,40}$/.test(revision)) throw Error('Pass the baseline commit hash.');
const entry = resolve('scripts/fresh-room-probe.mjs');
const code = {};
for (const mode of compareReplay ? ['candidate'] : ['base', 'candidate']) {
  const out = await build({
    configFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'compare',
        load(id) {
          const source = id.replaceAll('\\', '/').match(/\/(src\/(?:core\/decoration|view\/(?:dom-renderer|view))\.ts)$/);
          if (mode === 'base' && highlights && source)
            return execFileSync('git', ['show', revision + ':' + source[1]], { encoding: 'utf8' });
          if (
            mode === 'base' && !highlights &&
            /\/src\/yjs\/retained-(document|adapter|text|nodes)\.ts$/.test(id.replaceAll('\\', '/'))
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
if (compareReplay) code.base = code.candidate;
else if (code.base === code.candidate) throw Error('same bundle');
const replay = {
  base: stock || compareReplay ? 'stock' : reopen ? 'trusted' : 'fresh',
  candidate: stock ? 'stock' : reopen ? 'trusted' : 'fresh',
};
const browser = await chromium.launch({ headless: true });
const results = { base: [], candidate: [] };
let html, snapshot, afterEdit;
try {
  if (reopen) {
    const source = await browser.newPage();
    await source.addScriptTag({ content: code.base });
    const encoded = await source.evaluate(([enabled, empty, remove]) =>
      window.probe(enabled, 'seed', false, false, false, empty, false, remove), [structured, blank, deleted]);
    snapshot = Buffer.from(encoded, 'base64');
    await source.close();
  }
  for (let i = 0; i < 12; i++)
    for (const key of i % 2 ? ['candidate', 'base'] : ['base', 'candidate']) {
      const page = await browser.newPage();
      await page.route('https://fixture.local/**', (r) =>
        r.request().url() === 'https://fixture.local/snapshot' && snapshot
          ? r.fulfill({ contentType: 'application/octet-stream', body: snapshot })
          : r.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
      );
      await page.goto('https://fixture.local/');
      page.on('pageerror', (e) => console.error(e.message));
      await page.addScriptTag({ content: code[key] });
      const { html: markup, afterEdit: edited, ...timing } = await page.evaluate(
        ([enabled, mode, retain, typeTwice, measureLayout, empty, marked]) =>
          window.probe(enabled, mode, retain, typeTwice, measureLayout, empty, marked),
        [structured, replay[key], heap, edits, layout, blank, highlights],
      );
      // Sample after the timed opening and first edit. Use a fresh page
      // per trial and explicitly retain the editor through both collections.
      if (heap) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('HeapProfiler.collectGarbage');
        timing.heapBytes = (await cdp.send('Runtime.getHeapUsage')).usedSize;
        await cdp.detach();
      }
      if (html && html !== sha(markup)) throw Error('Room bytes or DOM changed');
      html = sha(markup);
      afterEdit ??= edited;
      for (const field of ['wire', 'model', 'dom']) {
        if (!edited[field] || edited[field] !== afterEdit[field])
          throw Error(`Post-edit ${field} changed in ${key} trial ${i + 1}`);
      }
      if (i >= 2) results[key].push(timing);
      await page.close();
    }
  const evidence = {
    revision, structured, reopen, replay, heap, edits, layout, blank, highlights, deleted, snapshot: snapshot && sha(snapshot),
    chromium: browser.version(),
    wireAndDOM: html,
    afterEdit,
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
  evidence.paired = Object.fromEntries(Object.keys(results.base[0]).map(field => {
    const deltas = results.base.map((row, i) => results.candidate[i][field] - row[field]).sort((a, b) => a - b);
    return [field, { medianCandidateMinusBase: (deltas[4] + deltas[5]) / 2, lower: deltas.filter(d => d < 0).length, pairs: deltas.length }];
  }));
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await browser.close();
}
