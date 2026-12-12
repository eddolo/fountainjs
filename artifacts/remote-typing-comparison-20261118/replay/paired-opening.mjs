// Compare two completed run.mjs reports with identical inputs and opposite engine order.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const paths = process.argv.slice(2);
assert.ok(paths.length === 2 || paths.length === 3, 'Supply two report.json paths and optionally a previous paired summary');
const reference = paths.length === 3 ? JSON.parse(await readFile(paths.pop(), 'utf8')) : undefined;
const [a, b] = await Promise.all(paths.map(async path => JSON.parse(await readFile(path, 'utf8'))));
const { variant, codec, browser, bundles, word, warmupPerTrial } = a;
assert.ok(variant && browser && bundles.length && word && codec && Number.isInteger(warmupPerTrial)
  && warmupPerTrial >= 0 && warmupPerTrial < word.length);
for (const bundle of bundles) assert.match(bundle.sha256, /^[a-f0-9]{64}$/);
for (const field of ['variant', 'codec', 'browser', 'bundles', 'word', 'warmupPerTrial'])
  assert.deepEqual(a[field], b[field], 'Mismatched ' + field);
assert.deepEqual(a.engines, ['fountain', 'tiptap']);
assert.deepEqual(b.engines, ['tiptap', 'fountain']);
const sizes = [...new Set(a.cases.map(c => c.size))];
assert.ok(sizes.length);
for (const run of [a, b]) {
  assert.deepEqual(run.errors, []);
  const expected = sizes.flatMap(size => [0, size - 1].flatMap(index =>
    run.engines.map(engine => [size, index, engine])));
  assert.deepEqual(run.cases.map(c => [c.size, c.index, c.engine]), expected, 'Incomplete or unordered replay');
}
const median = values => {
  assert.ok(values.length && values.every(v => Number.isFinite(v) && v >= 0));
  const sorted = values.toSorted((x, y) => x - y);
  return +((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2).toFixed(2);
};
const results = [];
for (const size of sizes) for (const engine of a.engines) {
  const inputs = [];
  const runs = [a, b].map(run => {
    const groups = run.cases.filter(c => c.engine === engine && c.size === size);
    const trials = groups.flatMap(({ index, seedHash, wireHash, jsonHash, seedBytes, trials }, i) => {
      const input = { index, seedHash, wireHash, jsonHash, seedBytes };
      for (const hash of [seedHash, wireHash, jsonHash]) assert.match(hash, /^[a-f0-9]{64}$/);
      if (run === a) inputs.push(input);
      else assert.deepEqual(input, inputs[i], 'Different captured inputs or output');
      const mounted = trials.filter(t => t.mode === 'mounted');
      assert.equal(mounted.length, 2);
      for (const trial of mounted) {
        assert.equal(trial.samples.length, word.length);
        for (const sample of trial.samples) {
          assert.ok(Number.isFinite(sample.applyMs) && sample.applyMs >= 0);
          if (engine === 'fountain') assert.ok(sample.notifications > 0 && sample.viewSubscriberMs >= 0
            && sample.viewSubscriberMs <= sample.applyMs + 0.01);
        }
        if (engine === 'fountain') assert.ok(trial.modelOpenMs + trial.mountMs <= trial.openMs + 0.01);
      }
      return mounted;
    });
    return {
      first: run.engines[0],
      seedMs: median(trials.map(t => t.seedApplyMs)),
      editorMs: median(trials.map(t => t.openMs)),
      ...(engine === 'fountain' && {
        modelMs: median(trials.map(t => t.modelOpenMs)),
        viewMs: median(trials.map(t => t.mountMs)),
      }),
      totalMs: median(trials.map(t => t.seedApplyMs + t.openMs)),
      remoteEditMs: median(trials.flatMap(t => t.samples.slice(warmupPerTrial).map(s => s.applyMs))),
      openingSamples: trials.map(t => [t.seedApplyMs, t.openMs]),
    };
  });
  results.push({ size, engine, inputs, runs });
}
if (reference) {
  for (const field of ['codec', 'browser', 'word', 'warmupPerTrial'])
    assert.deepEqual(a[field], reference[field], 'Different reference ' + field);
  const workload = ({ size, engine, inputs }) => ({ size, engine, inputs });
  assert.deepEqual(results.map(workload), reference.results.map(workload), 'Different reference workload');
}
console.log(JSON.stringify({ variant, codec, browser, bundles, word, warmupPerTrial, results }, null, 2));
