import { setNodeAttributes } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { isPdfAttachment } from './attachment';
import { createOutlineFilePicker } from './file-picker';

export function createOutlineAttachmentControls(owner, editor, upload, focusEditor, allowPdfPreviews) {
  const picker = createOutlineFilePicker(owner, 'Attach file', 'Attachment file', '', upload);
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting';
  panel.setAttribute('aria-label', 'Attachment details');
  const name = owner.createElement('input');
  name.setAttribute('aria-label', 'Attachment name');
  name.required = true;
  const nameLabel = owner.createElement('label');
  nameLabel.append('Name ', name);
  const preview = owner.createElement('input');
  preview.type = 'checkbox';
  const previewLabel = owner.createElement('label');
  previewLabel.append(preview, ' Show PDF preview');
  const save = owner.createElement('button');
  save.type = 'submit';
  save.textContent = 'Apply attachment details';
  panel.append(nameLabel, previewLabel, save);
  let current;
  function refresh() {
    const { doc, selection } = editor.state;
    const selected = selection.kind === 'node' && selection.nodeType === 'outline_attachment';
    current = selected ? { node: getNodeAtPath(doc, selection.nodePath), path: selection.nodePath } : undefined;
    panel.hidden = !editor.editable || !selected;
    const parent = selection.kind === 'text' && selection.path.length > 1
      ? getNodeAtPath(doc, selection.path.slice(0, -1)) : undefined;
    picker.setAvailable(editor.editable && selection.isCollapsed && ['paragraph', 'heading'].includes(parent?.type.name));
    if (!panel.hidden) {
      if (owner.activeElement !== name) name.value = current.node.attrs.title;
      previewLabel.hidden = !allowPdfPreviews || !isPdfAttachment(current.node.attrs);
      preview.checked = current.node.attrs.preview;
    }
  }
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (!editor.editable || !current || !name.value.trim()) return;
    const next = { title: name.value.trim(), ...(!previewLabel.hidden && { preview: preview.checked }) };
    if (setNodeAttributes(editor, current.path, next)) focusEditor();
  });
  return { add: picker.button, file: picker.input, panel, refresh };
}
