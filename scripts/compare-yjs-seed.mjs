import { build } from 'vite';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';

import { relative, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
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
const decoder = process.argv.includes('--decoder');
const profile = process.argv.includes('--profile');
if (profile && (!compareReplay || process.argv.includes('--heap'))) throw Error('Use --profile with --compare-replay and without --heap.');
if (decoder && (!reopen || stock || compareReplay || highlights))
  throw Error('Use --decoder with a revision and --reopen, without --stock, --compare-replay or --highlights.');
const heap = process.argv.includes('--heap');
const edits = process.argv.includes('--edits');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const structured = process.argv.includes('--structured');
const wideClient = process.argv.includes('--wide-client');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const head = git('rev-parse', 'HEAD');
const baseline = compareReplay ? head : process.argv[2] || '24c98be1';
if (compareReplay && process.argv.slice(2).some(arg => !arg.startsWith('--')))
  throw Error('--compare-replay uses one current bundle. Omit the baseline revision.');
if (!/^[0-9a-f]{7,40}$/.test(baseline)) throw Error('Pass the baseline commit hash.');
const revision = git('rev-parse', '--verify', baseline + '^{commit}');
const entry = resolve('scripts/fresh-room-probe.mjs');
const sources = compareReplay ? [] : decoder ? ['src/yjs/checkpoint-decoder.ts']
  : highlights ? ['src/core/decoration.ts', 'src/view/dom-renderer.ts', 'src/view/view.ts']
  : ['document', 'adapter', 'text', 'nodes'].map(name => 'src/yjs/retained-' + name + '.ts');
const identity = {
  head, dirty: Boolean(git('status', '--porcelain', '--', 'src', 'scripts/fresh-room-probe.mjs', 'pnpm-lock.yaml')),
  probe: sha(readFileSync(entry)), runner: sha(readFileSync(new URL(import.meta.url))),
  lockfile: sha(readFileSync('pnpm-lock.yaml')), node: process.version, platform: process.platform,
  baselineOverrides: {},
};
const code = {};
for (const mode of compareReplay ? ['candidate'] : ['base', 'candidate']) {
  const out = await build({
    configFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'compare',
        load(id) {
          if (mode !== 'base') return;
          const path = relative(process.cwd(), id).replaceAll('\\', '/');
          if (!sources.includes(path)) return;
          const source = execFileSync('git', ['show', revision + ':' + path], { encoding: 'utf8' });
          identity.baselineOverrides[path] = { base: sha(source), candidate: sha(readFileSync(path)) };
          return source;
        },
      },
    ],
    build: {
      write: false,
      minify: !profile,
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
const samples = { base: {}, candidate: {} };
async function instrument(page, key) {
  const session = await page.context().newCDPSession(page);
  await session.send('Profiler.enable');
  await session.send('Profiler.setSamplingInterval', { interval: 150 });
  await page.evaluate(() => { window.roomProfile = true; });
  const phases = new Set(['replay', 'model', 'mount']);
  if (layout) phases.add('layout');
  if (edits) {
    phases.add('firstEdit');
    phases.add('secondEdit');
  }
  session.on('Profiler.consoleProfileFinished', ({ title, profile }) => {
    if (!phases.delete(title)) return;
    const counts = samples[key][title] ??= new Map();
    for (const { callFrame, hitCount } of profile.nodes) {
      if (!hitCount) continue;
      const name = (callFrame.functionName || '(anonymous)') + ':' + (callFrame.lineNumber + 1);
      counts.set(name, (counts.get(name) ?? 0) + hitCount);
    }
  });
  return async () => {
    await session.send('Profiler.disable');
    await session.detach();
    if (phases.size) throw Error('Missing room CPU profile phase: ' + [...phases].join(', '));
  };
}
let html, snapshot, afterEdit;
try {
  if (reopen) {
    const source = await browser.newPage();
    await source.addScriptTag({ content: code.base });
    const encoded = await source.evaluate(([enabled, empty, remove, wide]) =>
      window.probe(enabled, 'seed', false, false, false, empty, false, remove, wide), [structured, blank, deleted, wideClient]);
    snapshot = Buffer.from(encoded, 'base64');
    await source.close();
  }
  for (let i = 0; i < (profile ? 5 : 12); i++)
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
      const finish = profile && await instrument(page, key);
      const { html: markup, afterEdit: edited, ...timing } = await page.evaluate(
        ([enabled, mode, retain, typeTwice, measureLayout, empty, marked, wide]) =>
          window.probe(enabled, mode, retain, typeTwice, measureLayout, empty, marked, false, wide),
        [structured, replay[key], heap, edits, layout, blank, highlights, wideClient],
      );
      if (finish) await finish();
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
    revision, identity, structured, reopen, replay, heap, edits, layout, blank, highlights, deleted, wideClient, snapshot: snapshot && sha(snapshot),
    chromium: browser.version(),
    wireAndDOM: html,
    afterEdit,
    base: sha(code.base),
    candidate: sha(code.candidate),
    ...(profile ? { samples, samplingIntervalUs: 150, trials: 5 } : { results }),
  };

  if (profile) {
    // Profiling interrupts the main thread. Never report these as release timings.
    console.log(JSON.stringify(evidence, (_, value) => value instanceof Map
      ? Object.fromEntries([...value].sort((a, b) => b[1] - a[1])) : value, 2));
  } else {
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
  }
} finally {
  await browser.close();
}
