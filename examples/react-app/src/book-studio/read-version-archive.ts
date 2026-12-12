import { ZipPassThrough } from 'fflate';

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
  for (const [position, item] of index.versions.entries()) {
    const name = 'version-' + String(position + 1).padStart(4, '0') + '.fbook';
    requireBackup(item?.file === name && entries.has(name) && typeof item.label === 'string'
      && item.label.length <= 100 && typeof item.saved === 'string' && Number.isFinite(Date.parse(item.saved)));
    choices.push({ name, label: (position + 1) + '. ' + item.label + ' · ' + new Date(item.saved).toLocaleString() });
  }
  return { choices, read };
}
