import { normalizeFontFamily, normalizeFontSize, normalizeTextStyleColor } from '../../src/text-style/values';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';
import { renderFieldStyleRuns } from './fonts';
import { blockFormat } from './block-formats';

export const customFormatsOption = {
  field: 'customFormats', name: '$t:interfaces.input-rich-text-html.custom_formats', type: 'json',
  meta: { interface: 'input-code', options: { language: 'json' } },
};

const inlineTags = new Set(['span', 'cite', 'abbr', 'kbd', 'samp', 'small', 'sub', 'sup', 'em', 'strong', 'mark']);
const styleChecks = new Map([
  ['color', normalizeTextStyleColor], ['background-color', normalizeTextStyleColor],
  ['font-size', normalizeFontSize], ['font-family', normalizeFontFamily],
  ['font-weight', value => /^(normal|bold|[1-9]00)$/.test(value)],
  ['font-style', value => /^(normal|italic|oblique)$/.test(value)],
  ['text-decoration', value => /^(underline|overline|line-through|none)$/.test(value)],
]);
const record = value => value && typeof value === 'object' && !Array.isArray(value);

const containerTags = new Set(['aside', 'section', 'article', 'div']);
function formatSpec(entry, container) {
  const tag = container ? entry.container : entry.inline;
  if (!(container ? containerTags : inlineTags).has(tag) || entry.wrapper || (container && entry.inline)) return;
  if (entry.attributes != null && !record(entry.attributes) || entry.styles != null && !record(entry.styles)) return;
  const attrs = {};
  if (entry.classes != null) {
    if (typeof entry.classes !== 'string') return;
    const names = entry.classes.trim().split(/\s+/).filter(Boolean);
    if (names.some(name => !/^[\w-]+$/u.test(name))) return;
    if (names.length) attrs.class = [...new Set(names)].join(' ');
  }
  const attributes = Object.entries(entry.attributes ?? {});
  if (!attrs.class && !attributes.length) return;
  // CSSOM gives us the same spelling used by the stock browser serializer.
  const element = document.createElement(tag);
  for (const [property, value] of Object.entries(entry.styles ?? {})) {
    if (typeof value !== 'string' || !styleChecks.get(property)?.(value)) return;
    element.style.setProperty(property, value);
    if (!element.style.getPropertyValue(property)) return;
  }
  for (const [name, value] of attributes) {
    if (!/^(title|lang|dir|aria-label|data-(?!fountain(?:-|$)|directus(?:-|$))[a-z][a-z0-9-]*)$/.test(name)
      || typeof value !== 'string') return;
    attrs[name] = value;
  }
  if (element.style.length) attrs.style = element.style.cssText;
  const entries = Object.entries(attrs);
  return {
    ...(container ? { group: 'block', content: 'block+' } : { ownsHTMLFormatting: true }),
    parseDOM: [{ tag, priority: 200, getAttrs: el =>
      el.attributes.length === entries.length && entries.every(([key, value]) => el.getAttribute(key) === value) ? {} : false }],
    toDOM: () => [tag, attrs, 0],
  };
}

function formatList(raw) {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  return Array.isArray(raw) ? raw : [];
}

export function buildFieldFormats(raw, enabledExtensions = [], bindings = []) {
  const marks = {}, nodes = {}, choices = [];
  function add(entry, name, group, button) {
    if (!record(entry) || typeof entry.title !== 'string' || !entry.title.trim()) return;
    if (!button && Array.isArray(entry.items) && group === undefined) {
      entry.items.forEach((child, index) => add(child, name + '_' + index, entry.title));
      return;
    }
    const container = !!button && entry.container !== undefined;
    const spec = formatSpec(entry, container);
    if (spec) {
      (container ? nodes : marks)[name] = spec;
      choices.push({ name, title: entry.title, group, button, container });
    } else if (button === undefined) {
      const block = blockFormat(entry);
      if (block) choices.push({ name, title: entry.title, group, block });
    }
  }
  formatList(raw).forEach((entry, i) => add(entry, 'directus_format_' + i));
  formatList(bindings).forEach((entry, i) => {
    const button = entry?.button;
    if (typeof button === 'string' && /^[a-z0-9-]+:[a-z0-9-]+$/.test(button)
      && enabledExtensions?.includes(button.split(':')[0]) && !choices.some(choice => choice.button === button)) {
      add(entry, 'directus_format_extension_' + i, undefined, button);
    }
  });
  const key = JSON.stringify(choices.map(({ name, block, container }) => [name, block ?? (container ? nodes : marks)[name].toDOM()]));
  return { marks, nodes, choices, key };
}

// Keep a configured format continuous across bold words and font changes.
// Links sit outside custom formats in the stock serializer.
export function renderFormattedRuns(content, renderChild) {
  const isFormat = mark => mark.type.name.startsWith('directus_format_');
  const hasFormats = content.some(child => child.marks.some(isFormat));
  // An authored emphasis element can span several differently formatted runs.
  const emphasis = node => node.marks[0]?.type.spec.attrs?.legacyTag ? node.marks[0] : undefined;
  if (!hasFormats && !content.some(emphasis)) return renderFieldStyleRuns(content, renderChild);
  const outer = node => emphasis(node) ?? (hasFormats
    ? node.marks.find(mark => mark.type.name === 'link') ?? node.marks.find(isFormat)
    : undefined);
  let html = '';
  for (let start = 0; start < content.length;) {
    const mark = outer(content[start]);
    let end = start + 1;
    while (end < content.length) {
      const next = outer(content[end]);
      if (mark !== next && !(mark && next && mark.eq(next))) break;
      end++;
    }
    const run = content.slice(start, end).map(node => {
      if (!mark) return node;
      const index = node.marks.indexOf(outer(node));
      return node.withMarks(node.marks.filter((_, i) => i !== index));
    });
    const render = (child, index) => renderChild(child, start + index);
    const inner = renderFormattedRuns(run, render) ?? run.map(render).join('');
    html += mark ? renderDOMOutputSpec((mark.type.spec.toHTML ?? mark.type.spec.toDOM)(mark), inner, mark.type.spec.linkProtocols) : inner;
    start = end;
  }
  return html;
}
