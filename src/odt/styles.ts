import type { XMLElement } from '../docx/xml-types';
import { TABLE_EDGE_SIDES, type TableAppearance, type TableBorder, type TableEdgeSide } from '../core/table-appearance';
import { attr, children, kind } from './package';

export type Appearance = {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  position?: string; size?: string; color?: string; background?: string; family?: string;
  align?: string; spaceBefore?: string; spaceAfter?: string;
  indentStart?: number | null; indentEnd?: number | null; textIndent?: number | null; autoIndent?: boolean;
  outline?: string; writingMode?: string; breakBefore?: string; masterPage?: string;
  tableWidth?: number; tableAlign?: string; columnWidth?: number; cell?: TableAppearance;
};

export const emphasisTags = { strong: 'strong', em: 'em', underline: 'u', strike: 's', superscript: 'sup', subscript: 'sub' } as const;

export function odtEmphasis(style: Appearance): (keyof typeof emphasisTags)[] {
  const result: (keyof typeof emphasisTags)[] = [];
  if (style.bold) result.push('strong');
  if (style.italic) result.push('em');
  if (style.underline) result.push('underline');
  if (style.strike) result.push('strike');
  const position = style.position ?? '';
  if (position === 'super' || /^\+?[1-9]\d*(?:\.\d+)?%$/u.test(position)) result.push('superscript');
  else if (position === 'sub' || /^-[1-9]\d*(?:\.\d+)?%$/u.test(position)) result.push('subscript');
  return result;
}

const color = (value?: string) => value && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
const lengthFactors: Readonly<Record<string, number>> = { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, px: .75 };

export function points(value: string | undefined, maximum = 1500, signed = false): number | undefined {
  if (!value) return;
  const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(pt|cm|mm|in|pc|px)$/u.exec(value);
  if (!match) return;
  const amount = Number(match[1]) * lengthFactors[match[2]!]!;
  if ((signed || amount >= 0) && Math.abs(amount) <= maximum) return Math.round(amount * 1000) / 1000;
}

const pointStyle = (value?: string, maximum?: number) => {
  const amount = points(value, maximum);
  return amount === undefined ? undefined : `${amount}pt`;
};

