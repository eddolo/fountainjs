import { isSafeURL } from '../../src/index';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { insertStandaloneBlock } from './horizontal-rule';
import { blockMetadata, isBlockMetadata, readBlockMetadata } from './block-formats';
import { frameLegacyNames } from './legacy-attributes';
import { addInlineStyle, inlineStyle, readContainerStyle } from './inline-styles';

const isDimension = value => value === null || (Number.isInteger(value) && value >= 0);
export function isMediaSource(value, tag, keepLegacy = false) {
  if (keepLegacy && tag === 'iframe' && value === 'about:blank') return true;
  if (!isSafeURL(value)) return false;
  try { return ['https:', 'http:'].includes(new URL(value, 'https://directus.invalid/').protocol); }
  catch { return false; }
}

const frameOptions = new Set(['title', 'sandbox', 'allow', 'allowfullscreen', 'loading', 'referrerpolicy', 'frameborder']);
const allowedFrameOption = (name, keepLegacy) => frameOptions.has(name) || (keepLegacy && frameLegacyNames.has(name));
const validFrameOptions = (options, keepLegacy) => options !== null && typeof options === 'object' && !Array.isArray(options)
  && Object.entries(options).every(([key, value]) => allowedFrameOption(key, keepLegacy) && typeof value === 'string');
const validFrameAttributeOrder = value => value === undefined || Array.isArray(value)
  && new Set(value).size === value.length && value.every(name => typeof name === 'string'
    && (['src', 'width', 'height', 'style'].includes(name) || isBlockMetadata(name) || allowedFrameOption(name, true)));

function readMediaElement(element, keepLegacy, keepStyles) {
  const tag = element.localName;
  const frame = tag === 'iframe';
  const source = frame ? null : element.querySelector(':scope > source');
  const src = source?.getAttribute('src') ?? element.getAttribute('src');
  if (!isMediaSource(src, tag, keepLegacy || keepStyles)) return false;
  const style = keepStyles ? readContainerStyle(element) : undefined;
  if (element.hasAttribute('style') && !style) return false;
  const dimension = name => {
    const value = element.getAttribute(name);
    return value === null || value === '' ? null : Number(value);
  };
  const width = dimension('width'), height = dimension('height');
  if (!isDimension(width) || !isDimension(height)) return false;
  const options = {};
  if (frame) {
    for (const { name, value } of element.attributes) {
      if (allowedFrameOption(name, keepLegacy)) options[name] = value;
      else if (!['src','width','height'].includes(name) && !isBlockMetadata(name) && !(name === 'style' && style)) return false;
    }
  }
  const names = element.getAttributeNames();
  return {tag, src, width, height, type:source?.getAttribute('type') ?? null, frameOptions:options,
    ...(frame && options.title !== undefined && names.indexOf('title') < names.indexOf('src') && { frameTitleFirst: true }),
    ...(frame && (keepLegacy || style) && { frameAttributeOrder: names }),
    ...(style && { directusMediaStyle: style }),
    ...readBlockMetadata(element, frame ? 'title' : undefined), controls:!frame && element.hasAttribute('controls'), loop:!frame && element.hasAttribute('loop')};
}

export function parseMediaEmbed(markup, keepLegacy = false, keepStyles = false) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const element = template.content.querySelector('audio,video,iframe');
  if (!element) return null;
  if (element.localName !== 'iframe') {
    const source = element.firstElementChild;
    if (element.children.length > 1 || element.textContent.trim() ||
        element.getAttributeNames().some(name => !['src','width','height','controls','loop'].includes(name) && !isBlockMetadata(name)
          && !(keepStyles && name === 'style')) ||
        (source && (source.localName !== 'source' || element.hasAttribute('src') ||
          source.getAttributeNames().some(name => !['src','type'].includes(name))))) return null;
  }
  return readMediaElement(element, keepLegacy, keepStyles);
}

// Only the Directus HTML field writes this representation. The generic exporter
// keeps its existing iframe policy, and previews use a separate sandboxed frame.
export function storedMediaFrame(attrs, keepLegacy = false, keepStyles = false) {
  if (!isMediaSource(attrs.src, 'iframe', keepLegacy || keepStyles) || !validFrameOptions(attrs.frameOptions, keepLegacy)
    || !validFrameAttributeOrder(attrs.frameAttributeOrder) || !blockMetadata.validate(attrs.directusBlockAttrs)) return '';
  const frame = document.createElement('iframe');
  // Stock writes its global title before src; existing Fountain embeds can carry
  // it after the dimensions. Retain the spelling of both when reopening.
  const firstTitle = attrs.frameTitleFirst ? { title: attrs.frameOptions.title } : {};
  const values = { ...addInlineStyle(attrs.directusBlockAttrs ?? {}, keepStyles && attrs.directusMediaStyle),
    ...firstTitle, src: attrs.src, width: attrs.width, height: attrs.height, ...attrs.frameOptions };
  const names = new Set([...(attrs.frameAttributeOrder ?? []), ...Object.keys(values)]);
  for (const name of names) {
    if (Object.hasOwn(values, name) && values[name] != null) frame.setAttribute(name, String(values[name]));
  }
  return frame.outerHTML;
}

