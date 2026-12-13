// Reconstruct both native rooms independently from the archived browser inputs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as Y from 'yjs';

const [summaryPath, captures] = process.argv.slice(2);
const { variant, codec, word, results } = JSON.parse(await readFile(summaryPath, 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
assert.ok(codec === 'v1' || codec === 'v2');
assert.match(variant, /^[a-f0-9]{40}$/);
assert.ok(word.length && results.length);
for (const size of new Set(results.map(result => result.size))) {
  const rows = results.filter(result => result.size === size);
  assert.deepEqual(rows.map(row => row.engine).sort(), ['fountain', 'tiptap']);
  for (const row of rows) assert.deepEqual(row.inputs.map(input => input.index), [0, size - 1]);
}
const rooms = [];
for (const { engine, size, inputs } of results) for (const input of inputs) {
  const key = [engine, size, input.index].join('-');
  const base = join(captures, key);
  const source = await readFile(base + '.bin');
  const seed = codec === 'v2' ? Y.convertUpdateFormatV1ToV2(source) : source;
  const { updates, json, vector } = JSON.parse(await readFile(base + '.json', 'utf8'));
  assert.equal(seed.length, input.seedBytes);
  assert.equal(hash(seed), input.seedHash);
  assert.equal(hash(JSON.stringify(updates)), input.wireHash);
  assert.equal(hash(JSON.stringify(json)), input.jsonHash);
  assert.equal(updates.length, word.length);
  assert.equal(json.content.length, size);
  for (const [i, paragraph] of json.content.entries()) {
    assert.equal(paragraph.type, 'paragraph');
    assert.equal(paragraph.content.map(node => node.text).join(''), 'Paragraph ' + i + (i === input.index ? word : ''));
  }

  const doc = new Y.Doc();
  try {
    (codec === 'v2' ? Y.applyUpdateV2 : Y.applyUpdate)(doc, seed);
    const roots = new Map([...doc.share].map(([name, type]) => [type, name]));
    const counts = Object.create(null);
    let items = 0;
    for (const chain of doc.store.clients.values()) for (const item of chain) {
      if (!(item instanceof Y.Item)) continue;
      let type = item.parent;
      while (type._item) type = type._item.parent;
      const name = roots.get(type);
      assert.ok(name);
      counts[name] = (counts[name] ?? 0) + 1;
      items++;
    }
    for (const bytes of updates) Y.applyUpdate(doc, Uint8Array.from(bytes));
    assert.equal(doc.store.pendingStructs, null);
    assert.equal(doc.store.pendingDs, null);
    assert.deepEqual([...Y.encodeStateVector(doc)], vector);
    rooms.push({ key, items, counts });
  } finally { doc.destroy(); }
}
console.log(JSON.stringify({ variant, rooms }, null, 2));
