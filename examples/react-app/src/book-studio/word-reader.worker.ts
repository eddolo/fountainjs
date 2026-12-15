import { parseWord, wordReviewSchema } from './word-parser';

function readBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = event => {
      if (event.lengthComputable && event.total) self.postMessage({ percent: Math.floor(100 * event.loaded / event.total) });
    };
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      self.postMessage({ percent: 100 });
      resolve(new Uint8Array(reader.result as ArrayBuffer));
    };
    reader.readAsArrayBuffer(file);
  });
}

self.onmessage = async ({ data }: MessageEvent<File | Uint8Array>) => {
  try {
    // A second pass for tracked changes uses the same bytes even if the
    // source file has been replaced since the initial open.
    const review = data instanceof Uint8Array;
    const source = review ? data : await readBytes(data);
    const { document, ...details } = parseWord(source, review ? wordReviewSchema() : undefined);
    self.postMessage({ source, details, document: document.toJSON() }, { transfer: [source.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
