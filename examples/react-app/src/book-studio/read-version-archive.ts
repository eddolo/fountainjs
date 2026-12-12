import { ZipPassThrough } from 'fflate';
import { recoverImportedTitles } from './import-manuscript';
import { openProjectFile } from './project-file';
import { versions, type VersionKey } from './version-store';
import type { Draft } from './library';

// Studio writes stored ZIP32 entries with data descriptors. Read the central
// directory once, then slice just the index and the requested project.
function requireBackup(ok: unknown): asserts ok {
  if (!ok) throw Error('This is not an intact Book Studio backup. Extract the ZIP and open a readable .fbook file instead.');
}

export async function readVersionArchive(file: File, signal: AbortSignal) {
  async function view(offset: number, length: number) {
    signal.throwIfAborted();
    requireBackup(offset >= 0 && offset + length <= file.size);
    const bytes = await file.slice(offset, offset + length).arrayBuffer();
    signal.throwIfAborted();
    return new DataView(bytes);
  }
  const footer = await view(file.size - 22, 22);
  const count = footer.getUint16(10, true);
  const start = footer.getUint32(16, true);
  const length = footer.getUint32(12, true);
  requireBackup(footer.getUint32(0, true) === 0x06054b50 && !footer.getUint32(4, true)
    && count === footer.getUint16(8, true) && count >= 2 && !footer.getUint16(20, true)
    && start + length === file.size - 22 && length <= count * 65);
  const directory = await view(start, length);
  const entries = new Map<string, { offset: number; size: number; crc: number }>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let cursor = 0, next = 0;
  for (let i = 0; i < count; i++) {
    requireBackup(cursor + 46 <= length && directory.getUint32(cursor, true) === 0x02014b50);
    const size = directory.getUint32(cursor + 24, true);
    const nameLength = directory.getUint16(cursor + 28, true);
    requireBackup(directory.getUint16(cursor + 8, true) === 8 && !directory.getUint16(cursor + 10, true)
      && directory.getUint32(cursor + 20, true) === size && !directory.getUint32(cursor + 30, true)
      && directory.getUint32(cursor + 42, true) === next && cursor + 46 + nameLength <= length);
    const name = decoder.decode(new Uint8Array(directory.buffer, cursor + 46, nameLength));
    requireBackup(/^(current\.fbook|version-[0-9]{4,5}\.fbook|index\.json)$/.test(name) && !entries.has(name));
    entries.set(name, { offset: next, size, crc: directory.getUint32(cursor + 16, true) });
    next += 30 + nameLength + size + 16;
    cursor += 46 + nameLength;
  }
  requireBackup(next === start && cursor === length);

  async function read(name: string) {
    const entry = entries.get(name);
    requireBackup(entry);
    const { offset, size, crc } = entry;
    const header = await view(offset, 30 + name.length);
    requireBackup(header.getUint32(0, true) === 0x04034b50 && header.getUint32(6, true) === 8
      && header.getUint32(26, true) === name.length && decoder.decode(new Uint8Array(header.buffer, 30)) === name);
    const begin = offset + header.byteLength;
    const checksum = new ZipPassThrough(name);
    checksum.ondata = () => {};
    for (let pos = 0; pos < size; pos += 1024 * 1024) {
      const chunk = await view(begin + pos, Math.min(1024 * 1024, size - pos));
      checksum.push(new Uint8Array(chunk.buffer), pos + chunk.byteLength === size);
    }
    if ((checksum.crc >>> 0) !== crc) throw Error('The backup checksum failed for ' + name + '. Try another version.');
    return new File([file.slice(begin, begin + size)], name, { type: 'application/json' });
  }

  requireBackup((entries.get('index.json')?.size ?? Infinity) <= 64 * 1024 * 1024);
  const index = JSON.parse(decoder.decode(await (await read('index.json')).arrayBuffer()));
  const current = entries.has('current.fbook');
  requireBackup(index?.current === (current ? 'current.fbook' : null) && Array.isArray(index.versions)
    && index.versions.length === count - 1 - Number(current));
  const choices = current ? [{ name: 'current.fbook', label: 'Current draft' }] : [];
  const history: { name: string; label: string; saved: number }[] = [];
  for (const [position, item] of index.versions.entries()) {
    const name = 'version-' + String(position + 1).padStart(4, '0') + '.fbook';
    requireBackup(item?.file === name && entries.has(name) && typeof item.label === 'string'
      && item.label.length <= 100 && typeof item.saved === 'string' && Number.isFinite(Date.parse(item.saved)));
    history.push({ name, label: item.label, saved: Date.parse(item.saved) });
    choices.push({ name, label: (position + 1) + '. ' + item.label + ' · ' + new Date(item.saved).toLocaleString() });
  }
  async function restore(db: IDBDatabase, progress: (position: number) => void): Promise<Draft> {
    const load = async (name: string) => recoverImportedTitles(await openProjectFile(await read(name), signal));
    // A recovery archive has no current draft. Start it at the newest snapshot.
    const source = await load(choices[0].name);
    const id = crypto.randomUUID();
    const copy = (book: typeof source) => ({ ...book, id, publicationId: book.publicationId ?? book.id });
    const draft: Draft = { book: copy(source), revision: 1, updated: Date.now() };
    let written = 0;
    try {
      for (const [i, item] of history.entries()) {
        progress(i + 1);
        const snapshot = !current && !i ? source : await load(item.name);
        signal.throwIfAborted();
        if (snapshot.id !== source.id) throw Error('This backup contains versions of different manuscripts.');
        // Keys sort newest first, including versions saved in the same millisecond.
        const key: VersionKey = [id, item.saved, String(history.length - i).padStart(5, '0'), item.label];
        await versions('readwrite', store => store.add(copy(snapshot), key));
        written++;
      }
      signal.throwIfAborted();
      // Publish the new ID only after its history exists. Never overwrite a draft.
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('books', 'readwrite');
        tx.objectStore('books').add(draft);
        const cancel = () => { try { tx.abort(); } catch { /* Commit already started. */ } };
        signal.addEventListener('abort', cancel, { once: true });
        tx.oncomplete = () => { signal.removeEventListener('abort', cancel); resolve(); };
        tx.onabort = () => { signal.removeEventListener('abort', cancel); reject(tx.error ?? Error('Could not save the restored draft.')); };
      });
      return draft;
    } catch (error) {
      if (written) await versions('readwrite', store => store.delete(IDBKeyRange.bound([id], [id, []])));
      throw error;
    }
  }
  return { choices, read, restore, current, count: history.length };
}
