import { EditorState, Plugin, ReplaceTextStep, createEditor, insertDocument } from '../../src/core';
import { COLLABORATION_REMOTE_META, createCoreCollaborationExtension } from '../../src/extensions/collaboration-core';
import { EditorView } from '../../src/view';
import styles from '../../src/styles.css?inline';
import { createOutlineCommentAnchor, outlineCommentSelection } from './comment-anchor';
import { outlineSchema } from './document';
import { OUTLINE_BLOCK_PASTE, createOutlineUndoManager, prepareOutlineTransaction, readOutlineRoom } from './room';

export const buildId = __FOUNTAIN_OUTLINE_BUILD__;

function withoutCopiedComments(node) {
  if (node.marks.some(mark => mark.type.name === 'outline_comment'))
    return node.withMarks(node.marks.filter(mark => mark.type.name !== 'outline_comment'));
  const children = node.content.map(withoutCopiedComments);
  return children.some((child, index) => child !== node.content[index]) ? node.copy(children) : node;
}

/** Mount Fountain over an existing Outline document. The caller owns the room and connection. */
export function mountOutlineRoom(host, { room, editable = false, connected = true, nonce, openComment, onCommentOrder }) {
  const doc = readOutlineRoom(room);
  const origin = Symbol('fountain-outline');
  const untrackedOrigin = Symbol('fountain-outline-untracked');
  const history = createOutlineUndoManager(room, origin);
  const fragment = room.getXmlFragment('default');
  const owner = host.ownerDocument;
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const comment = owner.createElement('button');
  comment.type = 'button';
  comment.className = 'fountain-outline-comment-action';
  comment.textContent = 'Comment on selection';
  let startComment;
  const surface = owner.createElement('div');
  const style = owner.createElement('style');
  const prepared = new WeakMap();
  let compatible = true, context, view;
  const authorize = new Plugin({
    props: {
      handlePasteDocument(activeEditor, document, transfer) {
        if (document.childCount < 2) return undefined;
        if (!insertDocument(activeEditor, transfer.move ? document : withoutCopiedComments(document))) return false;
        return activeEditor.dispatch(activeEditor.createTransaction().setMeta(OUTLINE_BLOCK_PASTE, true).setMeta('force', true));
      },
    },
    filterTransaction(transaction) {
      if (!transaction.docChanged || transaction.getMeta(COLLABORATION_REMOTE_META)) return true;
      if (!editor.editable) return false;
      try {
        prepared.set(transaction, prepareOutlineTransaction(room, transaction));
        return true;
      } catch (error) {
        status.textContent = 'This edit could not be applied to the Outline room.';
        status.title = error instanceof Error ? error.message : '';
        return false;
      }
    },
  });
  const collaboration = createCoreCollaborationExtension({
    adapter: activeEditor => ({
      connect(next) {
        context = next;
        fragment.observeDeep(receive);
      },
      disconnect() {
        fragment.unobserveDeep(receive);
        context = undefined;
      },
      onLocalUpdate({ transaction }) {
        const apply = prepared.get(transaction);
        if (!apply) return;
        prepared.delete(transaction);
        const tracked = transaction.getMeta('addToHistory') !== false;
        const standalone = !tracked || transaction.steps.some(step => !(step instanceof ReplaceTextStep));
        if (standalone) history.stopCapturing();
        apply(tracked ? origin : untrackedOrigin);
        if (standalone) history.stopCapturing();
        updateAccess();
      },
      destroy: () => history.destroy(),
      canUndo: () => activeEditor.editable && history.canUndo(),
      canRedo: () => activeEditor.editable && history.canRedo(),
      undo: () => activeEditor.editable && history.undo() !== null,
      redo: () => activeEditor.editable && history.redo() !== null,
      stopCapturing: () => history.stopCapturing(),
    }),
  });
  const editor = createEditor({ schema: outlineSchema.spec, editable: connected && editable,
    state: EditorState.create({ schema: outlineSchema, doc, plugins: [authorize, ...collaboration.plugins] }),
  });
  let commentOrder = [];
  function publishCommentOrder(document) {
    if (!onCommentOrder) return;
    const ids = new Set();
    document.descendants(node => {
      for (const mark of node.marks) if (mark.type.name === 'outline_comment') ids.add(mark.attrs.id);
    });
    const next = [...ids];
    if (next.length === commentOrder.length && next.every((id, index) => id === commentOrder[index])) return;
    commentOrder = next;
    onCommentOrder(next);
  }
  const unsubscribe = editor.subscribe((state, transaction) => {
    if (transaction.docChanged) publishCommentOrder(state.doc);
    if (transaction.docChanged || transaction.selectionSet) updateCommentAction();
  });
  function updateCommentAction() {
    comment.hidden = !startComment;
    comment.disabled = !compatible || !connected || !outlineCommentSelection(editor.state.selection);
  }
  function updateAccess() {
    editor.setEditable(compatible && connected && editable);
    updateCommentAction();
    status.removeAttribute('title');
    status.textContent = !compatible ? 'This Outline document contains content this editor cannot preserve.'
      : !connected ? 'Waiting for the Outline connection.'
        : editable ? 'Connected to Outline' : 'Connected to Outline in read-only mode';
  }
  function receive(_events, transaction) {
    if (transaction.origin === origin || transaction.origin === untrackedOrigin) return;
    try {
      const latest = readOutlineRoom(room);
      context?.applyRemoteDocument(latest, { origin: transaction.origin });
      compatible = true;
    } catch {
      compatible = false;
    }
    updateAccess();
  }
  function handleCommentClick(event) {
    if (!openComment || event.defaultPrevented || event.button !== 0 || event.altKey
      || event.ctrlKey || event.metaKey || event.shiftKey || owner.getSelection()?.isCollapsed === false) return;
    const mark = event.target instanceof Element
      ? event.target.closest('[data-outline-comment]:not([data-outline-resolved]):not([data-outline-draft])') : null;
    if (mark && surface.contains(mark)) openComment(mark.getAttribute('data-outline-comment'));
  }
  function startSelectionComment() {
    if (!startComment || comment.disabled) return;
    const anchor = createOutlineCommentAnchor(editor.state.doc, editor.state.selection);
    if (anchor) startComment(anchor);
    else status.textContent = 'Select text to anchor your comment.';
  }
  function handleCommentShortcut(event) {
    if (event.defaultPrevented || event.isComposing || event.shiftKey || !event.altKey
      || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'm' || comment.disabled || comment.hidden) return;
    event.preventDefault();
    startSelectionComment();
  }
  function keepSelection(event) {
    if (event.button === 0) event.preventDefault();
  }
  function destroy() {
    surface.removeEventListener('click', handleCommentClick);
    surface.removeEventListener('keydown', handleCommentShortcut);
    comment.removeEventListener('mousedown', keepSelection);
    comment.removeEventListener('click', startSelectionComment);
    unsubscribe();
    onCommentOrder?.([]);
    view?.destroy();
    editor.destroy();
    style.remove();
    host.replaceChildren();
    delete host.dataset.fountainOutlineBuild;
  }
  try {
    if (nonce) style.nonce = nonce;
    style.textContent = styles + `
      [data-fountain-outline-build] .fountain-editor :is(h1, h2, h3, h4, h5, h6)::before {
        /* Outline's document wrapper adds badges with more specific selectors. */
        content: none !important;
      }
      [data-fountain-outline-build] .fountain-outline-comment:not([data-outline-resolved]) {
        background: color-mix(in srgb, #f6c344 34%, transparent);
        text-decoration: underline #a66900;
      }
      [data-fountain-outline-build] .fountain-outline-comment[data-outline-draft] {
        text-decoration-style: dashed;
      }
      [data-fountain-outline-build] .fountain-outline-comment-action {
        margin-inline-start: .75rem;
        padding: .3rem .6rem;
        border: 1px solid currentColor;
        border-radius: .3rem;
        color: inherit;
        font: inherit;
      }
      [data-fountain-outline-build] .fountain-outline-comment-action:disabled { opacity: .55; }
    `;
    owner.head.append(style);
    host.replaceChildren(status, comment, surface);
    view = new EditorView(surface, editor);
    view.dom.setAttribute('aria-label', 'Fountain document body');
    surface.addEventListener('click', handleCommentClick);
    surface.addEventListener('keydown', handleCommentShortcut);
    comment.addEventListener('mousedown', keepSelection);
    comment.addEventListener('click', startSelectionComment);
    updateAccess();
    publishCommentOrder(doc);
    host.dataset.fountainOutlineBuild = buildId;
    return {
      destroy,
      setCommentAction(action) {
        startComment = action;
        updateCommentAction();
      },
      setAccess(next) {
        editable = next.editable;
        connected = next.connected;
        updateAccess();
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
