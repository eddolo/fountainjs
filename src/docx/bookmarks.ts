import type { Node } from '../core/schema';
import { expandedXMLName, qualifiedWordAttribute } from './xml-names';
import type { XMLElement } from './xml-types';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main|';
const supportedName = (name: string) =>
  /^[A-Za-z_][A-Za-z0-9_]{0,39}$/u.test(name) && !/^(?:FountainMath_|_GoBack$)/iu.test(name);

export function collectWordBookmarks(body: XMLElement) {
  const candidates = new Map<string, { element: XMLElement; name: string; id: string; shadow?: string }>();
  const starts = new Map<string, number>();
  const ends = new Map<string, number>();
  const visit = (element: XMLElement, parent = '', previous?: XMLElement) => {
    const type = expandedXMLName(element);
    if (type === WORD + 'bookmarkStart' || type === WORD + 'bookmarkEnd') {
      const id = qualifiedWordAttribute(element, 'id');
      if (!id || !/^\d+$/u.test(id)) return;
      const start = type === WORD + 'bookmarkStart';
      const counts = start ? starts : ends;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      const name = start && qualifiedWordAttribute(element, 'name');
      if (parent === WORD + 'p' && name && supportedName(name)) {
        const key = name.toLowerCase();
        const prior = candidates.get(key);
        // Writer can emit an orphan start immediately before a paired bookmark
        // in an empty paragraph. Both must identify the exact same position.
        // An empty id invalidates the name permanently, including a third occurrence.
        if (prior && (!prior.id || prior.element !== previous || prior.name !== name || prior.shadow)) prior.id = '';
        else candidates.set(key, { element, name, id, shadow: prior?.id });
      }
      return;
    }
    let sibling: XMLElement | undefined;
    for (const child of element.children) if (typeof child !== 'string') {
      visit(child, type, sibling);
      sibling = child;
    }
  };
  visit(body);
  for (const [key, { id, shadow }] of candidates) {
    if (starts.get(id) !== 1 || ends.get(id) !== 1 ||
        (shadow && (starts.get(shadow) !== 1 || ends.has(shadow)))) candidates.delete(key);
  }
  return candidates;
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
      while (!supportedName(name) || assigned.has(name.toLowerCase())) name = 'FountainBookmark_' + sequence++;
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
