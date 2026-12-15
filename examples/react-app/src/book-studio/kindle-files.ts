import { zipSync } from 'fflate';
import { rasterDimensions } from '../../../../src/core/raster-dimensions';
import { coverFile, storeCoverIssue } from './BookCover';

export async function kindleFiles(epub: Blob, image: string) {
  return kindleArchive(new Uint8Array(await epub.arrayBuffer()), image);
}

export function kindleArchive(epub: Uint8Array, image: string) {
  const { bytes, extension } = coverFile(image);
  const size = rasterDimensions(bytes, extension === 'png' ? 'image/png' : 'image/jpeg');
  const issue = size ? storeCoverIssue(...size) : 'The image dimensions could not be checked.';
  // Keep user-entered book titles out of archive paths. Both files are already compressed.
  const archive = zipSync({
    'manuscript.epub': epub,
    ['cover.' + extension]: bytes,
  }, { level: 0 });
  return { blob: new Blob([Uint8Array.from(archive)], { type: 'application/zip' }),
    warning: issue && 'Check the separate KDP store cover. ' + issue + ' The ZIP keeps the original artwork.' };
}
