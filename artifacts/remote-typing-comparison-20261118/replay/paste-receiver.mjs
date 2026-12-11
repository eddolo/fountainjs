import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';

const [baselinePath, candidatePath, outputPath, workload = 'paste'] = process.argv.slice(2);
assert(baselinePath && candidatePath && outputPath, 'Supply baseline dist, candidate dist, and an output JSON path.');
assert(workload === 'paste' || workload === 'first-author', 'Choose paste or first-author.');

async function load(directory) {
  const entry = name => import(pathToFileURL(resolve(directory, name)).href);
  const hash = createHash('sha256');
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.js')).sort()) {
    hash.update(name).update(await readFile(resolve(directory, name)));
  }
  return { core: await entry('index.js'), collaboration: await entry('yjs.js'), fingerprint: hash.digest('hex') };
}

const baseline = await load(baselinePath);
const candidate = await load(candidatePath);
const size = 5_000, insertAt = 2_500, count = 500;
const before = Array.from({ length: size }, (_, index) => workload === 'paste' && index === insertAt ? 'BeforeAfter' : 'Paragraph ' + index);
const pasted = Array.from({ length: count }, (_, index) => 'Pasted ' + index);
const after = [...before.slice(0, insertAt), 'Before', ...pasted, 'After', ...before.slice(insertAt + 1)];
const content = lines => ({ type: 'doc', content: lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const texts = editor => editor.state.doc.content.map(node => node.textContent);

function open(build, document, initial) {
  const { core, collaboration } = build;
  const kit = core.composeExtensions([core.CoreExtension,
    collaboration.createYjsCollaborationExtension({ document, user: { id: 'author', name: 'Author', color: '#355577' } })]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins, ...(initial && { content: content(initial) }) });
  assert.equal(core.getCollaborationState(editor).status, 'connected');
  return editor;
}

function capture() {
  const document = new Y.Doc();
  const editor = open(baseline, document, before);
  try {
    const seed = Y.encodeStateAsUpdate(document);
    if (workload === 'first-author') return captureFirstAuthor(seed);
    const basis = Y.encodeStateVector(document);
    const clipboard = editor.state.schema.nodeFromJSON(content(pasted));
    editor.dispatch(editor.createTransaction().setSelection(baseline.core.Selection.cursor([insertAt, 0], 6)));
    assert.equal(baseline.core.insertDocument(editor, clipboard), true);
    assert.deepEqual(texts(editor), after);
    return { seed, update: Y.encodeStateAsUpdate(document, basis), vector: Y.encodeStateVector(document), expected: editor.getJSON() };
  } finally {
    editor.destroy();
    document.destroy();
  }
}

function captureFirstAuthor(seed) {
  const document = new Y.Doc();
  Y.applyUpdate(document, seed);
  const editor = open(baseline, document);
  try {
    const styles = document.getMap('fountain-text:styles');
    const originalStyleCount = styles.size;
    const basis = Y.encodeStateVector(document);
    const last = before.at(-1);
    const edit = editor.createTransaction().replaceText([size - 1, 0], last.length, last.length, '!');
    assert.equal(editor.dispatch(edit), true);
    assert.equal(styles.size, originalStyleCount + 1);
    assert.deepEqual(texts(editor), [...before.slice(0, -1), last + '!']);
    return { seed, update: Y.encodeStateAsUpdate(document, basis), vector: Y.encodeStateVector(document), expected: editor.getJSON() };
  } finally {
    editor.destroy();
    document.destroy();
  }
}

const { seed, update, vector, expected } = capture();
function receive(build) {
  globalThis.gc?.();
  const document = new Y.Doc();
  Y.applyUpdate(document, seed);
  const editor = open(build, document);
  try {
    editor.dispatch(editor.createTransaction().setSelection(build.core.Selection.cursor([size - 1, 0], 4)));
    const start = performance.now();
    Y.applyUpdate(document, update);
    const applyMs = performance.now() - start;
    assert.deepEqual(editor.getJSON(), expected);
    assert.deepEqual(Y.encodeStateVector(document), vector);
    const selection = editor.state.selection;
    assert.deepEqual(selection.path, [workload === 'paste' ? size + count : size - 1, 0]);
    assert.equal(selection.from, 4);
    assert.equal(selection.to, 4);
    return applyMs;
  } finally {
    editor.destroy();
    document.destroy();
  }
}

const samples = [];
for (let repetition = 0; repetition < 7; repetition++) {
  for (const [label, build] of [['baseline', baseline], ['candidate', candidate], ['candidate', candidate], ['baseline', baseline]]) {
    samples.push({ label, applyMs: receive(build) });
  }
}
function median(label) {
  const sorted = samples.filter(sample => sample.label === label).map(sample => sample.applyMs).sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return (sorted[middle - 1] + sorted[middle]) / 2;
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {
  node: process.version,
  workload,
  baselinePackageSha256: baseline.fingerprint,
  candidatePackageSha256: candidate.fingerprint,
  paragraphs: size,
  ...(workload === 'paste' && { pastedParagraphs: count }),
  seedSha256: sha256(seed),
  updateSha256: sha256(update),
  updateBytes: update.length,
  baselineMedianMs: median('baseline'),
  candidateMedianMs: median('candidate'),
  samples,
};
await mkdir(dirname(resolve(outputPath)), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log('Median application in milliseconds', report.baselineMedianMs, report.candidateMedianMs);
