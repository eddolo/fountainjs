import { isSafeURL } from '../../src/core';

const textOrNull = value => value === null || typeof value === 'string';
const dimension = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const downloadSource = href => isSafeURL(href) && /^(?:https?:\/\/|\/|\.{1,2}\/)/i.test(href) ? href : undefined;

export const isPdfAttachment = attrs => attrs.contentType === 'application/pdf' || /\.pdf$/i.test(attrs.title);

function nativePdfSource(attrs, owner) {
  const href = downloadSource(attrs.href);
  if (!href || !isPdfAttachment(attrs)) return;
  const url = new URL(href, owner.baseURI);
  if (url.origin === owner.location?.origin && url.pathname === '/api/attachments.redirect'
    && uuid.test(url.searchParams.get('id') ?? '')) return url.href;
}

class OutlineAttachmentView {
  constructor(node, view) {
    this.view = view;
    const owner = view.dom.ownerDocument;
    this.dom = owner.createElement('div');
    this.dom.className = 'fountain-outline-attachment';
    this.dom.contentEditable = 'false';
    const header = owner.createElement('div');
    header.className = 'fountain-outline-attachment__header';
    this.title = owner.createElement('strong');
    this.metadata = owner.createElement('span');
    this.download = owner.createElement('a');
    this.download.textContent = 'Download';
    this.download.target = '_blank';
    this.download.rel = 'noopener noreferrer';
    header.append(this.title, this.metadata, this.download);
    this.dom.append(header);
    this.update(node);
  }

  update(node) {
    if (node.type.name !== 'outline_attachment') return false;
    const { title, href, size, contentType, preview, width, height } = node.attrs;
    this.title.textContent = title || 'Attachment';
    this.metadata.textContent = [contentType, size ? new Intl.NumberFormat().format(size) + ' bytes' : ''].filter(Boolean).join(' · ');
    const source = downloadSource(href);
    this.download.hidden = !source;
    if (source) {
      this.download.href = source;
      this.download.download = title;
      this.download.setAttribute('aria-label', 'Download ' + title);
    }
    const pdf = preview && this.view.mount.dataset.outlinePdfPreviews === 'true'
      ? nativePdfSource(node.attrs, this.dom.ownerDocument) : undefined;
    if (!pdf) {
      this.embed?.remove();
      this.embed = undefined;
    } else {
      if (!this.embed) {
        this.embed = this.dom.ownerDocument.createElement('embed');
        this.embed.type = 'application/pdf';
        this.dom.append(this.embed);
      }
      this.embed.title = title + ' preview';
      if (this.embed.src !== pdf) this.embed.src = pdf;
      this.embed.style.height = height > 0 ? height + 'px' : '28rem';
    }
    this.dom.style.maxWidth = width > 0 ? width + 'px' : '';
    return true;
  }

  stopEvent(event) { return this.download.contains(event.target) || this.embed === event.target; }
  ignoreMutation() { return true; }
}

export const outlineAttachment = {
  group: 'block', atom: true, selectable: true,
  attrs: {
    id: { default: null, validate: textOrNull },
    href: { default: null, validate: textOrNull },
    title: { validate: value => typeof value === 'string' },
    size: { default: 0, validate: value => Number.isSafeInteger(value) && value >= 0 },
    preview: { default: false, validate: value => typeof value === 'boolean' },
    width: { default: null, validate: dimension },
    height: { default: null, validate: dimension },
    contentType: { default: null, validate: textOrNull },
  },
  nodeView: OutlineAttachmentView,
  toText: node => node.attrs.title,
  toDOM: node => downloadSource(node.attrs.href)
    ? ['a', { href: node.attrs.href, download: node.attrs.title }, node.attrs.title]
    : ['span', {}, node.attrs.title],
};
