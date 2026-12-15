/// <reference types="vite/client" />
import type { NodeJSON } from 'fountainjs-editor';
import type { DOCXImportResult } from 'fountainjs-editor/docx';
import { schema } from './project';

type ParsedWord = { source: Uint8Array; result: DOCXImportResult };
type Reply = { source: Uint8Array; document: NodeJSON; details: Omit<DOCXImportResult, 'document'> } | { error: string };

export type WordProgress = number | { checked: number; total: number };

// A worker reply contains portable JSON. Recreating a whole book in one
// task can freeze the progress bar and delay a pending Cancel click.
async function restoreDocument(json: NodeJSON, target: typeof schema, signal: AbortSignal, progress?: (value: WordProgress) => void) {
  const blocks = json.content;
  if (json.type !== target.topNodeType.name || json.text !== undefined || !blocks?.length) return target.nodeFromJSON(json);
  const children = [];
  let deadline = performance.now() + 12;
  let nextReport = 0;
  for (const block of blocks) {
    children.push(target.nodeFromJSON(block));
    if (children.length < blocks.length && performance.now() >= deadline) {
      // Yield often for input without re-rendering the workspace every frame.
      if (performance.now() >= nextReport) {
        progress?.({ checked: children.length, total: blocks.length });
        nextReport = performance.now() + 80;
      }
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      deadline = performance.now() + 12;
    }
  }
  const document = target.node(json.type, json.attrs, children, undefined, json.marks?.map(mark => target.markFromJSON(mark)));
  target.validate(document);
  return document;
}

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
  const document = await restoreDocument(reply.document, target, signal, progress);
  return { source: reply.source, result: { ...reply.details, document } };
}
