import { Zip, ZipPassThrough } from 'fflate';
import { readBook, type Book } from './project';

// Keep each snapshot a standalone project. Read one version at a time and
// store completed chunks as immutable blobs instead of buffering all books.
export async function versionArchive<T extends [string, number, string, string]>(
  draft: Book | undefined, keys: readonly T[], load: (key: T) => Promise<Book>
) {
  const parts: Blob[] = [];
  let finished = false;
  let size = 0;
  const zip = new Zip((error, data, final) => {
    if (error) throw error;
    size += data.byteLength;
    if (size >= 0xffffffff) throw Error('ZIP size limit reached.');
    parts.push(new Blob([Uint8Array.from(data)]));
    finished = final;
  });
  const encoder = new TextEncoder();
  function add(name: string, value: unknown) {
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(encoder.encode(JSON.stringify(value)), true);
  }
  if (keys.length + Number(!!draft) + 1 >= 65535) throw Error('Too many ZIP entries.');
  if (draft) add('current.fbook', readBook(draft));
  const versions = [];
  for (const [index, key] of keys.entries()) {
    const saved = await load(key);
    // Names and titles can repeat and may contain path separators.
    const file = 'version-' + String(index + 1).padStart(4, '0') + '.fbook';
    add(file, saved);
    versions.push({ file, label: key[3], saved: new Date(key[1]).toISOString(), title: saved.title });
  }
  add('index.json', { current: draft ? 'current.fbook' : null, versions });
  zip.end();
  if (!finished) throw Error('Incomplete archive.');
  return new Blob(parts, { type: 'application/zip' });
}
