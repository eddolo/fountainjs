import { setNodeAttributes } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { imageLayouts } from './image';
import { createOutlineFilePicker } from './file-picker';

export function createOutlineImageControls(owner, editor, upload, focusEditor) {
  const picker = createOutlineFilePicker(owner, 'Add image', 'Image file', 'image/*', upload);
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
  function refresh() {
    const { doc, selection } = editor.state;
    if (selection.kind === 'node' && selection.nodeType === 'outline_image') {
      const node = getNodeAtPath(doc, selection.nodePath);
      current = { node, path: selection.nodePath };
    } else current = undefined;
    panel.hidden = !editor.editable || !current;
    picker.setAvailable(editor.editable && selection.kind === 'text' && selection.isCollapsed && selection.path.length > 0
      && ['paragraph', 'heading'].includes(getNodeAtPath(doc, selection.path.slice(0, -1)).type.name));
    if (!panel.hidden) {
      if (owner.activeElement !== caption) caption.value = current.node.attrs.alt ?? '';
      layout.value = current.node.attrs.layoutClass ?? '';
    }
  }
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (!editor.editable || !current) return;
    const { node, path } = current;
    const layoutClass = layout.value || (imageLayouts.has(node.attrs.layoutClass) ? null : node.attrs.layoutClass);
    const alt = caption.value || null;
    if (setNodeAttributes(editor, path, { alt, layoutClass })) focusEditor();
  });
  return { add: picker.button, file: picker.input, panel, refresh };
}