export function readStyles(documents: readonly XMLElement[], warn: (code: string, message: string) => void) {
  const definitions = new Map<string, { parent?: string; style: Appearance }>();
  const defaults = new Map<string, Appearance>();
  const fonts = new Map<string, string>();
  const lists = new Map<string, XMLElement>();
  const cache = new Map<string, Appearance>();
  const sections = documents.flatMap(root => children(root).flatMap(doc => children(doc))
    .filter(node => ['office:font-face-decls', 'office:styles', 'office:automatic-styles'].includes(kind(node))));

  for (const section of sections) for (const node of children(section, 'style:font-face')) {
    const id = attr(node, 'style', 'name');
    const name = attr(node, 'svg', 'font-family');
    if (id && name) fonts.set(id, name);
  }

  function indent(value?: string): number | null | undefined {
    if (value === undefined) return;
    const amount = points(value, 1500, true);
    if (amount !== undefined) return amount;
    warn('odt-paragraph-indent-omitted', 'A relative or unsupported Writer paragraph indent was omitted.');
    return null;
  }

  function declarations(node: XMLElement): Appearance {
    const style: Appearance = {};
    const text = children(node, 'style:text-properties')[0];
    if (text) {
      const weight = attr(text, 'fo', 'font-weight');
      if (weight) style.bold = weight === 'bold' || Number(weight) >= 600;
      const slant = attr(text, 'fo', 'font-style');
      if (slant) style.italic = slant === 'italic' || slant === 'oblique';
      const underline = attr(text, 'style', 'text-underline-style');
      if (underline) style.underline = underline !== 'none';
      const strike = attr(text, 'style', 'text-line-through-style');
      if (strike) style.strike = strike !== 'none';
      const position = attr(text, 'style', 'text-position');
      if (position) style.position = position.trim().split(/\s+/)[0];
      const size = attr(text, 'fo', 'font-size');
      if (size) style.size = pointStyle(size, 400) ?? size;
      const foreground = attr(text, 'fo', 'color');
      if (foreground) style.color = color(foreground) ?? '';
      const highlight = attr(text, 'fo', 'background-color');
      if (highlight) style.background = color(highlight) ?? '';
      const fontName = attr(text, 'style', 'font-name');
      const effective = (attr(text, 'fo', 'font-family') || (fontName ? fonts.get(fontName) ?? fontName : '')).trim();
      const family = effective.replace(/^(['"])(.+)\1$/u, '$2');
      if (family && /^[\p{L}\p{N} ._-]{1,80}$/u.test(family)) style.family = family;
    }
    const paragraph = children(node, 'style:paragraph-properties')[0];
    if (paragraph) {
      const align = attr(paragraph, 'fo', 'text-align');
      if (align && ['start', 'end', 'left', 'right', 'center', 'justify'].includes(align)) style.align = align;
      const before = pointStyle(attr(paragraph, 'fo', 'margin-top'));
      const after = pointStyle(attr(paragraph, 'fo', 'margin-bottom'));
      if (before !== undefined) style.spaceBefore = before;
      if (after !== undefined) style.spaceAfter = after;
      const margin = attr(paragraph, 'fo', 'margin');
      const indentStart = indent(attr(paragraph, 'fo', 'margin-left') ?? margin);
      const indentEnd = indent(attr(paragraph, 'fo', 'margin-right') ?? margin);
      const textIndent = indent(attr(paragraph, 'fo', 'text-indent'));
      if (indentStart !== undefined) style.indentStart = indentStart;
      if (indentEnd !== undefined) style.indentEnd = indentEnd;
      if (textIndent !== undefined) style.textIndent = textIndent;
      const autoIndent = attr(paragraph, 'style', 'auto-text-indent');
      if (autoIndent !== undefined) {
        style.autoIndent = autoIndent === 'true' || autoIndent === '1';
        if (style.autoIndent) warn('odt-paragraph-indent-omitted', 'Writer automatic first-line indentation was omitted.');
      }
      const mode = attr(paragraph, 'style', 'writing-mode');
      if (mode) style.writingMode = mode;
      const pageBreak = attr(paragraph, 'fo', 'break-before');
      if (pageBreak) style.breakBefore = pageBreak;
    }
    const cell = children(node, 'style:table-cell-properties')[0];
    const shading = cell && attr(cell, 'fo', 'background-color');
    if (shading) style.background = color(shading) ?? '';
    if (cell) {
      const borders: Partial<Record<TableEdgeSide, TableBorder>> = {};
      const padding: Partial<Record<TableEdgeSide, number>> = {};
      for (const side of TABLE_EDGE_SIDES) {
        const value = attr(cell, 'fo', `border-${side}`) ?? attr(cell, 'fo', 'border');
        if (value === 'none' || value === 'hidden') borders[side] = { style: value };
        else if (value) {
          const [amount, line, paint] = value.trim().split(/\s+/u);
          const size = points(amount, 12);
          if (size !== undefined && size >= .125 && color(paint) && (line === 'solid' || line === 'double' || line === 'dotted' || line === 'dashed')) {
            borders[side] = { style: line, width: size, color: paint! };
          } else warn('odt-table-border-omitted', 'An unsupported table-cell border was omitted.');
        }
        const space = points(attr(cell, 'fo', `padding-${side}`) ?? attr(cell, 'fo', 'padding'), 1000);
        if (space !== undefined) padding[side] = space;
      }
      const vertical = attr(cell, 'style', 'vertical-align');
      const verticalAlign = vertical === 'middle' ? 'center' : vertical === 'top' || vertical === 'bottom' ? vertical : undefined;
      if (Object.keys(borders).length || Object.keys(padding).length || verticalAlign) {
        style.cell = { unit: 'pt', borders, padding, ...(verticalAlign ? { verticalAlign } : {}) };
      }
    }
    const table = children(node, 'style:table-properties')[0];
    if (table) {
      const width = points(attr(table, 'style', 'width'));
      if (width !== undefined) style.tableWidth = width;
      const align = attr(table, 'table', 'align');
      if (align && ['left', 'center', 'right'].includes(align)) style.tableAlign = align;
    }
    const column = children(node, 'style:table-column-properties')[0];
    const width = column && points(attr(column, 'style', 'column-width'));
    if (width !== undefined) style.columnWidth = width;
    const outline = attr(node, 'style', 'default-outline-level');
    if (outline) style.outline = outline;
    const masterPage = attr(node, 'style', 'master-page-name');
    if (masterPage !== undefined) style.masterPage = masterPage;
    return style;
  }

  for (const section of sections) for (const node of children(section)) {
    const type = kind(node);
    const family = attr(node, 'style', 'family');
    const name = attr(node, 'style', 'name');
    if (type === 'style:default-style' && family) defaults.set(family, declarations(node));
    if (type === 'style:style' && family && name) {
      definitions.set(`${family}\0${name}`, { parent: attr(node, 'style', 'parent-style-name'), style: declarations(node) });
    }
    if (type === 'text:list-style' && name) lists.set(name, node);
  }

  function resolve(family: string, name?: string, includeDefaults = true): Appearance {
    const base = includeDefaults ? defaults.get(family) : undefined;
    if (!name) return base ?? {};
    const key = `${family}\0${name}${includeDefaults ? '' : '\0'}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const chain: Appearance[] = [];
    const used = new Set<string>();
    let current: string | undefined = name;
    while (current) {
      if (used.size >= 64 || used.has(current)) {
        warn('odt-style-inheritance-omitted', 'A cyclic or overlong style chain was stopped.');
        break;
      }
      used.add(current);
      const item = definitions.get(`${family}\0${current}`);
      if (!item) break;
      chain.push(item.style);
      current = item.parent;
    }
    const effective = Object.assign({}, base, ...chain.reverse()) as Appearance;
    cache.set(key, effective);
    return effective;
  }

  return { resolve, lists };
}
