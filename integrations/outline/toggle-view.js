const preferences = new WeakMap();

export function setOutlineTogglePreferences(editor, options) {
  preferences.set(editor, options);
}

export class OutlineToggleView {
  constructor(node, view) {
    const owner = view.dom.ownerDocument;
    this.preferences = preferences.get(view.editor);
    this.dom = owner.createElement('div');
    this.dom.className = 'fountain-outline-toggle';
    this.button = owner.createElement('button');
    this.button.type = 'button';
    this.button.contentEditable = 'false';
    this.button.addEventListener('click', this.changeFold);
    this.contentDOM = owner.createElement('div');
    this.contentDOM.className = 'fountain-outline-toggle-content';
    this.dom.append(this.button, this.contentDOM);
    this.update(node);
  }

  changeFold = () => {
    this.folded = !this.folded;
    if (this.node.attrs.id) this.preferences?.setFolded(this.node.attrs.id, this.folded);
    this.refresh();
  };

  refresh() {
    const title = this.node.content[0].textContent.trim() || 'section';
    this.dom.toggleAttribute('data-outline-folded', this.folded);
    this.button.setAttribute('aria-expanded', String(!this.folded));
    this.button.setAttribute('aria-label', (this.folded ? 'Expand ' : 'Collapse ') + title);
    this.button.textContent = this.folded ? '▸' : '▾';
  }

  update(node) {
    const id = node.attrs.id;
    if (!this.node || id !== this.node.attrs.id) {
      this.folded = Boolean(id && (this.preferences?.isFolded(id) ?? true));
    }
    this.node = node;
    this.refresh();
    return true;
  }

  stopEvent(event) {
    return this.button.contains(event.target);
  }

  ignoreMutation(mutation) {
    return this.button.contains(mutation.target)
      || mutation.target === this.dom && mutation.attributeName === 'data-outline-folded';
  }

  destroy() {
    this.button.removeEventListener('click', this.changeFold);
  }
}
