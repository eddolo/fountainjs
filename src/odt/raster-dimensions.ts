/** Read only the dimensions needed to size anchored ODF images. No decoding. */
export function rasterDimensions(bytes: Uint8Array, mime: string): readonly [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0;
  if (mime === 'image/png' && bytes.length >= 24 && view.getUint32(12) === 0x49484452) {
    width = view.getUint32(16); height = view.getUint32(20);
  } else if (mime === 'image/gif' && bytes.length >= 10) {
    width = view.getUint16(6, true); height = view.getUint16(8, true);
  } else if (mime === 'image/jpeg') {
    for (let offset = 2; offset + 3 < bytes.length;) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === undefined || marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 7) {
        height = view.getUint16(offset + 3); width = view.getUint16(offset + 5);
        break;
      }
      offset += length;
    }
  } else if (mime === 'image/webp' && bytes.length >= 30) {
    const chunk = view.getUint32(12);
    if (chunk === 0x56503858) {
      width = (view.getUint32(23, true) >>> 8) + 1;
      height = (view.getUint32(26, true) >>> 8) + 1;
    } else if (chunk === 0x5650384c && bytes[20] === 0x2f) {
      const sizes = view.getUint32(21, true);
      width = (sizes & 0x3fff) + 1; height = ((sizes >>> 14) & 0x3fff) + 1;
    } else if (chunk === 0x56503820 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      width = view.getUint16(26, true) & 0x3fff; height = view.getUint16(28, true) & 0x3fff;
    }
  }
  return width > 0 && height > 0 ? [width, height] : undefined;
}
