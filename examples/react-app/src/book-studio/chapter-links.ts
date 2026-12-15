import { renderedLinkDestination } from '../../../../src/core/link-destination';
import { insertDocument, nodeRangeAtPath, textPointToPosition, Plugin, type Editor, type Node, type NodeJSON } from 'fountainjs-editor';
import { isRunningTemplate } from './page-numbering';
import { isFootnoteDefinition } from './publication-footnotes';
import { inReadingOrder, schema, type Book, type BookSection } from './project';

const prefix = 'fjs-chapter-';

// Project IDs can contain spaces and punctuation. Escape underscores too so
// different IDs never collapse to one bookmark after encoding.
function bookmark(id: string) {
  return prefix + id.replace(/[^a-zA-Z0-9-]/gu, character => '_' + character.codePointAt(0)!.toString(16) + '_');
}

function linkInventory(book: Book, removing?: string, collect?: (section: string, href: string) => void) {
  const existing = new Map<string, BookSection>();
  const duplicates = new Set<string>();
  const removed = new Set<string>();
  const references = new Set<string>();
  const visit = (node: NodeJSON, section: BookSection) => {
    const inside = section.id === removing;
    if (node.type === 'html_anchor') {
      for (const id of new Set([node.attrs?.id, node.attrs?.name])) {
        if (typeof id !== 'string' || !id) continue;
        if (existing.has(id)) duplicates.add(id);
        else existing.set(id, section);
        if (inside) removed.add(id);
      }
    }
    if (!inside) for (const mark of node.marks ?? []) {
      if (mark.type !== 'link' || typeof mark.attrs?.href !== 'string') continue;
      const href = renderedLinkDestination(mark.attrs.href, mark.attrs.htmlHref).trim();
      if (!href.startsWith('#')) continue;
      references.add(href.slice(1));
      if (node.type === 'text' || node.type === 'inline_image') collect?.(section.id, href);
    }
    for (const child of node.content ?? []) visit(child, section);
  };
  for (const section of book.sections) {
    if (section.contentsBookmark) {
      if (existing.has(section.contentsBookmark)) duplicates.add(section.contentsBookmark);
      existing.set(section.contentsBookmark, section);
      if (section.id === removing) removed.add(section.contentsBookmark);
    }
    visit(section.body, section);
  }
  return { existing, references, removed, duplicates };
}

// Only anchors included in the paste can own new destinations. A link copied
// alone must still point back to its source, and a cut frees the old ID.
export function manuscriptClipboard(plugins: readonly Plugin<any>[], snapshot: (editor: Editor) => { book: Book; deleted?: BookSection; active?: string }) {
  return new Plugin({ props: {
    handlePasteDocument(editor, document, context) {
      const anchors = new Set<string>();
      document.descendants(node => {
        if (node.type.name !== 'html_anchor') return;
        for (const key of ['id', 'name']) {
          const value = node.attrs[key];
          if (typeof value === 'string' && value) anchors.add(value);
        }
      });
      if (!anchors.size) return;
      const { book, deleted, active } = snapshot(editor);
      const sections = deleted ? [...book.sections, deleted] : book.sections;
      // Count only anchors that survive replacement. Renaming a passage
      // pasted over itself would break references from other chapters.
      const { doc, selection } = editor.state;
      const { existing } = linkInventory({ ...book, sections: sections.filter(section => section.id !== active) });
      const used = new Set(existing.keys());
      const opening = sections.find(section => section.id === active)?.contentsBookmark;
      if (opening) used.add(opening);
      const range = selection.kind === 'text' && !selection.isCollapsed ? {
        from: textPointToPosition(doc, selection.path, selection.from),
        to: textPointToPosition(doc, selection.endPath, selection.to),
      } : selection.kind === 'range' || selection.kind === 'node'
        ? { from: selection.structuralFrom, to: selection.structuralTo } : undefined;
      if (selection.kind !== 'all') doc.descendants((node, path) => {
        if (node.type.name !== 'html_anchor') return;
        if (range) {
          const position = nodeRangeAtPath(doc, path);
          if (range.from <= position.from && position.to <= range.to) return;
        }
        for (const id of [node.attrs.id, node.attrs.name]) if (typeof id === 'string') used.add(id);
      });
      const renamed = new Map<string, string>();
      for (const id of anchors) {
        if (used.has(id)) renamed.set(id, 'fjs-heading-' + crypto.randomUUID());
      }
      if (!renamed.size) return;
      function rewrite(node: Node): Node {
        let result = node.childCount ? node.copy(node.content.map(rewrite)) : node;
        if (node.type.name === 'html_anchor') {
          const attrs = { ...node.attrs };
          for (const key of ['id', 'name']) {
            const value = attrs[key];
            if (typeof value === 'string' && renamed.has(value)) attrs[key] = renamed.get(value);
          }
          result = result.withAttrs(attrs);
        }
        if (!node.marks.length) return result;
        return result.withMarks(node.marks.map(mark => {
          if (mark.type.name !== 'link') return mark;
          const href = renderedLinkDestination(String(mark.attrs.href), mark.attrs.htmlHref).trim();
          const id = href.startsWith('#') && renamed.get(href.slice(1));
          return id ? mark.type.create({ ...mark.attrs, href: '#' + id, htmlHref: undefined }) : mark;
        }));
      }
      const copy = rewrite(document);
      // Keep the standard footnote handler and the editor's atomic paste batch.
      for (const plugin of plugins) {
        const handled = plugin.spec.props?.handlePasteDocument?.(editor, copy, context);
        if (handled !== undefined) return handled;
      }
      return insertDocument(editor, copy);
    },
  } });
}

