import { EditorView, isMarkActive, toggleMark } from 'fountainjs-editor';
import { selectionAtPosition, type Editor, type Node, type NodeJSON } from 'fountainjs-editor/core';
import {
  canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, createWhiteboardCardEditor, redoWhiteboard,
  undoWhiteboard, updateWhiteboardCard, whiteboardItems, type WhiteboardItem,
} from 'fountainjs-editor/whiteboard';
import { mountWhiteboard } from 'fountainjs-editor/whiteboard/dom';
import { YjsCollaborationAdapter } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';
import 'fountainjs-editor/whiteboard/styles.css';
import './whiteboard.css';

const noteId = 'launch-note';
const launchNote = 'Check the dates.';
const noteBody = (text: string): NodeJSON => ({ type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text }] },
] });
const seed: readonly WhiteboardItem[] = [
  { kind: 'note', id: noteId, x: 18, y: 20, width: 190, height: 128, color: 'sun', text: launchNote, body: noteBody(launchNote) },
  { kind: 'rectangle', id: 'review', x: 248, y: 90, width: 158, height: 87, color: 'mint', text: 'Review before launch' },
  { kind: 'connector', id: 'handoff', from: noteId, to: 'review' },
];

const users = [{ id: 'ada', name: 'Ada', color: '#5c41c8' }, { id: 'grace', name: 'Grace', color: '#087560' }] as const;
function createPeer(document: Y.Doc, user: (typeof users)[number], items?: readonly WhiteboardItem[]) {
  return createWhiteboard({
    items,
    collaboration: { adapter: () => new YjsCollaborationAdapter({ document, user, captureTimeout: 0 }) },
  });
}

const first = new Y.Doc();
const second = new Y.Doc();
const ada = createPeer(first, users[0], seed);
Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
const grace = createPeer(second, users[1]);

let paused = false;
const relay = Symbol('local relay');
function forward(from: Y.Doc, to: Y.Doc) {
  from.on('update', (update, origin) => {
    if (!paused && origin !== relay) Y.applyUpdate(to, update, relay);
  });
}
forward(first, second);
forward(second, first);

const sync = document.querySelector<HTMLButtonElement>('#board-sync')!;
const status = document.querySelector('#sync-state')!;
sync.addEventListener('click', () => {
  paused = !paused;
  if (!paused) {
    const forAda = Y.encodeStateAsUpdate(second, Y.encodeStateVector(first));
    const forGrace = Y.encodeStateAsUpdate(first, Y.encodeStateVector(second));
    Y.applyUpdate(first, forAda, relay);
    Y.applyUpdate(second, forGrace, relay);
  }
  sync.textContent = paused ? 'Resume sync' : 'Pause sync';
  status.textContent = paused ? 'Sync paused. Each session can still edit.' : 'Syncing between two local sessions.';
});

const panels = document.querySelector('#board-peers')!;
const template = document.querySelector<HTMLTemplateElement>('#board-peer')!;
function mountPeer(editor: Editor, user: (typeof users)[number]) {
  const pane = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const heading = pane.querySelector('h2')!;
  const stage = pane.querySelector<HTMLElement>('.board-peer-stage')!;
  const undo = pane.querySelector<HTMLButtonElement>('[data-peer-undo]')!;
  const redo = pane.querySelector<HTMLButtonElement>('[data-peer-redo]')!;
  const form = pane.querySelector('form')!;
  const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const reset = form.querySelector<HTMLButtonElement>('[type="reset"]')!;
  const message = pane.querySelector('.board-peer-message')!;
  const marks = [...form.querySelectorAll<HTMLButtonElement>('[data-note-mark]')];
  const draft = createWhiteboardCardEditor(launchNote);
  const sharedNote = () => {
    const note = whiteboardItems(editor.state.doc).find(item => item.id === noteId);
    return note && 'body' in note && note.body ? draft.state.schema.nodeFromJSON(note.body) : undefined;
  };
  let baseline = draft.state.doc;
  heading.id = user.id + '-board';
  heading.textContent = user.name;
  pane.setAttribute('aria-labelledby', heading.id);
  stage.setAttribute('aria-label', `${user.name}'s canvas`);
  panels.append(pane);

  const noteView = new EditorView(form.querySelector<HTMLElement>('[data-note-editor]')!, draft, {
    ariaLabel: 'Launch note', dropCursor: false,
  });
  const view = mountWhiteboard(stage, editor, {
    onEditCard(id) { if (id === noteId) noteView.focus(); },
  });
  pane.querySelector('[data-peer-fit]')!.addEventListener('click', () => view.fit());
  undo.addEventListener('click', () => undoWhiteboard(editor));
  redo.addEventListener('click', () => redoWhiteboard(editor));
  for (const button of marks) {
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => {
      toggleMark(draft, button.dataset.noteMark!);
      noteView.focus();
    });
  }

  function load(current: Node) {
    baseline = current;
    draft.dispatch(draft.createTransaction().replaceDocument(current)
      .setSelection(selectionAtPosition(current, 1)).setStoredMarks([])
      .setMeta('addToHistory', false).setMeta('history$reset', true));
  }
  function refresh() {
    undo.disabled = !canUndoWhiteboard(editor);
    redo.disabled = !canRedoWhiteboard(editor);
    const current = sharedNote();
    save.disabled = !current;
    draft.setEditable(Boolean(current));
    if (current && draft.state.doc.eq(baseline) && !current.eq(baseline)) load(current);
    reset.hidden = !current || draft.state.doc.eq(baseline) || current.eq(baseline);
    for (const button of marks) {
      button.disabled = !current;
      button.setAttribute('aria-pressed', String(isMarkActive(draft, button.dataset.noteMark!)));
    }
  }
  editor.subscribe(refresh);
  draft.subscribe(refresh);
  form.addEventListener('reset', event => {
    event.preventDefault();
    const current = sharedNote();
    if (!current) return;
    load(current);
    message.textContent = 'Shared note loaded.';
    noteView.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const current = sharedNote();
    if (!current) return;
    if (!current.eq(baseline)) {
      message.textContent = 'The shared note changed while you were editing. Your draft is still here.';
    } else if (draft.state.doc.eq(baseline) || updateWhiteboardCard(editor, noteId, { body: draft.getJSON() })) {
      load(sharedNote()!);
      message.textContent = 'Note saved.';
    } else message.textContent = 'The note could not be saved.';
    refresh();
  });
  refresh();
  return view;
}

const adaView = mountPeer(ada, users[0]);
const graceView = mountPeer(grace, users[1]);
adaView.fit();
graceView.fit();
