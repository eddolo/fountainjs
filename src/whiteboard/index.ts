import { createEditor, EditorState, freezeAttributes, Schema, type Editor, type Node, type NodeJSON, type Plugin, type SchemaSpec, type Transaction } from '../core';
import { canRedo, canUndo, historyPlugin, redo, undo } from '../extensions/plugins/history';
import { createCoreCollaborationExtension, type CollaborationExtensionOptions } from '../extensions/collaboration-core';
import { cardBodyMarks, cardBodyNodes, patchCardBody, patchCardDraft, plainCardText, readCardBody } from './body';
import { isWhiteboardImageAsset, WHITEBOARD_FILE_CHARACTER_LIMIT, withinWhiteboardImageLimits, type WhiteboardImageAsset } from './image';
import { defineStructuredAttribute, validateStructuredAttributeValue, type StructuredAttributeValue } from '../structured-attributes';
import { boardBounds, type BoardPoint } from './geometry';
export { createWhiteboardCardEditor } from './body';
export { prepareWhiteboardImage, WHITEBOARD_FILE_CHARACTER_LIMIT, WHITEBOARD_IMAGE_BYTE_LIMIT, type WhiteboardImageAsset } from './image';

export interface WhiteboardCard {
  kind: 'note' | 'rectangle' | 'ellipse' | 'document';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  /** When present, this document is the canonical text. The text field is its plain projection on read. */
  body?: NodeJSON;
  color: 'sun' | 'mint' | 'lilac' | 'plain';
}

export interface WhiteboardConnector {
  kind: 'connector';
  id: string;
  from: string;
  to: string;
}

export type WhiteboardPoint = readonly [x: number, y: number];
export interface WhiteboardPen {
  color: 'graphite' | 'violet' | 'teal' | 'ember';
  width: 2 | 4 | 8;
}
export interface WhiteboardStroke extends WhiteboardPen {
  kind: 'stroke';
  id: string;
  points: readonly WhiteboardPoint[];
}

export interface WhiteboardImage {
  kind: 'image';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  alt: string;
  asset: WhiteboardImageAsset;
}

/** A board placement for a document stored and authorized by the application. */
export interface WhiteboardDocumentFrame {
  kind: 'document-frame';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** In auto mode, height is the minimum board size before measuring the document. */
  heightMode?: 'auto' | 'fixed';
  documentId: string;
  title: string;
}

export interface WhiteboardCustomShape {
  kind: 'custom';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shapeType: string;
  /** Accessible name and portable fallback when an application renderer is unavailable. */
  label: string;
  data: Readonly<Record<string, StructuredAttributeValue>>;
}

export type WhiteboardShape = WhiteboardCard | WhiteboardImage | WhiteboardDocumentFrame | WhiteboardCustomShape;
export type WhiteboardItem = WhiteboardShape | WhiteboardConnector | WhiteboardStroke;

const MAX_ITEMS = 300;
const MAX_COORDINATE = 100_000;
export const WHITEBOARD_STROKE_POINT_LIMIT = 256;
const isId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/u.test(value);
const coordinate = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE };
const dimension = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 48 && value <= 2_000 };
const id = { validate: isId };
const box = { id, x: coordinate, y: coordinate, width: dimension, height: dimension };
const isEndpoint = (type: unknown) => type === 'board_card' || type === 'board_image' || type === 'board_document_frame' || type === 'board_custom_shape';
const customData = defineStructuredAttribute({ nodeType: 'board_custom_shape', attribute: 'data', root: 'object',
  limits: { maxDepth: 8, maxEntries: 256, maxKeyLength: 80, maxStringLength: 1024, maxEncodedLength: 4096 },
});

function endpointTypes(doc: Node) {
  return new Map(doc.content.map(node => [node.attrs.id, node.type.name]));
}

function liveConnector(node: Node, endpoints: ReadonlyMap<unknown, string>) {
  return isEndpoint(endpoints.get(node.attrs.from)) && isEndpoint(endpoints.get(node.attrs.to));
}

