import { setNodeAttributes } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { imageLayouts } from './image';

export function createOutlineImageControls(owner, editor, upload, focusEditor) {
  const add = owner.createElement('button');
  add.type = 'button';
  add.textContent = 'Add image';
  const file = owner.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;
  file.setAttribute('aria-label', 'Image file');
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting fountain-outline-image-details';
  panel.setAttribute('aria-label', 'Image details');
  const caption = owner.createElement('input');
  caption.setAttribute('aria-label', 'Caption');
  const captionLabel = owner.createElement('label');
  captionLabel.append('Caption ', caption);
  const layout = owner.createElement('select');
  layout.setAttribute('aria-label', 'Image layout');
  for (const [key, name] of imageLayouts) {
    const option = owner.createElement('option');
    option.value = key ?? '';
    option.textContent = name;
    layout.append(option);
  }
  const layoutLabel = owner.createElement('label');
  layoutLabel.append('Layout ', layout);
  const save = owner.createElement('button');
  save.type = 'submit';
  save.textContent = 'Apply image details';
  panel.append(captionLabel, layoutLabel, save);
  let current;
  let pending = false;
  function refresh() {
    const { doc, selection } = editor.state;
    if (selection.kind === 'node' && selection.nodeType === 'outline_image') {
      const node = getNodeAtPath(doc, selection.nodePath);
      current = { node, path: selection.nodePath };
    } else current = undefined;
    panel.hidden = !editor.editable || !current;
    add.disabled = pending || !editor.editable || selection.kind !== 'text' || !selection.isCollapsed
      || !selection.path.length || !['paragraph', 'heading'].includes(getNodeAtPath(doc, selection.path.slice(0, -1)).type.name);
    if (!panel.hidden) {
      if (owner.activeElement !== caption) caption.value = current.node.attrs.alt ?? '';
      layout.value = current.node.attrs.layoutClass ?? '';
    }
  }
  add.addEventListener('mousedown', event => { if (event.button === 0) event.preventDefault(); });
  add.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const selected = file.files?.[0];
    file.value = '';
    if (!selected || add.disabled) return;
    pending = true;
    refresh();
    try { await upload(selected); }
    finally {
      pending = false;
      refresh();
    }
  });
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (!editor.editable || !current) return;
    const { node, path } = current;
    const layoutClass = layout.value || (imageLayouts.has(node.attrs.layoutClass) ? null : node.attrs.layoutClass);
    const alt = caption.value || null;
    if (setNodeAttributes(editor, path, { alt, layoutClass })) focusEditor();
  });
  return { add, file, panel, refresh };
}
