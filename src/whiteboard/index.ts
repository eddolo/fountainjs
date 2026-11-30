import { createEditor, freezeAttributes, type Editor, type Node, type NodeJSON, type Plugin, type SchemaSpec, type Transaction } from '../core';
import { canRedo, canUndo, historyPlugin, redo, undo } from '../extensions/plugins/history';
import { cardBodyMarks, cardBodyNodes, plainCardText, readCardBody } from './body';
export { createWhiteboardCardEditor } from './body';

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

export type WhiteboardItem = WhiteboardCard | WhiteboardConnector | WhiteboardStroke;

const MAX_ITEMS = 300;
export const WHITEBOARD_STROKE_POINT_LIMIT = 256;
const isId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/u.test(value);
const coordinate = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100_000 };
const dimension = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 48 && value <= 2_000 };
const id = { validate: isId };

const schema: SchemaSpec = {
  topNode: 'whiteboard',
  nodes: {
    whiteboard: {
      attrs: { version: { default: 2, validate: value => value === 2 } },
      content: 'board_item*',
      validate(doc) {
        if (doc.childCount > MAX_ITEMS) return false;
        const items = new Map(doc.content.map(node => [node.attrs.id, node.type.name]));
        return items.size === doc.childCount && doc.content.every(node => node.type.name !== 'board_connector' ||
          (node.attrs.from !== node.attrs.to && items.get(node.attrs.from) === 'board_card' && items.get(node.attrs.to) === 'board_card'));
      },
    },
    board_card: {
      group: 'board_item', content: 'block*',
      attrs: {
        id,
        kind: { validate: value => value === 'note' || value === 'rectangle' || value === 'ellipse' || value === 'document' },
        x: coordinate, y: coordinate, width: dimension, height: dimension,
        text: { default: undefined, validate: value => value === undefined || typeof value === 'string' && value.length <= 600 },
        color: { validate: value => value === 'sun' || value === 'mint' || value === 'lilac' || value === 'plain' },
      },
      validate: node => node.childCount > 0 ? node.attrs.text === undefined
        : typeof node.attrs.text === 'string' && node.attrs.kind !== 'document',
    },
    board_connector: { group: 'board_item', atom: true, attrs: { id, from: id, to: id } },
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
      const { id, kind, x, y, width, height, text, color, body } = item;
      return { type: 'board_card', attrs: { id, kind, x, y, width, height, color, ...(body ? {} : { text }) },
        ...(body ? { content: readCardBody(body).toJSON().content } : {}) };
    }),
  };
}

const cardProjection = new WeakMap<Node, WhiteboardCard>();

/** Lists objects in stacking order. The returned values cannot mutate the document. */
export function whiteboardItems(doc: Node): readonly WhiteboardItem[] {
  return doc.content.map(node => {
    if (node.type.name === 'board_connector') return { ...node.attrs, kind: 'connector' } as unknown as WhiteboardConnector;
    if (node.type.name === 'board_stroke') return { ...node.attrs, kind: 'stroke' } as unknown as WhiteboardStroke;
    if (!node.childCount) return node.attrs as unknown as WhiteboardCard;
    let card = cardProjection.get(node);
    if (!card) {
      const attrs = node.attrs as unknown as Omit<WhiteboardCard, 'text' | 'body'>;
      card = freezeAttributes({ ...attrs, text: plainCardText(node),
        body: { type: 'doc', content: node.content.map(child => child.toJSON()) } }) as unknown as WhiteboardCard;
      cardProjection.set(node, card);
    }
    return card;
  });
}

/** Parses a bounded board file without interpreting its text as markup. */
export function parseWhiteboard(source: string): readonly WhiteboardItem[] {
  if (source.length > 2_000_000) throw new RangeError('Board file exceeds the size limit.');
  const value = JSON.parse(source);
  const version = value?.attrs?.version;
  if (value?.type !== 'whiteboard' || (version !== 1 && version !== 2)
    || (value.content !== undefined && (!Array.isArray(value.content) || value.content.length > MAX_ITEMS))) {
    throw new TypeError('Expected a Fountain whiteboard file.');
  }
  const items = (value.content ?? []).map((node: NodeJSON): WhiteboardItem => {
    if (node?.type !== 'board_card' && node?.type !== 'board_connector' && (node?.type !== 'board_stroke' || version !== 2)) {
      throw new TypeError('Unknown board object.');
    }
    const attrs = schema.nodes[node.type].attrs!;
    const rich = node.content !== undefined;
    if (!node.attrs || Object.keys(node.attrs).some(key => !Object.hasOwn(attrs, key))
      || !Object.keys(attrs).every(key => (key === 'text' && rich) || Object.hasOwn(node.attrs!, key))
      || node.marks !== undefined || node.text !== undefined
      || (rich && (version !== 2 || node.type !== 'board_card' || Object.hasOwn(node.attrs, 'text') || !Array.isArray(node.content)))) {
      throw new TypeError('Invalid board object.');
    }
    if (node.type === 'board_connector') return { ...node.attrs, kind: 'connector' } as unknown as WhiteboardConnector;
    if (node.type === 'board_stroke') return { ...node.attrs, kind: 'stroke' } as unknown as WhiteboardStroke;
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
  editable?: boolean;
  plugins?: readonly Plugin[];
} = {}): Editor {
  return createEditor({ schema, content: boardJSON(options.items ?? []), editable: options.editable,
    plugins: [historyPlugin, ...(options.plugins ?? [])] });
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
    transaction.replace(transaction.doc.childCount, transaction.doc.childCount, [node]);
  });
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
      transaction.replaceNode([index], [previous.copy(content).withAttrs(geometry)]);
    } else transaction.setNodeAttrs([index], next);
  });
}

/** Moves selected cards as one transaction. Connectors resolve against card IDs. */
export function moveWhiteboardCards(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number): boolean {
  return moveBoardObjects(editor, ids, dx, dy, false);
}

/** Moves cards and strokes together in one undoable edit. */
export function moveWhiteboardItems(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number): boolean {
  return moveBoardObjects(editor, ids, dx, dy, true);
}

function moveBoardObjects(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number, includeStrokes: boolean): boolean {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  return edit(editor, transaction => {
    transaction.doc.content.forEach((node, index) => {
      if (!ids.has(node.attrs.id as string)) return;
      if (node.type.name === 'board_card') {
        const { x, y } = node.attrs;
        transaction.setNodeAttrs([index], { ...node.attrs, x: (x as number) + dx, y: (y as number) + dy });
      } else if (includeStrokes && node.type.name === 'board_stroke') {
        const points = (node.attrs.points as readonly WhiteboardPoint[]).map(([x, y]) => [x + dx, y + dy]);
        transaction.setNodeAttrs([index], { ...node.attrs, points });
      }
    });
  });
}

/** Removes the selected objects and every connector attached to a removed card. */
export function removeWhiteboardItems(editor: Editor, ids: ReadonlySet<string>): boolean {
  return edit(editor, transaction => {
    for (let index = transaction.doc.childCount - 1; index >= 0; index -= 1) {
      const node = transaction.doc.child(index);
      const { id, from, to } = node.attrs;
      if (ids.has(id as string) || (node.type.name === 'board_connector' && (ids.has(from as string) || ids.has(to as string)))) {
        transaction.replaceNode([index]);
      }
    }
  });
}

/** Opening a file is one undoable change. Invalid input leaves the current board intact. */
export function openWhiteboard(editor: Editor, source: string): boolean {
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
