import type { Unzipped } from 'fflate';
import { packEPUB } from './epub-zip';

self.onmessage = ({ data }: MessageEvent<{ files: Unzipped; preview: boolean }>) => {
  try {
    const bytes = packEPUB(data.files);
    const archive = data.preview ? data.files : undefined;
    const transfer = new Set([bytes.buffer]);
    if (archive) for (const file of Object.values(archive)) transfer.add(file.buffer);
    self.postMessage({ bytes, archive }, { transfer: [...transfer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
