import type { Editor, NodeJSON } from '../core';
import { addWhiteboardItem, exportWhiteboardSelection, moveWhiteboardItems, pasteWhiteboard, redoWhiteboard, removeWhiteboardItems, undoWhiteboard, whiteboardItems,
  WHITEBOARD_STROKE_POINT_LIMIT, type WhiteboardConnector, type WhiteboardCustomShape, type WhiteboardDocumentFrame, type WhiteboardPasteResult, type WhiteboardPen, type WhiteboardPoint, type WhiteboardShape, type WhiteboardStroke } from './index';
import { readBoardClipboard, writeBoardClipboard } from './clipboard';
export { WHITEBOARD_CLIPBOARD_MIME } from './clipboard';
import { boardBounds, connectorPath, strokePath, type BoardPoint as Point } from './geometry';
import { makeWhiteboardSnapshot, rasterizeWhiteboardSnapshot, serializeWhiteboardSnapshot, type WhiteboardArtworkRenderer } from './export';
export type { WhiteboardArtworkElement, WhiteboardArtworkRenderer } from './export';

const SVG = 'http://www.w3.org/2000/svg';
const CARD = 'button[data-board-id]';
const arrowsByKey: Record<string, Point> = { arrowleft: { x: -1, y: 0 }, arrowright: { x: 1, y: 0 },
  arrowup: { x: 0, y: -1 }, arrowdown: { x: 0, y: 1 } };
const MIN_ZOOM = 0.001;
const DOCUMENT_MARGIN = 20;
const MAX_DOCUMENT_HEIGHT = 2000;

function focusWithoutScroll(element?: HTMLElement) {
  element?.focus({ preventScroll: true });
}

export type WhiteboardTool = 'select' | 'pen' | 'eraser';
export type WhiteboardExportScope = 'board' | 'selection';

export interface WhiteboardDocumentView {
  focus(): void;
  destroy(): void;
}

export interface WhiteboardCustomShapeView {
  /** Return false if this component can no longer render the shape. */
  update(shape: WhiteboardCustomShape, editable: boolean): boolean | void;
  focus?(): void;
  destroy?(): void;
}

function placeShape(element: HTMLElement, shape: WhiteboardShape) {
  element.style.left = `${shape.x}px`;
  element.style.top = `${shape.y}px`;
  element.style.width = `${shape.width}px`;
  element.style.height = `${shape.height}px`;
}

function svgPen(path: SVGPathElement, pen: WhiteboardPen) {
  path.dataset.inkColor = pen.color;
  path.setAttribute('stroke-width', String(pen.width));
}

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

