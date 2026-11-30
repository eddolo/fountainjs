import { createEditor, type Editor, type Node, type NodeJSON, type Plugin, type SchemaSpec, type Transaction } from '../core';
import { canRedo, canUndo, historyPlugin, redo, undo } from '../extensions/plugins/history';
import { text } from '../extensions/nodes/text';

export interface WhiteboardCard {
  kind: 'note' | 'rectangle' | 'ellipse';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: 'sun' | 'mint' | 'lilac' | 'plain';
}

export interface WhiteboardConnector {
  kind: 'connector';
  id: string;
  from: string;
  to: string;
}

export type WhiteboardItem = WhiteboardCard | WhiteboardConnector;

const MAX_ITEMS = 300;
const isId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/u.test(value);
const coordinate = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100_000 };
const dimension = { validate: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 48 && value <= 2_000 };
const id = { validate: isId };

const schema: SchemaSpec = {
  topNode: 'whiteboard',
  nodes: {
    whiteboard: {
      attrs: { version: { default: 1, validate: value => value === 1 } },
      content: 'board_item*',
      validate(doc) {
        if (doc.childCount > MAX_ITEMS) return false;
        const items = new Map(doc.content.map(node => [node.attrs.id, node.type.name]));
        return items.size === doc.childCount && doc.content.every(node => node.type.name !== 'board_connector' ||
          (node.attrs.from !== node.attrs.to && items.get(node.attrs.from) === 'board_card' && items.get(node.attrs.to) === 'board_card'));
      },
    },
    board_card: {
      group: 'board_item', atom: true,
      attrs: {
        id,
        kind: { validate: value => value === 'note' || value === 'rectangle' || value === 'ellipse' },
        x: coordinate, y: coordinate, width: dimension, height: dimension,
        text: { validate: value => typeof value === 'string' && value.length <= 600 },
        color: { validate: value => value === 'sun' || value === 'mint' || value === 'lilac' || value === 'plain' },
      },
    },
    board_connector: { group: 'board_item', atom: true, attrs: { id, from: id, to: id } },
    text,
  },
};

function boardJSON(items: readonly WhiteboardItem[]): NodeJSON {
  return {
    type: 'whiteboard',
    attrs: { version: 1 },
    content: items.map(item => {
      if (item.kind === 'connector') return { type: 'board_connector', attrs: { id: item.id, from: item.from, to: item.to } };
      const { id, kind, x, y, width, height, text, color } = item;
      return { type: 'board_card', attrs: { id, kind, x, y, width, height, text, color } };
    }),
  };
}

/** Lists objects in stacking order. The returned values cannot mutate the document. */
export function whiteboardItems(doc: Node): readonly WhiteboardItem[] {
  return doc.content.map(node => node.type.name === 'board_connector'
    ? { ...node.attrs, kind: 'connector' } as unknown as WhiteboardConnector
    : node.attrs as unknown as WhiteboardCard);
}

/** Parses a bounded board file without interpreting its text as markup. */
export function parseWhiteboard(source: string): readonly WhiteboardItem[] {
  if (source.length > 2_000_000) throw new RangeError('Board file exceeds the size limit.');
  const value = JSON.parse(source);
  if (value?.type !== 'whiteboard' || value.attrs?.version !== 1
    || (value.content !== undefined && (!Array.isArray(value.content) || value.content.length > MAX_ITEMS))) {
    throw new TypeError('Expected a version 1 Fountain whiteboard.');
  }
  const items = (value.content ?? []).map((node: NodeJSON): WhiteboardItem => {
    if (node?.type !== 'board_card' && node?.type !== 'board_connector') throw new TypeError('Unknown board object.');
    const attrs = schema.nodes[node.type].attrs!;
    if (!node.attrs || Object.keys(node.attrs).length !== Object.keys(attrs).length
      || !Object.keys(attrs).every(key => Object.hasOwn(node.attrs!, key))
      || node.content || node.marks || node.text !== undefined) throw new TypeError('Invalid board object.');
    return (node.type === 'board_connector' ? { ...node.attrs, kind: 'connector' } : node.attrs) as unknown as WhiteboardItem;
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
    const attrs = transaction.doc.child(index).attrs;
    const { x = attrs.x, y = attrs.y, width = attrs.width, height = attrs.height, text = attrs.text, color = attrs.color } = changes;
    transaction.setNodeAttrs([index], { ...attrs, x, y, width, height, text, color });
  });
}

/** Moves selected cards as one transaction. Connectors resolve against card IDs. */
export function moveWhiteboardCards(editor: Editor, ids: ReadonlySet<string>, dx: number, dy: number): boolean {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  return edit(editor, transaction => {
    transaction.doc.content.forEach((node, index) => {
      if (node.type.name !== 'board_card' || !ids.has(node.attrs.id as string)) return;
      const { x, y } = node.attrs;
      transaction.setNodeAttrs([index], { ...node.attrs, x: (x as number) + dx, y: (y as number) + dy });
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
