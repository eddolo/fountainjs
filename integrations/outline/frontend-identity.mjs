import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const sha256 = value => createHash('sha256').update(value).digest('hex');

/** Hash the entire served frontend, including the manifest and static files. */
export async function hashOutlineFrontend(root) {
  const tree = createHash('sha256');
  async function visit(directory, prefix) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    for (const entry of entries) {
      const path = join(directory, entry.name);
      const key = prefix + entry.name;
      if (entry.isDirectory()) await visit(path, key + '/');
      else if (entry.isFile()) tree.update(JSON.stringify([key, sha256(await readFile(path))]) + '\n');
      else throw new Error('Unexpected file in Outline frontend: ' + key);
    }
  }
  await visit(root, '');
  return tree.digest('hex');
}
