import { encodeBase64 } from './base64';

// Optional runtime capability. The headless core has no DOM type dependency.
declare const btoa: ((binary: string) => string) | undefined;

/** Identify a raster format by its byte signature. */
export function rasterType(bytes: Uint8Array) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) return 'image/gif';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return undefined;
}

// Chunk boundaries are multiples of three so only the last base64 group has padding.
export function rasterDataURL(bytes: Uint8Array, mime: string): string {
  let source = `data:${mime};base64,`;
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    const chunk = bytes.subarray(offset, offset + 24_576);
    source += typeof btoa === 'function' ? btoa(String.fromCharCode(...chunk)) : encodeBase64(chunk);
  }
  return source;
}
