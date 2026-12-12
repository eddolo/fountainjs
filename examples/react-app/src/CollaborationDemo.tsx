import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import {
  COLLABORATION_REMOTE_META, CoreExtension, Selection, canRedoCollaboration, canUndoCollaboration, composeExtensions, createEditor,
  defineExtension, getCollaborationState, replaceCollaborationAdapter, selectText, toggleList, toggleMark, toggleQuote,
  type CollaborationStatus, type EditorState,
} from 'fountainjs-editor';
import { InMemoryCommentsStore, connectComments, createCommentAnchor, createCommentsExtension, disconnectComments, getCommentsState, replaceCommentsAdapter } from 'fountainjs-editor/comments';
import {
  createYjsCollaborationExtension, YjsCollaborationAdapter, type YjsAwareness, type YjsProvider,
} from 'fountainjs-editor/yjs';
import { FountainComposer, useFountain, useFountainState } from 'fountainjs-editor/react';
import { FountainComments } from 'fountainjs-editor/react/comments';
import { createStableNodeIdsExtension } from 'fountainjs-editor/node-ids';
import { createTemplateSlotBindings, TemplateFieldExtension } from 'fountainjs-editor/template-fields';
import { defineStructuredAttribute, insertStructuredAttributeItems, setStructuredAttribute } from 'fountainjs-editor/structured-attributes';
import { downloadDocumentFile } from './math-document-files';

class DemoAwarenessHub {
  readonly states = new Map<number, Record<string, unknown>>();
  readonly clients = new Map<number, DemoAwareness>();
  private paused = false;
  private readonly empty = new Map<number, Record<string, unknown>>();

  visibleStates() { return this.paused ? this.empty : this.states; }

  setPaused(paused: boolean) {
    this.paused = paused;
    this.emit();
  }

  create(clientID: number): DemoAwareness {
    const awareness = new DemoAwareness(this, clientID);
    this.clients.set(clientID, awareness);
    this.states.set(clientID, {});
    return awareness;
  }

  emit(): void { this.clients.forEach((client) => client.emit()); }
}

class DemoAwareness implements YjsAwareness {
  private readonly listeners = new Set<(...args: any[]) => void>();
  constructor(private readonly hub: DemoAwarenessHub, readonly clientID: number) {}
  getLocalState(): Record<string, unknown> | null { return this.hub.states.get(this.clientID) ?? null; }
  getStates(): Map<number, Record<string, unknown>> { return this.hub.visibleStates(); }
  setLocalStateField(field: string, value: unknown): void {
    const next = { ...(this.getLocalState() ?? {}) };
    if (value === null) delete next[field];
    else next[field] = value;
    this.hub.states.set(this.clientID, next);
    this.hub.emit();
  }
  on(_event: 'change' | 'update', listener: (...args: any[]) => void): void { this.listeners.add(listener); }
  off(_event: 'change' | 'update', listener: (...args: any[]) => void): void { this.listeners.delete(listener); }
  emit(): void { this.listeners.forEach((listener) => listener()); }
}

const collaborationSettingsExtension = defineExtension({
  name: 'collaboration-settings-demo',
  nodes: {
    collaboration_settings: {
      group: 'block',
      atom: true,
      attrs: {
        nodeId: { validate: (value) => typeof value === 'string' && value.length > 0 },
        config: { validate: (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value)) },
      },
      toDOM: (node) => {
        const config = node.attrs.config as { title?: string; layout?: { columns?: number; compact?: boolean } };
        return ['aside', { 'data-collaboration-settings': '' },
          ['strong', {}, config.title ?? 'Shared settings'],
          ['span', {}, `${config.layout?.columns ?? 1} columns · ${config.layout?.compact ? 'compact' : 'comfortable'}`],
        ];
      },
    },
  },
});

const collaborationSettingsDefinition = defineStructuredAttribute({
  nodeType: 'collaboration_settings',
  attribute: 'config',
  root: 'object',
});

const collaborationStructuredAttributes = Object.freeze({
  definitions: Object.freeze([collaborationSettingsDefinition]),
});

const collaborationSettingsIds = createStableNodeIdsExtension({
  types: ['collaboration_settings'],
  generateId: () => `settings-${crypto.randomUUID()}`,
});

