import { attribute } from './attribute';
import type { DefaultTreeAdapterTypes } from 'parse5';
import { isParagraphLayout, type ParagraphLayout } from '../core/paragraph-layout';
import { splitStyleDeclarations } from '../html/style-declarations';

type Element = DefaultTreeAdapterTypes.Element;
export const epubStylesheetLimit = 128 * 1024;
export const readerStyles = 'body{margin:1em;line-height:1.55}img{max-width:100%;height:auto}figure{margin:1em 0}figcaption{font-size:.9em}pre{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse}td,th{padding:.3em .5em;border:1px solid #808080}blockquote{border-inline-start:2px solid #808080;padding-inline-start:1em}[data-fountain-math="block"]{text-align:center;margin:1em 0}';
const textAlign = /^(left|right|center|justify|start|end)$/i;
const length = /^(?:0|-?\d{1,4}(?:\.\d{1,4})?(?:pt|px))$/i;
const color = /^#[\da-f]{3}(?:[\da-f]{3})?$/i;
const breakValue = /^(?:always|page|auto|avoid(?:-page|-column|-region)?|left|right|recto|verso|column|region|initial|inherit|unset|revert(?:-layer)?)$/i;
const supported: Readonly<Record<string, RegExp>> = {
  'text-align': textAlign,
  'font-weight': /^(?:[1-9]00|normal|bold|bolder|lighter)$/i,
  'font-style': /^(normal|italic)$/i,
  'font-size': length,
  'font-family': /^[\p{L}\d _,.'"-]{1,160}$/u,
  'text-decoration': /^(?:none|underline|line-through)(?:\s+(?:underline|line-through))?$/i,
  color, 'background-color': color,
  'line-height': /^(?:[1-9]\d{0,2}(?:\.\d{1,4})?(?:pt|px)?|0\.\d{1,4})$/i,
  'text-indent': length,
  'break-before': breakValue, 'break-after': breakValue, 'break-inside': /^(?:auto|avoid(?:-page|-column|-region)?|initial|inherit|unset|revert(?:-layer)?)$/i,
  display: /^(?:none|contents|(?:inline-)?(?:block|flex|grid|table)|inline|list-item|flow-root|initial|inherit|unset|revert(?:-layer)?)$/i,
};
const paragraph = /^(?:p|h[1-6])$/;
const breakProperty = /^(?:break-|display)/u;
const inheritedProperty = /^(?:text-align|line-height|text-indent)$/u;
const inheritValue = /^(?:inherit|unset)$/i;
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//gu, '');

interface Declaration { name: string; value: string; important: boolean }
interface Winner extends Declaration { weight: number; order: number }
interface PageBreak { before: boolean; after: boolean; hidden: boolean }
interface Compound {
  tag: string;
  classes: string[];
  ids: string[];
  direct: boolean;
}
interface Rule {
  selector: Compound[];
  declarations: Declaration[];
  specificity: number;
  order: number;
}
interface MatchElement { tag: string; id?: string; classes: Set<string> }
interface InheritedLayout { align?: string; lineHeight?: string; indent?: string }

function declarations(source: string): Declaration[] {
  return splitStyleDeclarations(source).flatMap(item => {
    const match = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(!\s*important)?\s*$/iu.exec(item);
    if (!match) return [];
    const name = match[1].toLowerCase().replace(/^page-(?=break-(?:before|after|inside)$)/u, ''), value = match[2];
    const box = /^(margin|padding)(?:-(top|right|bottom|left|(?:inline|block)(?:-start|-end)?))?$/.exec(name);
    if (box) {
      const padding = box[1] === 'padding';
      const edge = box[2];
      const edges = !edge ? ['top', 'right', 'bottom', 'left'] : edge === 'inline' || edge === 'block'
        ? [edge + '-start', edge + '-end'] : [edge];
      const parts = value.split(/\s+/);
      if (parts.length > edges.length || !parts.every(part => length.test(part) && !(padding && part.startsWith('-')))) return [];
      return edges.flatMap((side, i) => {
        if (side === 'block-start') side = 'top';
        if (side === 'block-end') side = 'bottom';
        if (padding) {
          if (side !== 'top' && side !== 'bottom') return [];
          side = 'padding-' + side;
        }
        return [{ name: side, value: parts[i] ?? parts[i % 2] ?? parts[0], important: !!match[3] }];
      });
    }
    return Object.hasOwn(supported, name) && (supported[name].test(value)
      || inheritedProperty.test(name) && (inheritValue.test(value) || /^initial$/i.test(value))
      || name === 'line-height' && /^normal$/i.test(value))
      ? [{ name, value, important: !!match[3] }] : [];
  });
}

// Read complete top-level rules without treating quoted braces, URL parentheses
// or rules inside media queries as standalone CSS. Nothing from this scan is executed.
function readRules(source: string, add: (selectors: string, body: string) => void) {
  let start = 0, body = 0, depth = 0, parens = 0, quote = '';
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') { index++; continue; }
    if (quote) {
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '(') parens++;
    else if (char === ')') parens = Math.max(0, parens - 1);
    else if (!parens && char === '{') { if (depth++ === 0) body = index; }
    else if (!parens && char === '}' && depth > 0 && --depth === 0) {
      add(source.slice(start, body), source.slice(body + 1, index));
      start = index + 1;
    } else if (!parens && !depth && char === ';') start = index + 1;
  }
}

