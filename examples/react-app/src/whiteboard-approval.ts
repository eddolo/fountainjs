import { updateWhiteboardCustomShape, type WhiteboardCustomShape } from 'fountainjs-editor/whiteboard';
import type { Editor } from 'fountainjs-editor/core';
import type { WhiteboardCustomShapeView } from 'fountainjs-editor/whiteboard/dom';

export const approvalType = 'release-approval';

export function approvalLabel(approved: boolean) {
  return `Release approval · ${approved ? 'Approved' : 'Pending review'}`;
}

export function mountApprovalShape(editor: Editor, shape: WhiteboardCustomShape, container: HTMLElement,
  editable: boolean): WhiteboardCustomShapeView | undefined {
  if (shape.shapeType !== approvalType || typeof shape.data.approved !== 'boolean') return;
  const document = container.ownerDocument;
  const title = document.createElement('strong');
  title.textContent = 'Release approval';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const action = document.createElement('button');
  action.type = 'button';
  container.classList.add('board-approval');
  container.append(title, status, action);
  let data = shape.data;
  let approved = shape.data.approved;

  const view = {
    update(next: WhiteboardCustomShape, canEdit: boolean) {
      if (typeof next.data.approved !== 'boolean') return false;
      data = next.data;
      approved = next.data.approved;
      const label = approved ? 'Approved' : 'Pending review';
      if (status.textContent !== label) status.textContent = label;
      action.textContent = approved ? 'Reopen review' : 'Approve release';
      action.disabled = !canEdit;
      container.dataset.approved = String(approved);
    },
    focus() { action.focus({ preventScroll: true }); },
  };
  view.update(shape, editable);
  action.onclick = () => {
    const next = !approved;
    updateWhiteboardCustomShape(editor, shape.id, { data: { ...data, approved: next }, label: approvalLabel(next) });
  };
  return view;
}
