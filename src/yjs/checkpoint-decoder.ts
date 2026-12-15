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
    if (length >= 7 && length <= 34 && bytes[start + 1] === 91 && bytes[end] === 93) {
      let pos = start + 2;
      const values: number[] = [];
      while (values.length < 3) {
        const from = pos;
        let value = 0;
        while (pos < end && bytes[pos] >= 48 && bytes[pos] <= 57) value = value * 10 + (bytes[pos++] - 48);
        if (pos === from || pos - from > 10 || pos - from > 1 && bytes[from] === 48) break;
        values.push(value);
        if (values.length === 3 && pos === end) {
          decoder.pos = end + 1;
          return values;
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
      // A fresh placement has two string fields and a one-byte seed
      // token. Check the complete tag and key bytes before advancing.
      const bytes = decoder.arr;
      // Wire order: [2, "id"] or [6, "parent"], [119, length, value],
      // [5, "token"], [119, 1, "s"]. Only value needs UTF-8 decoding.
      const id = bytes[start + 2] === 2 && bytes[start + 3] === 105 && bytes[start + 4] === 100;
      const parent = bytes[start + 2] === 6 && bytes[start + 3] === 112 && bytes[start + 4] === 97
        && bytes[start + 5] === 114 && bytes[start + 6] === 101 && bytes[start + 7] === 110 && bytes[start + 8] === 116;
      const tag = start + (id ? 5 : 9), length = bytes[tag + 1], next = tag + 2 + length;
      if ((id || parent) && bytes[tag] === 119 && length < 128 && bytes[next] === 5
        && bytes[next + 1] === 116 && bytes[next + 2] === 111 && bytes[next + 3] === 107
        && bytes[next + 4] === 101 && bytes[next + 5] === 110 && bytes[next + 6] === 119
        && bytes[next + 7] === 1 && bytes[next + 8] === 115) {
        decoder.pos = tag + 1;
        const value = this.readString();
        decoder.pos = next + 9;
        return id ? { id: value, token: 's' } : { parent: value, token: 's' };
      }
      decoder.pos += 2;
      const key = this.readString();
      if ((key === 'id' || key === 'parent' || key === 'field') && decoder.arr[decoder.pos++] === 119) {
        const value = this.readString();
        const second = this.readString();
        const tag = decoder.arr[decoder.pos++];
        // lib0 boolean tags. Only the exact layout shape has this meaning.
        if (key === 'field') {
          if (second === 'empty' && (tag === 120 || tag === 121)) return { field: value, empty: tag === 120 };
        } else if (second === 'token' && tag === 119) {
          const token = this.readString();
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
      let i = 0;
      while (i < length && bytes[offset + i] === bytes[previous.offset + i]) i++;
      if (i === length) {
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