function setAttribute(element: Element, name: string, value: string) {
  const attr = element.attrs.find(item => item.name === name);
  if (attr) attr.value = value;
  else element.attrs.push({ name, value });
}
function points(value: string | undefined) {
  if (!value || !length.test(value)) return undefined;
  return Number.parseFloat(value) * (/px$/i.test(value) ? .75 : 1);
}

function apply(winners: Map<string, Winner>, values: Declaration[], specificity: number, order: number, rtl: boolean) {
  for (const declaration of values) {
    const weight = specificity + (declaration.important ? 1_000_000 : 0);
    // Margin edges use short keys until projection. Resolve inline edges
    // before comparing weights so physical and logical rules compete.
    const key = declaration.name;
    const name = key === 'inline-start' ? rtl ? 'right' : 'left'
      : key === 'inline-end' ? rtl ? 'left' : 'right'
      : key;
    const prior = winners.get(name);
    if (!prior || weight > prior.weight || weight === prior.weight && order >= prior.order) {
      winners.set(name, { ...declaration, name, weight, order });
    }
  }
}

function pageBreak(winners: ReadonlyMap<string, Declaration>): PageBreak | undefined {
  const forced = (name: string) => /^(?:always|page)$/i.test(winners.get(name)?.value ?? '');
  const before = forced('break-before'), after = forced('break-after');
  if (before || after) return { before, after, hidden: winners.get('display')?.value.toLowerCase() === 'none' };
}

function inherited(value: string | undefined, parent: string | undefined, initial: string) {
  if (!value || inheritValue.test(value)) return parent;
  return value.toLowerCase() === 'initial' ? initial : value;
}