function validateBoard(doc: Node, shared = false) {
  if (doc.childCount > MAX_ITEMS || !withinWhiteboardImageLimits(doc)) return false;
  const endpoints = endpointTypes(doc);
  return endpoints.size === doc.childCount && doc.content.every(node => {
    if (node.type.name !== 'board_connector') return true;
    const { from, to } = node.attrs;
    if (from === to) return false;
    // A collaborative link can arrive concurrently with removal of either
    // end. Keep its identity for undo, without exposing it as a live arrow.
    return shared ? [from, to].every(id => !endpoints.has(id) || isEndpoint(endpoints.get(id))) : liveConnector(node, endpoints);
  });
}

const schema: SchemaSpec = {
  topNode: 'whiteboard',
  nodes: {
    whiteboard: {
      attrs: { version: { default: 2, validate: value => value === 2 } },
      content: 'board_item*',
      validate: validateBoard,
    },
    board_card: {
      group: 'board_item', content: 'block*',
      attrs: {
        ...box,
        kind: { validate: value => value === 'note' || value === 'rectangle' || value === 'ellipse' || value === 'document' },
        text: { default: undefined, validate: value => value === undefined || typeof value === 'string' && value.length <= 600 },
        color: { validate: value => value === 'sun' || value === 'mint' || value === 'lilac' || value === 'plain' },
      },
      validate: node => node.childCount > 0 ? node.attrs.text === undefined
        : typeof node.attrs.text === 'string' && node.attrs.kind !== 'document',
    },
    board_connector: { group: 'board_item', atom: true, attrs: { id, from: id, to: id } },
    board_document_frame: {
      group: 'board_item', atom: true,
      attrs: { ...box, documentId: id, title: { validate: value => typeof value === 'string' && value.length <= 200 },
        heightMode: { default: undefined, validate: value => value === undefined || value === 'auto' || value === 'fixed' },
      },
    },
    board_custom_shape: {
      group: 'board_item', atom: true,
      attrs: { ...box, shapeType: { validate: value => typeof value === 'string' && /^[a-z][a-z0-9_.-]{0,79}$/u.test(value) },
        label: { validate: value => typeof value === 'string' && !!value.trim() && value.length <= 200 },
        data: { validate: value => validateStructuredAttributeValue(customData, value).valid },
      },
    },
    board_image: {
      group: 'board_item', content: 'board_image_asset',
      attrs: {
        ...box,
        name: { validate: value => typeof value === 'string' && value.length <= 200 },
        alt: { validate: value => typeof value === 'string' && value.length <= 600 },
      },
    },
    board_image_asset: {
      atom: true,
      attrs: {
        src: { validate: value => typeof value === 'string' },
        pixelWidth: { validate: Number.isSafeInteger },
        pixelHeight: { validate: Number.isSafeInteger },
      },
      validate: isWhiteboardImageAsset,
    },
    board_stroke: {
      group: 'board_item', atom: true,
      attrs: {
        id,
        color: { validate: value => value === 'graphite' || value === 'violet' || value === 'teal' || value === 'ember' },
        width: { validate: value => value === 2 || value === 4 || value === 8 },
        points: { validate: value => Array.isArray(value) && value.length > 0 && value.length <= WHITEBOARD_STROKE_POINT_LIMIT
          && Array.from(value).every(point => Array.isArray(point) && point.length === 2
            && validPointCoordinate(point[0]) && validPointCoordinate(point[1])) },
      },
    },
    ...cardBodyNodes,
  },
  marks: cardBodyMarks,
};
const sharedRoot = { ...schema.nodes.whiteboard, validate: (doc: Node) => validateBoard(doc, true) };
const sharedSchema: SchemaSpec = { ...schema, nodes: { ...schema.nodes, whiteboard: sharedRoot } };

/** Shared schema for validating and admitting native board checkpoints. */
export function createSharedWhiteboardSchema(): Schema {
  return new Schema(sharedSchema);
}

