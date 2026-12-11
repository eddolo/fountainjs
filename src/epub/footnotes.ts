import type { DefaultTreeAdapterTypes as Tree } from 'parse5';

const reference = 'data-fountain-footnote-reference';
const definition = 'data-fountain-footnote-definition';
export const epubFootnoteReturns = 'data-fountain-epub-note-returns';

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

/** Keep publication-only navigation out of editable footnote content. */
export function restoreEPUBFootnotes(root: Tree.Element): void {
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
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
    for (const child of node.childNodes) if ('tagName' in child) pending.push(child);
  }
}