export function reservedChapterLinks(book: Book) {
  const { existing, references } = linkInventory(book);
  for (const id of existing.keys()) references.add(id);
  return references;
}

// Run on request, never on each keystroke. Resolve forward references only
// after collecting all explicit bookmarks and generated section destinations.
export function missingChapterLinks(book: Book) {
  return chapterLinkReview(book).missing;
}

export function chapterLinkReview(book: Book) {
  const ambiguous = new Map<string, Set<string>>();
  const links = new Map<string, Set<string>>();
  const inventory = linkInventory(book, undefined, (section, href) => {
    const sources = links.get(section) ?? new Set<string>();
    sources.add(href);
    links.set(section, sources);
  });
  const generated = new Set(sectionTargets(book, true, inventory).values());
  for (const [section, sources] of links) {
    for (const href of sources) {
      const id = href.slice(1);
      if (inventory.duplicates.has(id)) {
        const affected = ambiguous.get(section) ?? new Set<string>();
        affected.add(href);
        ambiguous.set(section, affected);
      }
      if (id && (generated.has(id) || inventory.existing.has(id))) sources.delete(href);
    }
    if (!sources.size) links.delete(section);
  }
  return { missing: links, ambiguous, duplicates: inventory.duplicates };
}

export function hasIncomingLinks(book: Book, sectionId: string) {
  const { existing, references, removed } = linkInventory(book, sectionId);
  const id = bookmark(sectionId);
  if (!existing.has(id)) removed.add(id);
  return [...removed].some(key => key && references.has(key));
}

export function referenceBookmarks(book: Book) {
  const inventory = linkInventory(book);
  return { destinations: sectionTargets(book, false, inventory), duplicates: inventory.duplicates };
}

export function chapterDestinations(book: Book, referencedOnly: boolean) {
  return sectionTargets(book, referencedOnly, linkInventory(book));
}

const epubBookmark = /^epub-bookmark-[1-9]\d{0,5}$/u;

// Only descend through editable manuscript containers. Embedded widgets
// and other private content must not become link repair targets.
const bookmarkContainers = new Set(['doc', 'blockquote', 'bullet_list', 'ordered_list', 'list_item',
  'task_list', 'task_item', 'table', 'table_row', 'table_cell', 'table_header']);
export function bookmarkContainer(type: string) {
  return bookmarkContainers.has(type);
}

function* bookmarkBlocks(parent: NodeJSON): Generator<NodeJSON> {
  for (const child of parent.content ?? []) {
    if (bookmarkContainer(child.type)) yield* bookmarkBlocks(child);
    else if (child.type === 'paragraph' || child.type === 'heading') yield child;
  }
}

