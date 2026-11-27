const glyphsByEditor = new WeakMap();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const shortcode = name => ':' + name.replace(/^:+|:+$/g, '') + ':';

export function setOutlineEmojiResolver(editor, resolve) {
  if (resolve) glyphsByEditor.set(editor, resolve);
}

export function outlineCustomEmojiImage(owner, id, alt) {
  if (!uuid.test(id)) return;
  const image = owner.createElement('img');
  image.alt = alt;
  image.src = '/api/emojis.redirect?id=' + id;
  return image;
}

class OutlineEmojiView {
  constructor(node, view) {
    this.dom = view.dom.ownerDocument.createElement('span');
    this.dom.className = 'fountain-outline-emoji';
    this.dom.contentEditable = 'false';
    this.resolveGlyph = glyphsByEditor.get(view.editor);
    this.update(node);
  }

  update(node) {
    const name = node.attrs['data-name'];
    if (this.name === name) return true;
    this.name = name;
    this.dom.dataset.name = name;
    const fallback = shortcode(name);
    const image = outlineCustomEmojiImage(this.dom.ownerDocument, name, 'Custom emoji');
    if (image) {
      image.addEventListener('error', () => {
        if (image.parentNode === this.dom) this.dom.textContent = fallback;
      }, { once: true });
      this.dom.replaceChildren(image);
    } else {
      this.dom.textContent = fallback;
      this.resolveGlyph?.(name).then(glyph => {
        if (glyph && this.name === name) this.dom.textContent = glyph;
      }).catch(() => {});
    }
    return true;
  }

  ignoreMutation() { return true; }
  destroy() { this.name = undefined; }
}

export const outlineEmoji = {
  group: 'inline', inline: true, atom: true, selectable: true,
  attrs: {
    'data-name': { default: 'grey_question', validate: value => typeof value === 'string' },
    legacyText: { default: undefined, validate: value => value === undefined || typeof value === 'string' },
  },
  validate: node => !node.marks.length,
  nodeView: OutlineEmojiView,
  toText: node => shortcode(node.attrs['data-name']),
  toDOM: node => ['span', { class: 'fountain-outline-emoji', 'data-name': node.attrs['data-name'] },
    shortcode(node.attrs['data-name'])],
};