function validPointCoordinate(value: unknown): boolean {
  return Number.isInteger(value) && coordinate.validate(value);
}

function boardJSON(items: readonly WhiteboardItem[]): NodeJSON {
  return {
    type: 'whiteboard',
    attrs: { version: 2 },
    content: items.map(item => {
      if (item.kind === 'connector') return { type: 'board_connector', attrs: { id: item.id, from: item.from, to: item.to } };
      if (item.kind === 'stroke') return { type: 'board_stroke', attrs: { id: item.id, color: item.color, width: item.width, points: item.points } };
      if (item.kind === 'document-frame') {
        const { id, x, y, width, height, documentId, title, heightMode } = item;
        return { type: 'board_document_frame', attrs: { id, x, y, width, height, documentId, title, heightMode } };
      }
      if (item.kind === 'custom') {
        const { id, x, y, width, height, shapeType, label, data } = item;
        return { type: 'board_custom_shape', attrs: { id, x, y, width, height, shapeType, label, data } };
      }
      if (item.kind === 'image') {
        const { id, x, y, width, height, name, alt, asset: { src, pixelWidth, pixelHeight } } = item;
        return { type: 'board_image', attrs: { id, x, y, width, height, name, alt },
          content: [{ type: 'board_image_asset', attrs: { src, pixelWidth, pixelHeight } }] };
      }
      const { id, kind, x, y, width, height, text, color, body } = item;
      return { type: 'board_card', attrs: { id, kind, x, y, width, height, color, ...(body ? {} : { text }) },
        ...(body ? { content: readCardBody(body).toJSON().content } : {}) };
    }),
  };
}

const shapeProjection = new WeakMap<Node, WhiteboardShape>();

/** Lists objects in stacking order. The returned values cannot mutate the document. */
export function whiteboardItems(doc: Node): readonly WhiteboardItem[] {
  return visibleBoardNodes(doc).map(node => {
    if (node.type.name === 'board_connector') return { ...node.attrs, kind: 'connector' } as unknown as WhiteboardConnector;
    if (node.type.name === 'board_stroke') return { ...node.attrs, kind: 'stroke' } as unknown as WhiteboardStroke;
    if (node.type.name === 'board_document_frame') return asDocumentFrame(node);
    if (node.type.name === 'board_custom_shape') {
      const shape = shapeProjection.get(node) ?? asCustomShape(node);
      shapeProjection.set(node, shape);
      return shape;
    }
    if (!node.childCount) return node.attrs as unknown as WhiteboardCard;
    let shape = shapeProjection.get(node);
    if (!shape) {
      shape = node.type.name === 'board_image'
        ? { ...node.attrs, kind: 'image', asset: node.child(0).attrs } as unknown as WhiteboardImage
        : freezeAttributes({ ...node.attrs, text: plainCardText(node),
          body: { type: 'doc', content: node.content.map(child => child.toJSON()) } }) as unknown as WhiteboardCard;
      if (shape.kind === 'image') Object.freeze(shape);
      shapeProjection.set(node, shape);
    }
    return shape;
  });
}

function asDocumentFrame(node: Pick<Node, 'attrs'>): WhiteboardDocumentFrame {
  return Object.freeze({ ...node.attrs, kind: 'document-frame' }) as unknown as WhiteboardDocumentFrame;
}

function asCustomShape(node: Pick<Node, 'attrs'>): WhiteboardCustomShape {
  return Object.freeze({ ...node.attrs, kind: 'custom' }) as unknown as WhiteboardCustomShape;
}

function visibleBoardNodes(doc: Node): readonly Node[] {
  if (doc.type.spec !== sharedRoot) return doc.content;
  const endpoints = endpointTypes(doc);
  return doc.content.filter(node => node.type.name !== 'board_connector' || liveConnector(node, endpoints));
}

/** Saves the visible board, with only the links that have both endpoints. */
export function exportWhiteboardJSON(doc: Node): NodeJSON {
  return (doc.type.spec === sharedRoot ? doc.copy(visibleBoardNodes(doc)) : doc).toJSON();
}

