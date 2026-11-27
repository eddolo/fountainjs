import { textDirectionDOMAttributes } from '../../src/core/text-direction';

const preferences = new WeakMap();

export function setChecklistVisibilityPreferences(editor, options) {
  preferences.set(editor, options);
}

export class OutlineChecklistView {
  constructor(node, view, getPath) {
    const owner = view.dom.ownerDocument;
    this.node = node;
    this.getPath = getPath;
    this.preferences = preferences.get(view.editor);
    this.dom = owner.createElement('div');
    this.dom.className = 'fountain-outline-checklist';
    this.toggle = owner.createElement('button');
    this.toggle.type = 'button';
    this.toggle.contentEditable = 'false';
    this.toggle.hidden = true;
    this.toggle.addEventListener('click', this.changeVisibility);
    this.contentDOM = owner.createElement('ul');
    this.contentDOM.dataset.type = 'task-list';
    this.dom.append(this.toggle, this.contentDOM);
  }

  changeVisibility = () => {
    const id = this.node.attrs.outlineChecklistId;
    if (!id || this.toggle.hidden) return;
    this.preferences.setHidden(id, !this.preferences.isHidden(id));
    this.refreshToggle();
  };

  refreshToggle() {
    const id = this.node.attrs.outlineChecklistId;
    const canFilter = id && this.preferences && this.completed > 0;
    const hidden = Boolean(canFilter && this.preferences.isHidden(id));
    this.toggle.hidden = !canFilter;
    this.dom.toggleAttribute('data-outline-checklist-hidden', hidden);
    this.toggle.textContent = hidden ? 'Show ' + this.completed + ' completed' : 'Hide completed';
  }

  update(node) {
    this.node = node;
    return true;
  }

  updateDocument(document) {
    const parent = this.getPath().slice(0, -1).reduce((node, index) => node.child(index), document);
    const direction = textDirectionDOMAttributes(this.node.attrs).dir;
    if (direction) this.contentDOM.dir = direction;
    else this.contentDOM.removeAttribute('dir');
    this.completed = 0;
    if (parent.type.name !== 'task_item') {
      this.node.descendants((child, path, owner) => {
        if (path.length && child.type.name === 'task_list' && owner?.type.name !== 'task_item') return false;
        if (child.type.name === 'task_item' && child.attrs.checked) this.completed += 1;
      });
    }
    this.refreshToggle();
  }

  stopEvent(event) {
    return this.toggle.contains(event.target);
  }

  ignoreMutation(mutation) {
    return this.toggle.contains(mutation.target)
      || mutation.target === this.dom && mutation.attributeName === 'data-outline-checklist-hidden';
  }

  destroy() {
    this.toggle.removeEventListener('click', this.changeVisibility);
  }
}
