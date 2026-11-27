import { isSafeURL } from '../../src/core';

const textOrNull = value => value === null || typeof value === 'string';
const dimension = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
const mediaSource = src => isSafeURL(src) && !/^(?:mailto|tel|xmpp):/i.test(src.trim()) ? src : undefined;
const captionText = node => node.attrs.title || 'Video';

class OutlineVideoView {
  constructor(node, view) {
    const owner = view.dom.ownerDocument;
    this.dom = owner.createElement('figure');
    this.dom.className = 'fountain-outline-video';
    this.dom.contentEditable = 'false';
    this.video = owner.createElement('video');
    this.video.controls = true;
    this.video.playsInline = true;
    this.video.preload = 'metadata';
    this.caption = owner.createElement('figcaption');
    this.download = owner.createElement('a');
    this.download.target = '_blank';
    this.download.rel = 'noopener noreferrer';
    this.download.textContent = 'Download video';
    this.dom.append(this.video, this.caption, this.download);
    this.update(node);
  }
  update(node) {
    if (node.type.name !== 'outline_video') return false;
    const { src, width, height } = node.attrs;
    const source = mediaSource(src);
    const caption = captionText(node);
    this.caption.textContent = caption;
    this.video.setAttribute('aria-label', caption);
    this.video.hidden = !source;
    this.download.hidden = !source;
    this.dom.style.inlineSize = width > 0 ? width + 'px' : '';
    this.video.style.aspectRatio = width > 0 && height > 0 ? width + ' / ' + height : '';
    for (const [attribute, value] of [['width', width], ['height', height]]) {
      if (value > 0) this.video.setAttribute(attribute, String(value));
      else this.video.removeAttribute(attribute);
    }
    if (source) {
      if (this.video.getAttribute('src') !== source) this.video.setAttribute('src', source);
      this.download.href = source;
      this.download.download = caption;
    } else {
      if (this.video.hasAttribute('src')) {
        this.video.removeAttribute('src');
        this.video.load();
      }
      this.download.removeAttribute('href');
    }
    return true;
  }
  stopEvent(event) { return this.video === event.target || this.download.contains(event.target); }
  ignoreMutation() { return true; }
  destroy() {
    if (this.video.hasAttribute('src')) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    }
  }
}

export const outlineVideo = {
  group: 'block', atom: true, selectable: true,
  attrs: {
    id: { default: null, validate: textOrNull },
    src: { default: null, validate: textOrNull },
    width: { default: null, validate: dimension },
    height: { default: null, validate: dimension },
    title: { default: null, validate: textOrNull },
  },
  nodeView: OutlineVideoView,
  toText: captionText,
  toDOM(node) {
    const { src, width, height } = node.attrs;
    const source = mediaSource(src);
    return ['figure', {},
      ...(source ? [['video', { src: source, controls: true, preload: 'metadata', width, height }]] : []),
      ['figcaption', captionText(node)]];
  },
};
