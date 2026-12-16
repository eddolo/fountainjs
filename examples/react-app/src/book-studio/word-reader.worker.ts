import { parseWord, wordReviewSchema, wordImportReport } from './word-parser';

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
    const { document, report, ...rest } = parseWord(source, review ? wordReviewSchema() : undefined);
    const details = { ...rest, report: wordImportReport(report) };
    // Deserializing a whole illustrated book in one message stalls the UI.
    // Send each block exactly once and leave the root and source for last.
    const total = document.childCount;
    const size = 64;
    if (total <= size) {
      self.postMessage({ source, details, document: document.toJSON() }, { transfer: [source.buffer] });
      return;
    }
    for (let start = 0; start < total; start += size) {
      const blocks = document.content.slice(start, start + size).map(block => block.toJSON());
      // Wait for validation before cloning more data. Otherwise a fast
      // producer can fill the browser's event queue with the whole book.
      await new Promise<void>(resolve => {
        self.onmessage = () => resolve();
        self.postMessage({ blocks, start, total });
      });
    }
    self.postMessage({ source, details, total, document: document.copy([]).toJSON() }, { transfer: [source.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
