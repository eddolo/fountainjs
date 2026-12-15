import { Schema, composeExtensions } from 'fountainjs-editor';
import { EPUBChapterExtension, exportEPUB } from 'fountainjs-editor/epub';
import { unzipSync } from 'fflate';
import { compileTeXForDOCX } from '../mathjax-docx';
import { bookExtensions } from './project';
import type { BuildRequest, BuiltEPUB } from './epub-build';

self.onmessage = ({ data }: MessageEvent<BuildRequest>) => {
  try {
    const schema = new Schema(composeExtensions([...bookExtensions, EPUBChapterExtension]).schema);
    const links: BuiltEPUB['links'] = [];
    const images: BuiltEPUB['images'] = [];
    const result = exportEPUB(schema.nodeFromJSON(data.doc), {
      ...data.options,
      resolveMath: data.compileMath ? compileTeXForDOCX : undefined,
      onUnresolvedLink: (source, index) => links.push([source, index]),
      onOmittedImage: (source, index) => images.push([source, index]),
    });
    const files = unzipSync(result.bytes);
    const output: BuiltEPUB = { files, issues: result.issues, links, images };
    self.postMessage(output, { transfer: [...new Set(Object.values(files).map(file => file.buffer))] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
