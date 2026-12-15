/// <reference types="vite/client" />
import { unzipSync, type Unzipped } from 'fflate';
import type { Node, NodeJSON } from 'fountainjs-editor';
import { exportEPUB, type EPUBExportOptions, type EPUBExportResult } from 'fountainjs-editor/epub';
import { runEPUBWorker } from './epub-worker';

export type BuildRequest = {
  doc: NodeJSON;
  options: Omit<EPUBExportOptions, 'resolveMath' | 'onUnresolvedLink' | 'onOmittedImage'>;
  compileMath: boolean;
};
export type BuiltEPUB = {
  files: Unzipped;
  issues: EPUBExportResult['issues'];
  links: [string, number][];
  images: [string, number][];
};

// Estimate workload without stringifying large embedded images on the UI thread.
function largeDocument(doc: Node, cover?: string) {
  let size = cover?.length ?? 0;
  doc.descendants(node => {
    size += 64 + (node.text?.length ?? 0);
    if (typeof node.attrs.src === 'string') size += node.attrs.src.length;
    return size < 1024 * 1024;
  });
  return size >= 1024 * 1024;
}

export async function buildEPUB(doc: Node, options: EPUBExportOptions, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined' || !largeDocument(doc, options.coverImage)) {
    const result = exportEPUB(doc, options);
    return { files: unzipSync(result.bytes), issues: result.issues };
  }
  const { default: Builder } = await import('./epub-build.worker.ts?worker&inline');
  signal?.throwIfAborted();
  const { resolveMath, onUnresolvedLink, onOmittedImage, ...metadata } = options;
  const input: BuildRequest = { doc: doc.toJSON(), options: metadata, compileMath: !!resolveMath };
  const { files, issues, links, images } = await runEPUBWorker<BuiltEPUB>(new Builder(), input, [], signal);
  for (const [source, index] of links) onUnresolvedLink?.(source, index);
  for (const [source, index] of images) onOmittedImage?.(source, index);
  return { files, issues };
}
