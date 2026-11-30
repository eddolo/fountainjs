import type { Editor, NodeJSON } from '../core';
import { moveWhiteboardCards, redoWhiteboard, removeWhiteboardItems, undoWhiteboard, whiteboardItems,
  type WhiteboardCard, type WhiteboardConnector } from './index';

interface Point { x: number; y: number }
const SVG = 'http://www.w3.org/2000/svg';
const CARD = 'button[data-board-id]';

function renderCardText(document: Document, node: NodeJSON, marker?: string): globalThis.Node {
  if (node.type === 'text') {
    let result: globalThis.Node = document.createTextNode(node.text ?? '');
    for (const mark of node.marks ?? []) {
      const tag = mark.type === 'underline' ? 'u' : mark.type === 'strike' ? 's' : mark.type;
      if (tag !== 'u' && tag !== 's' && tag !== 'strong' && tag !== 'em') continue;
      const wrapper = document.createElement(tag);
      wrapper.append(result);
      result = wrapper;
    }
    return result;
  }
  if (node.type === 'hard_break') return document.createElement('br');
  // Card selection is still a single native button. Keep its visual preview
  // phrasing-only, and expose text through the button's accessible label.
  const element = document.createElement('span');
  element.dataset.boardText = node.type;
  const { align, alignExplicit, dir } = node.attrs ?? {};
  if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') element.dir = dir;
  if (align === 'center' || align === 'right' || align === 'justify' || align === 'end'
    || align === 'left' && alignExplicit === true || align === 'start' && dir) element.style.textAlign = String(align);
  if (marker) {
    const label = document.createElement('span');
    label.className = 'fountain-board__bullet';
    label.textContent = marker;
    element.append(label);
  }
  for (const [index, child] of (node.content ?? []).entries()) {
    const bullet = node.type === 'bullet_list' ? '•'
      : node.type === 'ordered_list' ? `${Number(node.attrs?.start ?? 1) + index}.` : undefined;
    element.append(renderCardText(document, child, bullet));
  }
  return element;
}

function edge(card: WhiteboardCard, direction: Point, shift: Point): Point {
  const radiusX = card.width / 2, radiusY = card.height / 2;
  const distance = card.kind === 'ellipse'
    ? Math.hypot(direction.x / radiusX, direction.y / radiusY)
    : Math.max(Math.abs(direction.x) / radiusX, Math.abs(direction.y) / radiusY);
  return { x: card.x + radiusX + shift.x + (distance ? direction.x / distance : 0),
    y: card.y + radiusY + shift.y + (distance ? direction.y / distance : 0) };
}

