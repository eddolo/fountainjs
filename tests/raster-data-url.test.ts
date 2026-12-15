// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { rasterDataURL } from '../src/core/raster-type';
import { decodeRaster } from '../src/core/decode-raster';

it('checks raster signatures, invalid base64 and exact decoded limits', () => {
  const bytes = new Uint8Array([255, 216, 255, 1]);
  const source = 'data:image/jpg;base64,' + Buffer.from(bytes).toString('base64');
  expect(decodeRaster(source, 4)).toEqual({ type: 'image/jpeg', bytes });
  expect(decodeRaster(source + '  ', 4, true)?.bytes).toEqual(bytes);
  expect(decodeRaster(source, 3)).toBeUndefined();
  expect(decodeRaster(source.replace('jpg', 'png'), 4)).toBeUndefined();
  expect(decodeRaster('data:image/png;base64,A', 4)).toBeUndefined();
});


it('preserves all raster bytes across chunk boundaries with and without btoa', () => {
  const data = Buffer.alloc(2 * 24_576 + 2);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  for (const length of [24_575, 24_576, 24_577, data.length]) {
    const bytes = data.subarray(0, length);
    const expected = 'data:image/png;base64,' + bytes.toString('base64');
    expect(rasterDataURL(bytes, 'image/png')).toBe(expected);
    try {
      vi.stubGlobal('btoa', undefined);
      expect(rasterDataURL(bytes, 'image/png')).toBe(expected);
    } finally {
      vi.unstubAllGlobals();
    }
  }
});
