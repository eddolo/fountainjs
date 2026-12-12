import type { NodeJSON } from 'fountainjs-editor';
import { inReadingOrder, type Book } from './project';

const prefix = 'fjs-chapter-';

// Project IDs can contain spaces and punctuation. Escape underscores too so
// different IDs never collapse to one bookmark after encoding.
function bookmark(id: string) {
  return prefix + id.replace(/[^a-zA-Z0-9-]/gu, character => '_' + character.codePointAt(0)!.toString(16) + '_');
}

export function chapterDestinations(book: Book, referencedOnly: boolean) {
  const existing = new Set<string>();
  const references = new Set<string>();
  const visit = (node: NodeJSON) => {
    if (node.type === 'html_anchor') existing.add(String(node.attrs?.id || node.attrs?.name || ''));
    for (const mark of node.marks ?? []) {
      const href = mark.attrs?.href;
      if (mark.type === 'link' && typeof href === 'string' && href.startsWith('#' + prefix)) references.add(href.slice(1));
    }
    node.content?.forEach(visit);
  };
  for (const section of book.sections) visit(section.body);
  const destinations = new Map<string, string>();
  for (const section of inReadingOrder(book)) {
    if (section.titlePage) continue;
    const id = bookmark(section.id);
    if (id.length <= 256 && !existing.has(id) && (!referencedOnly || references.has(id))) destinations.set(section.id, id);
  }
  return destinations;
}