/** Mount in an empty, labelled stage. The caller owns the editor and tool controls. */
export function mountWhiteboard(stage: HTMLElement, editor: Editor, options: {
  onSelectionChange?: (ids: readonly string[]) => void;
  onEditCard?: (id: string) => void;
} = {}) {
  const document = stage.ownerDocument;
  const Controller = document.defaultView?.AbortController ?? AbortController;
  const events = new Controller();
  const { signal } = events;
  const canvas = document.createElement('div');
  canvas.className = 'fountain-board__canvas';
  const arrows = document.createElementNS(SVG, 'svg');
  arrows.setAttribute('class', 'fountain-board__arrows');
  arrows.setAttribute('aria-hidden', 'true');
  canvas.append(arrows);
  stage.classList.add('fountain-board');
  stage.append(canvas);
  if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0;
  let cards = new Map<string, WhiteboardCard>();
  const buttons = new Map<string, HTMLButtonElement>();
  const preview = new WeakMap<HTMLButtonElement, NodeJSON>();
  let connectors: WhiteboardConnector[] = [];
  let selection = new Set<string>();
  let multiSelect = false;
  let camera = { x: 0, y: 0, zoom: 1 };
  let gesture: { pointer: number; start: Point; origin: Point; pan: boolean; collapseTo?: string; delta: Point; moved: boolean } | undefined;

  function paintCamera() {
    canvas.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
  }

  function paintArrows() {
    const shift = (id: string) => gesture && !gesture.pan && selection.has(id) ? gesture.delta : { x: 0, y: 0 };
    const fragment = document.createDocumentFragment();
    for (const connector of connectors) {
      const a = cards.get(connector.from), b = cards.get(connector.to);
      if (!a || !b) continue;
      const offsetA = shift(a.id), offsetB = shift(b.id);
      const direction = { x: b.x + b.width / 2 + offsetB.x - a.x - a.width / 2 - offsetA.x,
        y: b.y + b.height / 2 + offsetB.y - a.y - a.height / 2 - offsetA.y };
      const start = edge(a, direction, offsetA);
      const end = edge(b, { x: -direction.x, y: -direction.y }, offsetB);
      const angle = Math.atan2(direction.y, direction.x), cos = Math.cos(angle), sin = Math.sin(angle);
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${end.x - 11 * cos + 5 * sin} ${end.y - 11 * sin - 5 * cos} L ${end.x} ${end.y} L ${end.x - 11 * cos - 5 * sin} ${end.y - 11 * sin + 5 * cos}`);
      path.dataset.boardConnector = connector.id;
      fragment.append(path);
    }
    arrows.replaceChildren(fragment);
  }

  function paintSelection() {
    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', String(selection.has(id)));
      const offset = gesture && !gesture.pan && selection.has(id) ? gesture.delta : undefined;
      button.style.translate = offset ? `${offset.x}px ${offset.y}px` : '';
    }
    paintArrows();
  }

  function select(ids: readonly string[]) {
    selection = new Set(ids.filter(id => cards.has(id)));
    paintSelection();
    options.onSelectionChange?.([...selection]);
  }

  function draw() {
    const items = whiteboardItems(editor.state.doc);
    cards = new Map(items.flatMap(item => item.kind === 'connector' ? [] : [[item.id, item]]));
    connectors = items.filter(item => item.kind === 'connector');
    for (const [id, button] of buttons) {
      if (cards.has(id)) continue;
      if (document.activeElement === button) stage.focus({ preventScroll: true });
      button.remove();
      buttons.delete(id);
    }
    for (const [id, card] of cards) {
      let button = buttons.get(id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'fountain-board__card';
        button.dataset.boardId = id;
        buttons.set(id, button);
        canvas.append(button);
      }
      if (card.body) {
        if (preview.get(button) !== card.body) {
          button.replaceChildren(renderCardText(document, card.body));
          preview.set(button, card.body);
        }
      } else {
        if (preview.delete(button) || button.textContent !== card.text) button.textContent = card.text;
      }
      button.setAttribute('aria-label', card.text.trim() || `Untitled ${card.kind}`);
      button.dataset.kind = card.kind;
      button.dataset.color = card.color;
      button.style.left = `${card.x}px`;
      button.style.top = `${card.y}px`;
      button.style.width = `${card.width}px`;
      button.style.height = `${card.height}px`;
    }
    if ([...selection].some(id => !cards.has(id))) select([...selection]);
    else paintSelection();
  }

  function panBy(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    camera = { ...camera, x: camera.x + x, y: camera.y + y };
    paintCamera();
  }

  function zoomTo(value: number, centre: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) {
    if (!Number.isFinite(value)) return;
    const zoom = Math.min(2, Math.max(0.35, value)), ratio = zoom / camera.zoom;
    camera = { zoom, x: centre.x - (centre.x - camera.x) * ratio, y: centre.y - (centre.y - camera.y) * ratio };
    paintCamera();
  }

  function fit() {
    if (!cards.size) camera = { x: 0, y: 0, zoom: 1 };
    else {
      const bounds = [...cards.values()];
      const left = Math.min(...bounds.map(card => card.x)), top = Math.min(...bounds.map(card => card.y));
      const width = Math.max(...bounds.map(card => card.x + card.width)) - left;
      const height = Math.max(...bounds.map(card => card.y + card.height)) - top;
      const zoom = Math.max(0.35, Math.min(1, (stage.clientWidth - 56) / width, (stage.clientHeight - 56) / height));
      camera = { zoom, x: (stage.clientWidth - width * zoom) / 2 - left * zoom,
        y: (stage.clientHeight - height * zoom) / 2 - top * zoom };
    }
    paintCamera();
  }

  function cardAt(target: EventTarget | null): HTMLButtonElement | undefined {
    const button = (target as Element | null)?.closest?.<HTMLButtonElement>(CARD);
    return button && canvas.contains(button) ? button : undefined;
  }

  function choose(id: string, extend: boolean) {
    if (!extend) select([id]);
    else select(selection.has(id) ? [...selection].filter(value => value !== id) : [...selection, id]);
  }

  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    const button = cardAt(event.target), id = button?.dataset.boardId;
    const extend = event.shiftKey || multiSelect;
    if (id) {
      if (extend || !selection.has(id)) choose(id, extend);
      button!.focus({ preventScroll: true });
      if (!selection.has(id) || !editor.editable) return;
    } else {
      select([]);
      stage.focus({ preventScroll: true });
    }
    gesture = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: camera,
      pan: !id, collapseTo: !extend ? id : undefined, delta: { x: 0, y: 0 }, moved: false };
    stage.setPointerCapture(event.pointerId);
  }, { signal });

  stage.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const x = event.clientX - gesture.start.x, y = event.clientY - gesture.start.y;
    if (!gesture.moved && Math.hypot(x, y) < 4) return;
    gesture.moved = true;
    if (gesture.pan) {
      camera = { ...camera, x: gesture.origin.x + x, y: gesture.origin.y + y };
      paintCamera();
    } else {
      gesture.delta = { x: x / camera.zoom, y: y / camera.zoom };
      paintSelection();
    }
  }, { signal });

  function finish(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { moved, pan, delta, origin, collapseTo } = gesture;
    gesture = undefined;
    if (event.type === 'pointerup' && moved && !pan) {
      moveWhiteboardCards(editor, selection, Math.round(delta.x), Math.round(delta.y));
    } else if (event.type === 'pointerup' && !moved && collapseTo && selection.size > 1) {
      select([collapseTo]);
    } else if (event.type !== 'pointerup' && pan) {
      camera = { ...camera, x: origin.x, y: origin.y };
      paintCamera();
    }
    paintSelection();
  }
  stage.addEventListener('pointerup', finish, { signal });
  stage.addEventListener('pointercancel', finish, { signal });
  stage.addEventListener('lostpointercapture', finish, { signal });
  stage.addEventListener('click', event => {
    const id = cardAt(event.target)?.dataset.boardId;
    if (id && event.detail === 0) choose(id, event.shiftKey || multiSelect);
  }, { signal });
  stage.addEventListener('focusin', event => {
    const button = cardAt(event.target);
    if (!button) return;
    const box = button.getBoundingClientRect(), view = stage.getBoundingClientRect();
    if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) {
      panBy((view.left + view.right - box.left - box.right) / 2, (view.top + view.bottom - box.top - box.bottom) / 2);
    }
  }, { signal });

  stage.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey) return;
    const key = event.key.toLowerCase();
    const id = cardAt(event.target)?.dataset.boardId;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier) {
      if (!editor.editable || (key !== 'z' && key !== 'y')) return;
      if (key === 'y' || event.shiftKey) redoWhiteboard(editor);
      else undoWhiteboard(editor);
    } else if (id && (key === 'enter' || key === ' ')) {
      if (!event.repeat) choose(id, event.shiftKey || multiSelect);
    } else if (key === 'escape') select([]);
    else if (key === 'f2' && id && editor.editable && options.onEditCard) {
      select([id]);
      options.onEditCard(id);
    } else if ((key === 'delete' || key === 'backspace') && selection.size && editor.editable) {
      removeWhiteboardItems(editor, selection);
    } else {
      const directions: Record<string, Point> = { arrowleft: { x: -1, y: 0 }, arrowright: { x: 1, y: 0 },
        arrowup: { x: 0, y: -1 }, arrowdown: { x: 0, y: 1 } };
      const direction = directions[key];
      if (!direction) return;
      if (selection.size && editor.editable) {
        const distance = event.shiftKey ? 32 : 8;
        moveWhiteboardCards(editor, selection, direction.x * distance, direction.y * distance);
      } else panBy(direction.x * -32, direction.y * -32);
    }
    event.preventDefault();
  }, { signal });

  const release = editor.subscribe(draw);
  draw();
  return {
    select, fit, panBy, zoomTo,
    setMultiSelect(value: boolean) { multiSelect = value; },
    get zoom() { return camera.zoom; },
    focus(id?: string) { (id ? buttons.get(id) ?? stage : stage).focus({ preventScroll: true }); },
    centre(): Point { return { x: (stage.clientWidth / 2 - camera.x) / camera.zoom, y: (stage.clientHeight / 2 - camera.y) / camera.zoom }; },
    destroy() { events.abort(); release(); canvas.remove(); },
  };
}
