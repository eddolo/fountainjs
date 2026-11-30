import { decodeBase64, encodeBase64 } from '../core/base64';
import { rasterDimensions } from '../core/raster-dimensions';
import { rasterType } from '../core/raster-type';
import type { Node } from '../core';

export interface WhiteboardImageAsset {
  readonly src: string;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
}

export const WHITEBOARD_IMAGE_BYTE_LIMIT = 512 * 1024;
export const WHITEBOARD_FILE_CHARACTER_LIMIT = 5_000_000;
const MAX_PIXEL_DIMENSION = 6_000;
const MAX_IMAGE_PIXELS = 12_000_000;
const MAX_TOTAL_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_IMAGE_PIXELS = 24_000_000;

function boundedRaster(bytes: Uint8Array) {
  if (bytes.length > WHITEBOARD_IMAGE_BYTE_LIMIT) throw new RangeError('A board image must be 512 KiB or smaller.');
  const mime = rasterType(bytes);
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    throw new TypeError('Choose a PNG, JPEG, or WebP image.');
  }
  const size = rasterDimensions(bytes, mime);
  if (!size) throw new TypeError('The image header is invalid.');
  const [pixelWidth, pixelHeight] = size;
  if (pixelWidth > MAX_PIXEL_DIMENSION || pixelHeight > MAX_PIXEL_DIMENSION ||
    pixelWidth * pixelHeight > MAX_IMAGE_PIXELS) throw new RangeError('The image dimensions exceed the board limit.');
  return { mime, pixelWidth, pixelHeight };
}

/** Prepares embedded image data from local bytes in a browser or on a server. */
export function prepareWhiteboardImage(bytes: Uint8Array): WhiteboardImageAsset {
  const { mime, pixelWidth, pixelHeight } = boundedRaster(bytes);
  return { src: `data:${mime};base64,${encodeBase64(bytes)}`, pixelWidth, pixelHeight };
}

export function isWhiteboardImageAsset(node: Node): boolean {
  const { src, pixelWidth, pixelHeight } = node.attrs;
  if (typeof src !== 'string' || src.length > Math.ceil(WHITEBOARD_IMAGE_BYTE_LIMIT / 3) * 4 + 24) return false;
  const input = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(src);
  if (!input || input[0] !== src) return false;
  const bytes = decodeBase64(input[2]);
  if (!bytes) return false;
  try {
    const raster = boundedRaster(bytes);
    return raster.mime === input[1] && raster.pixelWidth === pixelWidth && raster.pixelHeight === pixelHeight;
  } catch { return false; }
}

export function withinWhiteboardImageLimits(doc: Node): boolean {
  let bytes = 0, pixels = 0;
  for (const node of doc.content) {
    if (node.type.name !== 'board_image') continue;
    const asset = node.content[0];
    if (asset?.type.name !== 'board_image_asset') return false;
    const { src, pixelWidth, pixelHeight } = asset.attrs;
    if (typeof src !== 'string' || typeof pixelWidth !== 'number' || typeof pixelHeight !== 'number') return false;
    const length = src.length - src.indexOf(',') - 1;
    bytes += length * 3 / 4 - (src.endsWith('==') ? 2 : src.endsWith('=') ? 1 : 0);
    pixels += pixelWidth * pixelHeight;
    if (bytes > MAX_TOTAL_IMAGE_BYTES || pixels > MAX_TOTAL_IMAGE_PIXELS) return false;
  }
  return true;
}
