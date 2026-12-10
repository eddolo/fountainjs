import type { DefaultTreeAdapterTypes } from 'parse5';
import { isParagraphLayout, type ParagraphLayout } from '../core/paragraph-layout';
import { splitStyleDeclarations } from '../html/style-declarations';

type Element = DefaultTreeAdapterTypes.Element;
export const epubStylesheetLimit = 128 * 1024;
const textAlign = /^(left|right|center|justify|start|end)$/i;
const length = /^(?:0|-?\d{1,4}(?:\.\d{1,4})?(?:pt|px))$/i;
const color = /^#[\da-f]{3}(?:[\da-f]{3})?$/i;
const supported: Readonly<Record<string, RegExp>> = {
  'text-align': textAlign,
  'font-weight': /^(?:[1-9]00|normal|bold|bolder|lighter)$/i,
  'font-style': /^(normal|italic)$/i,
  'font-size': length,
  'font-family': /^[\p{L}\d _,.'"-]{1,160}$/u,
  'text-decoration': /^(?:none|underline|line-through)(?:\s+(?:underline|line-through))?$/i,
  color, 'background-color': color,
  'line-height': /^(?:[1-9]\d{0,2}(?:\.\d{1,4})?(?:pt|px)?|0\.\d{1,4})$/i,
  'padding-top': length, 'padding-bottom': length,
  'margin-top': length, 'margin-bottom': length, 'margin-left': length, 'margin-right': length,
  'text-indent': length,
};
const paragraph = /^(?:p|h[1-6])$/;

interface Declaration { name: string; value: string; important: boolean }
interface Rule {
  tag: string;
  classes: string[];
  declarations: Declaration[];
  specificity: number;
  order: number;
}

function declarations(source: string): Declaration[] {
  return splitStyleDeclarations(source).flatMap(item => {
    const match = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(!\s*important)?\s*$/iu.exec(item);
    if (!match) return [];
    const name = match[1].toLowerCase(), value = match[2];
    return Object.hasOwn(supported, name) && supported[name].test(value)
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

const attribute = (element: Element, name: string) => element.attrs.find(value => value.name === name)?.value;
function setAttribute(element: Element, name: string, value: string) {
  const attr = element.attrs.find(item => item.name === name);
  if (attr) attr.value = value;
  else element.attrs.push({ name, value });
}
function points(value: string | undefined) {
  if (!value || !length.test(value)) return undefined;
  return Number.parseFloat(value) * (/px$/i.test(value) ? .75 : 1);
}

export function applyEPUBStyles(body: Element, sources: readonly string[]) {
  const buckets = new Map<string, Rule[]>();
  let order = 0;
  for (const source of sources) readRules(source.replace(/\/\*[\s\S]*?\*\//gu, ''), (selectors, text) => {
    const group = declarations(text);
    if (!group.length) return;
    for (const name of selectors.trim().split(/\s*,\s*/u)) {
      const match = /^([a-z][\w-]*)?((?:\.[\w-]+){0,4})$/i.exec(name);
      if (!match || !name || order >= 2_000) continue;
      const tag = match[1]?.toLowerCase() || '';
      const classes = match[2].split('.').slice(1);
      const key = classes[0] ? '.' + classes[0] : tag;
      const bucket = buckets.get(key) ?? [];
      bucket.push({ tag, classes, declarations: group, order: order++, specificity: 10 * classes.length + Number(!!tag) });
      buckets.set(key, bucket);
    }
  });
  if (!order) return false;
  const visit = (element: Element, inherited: string | undefined, rtl: boolean, depth: number): void => {
    if (depth > 128) throw new RangeError('EPUB chapter exceeds the allowed nesting depth.');
    const classes = new Set((attribute(element, 'class') ?? '').split(/\s+/u));
    const winners = new Map<string, Declaration & { weight: number; order: number }>();
    const apply = (values: Declaration[], specificity: number, sequence: number) => {
      for (const declaration of values) {
        const weight = specificity + (declaration.important ? 10_000 : 0);
        const prior = winners.get(declaration.name);
        if (!prior || weight > prior.weight || weight === prior.weight && sequence >= prior.order) {
          winners.set(declaration.name, { ...declaration, weight, order: sequence });
        }
      }
    };
    const candidates = [...(buckets.get(element.tagName) ?? []), ...[...classes].flatMap(name => buckets.get('.' + name) ?? [])];
    for (const rule of candidates) {
      if ((!rule.tag || rule.tag === element.tagName) && rule.classes.every(name => classes.has(name))) {
        apply(rule.declarations, rule.specificity, rule.order);
      }
    }
    const inline = attribute(element, 'style') ?? '';
    apply(declarations(inline), 1_000, order);
    const value = (name: string) => winners.get(name)?.value;
    const align = value('text-align') ?? inherited;
    const dir = attribute(element, 'dir');
    if (dir === 'ltr' || dir === 'rtl') rtl = dir === 'rtl';
    if (paragraph.test(element.tagName) && !attribute(element, 'data-fountain-paragraph-layout')) {
      const scalar = value('line-height');
      const before = points(value('padding-top')) ?? points(value('margin-top'));
      const after = points(value('padding-bottom')) ?? points(value('margin-bottom'));
      const start = points(value(rtl ? 'margin-right' : 'margin-left'));
      const end = points(value(rtl ? 'margin-left' : 'margin-right'));
      const indent = points(value('text-indent'));
      const line = scalar ? points(scalar) ?? Number(scalar) : undefined;
      const layout: ParagraphLayout = {
        unit: 'pt',
        ...(before !== undefined && before >= 0 && { spacingBefore: before }),
        ...(after !== undefined && after >= 0 && { spacingAfter: after }),
        ...(start !== undefined && { indentStart: start }),
        ...(end !== undefined && { indentEnd: end }),
        ...(indent !== undefined && (indent < 0 ? { hangingIndent: -indent } : { firstLineIndent: indent })),
        ...(line && (/[a-z]$/i.test(scalar!) ? { lineHeight: line, lineHeightUnit: 'pt', lineHeightRule: 'exact' }
          : { lineHeight: line, lineHeightUnit: 'multiple', lineHeightRule: 'auto' })),
      };
      if (Object.keys(layout).length > 1 && isParagraphLayout(layout)) {
        setAttribute(element, 'data-fountain-paragraph-layout', JSON.stringify(layout));
      }
    }
    const projected = [...winners.values()].map(({ name, value: current }) => name + ':' + current);
    if (align && !value('text-align') && paragraph.test(element.tagName)) projected.push('text-align:' + align);
    if (projected.length) setAttribute(element, 'style', [inline, ...projected].filter(Boolean).join(';'));
    for (const child of element.childNodes) if ('tagName' in child) visit(child, align, rtl, depth + 1);
  };
  visit(body, undefined, attribute(body, 'dir') === 'rtl'
    || (body.parentNode && 'tagName' in body.parentNode && attribute(body.parentNode, 'dir') === 'rtl') === true, 0);
  return true;
}
