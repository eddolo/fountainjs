/// <reference types="vite/client" />
import type { NodeJSON } from 'fountainjs-editor';
import type { DOCXImportResult } from 'fountainjs-editor/docx';
import { documentReader, schema, type BlockCount } from './project';

type WordResult = DOCXImportResult & { chartParts?: [number, string][] };
type ParsedWord = { source: Uint8Array; result: WordResult };
type Reply = { source: Uint8Array; document: NodeJSON; details: Omit<WordResult, 'document'> } | { error: string };

export type WordProgress = number | BlockCount;

export async function readWordFile(input: File | Uint8Array, signal: AbortSignal, progress?: (value: WordProgress) => void): Promise<ParsedWord> {
  signal.throwIfAborted();
  const review = input instanceof Uint8Array;
  const target = review ? (await import('./word-parser')).wordReviewSchema() : schema;
  signal.throwIfAborted();
  if ((review ? input.length : input.size) < 1024 * 1024 || typeof Worker === 'undefined') {
    const { parseWord } = await import('./word-parser');
    const source = review ? input : new Uint8Array(await input.arrayBuffer());
    signal.throwIfAborted();
    progress?.(100);
    return { source, result: parseWord(source, target) };
  }

  // Keep the worker in the offline module graph alongside the project reader.
  const { default: WordReader } = await import('./word-reader.worker.ts?worker&inline');
  signal.throwIfAborted();
  const worker = new WordReader();
  let cancel: (() => void) | undefined;
  let reply: Reply;
  try {
    reply = await new Promise<Reply>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      worker.onmessage = ({ data }: MessageEvent<Reply | { percent: number }>) => {
        if ('percent' in data) progress?.(data.percent);
        else resolve(data);
      };
      worker.onerror = event => reject(new Error(event.message || 'The Word reader could not start.'));
      worker.onmessageerror = () => reject(new Error('The browser could not transfer this Word document.'));
      worker.postMessage(input);
    });
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    worker.terminate();
  }
  signal.throwIfAborted();
  if ('error' in reply) throw new Error(reply.error);
  const read = documentReader(target, reply.document.content?.length ?? 0, progress, signal);
  const document = await read(reply.document);
  return { source: reply.source, result: { ...reply.details, document } };
}
