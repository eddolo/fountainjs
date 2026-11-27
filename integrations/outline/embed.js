const previewsByEditor = new WeakMap();

export function setOutlineEmbedPreview(editor, render) {
  if (render) previewsByEditor.set(editor, render);
}

export function outlineEmbedURL(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\u0000-\u001f\u007f]/u.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url;
  } catch { /* Keep the saved value visible as text. */ }
}

export function outlineEmbedDimension(value) {
  const numeric = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
  return typeof numeric === 'number' && Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

let nextPreviewId = 0;
class OutlineEmbedView {
  constructor(node, view) {
    const owner = view.dom.ownerDocument;
    this.renderPreview = previewsByEditor.get(view.editor);
    this.dom = owner.createElement('div');
    this.dom.className = 'fountain-outline-embed';
    this.preview = owner.createElement('div');
    this.preview.id = 'fountain-outline-embed-preview-' + ++nextPreviewId;
    this.source = owner.createElement('div');
    this.source.className = 'fountain-outline-embed__source';
    this.dom.append(this.preview, this.source);
    this.update(node);
  }

  update(node) {
    if (node.type.name !== 'outline_embed') return false;
    const { href, width, height } = node.attrs;
    if (this.node?.attrs.href === href && this.node.attrs.width === width && this.node.attrs.height === height) {
      this.node = node;
      return true;
    }
    this.node = node;
    const url = outlineEmbedURL(href);
    const owner = this.dom.ownerDocument;
    const label = owner.createElement(url ? 'a' : 'span');
    label.textContent = href || 'Unavailable embed URL';
    if (url) {
      label.href = url.href;
      label.target = '_blank';
      label.rel = 'noopener noreferrer';
    }
    this.source.replaceChildren(label);
    const frameWidth = outlineEmbedDimension(width);
    this.dom.style.maxWidth = frameWidth ? frameWidth + 'px' : '';
    this.renderPreview?.(this.preview, url && url.origin !== owner.location?.origin
      ? { href: url.href, height: outlineEmbedDimension(height) } : undefined);
    return true;
  }

  stopEvent(event) { return Boolean(event.target.closest?.('a, iframe, button')); }
  ignoreMutation() { return true; }
  destroy() { this.renderPreview?.(this.preview, undefined); }
}

const dimension = value => value == null || typeof value === 'string' || Number.isFinite(value);
export const outlineEmbed = {
  group: 'block', atom: true, selectable: true,
  attrs: {
    href: { required: true, validate: value => typeof value === 'string' },
    width: { default: undefined, validate: dimension },
    height: { default: undefined, validate: dimension },
    legacyContent: { default: undefined, validate: value => value === undefined || Array.isArray(value) },
  },
  validate: node => !node.marks.length,
  nodeView: OutlineEmbedView,
  toText: node => node.attrs.href,
  toDOM(node) {
    const { href } = node.attrs;
    const url = outlineEmbedURL(href);
    return url
      ? ['a', { class: 'fountain-outline-embed-link', href: url.href, rel: 'noopener noreferrer' }, href]
      : ['span', { class: 'fountain-outline-embed-link' }, href || 'Unavailable embed URL'];
  },
};