const collaborationSettingsNode = {
  type: 'collaboration_settings',
  attrs: {
    nodeId: 'shared-launch-settings',
    config: {
      title: 'Shared launch settings',
      layout: { columns: 2, compact: false },
      filters: [{ field: 'status', value: 'open' }],
    },
  },
} as const;

type DemoRoom = 'launch' | 'planning';
const roomName = (room: DemoRoom) => room === 'launch' ? 'Launch' : 'Planning';
const ada = { id: 'ada', name: 'Ada', color: '#6d4aff' };
const grace = { id: 'grace', name: 'Grace', color: '#d23877' };

const sharedPlanningNotes = [
  { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Handoff note' }] },
  { type: 'template_slot', attrs: { key: 'planning_handoff', binding: 'release_note' }, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Deploy after review.' }] },
  ] },
  { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Release summary' }] },
  { type: 'template_slot', attrs: { key: 'planning_summary', binding: 'release_note' }, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Deploy after review.' }] },
  ] },
] as const;
const planningSlots = defineExtension({ name: 'planning-slot-bindings', plugins: [createTemplateSlotBindings()] });

function roomContent(room: DemoRoom) {
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [
        { type: 'text', text: room === 'launch' ? 'Shared launch note' : 'Shared planning agenda' },
      ] },
      { type: 'paragraph', content: [
        { type: 'text', text: room === 'launch'
          ? 'Edit either side. Text, blocks, selections, and undo remain author-aware.'
          : 'Edit either side. Plan the milestones here. Each room keeps its own collaborative document when you switch away.' },
      ] },
      room === 'launch' ? collaborationSettingsNode : {
        ...collaborationSettingsNode,
        attrs: {
          nodeId: 'shared-planning-settings',
          config: { ...collaborationSettingsNode.attrs.config, title: 'Shared planning settings' },
        },
      },
      ...(room === 'planning' ? sharedPlanningNotes : []),
    ],
  } as const;
}

function createSession(room: DemoRoom) {
  const leftDocument = new Y.Doc();
  const rightDocument = new Y.Doc();
  const awareness = new DemoAwarenessHub();
  const content = roomContent(room);
  const seed = composeExtensions([CoreExtension, TemplateFieldExtension, collaborationSettingsExtension, createYjsCollaborationExtension({
    document: leftDocument, user: ada, structuredAttributes: collaborationStructuredAttributes,
  })]);
  const editor = createEditor({ schema: seed.schema, plugins: seed.plugins, content });
  let comments: InMemoryCommentsStore;
  try {
    // This in-memory pair controls both ends of the initial snapshot.
    // Subsequent provider updates and reconnect deltas still use V1.
    Y.applyUpdateV2(rightDocument, Y.encodeStateAsUpdateV2(leftDocument));
    const createdAt = new Date().toISOString();
    // Open a saved thread with the absolute coordinates used by older clients.
    comments = new InMemoryCommentsStore(room === 'launch' ? [{
      id: 'demo-thread-review',
      anchor: { ...createCommentAnchor(editor, 'inline', Selection.range([1, 0], 0, [1, 0], 16)), relativeRange: undefined },
      author: grace,
      createdAt,
      updatedAt: createdAt,
      revision: 1,
      resolved: false,
      archived: false,
      comments: [{
        id: 'demo-comment-grace', author: grace, content: 'Could we make the provider boundary even clearer?', createdAt, reactions: [],
      }],
    }] : []);
  } finally {
    editor.destroy();
  }

  const sendLeft = (update: Uint8Array, origin: unknown) => {
    if (origin !== rightDocument) Y.applyUpdate(rightDocument, update, leftDocument);
  };
  const sendRight = (update: Uint8Array, origin: unknown) => {
    if (origin !== leftDocument) Y.applyUpdate(leftDocument, update, rightDocument);
  };
  let transportStatus: CollaborationStatus = 'disconnected';
  const statusListeners = new Set<Parameters<NonNullable<YjsProvider['on']>>[1]>();
  const reportTransportStatus = (status: CollaborationStatus) => {
    transportStatus = status;
    for (const listener of [...statusListeners]) listener(status);
  };
  const provider: YjsProvider = {
    on(_event, listener) { statusListeners.add(listener); listener(transportStatus); },
    off(_event, listener) { statusListeners.delete(listener); },
  };
  let connected = false;
  const startForwarding = () => {
    if (connected) return;
    connected = true;
    leftDocument.on('update', sendLeft);
    rightDocument.on('update', sendRight);
  };
  const connectTransport = () => {
    startForwarding();
    reportTransportStatus('connected');
  };
  const disconnectTransport = () => {
    if (!connected) return;
    connected = false;
    leftDocument.off('update', sendLeft);
    rightDocument.off('update', sendRight);
    reportTransportStatus('disconnected');
  };
  const resume = () => {
    reportTransportStatus('reconnecting');
    // Keep live forwarding off until both peers have the offline edits and
    // the repairs they depend on. An early repair can otherwise deliver a
    // deletion before the edit that supplies its replacement.
    Y.applyUpdate(rightDocument, Y.encodeStateAsUpdate(leftDocument, Y.encodeStateVector(rightDocument)), leftDocument);
    Y.applyUpdate(leftDocument, Y.encodeStateAsUpdate(rightDocument, Y.encodeStateVector(leftDocument)), rightDocument);
    startForwarding();
    Y.applyUpdate(rightDocument, Y.encodeStateAsUpdate(leftDocument, Y.encodeStateVector(rightDocument)), leftDocument);
    awareness.setPaused(false);
    reportTransportStatus('connected');
  };

  return { leftDocument, rightDocument, awareness, content, settingsId: content.content[2].attrs.nodeId,
    comments, provider, connectTransport, disconnectTransport, resume };
}

