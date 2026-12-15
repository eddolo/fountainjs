/// <reference types="vite/client" />
import { runEPUBWorker } from './epub-worker';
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
  return runEPUBWorker<Packed>(new Packer(), { files, preview }, buffers, signal);
}
