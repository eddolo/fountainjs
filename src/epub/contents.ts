import { html, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import type { Node } from '../core/schema';
import { xmlEscape } from '../docx/opc';
import { expandedXMLName } from '../docx/xml-names';
import type { XMLElement } from '../docx/xml-types';
import { orderContentsByChapter } from './contents-order';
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
type SourceContents = { title: string; entries: SourceEntry[]; hrefs: string[]; omitted: boolean };
const structure = 'http://www.idpf.org/2007/ops';
const ncx = 'http://www.daisy.org/z3986/2005/ncx/';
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

function normalizeLabel(value: string): string {
  const result = value.replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim();
  return result.length > 512 || badText.test(result) ? '' : result;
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
  return normalizeLabel(text.join(''));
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
export function readSourceContents(body: Tree.Element): SourceContents | undefined {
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

/** EPUB 2 uses NCX navMap for the same reading navigation that EPUB 3 stores in XHTML. */
export function readNCXContents(document: XMLElement): SourceContents | undefined {
  const children = (parent: XMLElement | undefined, name: string) => parent?.children.filter((node): node is XMLElement =>
    typeof node !== 'string' && expandedXMLName(node) === `${ncx}|${name}`) ?? [];
  const labelOf = (parent: XMLElement) => normalizeLabel(children(children(parent, 'navLabel')[0], 'text')[0]?.children
    .filter((part): part is string => typeof part === 'string').join('') ?? '');
  const map = children(children(document, 'ncx')[0], 'navMap')[0];
  if (!map) return;
  const hrefs: string[] = [];
  let count = 0;
  let omitted = false;
  const read = (parent: XMLElement, depth: number): SourceEntry[] => {
    const points = children(parent, 'navPoint');
    if (points.length && depth > maxDepth) throw new RangeError('EPUB contents nesting limit exceeded.');
    return points.flatMap(point => {
      if (++count > MAX_ARCHIVE_ENTRIES) throw new RangeError('EPUB contents entry limit exceeded.');
      const nested = read(point, depth + 1);
      const label = labelOf(point);
      if (!label) {
        omitted = true;
        return nested;
      }
      const href = children(point, 'content')[0]?.attrs.src?.trim();
      if (href) hrefs.push(href);
      else omitted = true;
      return [{ label, href, children: nested }];
    });
  };
  const entries = read(map, 1);
  return { title: labelOf(map) || 'Contents', entries, hrefs, omitted };
}

export function bindEPUBContents(
  source: SourceContents,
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
  hierarchyChanged?: () => void,
): string {
  interface ResolvedEntry {
    label: string;
    target?: ReturnType<typeof destination>;
    children: ResolvedEntry[];
  }
  const resolve = (entries: readonly EPUBContentsEntry[]): ResolvedEntry[] => entries.flatMap(entry => {
    const target = entry.target ? destination(entry.target) : undefined;
    const children = resolve(entry.children);
    if (!target && (entry.target || !children.length)) omitted();
    return target || children.length ? [{ label: entry.label, target, children }] : [];
  });
  const ordered = orderContentsByChapter(resolve(contents.entries), entry => entry.target?.order);
  if (ordered.hierarchyChanged) hierarchyChanged?.();
  const render = (entries: readonly ResolvedEntry[]): string => entries.map(entry => {
    const text = xmlEscape(entry.label);
    const label = entry.target ? `<a href="${xmlEscape(entry.target.href)}">${text}</a>` : `<span>${text}</span>`;
    return `<li>${label}${entry.children.length ? `<ol>${render(entry.children)}</ol>` : ''}</li>`;
  }).join('');
  return render(ordered.entries);
}
