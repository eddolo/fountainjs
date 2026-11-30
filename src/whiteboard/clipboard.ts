import { decodeBase64, encodeBase64 } from '../core/base64';
import { WHITEBOARD_FILE_CHARACTER_LIMIT } from './image';

export const WHITEBOARD_CLIPBOARD_MIME = 'application/x-fountain-whiteboard+json';
const attribute = 'data-fountain-whiteboard';

/** Standard HTML carries a portable copy when the clipboard strips custom types. */
export function writeBoardClipboard(transfer: DataTransfer, document: Document, source: string, label: string): boolean {
  if (source.length > WHITEBOARD_FILE_CHARACTER_LIMIT) return false;
  const summary = document.createElement('pre');
  summary.textContent = label;
  summary.setAttribute(attribute, encodeBase64(new TextEncoder().encode(source)));
  let native = false, html = false;
  try { transfer.setData(WHITEBOARD_CLIPBOARD_MIME, source); native = true; } catch { /* HTML can still carry the selection. */ }
  try { transfer.setData('text/html', summary.outerHTML); html = true; } catch { /* Custom data can still carry the selection. */ }
  try { transfer.setData('text/plain', label); } catch { /* The rich formats may still be available. */ }
  return native || html;
}

/** Undefined denotes unrelated clipboard content. Null denotes a malformed board payload. */
export function readBoardClipboard(transfer: DataTransfer): string | null | undefined {
  if (typeof transfer.getData !== 'function') return undefined;
  const native = transfer.getData(WHITEBOARD_CLIPBOARD_MIME);
  if (native) return native.length <= WHITEBOARD_FILE_CHARACTER_LIMIT ? native : null;
  const html = transfer.getData('text/html');
  if (!html.includes(`${attribute}=`)) return undefined;
  if (html.length > WHITEBOARD_FILE_CHARACTER_LIMIT * 6) return null;
  const encoded = /\bdata-fountain-whiteboard="([A-Za-z0-9+/=]+)"/u.exec(html)?.[1];
  if (!encoded) return null;
  try {
    const bytes = decodeBase64(encoded);
    const source = bytes && new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return source && source.length <= WHITEBOARD_FILE_CHARACTER_LIMIT ? source : null;
  } catch { return null; }
}
