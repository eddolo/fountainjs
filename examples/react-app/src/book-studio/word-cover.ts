import type { NodeJSON } from 'fountainjs-editor';
import { openingMarker } from './chapters-by-heading';
import { isBookCover, type Book, type BookSection } from './project';

// Word has no EPUB cover role. A short native bookmark identifies the image
// even when other illustrations move around it. Never add a second picture.
export async function coverBookmark(source: string) {
  if (!globalThis.crypto?.subtle) return;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return 'FountainCover_' + Array.from(new Uint8Array(digest, 0, 12), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function restoreInlineCover(book: Book, title: BookSection, notes: string[]) {
  const [first, ...rest] = title.body.content ?? [];
  const id = openingMarker(first, /^FountainCover_[0-9a-f]{24}$/);
  if (!id) return;
  // Consume the export marker so removing the cover in Studio stays permanent.
  title.body = { ...title.body, content: [{ ...first, content: first.content!.filter(child => child.type !== 'html_anchor' || child.attrs?.id !== id) }, ...rest] };
  const pictures = new Set<string>();
  function visit(node: NodeJSON) {
    const src = node.attrs?.src;
    if ((node.type === 'inline_image' || node.type === 'image_super') && typeof src === 'string') pictures.add(src);
    node.content?.forEach(visit);
  }
  visit(title.body);
  for (const src of pictures) {
    if (isBookCover(src) && await coverBookmark(src) === id) {
      book.coverImage = src;
      return;
    }
  }
  notes.push('The Word cover could not be matched to the title page artwork. Choose a cover in Book details before publishing.');
}
