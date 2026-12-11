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

type ResolvePath = (base: string, href: string) => string | undefined;

function noteLink(href: string | undefined, chapter: string, resolvePath: ResolvePath) {
  const match = /^([^#]*)#([^#]+)$/u.exec(href?.trim() ?? '');
  if (!match) return;
  const path = match[1] ? resolvePath(chapter, match[1]) : chapter;
  if (!path) return;
  try { return { path, fragment: decodeURIComponent(match[2]) }; }
  catch { /* Preserve the source link if its destination is malformed. */ }
}

function hasRole(node: Tree.Element, type: string) {
  return epubType(node)?.value.split(/\s+/u).includes(type)
    || footnoteAttribute(node, 'role')?.split(/\s+/u).includes('doc-' + type);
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

function externalNote(node: Tree.Element) {
  return (node.tagName === 'aside' || node.tagName === 'section')
    && !epubNoteTarget(node) && hasRole(node, 'footnote');
}

function numberedReference(node: Tree.Element) {
  if (node.tagName !== 'a' || epubNoteReference(node) || !hasRole(node, 'noteref')
    || !/^(?:\d+|\[\d+\])$/u.test(referenceLabel(node))) return false;
  // A backlink can itself use "noteref". Its location identifies it as
  // note content rather than a reference in the running text.
  for (let ancestor = node.parentNode; ancestor && 'tagName' in ancestor; ancestor = ancestor.parentNode) {
    if (epubNoteTarget(ancestor) || hasRole(ancestor, 'footnote')) return false;
  }
  return true;
}

function referenceMarker(node: Tree.Element): Tree.Element {
  const parent = node.parentNode;
  if (!parent || !('tagName' in parent) || parent.tagName !== 'sup'
    || parent.childNodes.some(child => child !== node && (!('value' in child) || child.value.trim()))) return node;
  const outerId = footnoteAttribute(parent, 'id'), innerId = footnoteAttribute(node, 'id');
  return outerId && innerId && outerId !== innerId ? node : parent;
}

interface FootnotePlan { id: string; returnIds: Map<string, Set<string>> }

/** Index package-relative references before converting any chapter. */
export function collectEPUBFootnotes(
  chapters: readonly string[], readBody: (path: string) => Tree.Element | undefined, resolvePath: ResolvePath,
) {
  const numbers = new Map<string, number>();
  chapters.forEach((path, index) => numbers.set(path, numbers.has(path) ? 0 : index + 1));
  const reserved = new Set<string>();
  const targets = new Map<string, Map<string, FootnotePlan | undefined>>();
  const references: { chapter: string; path: string; fragment: string; returnId?: string }[] = [];
  for (const [chapter, number] of numbers) {
    const body = readBody(chapter);
    if (!body) continue;
    const ids = new Map<string, Tree.Element | null>();
    const candidates: Tree.Element[] = [];
    for (const node of epubContentElements(body)) {
      const nativeId = footnoteAttribute(node, reference) ?? footnoteAttribute(node, definition);
      if (nativeId) reserved.add(nativeId);
      if (!number) continue;
      const id = footnoteAttribute(node, 'id');
      if (id) ids.set(id, ids.has(id) ? null : node);
      if (numberedReference(node)) candidates.push(node);
    }
    if (!number) continue;
    const entries = new Map<string, FootnotePlan | undefined>();
    for (const [id, node] of ids) if (node && externalNote(node)) entries.set(id, undefined);
    targets.set(chapter, entries);
    for (const node of candidates) {
      const destination = noteLink(footnoteAttribute(node, 'href'), chapter, resolvePath);
      if (!destination) continue;
      const marker = referenceMarker(node);
      const id = footnoteAttribute(marker, 'id') ?? footnoteAttribute(node, 'id');
      const owner = id && ids.get(id);
      references.push({ chapter, ...destination, ...(owner === marker || owner === node ? { returnId: id } : {}) });
    }
  }
  const next = new Map<string, number>();
  for (const { chapter, path, fragment, returnId } of references) {
    const entries = targets.get(path);
    if (!entries?.has(fragment)) continue;
    let note = entries.get(fragment);
    if (!note) {
      let index = next.get(path) ?? 1, id: string;
      do { id = `epub-note-${numbers.get(path)}-${index++}`; } while (reserved.has(id));
      next.set(path, index);
      note = { id, returnIds: new Map() };
      entries.set(fragment, note);
    }
    if (returnId) {
      const returned = note.returnIds.get(chapter) ?? new Set<string>();
      returned.add(returnId);
      note.returnIds.set(chapter, returned);
    }
  }

  return (root: Tree.Element, chapter: string): boolean => {
    let converted = false;
    const nodes = [...epubContentElements(root)];
    for (const node of nodes) {
      if (!numbers.get(chapter) || !numberedReference(node)) continue;
      const destination = noteLink(footnoteAttribute(node, 'href'), chapter, resolvePath);
      const note = destination && targets.get(destination.path)?.get(destination.fragment);
      if (!note) continue;
      const marker = referenceMarker(node);
      const sourceId = footnoteAttribute(node, 'id');
      const markerType = epubType(marker);
      marker.nodeName = marker.tagName = 'sup';
      marker.attrs = marker.attrs.filter(attr => attr !== markerType && attr.name !== 'href' && attr.name !== 'role');
      if (sourceId && !footnoteAttribute(marker, 'id')) marker.attrs.push({ name: 'id', value: sourceId });
      marker.attrs.push({ name: reference, value: note.id });
      marker.childNodes = [];
      converted = true;
    }
    for (const node of nodes) {
      if (!externalNote(node)) continue;
      const note = targets.get(chapter)?.get(footnoteAttribute(node, 'id') ?? '');
      if (!note) continue;
      for (const child of [...epubContentElements(node)]) {
        if (child.tagName !== 'a' || !(hasRole(child, 'backlink') || hasRole(child, 'noteref'))) continue;
        const destination = noteLink(footnoteAttribute(child, 'href'), chapter, resolvePath);
        if (!destination || !note.returnIds.get(destination.path)?.has(destination.fragment)) continue;
        const parent = child.parentNode;
        defaultTreeAdapter.detachNode(child);
        if (parent && 'tagName' in parent && parent.tagName === 'p'
          && parent.childNodes.every(item => 'value' in item && !item.value.trim())) defaultTreeAdapter.detachNode(parent);
      }
      const noteType = epubType(node);
      node.nodeName = node.tagName = 'aside';
      node.attrs = node.attrs.filter(attr => attr !== noteType && attr.name !== 'role');
      node.attrs.push({ name: definition, value: note.id });
      if (node.parentNode !== root) {
        defaultTreeAdapter.detachNode(node);
        defaultTreeAdapter.appendChild(root, node);
      }
    }
    // The generic HTML footnote rules must not convert one side of an
    // unsupported link. Let EPUB navigation handle both sides instead.
    for (const node of nodes) {
      if (hasRole(node, 'noteref') && !epubNoteReference(node) || hasRole(node, 'footnote') && !epubNoteTarget(node)) {
        const role = node.attrs.find(attr => attr.name === 'role');
        if (role) {
          role.value = role.value.split(/\s+/u).filter(value => value !== 'doc-noteref' && value !== 'doc-footnote').join(' ');
          if (!role.value) node.attrs = node.attrs.filter(attr => attr !== role);
        }
      }
    }
    return converted;
  };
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
