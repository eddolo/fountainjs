import { html, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import type { Node } from '../core/schema';
import { xmlEscape } from '../docx/opc';
import { MAX_ARCHIVE_ENTRIES } from './profile';

export interface EPUBContentsEntry {
  readonly label: string;
  readonly target?: string;
  readonly children: readonly EPUBContentsEntry[];
}

export interface EPUBContents {
  readonly title: string;
  readonly entries: readonly EPUBContentsEntry[];
}

type SourceEntry = { label: string; href?: string; children: SourceEntry[] };
const structure = 'http://www.idpf.org/2007/ops';
const bookmark = /^epub-bookmark-[1-9]\d{0,5}$/u;
const badText = /[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u;
const maxDepth = 16;
const omittedContent = new Set(['script', 'style', 'template', 'iframe', 'object']);

function attribute(node: Tree.Element, name: string): string | undefined {
  return node.attrs.find(value => value.name === name)?.value;
}

function elements(node: Tree.Element): Tree.Element[] {
  return node.childNodes.filter((child): child is Tree.Element => 'tagName' in child && child.namespaceURI === html.NS.HTML);
}

function label(node: Tree.Element): string {
  const pending: Tree.ChildNode[] = [node];
  const text: string[] = [];
  while (pending.length) {
    const child = pending.pop()!;
    if ('value' in child) text.push(child.value);
    else if ('tagName' in child && !omittedContent.has(child.tagName)) {
      if (child.tagName === 'img') text.push(attribute(child, 'alt') || '');
      else for (let index = child.childNodes.length - 1; index >= 0; index--) pending.push(child.childNodes[index]!);
    }
  }
  const result = text.join('').replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim();
  if (result.length > 512 || badText.test(result)) return '';
  return result;
}

function isContentsNav(node: Tree.Element): boolean {
  return node.tagName === 'nav' && node.attrs.some(attr => {
    if (!attr.name.endsWith(':type') || !attr.value.split(/\s+/u).includes('toc')) return false;
    const declaration = `xmlns:${attr.name.slice(0, -5)}`;
    for (let current: Tree.ParentNode | null = node; current && 'tagName' in current; current = current.parentNode) {
      const namespace = attribute(current, declaration);
      if (namespace !== undefined) return namespace === structure;
    }
    return false;
  });
}

/** Read labels and hierarchy from a bounded EPUB 3 navigation document. */
export function readSourceContents(body: Tree.Element) {
  const stack = [body];
  let nav: Tree.Element | undefined;
  while (stack.length && !nav) {
    const node = stack.pop()!;
    if (isContentsNav(node)) nav = node;
    else {
      const children = elements(node);
      for (let index = children.length - 1; index >= 0; index--) stack.push(children[index]!);
    }
  }
  const children = nav ? elements(nav) : [];
  const list = children.find(node => node.tagName === 'ol');
  if (!list) return;
  const heading = children.find(node => /^h[1-6]$/u.test(node.tagName));
  const hrefs: string[] = [];
  let count = 0;
  let omitted = false;
  const read = (parent: Tree.Element, depth: number): SourceEntry[] => {
    if (depth > maxDepth) throw new RangeError('EPUB contents nesting limit exceeded.');
    const entries: SourceEntry[] = [];
    for (const item of elements(parent)) {
      if (++count > MAX_ARCHIVE_ENTRIES) throw new RangeError('EPUB contents entry limit exceeded.');
      const parts = elements(item);
      const title = parts[0];
      if (item.tagName !== 'li' || !title || !['span', 'a'].includes(title.tagName)) {
        omitted = true;
        continue;
      }
      const sublist = parts.find(node => node.tagName === 'ol');
      const nested = sublist ? read(sublist, depth + 1) : [];
      const value = label(title);
      if (!value) {
        omitted = true;
        entries.push(...nested);
        continue;
      }
      const href = title.tagName === 'a' ? attribute(title, 'href')?.trim() : undefined;
      if (href) hrefs.push(href);
      else if (title.tagName === 'a' || !nested.length) omitted = true;
      entries.push({ label: value, href, children: nested });
    }
    return entries;
  };
  const entries = read(list, 1);
  return { title: heading && label(heading) || 'Contents', entries, hrefs, omitted };
}

export function bindEPUBContents(
  source: NonNullable<ReturnType<typeof readSourceContents>>,
  resolve: (href: string) => string | undefined,
  omitted: () => void,
): EPUBContents {
  const bind = (entry: SourceEntry): EPUBContentsEntry => {
    const target = entry.href ? resolve(entry.href) : undefined;
    if (entry.href && !target) omitted();
    return { label: entry.label, ...(target ? { target } : {}), children: entry.children.map(bind) };
  };
  return { title: source.title, entries: source.entries.map(bind) };
}

/** Read a valid, portable EPUB contents tree from the document. */
export function readEPUBContents(document: Node): EPUBContents | undefined {
  const value = document.attrs.epubContents;
  if (!value || typeof value !== 'object') return;
  const contents = value as EPUBContents;
  const validText = (text: unknown): text is string => typeof text === 'string' && !!text.trim() && text.length <= 512 && !badText.test(text);
  let count = 0;
  const valid = (entries: unknown, depth: number): boolean => Array.isArray(entries) && (depth <= maxDepth || !entries.length)
    && entries.every(entry => ++count <= MAX_ARCHIVE_ENTRIES && entry && validText(entry.label)
      && (entry.target === undefined || typeof entry.target === 'string' && bookmark.test(entry.target))
      && valid(entry.children, depth + 1));
  if (validText(contents.title) && valid(contents.entries, 1)) return contents;
}

export function writeEPUBContents(
  contents: EPUBContents,
  destination: (id: string) => { href: string; order: number } | undefined,
  omitted: () => void,
): string {
  const render = (entries: readonly EPUBContentsEntry[]): { markup: string; order: number }[] => {
    const result: { markup: string; order: number }[] = [];
    for (const entry of entries) {
      const target = entry.target ? destination(entry.target) : undefined;
      const nested = render(entry.children);
      if (!target && (entry.target || !nested.length)) omitted();
      if (!target && !nested.length) continue;
      const text = xmlEscape(entry.label);
      const label = target ? `<a href="${xmlEscape(target.href)}">${text}</a>` : `<span>${text}</span>`;
      result.push({ order: target?.order ?? nested[0]!.order,
        markup: `<li>${label}${nested.length ? `<ol>${nested.map(item => item.markup).join('')}</ol>` : ''}</li>` });
    }
    return result.sort((a, b) => a.order - b.order);
  };
  return render(contents.entries).map(item => item.markup).join('');
}
