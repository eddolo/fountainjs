import { defaultTreeAdapter, html, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import type { Node } from '../core/schema';

const bookmark = /^epub-bookmark-[1-9]\d{0,5}$/u;
const textBlock = /^(?:p|h[1-6]|figcaption|dt)$/u;
const flow = new Set(['body', 'article', 'aside', 'div', 'section', 'main', 'footer', 'header', 'blockquote', 'li', 'dd', 'td', 'th']);
const ignored = new Set(['audio', 'video', 'iframe', 'object', 'embed', 'script', 'style', 'svg', 'math', 'template']);
type Issue = (code: string, message: string) => void;

function attribute(node: Tree.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}

export function* epubContentElements(root: Tree.Element): Iterable<Tree.Element> {
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
    yield node;
    for (let index = node.childNodes.length - 1; index >= 0; index--) {
      const child = node.childNodes[index]!;
      if ('tagName' in child && child.namespaceURI === html.NS.HTML && !ignored.has(child.tagName)) pending.push(child);
    }
  }
}

function newMarker(id: string): Tree.Element {
  return defaultTreeAdapter.createElement('a', html.NS.HTML, [{ name: 'id', value: id }]);
}

function paragraphMarker(marker: Tree.Element): Tree.Element {
  const paragraph = defaultTreeAdapter.createElement('p', html.NS.HTML, []);
  defaultTreeAdapter.appendChild(paragraph, marker);
  return paragraph;
}

function markStart(block: Tree.Element, marker: Tree.Element): void {
  const first = block.childNodes[0];
  const insert = textBlock.test(block.tagName) ? marker : paragraphMarker(marker);
  if (first) defaultTreeAdapter.insertBefore(block, insert, first);
  else defaultTreeAdapter.appendChild(block, insert);
}

function placeMarker(target: Tree.Element, marker: Tree.Element): boolean {
  // A linked block or emphasized text can contain the original target. Place
  // the bookmark beside the enclosing link to keep the resulting XHTML valid.
  for (let parent = target.parentNode; parent && 'tagName' in parent; parent = parent.parentNode) {
    if (parent.tagName === 'a') target = parent;
  }
  if (textBlock.test(target.tagName)) {
    markStart(target, marker);
    return true;
  }
  if (flow.has(target.tagName)) {
    const first = target.childNodes.find(child => 'tagName' in child || 'value' in child && child.value.trim());
    markStart(first && 'tagName' in first && textBlock.test(first.tagName) ? first : target, marker);
    return true;
  }
  for (let parent = target.parentNode; parent && 'tagName' in parent; parent = parent.parentNode) {
    if (textBlock.test(parent.tagName) || flow.has(parent.tagName)) {
      const owner = target.parentNode;
      if (!owner || !('tagName' in owner)) return false;
      defaultTreeAdapter.insertBefore(owner, flow.has(owner.tagName) ? paragraphMarker(marker) : marker, target);
      return true;
    }
    // A bookmark cannot be a direct child of a list or part of a table grid.
    if (/^(?:table|tbody|thead|tfoot|tr|ul|ol|dl|pre|code)$/u.test(parent.tagName)) return false;
  }
  return false;
}

