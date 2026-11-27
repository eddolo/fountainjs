import { selectedAlignmentBlocks } from './alignment';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { SetBlockTypeStep } from '../../src/core/transaction/set-block-type-step';
import { nodeRangeAtPath, textPointToPosition } from '../../src/core/transaction/mapping';
import { selectedBlockPaths } from '../../src/core/block-range';

const textTag = /^(p|h[1-6])$/;
const tableTags = { table: 'table', table_row: 'tr', table_header: 'th', table_cell: 'td' };
const assetTags = { directus_asset: 'img', directus_inline_asset: 'img', directus_figure: 'figure', directus_caption: 'figcaption' };
const structuralTags = new Set([...Object.values(tableTags), ...Object.values(assetTags), 'audio', 'video', 'iframe']);
const fixed = ['class', 'title', 'lang'];
const metadataName = name => fixed.includes(name) || name === 'aria-label' ||
  /^data-(?!fountain(?:-|$)|directus(?:-|$)|pm(?:-|$))[a-z][a-z0-9-]*$/.test(name);
const validAttrs = value => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([key, val]) => metadataName(key) && typeof val === 'string');
const tokens = value => (value ?? '').split(/\s+/).filter(Boolean);
export const blockMetadata = { default: undefined, validate: value => value === undefined || validAttrs(value) };
export const isBlockMetadata = metadataName;
export function readBlockMetadata(element, except) {
  const entries = Array.from(element.attributes).filter(a => metadataName(a.name) && a.name !== except).map(a => [a.name, a.value]);
  return entries.length ? { directusBlockAttrs: Object.fromEntries(entries) } : {};
}

export function blockFormat(entry) {
  if (entry.wrapper || entry.inline || (entry.attributes != null && !validAttrs(entry.attributes)) ||
      (entry.classes != null && typeof entry.classes !== 'string')) return;
  const convert = typeof entry.block === 'string';
  const raw = convert ? entry.block : entry.selector;
  if (typeof raw !== 'string') return;
  const tags = raw.toLowerCase().split(',').map(tag => tag.trim());
  if (!tags.every(tag => textTag.test(tag) || structuralTags.has(tag)) || (convert && tags.length !== 1)) return;
  const { class: otherClasses, ...attributes } = entry.attributes ?? {};
  const classes = [...new Set([...tokens(entry.classes), ...tokens(otherClasses)])];
  if (!classes.length && !Object.keys(attributes).length) return;
  return { tags, convert: convert && textTag.test(tags[0]), classes, attributes };
}

// Stock stores ordinary HTML attributes on the block. Keep unrelated metadata
// in place when the author toggles one style off, including after rollback.
export function withBlockFormats(nodes) {
  const result = { ...nodes };
  for (const type of ['paragraph', 'heading']) {
    const spec = nodes[type];
    const rules = type === 'paragraph' ? ['p'] : Array.from({ length: 6 }, (_, i) => 'h' + (i + 1));
    result[type] = { ...spec, attrs: { ...spec.attrs, directusBlockAttrs: blockMetadata },
      parseDOM: [...rules.map(tag => ({ tag, priority: 100, getAttrs: el => {
        const { directusBlockAttrs: attrs } = readBlockMetadata(el);
        if (!attrs) return false;
        const bare = el.cloneNode(false);
        for (const name of Object.keys(attrs)) bare.removeAttribute(name);
        let base = {};
        if (bare.attributes.length) {
          const rule = spec.parseDOM?.find(rule => bare.matches(rule.tag) && rule.getAttrs?.(bare) !== false);
          if (!rule) return false;
          base = rule.getAttrs?.(bare) ?? {};
        }
        return { ...base, ...(type === 'heading' && { level: Number(tag[1]) }), directusBlockAttrs: attrs };
      } })), ...(spec.parseDOM ?? [])],
      toDOM: node => {
        const [tag, attrs, hole] = spec.toDOM(node);
        return [tag, { ...node.attrs.directusBlockAttrs, ...attrs }, hole];
      },
    };
  }
  return result;
}

function tagOf(node) {
  const name = node.type.name;
  if (name === 'heading') return 'h' + node.attrs.level;
  if (name === 'directus_media') return node.attrs.tag;
  return name === 'paragraph' ? 'p' : tableTags[name] ?? assetTags[name];
}

function textBlocks(editor, format) {
  const { doc, selection } = editor.state;
  return selectedAlignmentBlocks(editor.state).filter(({ node, path }) => {
    if (node.nodeSize === 2) {
      // An untouched trailing paragraph is outside the formatting operation.
      if (selection.kind === 'range') {
        const inside = nodeRangeAtPath(doc, path).from + 1;
        if (selection.anchor !== inside && selection.head !== inside) return false;
      } else if (selection.kind !== 'text' || ![selection.path, selection.endPath].some(endpoint =>
        endpoint.length === path.length + 1 && path.every((step, i) => endpoint[i] === step))) return false;
    }
    if (format.tags.includes(tagOf(node))) return true;
    if (!format.convert) return false;
    // Stock Directus requires a paragraph at the start of each list item.
    const parent = getNodeAtPath(doc, path.slice(0, -1));
    return !(parent.type.name === 'list_item' && path.at(-1) === 0 && format.tags[0] !== 'p');
  });
}

