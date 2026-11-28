import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';

const [baselineDir, baselineBuild, candidateDir, candidateBuild, checkpointStem, output] = process.argv.slice(2);
assert.ok(baselineDir && baselineBuild && candidateDir && candidateBuild && checkpointStem && output, 'Supply both authority build paths with their source IDs, a checkpoint file stem and an output path.');
const initial = {
  manifest: JSON.parse(await readFile(checkpointStem + '.json', 'utf8')),
  update: new Uint8Array(await readFile(checkpointStem + '.bin')),
};
async function load(build) {
  const read = name => import(pathToFileURL(resolve(build, name + '.js')).href);
  const api = Object.assign({}, ...await Promise.all(['engine', 'adapter', 'checkpoint', 'authority', 'sqlite'].map(read)));
  const hash = createHash('sha256');
  for (const name of (await readdir(build)).filter(name => name.endsWith('.js')).sort()) hash.update(name).update(await readFile(resolve(build, name)));
  return { api, sha256: hash.digest('hex') };
}
function editor(api, document) {
  const kit = api.composeExtensions([...api.StarterKit.extensions.filter(ext => ext.name !== 'history'),
    api.createRetainedYjsCollaborationExtension({ document, user: { id: 'author', name: 'Author', color: '#5566aa' } })]);
  const editor = api.createEditor({ schema: kit.schema, plugins: kit.plugins });
  assert.equal(api.getCollaborationState(editor).status, 'connected');
  return editor;
}
const baseline = await load(baselineDir), candidate = await load(candidateDir);
const writer = new Y.Doc();
Y.applyUpdate(writer, initial.update);
const author = editor(baseline.api, writer), updates = [];
try {
  const path = [2500, 0];
  for (const letter of 'abcd') {
    const before = Y.encodeStateVector(writer);
    assert.equal(author.dispatch(author.createTransaction().insertText(path, 0, letter)), true);
    updates.push(Y.encodeStateAsUpdate(writer, before));
  }
  const expected = author.getJSON(), runs = [];
  const updateHashes = updates.map(item => createHash('sha256').update(item).digest('hex'));
  for (const name of ['baseline', 'candidate', 'candidate', 'baseline']) {
    const { api, sha256 } = name === 'baseline' ? baseline : candidate;
    const driver = new Y.Doc();
    Y.applyUpdate(driver, initial.update);
    const client = editor(api, driver), schema = client.state.schema;
    const file = resolve(dirname(output), 'room-' + randomUUID() + '.sqlite');
    const repository = new api.SQLiteRetainedRoomRepository(file);
    const room = new api.CoordinatedDocumentRoom(repository, 'authority:checkpoint-benchmark', schema, initial.manifest.schemaVersion);
    const measurements = [];
    try {
      let saved = await room.initialize(initial);
      for (const [index, update] of updates.entries()) {
        const start = performance.now();
        saved = await room.write({ epoch: saved.epoch, protocol: 'retained', update });
        measurements.push({ ms: performance.now() - start, revision: saved.revision, documentSha256: saved.checkpoint.manifest.documentSha256,
          checkpointSha256: saved.checkpoint.manifest.checkpointSha256 });
        assert.equal(saved.revision, index + 1);
      }
      const duplicate = await room.write({ epoch: saved.epoch, protocol: 'retained', update: updates.at(-1) });
      assert.equal(duplicate.revision, saved.revision);
      assert.equal(duplicate.checkpoint.manifest.checkpointSha256, saved.checkpoint.manifest.checkpointSha256);
      const restored = await api.restoreRetainedCheckpoint(saved.checkpoint, schema, initial.manifest.schemaVersion);
      try { assert.deepEqual(restored.baseDocument.toJSON(), expected); }
      finally { restored.document.destroy(); }
    } finally { client.destroy(); driver.destroy(); repository.close(); await rm(file, { force: true }); }
    runs.push({ name, build: name === 'baseline' ? baselineBuild : candidateBuild, sha256, measurements });
    console.log(name, measurements.slice(1).map(x => x.ms.toFixed(0)).join(', '));
  }
  for (const { measurements } of runs) {
    assert.deepEqual(measurements.map(x => x.checkpointSha256), runs[0].measurements.map(x => x.checkpointSha256));
  }
  await writeFile(output, JSON.stringify({ node: process.version, checkpointSha256: initial.manifest.checkpointSha256, updateHashes, runs }, null, 2) + '\n');
} finally { author.destroy(); writer.destroy(); }