/** Mount in an empty, labelled stage. The caller owns the editor and tool controls. */
export function mountWhiteboard(stage: HTMLElement, editor: Editor, options: {
  onSelectionChange?: (ids: readonly string[]) => void;
  onEditCard?: (id: string) => void;
  /** Mount one independently owned document editor. The board supplies its mode and canvas bounds. */
  mountDocument?: (frame: WhiteboardDocumentFrame, container: HTMLElement, editable: boolean) => WhiteboardDocumentView | undefined;
  /** Mount an application-owned component for a supported shape type. */
  mountCustomShape?: (shape: WhiteboardCustomShape, container: HTMLElement, editable: boolean) => WhiteboardCustomShapeView | undefined;
  /** Project the committed model as static artwork for SVG and PNG downloads. */
  renderCustomShapeArtwork?: WhiteboardArtworkRenderer;
  /** Project an attached document the host authorizes for SVG and PNG downloads. */
  renderDocumentFrameArtwork?: WhiteboardArtworkRenderer<WhiteboardDocumentFrame>;
  clipboard?: {
    /** Include host-owned attachments that the clipboard is authorized to carry. */
    serialize?: (selection: NodeJSON) => string;
    /** Validate attachments now and install them at the remapped IDs after insertion. */
    preparePaste?: (source: string) => ((result: WhiteboardPasteResult) => void) | undefined;
    onAction?: (action: 'copy' | 'cut' | 'paste' | 'rejected') => void;
  };
  createStrokeId?: () => string;
} = {}) {
  const { clipboard } = options;
  const document = stage.ownerDocument;
  const Controller = document.defaultView?.AbortController ?? AbortController;
  const events = new Controller();
  const { signal } = events;
  const canvas = document.createElement('div');
  canvas.className = 'fountain-board__canvas';
  const arrows = document.createElementNS(SVG, 'svg');
  arrows.setAttribute('class', 'fountain-board__arrows');
  arrows.setAttribute('aria-hidden', 'true');
  const inkLayer = document.createElementNS(SVG, 'svg');
  inkLayer.setAttribute('class', 'fountain-board__ink');
  inkLayer.setAttribute('aria-hidden', 'true');
  const draftPath = document.createElementNS(SVG, 'path');
  draftPath.setAttribute('class', 'fountain-board__ink-line');
  inkLayer.append(draftPath);
  canvas.append(arrows, inkLayer);
  stage.classList.add('fountain-board');
  stage.append(canvas);
  if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0;
  let shapes = new Map<string, WhiteboardShape>();
  const buttons = new Map<string, HTMLButtonElement>();
  const customViews = new Map<string, { shape: WhiteboardCustomShape; editable: boolean;
    element?: HTMLElement; view?: WhiteboardCustomShapeView }>();
  const preview = new WeakMap<HTMLButtonElement, NodeJSON>();
  const documentHeights = new Map<string, { documentId: string; width: number; height: number }>();
  let connectors: WhiteboardConnector[] = [];
  let strokes = new Map<string, WhiteboardStroke>();
  const strokeElements = new Map<string, SVGGElement>();
  let selection = new Set<string>();
  let multiSelect = false;
  let tool: WhiteboardTool = 'select';
  let pen: WhiteboardPen = { color: 'violet', width: 4 };
  let drawing: { mode: 'pen'; pen: WhiteboardPen; pointer?: number; points: WhiteboardPoint[]; spacing: number }
    | { mode: 'eraser'; pointer: number; removed: Set<string> } | undefined;
  let camera = { x: 0, y: 0, zoom: 1 };
  let customControl: { id: string; overview?: typeof camera; opener?: HTMLElement; touching?: boolean } | undefined;
  interface OpenDocument {
    frame: WhiteboardDocumentFrame; host: HTMLElement; body: HTMLElement; view: WhiteboardDocumentView;
    editable: boolean; overview: typeof camera; observer?: ResizeObserver;
  }
  let documentView: OpenDocument | undefined;
  let gesture: { pointer: number; start: Point; origin: Point; pan: boolean; collapseTo?: string; delta: Point; moved: boolean } | undefined;

  function closeDocument(restoreFocus = false) {
    const opened = documentView;
    if (!opened) return;
    documentView = undefined;
    opened.observer?.disconnect();
    delete stage.dataset.boardDocumentOpen;
    const button = buttons.get(opened.frame.id);
    if (button) { button.inert = false; button.removeAttribute('aria-hidden'); }
    camera = opened.overview;
    paintCamera();
    try { opened.view.destroy(); }
    finally {
      opened.host.remove();
      if (restoreFocus) focusWithoutScroll(button ?? stage);
    }
  }

  function openDocument(id: string): boolean {
    const frame = shapes.get(id);
    if (frame?.kind !== 'document-frame' || !options.mountDocument) return false;
    if (documentView?.frame.id === id) { documentView.view.focus(); return true; }
    closeDocument();
    setTool('select');
    select([id]);
    focusWithoutScroll(buttons.get(id));
    const host = document.createElement('section');
    const body = document.createElement('div');
    host.className = 'fountain-board__document-editor';
    host.setAttribute('aria-label', frame.title.trim() || 'Document frame');
    body.className = 'fountain-board__document-body';
    host.append(body);
    placeShape(host, frame);
    canvas.append(host);
    let view: WhiteboardDocumentView | undefined;
    try { view = options.mountDocument(frame, body, editor.editable); }
    catch (error) { host.remove(); throw error; }
    if (!view) { host.remove(); return false; }
    const opened: OpenDocument = { frame, host, body, view, editable: editor.editable, overview: camera };
    documentView = opened;
    const Resize = document.defaultView?.ResizeObserver;
    if (Resize) {
      opened.observer = new Resize(entries => {
        if (documentView !== opened) return;
        if (entries.some(entry => entry.target === stage)) focusDocumentCamera(opened.frame);
        layoutDocument();
      });
      opened.observer.observe(body);
      opened.observer.observe(stage);
    }
    focusDocumentCamera(frame);
    layoutDocument();
    stage.dataset.boardDocumentOpen = '';
    view.focus();
    const button = buttons.get(id)!;
    button.inert = true;
    button.setAttribute('aria-hidden', 'true');
    return true;
  }

  function displayShape(shape: WhiteboardShape): WhiteboardShape {
    if (shape.kind !== 'document-frame' || shape.heightMode !== 'auto') return shape;
    const measurement = documentHeights.get(shape.id);
    return measurement?.documentId === shape.documentId && measurement.width === shape.width && measurement.height > shape.height
      ? { ...shape, height: measurement.height } : shape;
  }

  function focusDocumentCamera(frame: WhiteboardDocumentFrame) {
    const innerWidth = stage.clientWidth - 2 * DOCUMENT_MARGIN, innerHeight = stage.clientHeight - 2 * DOCUMENT_MARGIN;
    const automatic = frame.heightMode === 'auto';
    const zoom = Math.max(MIN_ZOOM, Math.min(1, innerWidth / frame.width, automatic ? 1 : innerHeight / frame.height));
    camera = { zoom, x: (stage.clientWidth - frame.width * zoom) / 2 - frame.x * zoom,
      y: (automatic ? DOCUMENT_MARGIN : (stage.clientHeight - frame.height * zoom) / 2) - frame.y * zoom };
    paintCamera();
  }

  function layoutDocument() {
    if (!documentView) return;
    const { frame, host, body } = documentView;
    host.style.setProperty('--fountain-board-document-zoom', String(camera.zoom));
    if (frame.heightMode !== 'auto') { placeShape(host, frame); return; }
    const height = Math.min(MAX_DOCUMENT_HEIGHT, body.offsetHeight + host.offsetHeight - host.clientHeight);
    const previous = documentHeights.get(frame.id);
    if (height > 0 && (height !== previous?.height || frame.width !== previous.width || frame.documentId !== previous.documentId)) {
      documentHeights.set(frame.id, { documentId: frame.documentId, width: frame.width, height });
      placeShape(buttons.get(frame.id)!, displayShape(frame));
      paintArrows();
    }
    const available = Math.max(48, (stage.clientHeight - 2 * DOCUMENT_MARGIN) / camera.zoom);
    placeShape(host, { ...frame, height: Math.min(available, displayShape(frame).height) });
  }

  function paintCamera() {
    canvas.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
  }

  function dragOffset(id: string): Point | undefined {
    return gesture && !gesture.pan && selection.has(id) ? gesture.delta : undefined;
  }

  function paintArrows() {
    const fragment = document.createDocumentFragment();
    for (const connector of connectors) {
      const a = shapes.get(connector.from), b = shapes.get(connector.to);
      if (!a || !b) continue;
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', connectorPath(displayShape(a), displayShape(b), dragOffset(a.id), dragOffset(b.id)));
      path.dataset.boardConnector = connector.id;
      fragment.append(path);
    }
    arrows.replaceChildren(fragment);
  }

  function paintSelection() {
    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', String(selection.has(id)));
      const offset = dragOffset(id);
      button.style.translate = offset ? `${offset.x}px ${offset.y}px` : '';
      const custom = customViews.get(id)?.element;
      if (custom) custom.style.translate = button.style.translate;
    }
    for (const [id, element] of strokeElements) {
      element.dataset.selected = String(selection.has(id));
      const offset = dragOffset(id);
      if (offset) element.setAttribute('transform', `translate(${offset.x} ${offset.y})`);
      else element.removeAttribute('transform');
    }
    paintArrows();
  }

  function select(ids: readonly string[]) {
    selection = new Set(ids.filter(id => shapes.has(id) || strokes.has(id)));
    if (documentView && (selection.size !== 1 || !selection.has(documentView.frame.id))) closeDocument();
    paintSelection();
    options.onSelectionChange?.([...selection]);
  }

  function removeCustomView(id: string) {
    const mounted = customViews.get(id);
    if (!mounted) return;
    customViews.delete(id);
    const button = buttons.get(id);
    if (button) delete button.dataset.renderedCustom;
    if (mounted.element?.contains(document.activeElement)) focusWithoutScroll(button ?? stage);
    try { mounted.view?.destroy?.(); } catch { /* A component cannot prevent board cleanup. */ }
    mounted.element?.remove();
  }

  function drawCustomShape(shape: WhiteboardCustomShape, button: HTMLButtonElement) {
    if (button.textContent !== shape.label) button.textContent = shape.label;
    button.setAttribute('aria-label', shape.label);
    button.dataset.shapeType = shape.shapeType;
    delete button.dataset.color;
    if (!options.mountCustomShape) return;
    const old = customViews.get(shape.id);
    if (old?.shape === shape && old.editable === editor.editable) return;
    if (old?.view && old.shape.shapeType === shape.shapeType) {
      try {
        if (old.view.update(shape, editor.editable) !== false) {
          old.shape = shape;
          old.editable = editor.editable;
          placeShape(old.element!, shape);
          return;
        }
      } catch { /* Keep the portable tile available if the component fails. */ }
    }
    removeCustomView(shape.id);
    const element = document.createElement('div');
    element.className = 'fountain-board__custom-content';
    element.dataset.customShape = shape.id;
    element.dataset.shapeType = shape.shapeType;
    placeShape(element, shape);
    button.after(element);
    let view: WhiteboardCustomShapeView | undefined;
    try { view = options.mountCustomShape(shape, element, editor.editable); }
    catch { /* Keep the portable tile available if the component fails. */ }
    if (!view) element.remove();
    if (view) button.dataset.renderedCustom = '';
    customViews.set(shape.id, { view, element: view ? element : undefined, shape, editable: editor.editable });
  }

  function customShapeAt(target: EventTarget | null) {
    return (target as Element | null)?.closest?.<HTMLElement>('[data-custom-shape]')?.dataset.customShape;
  }

  function revealCustomControl(id: string, target: Element) {
    if (documentView) return;
    const box = target.getBoundingClientRect(), viewport = stage.getBoundingClientRect();
    if (!box.width || !box.height || !viewport.width || !viewport.height) return;
    if (camera.zoom >= 1 && box.left >= viewport.left && box.right <= viewport.right
      && box.top >= viewport.top && box.bottom <= viewport.bottom) return;
    const zoom = Math.max(1, camera.zoom), ratio = zoom / camera.zoom;
    (customControl ??= { id }).overview ??= camera;
    camera = { zoom,
      x: stage.clientWidth / 2 - ((box.left + box.right) / 2 - viewport.left - camera.x) * ratio,
      y: stage.clientHeight / 2 - ((box.top + box.bottom) / 2 - viewport.top - camera.y) * ratio };
    paintCamera();
  }

  function openCustomShape(id: string, opener?: HTMLElement): boolean {
    const mounted = customViews.get(id);
    if (!mounted?.view?.focus) return false;
    setTool('select');
    select([id]);
    mounted.view.focus();
    const focused = document.activeElement;
    if (focused && mounted.element?.contains(focused)) {
      revealCustomControl(id, focused);
      (customControl ??= { id }).opener = opener;
    }
    return true;
  }

  function draw() {
    shapes = new Map();
    strokes = new Map();
    connectors = [];
    for (const item of whiteboardItems(editor.state.doc)) {
      if (item.kind === 'connector') connectors.push(item);
      else if (item.kind === 'stroke') strokes.set(item.id, item);
      else shapes.set(item.id, item);
    }
    for (const [id, element] of strokeElements) {
      if (strokes.has(id)) continue;
      element.remove();
      strokeElements.delete(id);
    }
    for (const [id, stroke] of strokes) {
      let element = strokeElements.get(id);
      if (!element) {
        element = document.createElementNS(SVG, 'g');
        element.dataset.boardStroke = id;
        const line = document.createElementNS(SVG, 'path');
        line.setAttribute('class', 'fountain-board__ink-line');
        const hit = document.createElementNS(SVG, 'path');
        hit.setAttribute('class', 'fountain-board__ink-hit');
        element.append(line, hit);
        strokeElements.set(id, element);
        inkLayer.insertBefore(element, draftPath);
      }
      const path = strokePath(stroke.points);
      const line = element.children[0] as SVGPathElement;
      svgPen(line, stroke);
      line.setAttribute('d', path);
      element.children[1].setAttribute('d', path);
    }
    for (const [id, button] of buttons) {
      if (shapes.get(id)?.kind !== 'custom') removeCustomView(id);
      if (shapes.has(id)) continue;
      if (document.activeElement === button) focusWithoutScroll(stage);
      button.remove();
      buttons.delete(id);
      documentHeights.delete(id);
    }
    for (const [id, shape] of shapes) {
      let button = buttons.get(id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'fountain-board__card';
        button.dataset.boardId = id;
        buttons.set(id, button);
        canvas.append(button);
      }
      if (shape.kind === 'custom') {
        preview.delete(button);
        drawCustomShape(shape, button);
      } else if (shape.kind === 'image') {
        preview.delete(button);
        let image = button.firstElementChild as HTMLImageElement | null;
        if (image?.tagName !== 'IMG') {
          image = document.createElement('img');
          image.draggable = false;
          image.decoding = 'async';
          button.replaceChildren(image);
        }
        if (image.getAttribute('src') !== shape.asset.src) image.src = shape.asset.src;
        image.alt = shape.alt;
        button.setAttribute('aria-label', shape.alt.trim() || shape.name.trim() || 'Image');
        delete button.dataset.color;
      } else if (shape.kind === 'document-frame') {
        preview.delete(button);
        const title = shape.title.trim() || 'Untitled document';
        if (button.textContent !== title) button.textContent = title;
        button.setAttribute('aria-label', title);
        delete button.dataset.color;
      } else {
        if (shape.body) {
          if (preview.get(button) !== shape.body) {
            button.replaceChildren(renderCardText(document, shape.body));
            preview.set(button, shape.body);
          }
        } else if (preview.delete(button) || button.firstElementChild || button.textContent !== shape.text) button.textContent = shape.text;
        button.setAttribute('aria-label', shape.text.trim() || `Untitled ${shape.kind}`);
        button.dataset.color = shape.color;
      }
      button.dataset.kind = shape.kind;
      if (shape.kind !== 'custom') delete button.dataset.shapeType;
      placeShape(button, displayShape(shape));
    }
    if (documentView) {
      const current = shapes.get(documentView.frame.id);
      if (current?.kind !== 'document-frame' || current.documentId !== documentView.frame.documentId
        || editor.editable !== documentView.editable) {
        closeDocument(documentView.host.contains(document.activeElement));
      } else {
        const previous = documentView.frame;
        documentView.frame = current;
        if (previous.x !== current.x || previous.y !== current.y || previous.width !== current.width
          || previous.height !== current.height || previous.heightMode !== current.heightMode) {
          placeShape(documentView.host, current);
          focusDocumentCamera(current);
        }
        layoutDocument();
      }
    }
    if (!editor.editable) setTool('select');
    if ([...selection].some(id => !shapes.has(id) && !strokes.has(id))) select([...selection]);
    else paintSelection();
  }

  function panBy(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    camera = { ...camera, x: camera.x + x, y: camera.y + y };
    paintCamera();
  }

  function zoomTo(value: number, centre: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) {
    if (!Number.isFinite(value)) return;
    const zoom = Math.min(2, Math.max(MIN_ZOOM, value)), ratio = zoom / camera.zoom;
    camera = { zoom, x: centre.x - (centre.x - camera.x) * ratio, y: centre.y - (centre.y - camera.y) * ratio };
    paintCamera();
    layoutDocument();
  }

  function fit() {
    const bounds = boardBounds(Array.from(shapes.values(), displayShape), strokes.values());
    if (!bounds) camera = { x: 0, y: 0, zoom: 1 };
    else {
      const { left, top, width, height } = bounds;
      const zoom = Math.max(MIN_ZOOM, Math.min(1, (stage.clientWidth - 56) / width, (stage.clientHeight - 56) / height));
      camera = { zoom, x: (stage.clientWidth - width * zoom) / 2 - left * zoom,
        y: (stage.clientHeight - height * zoom) / 2 - top * zoom };
    }
    paintCamera();
    layoutDocument();
  }

  function cardAt(target: EventTarget | null): HTMLButtonElement | undefined {
    const button = (target as Element | null)?.closest?.<HTMLButtonElement>(CARD);
    return button && canvas.contains(button) ? button : undefined;
  }

  function choose(id: string, extend: boolean) {
    if (!extend) select([id]);
    else select(selection.has(id) ? [...selection].filter(value => value !== id) : [...selection, id]);
  }

  function strokeAt(target: EventTarget | null): string | undefined {
    const element = (target as Element | null)?.closest?.<SVGGElement>('[data-board-stroke]');
    return element && inkLayer.contains(element) ? element.dataset.boardStroke : undefined;
  }

  function point(x: number, y: number): WhiteboardPoint {
    const limit = (value: number) => Math.min(100_000, Math.max(-100_000, Math.round(value)));
    return [limit(x), limit(y)];
  }

  function sample(event: PointerEvent, box = stage.getBoundingClientRect()): WhiteboardPoint {
    const { x, y } = pointAt(event.clientX, event.clientY, box);
    return point(x, y);
  }

  function pointAt(clientX: number, clientY: number, box = stage.getBoundingClientRect()): Point {
    return { x: (clientX - box.left - stage.clientLeft - camera.x) / camera.zoom,
      y: (clientY - box.top - stage.clientTop - camera.y) / camera.zoom };
  }

  function startLine(first: WhiteboardPoint, pointer?: number) {
    drawing = { mode: 'pen', pen, pointer, points: [first], spacing: 1 };
    svgPen(draftPath, pen);
    draftPath.setAttribute('d', strokePath(drawing.points));
  }

  function appendPoint(next: WhiteboardPoint, final = false) {
    if (drawing?.mode !== 'pen') return;
    const [x, y] = drawing.points.at(-1)!;
    const distance = Math.hypot(next[0] - x, next[1] - y);
    if (distance === 0 || (!final && distance < drawing.spacing)) return;
    if (drawing.points.length === WHITEBOARD_STROKE_POINT_LIMIT) {
      drawing.points = drawing.points.filter((_point, index) => index % 2 === 0);
      drawing.spacing *= 2;
    }
    drawing.points.push(next);
  }

  function eraseStroke(id: string | undefined) {
    if (id && drawing?.mode === 'eraser') {
      drawing.removed.add(id);
      strokeElements.get(id)?.classList.add('is-erasing');
    }
  }

  function finishDrawing(commit: boolean) {
    const active = drawing;
    drawing = undefined;
    draftPath.removeAttribute('d');
    if (active?.mode === 'eraser') {
      for (const id of active.removed) strokeElements.get(id)?.classList.remove('is-erasing');
      if (commit && active.removed.size) removeWhiteboardItems(editor, active.removed);
    } else if (active && commit) {
      const crypto = document.defaultView?.crypto ?? globalThis.crypto;
      const id = options.createStrokeId?.() ?? `stroke-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
      if (addWhiteboardItem(editor, { kind: 'stroke', id, ...active.pen, points: active.points })) select([id]);
    }
  }

  function setTool(value: WhiteboardTool) {
    const next = editor.editable ? value : 'select';
    if (next !== 'select') closeDocument();
    if (tool !== next) finishDrawing(false);
    tool = next;
    stage.dataset.boardTool = tool;
  }

  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || gesture || drawing) return;
    const custom = customShapeAt(event.target);
    if (customControl) customControl.touching = customControl.id === custom && event.pointerType === 'touch';
    if (documentView?.host.contains(event.target as Node) || custom) return;
    closeDocument();
    if (tool !== 'select' && editor.editable) {
      focusWithoutScroll(stage);
      stage.setPointerCapture(event.pointerId);
      event.preventDefault();
      if (tool === 'pen') startLine(sample(event), event.pointerId);
      else {
        drawing = { mode: 'eraser', pointer: event.pointerId, removed: new Set() };
        eraseStroke(strokeAt(event.target));
      }
      return;
    }
    const button = cardAt(event.target), id = button?.dataset.boardId ?? strokeAt(event.target);
    const extend = event.shiftKey || multiSelect;
    if (id) {
      if (extend || !selection.has(id)) choose(id, extend);
      focusWithoutScroll(button ?? stage);
      if (!selection.has(id) || !editor.editable) return;
    } else {
      select([]);
      focusWithoutScroll(stage);
    }
    gesture = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: camera,
      pan: !id, collapseTo: !extend ? id : undefined, delta: { x: 0, y: 0 }, moved: false };
    stage.setPointerCapture(event.pointerId);
  }, { signal });

  stage.addEventListener('pointermove', event => {
    if (event.pointerId === drawing?.pointer) {
      const samples = [...event.getCoalescedEvents?.() ?? [], event];
      if (drawing.mode === 'pen') {
        const box = stage.getBoundingClientRect();
        for (const sampleEvent of samples) appendPoint(sample(sampleEvent, box));
        draftPath.setAttribute('d', strokePath(drawing.points));
      } else {
        for (const sampleEvent of samples) eraseStroke(strokeAt(document.elementFromPoint(sampleEvent.clientX, sampleEvent.clientY)));
      }
      return;
    }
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
    if (event.pointerId === drawing?.pointer) {
      if (event.type === 'pointerup') {
        if (drawing.mode === 'pen') appendPoint(sample(event), true);
        else eraseStroke(strokeAt(document.elementFromPoint(event.clientX, event.clientY)));
      }
      finishDrawing(event.type === 'pointerup');
      return;
    }
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { moved, pan, delta, origin, collapseTo } = gesture;
    gesture = undefined;
    if (event.type === 'pointerup' && moved && !pan) {
      moveWhiteboardItems(editor, selection, Math.round(delta.x), Math.round(delta.y));
    } else if (event.type === 'pointerup' && !moved && collapseTo && selection.size > 1) {
      select([collapseTo]);
    } else if (event.type !== 'pointerup' && pan) {
      camera = { ...camera, x: origin.x, y: origin.y };
      paintCamera();
    }
    paintSelection();
  }
  stage.addEventListener('pointerup', finish, { signal });
  stage.addEventListener('pointercancel', event => {
    if (customControl) customControl.touching = false;
    finish(event);
  }, { signal });
  stage.addEventListener('lostpointercapture', finish, { signal });
  stage.addEventListener('click', event => {
    if (customControl && customShapeAt(event.target) === customControl.id && document.activeElement === stage) {
      customViews.get(customControl.id)?.view?.focus?.();
    }
    const id = cardAt(event.target)?.dataset.boardId;
    if (id && event.detail === 0) choose(id, event.shiftKey || multiSelect);
  }, { signal });
  stage.addEventListener('focusin', event => {
    const custom = customShapeAt(event.target), target = event.target as Element;
    if (custom && target.matches(':focus-visible')) {
      revealCustomControl(custom, target);
      return;
    }
    const button = cardAt(event.target) ?? buttons.get(custom ?? '');
    if (!button) return;
    const box = button.getBoundingClientRect(), view = stage.getBoundingClientRect();
    if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) {
      panBy((view.left + view.right - box.left - box.right) / 2, (view.top + view.bottom - box.top - box.bottom) / 2);
    }
  }, { signal });
  function dismissCustomControl(event: Event) {
    if (!customControl) return;
    if (event.type === 'focusin' && event.target === stage && customControl.touching) return;
    if (event.type === 'click') customControl.touching = false;
    if (customShapeAt(event.target) === customControl.id) return;
    const { overview } = customControl;
    customControl = undefined;
    if (overview) { camera = overview; paintCamera(); }
  }
  // WebKit may focus the canvas between touchend and the button's click.
  // Keep the button in place until the tap has delivered its click.
  document.addEventListener('focusin', dismissCustomControl, { capture: true, signal });
  document.addEventListener('click', dismissCustomControl, { capture: true, signal });

  function boardClipboardEvent(event: ClipboardEvent, target = event.target): event is ClipboardEvent & { clipboardData: DataTransfer } {
    return !!event.clipboardData && !event.defaultPrevented && !documentView?.host.contains(target as Node)
      && !customShapeAt(target);
  }

  function copySelection(event: ClipboardEvent) {
    const cut = event.type === 'cut';
    if (!boardClipboardEvent(event) || !selection.size || cut && !editor.editable) return;
    const selected = exportWhiteboardSelection(editor.state.doc, selection);
    const labels = [...selection].map(id => buttons.get(id)?.getAttribute('aria-label') ?? 'Ink stroke');
    try {
      const source = clipboard?.serialize?.(selected) ?? JSON.stringify(selected);
      if (!writeBoardClipboard(event.clipboardData, document, source, labels.join('\n'))) throw new Error('Clipboard could not store board objects.');
      event.preventDefault();
      const removed = cut && removeWhiteboardItems(editor, selection);
      clipboard?.onAction?.(removed ? 'cut' : 'copy');
    } catch { clipboard?.onAction?.('rejected'); }
  }

  stage.addEventListener('copy', copySelection, { signal });
  stage.addEventListener('cut', copySelection, { signal });
  function pasteSelection(event: ClipboardEvent, target = event.target) {
    if (!boardClipboardEvent(event, target) || !editor.editable) return;
    const source = readBoardClipboard(event.clipboardData);
    if (source === undefined) return;
    event.preventDefault();
    try {
      if (!source) throw new Error('Malformed board clipboard data.');
      const commit = clipboard?.preparePaste?.(source);
      const pasted = pasteWhiteboard(editor, source, { at: centre() });
      if (!pasted) throw new Error('The selection does not fit the board.');
      commit?.(pasted);
      select(pasted.ids);
      focusWithoutScroll(buttons.get(pasted.ids[0]) ?? stage);
      clipboard?.onAction?.('paste');
    } catch { clipboard?.onAction?.('rejected'); }
  }

  stage.addEventListener('paste', event => pasteSelection(event), { signal });
  document.addEventListener('paste', event => {
    // Firefox can target the document instead of its focused canvas.
    if (event.target !== document.body && event.target !== document.documentElement) return;
    const focused = (stage.getRootNode() as Document | ShadowRoot).activeElement;
    if (stage.contains(focused)) pasteSelection(event, focused);
  }, { signal });

  stage.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    if (documentView?.host.contains(event.target as Node)) {
      if (key === 'escape') { closeDocument(true); event.preventDefault(); }
      return;
    }
    const custom = customShapeAt(event.target);
    if (custom) {
      if (key === 'escape') {
        select([custom]);
        const opener = customControl?.opener;
        if (opener?.isConnected && opener.checkVisibility() && !opener.matches(':disabled')) opener.focus();
        else focusWithoutScroll(buttons.get(custom));
        event.preventDefault();
      }
      return;
    }
    const id = cardAt(event.target)?.dataset.boardId;
    const modifier = event.ctrlKey || event.metaKey;
    const direction = arrowsByKey[key];
    if (drawing && (key === 'escape' || modifier && key === 'z' && !event.shiftKey)) finishDrawing(false);
    else if (tool === 'pen' && editor.editable && !modifier && !id && key === 'enter') {
      if (!event.repeat && drawing?.mode === 'pen' && drawing.pointer === undefined) finishDrawing(true);
      else if (!event.repeat && !drawing) {
        const origin = centre();
        startLine(point(origin.x, origin.y));
      }
    } else if (direction && drawing?.mode === 'pen' && drawing.pointer === undefined && !modifier) {
      const [x, y] = drawing.points.at(-1)!;
      const distance = event.shiftKey ? 32 : 8;
      appendPoint(point(x + direction.x * distance, y + direction.y * distance));
      draftPath.setAttribute('d', strokePath(drawing.points));
    } else if (modifier) {
      if (!editor.editable || (key !== 'z' && key !== 'y')) return;
      if (key === 'y' || event.shiftKey) redoWhiteboard(editor);
      else undoWhiteboard(editor);
    } else if (id && (key === 'enter' || key === ' ')) {
      if (!event.repeat && !(key === 'enter' && selection.has(id) && !event.shiftKey && !multiSelect && openDocument(id))) {
        choose(id, event.shiftKey || multiSelect);
      }
    } else if (key === 'escape') select([]);
    else if (key === 'f2' && id) {
      if (!openCustomShape(id) && !openDocument(id) && editor.editable && options.onEditCard) {
        select([id]);
        options.onEditCard(id);
      }
    } else if ((key === 'delete' || key === 'backspace') && selection.size && editor.editable) {
      removeWhiteboardItems(editor, selection);
    } else {
      if (!direction) return;
      if (selection.size && editor.editable) {
        const distance = event.shiftKey ? 32 : 8;
        moveWhiteboardItems(editor, selection, direction.x * distance, direction.y * distance);
      } else panBy(direction.x * -32, direction.y * -32);
    }
    event.preventDefault();
  }, { signal });

  const release = editor.subscribe(draw);
  function centre(): Point { return { x: (stage.clientWidth / 2 - camera.x) / camera.zoom, y: (stage.clientHeight / 2 - camera.y) / camera.zoom }; }
  function snapshot(title = stage.getAttribute('aria-label') || 'Whiteboard', scope?: WhiteboardExportScope) {
    const selected = scope === 'selection';
    if (selected && !selection.size) throw new Error('Select an object to export.');
    const included = <T>(items: ReadonlyMap<string, T>) => selected
      ? new Map([...items].filter(([id]) => selection.has(id))) : items;
    const geometry = new Map([...included(shapes)].map(([id, shape]) => [id, displayShape(shape)]));
    return makeWhiteboardSnapshot(stage, geometry, connectors, included(strokes), buttons, title, shape => shape.kind === 'custom'
        ? options.renderCustomShapeArtwork?.(shape)
        : options.renderDocumentFrameArtwork?.(shape));
  }
  setTool('select');
  draw();
  return {
    select, fit, panBy, zoomTo, centre, setTool, openDocument, closeDocument, openCustomShape,
    pointAt: (clientX: number, clientY: number) => pointAt(clientX, clientY),
    exportSVG: (title?: string, scope?: WhiteboardExportScope) => serializeWhiteboardSnapshot(snapshot(title, scope)),
    exportPNG: (options: { title?: string; scale?: number; scope?: WhiteboardExportScope } = {}) =>
      rasterizeWhiteboardSnapshot(document, snapshot(options.title, options.scope), options.scale ?? 2),
    get tool() { return tool; },
    setPen(value: WhiteboardPen) { pen = { ...value }; },
    setMultiSelect(value: boolean) { multiSelect = value; },
    get zoom() { return camera.zoom; },
    focus(id?: string) { focusWithoutScroll((id ? buttons.get(id) : undefined) ?? stage); },
    destroy() {
      events.abort(); release();
      try { closeDocument(); }
      finally {
        for (const id of customViews.keys()) removeCustomView(id);
        canvas.remove();
      }
    },
  };
}
