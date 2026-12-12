import type { NodeJSON } from 'fountainjs-editor';
import { isRunningTemplate } from './page-numbering';
import { isFootnoteDefinition } from './publication-footnotes';
import { inReadingOrder, type Book } from './project';

const prefix = 'fjs-chapter-';

// Project IDs can contain spaces and punctuation. Escape underscores too so
// different IDs never collapse to one bookmark after encoding.
function bookmark(id: string) {
  return prefix + id.replace(/[^a-zA-Z0-9-]/gu, character => '_' + character.codePointAt(0)!.toString(16) + '_');
}

function linkInventory(book: Book, removing?: string) {
  const existing = new Set<string>();
  const removed = new Set<string>();
  const references = new Set<string>();
  const visit = (node: NodeJSON, inside: boolean) => {
    if (node.type === 'html_anchor') {
      const id = String(node.attrs?.id || node.attrs?.name || '');
      existing.add(id);
      if (inside) removed.add(id);
    }
    if (!inside) for (const mark of node.marks ?? []) {
      const href = mark.attrs?.href;
      if (mark.type === 'link' && typeof href === 'string' && href.startsWith('#')) references.add(href.slice(1));
    }
    for (const child of node.content ?? []) visit(child, inside);
  };
  for (const section of book.sections) visit(section.body, section.id === removing);
  return { existing, references, removed };
}

export function hasIncomingLinks(book: Book, sectionId: string) {
  const { existing, references, removed } = linkInventory(book, sectionId);
  const id = bookmark(sectionId);
  if (!existing.has(id)) removed.add(id);
  return [...removed].some(key => key && references.has(key));
}

export function chapterDestinations(book: Book, referencedOnly: boolean) {
  const { existing, references } = linkInventory(book);
  const destinations = new Map<string, string>();
  for (const section of inReadingOrder(book)) {
    if (section.titlePage) continue;
    const id = bookmark(section.id);
    if (id.length <= 256 && !existing.has(id) && (!referencedOnly || references.has(id))) destinations.set(section.id, id);
  }
  return destinations;
}

function anchorFirstParagraph(node: NodeJSON | undefined, anchor: NodeJSON): NodeJSON | undefined {
  if (!node) return;
  if (node.type === 'paragraph' || node.type === 'heading') return { ...node, content: [anchor, ...(node.content ?? [])] };
  if (!node.content?.length) return;
  const [first, ...rest] = node.content;
  const anchored = anchorFirstParagraph(first, anchor);
  if (anchored) return { ...node, content: [anchored, ...rest] };
}

export function withBookmark(content: readonly NodeJSON[], id: string, positions?: Map<NodeJSON, number>) {
  const start = content.findIndex(node => node.type !== 'page_break' && !isRunningTemplate(node) && !isFootnoteDefinition(node));
  const position = start < 0 ? content.length : start;
  const anchor: NodeJSON = { type: 'html_anchor', attrs: { id } };
  const anchored = anchorFirstParagraph(content[position], anchor);
  const original = content[position];
  const index = original && positions?.get(original);
  if (anchored && index !== undefined) positions?.set(anchored, index);
  return [
    ...content.slice(0, position),
    anchored ?? { type: 'paragraph', content: [anchor] },
    ...content.slice(position + Number(!!anchored)),
  ];
}
