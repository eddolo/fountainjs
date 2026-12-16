import { createID, applyUpdate, applyUpdateV2, UpdateDecoderV1, type Doc } from 'yjs';

// Only for isolated input owned by the replay operation. The decoder
// and its bounded table die with this update. Never share offsets across
// buffers or use this on a provider's mutable input.
export class CheckpointDecoder extends UpdateDecoderV1 {
  private readonly slots = new Array<{ offset: number; length: number; value: string } | undefined>(256);

  // Read both unsigned varints locally. A fifth byte above 15 would
  // overflow 32 bits. Leave the cursor untouched for wider or truncated
  // references so stock Yjs handles them with its usual limits and errors.
  override readLeftID() {
    const decoder = this.restDecoder;
    let pos = decoder.pos, client: number | undefined;
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = decoder.arr[pos++];
      if (shift === 28 && byte > 15) break;
      value |= (byte & 127) << shift;
      if (byte < 128) {
        if (client !== undefined) {
          decoder.pos = pos;
          return createID(client, value >>> 0);
        }
        client = value >>> 0;
        value = 0;
        shift = -7;
      }
    }
    return super.readLeftID();
  }

  // Yjs V1 stores embeds and format values as JSON strings. Reuse only
  // the string (including repeated null resets), never a parsed object.
  override readJSON(): unknown {
    // A retained style reference is a JSON array of three unsigned
    // integers. Avoid constructing the intermediate UTF-8 string only
    // for this exact grammar. Other JSON still goes through JSON.parse.
    const decoder = this.restDecoder, bytes = decoder.arr, start = decoder.pos;
    const length = bytes[start], end = start + length;
    if (length <= 34 && bytes[start + 1] === 91 && bytes[end] === 93) {
      let pos = start + 2;
      // The decoded triple stays attached to its Yjs format item. Avoid
      // growing a backing store with spare capacity for every text run.
      let client = 0, clock = 0;
      for (let i = 0; i < 3; i++) {
        const from = pos;
        let value = 0;
        // The closing bracket above terminates the digit scan even on a short array.
        while (bytes[pos] >= 48 && bytes[pos] <= 57) value = value * 10 + (bytes[pos++] - 48);
        if (pos === from || pos - from > 10 || pos - from > 1 && bytes[from] === 48) break;
        if (!i) client = value;
        else if (i === 1) clock = value;
        else if (pos === end) {
          decoder.pos = end + 1;
          return [client, clock, value];
        }
        if (bytes[pos++] !== 44) break;
      }
    }
    const value = this.readString();
    if (value === 'null') return null;
    // Fresh object per boundary. Escapes, additional keys and custom IDs
    // outside the compact alphabet must keep the stock JSON semantics.
    const marker = /^\{"\$fountain:partition":"([\w-]+)"\}$/u.exec(value);
    return marker ? { '$fountain:partition': marker[1] } : JSON.parse(value);
  }

  override readKey(): string { return this.readString(); }

  override readAny(): unknown {
    // lib0's V1 string tag precedes the same var-length UTF-8 payload.
    const decoder = this.restDecoder;
    const start = decoder.pos;
    // References, placements and text layouts use two-field objects (tag 118).
    // Reuse decoded strings only for these exact shapes. On any other
    // layout rewind to the original tag and defer to the stock decoder.
    if (decoder.arr[start] === 118 && decoder.arr[start + 1] === 2) {
      decoder.pos += 2;
      const key = this.readString();
      if ((key === 'id' || key === 'parent' || key === 'field') && decoder.arr[decoder.pos++] === 119) {
        const value = this.readString();
        // The initial placement token is a one-byte string. Route its key
        // through the same validated UTF-8 reader as later placements.
        const second = this.readString();
        const tag = decoder.arr[decoder.pos++];
        // lib0 boolean tags. Only the exact layout shape has this meaning.
        if (key === 'field') {
          if (second === 'empty' && (tag === 120 || tag === 121)) return { field: value, empty: tag === 120 };
        } else if (second === 'token' && tag === 119) {
          const seed = decoder.arr[decoder.pos] === 1 && decoder.arr[decoder.pos + 1] === 115;
          const token = seed ? 's' : this.readString();
          if (seed) decoder.pos += 2;
          return key === 'id' ? { id: value, token } : { parent: value, token };
        }
      }
      decoder.pos = start;
    }
    if (decoder.arr[decoder.pos] !== 119) return super.readAny();
    decoder.pos++;
    return this.readString();
  }

  override readString(): string {
    const decoder = this.restDecoder;
    const bytes = decoder.arr, start = decoder.pos, length = bytes[start];
    // Leave empty strings, multi-byte lengths and truncated data to Yjs.
    if (!(length > 0 && length < 128 && start + length < bytes.length)) return super.readString();
    const offset = start + 1;
    // Plural map names can agree on the first, middle and last byte
    // (e.g. fountain-text:owners and fountain-text:styles). Mix in the
    // penultimate byte too. For a one-byte string this is the length.
    const slot = (length * 31 ^ bytes[offset] ^ bytes[start + length] * 7
      ^ bytes[start + length - 1] * 31 ^ bytes[offset + (length >> 1)]) & 255;
    const previous = this.slots[slot];
    if (previous?.length === length) {
      // Retained IDs and partition markers have long common prefixes.
      // Compare from the changing end, still checking every byte on a hit.
      let i = length - 1;
      while (i >= 0 && bytes[offset + i] === bytes[previous.offset + i]) i--;
      if (i < 0) {
        decoder.pos = offset + length;
        return previous.value;
      }
    }
    // Retained IDs and their serialized partition, leaf and clock records
    // usually fit in 64 bytes. Keep the cursor at the length prefix until
    // every byte has been checked for ASCII.
    let value: string;
    if (length <= 64) {
      let i = offset;
      value = '';
      // Decode full ASCII groups together. A mixed group falls through to
      // the tail check, which delegates the whole string to Yjs on non-ASCII.
      for (; i + 8 <= offset + length; i += 8) {
        const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2], d = bytes[i + 3];
        const e = bytes[i + 4], f = bytes[i + 5], g = bytes[i + 6], h = bytes[i + 7];
        if ((a | b | c | d | e | f | g | h) >= 128) break;
        value += String.fromCharCode(a, b, c, d, e, f, g, h);
      }
      for (; i < offset + length && bytes[i] < 128; i++) value += String.fromCharCode(bytes[i]);
      if (i === offset + length) decoder.pos = i;
      else value = super.readString();
    } else value = super.readString();
    if (previous) {
      previous.offset = offset;
      previous.length = length;
      previous.value = value;
    } else this.slots[slot] = { offset, length, value };
    return value;
  }
}

// Callers own the complete buffer for the duration of decoding. Passing the
// V1 decoder explicitly keeps both snapshots and admission deltas in V1.
export function applyOwnedV1(document: Doc, bytes: Uint8Array, origin: unknown = null): void {
  if (bytes.length >= 64 * 1024) applyUpdateV2(document, bytes, origin, CheckpointDecoder);
  else applyUpdate(document, bytes, origin);
}
