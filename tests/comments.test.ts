// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  CoreExtension,
  EditorView,
  Selection,
  composeExtensions,
  connectCollaboration,
  createEditor,
  deleteSelection,
  insertText,
  selectText,
  undoCollaboration,
  type Editor,
} from '../src';
import {
  InMemoryCommentsStore,
  addComment,
  canComment,
  connectComments,
  createCommentThread,
  createCommentsExtension,
  disconnectComments,
  getCommentsState,
  hoverCommentThreads,
  reattachCommentThread,
  reduceCommentOperation,
  replaceCommentsAdapter,
  removeComment,
  removeCommentThread,
  selectCommentThread,
  setCommentThreadArchived,
  setCommentThreadResolved,
  subscribeCommentEvents,
  toggleCommentReaction,
  unselectCommentThread,
  updateComment,
  type CommentAdapterResult,
  type CommentAnchorUpgrade,
  type CommentAuthor,
  type CommentThread,
  type CommentsAdapter,
  type CommentsAdapterContext,
} from '../src/comments';
import { createYjsCollaborationExtension } from '../src/yjs';

function paragraph(text: string) {
  return { type: 'paragraph', content: [{ type: 'text', text }] } as const;
}

function identityFactory(prefix: string) {
  let value = 0;
  return (kind: 'thread' | 'comment' | 'operation') => `${prefix}-${kind}-${++value}`;
}

function createCommentsEditor(
  store: InMemoryCommentsStore,
  user: CommentAuthor,
  prefix: string,
  content = 'Alpha Beta',
): Editor {
  const comments = createCommentsExtension({
    adapter: () => store.createAdapter(),
    user,
    idFactory: identityFactory(prefix),
    now: () => new Date('2026-09-04T12:00:00.000Z'),
  });
  const kit = composeExtensions([CoreExtension, comments]);
  return createEditor({
    schema: kit.schema,
    plugins: kit.plugins,
    content: { type: 'doc', content: [paragraph(content)] },
  });
}

