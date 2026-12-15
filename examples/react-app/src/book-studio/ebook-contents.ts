import type { NodeJSON } from 'fountainjs-editor';
import { renderedLinkDestination } from '../../../../src/core/link-destination';
import { manuscriptStarts } from './chapter-starts';
import { openingBookmarks } from './book-contents';
import type { Book } from './project';

export function referenceTargets(book: Book, destinations: ReadonlyMap<string | undefined, string | undefined>,
  duplicates: ReadonlySet<string>) {
  const titles = new Map<string, { title: string; chapter: string; paragraph?: number }>();
  for (const section of book.sections) {
    // Reimport converts generated chapter targets to EPUB opening anchors.
    // Never infer a destination from a title alone or an interior bookmark.
    for (const id of [destinations.get(section.id), ...openingBookmarks(section)]) {
      if (id && !duplicates.has(id)) titles.set('#' + id, { title: section.title, chapter: section.id });
    }
  }
  // On reimport the EPUB adapter assigns package-wide bookmark IDs. Only
  // accept an opening anchor on a complete numbered sequence, and still
  // require the exact linked title and a plain page suffix below.
  for (const { section, index, title } of manuscriptStarts(book)) {
    for (const anchor of section.body.content![index].content ?? []) {
      if (anchor.type !== 'html_anchor') break;
      const id = anchor.attrs?.id;
      if (typeof id === 'string' && !duplicates.has(id)
        && (id.startsWith('fjs-start-') || /^epub-bookmark-[1-9]\d{0,5}$/u.test(id))) {
        titles.set('#' + id, { title, chapter: section.id, paragraph: index });
      }
    }
  }
  return titles;
}

export function referenceHref(run: NodeJSON) {
  const attrs = run.marks?.find(mark => mark.type === 'link')?.attrs;
  return typeof attrs?.href === 'string' ? renderedLinkDestination(attrs.href, attrs.htmlHref) : undefined;
}

// Only replace content arrays on the export parts. The project, print layout
// and original XHTML share the input nodes and must retain the typed references.
export function ebookContents(book: Book, parts: { id?: string; bookmark?: string; content: readonly NodeJSON[] }[],
  duplicates: ReadonlySet<string>) {
  const destinations = new Map(parts.map(part => [part.id, part.bookmark]));
  const titles = referenceTargets(book, destinations, duplicates);
  const normalize = (text: string) => text.trim().replace(/\s+/gu, ' ').toLowerCase();
  let hidden = 0;
  function line(runs: readonly NodeJSON[]): readonly NodeJSON[] {
    // Never drop objects, external citations, or links surrounding the number.
    if (runs.some(run => run.type !== 'text')) return runs;
    const linked = runs.findIndex(run => run.text?.trim());
    if (linked < 0) return runs;
    const href = referenceHref(runs[linked]);
    if (!href || !titles.has(href)) return runs;
    let end = linked;
    while (end < runs.length && referenceHref(runs[end]) === href) end++;
    const label = normalize(runs.slice(linked, end).map(run => run.text).join(''));
    const title = normalize(titles.get(href)!.title);
    if (label !== title && label !== title.replace(/^\d+[.)]\s+/u, '')) return runs;
    const tail = runs.slice(end);
    if (tail.some(run => run.marks?.some(mark => !styles.has(mark.type)))) return runs;
    if (!/^(?:(?:[-–—]|\.{2,})\s*)?(?:pg?\.\s*|page\s+)(?:\d{1,6}|[ivxlcdm]{1,12})\s*$/iu.test(
      tail.map(run => run.text).join('').trim())) return runs;
    hidden++;
    return runs.slice(0, end);
  }
  function visit(node: NodeJSON): NodeJSON {
    if (!node.content?.length) return node;
    const prior = hidden;
    if (node.type !== 'paragraph') {
      const content = node.content.map(visit);
      return prior === hidden ? node : { ...node, content };
    }
    const content: NodeJSON[] = [];
    let start = 0;
    for (let i = 0; i <= node.content.length; i++) {
      if (i < node.content.length && node.content[i].type !== 'hard_break') continue;
      for (const run of line(node.content.slice(start, i))) content.push(run);
      if (i < node.content.length) content.push(node.content[i]);
      start = i + 1;
    }
    return prior === hidden ? node : { ...node, content };
  }
  for (const part of parts) part.content = part.content.map(visit);
  return hidden;
}

const styles = new Set(['strong', 'em', 'underline', 'font_family', 'font_size', 'text_color', 'line_height']);