/** Copy objects and the connectors entirely inside their selection. */
export function exportWhiteboardSelection(doc: Node, ids: ReadonlySet<string>): NodeJSON {
  const nodes = visibleBoardNodes(doc);
  const selected = (value: unknown) => ids.has(value as string);
  return doc.copy(nodes.filter(node => node.type.name === 'board_connector'
    ? selected(node.attrs.from) && selected(node.attrs.to) : selected(node.attrs.id))).toJSON();
}

/** Parses a bounded board file without interpreting its text as markup. */
export function parseWhiteboard(source: string): readonly WhiteboardItem[] {
  if (source.length > WHITEBOARD_FILE_CHARACTER_LIMIT) throw new RangeError('Board file exceeds the size limit.');
  const value = JSON.parse(source);
  const version = value?.attrs?.version;
  if (value?.type !== 'whiteboard' || (version !== 1 && version !== 2)
    || (value.content !== undefined && (!Array.isArray(value.content) || value.content.length > MAX_ITEMS))) {
    throw new TypeError('Expected a Fountain whiteboard file.');
  }
  const items = (value.content ?? []).map((node: NodeJSON): WhiteboardItem => {
    if (node?.type !== 'board_card' && node?.type !== 'board_connector'
      && (version !== 2 || (node?.type !== 'board_stroke' && node?.type !== 'board_image' && node?.type !== 'board_document_frame'
        && node?.type !== 'board_custom_shape'))) {
      throw new TypeError('Unknown board object.');
    }
    const attrs = schema.nodes[node.type].attrs!;
    const rich = node.content !== undefined;
    if (!node.attrs || Object.keys(node.attrs).some(key => !Object.hasOwn(attrs, key))
      || !Object.keys(attrs).every(key => key === 'heightMode' || (key === 'text' && rich) || Object.hasOwn(node.attrs!, key))
      || node.marks !== undefined || node.text !== undefined
      || (rich && (version !== 2 || (node.type !== 'board_card' && node.type !== 'board_image')
        || Object.hasOwn(node.attrs, 'text') || !Array.isArray(node.content)))) {
      throw new TypeError('Invalid board object.');
    }
    if (node.type === 'board_connector') return { ...node.attrs, kind: 'connector' } as unknown as WhiteboardConnector;
    if (node.type === 'board_stroke') return { ...node.attrs, kind: 'stroke' } as unknown as WhiteboardStroke;
    if (node.type === 'board_document_frame') return asDocumentFrame({ attrs: node.attrs });
    if (node.type === 'board_custom_shape') return asCustomShape({ attrs: node.attrs });
    if (node.type === 'board_image') {
      const asset = node.content?.[0];
      if (node.content?.length !== 1 || asset?.type !== 'board_image_asset' || !asset.attrs
        || Object.keys(asset.attrs).length !== 3 || !['src', 'pixelWidth', 'pixelHeight'].every(key => Object.hasOwn(asset.attrs!, key))
        || asset.content !== undefined || asset.marks !== undefined || asset.text !== undefined) throw new TypeError('Invalid board image.');
      return { ...node.attrs, kind: 'image', asset: asset.attrs } as unknown as WhiteboardImage;
    }
    const card = node.attrs as unknown as WhiteboardCard;
    return rich ? { ...card, text: '', body: { type: 'doc', content: node.content } } : card;
  });
  const editor = createWhiteboard({ items, editable: false });
  try { return whiteboardItems(editor.state.doc); }
  finally { editor.destroy(); }
}

