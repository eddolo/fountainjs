// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import {
  CoreExtension,
  EditorView,
  Plugin,
  Selection,
  composeExtensions,
  connectCollaboration,
  createCollaborationExtension,
  createEditor,
  disconnectCollaboration,
  getCollaborationState,
  getCollaborationAdapter,
  insertText,
  reconnectCollaboration,
  replaceCollaborationAdapter,
  type CollaborationAdapter,
  type CollaborationAdapterContext,
  type CollaborationLocalUpdate,
} from '../src';

function paragraph(text: string) {
  return { type: 'paragraph', content: [{ type: 'text', text }] } as const;
}

it.each([2, 3, 7].flatMap(offset => [true, false].map(segmentation => ({ offset, segmentation }))))(
  'paints safe peer ranges without changing exact source positions ($offset, Segmenter: $segmentation)', ({ offset, segmentation }) => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!;
    if (!segmentation) Object.defineProperty(Intl, 'Segmenter', { ...descriptor, value: undefined });
    let context!: CollaborationAdapterContext;
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({ adapter: () => ({ connect: value => { context = value; } }) })]);
    const text = 'A👩‍🔬éZ', editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph(text)] } });
    const original = editor.getJSON(), mount = document.createElement('div'); document.body.append(mount);
    let view: EditorView | undefined;
    try {
      context.setPresences([{ clientId: 'peer', user: { id: 'peer', name: 'Grace', color: '#d63384' }, selection: { anchor: 1, head: offset + 1 } }]);
      view = new EditorView(mount, editor);
      expect(getCollaborationState(editor)?.presences[0].selection).toEqual({ anchor: 1, head: offset + 1 });
      expect(mount.querySelector('.fountain-collaboration-selection')?.textContent).toBe(segmentation ? offset < 6 ? 'A👩‍🔬' : 'A👩‍🔬é' : text);
      expect(editor.getJSON()).toEqual(original); expect(mount.textContent).toBe(text);
    } finally { view?.destroy(); editor.destroy(); mount.remove(); Object.defineProperty(Intl, 'Segmenter', descriptor); }
  },
);