describe('provider-independent threaded comments', () => {
  it('upgrades an older saved range when collaboration connects and keeps unmatched ranges portable', async () => {
    const source = new InMemoryCommentsStore();
    const author = { id: 'ada', name: 'Ada', color: '#6553bb' };
    const original = createCommentsEditor(source, author, 'legacy');
    const document = new Y.Doc();
    let opened: Editor | undefined;
    try {
      selectText(original, [0, 0], 0, 5);
      const old = await createCommentThread(original, { content: 'Review Alpha.' });
      selectText(original, [0, 0], 6, 10);
      const stale = await createCommentThread(original, { content: 'Review Beta.' });
      const changed = { ...stale, anchor: { ...stale.anchor, prefix: 'Other ' } };
      const comments = new InMemoryCommentsStore([old, changed]);
      const kit = composeExtensions([
        CoreExtension,
        createCommentsExtension({ adapter: () => comments.createAdapter(), user: author }),
        createYjsCollaborationExtension({ document, user: author, autoConnect: false }),
      ]);
      opened = createEditor({ schema: kit.schema, plugins: kit.plugins, content: original.getJSON() });
      expect(comments.snapshot.every(thread => !thread.anchor.relativeRange)).toBe(true);
      expect(connectCollaboration(opened)).toBe(true);
      const upgraded = comments.snapshot.find(thread => thread.id === old.id)!;
      expect(upgraded.anchor.relativeRange).toBeTruthy();
      expect(upgraded).toMatchObject({ revision: old.revision + 1, updatedAt: old.updatedAt });
      expect(comments.snapshot.find(thread => thread.id === stale.id)).toEqual(changed);

      const olderWrite = reduceCommentOperation(comments.snapshot, {
        type: 'update-anchor', reason: 'mapped', threadId: old.id,
        operationId: 'old-client-mapping', actor: author, at: old.updatedAt, anchor: { ...old.anchor, from: 2, to: 7 },
      });
      expect(olderWrite.thread).toEqual(upgraded);
    } finally { opened?.destroy(); original.destroy(); document.destroy(); }
  });

  it('leaves a newer explicit reattachment intact when an earlier upgrade arrives', async () => {
    const comments = new InMemoryCommentsStore();
    const author = { id: 'ada', name: 'Ada', color: '#6553bb' };
    const original = createCommentsEditor(comments, author, 'older');
    const document = new Y.Doc();
    let opened: Editor | undefined;
    const adapter = comments.createAdapter();
    let proposals: readonly CommentAnchorUpgrade[] = [];
    try {
      selectText(original, [0, 0], 0, 5);
      const old = await createCommentThread(original, { content: 'Review this phrase.' });
      const kit = composeExtensions([
        CoreExtension,
        createYjsCollaborationExtension({ document, user: author }),
        createCommentsExtension({
          adapter: () => ({ ...adapter, upgradeInlineAnchors: upgrades => { proposals = upgrades; } }),
          user: author,
        }),
      ]);
      opened = createEditor({ schema: kit.schema, plugins: kit.plugins, content: original.getJSON() });
      expect(proposals).toHaveLength(1);
      const reattached = await reattachCommentThread(original, old.id, Selection.range([0, 0], 6, [0, 0], 10));
      expect(reattached.anchor.quote).toBe('Beta');
      await adapter.upgradeInlineAnchors!(proposals);
      expect(comments.snapshot[0]).toEqual(reattached);
    } finally { opened?.destroy(); original.destroy(); document.destroy(); }
  });

  it('reopens a saved shared range as orphaned after deletion and restores it on peer undo', async () => {
    const comments = new InMemoryCommentsStore();
    const document = new Y.Doc(), peer = new Y.Doc();
    const ada = { id: 'ada', name: 'Ada', color: '#6553bb' };
    const grace = { id: 'grace', name: 'Grace', color: '#aa3366' };
    const open = (shared: Y.Doc, store: InMemoryCommentsStore, user: typeof ada) => {
      const kit = composeExtensions([
        CoreExtension,
        createYjsCollaborationExtension({ document: shared, user, captureTimeout: 0 }),
        createCommentsExtension({ adapter: () => store.createAdapter(), user }),
      ]);
      return createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Alpha Beta and another Beta')] } });
    };
    const writer = open(document, comments, ada);
    let reader: Editor | undefined;
    const merge = () => Y.applyUpdate(peer, Y.encodeStateAsUpdate(document, Y.encodeStateVector(peer)));
    try {
      selectText(writer, [0, 0], 6, 10);
      await createCommentThread(writer, { content: 'Check Beta.' });
      expect(comments.snapshot[0].anchor.relativeRange).toBeTruthy();
      expect(writer.dispatch(writer.createTransaction().replaceText([0, 0], 6, 10, ''))).toBe(true);
      expect(getCommentsState(writer)?.threads[0].anchor.status).toBe('orphaned');
      merge();
      reader = open(peer, new InMemoryCommentsStore(JSON.parse(JSON.stringify(comments.snapshot))), grace);
      expect(getCommentsState(reader)?.threads[0].anchor.status).toBe('orphaned');
      expect(undoCollaboration(writer)).toBe(true);
      merge();
      for (const editor of [writer, reader]) {
        expect(editor.state.doc.textContent).toBe('Alpha Beta and another Beta');
        expect(getCommentsState(editor)?.threads[0].anchor).toMatchObject({ status: 'attached', quote: 'Beta' });
      }
    } finally { reader?.destroy(); writer.destroy(); peer.destroy(); document.destroy(); }
  });

  it('synchronizes complete thread conversations and lifecycle across adapters', async () => {
    const store = new InMemoryCommentsStore();
    const ada = createCommentsEditor(store, { id: 'ada', name: 'Ada' }, 'ada');
    const grace = createCommentsEditor(store, { id: 'grace', name: 'Grace' }, 'grace');
    selectText(ada, [0, 0], 0, 5);

    const created = await createCommentThread(ada, {
      content: 'Should this be more specific?',
      data: { category: 'editorial' },
      commentData: { mentionIds: ['grace'] },
    });
    expect(created.anchor).toMatchObject({ type: 'inline', status: 'attached', quote: 'Alpha' });
    expect(getCommentsState(grace)?.threads[0]?.comments[0]?.content).toBe('Should this be more specific?');

    const replied = await addComment(grace, created.id, { content: 'Yes — I will revise it.' });
    expect(replied.comments.map((comment) => comment.author.id)).toEqual(['ada', 'grace']);
    expect(getCommentsState(ada)?.threads[0]?.comments).toHaveLength(2);

    await expect(updateComment(grace, created.id, created.comments[0]!.id, 'Not allowed')).rejects.toThrow('permission denied');
    await updateComment(ada, created.id, created.comments[0]!.id, 'Could this be more specific?');
    await toggleCommentReaction(grace, created.id, created.comments[0]!.id, '👍');
    expect(getCommentsState(ada)?.threads[0]?.comments[0]).toMatchObject({
      content: 'Could this be more specific?',
      reactions: [{ emoji: '👍', userIds: ['grace'] }],
    });

    await setCommentThreadResolved(grace, created.id, true);
    expect(getCommentsState(ada)?.threads[0]).toMatchObject({ resolved: true, resolvedBy: { id: 'grace' } });
    await addComment(ada, created.id, { content: 'One follow-up.' });
    expect(getCommentsState(grace)?.threads[0]?.resolved).toBe(false);
    await removeComment(ada, created.id, getCommentsState(ada)!.threads[0]!.comments.at(-1)!.id);

    await setCommentThreadArchived(ada, created.id, true);
    expect(getCommentsState(grace)?.threads[0]?.archived).toBe(true);
    await setCommentThreadArchived(ada, created.id, false);
    await removeCommentThread(ada, created.id);
    expect(getCommentsState(ada)?.threads).toHaveLength(0);
    expect(getCommentsState(grace)?.threads).toHaveLength(0);
  });

  it('maps anchors through edits, orphans deleted ranges, and explicitly reattaches them', async () => {
    const store = new InMemoryCommentsStore();
    const editor = createCommentsEditor(store, { id: 'ada', name: 'Ada' }, 'mapped');
    const events: string[] = [];
    subscribeCommentEvents(editor, (event) => events.push(event.type));
    selectText(editor, [0, 0], 0, 5);
    const thread = await createCommentThread(editor, { content: 'Anchor Alpha.' });
    const initial = thread.anchor;

    selectText(editor, [0, 0], 0);
    expect(insertText(editor, 'Start ')).toBe(true);
    await Promise.resolve();
    expect(getCommentsState(editor)?.threads[0]?.anchor).toMatchObject({
      status: 'attached', from: (initial.from ?? 0) + 6, to: (initial.to ?? 0) + 6, quote: 'Alpha',
    });

    selectText(editor, [0, 0], 6, 11);
    expect(deleteSelection(editor)).toBe(true);
    await Promise.resolve();
    expect(getCommentsState(editor)?.threads[0]?.anchor.status).toBe('orphaned');
    expect(events).toContain('anchor-orphaned');

    selectText(editor, [0, 0], 6, 11);
    const restored = await reattachCommentThread(editor, thread.id);
    expect(restored.anchor).toMatchObject({ status: 'attached', quote: ' Beta' });
    expect(events).toContain('anchor-restored');
  });

  it('recovers a uniquely quoted anchor across a whole-document replacement', async () => {
    const store = new InMemoryCommentsStore();
    const editor = createCommentsEditor(store, { id: 'ada', name: 'Ada' }, 'recover', 'Unique phrase');
    selectText(editor, [0, 0], 0, 6);
    await createCommentThread(editor, { content: 'Keep this anchor.' });
    const replacement = editor.state.schema.nodeFromJSON({
      type: 'doc', content: [paragraph('Before'), paragraph('Unique phrase'), paragraph('After')],
    });

    expect(editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, replacement.content))).toBe(true);
    await Promise.resolve();
    const anchor = getCommentsState(editor)?.threads[0]?.anchor;
    expect(anchor).toMatchObject({ status: 'attached', quote: 'Unique' });
    expect(anchor?.from).toBeGreaterThan(1);
  });

  it('renders overlapping inline, block, and point anchors as accessible view-only annotations', async () => {
    const store = new InMemoryCommentsStore();
    const editor = createCommentsEditor(store, { id: 'ada', name: '<Ada>' }, 'render');
    selectText(editor, [0, 0], 0, 5);
    const first = await createCommentThread(editor, { content: 'First.' });
    selectText(editor, [0, 0], 3, 8);
    const second = await createCommentThread(editor, { content: 'Second.' });
    selectText(editor, [0, 0], 2);
    const point = await createCommentThread(editor, { content: 'Point.' });
    const block = await createCommentThread(editor, { content: 'Block.', type: 'block' });
    await createCommentThread(editor, { content: 'Document.', type: 'document' });
    selectCommentThread(editor, second.id, false);
    hoverCommentThreads(editor, [first.id]);

    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, editor, { ariaLabel: 'Commented editor' });
    expect(mount.querySelectorAll('.fountain-comment-thread--inline').length).toBeGreaterThanOrEqual(3);
    expect(mount.querySelector(`[data-fountain-comment-thread="${first.id}"]`)?.getAttribute('aria-label')).toBe('Comment thread by <Ada>');
    expect(mount.querySelector(`[data-fountain-comment-thread="${second.id}"]`)?.classList.contains('is-selected')).toBe(true);
    expect(mount.querySelector(`[data-fountain-comment-thread="${first.id}"]`)?.classList.contains('is-hovered')).toBe(true);
    expect(mount.querySelector(`[data-fountain-comment-thread="${block.id}"]`)?.classList.contains('fountain-comment-thread--block')).toBe(true);
    const pointButton = mount.querySelector<HTMLButtonElement>(`button[data-fountain-comment-thread="${point.id}"]`);
    expect(pointButton?.getAttribute('aria-label')).toBe('Open comment thread by <Ada>');
    expect(mount.querySelectorAll('[data-fountain-comment-thread]').length).toBeGreaterThanOrEqual(4);
    expect(mount.innerHTML).not.toContain('<script>');

    pointButton?.click();
    expect(getCommentsState(editor)?.selectedThreadId).toBe(point.id);
    expect(unselectCommentThread(editor)).toBe(true);
    view.destroy();
  });

  it('anchors one inline thread across blocks and keeps comment bodies as portable rich JSON', async () => {
    const store = new InMemoryCommentsStore();
    const editor = createCommentsEditor(store, { id: 'ada', name: 'Ada' }, 'cross-block', 'Alpha');
    const second = editor.state.schema.node('paragraph', {}, [editor.state.schema.text('Beta')]);
    expect(editor.dispatch(editor.state.createTransaction().replace(1, 1, [second]))).toBe(true);
    expect(editor.dispatch(editor.state.createTransaction().setSelection(
      Selection.range([0, 0], 3, [1, 0], 2),
    ))).toBe(true);

    const thread = await createCommentThread(editor, {
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Cross-block ' },
            { type: 'text', text: 'review', marks: [{ type: 'strong' }] },
          ],
        }],
      },
    });
    expect(thread.anchor).toMatchObject({ type: 'inline', quote: 'ha\nBe' });
    expect(thread.comments[0]?.content).toMatchObject({ type: 'doc' });

    const mount = document.createElement('div');
    const view = new EditorView(mount, editor);
    expect(mount.querySelectorAll(`[data-fountain-comment-thread="${thread.id}"]`)).toHaveLength(2);
    view.destroy();
  });

  it('exposes custom permission policy and never applies an asynchronous operation optimistically', async () => {
    let complete!: () => void;
    const adapter: CommentsAdapter = {
      connect: (value) => value.replaceThreads([]),
      apply: async (operation) => {
        await new Promise<void>((resolve) => { complete = resolve; });
        if (operation.type !== 'create-thread') throw new Error('Unexpected operation.');
        return { thread: operation.thread };
      },
    };
    const comments = createCommentsExtension({
      adapter: () => adapter,
      user: { id: 'ada', name: 'Ada' },
      permissions: { createThread: () => true, reply: () => false },
      idFactory: identityFactory('async'),
    });
    const kit = composeExtensions([CoreExtension, comments]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Safe')] } });
    const pending = createCommentThread(editor, { content: 'Wait for authority.' });
    expect(getCommentsState(editor)).toMatchObject({ threads: [], pendingThreadIds: ['async-thread-1'] });
    complete();
    const created = await pending;
    expect(getCommentsState(editor)?.threads).toHaveLength(1);
    expect(canComment(editor, 'reply', created.id)).toBe(false);
    await expect(addComment(editor, created.id, { content: 'Denied.' })).rejects.toThrow('permission denied');
    expect(getCommentsState(editor)?.threads[0]?.comments).toHaveLength(1);
  });

  it.each(['newer first', 'older first', 'deleted'])('handles concurrent thread receipts (%s)', async (order) => {
    const server = new InMemoryCommentsStore();
    const backing = server.createAdapter();
    const receipts: (() => void)[] = [];
    const kit = composeExtensions([CoreExtension, createCommentsExtension({
      user: { id: 'ada', name: 'Ada' },
      adapter: () => ({
        connect: context => context.replaceThreads(server.snapshot),
        apply(operation) {
          const result = backing.apply(operation);
          if (operation.type === 'create-thread') return result;
          return new Promise<CommentAdapterResult>(resolve => receipts.push(() => resolve(result)));
        },
      }),
    })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    try {
      const thread = await createCommentThread(editor, { type: 'document', content: 'Original' });
      const commentId = thread.comments[0].id;
      const edit = updateComment(editor, thread.id, commentId, 'Edited');
      const second = order === 'deleted'
        ? removeCommentThread(editor, thread.id)
        : toggleCommentReaction(editor, thread.id, commentId, '👍');
      const read = () => getCommentsState(editor)!;
      expect(read().pendingThreadIds).toEqual([thread.id]);

      if (order === 'older first') {
        receipts[0]();
        await edit;
        expect(read().pendingThreadIds).toEqual([thread.id]);
        expect(read().threads[0].revision).toBe(2);
        receipts[1]();
        await second;
      } else {
        receipts[1]();
        await second;
        const stillPending = read().pendingThreadIds;
        receipts[0]();
        if (order === 'deleted') await expect(edit).rejects.toThrow('removed the edited thread');
        else expect((await edit).revision).toBe(3);
        expect(stillPending).toEqual([thread.id]);
      }
      expect(read().pendingThreadIds).toEqual([]);
      expect(read().threads).toEqual(server.snapshot);
    } finally {
      editor.destroy();
    }
  });

  it.each(['resolve', 'reject'])('isolates late %s and snapshots from a replaced adapter', async (outcome) => {
    let oldContext!: CommentsAdapterContext;
    let oldThread!: CommentThread;
    let finishOld!: () => void;
    let finishNew!: () => void;
    let finishConnect!: () => void;
    const disconnect = vi.fn(async () => { throw new Error('Late disconnect failure'); });
    const destroy = vi.fn();
    const previous: CommentsAdapter = {
      connect: (context) => {
        oldContext = context;
        return new Promise<void>((resolve) => { finishConnect = resolve; });
      },
      disconnect,
      destroy,
      apply: (operation) => new Promise<CommentAdapterResult>((resolve, reject) => {
        if (operation.type !== 'create-thread') throw new Error('Unexpected operation');
        oldThread = operation.thread;
        finishOld = () => outcome === 'resolve' ? resolve({ thread: oldThread }) : reject(new Error('Old write failed'));
      }),
    };
    const next: CommentsAdapter = {
      connect: (context) => context.replaceThreads([]),
      apply: (operation) => new Promise<CommentAdapterResult>((resolve) => {
        finishNew = () => resolve(reduceCommentOperation([], operation));
      }),
    };
    const kit = composeExtensions([CoreExtension, createCommentsExtension({
      adapter: () => previous, user: { id: 'ada', name: 'Ada' },
    })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Old document')] } });
    try {
      const old = createCommentThread(editor, { type: 'document', threadId: 'same-id', content: 'Old room' });
      const discarded = expect(old).rejects.toThrow(outcome === 'resolve' ? 'adapter changed' : 'Old write failed');
      expect(getCommentsState(editor)?.pendingThreadIds).toEqual(['same-id']);

      expect(replaceCommentsAdapter(editor, next, { connect: false })).toBe(true);
      expect(getCommentsState(editor)).toMatchObject({ status: 'disconnected', threads: [], pendingThreadIds: [] });
      editor.dispatch(editor.createTransaction().replace(0, 1, [editor.state.schema.nodeFromJSON(paragraph('New document'))]));
      expect(connectComments(editor)).toBe(true);
      const active = createCommentThread(editor, { type: 'document', threadId: 'same-id', content: 'New room' });

      finishConnect();
      oldContext.replaceThreads([oldThread]);
      oldContext.setStatus('error', 'Old provider');
      finishOld();
      await discarded;
      expect(disconnect).toHaveBeenCalledOnce();
      expect(destroy).toHaveBeenCalledOnce();
      expect(getCommentsState(editor)).toMatchObject({ status: 'connected', threads: [], pendingThreadIds: ['same-id'] });

      finishNew();
      await active;
      expect(getCommentsState(editor)).toMatchObject({
        status: 'connected', threads: [{ comments: [{ content: 'New room' }] }], pendingThreadIds: [],
      });
    } finally {
      editor.destroy();
    }
  });

  it('drops a delayed mapped-anchor receipt after switching stores', async () => {
    const store = new InMemoryCommentsStore();
    const backing = store.createAdapter();
    let finishMapped: (() => void) | undefined;
    const previous: CommentsAdapter = {
      ...backing,
      apply: (operation) => {
        if (operation.type !== 'update-anchor') return backing.apply(operation);
        const result = reduceCommentOperation(store.snapshot, operation);
        return new Promise<CommentAdapterResult>(resolve => { finishMapped = () => resolve(result); });
      },
    };
    const kit = composeExtensions([CoreExtension, createCommentsExtension({
      adapter: () => previous, user: { id: 'ada', name: 'Ada' },
    })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Original')] } });
    try {
      expect(selectText(editor, [0, 0], 1, 4)).toBe(true);
      await createCommentThread(editor, { content: 'Old text anchor' });
      editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'Prefix '));
      expect(finishMapped).toBeTypeOf('function');
      expect(replaceCommentsAdapter(editor, new InMemoryCommentsStore().createAdapter())).toBe(true);
      finishMapped!();
      await Promise.resolve();
      expect(getCommentsState(editor)).toMatchObject({ status: 'connected', threads: [], pendingThreadIds: [] });
      expect(store.snapshot).toHaveLength(1);
    } finally {
      editor.destroy();
    }
  });

  it('contains adapter failures, validates hostile snapshots, and supports explicit lifecycle', async () => {
    let context!: CommentsAdapterContext;
    let unavailable = true;
    const disconnect = vi.fn();
    const destroy = vi.fn();
    const adapter: CommentsAdapter = {
      connect: (value) => { context = value; },
      apply: (operation) => {
        if (unavailable) {
          unavailable = false;
          throw new Error('storage unavailable');
        }
        return reduceCommentOperation([], operation);
      },
      disconnect,
      destroy,
    };
    const comments = createCommentsExtension({
      adapter: () => adapter,
      user: { id: 'ada', name: 'Ada' },
      autoConnect: false,
      idFactory: identityFactory('failure'),
    });
    const kit = composeExtensions([CoreExtension, comments]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Safe')] } });
    expect(getCommentsState(editor)?.status).toBe('disconnected');
    expect(connectComments(editor)).toBe(true);
    expect(getCommentsState(editor)?.status).toBe('connected');

    await expect(createCommentThread(editor, { content: 'Will fail.' })).rejects.toThrow('storage unavailable');
    expect(getCommentsState(editor)).toMatchObject({ status: 'error', error: { recoverable: true } });
    await createCommentThread(editor, { content: 'Recovered.' });
    expect(getCommentsState(editor)).toMatchObject({
      status: 'connected',
      threads: [{ comments: [{ content: 'Recovered.' }] }],
    });
    context.replaceThreads([{
      id: 'unsafe',
      anchor: { type: 'inline', status: 'attached', from: -1, to: 99 },
      author: { id: 'evil', name: '<script>' },
      comments: [],
      resolved: false,
      archived: false,
      createdAt: 'invalid',
      updatedAt: 'invalid',
      revision: 1,
    }]);
    expect(getCommentsState(editor)?.threads).toHaveLength(1);
    expect(getCommentsState(editor)?.threads[0]?.comments[0]?.content).toBe('Recovered.');
    expect(getCommentsState(editor)?.status).toBe('error');

    expect(disconnectComments(editor)).toBe(true);
    expect(disconnect).toHaveBeenCalledTimes(1);
    editor.destroy();
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
