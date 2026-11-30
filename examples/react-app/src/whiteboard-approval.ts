import { updateWhiteboardCustomShape, type WhiteboardCustomShape } from 'fountainjs-editor/whiteboard';
import type { Editor } from 'fountainjs-editor/core';
import type { WhiteboardArtworkElement, WhiteboardCustomShapeView } from 'fountainjs-editor/whiteboard/dom';

export const approvalType = 'release-approval';
const approvalTitle = 'Release approval';
const approvalState = (approved: boolean) => approved ? 'Approved' : 'Pending review';

export function approvalLabel(approved: boolean) {
  return `${approvalTitle} · ${approvalState(approved)}`;
}

export function renderApprovalArtwork(shape: WhiteboardCustomShape): readonly WhiteboardArtworkElement[] | undefined {
  const approved = shape.data.approved;
  if (shape.shapeType !== approvalType || typeof approved !== 'boolean') return;
  const top = Math.floor(Math.max(0, (shape.height - 63) / 2));
  const ink = approved ? '#15543e' : '#654811';
  return [
    { tag: 'rect', attributes: { x: 0.5, y: 0.5, width: shape.width - 1, height: shape.height - 1,
      rx: 12, fill: '#ffffff', stroke: '#bcb3d4' } },
    { tag: 'text', text: approvalTitle, attributes: { x: 14, y: top + 17, fill: '#242239', 'font-size': 15, 'font-weight': 700 } },
    { tag: 'rect', attributes: { x: 14, y: top + 25, width: approved ? 103 : 134, height: 24, rx: 4,
      fill: approved ? '#d5f2e6' : '#fff0bc' } },
    { tag: 'circle', attributes: { cx: 26, cy: top + 37, r: 8, fill: ink } },
    { tag: 'path', attributes: { d: approved ? `M22 ${top + 37} l3 3 5 -6` : `M26 ${top + 33} v4 l2 2`,
      fill: 'none', stroke: '#ffffff', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
    { tag: 'text', text: approvalState(approved), attributes: { x: 40, y: top + 42, fill: ink, 'font-size': 13 } },
  ];
}

export function mountApprovalShape(editor: Editor, shape: WhiteboardCustomShape, container: HTMLElement,
  editable: boolean): WhiteboardCustomShapeView | undefined {
  if (shape.shapeType !== approvalType || typeof shape.data.approved !== 'boolean') return;
  const document = container.ownerDocument;
  const title = document.createElement('strong');
  title.textContent = approvalTitle;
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
      const label = approvalState(approved);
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
