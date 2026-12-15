// Walk the exposed edges of each ink pixel clockwise. A right turn at
// diagonal contacts separates touching paths and keeps holes opposite in winding.
export function inkContours(rgba: Uint8ClampedArray, width: number, height: number) {
  const stride = width + 1;
  const edges = new Uint8Array(stride * (height + 1));
  const steps = [1, stride, -1, -stride];
  let count = 0;
  const dark = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    // Composite transparent pixels over white before thresholding luminance.
    return (2550 - 3 * rgba[i] - 6 * rgba[i + 1] - rgba[i + 2]) * rgba[i + 3] > 950 * 255;
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!dark(x, y)) continue;
    count++;
    const p = y * stride + x;
    if (!dark(x, y - 1)) edges[p] |= 1;
    if (!dark(x + 1, y)) edges[p + 1] |= 2;
    if (!dark(x, y + 1)) edges[p + stride + 1] |= 4;
    if (!dark(x - 1, y)) edges[p + stride] |= 8;
  }
  if (count < 8 || count > width * height * .6) throw Error('Choose dark ink on a light or transparent background.');
  const curves: { points: number[] }[] = [];
  let corners = 0;
  for (let start = 0; start < edges.length; start++) while (edges[start]) {
    const points: number[] = [];
    let p = start, direction = 0;
    while (!(edges[p] & (1 << direction))) direction++;
    do {
      if (++corners > 16000 || curves.length >= 512) throw Error('Too much detail. Crop the scan to the signature and try again.');
      points.push(p % stride, Math.floor(p / stride));
      do {
        edges[p] &= ~(1 << direction);
        p += steps[direction];
      } while (p !== start && edges[p] === (1 << direction));
      if (p === start) break;
      const right = (direction + 1) % 4;
      direction = edges[p] & (1 << right) ? right : (direction + 3) % 4;
    } while (p !== start);
    points.push(points[0], points[1]);
    curves.push({ points });
  }
  return { width, height, curves };
}

export async function traceSignature(file: File) {
  if (file.size > 8 * 1024 * 1024) throw Error('Choose a signature image of 8 MiB or smaller.');
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!(header[0] === 255 && header[1] === 216 && header[2] === 255)
    && ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => v === header[i]))
    throw Error('Choose a PNG or JPEG signature.');
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 800 / bitmap.width, 400 / bitmap.height);
    const canvas = document.createElement('canvas');
    const width = canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('This browser cannot read the signature image.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    return inkContours(ctx.getImageData(0, 0, width, height).data, width, height);
  } finally {
    bitmap.close();
  }
}
