// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { rasterDataURL } from '../src/core/raster-type';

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
