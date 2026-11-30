import type { Editor, NodeJSON } from 'fountainjs-editor/core';
import {
  canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, redoWhiteboard,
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
  const input = form.querySelector('input')!;
  const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const reset = form.querySelector<HTMLButtonElement>('[type="reset"]')!;
  const message = pane.querySelector('.board-peer-message')!;
  const text = () => {
    const note = whiteboardItems(editor.state.doc).find(item => item.id === noteId);
    return note && 'text' in note ? note.text : undefined;
  };
  let baseline = text() ?? '';
  input.value = baseline;
  heading.id = user.id + '-board';
  heading.textContent = user.name;
  pane.setAttribute('aria-labelledby', heading.id);
  stage.setAttribute('aria-label', `${user.name}'s canvas`);
  panels.append(pane);

  const view = mountWhiteboard(stage, editor, {
    onEditCard(id) { if (id === noteId) input.focus(); },
  });
  pane.querySelector('[data-peer-fit]')!.addEventListener('click', () => view.fit());
  undo.addEventListener('click', () => undoWhiteboard(editor));
  redo.addEventListener('click', () => redoWhiteboard(editor));

  function refresh() {
    undo.disabled = !canUndoWhiteboard(editor);
    redo.disabled = !canRedoWhiteboard(editor);
    const current = text();
    input.disabled = save.disabled = current === undefined;
    if (input.value === baseline) input.value = baseline = current ?? '';
    reset.hidden = input.value === baseline || current === baseline;
  }
  editor.subscribe(refresh);
  input.addEventListener('input', refresh);
  form.addEventListener('reset', event => {
    event.preventDefault();
    input.value = baseline = text() ?? '';
    message.textContent = 'Shared note loaded.';
    refresh();
    input.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const current = text();
    if (current === undefined || !input.value) return;
    if (current !== baseline) {
      message.textContent = 'The shared note changed while you were editing. Your draft is still here.';
    } else if (input.value === baseline || updateWhiteboardCard(editor, noteId, { body: noteBody(input.value) })) {
      input.value = baseline = text() ?? '';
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
