/// <reference types="vite/client" />
import { readBook, type Book } from './project';

export async function openProjectFile(file: File, signal: AbortSignal): Promise<Book> {
  signal.throwIfAborted();
  if (file.size < 1024 * 1024 || typeof Worker === 'undefined') {
    const text = await file.text();
    signal.throwIfAborted();
    return readBook(JSON.parse(text));
  }

  // Load through the page's module graph so the offline copy can start a worker
  // without widening the service worker's scope to other pages on the website.
  const { default: ProjectReader } = await import('./project-reader.worker.ts?worker&inline');
  signal.throwIfAborted();
  const worker = new ProjectReader();
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<Book>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      worker.onmessage = ({ data }: MessageEvent<{ book: Book } | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.book);
      };
      worker.onerror = (event) => reject(new Error(event.message || 'The project reader could not start.'));
      worker.onmessageerror = () => reject(new Error('The browser could not transfer this manuscript.'));
      worker.postMessage(file);
    });
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    worker.terminate();
  }
}
