import { nodeRangeAtPath, selectionAtPosition } from '../../src/core';

const preferences = new WeakMap();
const views = new WeakMap();
const sectionSelector = '.fountain-outline-toggle';

export function setOutlineTogglePreferences(editor, options) {
  preferences.set(editor, options);
}

function setFolded(sections, folded) {
  const ids = [];
  for (const section of sections) {
    if (section.folded === folded) continue;
    section.folded = folded;
    section.refresh();
    if (section.node.attrs.id) ids.push(section.node.attrs.id);
  }
  if (ids.length) sections[0].preferences?.setFolded(ids, folded);
}

export function revealOutlineToggleAncestors(target) {
  const sections = [];
  for (let wrapper = target.closest(sectionSelector); wrapper; wrapper = wrapper.parentElement?.closest(sectionSelector)) {
    const section = views.get(wrapper);
    if (section?.folded && section.contentDOM.contains(target) && !section.contentDOM.firstElementChild?.contains(target))
      sections.push(section);
  }
  if (sections.length) setFolded(sections, false);
}

export class OutlineToggleView {
  constructor(node, view, getPath) {
    const owner = view.dom.ownerDocument;
    this.view = view;
    this.getPath = getPath;
    this.preferences = preferences.get(view.editor);
    this.dom = owner.createElement('div');
    this.dom.className = 'fountain-outline-toggle';
    views.set(this.dom, this);
    this.button = owner.createElement('button');
    this.button.type = 'button';
    this.button.contentEditable = 'false';
    this.button.title = 'Alt toggles nested sections. Ctrl or Command toggles all sections.';
    this.button.setAttribute('aria-keyshortcuts', 'Alt+Enter Control+Enter Meta+Enter');
    this.button.addEventListener('click', this.changeFold);
    this.button.addEventListener('keydown', this.onKeyDown);
    this.contentDOM = owner.createElement('div');
    this.contentDOM.className = 'fountain-outline-toggle-content';
    this.dom.append(this.button, this.contentDOM);
    this.update(node);
  }

  changeFold = event => {
    const all = event.metaKey || event.ctrlKey;
    const root = all ? this.view.dom : this.dom;
    const sections = all || event.altKey
      ? [...(all ? [] : [this]), ...[...root.querySelectorAll(sectionSelector)].map(element => views.get(element)).filter(Boolean)]
      : [this];
    const folded = !this.folded;
    if (folded) this.moveSelectionOutOfFoldedBody(sections);
    setFolded(sections, folded);
  };

  onKeyDown = event => {
    if (event.isComposing || event.key !== 'Enter' || !(event.altKey || event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!event.repeat) this.changeFold(event);
  };

  moveSelectionOutOfFoldedBody(sections) {
    const { editor } = this.view;
    const { doc, selection } = editor.state;
    if (selection.kind === 'all') return;
    const paths = selection.nodePath ? [selection.nodePath] : [selection.path, selection.endPath];
    for (const section of sections) {
      const path = section.getPath();
      if (!paths.some(candidate => candidate?.[path.length] > 0
        && path.every((part, index) => part === candidate[index]))) continue;
      const title = nodeRangeAtPath(doc, [...path, 0]);
      const target = selectionAtPosition(doc, title.from + 1, 1);
      editor.dispatch(editor.createTransaction().setSelection(target));
      break;
    }
  }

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
    this.button.removeEventListener('keydown', this.onKeyDown);
    views.delete(this.dom);
  }
}
