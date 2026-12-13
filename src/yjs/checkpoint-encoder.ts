import { encodeStateAsUpdate, encodeStateAsUpdateV2, UpdateEncoderV1, type Doc } from 'yjs';

// Retained rooms repeat short map names and ASCII identifiers. Write the
// one-byte length and payload in place when they fit the current lib0 chunk.
// Leave the cursor untouched on fallback so stock V1 overwrites any prefix.
class ComparisonEncoder extends UpdateEncoderV1 {
  override writeString(value: string): void {
    const buffer = this.restEncoder.cbuf, start = this.restEncoder.cpos;
    if (typeof value === 'string' && value.length < 128 && buffer && start + value.length < buffer.length) {
      for (let i = 0; i < value.length; i++) {
        const byte = value.charCodeAt(i);
        if (byte > 127) return super.writeString(value);
        buffer[start + i + 1] = byte;
      }
      buffer[start] = value.length;
      this.restEncoder.cpos = start + value.length + 1;
    } else super.writeString(value);
  }

  override writeKey(key: string): void { this.writeString(key); }
}

// Only for checking a complete room against an existing V1 snapshot. Yjs
// dispatches pending-update merges by exact encoder constructor identity.
export function comparisonBytes(document: Doc, expected: Uint8Array): Uint8Array {
  if (expected.length < 64 * 1024 || document.store.pendingDs || document.store.pendingStructs) {
    return encodeStateAsUpdate(document);
  }
  return encodeStateAsUpdateV2(document, undefined, new ComparisonEncoder());
}