/** Resolve package URLs first so forward/backward links share one bookmark. */
export function collectEPUBNavigation(
  chapters: readonly string[],
  readBody: (path: string) => Tree.Element | undefined,
  resolvePath: (base: string, uri: string) => string | undefined,
  contents?: { path: string; hrefs: readonly string[] },
) {
  const targets = new Map(chapters.map(path => [path, new Map<string, string>()]));
  const reserved = new Map<string, string | null>();
  const allocated = new Set<string>();
  const placed = new Set<string>();
  const retained = new Set<string>();
  let next = 1;
  const endpoint = (chapter: string, href: string) => {
    const split = href.indexOf('#');
    const path = split === -1 ? href : href.slice(0, split);
    const part = path ? resolvePath(chapter, path) : chapter;
    const chapterTargets = part && targets.get(part);
    if (!chapterTargets) return;
    try {
      const fragment = split === -1 ? '' : decodeURIComponent(href.slice(split + 1));
      if (fragment.length <= 256 && !/[\u0000-\u0020\u007f]/u.test(fragment)) return { chapterTargets, fragment };
    } catch { /* Invalid escapes leave the link unresolved. */ }
  };
  const register = (base: string, href: string) => {
    const target = endpoint(base, href);
    if (target && !target.chapterTargets.has(target.fragment)) target.chapterTargets.set(target.fragment, '');
  };
  // Globally unique generated IDs survive reimport, including across files.
  // A repeated source ID still needs a fresh destination within each chapter.
  for (const chapter of targets.keys()) {
    const body = readBody(chapter);
    if (!body) continue;
    for (const node of epubContentElements(body)) {
      const id = attribute(node, 'id');
      if (id && bookmark.test(id)) reserved.set(id, reserved.has(id) ? null : chapter);
      const href = node.tagName === 'a' ? attribute(node, 'href')?.trim() : undefined;
      if (href) register(chapter, href);
    }
  }
  if (contents) for (const href of contents.hrefs) register(contents.path, href);
  for (const [chapter, chapterTargets] of targets) {
    for (const fragment of chapterTargets.keys()) {
      let id = reserved.get(fragment) === chapter ? fragment : '';
      if (!id) {
        do { id = `epub-bookmark-${next++}`; } while (reserved.has(id));
      }
      chapterTargets.set(fragment, id);
      allocated.add(id);
    }
  }

  return {
    link(chapter: string, href: string) {
      const target = href && endpoint(chapter, href);
      return target ? target.chapterTargets.get(target.fragment) : undefined;
    },
    contentsTarget(base: string, href: string): string | undefined {
      const endpointInfo = endpoint(base, href);
      const id = endpointInfo?.chapterTargets.get(endpointInfo.fragment);
      return id && retained.has(id) ? id : undefined;
    },
    mark(chapter: string, body: Tree.Element) {
      const chapterTargets = targets.get(chapter)!;
      const nodes = [...epubContentElements(body)];
      const start = chapterTargets.get('');
      if (start && !placed.has(start) && placeMarker(body, newMarker(start))) placed.add(start);
      for (const node of nodes) {
        const id = attribute(node, 'id');
        const name = node.tagName === 'a' ? attribute(node, 'name') : undefined;
        const ids = new Set([id, name].flatMap(key => key ? chapterTargets.get(key) ?? [] : []));
        // The generated IDs are globally unique across the merged spine.
        // Avoid keeping a conflicting original ID in a declared HTML schema.
        if (id && bookmark.test(id) && (reserved.get(id) !== chapter || ids.size)) node.attrs = node.attrs.filter(attr => attr.name !== 'id');
        if (name && bookmark.test(name)) node.attrs = node.attrs.filter(attr => attr.name !== 'name');
        for (const mapped of ids) {
          if (placed.has(mapped)) continue;
          if (node.tagName === 'a' && !attribute(node, 'href') && !node.childNodes.length) {
            node.attrs = [{ name: 'id', value: mapped }];
            placed.add(mapped);
          } else if (placeMarker(node, newMarker(mapped))) placed.add(mapped);
        }
      }
    },
    retainResolved<T>(chapters: ReadonlyArray<{ path: string; nodes: readonly Node[]; metadata: T }>, report: (path: string) => Issue) {
      if (!allocated.size) return chapters;
      for (const chapter of chapters) for (const block of chapter.nodes) block.descendants(node => {
        if (node.type.name === 'html_anchor' && typeof node.attrs.id === 'string') retained.add(node.attrs.id);
      });
      const flatten = (node: Node, issue: Issue): Node => {
        const children = node.content.map(child => flatten(child, issue));
        const result = children.some((child, index) => child !== node.content[index]) ? node.copy(children) : node;
        const marks = node.marks.filter(mark => {
          const href = mark.attrs.href;
          if (mark.type.name !== 'link' || typeof href !== 'string' || !href.startsWith('#')) return true;
          const id = href.slice(1);
          if (!allocated.has(id) || retained.has(id)) return true;
          issue('epub-package-link-omitted', 'A book link target could not be imported. Its label remains.');
          return false;
        });
        return marks.length === node.marks.length ? result : result.withMarks(marks);
      };
      return chapters.map(chapter => {
        const issue = report(chapter.path);
        return { ...chapter, nodes: chapter.nodes.map(node => flatten(node, issue)) };
      });
    },
  };
}
