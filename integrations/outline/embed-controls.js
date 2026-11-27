import { setNodeAttributes } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { outlineEmbedDimension, outlineEmbedURL } from './embed';
import { captureOutlineCaret, resolveOutlineCaret } from './room';

export function createOutlineEmbedControls(owner, editor, fragment, insert, focusEditor) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Add embed';
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting fountain-outline-embed-details';
  panel.setAttribute('aria-label', 'Embed details');
  panel.hidden = true;
  function field(title, type) {
    const label = owner.createElement('label');
    const input = owner.createElement('input');
    input.type = type;
    if (type === 'number') { input.min = '1'; input.step = 'any'; }
    label.append(title + ' ', input);
    panel.append(label);
    return input;
  }
  const url = field('Embed URL', 'url');
  url.required = true;
  const width = field('Width (px)', 'number');
  const height = field('Height (px)', 'number');
  const save = owner.createElement('button');
  save.type = 'submit';
  const cancel = owner.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const message = owner.createElement('output');
  message.setAttribute('aria-live', 'polite');
  panel.append(save, cancel, message);
  let bookmark, selected;

  function refresh() {
    const { doc, selection } = editor.state;
    toggle.disabled = !editor.editable || selection.kind !== 'text' || !selection.isCollapsed;
    if (!editor.editable) bookmark = undefined;
    const node = editor.editable && selection.kind === 'node' && selection.nodeType === 'outline_embed'
      ? getNodeAtPath(doc, selection.nodePath) : undefined;
    if (node && (!selected || ['href', 'width', 'height'].some(key => node.attrs[key] !== selected.attrs[key]))) {
      message.textContent = '';
      url.value = node.attrs.href;
      width.value = outlineEmbedDimension(node.attrs.width) ?? '';
      height.value = outlineEmbedDimension(node.attrs.height) ?? '';
    }
    selected = node && { path: selection.nodePath, attrs: node.attrs };
    panel.hidden = !bookmark && !selected;
    cancel.hidden = !bookmark;
    save.textContent = bookmark ? 'Insert embed' : 'Apply embed details';
  }

  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', () => {
    if (toggle.disabled) return;
    const { doc, selection } = editor.state;
    bookmark = captureOutlineCaret(fragment, doc, selection);
    if (!bookmark) return;
    message.textContent = url.value = width.value = height.value = '';
    refresh();
    url.focus();
  });
  function close() {
    bookmark = undefined;
    refresh();
    focusEditor();
  }
  cancel.addEventListener('click', close);
  panel.addEventListener('keydown', event => {
    if (bookmark && event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      close();
    }
  });
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (!editor.editable || (!bookmark && !selected)) return;
    const href = url.value.trim();
    if (!outlineEmbedURL(href)) {
      message.textContent = 'Enter a complete HTTP or HTTPS URL.';
      return;
    }
    const attrs = { href };
    for (const [key, input] of [['width', width], ['height', height]]) {
      const value = input.valueAsNumber;
      if (!selected || outlineEmbedDimension(value) !== outlineEmbedDimension(selected.attrs[key]))
        attrs[key] = Number.isFinite(value) ? value : null;
    }
    if (selected) {
      if (setNodeAttributes(editor, selected.path, attrs)) focusEditor();
      return;
    }
    const position = resolveOutlineCaret(fragment, editor.state.doc, bookmark);
    if (!position) {
      message.textContent = 'The insertion point changed. Place the cursor and open the form again.';
      return;
    }
    editor.dispatch(editor.createTransaction().setSelection(position));
    if (insert(attrs)) close();
    else message.textContent = 'Outline could not insert an embed here.';
  });
  return { toggle, panel, refresh };
}
