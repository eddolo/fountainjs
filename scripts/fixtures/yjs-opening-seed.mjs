import { createHash } from 'node:crypto';
import { mock } from 'node:test';

// Synchronous synthetic writer only. Do not reuse this identity in live rooms.
export function seedOpeningRoom(source, write) {
  source.clientID = 123456789;
  // Keep the synthetic snapshot byte-identical across builds. Restore real
  // IDs before testing independent peers, even if the seed writer throws.
  let sequence = 0;
  const ids = mock.method(globalThis.crypto, 'randomUUID', () => {
    const hex = createHash('sha256').update('room-benchmark-' + sequence++).digest('hex');
    return [hex.slice(0, 8), hex.slice(8, 12), '4' + hex.slice(13, 16), 'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
  });
  try {
    return write();
  } finally {
    ids.mock.restore();
  }
}