function parseSelector(source: string): Compound[] | undefined {
  const parts = source.replace(/\s*>\s*/gu, ' >').trim().split(/\s+/u);
  if (parts.length > 4) return;
  const selector: Compound[] = [];
  for (const part of parts) {
    const match = /^(>?)([a-z][\w-]*)?((?:[.#][\w-]+){0,4})$/iu.exec(part);
    if (!match || !match[2] && !match[3] || match[1] && !selector.length) return;
    const compound: Compound = { tag: match[2]?.toLowerCase() ?? '', classes: [], ids: [], direct: !!match[1] };
    for (const [, prefix, name] of match[3].matchAll(/([.#])([\w-]+)/gu)) {
      (prefix === '.' ? compound.classes : compound.ids).push(name);
    }
    selector.push(compound);
  }
  return selector;
}

function matchElement(element: Element): MatchElement {
  return { tag: element.tagName, id: attribute(element, 'id'), classes: new Set((attribute(element, 'class') ?? '').split(/\s+/u)) };
}

function matchesPart(part: Compound, element: MatchElement) {
  return (!part.tag || part.tag === element.tag) && part.ids.every(id => id === element.id)
    && part.classes.every(name => element.classes.has(name));
}

function matchesScope(selector: Compound[], ancestors: readonly MatchElement[]) {
  // Each bit represents a matched selector prefix. Keeping all prefixes allows
  // a descendant to match through a farther ancestor when a nearer one fails.
  const last = selector.length - 1;
  let parentMatches = 0, ancestorMatches = 0;
  for (const ancestor of ancestors) {
    let current = 0;
    for (let index = 0; index < last; index++) {
      const part = selector[index];
      const earlier = part.direct ? parentMatches : ancestorMatches;
      if ((index === 0 || earlier & (1 << (index - 1))) && matchesPart(part, ancestor)) current |= 1 << index;
    }
    parentMatches = current;
    ancestorMatches |= current;
  }
  return (selector[last].direct ? parentMatches : ancestorMatches) & (1 << (last - 1));
}

function paragraphLayout(value: (name: string) => string | undefined, scope: InheritedLayout, rtl: boolean) {
  const avoid = (name: string) => /^avoid(?:-page)?$/i.test(value(name) ?? '');
  const scalar = scope.lineHeight;
  const padding = (edge: string) => {
    const size = points(value('padding-' + edge));
    return size === 0 && value(edge) ? undefined : size;
  };
  const top = padding('top'), bottom = padding('bottom');
  const before = top ?? points(value('top')), after = bottom ?? points(value('bottom'));
  const insideBefore = top !== undefined, insideAfter = bottom !== undefined;
  const start = points(value(rtl ? 'right' : 'left'));
  const end = points(value(rtl ? 'left' : 'right'));
  const indent = points(scope.indent);
  const line = scalar ? points(scalar) ?? Number(scalar) : undefined;
  return {
    unit: 'pt',
    keepWithNext: avoid('break-after') || undefined,
    keepLinesTogether: avoid('break-inside') || undefined,
    spacingBefore: before !== undefined && before >= 0 ? before : undefined,
    spacingAfter: after !== undefined && after >= 0 ? after : undefined,
    innerSpacing: insideBefore ? insideAfter ? 'both' : 'before' : insideAfter ? 'after' : undefined,
    indentStart: start,
    indentEnd: end,
    ...(indent !== undefined && (indent < 0 ? { hangingIndent: -indent } : { firstLineIndent: indent })),
    ...(line && (/[a-z]$/i.test(scalar!) ? { lineHeight: line, lineHeightUnit: 'pt', lineHeightRule: 'exact' }
      : { lineHeight: line, lineHeightUnit: 'multiple', lineHeightRule: 'auto' })),
    ...(scalar?.toLowerCase() === 'normal' && { lineHeightRule: 'normal' }),
  } satisfies ParagraphLayout;
}

// Only omit redundant metadata if the importer recovers the exact layout
// from this paragraph's own declarations. Retain non-CSS attributes and
// layouts relying on inherited properties.
export function layoutFromStyle(css: string) {
  const winners = new Map<string, Winner>();
  apply(winners, declarations(css), 0, 0, false);
  const value = (key: string) => winners.get(key)?.value;
  return JSON.stringify(paragraphLayout(value, { lineHeight: value('line-height'), indent: value('text-indent') }, false));
}

export function epubStyleSources(head: Element | undefined, readStylesheet: (href: string) => string | undefined) {
  const styleSources: string[] = [];
  if (head) {
    let length = 0;
    for (const node of head.childNodes) {
      if (!('tagName' in node)) continue;
      const media = attribute(node, 'media')?.trim().toLowerCase();
      const type = attribute(node, 'type')?.trim().toLowerCase();
      if (media && media !== 'all' && media !== 'screen' || type && type !== 'text/css') continue;
      const source = node.tagName === 'style'
        ? node.childNodes.flatMap(child => 'value' in child ? [child.value] : []).join('')
        : node.tagName === 'link' && attribute(node, 'rel')?.trim().toLowerCase() === 'stylesheet'
          ? readStylesheet(attribute(node, 'href') ?? '') : undefined;
      if (!source || length + source.length > epubStylesheetLimit) continue;
      // The bundled stylesheet supplies reading defaults, not authored
      // paragraph attributes. Keep any additional publisher rules intact.
      const generated = node.tagName === 'link' && attribute(node, 'href') === 'book.css'
        && source.startsWith(readerStyles);
      styleSources.push(generated ? source.slice(readerStyles.length) : source);
      length += source.length;
    }
  }
  return styleSources;
}

// Let the original-layout exporter inspect the same cascade without
// rewriting the source elements it needs for precise XHTML edits.
export function visitEPUBStyles(body: Element, sources: readonly string[], inspect: (
  element: Element, winners: ReadonlyMap<string, Winner>, scope: InheritedLayout, rtl: boolean,
) => void) {
  const buckets = new Map<string, Rule[]>();
  let order = 0;
  for (const source of sources) readRules(withoutComments(source), (selectors, text) => {
    const group = declarations(text);
    if (!group.length) return;
    for (const name of selectors.trim().split(/\s*,\s*/u)) {
      if (order >= 2_000) break;
      const selector = parseSelector(name);
      if (!selector) continue;
      const { tag, classes, ids } = selector[selector.length - 1];
      const key = ids[0] ? '#' + ids[0] : classes[0] ? '.' + classes[0] : tag;
      const bucket = buckets.get(key) ?? [];
      const specificity = selector.reduce((sum, part) => sum + part.ids.length * 1_000 + 10 * part.classes.length + Number(!!part.tag), 0);
      bucket.push({ selector, declarations: group, order: order++, specificity });
      buckets.set(key, bucket);
    }
  });
  const ancestors: MatchElement[] = [];
  const root = body.parentNode && 'tagName' in body.parentNode ? body.parentNode : body;
  const visit = (element: Element, parent: InheritedLayout, rtl: boolean, depth: number): void => {
    if (depth > 128) throw new RangeError('EPUB chapter exceeds the allowed nesting depth.');
    const dir = attribute(element, 'dir')?.toLowerCase();
    if (dir === 'ltr' || dir === 'rtl') rtl = dir === 'rtl';
    const subject = order ? matchElement(element) : undefined;
    const winners = new Map<string, Winner>();
    if (subject) {
      const candidates = [...(buckets.get(subject.tag) ?? []), ...(subject.id ? buckets.get('#' + subject.id) ?? [] : []),
        ...[...subject.classes].flatMap(name => buckets.get('.' + name) ?? [])];
      for (const rule of candidates) {
        const selector = rule.selector;
        if (matchesPart(selector[selector.length - 1], subject) && (selector.length === 1 || matchesScope(selector, ancestors))) {
          apply(winners, rule.declarations, rule.specificity, rule.order, rtl);
        }
      }
    }
    const inline = attribute(element, 'style') ?? '';
    if (inline) apply(winners, declarations(withoutComments(inline)), 100_000, order, rtl);
    const value = (name: string) => winners.get(name)?.value;
    const scope = {
      align: inherited(value('text-align'), parent.align, 'start'),
      lineHeight: inherited(value('line-height'), parent.lineHeight, 'normal'),
      indent: inherited(value('text-indent'), parent.indent, '0'),
    };
    inspect(element, winners, scope, rtl);
    if (subject) ancestors.push(subject);
    if (element === root && root !== body) visit(body, scope, rtl, 0);
    else for (const child of element.childNodes) if ('tagName' in child) visit(child, scope, rtl, depth + 1);
    if (subject) ancestors.pop();
  };
  visit(root, {}, false, 0);
}

export function applyEPUBStyles(body: Element, sources: readonly string[]) {
  const breaks = new WeakMap<Element, PageBreak>();
  visitEPUBStyles(body, sources, (element, winners, scope, rtl) => {
    const boundary = pageBreak(winners);
    if (boundary) breaks.set(element, boundary);
    const value = (name: string) => winners.get(name)?.value;
    const inline = attribute(element, 'style') ?? '';
    if (paragraph.test(element.tagName) && !attribute(element, 'data-fountain-paragraph-layout')) {
      const layout = paragraphLayout(value, scope, rtl);
      if (Object.values(layout).slice(1).some(item => item !== undefined) && isParagraphLayout(layout)) {
        setAttribute(element, 'data-fountain-paragraph-layout', JSON.stringify(layout));
      }
    }
    const projected = [...winners.values()].flatMap(({ name, value: current }) =>
      breakProperty.test(name) ? [] : [(/^(top|bottom|left|right)$/.test(name) ? 'margin-' : '') + name + ':' + current]);
    if (scope.align && scope.align !== value('text-align') && paragraph.test(element.tagName)) projected.push('text-align:' + scope.align);
    if (projected.length) setAttribute(element, 'style', [inline, ...projected].filter(Boolean).join(';'));
  });
  return (element: Element) => breaks.get(element);
}
