import { setNodeAttributes } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { createOutlineFilePicker } from './file-picker';

export function createOutlineVideoControls(owner, editor, upload, focusEditor) {
  const picker = createOutlineFilePicker(owner, 'Add video', 'Video file', 'video/*', upload);
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting fountain-outline-video-details';
  panel.setAttribute('aria-label', 'Video details');
  function field(name, type) {
    const label = owner.createElement('label');
    const input = owner.createElement('input');
    input.type = type;
    label.append(name, input);
    panel.append(label);
    return input;
  }
  const caption = field('Video caption', 'text');
  const width = field('Width (px)', 'number');
  width.min = '1';
  width.step = 'any';
  const save = owner.createElement('button');
  save.type = 'submit';
  save.textContent = 'Apply video details';
  panel.append(save);
  let current;
  function refresh() {
    const { doc, selection } = editor.state;
    const selected = selection.kind === 'node' && selection.nodeType === 'outline_video';
    current = selected ? { node: getNodeAtPath(doc, selection.nodePath), path: selection.nodePath } : undefined;
    panel.hidden = !editor.editable || !selected;
    const parent = selection.kind === 'text' && selection.path.length > 1
      ? getNodeAtPath(doc, selection.path.slice(0, -1)) : undefined;
    picker.setAvailable(editor.editable && selection.isCollapsed && ['paragraph', 'heading'].includes(parent?.type.name));
    if (!panel.hidden) {
      if (owner.activeElement !== caption) caption.value = current.node.attrs.title ?? '';
      if (owner.activeElement !== width) width.value = current.node.attrs.width > 0 ? String(current.node.attrs.width) : '';
    }
  }
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (!editor.editable || !current) return;
    const attrs = current.node.attrs;
    const nextWidth = width.value === '' ? null : width.valueAsNumber;
    const next = { title: caption.value || null };
    if (nextWidth !== (attrs.width || null)) {
      next.width = nextWidth;
      next.height = nextWidth && attrs.width > 0 && attrs.height > 0 ? Math.max(1, Math.round(attrs.height * nextWidth / attrs.width)) : null;
    }
    if (setNodeAttributes(editor, current.path, next)) focusEditor();
  });
  return { add: picker.button, file: picker.input, panel, refresh };
}
