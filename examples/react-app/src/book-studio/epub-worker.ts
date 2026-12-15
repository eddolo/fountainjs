// Each job owns a worker so leaving preview can interrupt synchronous conversion.
export async function runEPUBWorker<T>(worker: Worker, input: unknown, transfer: Transferable[], signal?: AbortSignal): Promise<T> {
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      cancel = () => reject(signal?.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      worker.onmessage = ({ data }: MessageEvent<(T & object) | { error: string }>) =>
        'error' in data ? reject(Error(data.error)) : resolve(data);
      worker.onerror = event => reject(Error(event.message || 'Could not start the EPUB worker.'));
      worker.onmessageerror = () => reject(Error('Could not transfer the EPUB files.'));
      worker.postMessage(input, transfer);
    });
  } finally {
    if (cancel) signal?.removeEventListener('abort', cancel);
    worker.terminate();
  }
}