function bookmarkedBlocks(book: Book, duplicates: Set<string>, target: string, kind: 'heading' | 'paragraph', epubOnly = false) {
  const choices = new Map<string, { title: string; label: string }>();
  for (const [index, section] of inReadingOrder(book).entries()) {
    if (section.titlePage) continue;
    let number = 0;
    for (const block of bookmarkBlocks(section.body)) {
      if (block.type !== kind) continue;
      number++;
      let bookmarks: string[] | undefined;
      for (const child of block.content ?? []) {
        if (child.type !== 'html_anchor' || child.content?.length) {
          if (kind === 'heading') break;
          continue;
        }
        const id = child.attrs?.id;
        if (typeof id !== 'string' || !/^[A-Za-z_][\w.:-]*$/u.test(id) || duplicates.has(id) || (epubOnly && !epubBookmark.test(id))) continue;
        // Merged heading openings can have several equivalent IDs. Keep
        // the exact one being edited. Paragraph anchors can be far apart.
        if (kind === 'heading' && bookmarks && id !== target) continue;
        if (kind === 'heading' && id === target) { bookmarks = [id]; break; }
        (bookmarks ??= []).push(id);
      }
      if (!bookmarks) continue;
      const text = schema.nodeFromJSON(block).textContent.trim();
      const title = kind === 'paragraph' ? Array.from(text.slice(0, 162)).slice(0, 80).join('') : text;
      if (!title) continue;
      const label = (index + 1) + '.' + number + ' ' + title + ' — ' + (section.title || 'Untitled');
      for (const id of bookmarks) choices.set(id, { title, label: bookmarks.length > 1 ? label + ' (#' + id + ')' : label });
    }
  }
  return choices;
}

export function contentsLinkInventory(book: Book, deleted?: BookSection) {
  const { existing, references, duplicates } = linkInventory(book);
  const used = new Set([...references, ...existing.keys()]);
  if (deleted) for (const id of reservedChapterLinks({ ...book, sections: [deleted] })) used.add(id);
  return { used, duplicates, headings: bookmarkedBlocks(book, duplicates, '', 'heading', true), existing };
}

export function chapterLinkChoices(book: Book, activeId: string, target: string, deleted?: BookSection) {
  const inventory = linkInventory(book);
  const destinations = sectionTargets(book, false, inventory);
  const currentSection = inventory.existing.get(target);
  const self = destinations.get(activeId) === target;
  destinations.delete(activeId);
  const headings = bookmarkedBlocks(book, inventory.duplicates, target, 'heading');
  const paragraphs = bookmarkedBlocks(book, inventory.duplicates, target, 'paragraph');
  const reserved = new Set([...inventory.references, ...inventory.existing.keys()]);
  // Restoring a section must not create duplicate anchors or retarget its unresolved links.
  if (deleted) {
    for (const id of reservedChapterLinks({ ...book, sections: [deleted] })) reserved.add(id);
  }
  // Never turn a broken contents entry into a link to an unrelated heading.
  const reserve = (entries: NonNullable<Book['contents']>['entries']) => {
    for (const entry of entries) {
      if (entry.target) reserved.add(entry.target);
      reserve(entry.children);
    }
  };
  if (book.contents) reserve(book.contents.entries);
  let number = 999999;
  while (number && reserved.has('epub-bookmark-' + number)) number--;
  const nextBookmark = number ? 'epub-bookmark-' + number : undefined;
  const selected = [...destinations.values()].includes(target) || headings.has(target) || paragraphs.has(target) ? target : '';
  const hint = !target || (selected && !headings.has(target) && !paragraphs.has(target)) ? ''
    : inventory.duplicates.has(target) ? 'Several bookmarks share this destination. Use Check links and images to locate them.'
    : currentSection ? 'This link points to a bookmark in “' + (currentSection.title || 'Untitled') + '”.'
    : self ? 'This link points to the start of this section.'
    : 'No matching chapter or bookmark was found for this link.';
  return { destinations, selected, hint, headings, paragraphs, nextBookmark, duplicates: inventory.duplicates };
}

function sectionTargets(book: Book, referencedOnly: boolean, { existing, references }: ReturnType<typeof linkInventory>) {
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
