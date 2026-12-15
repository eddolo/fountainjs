import { rasterType } from './raster-type';

declare const atob: (value: string) => string;

const imageSource = /^data:(image\/(?:png|jpe?g|gif|webp));base64,([a-z0-9+/=\s]+)$/i;

/** Validate the declared format and decoded size before packaging an image.
 * Copy straight into a typed array, avoiding a temporary array per character. */
export function decodeRaster(source: string, limit: number, stripWhitespace = false) {
  const match = imageSource.exec(source);
  if (!match) return;
  const payload = stripWhitespace ? match[2]!.replace(/\s/g, '') : match[2]!;
  if (stripWhitespace && payload.length > 4 * Math.ceil(limit / 3)) return;
  let binary: string;
  try { binary = atob(payload); }
  catch { return; }
  if (binary.length > limit) return;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const type = rasterType(bytes);
  if (type && type === match[1]!.toLowerCase().replace('image/jpg', 'image/jpeg')) return { type, bytes } as const;
}
