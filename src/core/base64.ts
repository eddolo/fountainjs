const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1] ?? 0;
    const third = bytes[index + 2] ?? 0;
    const value = (first << 16) | (second << 8) | third;
    output += BASE64[(value >>> 18) & 63];
    output += BASE64[(value >>> 12) & 63];
    output += index + 1 < bytes.length ? BASE64[(value >>> 6) & 63] : '=';
    output += index + 2 < bytes.length ? BASE64[value & 63] : '=';
  }
  return output;
}

export function decodeBase64(source: string): Uint8Array | undefined {
  const value = source.replace(/\s+/g, '');
  if (!value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return undefined;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const output = new Uint8Array((value.length / 4) * 3 - padding);
  let cursor = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = BASE64.indexOf(value[index]!);
    const b = BASE64.indexOf(value[index + 1]!);
    const c = value[index + 2] === '=' ? 0 : BASE64.indexOf(value[index + 2]!);
    const d = value[index + 3] === '=' ? 0 : BASE64.indexOf(value[index + 3]!);
    if (a < 0 || b < 0 || c < 0 || d < 0) return undefined;
    const packed = (a << 18) | (b << 12) | (c << 6) | d;
    if (cursor < output.length) output[cursor++] = (packed >>> 16) & 255;
    if (cursor < output.length) output[cursor++] = (packed >>> 8) & 255;
    if (cursor < output.length) output[cursor++] = packed & 255;
  }
  return output;
}
