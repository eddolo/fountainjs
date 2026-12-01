import { readBook } from './project';

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    const book = readBook(JSON.parse(await event.data.text()));
    self.postMessage({ book });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
