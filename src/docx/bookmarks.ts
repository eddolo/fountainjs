import type { Node } from '../core/schema';
import { expandedXMLName, qualifiedWordAttribute } from './xml-names';
import type { XMLElement } from './xml-types';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main|';
const supportedName = (name: string) =>
  /^[A-Za-z_][A-Za-z0-9_]{0,39}$/u.test(name) && !/^(?:FountainMath_|_GoBack$)/iu.test(name);

export function collectWordBookmarks(body: XMLElement) {
  const candidates = new Map<string, { element: XMLElement; name: string; id: string } | undefined>();
  const starts = new Map<string, number>();
  const ends = new Map<string, number>();
  const visit = (element: XMLElement, parent = '') => {
    const type = expandedXMLName(element);
    if (type === WORD + 'bookmarkStart' || type === WORD + 'bookmarkEnd') {
      const id = qualifiedWordAttribute(element, 'id');
      if (id === undefined || !/^\d+$/u.test(id)) return;
      const start = type === WORD + 'bookmarkStart';
      const counts = start ? starts : ends;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      const name = start && qualifiedWordAttribute(element, 'name');
      if (parent === WORD + 'p' && name && supportedName(name)) {
        const key = name.toLowerCase();
        candidates.set(key, candidates.has(key) ? undefined : { element, name, id });
      }
      return;
    }
    for (const child of element.children) if (typeof child !== 'string') visit(child, type);
  };
  visit(body);
  const bookmarks = new Map<string, { element: XMLElement; name: string }>();
  for (const [key, bookmark] of candidates) {
    if (bookmark && starts.get(bookmark.id) === 1 && ends.get(bookmark.id) === 1) bookmarks.set(key, bookmark);
  }
  return bookmarks;
}

export function planWordBookmarks(blocks: readonly Node[]) {
  const bookmarks = new Map<string, string>();
  const assigned = new Set<string>();
  const ambiguous = new Set<string>();
  let sequence = 1;
  for (const block of blocks) {
    if (['page_header', 'page_footer', 'footnote_definition'].includes(block.type.name)) continue;
    block.descendants(node => {
      if (node.type.name !== 'html_anchor') return;
      const identifier = String(node.attrs.id || node.attrs.name || '');
      if (!identifier) return;
      if (bookmarks.has(identifier)) {
        ambiguous.add(identifier);
        return;
      }
      let name = identifier;
      if (!supportedName(name)) name = 'FountainBookmark_' + sequence++;
      while (assigned.has(name.toLowerCase())) name = 'FountainBookmark_' + sequence++;
      bookmarks.set(identifier, name);
      assigned.add(name.toLowerCase());
    });
  }
  for (const id of ambiguous) bookmarks.delete(id);
  return bookmarks;
}

export function bookmarkFromFragment(href: string, bookmarks: ReadonlyMap<string, string>) {
  const fragment = href.slice(1);
  const direct = bookmarks.get(fragment);
  if (direct) return direct;
  try { return bookmarks.get(decodeURIComponent(fragment)); }
  catch { return undefined; }
}
