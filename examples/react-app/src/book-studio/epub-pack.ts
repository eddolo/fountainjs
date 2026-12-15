/// <reference types="vite/client" />
import type { Unzipped } from 'fflate';
import { packEPUB } from './epub-zip';

export type Packed = { bytes: Uint8Array; archive?: Unzipped };

// Only transfer the final, private export buffers after all chapter checks.
// A preview can reuse those same files without inflating the ZIP again.
export async function finishEPUB(files: Unzipped, preview: boolean, signal?: AbortSignal): Promise<Packed> {
  signal?.throwIfAborted();
  const buffers = [...new Set(Object.values(files).map(file => file.buffer))];
  if (typeof Worker === 'undefined' || buffers.reduce((sum, b) => sum + b.byteLength, 0) < 1024 * 1024)
    return { bytes: packEPUB(files), archive: preview ? files : undefined };

  const { default: Packer } = await import('./epub-pack.worker.ts?worker&inline');
  signal?.throwIfAborted();
  const worker = new Packer();
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<Packed>((resolve, reject) => {
      cancel = () => reject(signal?.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      worker.onmessage = ({ data }: MessageEvent<Packed | { error: string }>) =>
        'error' in data ? reject(Error(data.error)) : resolve(data);
      worker.onerror = event => reject(Error(event.message || 'Could not start the EPUB packer.'));
      worker.onmessageerror = () => reject(Error('Could not transfer the finished EPUB.'));
      worker.postMessage({ files, preview }, buffers);
    });
  } finally {
    if (cancel) signal?.removeEventListener('abort', cancel);
    worker.terminate();
  }
}