function eligible(editor, format) {
  const blocks = format.tags.some(tag => textTag.test(tag)) ? textBlocks(editor, format) : [];
  if (!format.tags.some(tag => structuralTags.has(tag))) return blocks;
  const { doc, selection } = editor.state;
  const roots = selection.kind === 'node' ? [selection.nodePath] : selection.kind === 'cell' ? selection.cellPaths : selection.kind === 'text' && selection.isCollapsed
    ? [selection.path] : selectedBlockPaths(doc, selection);
  const seen = new Set();
  function add(node, path, grid) {
    if (node.type.name === 'table') grid = !!node.attrs.directusGrid;
    const key = path.join('.');
    const tag = tagOf(node);
    if (structuralTags.has(tag) && (grid || !tableTags[node.type.name]) && format.tags.includes(tag) && !seen.has(key)) {
      seen.add(key);
      blocks.push({ node, path });
    }
    return grid;
  }
  function descend(node, path, grid) {
    for (const [i, child] of node.content.entries()) {
      if (child.isText) continue;
      const next = [...path, i];
      descend(child, next, add(child, next, grid));
    }
  }
  const textRange = format.tags.includes('img') && selection.kind === 'text' && !selection.isCollapsed
    ? [textPointToPosition(doc, selection.path, selection.from), textPointToPosition(doc, selection.endPath, selection.to)]
    : selection.kind === 'range' ? [selection.structuralFrom, selection.structuralTo] : null;
  for (const path of roots) {
    let node = doc, grid = false;
    for (let i = 0; i < path.length; i++) {
      node = node.child(path[i]);
      grid = add(node, path.slice(0, i + 1), grid);
    }
    if (['cell', 'all', 'node'].includes(selection.kind)) descend(node, path, grid);
    else if (textRange && format.tags.includes('img')) {
      node.content.forEach((child, index) => {
        if (tagOf(child) !== 'img') return;
        const childPath = [...path, index], { from, to } = nodeRangeAtPath(doc, childPath);
        if (from < textRange[1] && to > textRange[0]) add(child, childPath, grid);
      });
    }
  }
  return blocks;
}

function carries(node, format) {
  if (!format.tags.includes(tagOf(node))) return false;
  const attrs = formatMetadata(node);
  return format.classes.length ? format.classes.every(name => tokens(attrs.class).includes(name))
    : Object.entries(format.attributes).every(([key, value]) => attrs[key] === value);
}

function formatMetadata(node) {
  const attrs = node.attrs.directusBlockAttrs ?? {};
  if (tagOf(node) === 'iframe' && node.attrs.frameOptions.title !== undefined) return { ...attrs, title: node.attrs.frameOptions.title };
  return tagOf(node) === 'img' && node.attrs.title !== null ? { ...attrs, title: node.attrs.title } : attrs;
}

export function blockFormatActive(editor, format) {
  const blocks = eligible(editor, format);
  return blocks.length > 0 && blocks.every(({ node }) => carries(node, format));
}

export function toggleBlockFormat(editor, format) {
  if (!editor.editable) return false;
  const blocks = eligible(editor, format);
  if (!blocks.length) return false;
  const clear = blocks.every(({ node }) => carries(node, format));
  const tr = editor.createTransaction();
  for (const { node, path } of blocks) {
    const meta = { ...formatMetadata(node) };
    const classes = tokens(meta.class);
    const next = clear ? classes.filter(token => !format.classes.includes(token)) : [...new Set([...classes, ...format.classes])];
    if (next.length) meta.class = next.join(' ');
    else delete meta.class;
    for (const [name, value] of Object.entries(format.attributes)) {
      if (clear) delete meta[name];
      else meta[name] = value;
    }
    const tagName = tagOf(node);
    const owned = {};
    if (tagName === 'img') {
      owned.title = meta.title ?? null;
      delete meta.title;
    }
    if (tagName === 'iframe') {
      if (Object.hasOwn(format.attributes, 'title')) {
        owned.frameOptions = { ...node.attrs.frameOptions };
        if (clear) delete owned.frameOptions.title;
        else owned.frameOptions.title = meta.title;
        owned.frameTitleFirst = clear ? undefined : true;
      }
      delete meta.title;
    }
    // Match the stock global attributes' registration order on new writes.
    const ordered = ['class', 'lang', ...Object.keys(meta).filter(key => key.startsWith('data-')), 'aria-label', 'title']
      .filter(key => Object.hasOwn(meta, key)).map(key => [key, meta[key]]);
    const directusBlockAttrs = ordered.length ? Object.fromEntries(ordered) : undefined;
    if (!format.convert || clear) {
      tr.setNodeAttrs(path, { directusBlockAttrs, ...owned });
      continue;
    }
    const tag = format.tags[0];
    const attrs = { ...node.attrs, directusBlockAttrs };
    if (tag === 'p') delete attrs.level;
    else attrs.level = Number(tag[1]);
    const type = editor.state.schema.nodes[tag === 'p' ? 'paragraph' : 'heading'];
    tr.step(new SetBlockTypeStep(path, type.create(attrs, node.content)));
  }
  return editor.dispatch(tr);
}
