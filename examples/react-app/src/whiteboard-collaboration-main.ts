/// <reference types="vite/client" />
import { EditorView, isMarkActive, toggleMark } from 'fountainjs-editor';
import { selectionAtPosition, type Editor, type Node } from 'fountainjs-editor/core';
import {
  canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, createWhiteboardCardEditor, redoWhiteboard,
  saveWhiteboardCardDraft, undoWhiteboard, whiteboardItems, type WhiteboardItem,
} from 'fountainjs-editor/whiteboard';
import { boardUsers as users, checklistFrame, launchBoard, launchNote, launchNoteId as noteId, type BoardUser } from '../../backends/whiteboard-room-sample';
import { mountWhiteboard, type WhiteboardDocumentView } from 'fountainjs-editor/whiteboard/dom';
import type { WhiteboardDocumentFrame } from 'fountainjs-editor/whiteboard';
import { YjsCollaborationAdapter } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';
import 'fountainjs-editor/whiteboard/styles.css';
import './whiteboard.css';

function createPeer(document: Y.Doc, user: BoardUser, items?: readonly WhiteboardItem[]) {
  return createWhiteboard({
    items,
    collaboration: { adapter: () => new YjsCollaborationAdapter({ document, user, captureTimeout: 0 }) },
  });
}

const sync = document.querySelector<HTMLButtonElement>('#board-sync')!;
const status = document.querySelector('#sync-state')!;
function startLocal() {
  const first = new Y.Doc();
  const second = new Y.Doc();
  const ada = createPeer(first, users[0], launchBoard);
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
  const adaView = mountPeer(ada, users[0]);
  const graceView = mountPeer(grace, users[1]);
  adaView.fit();
  graceView.fit();
}

const panels = document.querySelector('#board-peers')!;
const template = document.querySelector<HTMLTemplateElement>('#board-peer')!;
function mountPeer(editor: Editor, user: BoardUser, documents?: {
  mount(frame: WhiteboardDocumentFrame, host: HTMLElement, editable: boolean, close: () => void): WhiteboardDocumentView;
}) {
  const pane = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const heading = pane.querySelector('h2')!;
  const stage = pane.querySelector<HTMLElement>('.board-peer-stage')!;
  const undo = pane.querySelector<HTMLButtonElement>('[data-peer-undo]')!;
  const redo = pane.querySelector<HTMLButtonElement>('[data-peer-redo]')!;
  const openChecklist = pane.querySelector<HTMLButtonElement>('[data-peer-open-checklist]')!;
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
  if (documents) stage.dataset.hostedBoard = '';
  panels.append(pane);

  const noteView = new EditorView(form.querySelector<HTMLElement>('[data-note-editor]')!, draft, {
    ariaLabel: 'Launch note', dropCursor: false,
  });
  const view = mountWhiteboard(stage, editor, {
    onEditCard(id) { if (id === noteId) noteView.focus(); },
    mountDocument: documents && ((frame, host, editable) => documents.mount(frame, host, editable, () => view.closeDocument(true))),
  });
  openChecklist.onclick = () => view.openDocument(checklistFrame.id);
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
    openChecklist.hidden = !documents || !whiteboardItems(editor.state.doc).some(item => item.id === checklistFrame.id);
    const current = sharedNote();
    const canEdit = Boolean(current) && editor.editable;
    save.disabled = !canEdit;
    draft.setEditable(canEdit);
    if (current && draft.state.doc.eq(baseline) && !current.eq(baseline)) load(current);
    reset.hidden = !current || draft.state.doc.eq(baseline) || current.eq(baseline);
    for (const button of marks) {
      button.disabled = !canEdit;
      button.setAttribute('aria-pressed', String(isMarkActive(draft, button.dataset.noteMark!)));
    }
  }
  const releaseBoard = editor.subscribe(refresh);
  const releaseDraft = draft.subscribe(refresh);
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
    if (!current || !editor.editable) return;
    if (!current.eq(baseline)) {
      message.textContent = 'The shared note changed while you were editing. Your draft is still here.';
    } else if (draft.state.doc.eq(baseline) || saveWhiteboardCardDraft(editor, noteId, draft)) {
      load(sharedNote()!);
      message.textContent = 'Note saved to this board.';
    } else message.textContent = 'The note could not be saved.';
    refresh();
  });
  const current = sharedNote();
  if (current && !current.eq(baseline)) load(current);
  refresh();
  return { fit: view.fit, destroy() {
    releaseBoard(); releaseDraft(); view.destroy(); noteView.destroy(); draft.destroy(); pane.remove();
  } };
}

const roomPort = import.meta.env.DEV && location.hostname === '127.0.0.1'
  ? Number(new URLSearchParams(location.search).get('roomPort')) : 0;
if (import.meta.env.DEV && Number.isInteger(roomPort) && roomPort > 0 && roomPort <= 65_535) {
  sync.hidden = true;
  status.textContent = 'Opening the local room…';
  document.querySelector('.board-intro > p')!.textContent =
    'Move cards together, or open the launch checklist to edit the shared document directly on the canvas.';
  const recovery = document.querySelector('#board-recovery-status')!;
  const recoveryDownload = document.querySelector<HTMLAnchorElement>('#board-recovery-download')!;
  void Promise.all([import('./whiteboard-room-client'), import('./whiteboard-hosted-documents')]).then(async ([{ openWhiteboardRoom }, { createHostedBoardDocuments }]) => {
    const token = sessionStorage.getItem('fountain-whiteboard-room-token');
    if (!token) throw new Error('This browser has no room access.');
    const { editor, user, preserved, dispose } = await openWhiteboardRoom(roomPort, token, (state, snapshot) => {
      if (status.textContent !== state) status.textContent = state;
      if (snapshot) status.setAttribute('data-revision', String(snapshot.revision));
    }, message => { if (recovery.textContent !== message) recovery.textContent = message; });
    const url = preserved ? URL.createObjectURL(new Blob([JSON.stringify(preserved, null, 2)], { type: 'application/json' })) : undefined;
    if (url) {
      recoveryDownload.href = url;
      recoveryDownload.hidden = false;
    }
    const documents = createHostedBoardDocuments(roomPort, token);
    const peer = mountPeer(editor, user, documents);
    peer.fit();
    if (!editor.editable) document.querySelector('#shared-board-help')!.textContent =
      'You can read the shared note and use Fit board to adjust the canvas.';
    window.addEventListener('pagehide', event => {
      if (event.persisted) return;
      if (url) URL.revokeObjectURL(url);
      peer.destroy();
      documents.destroy();
      dispose();
    });
  }).catch((error: unknown) => { status.textContent = (error as Error).message; });
} else startLocal();
