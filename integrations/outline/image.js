import { isSafeURL } from '../../src/core';

const nullableText = value => value === null || typeof value === 'string';
const optionalDimension = value => value == null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
export const imageLayouts = new Map([[null, 'Default'], ['left-50', 'Left'], ['right-50', 'Right'], ['full-width', 'Full width']]);

function safeImageSource(value) {
  return (/^(?:https?:\/\/|\/|\.\.?\/|data:image\/)/i.test(value) || !/^[\w+.-]+:/.test(value))
    && (isSafeURL(value, { allowDataImage: true }) || /^data:image\/avif;base64,[a-z\d+/=]+$/i.test(value));
}

const allowedMark = mark => mark && typeof mark === 'object' && Object.keys(mark).every(key => key === 'type' || key === 'attrs')
  && mark.attrs && typeof mark.attrs === 'object' && !Array.isArray(mark.attrs)
  && (mark.type === 'link' ? typeof mark.attrs.href === 'string'
    : mark.type === 'comment' && typeof mark.attrs.id === 'string' && typeof mark.attrs.userId === 'string');

// Outline stores an atomic image inside a paragraph and uses alt as its caption.
// A dedicated adapter node keeps that data reversible without turning core figures into inline nodes.
export const outlineImage = {
  group: 'inline', inline: true, atom: true, selectable: true,
  attrs: {
    src: { default: '', validate: value => typeof value === 'string' },
    width: { default: undefined, validate: optionalDimension },
    height: { default: undefined, validate: optionalDimension },
    alt: { default: null, validate: nullableText },
    source: { default: null, validate: nullableText },
    layoutClass: { default: null, validate: nullableText },
    title: { default: null, validate: nullableText },
    assetMarks: { default: undefined, validate: value => value == null || Array.isArray(value) && value.every(allowedMark) },
    legacyText: { default: undefined, validate: value => value === undefined || typeof value === 'string' },
  },
  validate: node => node.marks.length === 0,
  toText: node => node.attrs.alt ? '[Image: ' + node.attrs.alt + ']' : '[Image]',
  toDOM(node) {
    const { src, width, height, alt, title, layoutClass, assetMarks } = node.attrs;
    const icon = layoutClass !== 'full-width' && width > 0 && width < 48;
    const link = assetMarks?.find(mark => mark.type === 'link')?.attrs.href;
    const comment = assetMarks?.find(mark => mark.type === 'comment' && !mark.attrs.resolved && !mark.attrs.draft);
    const renderable = safeImageSource(src.trim());
    const contents = renderable
      ? ['img', { src, width: width ?? undefined, height: height ?? undefined, alt: alt ?? '', title: title ?? undefined }]
      : ['span', { class: 'fountain-outline-image-missing' }, alt || 'Image unavailable'];
    return ['span', {
      class: 'fountain-outline-image' + (icon ? ' is-inline-icon' : ''),
      contenteditable: 'false',
      ...(imageLayouts.has(layoutClass) && layoutClass && { 'data-outline-image-layout': layoutClass }),
      ...(comment && { 'data-outline-comment': comment.attrs.id }),
    }, isSafeURL(link) ? ['a', { href: link }, contents] : contents,
    ...(!icon && alt && renderable ? [['span', { class: 'fountain-outline-image-caption' }, alt]] : [])];
  },
};
