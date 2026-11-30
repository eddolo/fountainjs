import { createEditor, EditorView, insertTable, StarterKit, toggleMark } from 'fountainjs-editor';
import { Schema, type Editor, type NodeJSON } from 'fountainjs-editor/core';
import { WHITEBOARD_FILE_CHARACTER_LIMIT, type WhiteboardDocumentFrame, type WhiteboardItem } from 'fountainjs-editor/whiteboard';

const schema = new Schema(StarterKit.schema);
const paragraph = (text: string): NodeJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const launchChecklist: NodeJSON = {
  type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Launch checklist' }] },
    paragraph('Review the release criteria before publishing.'),
    { type: 'table', content: [['Milestone', 'Owner'], ['Release notes', 'Mina'], ['Support handoff', 'Ada']].map((row, index) => ({
      type: 'table_row', content: row.map(value => ({ type: index ? 'table_cell' : 'table_header', content: [paragraph(value)] })),
    })) },
    paragraph('Add review notes here.'),
  ],
};

function readDocument(body: unknown): NodeJSON {
  const remaining: [unknown, number][] = [[body, 0]];
  let entries = 0;
  while (remaining.length) {
    const [value, depth] = remaining.pop()!;
    if (++entries > 32_000 || depth > 64) throw new RangeError('An attached document is too large or deeply nested.');
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) remaining.push([child, depth + 1]);
    }
  }
  const node = schema.nodeFromJSON(body as NodeJSON);
  if (node.type.name !== 'doc') throw new TypeError('An attachment must be a Fountain document.');
  return node.toJSON();
}

function referencedDocuments(items: readonly WhiteboardItem[]) {
  return new Set(items.flatMap(item => item.kind === 'document-frame' ? [item.documentId] : []));
}

/** An in-memory document repository for the board demo. Its editors own their own histories. */
export function createBoardDocuments() {
  const sources = new Map<string, NodeJSON>();
  const editors = new Map<string, Editor>();
  const get = (id: string) => editors.get(id)?.getJSON() ?? sources.get(id);

  return {
    seed(id: string) { sources.set(id, launchChecklist); },
    mount(frame: WhiteboardDocumentFrame, host: HTMLElement, editable: boolean, close: () => void) {
      const body = get(frame.documentId);
      const tools = host.ownerDocument.createElement('div');
      tools.className = 'board-document-tools';
      tools.setAttribute('role', 'group');
      tools.setAttribute('aria-label', 'Document controls');
      host.append(tools);
      const action = (label: string, run: () => void) => {
        const button = host.ownerDocument.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = run;
        tools.append(button);
        return button;
      };
      const done = action('Close document', close);
      if (!body) {
        const message = host.ownerDocument.createElement('p');
        message.textContent = 'The attached document is unavailable.';
        host.append(message);
        return { focus: () => done.focus(), destroy() {} };
      }
      let editor = editors.get(frame.documentId);
      if (!editor) {
        editor = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins, content: body });
        editors.set(frame.documentId, editor);
      }
      const model = editor;
      model.setEditable(editable);
      const view = new EditorView(host, model, { ariaLabel: frame.title || 'Attached document', dropCursor: false });
      if (editable) {
        action('Bold', () => { toggleMark(model, 'strong'); view.focus(); });
        action('Add table', () => { insertTable(model, { rows: 2, columns: 2 }); view.focus(); });
        tools.onmousedown = event => { if (event.target !== done) event.preventDefault(); };
      }
      return { focus: () => view.focus(), destroy: () => view.destroy() };
    },
    serialize(board: NodeJSON, items: readonly WhiteboardItem[]) {
      const documents = [...referencedDocuments(items)].flatMap(id => {
        const body = get(id);
        return body ? [{ id, body: readDocument(body) }] : [];
      });
      const source = JSON.stringify(documents.length ? { ...board, documents } : board);
      if (source.length > WHITEBOARD_FILE_CHARACTER_LIMIT) throw new RangeError('The board and its documents exceed the file size limit.');
      return source;
    },
    prepareImport(source: string, items: readonly WhiteboardItem[]) {
      const file: NodeJSON & { documents?: unknown } = JSON.parse(source);
      const ids = referencedDocuments(items);
      const imported = new Map<string, NodeJSON>();
      if (file.documents !== undefined) {
        if (!Array.isArray(file.documents) || file.documents.length > ids.size) throw new TypeError('Invalid attached documents.');
        for (const entry of file.documents) {
          if (!entry || !ids.has(entry.id) || imported.has(entry.id)) throw new TypeError('Invalid attached document reference.');
          imported.set(entry.id, readDocument(entry.body));
        }
      }
      const remapped = new Map<string, string>();
      for (const id of ids) {
        const current = get(id), incoming = imported.get(id);
        if (current && (!incoming || JSON.stringify(current) !== JSON.stringify(incoming))) remapped.set(id, crypto.randomUUID());
      }
      const { documents: _documents, ...board } = file;
      const content = remapped.size ? board.content?.map(node => {
        const next = node.type === 'board_document_frame' && remapped.get(node.attrs?.documentId as string);
        return next ? { ...node, attrs: { ...node.attrs, documentId: next } } : node;
      }) : board.content;
      return { source: JSON.stringify({ ...board, content }), commit() {
        for (const [id, body] of imported) {
          const key = remapped.get(id) ?? id;
          if (!get(key)) sources.set(key, body);
        }
      } };
    },
  };
}
