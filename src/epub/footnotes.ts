import { defaultTreeAdapter, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { epubContentElements } from './navigation';

const reference = 'data-fountain-footnote-reference';
const definition = 'data-fountain-footnote-definition';
export const epubFootnoteReturns = 'data-fountain-epub-note-returns';
const epubNamespace = 'http://www.idpf.org/2007/ops';

export function footnoteAttribute(node: Tree.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}

export function epubNoteTarget(node: Tree.Element): string | undefined {
  const id = node.tagName === 'aside' && footnoteAttribute(node, definition);
  return id ? 'fountain-footnote-' + id : undefined;
}

export function epubNoteReference(node: Tree.Element): string | undefined {
  const parent = node.parentNode;
  const id = node.tagName === 'a' && parent && 'tagName' in parent && parent.tagName === 'sup'
    && footnoteAttribute(parent, reference);
  return id ? 'fountain-footnote-' + id : undefined;
}

function epubType(node: Tree.Element) {
  return node.attrs.find(attr => {
    const prefix = /^([^:]+):type$/u.exec(attr.name)?.[1];
    if (!prefix) return false;
    for (let ancestor: Tree.ParentNode | null = node; ancestor && 'tagName' in ancestor; ancestor = ancestor.parentNode) {
      const namespace = footnoteAttribute(ancestor, 'xmlns:' + prefix);
      if (namespace !== undefined) return namespace === epubNamespace;
    }
    return false;
  });
}

function localFragment(href: string | undefined, chapter: string, resolvePath: (base: string, href: string) => string | undefined) {
  const match = /^([^#]*)#([^#]+)$/u.exec(href?.trim() ?? '');
  if (!match || match[1] && resolvePath(chapter, match[1]) !== chapter) return;
  try { return decodeURIComponent(match[2]); }
  catch { /* Preserve the source link if its destination is malformed. */ }
}

export function reserveEPUBFootnoteIds(root: Tree.Element, ids: Set<string>) {
  for (const node of epubContentElements(root)) {
    const id = footnoteAttribute(node, reference) ?? footnoteAttribute(node, definition);
    if (id) ids.add(id);
  }
}

function referenceLabel(node: Tree.Element): string {
  const pending = [...node.childNodes].reverse();
  let text = '';
  for (let child = pending.pop(); child; child = pending.pop()) {
    if ('value' in child) text += child.value;
    if (text.length > 64) return '';
    if ('tagName' in child) {
      if (!/^(?:b|bdi|bdo|em|i|s|small|span|strong|sub|sup|u)$/u.test(child.tagName)) return '';
      for (let index = child.childNodes.length - 1; index >= 0; index--) pending.push(child.childNodes[index]);
    }
  }
  return text.trim();
}

/** Project chapter-local EPUB 3 footnotes without changing the source archive. */
export function importChapterFootnotes(
  root: Tree.Element, chapter: string, nextId: () => string,
  resolvePath: (base: string, href: string) => string | undefined,
) {
  const ids = new Map<string, Tree.Element | null>();
  const references: Tree.Element[] = [];
  for (const node of epubContentElements(root)) {
    const id = footnoteAttribute(node, 'id');
    if (id) ids.set(id, ids.has(id) ? null : node);
    if (node.tagName === 'a' && !epubNoteReference(node) && epubType(node)?.value.split(/\s+/u).includes('noteref')) references.push(node);
  }
  const notes = new Map<Tree.Element, { id: string; referenceIds: Set<string> }>();
  for (const node of references) {
    const fragment = localFragment(footnoteAttribute(node, 'href'), chapter, resolvePath);
    const target = fragment ? ids.get(fragment) : undefined;
    if (!target || target === node || !['aside', 'section'].includes(target.tagName) || epubNoteTarget(target)
      || !epubType(target)?.value.split(/\s+/u).includes('footnote')
      || !/^(?:\d+|\[\d+\])$/u.test(referenceLabel(node))) continue;
    // A backlink using "noteref" also occurs in real exports. It belongs to
    // the note rather than the running text.
    let inNote = false;
    for (let ancestor = node.parentNode; ancestor && 'tagName' in ancestor; ancestor = ancestor.parentNode) {
      if (epubNoteTarget(ancestor) || epubType(ancestor)?.value.split(/\s+/u).includes('footnote')) { inNote = true; break; }
    }
    if (inNote) continue;
    const note = notes.get(target) ?? { id: nextId(), referenceIds: new Set() };
    const sourceId = footnoteAttribute(node, 'id');
    if (sourceId && ids.get(sourceId) === node) note.referenceIds.add(sourceId);
    notes.set(target, note);

    const parent = node.parentNode;
    const outerSup = parent && 'tagName' in parent && parent.tagName === 'sup'
      && parent.childNodes.every(child => child === node || 'value' in child && !child.value.trim());
    const marker = outerSup ? parent : node;
    marker.nodeName = marker.tagName = 'sup';
    marker.attrs = marker.attrs.filter(attr => !['href', 'role', epubType(marker)?.name].includes(attr.name));
    if (outerSup && sourceId && !footnoteAttribute(marker, 'id')) marker.attrs.push({ name: 'id', value: sourceId });
    marker.attrs.push({ name: reference, value: note.id });
    marker.childNodes = [];
  }
  for (const [node, note] of notes) {
    for (const child of [...epubContentElements(node)]) {
      if (child.tagName !== 'a') continue;
      const roles = epubType(child)?.value.split(/\s+/u) ?? [];
      const destination = localFragment(footnoteAttribute(child, 'href'), chapter, resolvePath);
      if (!destination || !note.referenceIds.has(destination) || !(
        roles.includes('backlink') || roles.includes('noteref') || footnoteAttribute(child, 'role') === 'doc-backlink'
      )) continue;
      const parent = child.parentNode;
      defaultTreeAdapter.detachNode(child);
      if (parent && 'tagName' in parent && parent.tagName === 'p'
        && parent.childNodes.every(item => 'value' in item && !item.value.trim())) defaultTreeAdapter.detachNode(parent);
    }
    node.nodeName = node.tagName = 'aside';
    node.attrs = node.attrs.filter(attr => attr !== epubType(node) && attr.name !== 'role');
    node.attrs.push({ name: definition, value: note.id });
    if (node.parentNode !== root) {
      defaultTreeAdapter.detachNode(node);
      defaultTreeAdapter.appendChild(root, node);
    }
  }
  // Remaining typed links still go through package navigation. Prevent the
  // generic HTML footnote rules from converting only one side of such a link.
  for (const node of epubContentElements(root)) {
    const roles = epubType(node)?.value.split(/\s+/u) ?? [];
    if (roles.includes('noteref') && !epubNoteReference(node) || roles.includes('footnote') && !epubNoteTarget(node)) {
      const role = node.attrs.find(attr => attr.name === 'role');
      if (role) {
        role.value = role.value.split(/\s+/u).filter(value => value !== 'doc-noteref' && value !== 'doc-footnote').join(' ');
        if (!role.value) node.attrs = node.attrs.filter(attr => attr !== role);
      }
    }
  }
  return notes.size;
}

/** Keep publication-only navigation out of editable footnote content. */
export function restoreEPUBFootnotes(root: Tree.Element): void {
  for (const node of epubContentElements(root)) {
    if (epubNoteTarget(node)) {
      node.attrs = node.attrs.filter(attr => attr.name !== 'epub:type' || attr.value !== 'footnote');
      node.childNodes = node.childNodes.filter(child => {
        if (!('tagName' in child) || child.tagName !== 'p' || footnoteAttribute(child, epubFootnoteReturns) !== 'true') return true;
        // Drop only the generated paragraph, never prose or authored links.
        return !child.childNodes.every(item => 'value' in item && /^\s*[·]?\s*$/u.test(item.value)
          || 'tagName' in item && item.tagName === 'a' && footnoteAttribute(item, 'role') === 'doc-backlink');
      });
    }
    if (epubNoteReference(node) && footnoteAttribute(node, 'epub:type') === 'noteref') {
      node.attrs = node.attrs.filter(attr => !['epub:type', 'href'].includes(attr.name));
    }
  }
}