function authorOptions(session: ReturnType<typeof createSession>, user: typeof ada | typeof grace) {
  const document = user === ada ? session.leftDocument : session.rightDocument;
  return { document, user, provider: session.provider, awareness: session.awareness.create(document.clientID), structuredAttributes: collaborationStructuredAttributes };
}

export default function CollaborationDemo() {
  const room = useMemo(() => {
    const sessions = { launch: createSession('launch'), planning: createSession('planning') };
    const kit = (author: typeof ada | typeof grace) => composeExtensions([
      CoreExtension,
      TemplateFieldExtension,
      planningSlots,
      collaborationSettingsExtension,
      collaborationSettingsIds,
      createYjsCollaborationExtension(authorOptions(sessions.launch, author)),
      createCommentsExtension({ adapter: () => sessions.launch.comments.createAdapter(), user: { id: author.id, name: author.name } }),
    ]);
    return { sessions, leftKit: kit(ada), rightKit: kit(grace) };
  }, []);
  const [activeRoom, setActiveRoom] = useState<DemoRoom>('launch');
  const nextRoom = activeRoom === 'launch' ? 'planning' : 'launch';
  const [paused, setPaused] = useState(false);
  const reviewPositions = useRef<Partial<Record<DemoRoom, Pick<EditorState, 'doc' | 'selection'>>>>({});
  const [roomPreparationError, setRoomPreparationError] = useState<string>();
  const [incompleteSwitch, setIncompleteSwitch] = useState<{ room: DemoRoom; ada: boolean; grace: boolean }>();
  const left = useFountain({ schema: room.leftKit.schema, plugins: room.leftKit.plugins, content: room.sessions.launch.content });
  const right = useFountain({ schema: room.rightKit.schema, plugins: room.rightKit.plugins, content: room.sessions.launch.content });
  const leftState = useFountainState(left);
  const rightState = useFountainState(right);
  const leftCollaboration = getCollaborationState(left);
  const rightCollaboration = getCollaborationState(right);
  const needsRecovery = Boolean(incompleteSwitch) || leftCollaboration?.status === 'error' || rightCollaboration?.status === 'error';
  const canChangeRoom = !paused && !needsRecovery && leftCollaboration?.status === 'connected' && rightCollaboration?.status === 'connected';

  useEffect(() => {
    room.sessions.launch.connectTransport();
    room.sessions.planning.connectTransport();
    return () => {
      room.sessions.launch.disconnectTransport();
      room.sessions.planning.disconnectTransport();
    };
  }, [room]);

  useEffect(() => {
    if (needsRecovery) {
      disconnectComments(left);
      disconnectComments(right);
    }
  }, [left, right, needsRecovery]);

  const switchRoom = () => {
    if (!canChangeRoom) return;
    const session = room.sessions[nextRoom];
    let adaAdapter: YjsCollaborationAdapter | undefined;
    let graceAdapter: YjsCollaborationAdapter;
    try {
      adaAdapter = new YjsCollaborationAdapter(authorOptions(session, ada));
      graceAdapter = new YjsCollaborationAdapter(authorOptions(session, grace));
    } catch (error) {
      adaAdapter?.destroy();
      setRoomPreparationError(error instanceof Error ? error.message : String(error));
      return;
    }
    setRoomPreparationError(undefined);
    reviewPositions.current[activeRoom] = { doc: left.state.doc, selection: left.state.selection };
    replaceCommentsAdapter(left, session.comments.createAdapter(), { connect: false });
    replaceCommentsAdapter(right, session.comments.createAdapter(), { connect: false });
    const leftOpened = replaceCollaborationAdapter(left, adaAdapter);
    const rightOpened = replaceCollaborationAdapter(right, graceAdapter);
    const adaConnected = leftOpened && getCollaborationState(left)?.status === 'connected';
    const graceConnected = rightOpened && getCollaborationState(right)?.status === 'connected';
    if (!adaConnected || !graceConnected) {
      setIncompleteSwitch({ room: nextRoom, ada: adaConnected, grace: graceConnected });
      return;
    }
    connectComments(left);
    connectComments(right);
    const review = reviewPositions.current[nextRoom];
    if (review?.doc.eq(left.state.doc)) {
      // Apply the saved room position without taking focus from the switch button.
      left.dispatch(left.state.createTransaction().setSelection(review.selection)
        .setMeta(COLLABORATION_REMOTE_META, true).setMeta('addToHistory', false));
    }
    setActiveRoom(nextRoom);
  };

  const toggleSync = () => {
    if (needsRecovery) return;
    const session = room.sessions[activeRoom];
    if (paused) session.resume();
    else {
      session.disconnectTransport();
      session.awareness.setPaused(true);
    }
    setPaused(!paused);
  };

  const [selectionReady, setSelectionReady] = useState(false);
  useEffect(() => {
    selectText(right, [1, 0], 0, 16);
    setSelectionReady(true);
  }, [right]);

  const leftComments = getCommentsState(left);
  const rightComments = getCommentsState(right);
  const originalSettingsId = room.sessions[activeRoom].settingsId;
  const leftSettingsPath = leftState?.doc.content.findIndex((node) => node.attrs.nodeId === originalSettingsId) ?? -1;
  const rightSettingsPath = rightState?.doc.content.findIndex((node) => node.attrs.nodeId === originalSettingsId) ?? -1;
  const leftSettings = leftSettingsPath >= 0
    ? leftState?.doc.child(leftSettingsPath).attrs.config as { layout?: { columns?: number; compact?: boolean }; filters?: unknown[] }
    : undefined;
  const rightSettings = rightSettingsPath >= 0
    ? rightState?.doc.child(rightSettingsPath).attrs.config as { layout?: { columns?: number; compact?: boolean }; filters?: unknown[] }
    : undefined;
  return (
    <section className="collaboration-demo" id="collaboration">
      <div className="collaboration-demo__intro">
        <div><span>REAL-TIME COLLABORATION</span><h2>Two editors. <span className="keep-together">One convergent</span> document.</h2></div>
        <div>
          <p>This preview uses the default Yjs adapter with two in-memory peers. Each room has its own document. Type or select on either side and watch the other follow.</p>
          <p><strong>No FountainJS server or account is required.</strong> Transport, authentication, room access, and persistence stay replaceable.</p>
        </div>
      </div>
      <div className="collaboration-demo__note">
        {needsRecovery ? <strong>Draft recovery</strong> : <span><b>Try it:</b> edit both documents, select a phrase to reveal the peer cursor, then use each author’s undo.</span>}
        <span className="collaboration-demo__room">
          <strong>{incompleteSwitch ? 'Room switch incomplete' : `Room: ${roomName(activeRoom)}`}</strong>
          <button onClick={switchRoom} disabled={!canChangeRoom}>Switch both editors to {roomName(nextRoom)} room</button>
          <button onClick={toggleSync} disabled={needsRecovery}>{paused ? 'Resume document sync' : 'Pause document sync'}</button>
        </span>
        {roomPreparationError !== undefined && !needsRecovery && <div className="collaboration-demo__recovery" role="alert">
          <strong>Could not prepare the {roomName(nextRoom)} room. Both editors are still in {roomName(activeRoom)}.</strong>
          <p>{roomPreparationError}</p>
        </div>}
        {needsRecovery ? <div className="collaboration-demo__recovery">
          <div role="alert">
            <strong>{incompleteSwitch ? 'The editors did not both reach the requested room.' : 'A change could not be shared.'}</strong>
            {incompleteSwitch && <p>Ada: {incompleteSwitch.ada ? `${roomName(incompleteSwitch.room)} room` : 'unverified copy'}. Grace: {incompleteSwitch.grace ? `${roomName(incompleteSwitch.room)} room` : 'unverified copy'}.</p>}
            {leftCollaboration?.error && <p>Ada: {leftCollaboration.error.message}</p>}
            {rightCollaboration?.error && <p>Grace: {rightCollaboration.error.message}</p>}
          </div>
          <p>Download the editor copies you want to keep before reloading this demo.</p>
          <button onClick={() => downloadDocumentFile(document, 'fountain-ada-draft.json', JSON.stringify(left.getJSON(), null, 2), 'application/json')}>Download Ada’s copy</button>
          <button onClick={() => downloadDocumentFile(document, 'fountain-grace-draft.json', JSON.stringify(right.getJSON(), null, 2), 'application/json')}>Download Grace’s copy</button>
        </div> : <small aria-live="polite">{paused
          ? 'Document sync and peer cursors are paused. You can edit either copy. Resume to merge before switching rooms.'
          : activeRoom === 'planning'
            ? 'The handoff note and release summary share one answer. Pause sync and edit either copy on each side, then resume.'
            : 'Try an offline merge. Pause sync, type inside a paragraph as Ada, then format or split the same paragraph as Grace. Resume to see both changes.'}</small>}
      </div>
      <div className="collaboration-demo__editors">
        <article data-collaboration-editor="ada">
          <header><span><i style={{ background: '#6d4aff' }} />Ada</span>
            <code data-status={leftCollaboration?.status}>{leftCollaboration?.status === 'error' ? 'local draft' : leftCollaboration?.status ?? 'connecting'}</code>
          </header>
          <FountainComposer editor={left} showToolbar={false} ariaLabel="Ada collaborative editor" placeholder="Ada writes here…" />
          <div className="collaboration-demo__editor-footer collaboration-demo__formatting" role="group" aria-label="Ada formatting">
            <button aria-label="Toggle quote for Ada" onMouseDown={(event) => event.preventDefault()} onClick={() => toggleQuote(left)}>Toggle quote</button>
          </div>
          <div className="collaboration-demo__editor-footer">
            <span>{leftState?.doc.textContent.length ?? 0} characters · {leftCollaboration?.presences.length ?? 0} peer · {leftComments?.threads.length ?? 0} threads</span>
            <div><button disabled={!canUndoCollaboration(left)} onClick={() => room.leftKit.commands.undoCollaboration?.(left)}>Undo Ada</button><button disabled={!canRedoCollaboration(left)} onClick={() => room.leftKit.commands.redoCollaboration?.(left)}>Redo</button></div>
          </div>
        </article>
        <article data-collaboration-editor="grace">
          <header><span><i style={{ background: '#d23877' }} />Grace</span>
            <code data-status={rightCollaboration?.status}>{rightCollaboration?.status === 'error' ? 'local draft' : rightCollaboration?.status ?? 'connecting'}</code>
          </header>
          {selectionReady && <FountainComposer editor={right} showToolbar={false} ariaLabel="Grace collaborative editor" placeholder="Grace writes here…" />}
          <div className="collaboration-demo__editor-footer collaboration-demo__formatting" role="group" aria-label="Grace formatting">
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => toggleQuote(right)}>Toggle quote</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => toggleList(right, 'bullet')}>Toggle bullet list</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => toggleList(right, 'ordered')}>Toggle numbered list</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => toggleList(right, 'task')}>Toggle task list</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => toggleMark(right, 'strong')}>Toggle bold</button>
          </div>
          <div className="collaboration-demo__editor-footer">
            <span>{rightState?.doc.textContent.length ?? 0} characters · {rightCollaboration?.presences.length ?? 0} peer · {rightComments?.threads.length ?? 0} threads</span>
            <div><button disabled={!canUndoCollaboration(right)} onClick={() => room.rightKit.commands.undoCollaboration?.(right)}>Undo Grace</button><button disabled={!canRedoCollaboration(right)} onClick={() => room.rightKit.commands.redoCollaboration?.(right)}>Redo</button></div>
          </div>
        </article>
      </div>
      {!needsRecovery && <div className="collaboration-demo__structured" role="region" aria-label="Granular collaborative settings">
        <div>
          <span>NESTED CRDT ATTRIBUTES</span>
          <h3>Change separate fields. Keep both changes.</h3>
          <p>These controls edit the original settings card for this room. Its <code>config</code> attribute is mirrored into nested Y.Map and Y.Array values, so peers can edit different settings at the same time.</p>
        </div>
        <article>
          <strong>Ada’s controls</strong>
          <span>{leftSettings ? `${leftSettings.layout?.columns ?? 0} columns · ${leftSettings.filters?.length ?? 0} filters` : 'Original settings card was removed'}</span>
          <div>
            <button disabled={!leftSettings} onClick={() => leftSettingsPath >= 0 && setStructuredAttribute(left, [leftSettingsPath], collaborationSettingsDefinition, ['layout', 'columns'], Math.min(6, (leftSettings?.layout?.columns ?? 1) + 1))}>Add a column</button>
            <button disabled={!leftSettings} onClick={() => leftSettingsPath >= 0 && insertStructuredAttributeItems(left, [leftSettingsPath], collaborationSettingsDefinition, ['filters'], leftSettings?.filters?.length ?? 0, [{ field: 'owner', value: 'ada' }])}>Add owner filter</button>
          </div>
        </article>
        <article>
          <strong>Grace’s controls</strong>
          <span>{rightSettings ? `${rightSettings.layout?.compact ? 'Compact' : 'Comfortable'} · ${rightSettings.filters?.length ?? 0} filters` : 'Original settings card was removed'}</span>
          <div>
            <button disabled={!rightSettings} onClick={() => rightSettingsPath >= 0 && setStructuredAttribute(right, [rightSettingsPath], collaborationSettingsDefinition, ['layout', 'compact'], !rightSettings?.layout?.compact)}>Toggle density</button>
            <button disabled={!rightSettings} onClick={() => rightSettingsPath >= 0 && insertStructuredAttributeItems(right, [rightSettingsPath], collaborationSettingsDefinition, ['filters'], rightSettings?.filters?.length ?? 0, [{ field: 'priority', value: 'high' }])}>Add priority filter</button>
          </div>
        </article>
      </div>}
      <div className="collaboration-demo__comments" hidden={needsRecovery}>
        <div>
          <span>THREADED COMMENTS</span>
          <h3>Discussion is portable too.</h3>
          <p>The document, comment store, and interface are separate modules. Each room shares its threads between both editors; select content to add an inline or block thread, reply, react, resolve, archive, or reattach an orphan.</p>
          <p>The included in-memory adapter powers this page. Production apps replace it with REST, a database, a CRDT, or another authenticated store—and enforce permissions there.</p>
        </div>
        {(['launch', 'planning'] as const).map(name => (
          <FountainComments
            key={name}
            editor={!needsRecovery && activeRoom === name ? left : null}
            title="Shared review"
            onError={(error) => console.error(error)}
          />
        ))}
      </div>
      <div className="collaboration-demo__boundary">
        <code>fountainjs-editor/yjs</code>
        <span>CRDT document + nested attributes + relative positions + local-origin undo</span>
        <code>fountainjs-editor/comments</code>
        <span>Mapped anchors + storage operations + permissions</span>
        <span>Your provider</span>
        <span>Your auth and storage</span>
      </div>
    </section>
  );
}