describe('provider-independent collaboration boundary', () => {
  it('notifies subscribers only when a repeated healthy status changes state', () => {
    let context!: CollaborationAdapterContext;
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({
      adapter: () => ({ connect: value => { context = value; } }),
    })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const listener = vi.fn();
    editor.subscribe(listener);
    try {
      context.setStatus('connected');
      expect(listener).not.toHaveBeenCalled();
      context.setStatus('connected', 'Provider degraded');
      expect(getCollaborationState(editor)?.error?.message).toBe('Provider degraded');
      context.setStatus('connected');
      expect(getCollaborationState(editor)?.error).toBeUndefined();
      context.setStatus('connected');
      expect(listener).toHaveBeenCalledTimes(2);
    } finally { editor.destroy(); }
  });

  it('connects one adapter per editor, publishes local updates, and applies remote documents without echo', () => {
    let context!: CollaborationAdapterContext;
    const updates: CollaborationLocalUpdate[] = [];
    const adapter: CollaborationAdapter = {
      connect: vi.fn((value) => { context = value; }),
      disconnect: vi.fn(),
      onLocalUpdate: vi.fn((update) => { updates.push(update); }),
      onLocalSelection: vi.fn(),
    };
    const extension = createCollaborationExtension({ adapter: () => adapter });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [paragraph('Alpha')],
    } });

    expect(getCollaborationState(editor)?.status).toBe('connected');
    expect(adapter.connect).toHaveBeenCalledTimes(1);
    expect(insertText(editor, ' Beta')).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].before.textContent).toBe('Alpha');
    expect(updates[0].document.textContent).toBe(' BetaAlpha');

    const remote = { type: 'doc', content: [paragraph('Remote document')] } as const;
    expect(context.applyRemoteDocument(remote, { origin: 'peer-7' })).toBe(true);
    expect(editor.state.doc.textContent).toBe('Remote document');
    expect(updates).toHaveLength(1);
    expect(adapter.onLocalSelection).toHaveBeenCalled();

    const incremental = editor.state.createTransaction().insertText([0, 0], 6, ' delta');
    expect(context.applyRemoteTransaction(incremental, { origin: 'peer-8' })).toBe(true);
    expect(editor.state.doc.textContent).toBe('Remote delta document');
    expect(updates).toHaveLength(1);

    expect(disconnectCollaboration(editor)).toBe(true);
    expect(getCollaborationState(editor)?.status).toBe('disconnected');
    expect(connectCollaboration(editor)).toBe(true);
    expect(reconnectCollaboration(editor)).toBe(true);
    expect(adapter.connect).toHaveBeenCalledTimes(3);
    expect(adapter.disconnect).toHaveBeenCalledTimes(2);

    editor.destroy();
    expect(adapter.disconnect).toHaveBeenCalledTimes(3);
    expect(context.applyRemoteDocument(remote)).toBe(false);
  });

  it('validates remote trees and contains adapter failures', async () => {
    let context!: CollaborationAdapterContext;
    const adapter: CollaborationAdapter = {
      connect: (value) => { context = value; },
      onLocalUpdate: () => { throw new Error('transport failed'); },
    };
    const extension = createCollaborationExtension({ adapter: () => adapter });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [paragraph('Safe')],
    } });

    expect(context.applyRemoteDocument({ type: 'doc', content: [{ type: 'unknown' }] })).toBe(false);
    expect(getCollaborationState(editor)).toMatchObject({
      status: 'error', error: { recoverable: true },
    });
    expect(editor.state.doc.textContent).toBe('Safe');

    expect(reconnectCollaboration(editor)).toBe(true);
    expect(insertText(editor, '!')).toBe(true);
    await Promise.resolve();
    expect(getCollaborationState(editor)?.error?.message).toBe('transport failed');
    expect(editor.state.doc.textContent).toBe('!Safe');
  });

  it('rejects stale remote transactions instead of applying them to a newer state', () => {
    let context!: CollaborationAdapterContext;
    const extension = createCollaborationExtension({
      adapter: () => ({ connect: (value) => { context = value; } }),
    });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [paragraph('Safe')],
    } });
    const stale = editor.state.createTransaction().insertText([0, 0], 0, 'Stale ');
    expect(insertText(editor, 'Current ')).toBe(true);

    expect(context.applyRemoteTransaction(stale)).toBe(false);
    expect(editor.getText()).toBe('Current Safe');
    expect(getCollaborationState(editor)).toMatchObject({ status: 'error', error: { recoverable: true } });
  });

  it('skips equivalent presence transactions but publishes changed profiles and reversed selections', () => {
    let context!: CollaborationAdapterContext;
    const extension = createCollaborationExtension({
      adapter: () => ({ connect: (value) => { context = value; } }),
    });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [paragraph('Alpha')],
    } });
    const user = { id: 'ada', name: 'Ada', color: '#abcdef' };
    const peer = { clientId: 'one', user, selection: { anchor: 1, head: 4 } };
    context.setPresences([peer]);
    const previous = editor.state;
    context.setPresences([{ ...peer, user: { ...user, color: '#ABCDEF' } }]);
    expect(editor.state).toBe(previous);
    context.setPresences([{ ...peer, selection: { anchor: 4, head: 1 } }]);
    expect(getCollaborationState(editor)?.presences[0]?.selection).toEqual({ anchor: 4, head: 1 });
    context.setPresences([{ ...peer, selection: { anchor: 4, head: 1 }, user: { ...user, name: 'Grace' } }]);
    expect(getCollaborationState(editor)?.presences[0]?.user.name).toBe('Grace');
  });

  it('normalizes untrusted presence and keeps decorative carets outside selectable document text', () => {
    let context!: CollaborationAdapterContext;
    const extension = createCollaborationExtension({
      adapter: () => ({ connect: (value) => { context = value; } }),
    });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
      type: 'doc', content: [paragraph('Alpha Beta')],
    } });
    context.setPresences([
      {
        clientId: 'peer-b',
        user: { id: 'user-b', name: '<Ada & team>', color: '#A855F7', avatar: 'javascript:alert(1)' },
        selection: { anchor: 1, head: 6 },
      },
      {
        clientId: 'peer-a',
        user: { id: 'user-a', name: 'Invalid colour', color: 'url(javascript:alert(1))' },
        selection: { anchor: 0, head: 999_999 },
      },
    ]);

    const state = getCollaborationState(editor);
    expect(state?.presences).toHaveLength(1);
    expect(state?.presences[0]).toMatchObject({
      clientId: 'peer-b', user: { name: '<Ada & team>', color: '#a855f7' },
    });
    expect(state?.presences[0]?.user.avatar).toBeUndefined();
    expect(Object.isFrozen(state?.presences)).toBe(true);

    const mount = document.createElement('div');
    const view = new EditorView(mount, editor);
    const range = mount.querySelector<HTMLElement>('[data-fountain-collaborator="peer-b"]:not(.fountain-collaboration-caret)');
    const overlay = document.querySelector<HTMLElement>('[data-fountain-overlay-widgets]');
    const caret = overlay?.querySelector<HTMLElement>('.fountain-collaboration-caret');
    expect(range?.textContent).toBe('Alpha');
    expect(range?.style.getPropertyValue('--fountain-collaborator-color')).toBe('#a855f7');
    expect(caret?.getAttribute('aria-label')).toBe("<Ada & team>'s cursor");
    expect(caret?.textContent).toBe('<Ada & team>');
    expect(mount.querySelector('.fountain-collaboration-caret')).toBeNull();
    expect(overlay?.getAttribute('aria-hidden')).toBe('true');
    expect(overlay?.querySelector('script')).toBeNull();
    expect(mount.querySelector('script')).toBeNull();
    view.destroy();
    expect(document.querySelector('[data-fountain-overlay-widgets]')).toBeNull();
  });

  it('respects transaction filters for remote updates and can start disconnected', () => {
    let context!: CollaborationAdapterContext;
    const collaboration = createCollaborationExtension({
      autoConnect: false,
      adapter: () => ({ connect: (value) => { context = value; } }),
    });
    const denyRemote = new Plugin({
      filterTransaction: (transaction) => transaction.getMeta('fountain$collaborationRemote') !== true,
    });
    const kit = composeExtensions([CoreExtension, collaboration]);
    const editor = createEditor({
      schema: kit.schema, plugins: [...kit.plugins, denyRemote], content: { type: 'doc', content: [paragraph('Local')] },
    });

    expect(getCollaborationState(editor)?.status).toBe('disconnected');
    expect(connectCollaboration(editor)).toBe(true);
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(context.applyRemoteDocument({ type: 'doc', content: [paragraph('Denied')] })).toBe(false);
    expect(editor.state.doc.textContent).toBe('Local');
  });

  it('applies a remote selection even when the collaborative document is unchanged', () => {
    let context!: CollaborationAdapterContext;
    const collaboration = createCollaborationExtension({
      adapter: () => ({ connect: (value) => { context = value; } }),
    });
    const kit = composeExtensions([CoreExtension, collaboration]);
    const editor = createEditor({
      schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [paragraph('Alpha')] },
    });

    expect(context.applyRemoteDocument(editor.state.doc, {
      selection: Selection.cursor([0, 0], 3), origin: 'undo-selection',
    })).toBe(true);
    expect(editor.state.selection).toMatchObject({ path: [0, 0], from: 3, to: 3 });
  });

  it('surfaces rejected asynchronous connections and allows retry', async () => {
    let attempts = 0;
    const disconnect = vi.fn();
    const extension = createCollaborationExtension({
      adapter: () => ({
        connect: async () => {
          attempts++;
          if (attempts === 1) throw new Error('offline');
        },
        disconnect,
      }),
    });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    await Promise.resolve();
    await Promise.resolve();

    expect(getCollaborationState(editor)).toMatchObject({ status: 'error', error: { message: 'offline' } });
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(connectCollaboration(editor)).toBe(true);
    await Promise.resolve();
    expect(getCollaborationState(editor)?.status).toBe('connected');
  });

  it('replaces a live adapter without retaining stale contexts or update listeners', async () => {
    let firstContext!: CollaborationAdapterContext;
    let rejectFirst!: (error: Error) => void;
    const firstConnect = new Promise<void>((_resolve, reject) => { rejectFirst = reject; });
    const first: CollaborationAdapter = {
      connect: vi.fn((context) => { firstContext = context; return firstConnect; }),
      disconnect: vi.fn(),
      destroy: vi.fn(),
      onLocalUpdate: vi.fn(),
      onLocalSelection: vi.fn(),
    };
    let secondContext!: CollaborationAdapterContext;
    const second: CollaborationAdapter = {
      connect: vi.fn((context) => { secondContext = context; }),
      disconnect: vi.fn(),
      destroy: vi.fn(),
      onLocalUpdate: vi.fn(),
      onLocalSelection: vi.fn(),
    };
    const extension = createCollaborationExtension({ adapter: () => first });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: { type: 'doc', content: [paragraph('Initial')] },
    });

    expect(getCollaborationState(editor)?.status).toBe('connecting');
    expect(replaceCollaborationAdapter(editor, () => second)).toBe(true);
    expect(getCollaborationAdapter(editor)).toBe(second);
    expect(first.disconnect).toHaveBeenCalledTimes(1);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.connect).toHaveBeenCalledTimes(1);
    expect(getCollaborationState(editor)?.status).toBe('connected');

    expect(firstContext.applyRemoteDocument({ type: 'doc', content: [paragraph('Stale')] })).toBe(false);
    firstContext.setStatus('error', 'stale provider');
    firstContext.setPresences([{
      clientId: 'stale', user: { id: 'stale', name: 'Stale', color: '#123456' },
    }]);
    expect(editor.state.doc.textContent).toBe('Initial');
    expect(getCollaborationState(editor)).toMatchObject({ status: 'connected', presences: [] });

    expect(secondContext.applyRemoteDocument({ type: 'doc', content: [paragraph('Current')] })).toBe(true);
    expect(insertText(editor, '!')).toBe(true);
    expect(first.onLocalUpdate).not.toHaveBeenCalled();
    expect(second.onLocalUpdate).toHaveBeenCalledTimes(1);

    rejectFirst(new Error('late failure from retired provider'));
    await Promise.resolve();
    await Promise.resolve();
    expect(getCollaborationState(editor)?.status).toBe('connected');
    expect(second.disconnect).not.toHaveBeenCalled();

    editor.destroy();
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.disconnect).toHaveBeenCalledTimes(1);
    expect(second.destroy).toHaveBeenCalledTimes(1);
  });

  it('can replace an intentionally disconnected adapter without connecting it', () => {
    const first: CollaborationAdapter = { connect: vi.fn(), destroy: vi.fn() };
    const second: CollaborationAdapter = { connect: vi.fn(), destroy: vi.fn() };
    const extension = createCollaborationExtension({ autoConnect: false, adapter: () => first });
    const kit = composeExtensions([CoreExtension, extension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });

    expect(replaceCollaborationAdapter(editor, second)).toBe(true);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.connect).not.toHaveBeenCalled();
    expect(connectCollaboration(editor)).toBe(true);
    expect(second.connect).toHaveBeenCalledTimes(1);
    editor.destroy();
  });

  it('starts only the replacement requested from a connecting notification', () => {
    const first = { connect: vi.fn(), disconnect: vi.fn(), destroy: vi.fn(), onLocalSelection: vi.fn() };
    const second = { connect: vi.fn(), disconnect: vi.fn(), onLocalUpdate: vi.fn() };
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({ autoConnect: false, adapter: () => first })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const unsubscribe = editor.subscribe(() => {
      if (getCollaborationState(editor)?.status !== 'connecting') return;
      unsubscribe();
      expect(replaceCollaborationAdapter(editor, second)).toBe(true);
    });

    expect(connectCollaboration(editor)).toBe(true);
    expect(first.connect).not.toHaveBeenCalled();
    expect(first.disconnect).not.toHaveBeenCalled();
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(first.onLocalSelection).not.toHaveBeenCalled();
    expect(second.connect).toHaveBeenCalledOnce();
    expect(getCollaborationState(editor)?.status).toBe('connected');
    expect(insertText(editor, 'Current room edit')).toBe(true);
    expect(second.onLocalUpdate).toHaveBeenCalledOnce();
    editor.destroy();
  });

  it('finishes disconnecting a provider before a host reconnects from the disconnected notification', () => {
    let connected = false;
    const adapter = {
      connect: vi.fn(() => {
        if (connected) throw new Error('Provider was not disconnected');
        connected = true;
      }),
      disconnect: vi.fn(() => { connected = false; }),
    };
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({ adapter: () => adapter })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const unsubscribe = editor.subscribe(() => {
      if (getCollaborationState(editor)?.status !== 'disconnected') return;
      unsubscribe();
      expect(connectCollaboration(editor)).toBe(true);
    });

    expect(disconnectCollaboration(editor)).toBe(true);
    expect(connected).toBe(true);
    expect(adapter.connect).toHaveBeenCalledTimes(2);
    expect(adapter.disconnect).toHaveBeenCalledOnce();
    expect(getCollaborationState(editor)?.status).toBe('connected');
    editor.destroy();
  });

  it('does not send selection to an adapter that retired itself while publishing a local edit', () => {
    const second = { connect: vi.fn(), onLocalSelection: vi.fn() };
    const first = {
      connect: vi.fn(),
      onLocalUpdate: vi.fn(() => { expect(replaceCollaborationAdapter(editor, second)).toBe(true); }),
      onLocalSelection: vi.fn(),
    };
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({ adapter: () => first })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    first.onLocalSelection.mockClear();

    expect(insertText(editor, 'Move to another room')).toBe(true);
    expect(first.onLocalUpdate).toHaveBeenCalledOnce();
    expect(first.onLocalSelection).not.toHaveBeenCalled();
    expect(second.connect).toHaveBeenCalledOnce();
    expect(second.onLocalSelection).toHaveBeenCalledOnce();
    editor.destroy();
  });

  it('keeps a newer room chosen from the replacement notification', () => {
    const first = { connect: vi.fn(), disconnect: vi.fn(), destroy: vi.fn() };
    const intermediate = { connect: vi.fn(), disconnect: vi.fn(), destroy: vi.fn() };
    const latest = { connect: vi.fn(), disconnect: vi.fn(), destroy: vi.fn() };
    const kit = composeExtensions([CoreExtension, createCollaborationExtension({ adapter: () => first })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
    const unsubscribe = editor.subscribe(() => {
      if (getCollaborationState(editor)?.status !== 'disconnected') return;
      unsubscribe();
      expect(first.disconnect).toHaveBeenCalledOnce();
      expect(first.destroy).toHaveBeenCalledOnce();
      expect(replaceCollaborationAdapter(editor, latest, { connect: true })).toBe(true);
    });

    expect(replaceCollaborationAdapter(editor, intermediate)).toBe(true);
    expect(getCollaborationAdapter(editor)).toBe(latest);
    expect(getCollaborationState(editor)?.status).toBe('connected');
    expect(intermediate.connect).not.toHaveBeenCalled();
    expect(intermediate.destroy).toHaveBeenCalledOnce();
    expect(latest.connect).toHaveBeenCalledOnce();
    editor.destroy();
  });
});