/** Opens a board with standard Fountain transactions and local undo history. */
export function createWhiteboard(options: {
  items?: readonly WhiteboardItem[];
  /** The admitted room's base document, using createSharedWhiteboardSchema. */
  document?: Node;
  editable?: boolean;
  plugins?: readonly Plugin[];
  collaboration?: CollaborationExtensionOptions;
} = {}): Editor {
  const { items = [], document, editable, plugins = [], collaboration } = options;
  if (document && (!collaboration || options.items !== undefined || document.type.spec !== sharedRoot)) {
    throw new TypeError('Use an admitted shared board document with collaboration and no seed items.');
  }
  const sharedPlugins = collaboration ? createCoreCollaborationExtension(collaboration).plugins ?? [] : [];
  if (document) return createEditor({ schema: sharedSchema, editable,
    state: EditorState.create({ schema: document.type.schema, doc: document, plugins: [...plugins, ...sharedPlugins] }),
  });
  const content = boardJSON(items);
  if (!collaboration) return createEditor({ schema, content, editable, plugins: [historyPlugin, ...plugins] });
  const endpoints = new Set(items.filter(item => item.kind !== 'stroke' && item.kind !== 'connector').map(item => item.id));
  if (items.some(item => item.kind === 'connector' && (!endpoints.has(item.from) || !endpoints.has(item.to)))) {
    throw new TypeError('A seed connector requires both endpoints.');
  }
  return createEditor({ schema: sharedSchema, content, editable,
    plugins: [...plugins, ...sharedPlugins] });
}

function edit(editor: Editor, apply: (transaction: Transaction) => void): boolean {
  if (!editor.editable || editor.isDestroyed || editor.state.doc.type.name !== 'whiteboard') return false;
  const transaction = editor.createTransaction();
  try {
    apply(transaction);
    editor.state.schema.validate(transaction.doc);
  } catch { return false; }
  return editor.dispatch(transaction);
}

export function addWhiteboardItem(editor: Editor, item: WhiteboardItem): boolean {
  return edit(editor, transaction => {
    const node = editor.state.schema.nodeFromJSON(boardJSON([item]).content![0]);
    if (item.kind === 'connector' && !liveConnector(node, endpointTypes(transaction.doc))) {
      throw new TypeError('A new connector requires both endpoints.');
    }
    transaction.replace(transaction.doc.childCount, transaction.doc.childCount, [node]);
  });
}

export interface WhiteboardPasteResult {
  /** New selectable objects, in stacking order. */
  readonly ids: readonly string[];
  /** The host can install authorized document copies under these fresh IDs. */
  readonly documents: ReadonlyMap<string, string>;
}