// Authors must be able to select and edit a clip even when its published player hides controls.
class MediaPlayerView {
  constructor(node, view) {
    const {tag, src, width, height, loop, controls} = node.attrs;
    const document = view.dom.ownerDocument;
    this.dom = document.createElement('div');
    this.dom.className = 'fountain-directus-player ' + tag;
    const player = this.player = document.createElement(tag);
    this.attrs = node.attrs;
    this.applyPlayerMetadata(node);
    if (tag === 'iframe') {
      player.setAttribute('sandbox', '');
      player.referrerPolicy = 'no-referrer';
      player.title = node.attrs.frameOptions.title || 'Embedded media';
      for (const name of ['frameborder', 'scrolling', 'marginwidth', 'marginheight']) {
        if (node.attrs.frameOptions[name] !== undefined) player.setAttribute(name, node.attrs.frameOptions[name]);
      }
      player.tabIndex = -1;
    } else {
      player.controls = view.editor.editable || controls;
      player.loop = loop;
    }
    player.src = src;
    if (tag !== 'audio') {
      if (width !== null) player.width = width;
      if (height !== null) player.height = height;
    }
    this.dom.append(player);
  }
  applyPlayerMetadata(node, previous = {}) {
    const metadata = addInlineStyle(node.attrs.directusBlockAttrs ?? {},
      node.type.spec.attrs.directusMediaStyle && node.attrs.directusMediaStyle);
    for (const name of Object.keys(previous)) {
      if (!Object.hasOwn(metadata, name)) this.player.removeAttribute(name);
    }
    for (const [name, value] of Object.entries(metadata)) this.player.setAttribute(name, value);
    this.metadata = metadata;
  }
  update(node) {
    const before = this.attrs, next = node.attrs;
    if (next.tag === 'iframe' || next.tag !== before.tag || next.src !== before.src ||
        next.width !== before.width || next.height !== before.height || next.controls !== before.controls || next.loop !== before.loop) return false;
    this.applyPlayerMetadata(node, this.metadata);
    this.attrs = next;
    return true;
  }
}

export const createMediaNode = (keepLegacy = false, keepStyles = false) => ({
  group: 'block', atom: true, selectable: true,
  keepLegacyMediaAttributes: keepLegacy,
  nodeView: MediaPlayerView,
  attrs: {
    directusBlockAttrs: blockMetadata,
    tag: { validate: value => ['audio','video','iframe'].includes(value) },
    src: { validate: value => isMediaSource(value) || ((keepLegacy || keepStyles) && value === 'about:blank') },
    type: { default: null, validate: value => value === null || typeof value === 'string' },
    frameOptions: { default: {}, validate: options => validFrameOptions(options, keepLegacy) },
    ...((keepLegacy || keepStyles) && { frameAttributeOrder: { default: undefined, validate: validFrameAttributeOrder } }),
    ...(keepStyles && { directusMediaStyle: inlineStyle }),
    frameTitleFirst: { default: undefined, validate: value => value === undefined || value === true },
    width: { default: null, validate: isDimension }, height: { default: null, validate: isDimension },
    controls: { default: true, validate: value => typeof value === 'boolean' },
    loop: { default: false, validate: value => typeof value === 'boolean' },
  },
  validate: node => isMediaSource(node.attrs.src, node.attrs.tag, keepLegacy || keepStyles)
    && (node.attrs.frameAttributeOrder === undefined || node.attrs.tag === 'iframe'),
  parseDOM: ['audio:has(> source[src]:only-child)', 'video:has(> source[src]:only-child)', 'iframe[src]']
    .map(tag => ({tag, priority:70, getAttrs: element => readMediaElement(element, keepLegacy, keepStyles)})),
  toDOM: ({attrs}) => attrs.tag === 'iframe' ? ['a', {href:attrs.src}, attrs.frameOptions.title || attrs.src]
    : [attrs.tag, {...addInlineStyle(attrs.directusBlockAttrs ?? {}, keepStyles && attrs.directusMediaStyle),
    width:attrs.width, height:attrs.height, loop:attrs.loop ? '' : null,
    controls:attrs.controls ? '' : null}, ['source', {src:attrs.src, type:attrs.type}]],
});
export const mediaNode = createMediaNode();

export function mediaTarget(editor) {
  if (!editor?.editable) return null;
  const { doc, selection } = editor.state;
  if (selection.kind === 'node') {
    const path = selection.nodePath;
    const node = getNodeAtPath(doc, path);
    return node.type.name === 'directus_media' ? { doc, path, attrs:node.attrs } : null;
  }
  return selection.kind === 'text' ? { doc, selection } : null;
}

export function saveMedia(editor, target, attrs) {
  const spec = editor?.state.schema.nodes.directus_media.spec;
  if (!editor?.editable || editor.state.doc !== target.doc
      || !isMediaSource(attrs.src, attrs.tag, spec.keepLegacyMediaAttributes || !!spec.attrs.directusMediaStyle) ||
      !isDimension(attrs.width) || !isDimension(attrs.height)) return false;
  const node = editor.state.schema.node('directus_media', attrs);
  if (target.path) return editor.dispatch(editor.createTransaction().setNodeAttrs(target.path, node.attrs));
  return editor.runCommandBatch(() => {
    editor.dispatch(editor.createTransaction().setSelection(target.selection));
    return insertStandaloneBlock(editor, node);
  });
}
