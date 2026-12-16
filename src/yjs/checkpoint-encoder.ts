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

  // V1 encodes JSON as a string, including the format reset "null".
  override writeJSON(value: unknown): void { this.writeString(JSON.stringify(value)); }

  // lib0's Any object and string tags. Retained placements and text layout
  // repeat short keys. Keep native key order and delegate every other tag.
  override writeAny(value: unknown): void {
    if (typeof value === 'string') {
      this.writeInfo(119);
      this.writeString(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Uint8Array)) {
      const keys = Object.keys(value);
      this.writeInfo(118);
      this.writeLen(keys.length);
      for (const key of keys) {
        this.writeString(key);
        this.writeAny((value as Record<string, unknown>)[key]);
      }
    } else super.writeAny(value);
  }
}

// Private full-history comparisons only. A reference snapshot gives a size
// hint, never a proof of equality. Pending-update merges depend on Yjs's
// exact encoder constructor identity and must use the stock encoder.
export function comparisonBytes(document: Doc, reference: Uint8Array): Uint8Array {
  if (reference.length < 64 * 1024 || document.store.pendingDs || document.store.pendingStructs) {
    return encodeStateAsUpdate(document);
  }
  return encodeStateAsUpdateV2(document, undefined, new ComparisonEncoder());
}