/** Paste a portable selection as one transaction. Document references are forked even on the same board. */
export function pasteWhiteboard(editor: Editor, source: string, options: { at?: BoardPoint; createId?: () => string } = {}): WhiteboardPasteResult | null {
  const { at, createId = () => {
    const { crypto } = globalThis as unknown as { crypto: { getRandomValues(values: Uint32Array): Uint32Array } };
    return `board-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
  } } = options;
  const ids: string[] = [];
  const documents = new Map<string, string>();
  const pasted = edit(editor, transaction => {
    const items = parseWhiteboard(source);
    const shapes = items.filter(item => item.kind !== 'connector' && item.kind !== 'stroke');
    const strokes = items.filter(item => item.kind === 'stroke');
    const bounds = boardBounds(shapes, strokes);
    if (!bounds || items.length + transaction.doc.childCount > MAX_ITEMS) throw new RangeError('The selection does not fit the board.');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function include(x: number, y: number) {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
    for (const shape of shapes) include(shape.x, shape.y);
    for (const stroke of strokes) for (const [x, y] of stroke.points) include(x, y);
    function offset(min: number, max: number, desired: number) {
      if (!Number.isFinite(desired)) throw new TypeError('Invalid paste position.');
      return Math.max(Math.ceil(-MAX_COORDINATE - min), Math.min(Math.floor(MAX_COORDINATE - max), Math.round(desired)));
    }
    const dx = offset(minX, maxX, at ? at.x - bounds.left - bounds.width / 2 : 24);
    const dy = offset(minY, maxY, at ? at.y - bounds.top - bounds.height / 2 : 24);
    const taken = new Set(transaction.doc.content.flatMap(node => [node.attrs.id, node.attrs.documentId]));
    // Also fence original IDs on an otherwise empty destination.
    for (const item of items) {
      taken.add(item.id);
      if (item.kind === 'document-frame') taken.add(item.documentId);
    }
    function allocate() {
      const id = createId();
      if (!isId(id) || taken.has(id)) throw new TypeError('A paste ID must be new and valid.');
      taken.add(id);
      return id;
    }
    const replacements = new Map(items.map(item => [item.id, allocate()]));
    const remapped = items.map((item): WhiteboardItem => {
      const id = replacements.get(item.id)!;
      if (item.kind === 'connector') return { ...item, id, from: replacements.get(item.from)!, to: replacements.get(item.to)! };
      ids.push(id);
      if (item.kind === 'stroke') return { ...item, id, points: item.points.map(([x, y]) => [x + dx, y + dy]) };
      const placement = { id, x: item.x + dx, y: item.y + dy };
      if (item.kind !== 'document-frame') return { ...item, ...placement };
      const documentId = documents.get(item.documentId) ?? allocate();
      documents.set(item.documentId, documentId);
      return { ...item, ...placement, documentId };
    });
    const nodes = boardJSON(remapped).content!.map(node => editor.state.schema.nodeFromJSON(node));
    transaction.replace(transaction.doc.childCount, transaction.doc.childCount, nodes);
  });
  return pasted ? { ids, documents } : null;
}

export function updateWhiteboardCard(editor: Editor, id: string, changes: Partial<Omit<WhiteboardCard, 'id' | 'kind'>>): boolean {
  return edit(editor, transaction => {
    const index = transaction.doc.content.findIndex(node => node.type.name === 'board_card' && node.attrs.id === id);
    if (index < 0) return;
    const previous = transaction.doc.child(index), attrs = previous.attrs;
    const { x = attrs.x, y = attrs.y, width = attrs.width, height = attrs.height, text = attrs.text, color = attrs.color, body } = changes;
    if (changes.text !== undefined && (previous.childCount || body)) throw new TypeError('Update a rich card through its body.');
    const next = { ...attrs, x, y, width, height, text, color };
    if (body) {
      const content = readCardBody(body).toJSON().content!.map(child => previous.type.schema.nodeFromJSON(child));
      const { text: _text, ...geometry } = next;
      if (patchCardBody(transaction, previous, content, index, transaction.doc.type.spec === sharedRoot)) {
        transaction.setNodeAttrs([index], geometry);
      } else {
        transaction.replaceNode([index], [previous.copy(content).withAttrs(geometry)]);
      }
    } else transaction.setNodeAttrs([index], next);
  });
}

/** Saves a formatted card draft as one undoable edit. A stale draft stays open. */
export function saveWhiteboardCardDraft(editor: Editor, id: string, draft: Editor): boolean {
  return edit(editor, transaction => {
    const index = transaction.doc.content.findIndex(node => node.type.name === 'board_card' && node.attrs.id === id);
    if (index < 0 || !patchCardDraft(transaction, draft, transaction.doc.child(index), index)) {
      throw new TypeError('The card draft no longer matches its source.');
    }
  });
}

/** Changes image placement or description without rewriting the embedded bytes. */
export function updateWhiteboardImage(editor: Editor, id: string, changes: Partial<Omit<WhiteboardImage, 'id' | 'kind' | 'asset'>>): boolean {
  return edit(editor, transaction => {
    const index = transaction.doc.content.findIndex(node => node.type.name === 'board_image' && node.attrs.id === id);
    if (index < 0) return;
    const attrs = transaction.doc.child(index).attrs;
    const { x = attrs.x, y = attrs.y, width = attrs.width, height = attrs.height, name = attrs.name, alt = attrs.alt } = changes;
    transaction.setNodeAttrs([index], { ...attrs, x, y, width, height, name, alt });
  });
}

/** Changes a frame's placement and label while retaining its document ID. */
export function updateWhiteboardDocumentFrame(editor: Editor, id: string,
  changes: Partial<Pick<WhiteboardDocumentFrame, 'x' | 'y' | 'width' | 'height' | 'heightMode' | 'title'>>): boolean {
  return edit(editor, transaction => {
    const index = transaction.doc.content.findIndex(node => node.type.name === 'board_document_frame' && node.attrs.id === id);
    if (index < 0) return;
    const attrs = transaction.doc.child(index).attrs;
    const { x = attrs.x, y = attrs.y, width = attrs.width, height = attrs.height, heightMode = attrs.heightMode, title = attrs.title } = changes;
    transaction.setNodeAttrs([index], { ...attrs, x, y, width, height, heightMode, title });
  });
}

/** Changes a custom shape's data, label, or placement while retaining its type and identity. */
export function updateWhiteboardCustomShape(editor: Editor, id: string,
  changes: Partial<Pick<WhiteboardCustomShape, 'x' | 'y' | 'width' | 'height' | 'label' | 'data'>>): boolean {
  return edit(editor, transaction => {
    const index = transaction.doc.content.findIndex(node => node.type.name === 'board_custom_shape' && node.attrs.id === id);
    if (index < 0) return;
    const attrs = transaction.doc.child(index).attrs;
    const { x = attrs.x, y = attrs.y, width = attrs.width, height = attrs.height, label = attrs.label, data = attrs.data } = changes;
    transaction.setNodeAttrs([index], { ...attrs, x, y, width, height, label, data });
  });
}

/** Moves selected cards as one transaction. Connectors resolve against card IDs. */
export function moveWhiteboardCards(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number): boolean {
  return moveBoardObjects(editor, ids, dx, dy, false);
}

/** Moves cards, images, and strokes together in one undoable edit. */
export function moveWhiteboardItems(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number): boolean {
  return moveBoardObjects(editor, ids, dx, dy, true);
}

function moveBoardObjects(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number, includeStrokes: boolean): boolean {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  return edit(editor, transaction => {
    transaction.doc.content.forEach((node, index) => {
      if (!ids.has(node.attrs.id as string)) return;
      if (node.type.name === 'board_card' || (includeStrokes && isEndpoint(node.type.name))) {
        const { x, y } = node.attrs;
        transaction.setNodeAttrs([index], { ...node.attrs, x: (x as number) + dx, y: (y as number) + dy });
      } else if (includeStrokes && node.type.name === 'board_stroke') {
        const points = (node.attrs.points as readonly WhiteboardPoint[]).map(([x, y]) => [x + dx, y + dy]);
        transaction.setNodeAttrs([index], { ...node.attrs, points });
      }
    });
  });
}

/** Removes the selected objects and every connector attached to a removed shape. */
export function removeWhiteboardItems(editor: Editor, ids: ReadonlySet<string>): boolean {
  return edit(editor, transaction => {
    for (let index = transaction.doc.childCount - 1; index >= 0; index -= 1) {
      const node = transaction.doc.child(index);
      const { id, from, to } = node.attrs;
      if (node.type.name === 'board_connector' && [id, from, to].some(value => ids.has(value as string))) {
        transaction.replaceNode([index]);
      }
    }
    // Retained writes check individual steps as well as the final root.
    for (let index = transaction.doc.childCount - 1; index >= 0; index -= 1) {
      if (ids.has(transaction.doc.child(index).attrs.id as string)) transaction.replaceNode([index]);
    }
  });
}

/** Opening a file is one undoable change. Invalid input leaves the current board intact. */
export function openWhiteboard(editor: Editor, source: string): boolean {
  if (editor.state.doc.type.spec === sharedRoot) return false;
  let unchanged = false;
  const changed = edit(editor, transaction => {
    const incoming = editor.state.schema.nodeFromJSON(boardJSON(parseWhiteboard(source)));
    unchanged = incoming.eq(transaction.doc);
    if (!unchanged) transaction.replaceDocument(incoming);
  });
  return changed || unchanged;
}

export {
  canUndo as canUndoWhiteboard, canRedo as canRedoWhiteboard, undo as undoWhiteboard, redo as redoWhiteboard,
};
