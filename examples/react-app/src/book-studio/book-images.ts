import type { Node, NodeJSON, NodeSpec } from 'fountainjs-editor';

// A relative path from a local Markdown file is not a URL on the Studio
// server. Keep the original address in the model for repair and undo.
export function isFileReference(src: unknown): src is string {
  return typeof src === 'string' && !/^[a-z][a-z\d+.-]*:/i.test(src.trim());
}

// Book preview uses the HTML exporter rather than the writing surface.
// Show the description even when the reader cannot render a broken image.
export function previewBlock(node: NodeJSON): NodeJSON {
  if ((node.type === 'image_super' || node.type === 'inline_image') &&
      node.attrs?.localIllustration === true && isFileReference(node.attrs.src)) {
    const label = String(node.attrs.alt || node.attrs.title || '').trim();
    const text = { type: 'text', text: label ? '[Local image: ' + label + ']' : '[Local image]' };
    if (node.type === 'inline_image') return { ...text, marks: node.marks };
    const caption = node.content?.length ? node.content.map(previewBlock)
      : node.attrs.caption ? [{ type: 'text', text: String(node.attrs.caption) }] : [];
    return { type: 'paragraph', content: caption.length ? [text, { type: 'hard_break' }, ...caption] : [text] };
  }
  if (!node.content?.length) return node;
  const content = node.content.map(previewBlock);
  return content.some((child, index) => child !== node.content![index]) ? { ...node, content } : node;
}

function pending(node: Node) {
  return node.attrs.localIllustration === true && isFileReference(node.attrs.src);
}

function displayNode(node: Node) {
  return pending(node) ? node.withAttrs({ ...node.attrs, src: '', srcset: '', sizes: '' }) : node;
}

export function bookImageSpec(spec: NodeSpec): NodeSpec {
  const View = spec.nodeView;
  return {
    ...spec,
    toDOM: (node, context) => spec.toDOM!(displayNode(node), context),
    nodeView: View && class extends View {
      constructor(node: Node, view: unknown, path: () => number[]) {
        super(displayNode(node), view, path);
        if (pending(node)) {
          this.dom.querySelector('img')?.removeAttribute('src');
          const error = this.dom.querySelector('.fountain-image__error');
          if (error) {
            error.textContent = 'Local image. Choose Check links and images to attach the file.';
            error.removeAttribute('hidden');
          }
          this.dom.dataset.localIllustration = 'true';
        }
      }
      update(node: Node) {
        const local = pending(node);
        if (local !== (this.dom.dataset.localIllustration === 'true')) return false;
        const updated = super.update?.(displayNode(node)) ?? false;
        if (local) this.dom.querySelector('img')?.removeAttribute('src');
        return updated;
      }
    },
  };
}

// Browsers can report success after decoding only the first few rows.
// Check the original container before trusting dimensions or decode().
export function incompleteArtwork(source: string): boolean {
  const header = /^data:image\/(png|jpe?g);base64,/i.exec(source);
  if (!header) return false;
  let raw: string;
  try { raw = atob(source.slice(header[0].length)); }
  catch { return true; }
  return header[1].toLowerCase() === 'png' ? incompletePNG(raw) : incompleteJPEG(raw);
}

// Metadata may contain a complete preview JPEG. Skip length-prefixed
// segments, including embedded thumbnails, before looking for the outer end.
function incompleteJPEG(raw: string): boolean {
  if (!raw.startsWith('\xff\xd8')) return true;
  let scan = false;
  for (let at = 2; at < raw.length;) {
    if (scan) at = raw.indexOf('\xff', at);
    if (at < 0 || raw.charCodeAt(at) !== 0xff) return true;
    while (raw.charCodeAt(at) === 0xff) at++;
    const marker = raw.charCodeAt(at++);
    if (marker === 0xd9) return !scan;
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 1) continue;
    if (at + 2 > raw.length) return true;
    const length = raw.charCodeAt(at) * 256 + raw.charCodeAt(at + 1);
    if (length < 2 || at + length > raw.length) return true;
    at += length;
    if (marker === 0xda) scan = true;
  }
  return true;
}

// Walk declared chunk boundaries rather than searching compressed data for IEND.
function incompletePNG(raw: string): boolean {
  if (!raw.startsWith('\x89PNG\r\n\x1a\n')) return true;
  let hasPixels = false;
  for (let at = 8; at + 12 <= raw.length;) {
    const length = raw.charCodeAt(at) * 0x1000000 + (raw.charCodeAt(at + 1) << 16)
      + (raw.charCodeAt(at + 2) << 8) + raw.charCodeAt(at + 3);
    const kind = raw.slice(at + 4, at + 8);
    if (at === 8 && (kind !== 'IHDR' || length !== 13)) return true;
    if (kind === 'IDAT' && length) hasPixels = true;
    if (kind === 'IEND') return !hasPixels || length !== 0;
    at += length + 12;
  }
  return true;
}

const embeddedRaster = /^data:image\/(png|jpe?g|gif|webp);base64,/i;

async function decodes(source: string, signal: AbortSignal) {
  if (incompleteArtwork(source)) return false;
  const image = new Image();
  const release = () => image.removeAttribute('src');
  signal.addEventListener('abort', release, { once: true });
  try {
    image.src = source;
    await image.decode();
    return true;
  } catch {
    return false;
  } finally {
    signal.removeEventListener('abort', release);
    release();
  }
}

// Validate before the upload task commits a replacement to the document.
export async function checkIllustration(source: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (embeddedRaster.test(source) && !await decodes(source, signal)) {
    signal.throwIfAborted();
    throw new Error('This image is incomplete or unreadable. Choose a different file.');
  }
  return source;
}

// Decode one distinct embedded file at a time, including unmounted chapters.
// Never resolve file paths, visit remote URLs or load active document formats.
export async function unreadableImages(sources: ReadonlySet<string>, signal: AbortSignal) {
  const failed = new Set<string>();
  for (const source of sources) {
    if (signal.aborted) break;
    if (!embeddedRaster.test(source) || !await decodes(source, signal)) failed.add(source);
  }
  return failed;
}
