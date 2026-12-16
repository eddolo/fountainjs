import {
  CellSelection,
  DecorationSet,
  GapSelection,
  NodeSelection,
  RangeSelection,
  Selection,
  resolveDocumentPoint,
  selectionAtPosition,
  textPointToPosition,
  nodeRangeAtPath,
  setBlockType,
  toggleMark,
  type AnySelection,
  type Decoration,
  type Editor,
  type EditorState,
  type Node,
  type NodeViewLike,
  type Transaction,
} from '../core';
import { isCompositionKey } from '../core/composition-key';
import { isInlineImageLoadingMutation } from './inline-image-loading';
import {
  createCommandManager,
  type CommandChecks,
  type CommandManager,
  type CommandRegistry,
} from '../extensions/command-manager';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';
import { matchesContentExpression } from '../core/schema/content-expression';
import {
  reconcileDocument,
  renderDocument,
  renderNode,
  renderVirtualDocument,
  type MountedDocumentNode,
  type MountedNodeView,
} from './dom-renderer';
import { hasContextualDOM, inlineReplacements, isolatedReplacement } from './dom-reuse';
import { refreshSharedDirectionDOM } from './shared-direction';
import { refreshParagraphSpacingDOM } from './paragraph-spacing';
import { InputManager } from './input';
import { BlockHandleManager, type BlockHandleOptions } from './block-handles';
import { DropCursorManager, type DropCursorOptions } from './drop-cursor';
import { WidgetOverlayLayer } from './widget-overlays';
import type { AssetUploadHandler, FileInputHandler, ImageUploadHandler } from './media';
import type { ExternalPasteOptions } from './paste';
import { SelectionHandler } from './selection-handler';
import { registerTableDirectionRoot } from './table-direction';
import {
  VirtualBlockLayout,
  type VirtualBlockLayoutOptions,
  type VirtualBlockPlan,
  type VirtualBlockRange,
} from './virtual-layout';

export interface EditorViewVirtualizationOptions extends VirtualBlockLayoutOptions {
  /** Do not virtualize documents below this top-level block count. Defaults to 250. */
  minimumBlockCount?: number;
  /** Scroll viewport that owns this editor. Defaults to the editor window. */
  scrollContainer?: HTMLElement | Window;
}

export interface EditorViewOptions {
  /** Per-view labels for the built-in table resize handles. */
  tableLabels?: {
    resizeColumn?: string;
    resizeTable?: string;
    pixels?: (width: number) => string;
  };
  /** Presentation only. Assign view.imageLabels to switch languages in place. */
  imageLabels?: {
    caption?: string;
    placeholder?: string;
    error?: string;
    retry?: string;
    left?: string;
    right?: string;
    bottom?: string;
    resetHeight?: string;
    auto?: (axis: 'width' | 'height') => string;
    fitted?: (displayed: number, authored: string) => string;
  };
  ariaLabel?: string;
  className?: string;
  placeholder?: string;
  attributes?: Record<string, string>;
  imageUpload?: ImageUploadHandler;
  assetUpload?: AssetUploadHandler;
  /** Uses native paste/drop selection handling with host-owned upload/insertion. */
  handleFiles?: FileInputHandler;
  maxInlineImageBytes?: number;
  /** Enables framework-neutral drag, keyboard, and touch block controls. */
  blockHandles?: boolean | BlockHandleOptions;
  /** Native drag feedback. Enabled by default; pass false to replace or remove it. */
  dropCursor?: boolean | DropCursorOptions;
  /** Opt-in viewport rendering for very large documents. */
  virtualization?: boolean | EditorViewVirtualizationOptions;
  onError?: (error: unknown) => void;
  /** Source-aware Word, Docs, spreadsheet, MathML, and generic HTML paste policy. */
  paste?: ExternalPasteOptions;
}

export type EditorFocusPosition = 'current' | 'start' | 'end';

type ViewFocusCommands = {
  focus: (editor: Editor, position?: EditorFocusPosition) => boolean;
};

export type ViewCommandRegistry<Commands extends CommandRegistry> = Omit<Commands, 'focus'> & ViewFocusCommands;

const EDITABLE_PAGE_STYLE_PREFIX = '--fountain-editable-page-';
const dirtyDOMPaths = new WeakSet<HTMLElement>();

function affectsDOMPaths(record: MutationRecord): boolean {
  return record.type === 'childList' || record.type === 'characterData' || record.attributeName === 'data-fountain-path'
    || record.attributeName === 'data-fountain-text-path';
}

function hasNodeView(node: Node): boolean {
  return !!node.type.spec.nodeView || node.content.some(hasNodeView);
}

function styleWithoutEditablePageProperties(ownerDocument: Document, value: string | null): string {
  const probe = ownerDocument.createElement('span');
  if (value) probe.setAttribute('style', value);
  return [...probe.style]
    .filter((property) => !property.startsWith(EDITABLE_PAGE_STYLE_PREFIX))
    .sort()
    .map((property) => (
      `${property}:${probe.style.getPropertyValue(property)}!${probe.style.getPropertyPriority(property)}`
    ))
    .join(';');
}

function isEditablePageStyleMutation(mutation: MutationRecord): boolean {
  if (mutation.type !== 'attributes' || mutation.attributeName !== 'style') return false;
  const target = mutation.target;
  if (!(target instanceof HTMLElement)) return false;
  const current = target.getAttribute('style');
  if (![mutation.oldValue, current].some((value) => value?.includes(EDITABLE_PAGE_STYLE_PREFIX))) return false;
  return styleWithoutEditablePageProperties(target.ownerDocument, mutation.oldValue)
    === styleWithoutEditablePageProperties(target.ownerDocument, current);
}

function isOverlay(d: Decoration) {
  return d.type === 'widget' && d.spec.overlay;
}

function contentSet(doc: Node, set: DecorationSet): DecorationSet {
  return set.decorations.some(isOverlay)
    ? DecorationSet.create(doc, set.decorations.filter(d => !isOverlay(d)))
    : set;
}

export class EditorView {
  #tableLabels: EditorViewOptions['tableLabels'];
  get tableLabels() { return this.#tableLabels; }
  set tableLabels(labels: EditorViewOptions['tableLabels']) {
    if (labels === this.#tableLabels) return;
    this.#tableLabels = labels;
    for (const { nodeView } of this.nodeViews) {
      (nodeView as { refreshTableLabels?(): void }).refreshTableLabels?.();
    }
  }
  #imageLabels: EditorViewOptions['imageLabels'];
  get imageLabels() { return this.#imageLabels; }
  set imageLabels(labels: EditorViewOptions['imageLabels']) {
    if (labels === this.#imageLabels) return;
    this.#imageLabels = labels;
    for (const { node, nodeView } of this.nodeViews) {
      if (node.type.name === 'image_super') (nodeView as { refreshImageLabels?(): void }).refreshImageLabels?.();
    }
  }
  readonly dom: HTMLDivElement;
  private readonly selections: SelectionHandler;
  private readonly input: InputManager;
  private deferredCompositionSelection?: AnySelection;
  private readonly blockHandles?: BlockHandleManager;
  private readonly dropCursor?: DropCursorManager;
  private overlayWidgets?: WidgetOverlayLayer;
  private renderedDecorations = DecorationSet.empty;
  private renderedDocument?: Node;
  private readonly unsubscribe: () => void;
  private readonly unregisterTableDirectionRoot: () => void;
  private nodeViews: MountedNodeView[] = [];
  private readonly nodeViewDocuments = new WeakMap<NodeViewLike, Node>();
  private readonly onError: (error: unknown) => void;
  private documentNodes: MountedDocumentNode[] = [];
  private selectedNodeView?: NodeViewLike;
  private mutationObserver?: MutationObserver;
  private decorations = DecorationSet.empty;
  private destroyed = false;
  private domProjections?: Set<() => void>;
  private selectionSyncVersion = 0;
  private editableValue: boolean;
  private readonly managesReadonlyAttribute: boolean;
  private readonly virtualLayout?: VirtualBlockLayout;
  private readonly virtualMinimumBlockCount: number = 250;
  private readonly virtualScrollTarget?: HTMLElement | Window;
  private virtualPlanKey?: string;
  private virtualForcedRange?: VirtualBlockRange;
  private virtualEdgeReveal?: () => void;
  private virtualizationSuspended = false;
  private virtualRenderFrame?: number;
  private virtualMeasureFrame?: number;
  private virtualRestoreTimer?: number;
  private virtualPrintResume = false;
  private virtualResizeObserver?: ResizeObserver;
  private readonly virtualHostPointers = new Set<number>();

  constructor(public readonly mount: HTMLElement, public readonly editor: Editor, options: EditorViewOptions = {}) {
    this.#tableLabels = options.tableLabels;
    this.#imageLabels = options.imageLabels;
    this.onError = options.onError ?? ((error) => console.error(error));
    this.editableValue = editor.editable;
    this.managesReadonlyAttribute = !Object.prototype.hasOwnProperty.call(options.attributes ?? {}, 'aria-readonly');
    this.dom = document.createElement('div');
    this.dom.className = ['fountain-editor', options.className].filter(Boolean).join(' ');
    this.dom.contentEditable = editor.editable ? 'true' : 'false';
    this.dom.tabIndex = 0;
    this.dom.setAttribute('role', 'textbox');
    this.dom.setAttribute('aria-multiline', 'true');
    this.dom.setAttribute('aria-label', options.ariaLabel ?? 'Rich text editor');
    this.dom.setAttribute('spellcheck', 'true');
    if (options.placeholder) this.dom.dataset.placeholder = options.placeholder;
    Object.entries(options.attributes ?? {}).forEach(([name, value]) => {
      if (!/^on/i.test(name)) this.dom.setAttribute(name, value);
    });
    if (!editor.editable && this.dom.contentEditable === 'false'
      && this.dom.getAttribute('role') === 'textbox' && !this.dom.hasAttribute('aria-readonly')) {
      this.dom.setAttribute('aria-readonly', 'true');
    }
    if (options.virtualization) {
      const virtualization = options.virtualization === true ? {} : options.virtualization;
      const minimum = virtualization.minimumBlockCount ?? 250;
      if (!Number.isSafeInteger(minimum) || minimum < 0) {
        throw new RangeError('virtualization.minimumBlockCount must be a non-negative integer.');
      }
      this.virtualMinimumBlockCount = minimum;
      this.virtualScrollTarget = virtualization.scrollContainer ?? this.dom.ownerDocument.defaultView ?? undefined;
      this.virtualLayout = new VirtualBlockLayout(virtualization);
    }
    mount.appendChild(this.dom);
    this.blockHandles = options.blockHandles
      ? new BlockHandleManager(mount, this.dom, editor, options.blockHandles === true ? {} : options.blockHandles)
      : undefined;
    this.dropCursor = options.dropCursor === false
      ? undefined
      : new DropCursorManager(mount, this.dom, options.dropCursor === true || options.dropCursor === undefined ? {} : options.dropCursor);
    this.decorations = this.collectDecorations(editor.state);
    this.render(editor.state.doc, this.decorations);
    this.selections = new SelectionHandler(editor, this.dom, this.shouldStopNodeViewEvent,
      () => !this.input?.composing && this.renderedDocument === editor.state.doc);
    this.input = new InputManager(editor, this.dom, this.selections, {
      imageUpload: options.imageUpload,
      assetUpload: options.assetUpload,
      handleFiles: options.handleFiles,
      maxInlineImageBytes: options.maxInlineImageBytes,
      onError: options.onError,
      shouldStopEvent: this.shouldStopNodeViewEvent,
      restoreCompositionDOM: this.restoreCompositionDOM,
      blockHandles: this.blockHandles,
      dropCursor: this.dropCursor,
      prepareClipboard: this.prepareVirtualClipboard,
      paste: options.paste,
    });
    this.dom.addEventListener('keydown', this.onDocumentBoundaryKeyDown);
    if (typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver(this.onMutations);
      this.observeMutations();
    }
    this.unsubscribe = editor.subscribe(this.onStateChange);
    this.startVirtualization();
    this.syncNodeViewSelection(editor.state.selection);
    this.unregisterTableDirectionRoot = registerTableDirectionRoot(editor, this.dom);
    queueMicrotask(() => this.selections.sync(editor.state.selection, false));
  }

  focus(position: EditorFocusPosition = 'current'): void {
    if (this.destroyed) return;
    this.moveSelection(position);
    this.dom.focus();
    this.selections.sync(this.editor.state.selection);
  }

  /** Reveal the current selection without changing document state. */
  scrollSelectionIntoView(): void {
    if (!this.destroyed) this.revealCaret(true);
  }

  /** Project view-owned labels or controls after reconciliation, outside input observation. */
  addDOMProjection(project: () => void): () => void {
    if (this.destroyed) return () => {};
    const projections = this.domProjections ??= new Set();
    projections.add(project);
    if (this.mutationObserver?.takeRecords().some(affectsDOMPaths)) dirtyDOMPaths.add(this.dom);
    this.pauseMutationObserver(() => {
      try { project(); }
      catch (error) { this.onError(error); }
    });
    return () => { projections.delete(project); };
  }

  /** True while the view is currently rendering a reduced viewport window. */
  get virtualized(): boolean { return this.dom.dataset.fountainVirtualized === 'true'; }

  /**
   * Temporarily mount the complete document for accessibility, capture, or a
   * host-owned operation. Calling this does not change editor state.
   */
  setVirtualizationSuspended(suspended: boolean): void {
    if (!this.virtualLayout || this.virtualizationSuspended === suspended) return;
    this.virtualizationSuspended = suspended;
    this.render(this.editor.state.doc, this.decorations);
    this.syncNodeViewSelection(this.editor.state.selection);
    queueMicrotask(() => this.selections.sync(this.editor.state.selection, this.selections.ownsDOMSelection()));
  }

  /** Adds a view-aware `focus()` command to any framework-neutral registry. */
  commandManager<Commands extends CommandRegistry>(commands: Commands): CommandManager<ViewCommandRegistry<Commands>> {
    if (Object.prototype.hasOwnProperty.call(commands, 'focus')) {
      throw new Error('EditorView reserves the focus command name.');
    }
    const focus = (editor: Editor, position: EditorFocusPosition = 'current'): boolean => {
      if (this.destroyed || editor !== this.editor) return false;
      this.focus(position);
      return true;
    };
    const checkFocus = (editor: Editor, position: EditorFocusPosition = 'current'): boolean => {
      if (this.destroyed || editor !== this.editor) return false;
      this.moveSelection(position);
      return true;
    };
    const viewCommands = { ...commands, focus } as ViewCommandRegistry<Commands>;
    const checks = { focus: checkFocus } as CommandChecks<ViewCommandRegistry<Commands>>;
    return createCommandManager(this.editor, viewCommands, { checks });
  }

  execCommand(command: string, value?: string): boolean {
    if (command === 'bold') return toggleMark(this.editor, 'strong');
    if (command === 'italic') return toggleMark(this.editor, 'em');
    if (command === 'underline') return toggleMark(this.editor, 'underline');
    if (command === 'formatBlock' && value) return setBlockType(this.editor, value.replace(/[<>]/g, '').toLowerCase());
    return false;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.domProjections?.clear();
    this.mutationObserver?.disconnect();
    this.stopVirtualization();
    this.unsubscribe();
    this.unregisterTableDirectionRoot();
    this.input.destroy();
    this.dom.removeEventListener('keydown', this.onDocumentBoundaryKeyDown);
    this.selections.destroy();
    this.blockHandles?.destroy();
    this.dropCursor?.destroy();
    this.overlayWidgets?.destroy();
    this.destroyNodeViews();
    this.dom.remove();
  }

  private onStateChange = (state: EditorState, transaction: import('../core').Transaction): void => {
    if (this.destroyed) return;
    const modeChanged = this.editableValue !== this.editor.editable;
    if (modeChanged) {
      this.editableValue = this.editor.editable;
      this.input.cancelComposition();
      this.dom.contentEditable = this.editableValue ? 'true' : 'false';
      if (this.managesReadonlyAttribute && this.dom.getAttribute('role') === 'textbox') {
        if (this.editableValue) this.dom.removeAttribute('aria-readonly');
        else this.dom.setAttribute('aria-readonly', 'true');
      }
    }
    const remote = transaction.getMeta('fountain$collaborationRemote') === true;
    this.input.mapComposition(transaction);
    this.selections.mapTransactionSelection(transaction);
    const decorations = this.collectDecorations(state);
    const renderContent = this.deferredCompositionSelection || modeChanged || transaction.docChanged || (transaction.selectionSet && Boolean(this.virtualLayout))
      || !contentSet(state.doc, decorations).eq(this.renderedDecorations);
    if (this.input.composing && (renderContent || transaction.selectionSet)) {
      // Selection and presence can redraw marked text even without a document change.
      this.deferredCompositionSelection ??= transaction.originalSelection;
      return;
    }
    this.deferredCompositionSelection = undefined;
    const revealLocalCaret = transaction.docChanged
      && (transaction.selectionSet || this.virtualized && state.doc.childCount < transaction.originalDoc.childCount)
      && !remote;
    // Reading native endpoints can synchronously lay out an entire newly
    // mounted document. Consume one-shot intent even on passive updates,
    // but only probe the range when ownership still needs deciding.
    const syncSelection = renderContent || transaction.selectionSet;
    const ownsDOMSelection = this.selections.consumeDOMSyncRequest()
      || (syncSelection && ((transaction.selectionSet && !remote)
        || this.dom === this.dom.ownerDocument.activeElement || this.selections.ownsDOMSelection()));
    // Claim this reconciliation before NodeView/render hooks can dispatch a
    // newer transaction synchronously.
    const syncVersion = syncSelection ? ++this.selectionSyncVersion : this.selectionSyncVersion;
    const DOMMatchesDocument = this.renderedDocument === state.doc;
    const restoreNativeSelection = DOMMatchesDocument && !transaction.docChanged
      && (transaction.getMeta('fountain$selectionFromDOM') === true || renderContent && !transaction.selectionSet);
    if (renderContent && DOMMatchesDocument && !transaction.docChanged && !transaction.selectionSet
      && !this.input.composing && this.selections.ownsDOMSelection()) {
      // A decoration update can arrive between native arrow movement and
      // selectionchange. Capture that movement before replacing its DOM.
      this.selections.capture();
      if (this.editor.state !== state) return;
    }
    if (renderContent) {
      this.render(state.doc, decorations, transaction, !modeChanged, false, modeChanged ? this.editableValue : undefined);
    } else {
      // Appended steps can restore identical content in a new document
      // instance. Keep native caret capture enabled only for a current DOM.
      if (this.renderedDocument === transaction.originalDoc) this.renderedDocument = state.doc;
      this.syncOverlayWidgets(state.doc, decorations);
    }
    this.decorations = decorations;
    this.syncNodeViewSelection(state.selection);
    this.blockHandles?.syncSelection(state.selection);
    // Presence/status and overlay-only updates do not own the user's caret.
    // Native navigation may already have moved ahead of the model snapshot.
    if (!syncSelection) return;
    if (syncVersion !== this.selectionSyncVersion || this.editor.state.doc !== state.doc
      || !this.editor.state.selection.eq(state.selection)) return;
    const active = this.dom.ownerDocument.activeElement;
    const externalControlFocused = active && active !== this.dom.ownerDocument.body
      && active !== this.dom.ownerDocument.documentElement && !this.dom.contains(active);
    if (restoreNativeSelection) {
      // Captured native endpoints (or endpoints replaced by decorations) must
      // settle before keydown defaults advance them. A later microtask would
      // overwrite that native movement. sync preserves equivalent DOM ranges.
      if (externalControlFocused) this.selections.preservePendingModelSyncForFocus();
      this.selections.sync(state.selection, ownsDOMSelection);
      return;
    }
    this.selections.requestModelSync(Boolean(transaction.selectionSet && externalControlFocused && !remote));
    queueMicrotask(() => {
      // Metadata may supersede the state object without changing the required
      // landing. A newer document or selection still cancels this snapshot.
      if (!this.destroyed && syncVersion === this.selectionSyncVersion
        && this.editor.state.doc === state.doc && this.editor.state.selection.eq(state.selection)) {
        const focused = this.dom.ownerDocument.activeElement;
        const movedToControl = focused !== active && focused && focused !== this.dom.ownerDocument.body
          && focused !== this.dom.ownerDocument.documentElement && !this.dom.contains(focused);
        if (movedToControl) this.selections.requestModelSync(true);
        this.selections.sync(state.selection, ownsDOMSelection && !movedToControl);
        if (revealLocalCaret && ownsDOMSelection && state.selection.isCollapsed && !this.input.composing
          && this.editor.editable && this.dom.ownerDocument.activeElement === this.dom) this.revealCaret();
      }
    });
  };

  private revealCaret(includeRange = false): void {
    const selection = this.editor.state.selection;
    if (selection instanceof NodeSelection) {
      this.dom.querySelector<HTMLElement>(`[data-fountain-path="${selection.nodePath.join('.')}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    const native = this.dom.ownerDocument.getSelection(), ownerWindow = this.dom.ownerDocument.defaultView;
    if (!native?.rangeCount || !native.focusNode || !this.dom.contains(native.focusNode) || !ownerWindow) return;
    // Explicit navigation may select a passage. Automatic typing scroll must
    // never move the viewport during a drag or a selection outside the editor.
    if (!native.isCollapsed && (!includeRange || !this.dom.contains(native.anchorNode))) return;
    const element = native.focusNode.nodeType === 1 ? native.focusNode as HTMLElement : native.focusNode.parentElement;
    if (!element) return;
    const range = native.getRangeAt(0);
    const measure = () => {
      const caret = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : undefined;
      return caret?.height ? caret : element.getBoundingClientRect();
    };
    const inset = (value: string, size: number) => (Number.parseFloat(value) || 0) * (value.endsWith('%') ? size / 100 : 1);
    const distance = (start: number, end: number, low: number, high: number) => start < low ? start - low : end > high ? end - high : 0;
    // Move the caret, rather than centering its entire (possibly very long)
    // text block. Inner scrollers settle before measuring outer viewports.
    for (let parent: HTMLElement | null = element; parent && parent !== this.dom.ownerDocument.documentElement; parent = parent.parentElement) {
      const style = ownerWindow.getComputedStyle(parent);
      const vertical = /^(auto|scroll|hidden|overlay)$/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight;
      const horizontal = /^(auto|scroll|hidden|overlay)$/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth;
      if (!vertical && !horizontal) continue;
      const rect = parent.getBoundingClientRect(), caret = measure();
      const top = rect.top + parent.clientTop, left = rect.left + parent.clientLeft;
      const y = vertical
        ? distance(caret.top, caret.bottom, top + inset(style.scrollPaddingTop, parent.clientHeight), top + parent.clientHeight - inset(style.scrollPaddingBottom, parent.clientHeight)) : 0;
      const x = horizontal
        ? distance(caret.left, caret.right, left + inset(style.scrollPaddingLeft, parent.clientWidth), left + parent.clientWidth - inset(style.scrollPaddingRight, parent.clientWidth)) : 0;
      if (x || y) parent.scrollBy?.({ top: y, left: x, behavior: 'instant' });
    }
    const viewport = ownerWindow.visualViewport, style = ownerWindow.getComputedStyle(this.dom.ownerDocument.documentElement);
    const top = viewport?.offsetTop ?? 0, left = viewport?.offsetLeft ?? 0;
    const height = viewport?.height ?? ownerWindow.innerHeight, width = viewport?.width ?? ownerWindow.innerWidth;
    const caret = measure();
    const y = distance(caret.top, caret.bottom, top + inset(style.scrollPaddingTop, height), top + height - inset(style.scrollPaddingBottom, height));
    const x = distance(caret.left, caret.right, left + inset(style.scrollPaddingLeft, width), left + width - inset(style.scrollPaddingRight, width));
    if (x || y) ownerWindow.scrollBy({ top: y, left: x, behavior: 'instant' });
  }

  private render(
    document: Node,
    decorations: DecorationSet,
    transaction?: Transaction,
    allowReuse = true,
    viewportOnly = false,
    editability?: boolean,
  ): void {
    const stablePositions = viewportOnly && this.renderedDocument === document;
    const snapshot = stablePositions && document !== this.editor.state.doc;
    if (!snapshot) this.syncOverlayWidgets(document, decorations);
    const contentDecorations = contentSet(document, decorations);
    const wasVirtualized = this.virtualized;
    const previous = this.nodeViews;
    const activeElement = this.dom.ownerDocument.activeElement;
    const focusedNodeView = activeElement instanceof HTMLElement
      ? previous.find((entry) => (
        entry.nodeView.dom.contains(activeElement)
        && !entry.nodeView.contentDOM?.contains(activeElement)
      ))
      : undefined;
    const reusableNodeViews = stablePositions
      ? new Map(previous.map(entry => [entry.path.join('.'), entry]))
      : allowReuse || editability !== undefined
      ? this.reusableNodeViewMap(document, transaction) : new Map<string, MountedNodeView>();
    // Disconnect would discard pending records. Delivered records are tracked
    // by onMutations, including changes made before a composition finishes.
    if (previous.length || this.mutationObserver?.takeRecords().some(affectsDOMPaths)) dirtyDOMPaths.add(this.dom);
    this.mutationObserver?.disconnect();
    this.dom.toggleAttribute('data-fountain-empty', document.childCount === 0 || document.childCount === 1
      && document.child(0).type === this.editor.state.schema.nodes.paragraph
      && document.child(0).content.every(node => node.isText && !node.text));
    const mounted: MountedNodeView[] = [];
    const context = {
      document, view: this, nodeViews: mounted, reusableNodeViews, editability, snapshot,
      decorations: contentDecorations.decorations.length ? contentDecorations : undefined,
    };
    const virtualPlan = this.virtualPlan(document);
    const virtualPlanKey = virtualPlan
      ? `${virtualPlan.totalHeight}:${virtualPlan.ranges.map(({ from, to }) => `${from}-${to}`).join(',')}`
      : undefined;
    if (viewportOnly && virtualPlanKey === this.virtualPlanKey) {
      this.observeMutations();
      return;
    }
    this.virtualPlanKey = virtualPlanKey;
    if (virtualPlan) this.dom.dataset.fountainVirtualized = 'true';
    else delete this.dom.dataset.fountainVirtualized;
    const canReconcile = allowReuse
      && !wasVirtualized
      && this.documentNodes.length > 0
      && this.renderedDecorations.decorations.length === 0
      && contentDecorations.decorations.length === 0;
    const isolated = !virtualPlan && canReconcile && this.mutationObserver
      && !dirtyDOMPaths.has(this.dom)
      ? isolatedReplacement(document.content, this.documentNodes) ?? -1 : -1;
    const inlineChanges = !virtualPlan && !wasVirtualized && allowReuse && !canReconcile
      && this.mutationObserver && !dirtyDOMPaths.has(this.dom) && !previous.length
      && this.documentNodes.length && !document.content.some(hasContextualDOM)
      ? inlineReplacements(document, this.documentNodes, this.renderedDecorations.decorations,
        contentDecorations.decorations, this.renderedDocument === document) : undefined;
    const mappedNodeViewsByTopLevel = new Map<number, MountedNodeView[]>();
    reusableNodeViews.forEach((entry, key) => {
      const path = key.split('.').map(Number);
      const index = path[0];
      if (index === undefined) return;
      const mapped = { ...entry, path: Object.freeze(path) };
      const entries = mappedNodeViewsByTopLevel.get(index) ?? [];
      entries.push(mapped);
      mappedNodeViewsByTopLevel.set(index, entries);
    });
    const retainReusedNodeViews = (index: number): void => {
      const mapped = mappedNodeViewsByTopLevel.get(index) ?? [];
      mapped.forEach((entry) => { entry.pathReference.current = [...entry.path]; });
      mounted.push(...mapped);
    };
    if (virtualPlan && this.virtualLayout) {
      const canReuseVirtualDOM = allowReuse && this.documentNodes.length > 0 && (
        stablePositions || (this.decorations.decorations.length === 0 && decorations.decorations.length === 0)
        || (!transaction?.docChanged && contentDecorations.eq(this.renderedDecorations))
      );
      this.documentNodes = renderVirtualDocument(
        this.dom,
        document,
        virtualPlan,
        this.virtualLayout,
        canReuseVirtualDOM ? this.documentNodes : [],
        context,
        retainReusedNodeViews,
        stablePositions,
      );
    } else if (isolated >= 0 && this.dom.childNodes[isolated] === this.documentNodes[isolated].dom
      && !document.content.some(hasContextualDOM) && !hasNodeView(document.child(isolated))) {
      // This branch has no positional decorations. Only the edited block is mounted.
      const node = document.child(isolated);
      const dom = renderNode(node, [isolated], context);
      this.dom.replaceChild(dom, this.documentNodes[isolated].dom);
      this.documentNodes[isolated] = { node, dom, index: isolated };
    } else if (inlineChanges && inlineChanges.every(([i]) =>
      this.documentNodes[i].dom.parentNode === this.dom && !hasNodeView(document.child(i)))) {
      for (const [index, position] of inlineChanges) {
        const node = document.child(index);
        const dom = renderNode(node, [index], context, position);
        this.dom.replaceChild(dom, this.documentNodes[index].dom);
        this.documentNodes[index] = { node, dom, index };
      }
    } else if (canReconcile) {
      this.documentNodes = reconcileDocument(this.dom, document, this.documentNodes, context, retainReusedNodeViews);
    } else {
      this.documentNodes = renderDocument(this.dom, document, context);
    }
    this.renderedDocument = document;
    refreshSharedDirectionDOM(this.dom, document);
    this.renderedDecorations = contentDecorations;
    const retained = new Set(mounted.map((entry) => entry.nodeView));
    previous.forEach((entry) => {
      if (retained.has(entry.nodeView)) return;
      if (this.selectedNodeView === entry.nodeView) {
        entry.nodeView.deselectNode?.();
        this.selectedNodeView = undefined;
      }
      entry.nodeView.destroy?.();
    });
    this.nodeViews = mounted;
    // Paths and DOM are now reconciled. Context-dependent views must also hear
    // about changes elsewhere, even when their own immutable node was reused.
    const contextErrors: unknown[] = [];
    mounted.forEach(({ nodeView }) => {
      if (nodeView.updateDocument && this.nodeViewDocuments.get(nodeView) !== document) {
        this.nodeViewDocuments.set(nodeView, document);
        try { nodeView.updateDocument(document); }
        catch (error) { contextErrors.push(error); }
      }
    });
    refreshParagraphSpacingDOM(this.dom, document);
    if (
      focusedNodeView
      && retained.has(focusedNodeView.nodeView)
      && activeElement instanceof HTMLElement
      && activeElement.isConnected
      && this.dom.ownerDocument.activeElement !== activeElement
    ) {
      try { activeElement.focus({ preventScroll: true }); }
      catch { activeElement.focus(); }
    }
    if (!snapshot) {
      this.blockHandles?.refresh(document, this.editor.state.selection);
      this.domProjections?.forEach(project => {
        try { project(); }
        catch (error) { contextErrors.push(error); }
      });
    }
    if (virtualPlan) this.queueVirtualMeasurement();
    this.mutationObserver?.takeRecords();
    if (!previous.length) dirtyDOMPaths.delete(this.dom);
    this.observeMutations();
    // A failed host renderer must not disconnect input observation or prevent
    // other mounted views from receiving the new snapshot.
    contextErrors.forEach(error => this.onError(error));
  }

  private virtualPlan(documentNode: Node): VirtualBlockPlan | undefined {
    if (!this.virtualLayout || this.virtualizationSuspended || documentNode.childCount < this.virtualMinimumBlockCount) {
      return undefined;
    }
    const priorViewport = this.virtualViewport();
    const priorAnchorIndex = this.virtualLayout.blockCount
      ? this.virtualLayout.indexAt(priorViewport.offset)
      : -1;
    const priorAnchor = priorAnchorIndex >= 0 ? this.virtualLayout.nodeAt(priorAnchorIndex) : undefined;
    const priorAnchorOffset = priorAnchorIndex >= 0 ? this.virtualLayout.offsetAt(priorAnchorIndex) : 0;
    const documentChanged = this.virtualLayout.sync(documentNode);
    if (documentChanged && priorAnchor) {
      const nextAnchorIndex = this.virtualLayout.indexOf(priorAnchor);
      if (nextAnchorIndex >= 0) {
        this.adjustVirtualScroll(this.virtualLayout.offsetAt(nextAnchorIndex) - priorAnchorOffset);
      }
    }
    const selection = this.deferredCompositionSelection ?? this.editor.state.selection;
    const bounds = this.virtualSelectionBounds(selection, documentNode);
    const pinned = [bounds.from, Math.max(bounds.from, bounds.to - 1)];
    const viewport = this.virtualViewport();
    const planned = this.virtualLayout.plan(viewport.offset, viewport.height, pinned);
    if (!this.virtualForcedRange) return planned;

    const forced = {
      from: Math.max(0, Math.min(documentNode.childCount, this.virtualForcedRange.from)),
      to: Math.max(0, Math.min(documentNode.childCount, this.virtualForcedRange.to)),
    };
    const ranges = [...planned.ranges, forced]
      .filter((range) => range.to > range.from)
      .sort((left, right) => left.from - right.from || left.to - right.to)
      .reduce<VirtualBlockRange[]>((merged, range) => {
        const prior = merged.at(-1);
        if (!prior || range.from > prior.to) merged.push(Object.freeze({ ...range }));
        else merged[merged.length - 1] = Object.freeze({ from: prior.from, to: Math.max(prior.to, range.to) });
        return merged;
      }, []);
    return Object.freeze({
      ranges: Object.freeze(ranges),
      totalHeight: planned.totalHeight,
      mountedCount: ranges.reduce((count, range) => count + range.to - range.from, 0),
    });
  }

  private virtualViewport(): { offset: number; height: number } {
    const layout = this.virtualLayout;
    const target = this.virtualScrollTarget;
    if (!layout || !target) return { offset: 0, height: 0 };
    const rootRect = this.dom.getBoundingClientRect();
    const ownerWindow = this.dom.ownerDocument.defaultView;
    if (target === ownerWindow) {
      const offset = Math.max(0, -rootRect.top);
      const available = Math.max(0, (ownerWindow?.innerHeight ?? 0) - Math.max(0, rootRect.top));
      return { offset, height: Math.min(Math.max(0, layout.totalHeight - offset), available) };
    }
    const container = target as HTMLElement;
    const containerRect = container.getBoundingClientRect();
    const visibleTop = Math.max(containerRect.top, rootRect.top);
    const documentBottom = rootRect.top + layout.totalHeight;
    return {
      offset: Math.max(0, visibleTop - rootRect.top),
      height: Math.max(0, Math.min(containerRect.bottom, documentBottom) - visibleTop),
    };
  }

  private syncOverlayWidgets(document: Node, decorations: DecorationSet): void {
    const overlays = decorations.decorations.filter(isOverlay);
    if (overlays.length) this.overlayWidgets ??= new WidgetOverlayLayer(this.dom);
    this.overlayWidgets?.update(document, overlays);
  }

  private startVirtualization(): void {
    if (!this.virtualLayout || !this.virtualScrollTarget) return;
    this.virtualScrollTarget.addEventListener('scroll', this.onVirtualViewportChange, { passive: true });
    this.virtualScrollTarget.addEventListener('wheel', this.cancelVirtualEdgeReveal, { passive: true });
    const ownerWindow = this.dom.ownerDocument.defaultView;
    ownerWindow?.addEventListener('resize', this.onVirtualViewportChange, { passive: true });
    ownerWindow?.addEventListener('beforeprint', this.onVirtualBeforePrint);
    ownerWindow?.addEventListener('afterprint', this.onVirtualAfterPrint);
    this.dom.ownerDocument.addEventListener('pointerdown', this.onVirtualHostPointerDown, true);
    this.dom.ownerDocument.addEventListener('pointerup', this.onVirtualHostPointerEnd, true);
    this.dom.ownerDocument.addEventListener('pointercancel', this.onVirtualHostPointerEnd, true);
    ownerWindow?.addEventListener('blur', this.onVirtualHostBlur);
    if (typeof ResizeObserver !== 'undefined') {
      this.virtualResizeObserver = new ResizeObserver(this.onVirtualViewportChange);
      this.virtualResizeObserver.observe(this.dom);
    }
    this.queueVirtualMeasurement();
  }

  private stopVirtualization(): void {
    const ownerWindow = this.dom.ownerDocument.defaultView;
    this.virtualScrollTarget?.removeEventListener('scroll', this.onVirtualViewportChange);
    this.virtualScrollTarget?.removeEventListener('wheel', this.cancelVirtualEdgeReveal);
    ownerWindow?.removeEventListener('resize', this.onVirtualViewportChange);
    ownerWindow?.removeEventListener('beforeprint', this.onVirtualBeforePrint);
    ownerWindow?.removeEventListener('afterprint', this.onVirtualAfterPrint);
    this.dom.ownerDocument.removeEventListener('pointerdown', this.onVirtualHostPointerDown, true);
    this.dom.ownerDocument.removeEventListener('pointerup', this.onVirtualHostPointerEnd, true);
    this.dom.ownerDocument.removeEventListener('pointercancel', this.onVirtualHostPointerEnd, true);
    ownerWindow?.removeEventListener('blur', this.onVirtualHostBlur);
    this.virtualHostPointers.clear();
    this.virtualResizeObserver?.disconnect();
    if (this.virtualRenderFrame !== undefined) ownerWindow?.cancelAnimationFrame(this.virtualRenderFrame);
    if (this.virtualMeasureFrame !== undefined) ownerWindow?.cancelAnimationFrame(this.virtualMeasureFrame);
    if (this.virtualRestoreTimer !== undefined) ownerWindow?.clearTimeout(this.virtualRestoreTimer);
    this.virtualRenderFrame = undefined;
    this.virtualMeasureFrame = undefined;
    this.virtualRestoreTimer = undefined;
    this.cancelVirtualEdgeReveal();
  }

  private onDocumentBoundaryKeyDown = (event: KeyboardEvent): void => {
    this.cancelVirtualEdgeReveal();
    if (event.defaultPrevented || event.altKey || this.input.composing || isCompositionKey(event)) return;
    const character = event.shiftKey && !event.ctrlKey && !event.metaKey
      && (event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    const start = (event.ctrlKey || event.metaKey) && (event.key === 'Home' || (event.metaKey && event.key === 'ArrowUp'));
    const end = (event.ctrlKey || event.metaKey) && (event.key === 'End' || (event.metaKey && event.key === 'ArrowDown'));
    if (!start && !end && !character) return;
    const target = event.target;
    if (!(target instanceof Element) || (target !== this.dom
      && target.closest('input, textarea, select, button, [contenteditable]') !== this.dom)
      || this.shouldStopNodeViewEvent(event)) return;
    if (character) {
      if (this.selections.extendStructuralRange(event.key === 'ArrowLeft' ? 'left' : 'right')) event.preventDefault();
      return;
    }
    event.preventDefault();
    // Model edges include terminal media and empty content, including blocks
    // outside a virtual window. Preserve the same semantics on ordinary views.
    this.moveSelection(start ? 'start' : 'end', event.shiftKey, true);
    this.dom.focus({ preventScroll: true });
    this.selections.sync(this.editor.state.selection);
    const native = this.dom.ownerDocument.getSelection();
    if (event.shiftKey && native?.rangeCount && !native.isCollapsed) {
      const range = native.getRangeAt(0);
      if (start) native.setBaseAndExtent(range.endContainer, range.endOffset, range.startContainer, range.startOffset);
      else native.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
      this.selections.capture();
    }
    const selection = this.editor.state.selection;
    let path = selection instanceof NodeSelection ? selection.nodePath : start ? selection.path : selection.endPath;
    if (selection instanceof RangeSelection || selection instanceof GapSelection) {
      const point = resolveDocumentPoint(this.editor.state.doc, selection instanceof RangeSelection ? selection.head : selection.position);
      path = point.kind === 'text' ? point.path : point.parentPath.length ? point.parentPath
        : [Math.max(0, Math.min(this.editor.state.doc.childCount - 1, point.index - (start ? 0 : 1)))];
    }
    const reveal = () => this.dom.querySelector<HTMLElement>(`[data-fountain-path="${path[0]}"]`)
      ?.scrollIntoView?.({ block: start ? 'start' : 'end', inline: 'nearest', behavior: this.virtualized ? 'instant' : undefined });
    reveal();
    if (this.virtualized) {
      const version = this.selectionSyncVersion;
      this.virtualEdgeReveal = () => {
        if (version === this.selectionSyncVersion && this.dom.ownerDocument.activeElement === this.dom) reveal();
      };
      this.onVirtualViewportChange();
    }
  };

  private cancelVirtualEdgeReveal = (): void => { this.virtualEdgeReveal = undefined; };

  private onVirtualHostPointerDown = (event: PointerEvent): void => {
    this.cancelVirtualEdgeReveal();
    const path = event.composedPath();
    const target = path[0];
    if (!this.virtualized || event.button !== 0 || !(target instanceof Element)
      || path.includes(this.mount) || !target.closest('button, input, select, textarea, a[href], [role="button"]')) return;
    this.virtualHostPointers.add(event.pointerId);
  };

  private onVirtualHostPointerEnd = (event: PointerEvent): void => {
    if (this.virtualHostPointers.delete(event.pointerId) && !this.virtualHostPointers.size) this.resumeVirtualHostFrames();
  };

  private onVirtualHostBlur = (): void => {
    if (!this.virtualHostPointers.size) return;
    this.virtualHostPointers.clear();
    this.resumeVirtualHostFrames();
  };

  private resumeVirtualHostFrames(): void {
    this.onVirtualViewportChange();
    this.queueVirtualMeasurement();
  }

  private onVirtualViewportChange = (): void => {
    if (!this.virtualized || this.virtualRenderFrame !== undefined) return;
    const ownerWindow = this.dom.ownerDocument.defaultView;
    this.virtualRenderFrame = ownerWindow?.requestAnimationFrame(() => {
      this.virtualRenderFrame = undefined;
      // Height reconciliation can move controls below the editor. Keep their
      // pointer target stable until the native click has been delivered.
      if (this.destroyed || this.virtualHostPointers.size) return;
      // Default keyboard navigation can move the native caret before keyup /
      // selectionchange reaches the model. A viewport refresh must capture
      // that movement before replacing DOM and restoring a stale selection.
      if (!this.input.composing && this.selections.ownsDOMSelection()) this.selections.capture();
      const priorPlan = this.virtualPlanKey;
      // During a pending peer edit, extend the visible snapshot using its own
      // positions. Applying live positions would unpin a moved composing block.
      const document = this.deferredCompositionSelection ? this.renderedDocument : this.editor.state.doc;
      if (document) this.render(document, this.decorations, undefined, true, true);
      // The browser owns the native candidate range until it commits or cancels.
      if (this.input.composing) return;
      // Replacing estimated spacers can move the explicitly revealed edge.
      // Keep it visible through the measurement pass, then release the scroll.
      if (this.virtualEdgeReveal && priorPlan !== this.virtualPlanKey) {
        this.virtualEdgeReveal();
        this.onVirtualViewportChange();
      }
      if (this.virtualMeasureFrame === undefined) this.cancelVirtualEdgeReveal();
      this.syncNodeViewSelection(this.editor.state.selection);
      queueMicrotask(() => this.selections.sync(this.editor.state.selection, this.selections.ownsDOMSelection()));
    });
  };

  private queueVirtualMeasurement(): void {
    if (!this.virtualized || this.virtualMeasureFrame !== undefined) return;
    const ownerWindow = this.dom.ownerDocument.defaultView;
    this.virtualMeasureFrame = ownerWindow?.requestAnimationFrame(() => {
      this.virtualMeasureFrame = undefined;
      this.measureVirtualBlocks();
      if (this.virtualRenderFrame === undefined) this.cancelVirtualEdgeReveal();
    });
  }

  private measureVirtualBlocks(): void {
    if (!this.virtualized || !this.virtualLayout || this.virtualHostPointers.size || this.input.composing) return;
    const ownerWindow = this.dom.ownerDocument.defaultView;
    const viewport = this.virtualViewport();
    const anchor = this.virtualLayout.indexAt(viewport.offset);
    const anchorBefore = this.virtualLayout.offsetAt(anchor);
    const measurements = this.documentNodes.flatMap(({ dom, index }) => {
      if (!(dom instanceof HTMLElement) || index === undefined) return [];
      const bounds = dom.getBoundingClientRect();
      if (bounds.height <= 0) return [];
      const style = ownerWindow?.getComputedStyle(dom);
      const marginBefore = Number.parseFloat(style?.marginTop ?? '0') || 0;
      const marginAfter = Number.parseFloat(style?.marginBottom ?? '0') || 0;
      return [{ index, height: bounds.height + marginBefore + marginAfter }];
    });
    if (!this.virtualLayout.measure(measurements)) return;
    const anchorDelta = this.virtualLayout.offsetAt(anchor) - anchorBefore;
    if (Math.abs(anchorDelta) >= 0.5) this.adjustVirtualScroll(anchorDelta);
    this.onVirtualViewportChange();
  }

  private adjustVirtualScroll(delta: number): void {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) return;
    const ownerWindow = this.dom.ownerDocument.defaultView;
    if (this.virtualScrollTarget === ownerWindow) {
      try { ownerWindow?.scrollBy({ top: delta, behavior: 'auto' }); } catch { /* Unsupported in tests. */ }
    } else if (this.virtualScrollTarget) {
      (this.virtualScrollTarget as HTMLElement).scrollTop += delta;
    }
  }

  private prepareVirtualClipboard = (): void => {
    if (!this.virtualized) return;
    const selection = this.editor.state.selection;
    const { from, to } = this.virtualSelectionBounds(selection, this.editor.state.doc);
    if (to <= from) return;
    const mounted = new Set(this.documentNodes.flatMap(({ index }) => index === undefined ? [] : [index]));
    let complete = true;
    for (let index = from; index < to; index += 1) {
      if (!mounted.has(index)) { complete = false; break; }
    }
    if (complete) return;
    this.virtualForcedRange = Object.freeze({ from, to });
    this.render(this.editor.state.doc, this.decorations);
    this.selections.sync(selection);
    const ownerWindow = this.dom.ownerDocument.defaultView;
    if (this.virtualRestoreTimer !== undefined) ownerWindow?.clearTimeout(this.virtualRestoreTimer);
    this.virtualRestoreTimer = ownerWindow?.setTimeout(() => {
      this.virtualRestoreTimer = undefined;
      this.virtualForcedRange = undefined;
      if (this.destroyed) return;
      this.render(this.editor.state.doc, this.decorations);
      this.syncNodeViewSelection(this.editor.state.selection);
      queueMicrotask(() => this.selections.sync(this.editor.state.selection, this.selections.ownsDOMSelection()));
    }, 0);
  };

  private virtualSelectionBounds(selection: AnySelection, document: Node): VirtualBlockRange {
    const blockCount = document.childCount;
    if (selection instanceof RangeSelection) {
      const start = resolveDocumentPoint(document, selection.structuralFrom);
      const end = resolveDocumentPoint(document, selection.structuralTo);
      const from = start.kind === 'text' ? start.path[0] ?? 0 : start.parentPath[0] ?? start.index;
      const to = end.kind === 'text' ? (end.path[0] ?? 0) + 1
        : end.parentPath.length ? end.parentPath[0]! + 1 : end.index;
      return Object.freeze({ from: Math.max(0, Math.min(blockCount - 1, from)), to: Math.min(blockCount, Math.max(from + 1, to)) });
    }
    if (selection instanceof NodeSelection) {
      const index = selection.nodePath[0] ?? 0;
      return Object.freeze({ from: index, to: Math.min(blockCount, index + 1) });
    }
    if (selection instanceof CellSelection) {
      const indexes = selection.cellPaths.flatMap((path) => path[0] === undefined ? [] : [path[0]]);
      const from = indexes.length ? Math.min(...indexes) : 0;
      const to = (indexes.length ? Math.max(...indexes) : from) + 1;
      return Object.freeze({ from, to: Math.min(blockCount, to) });
    }
    if (selection instanceof GapSelection && selection.parentPath.length === 0) {
      return Object.freeze({
        from: Math.max(0, Math.min(blockCount - 1, selection.index - 1)),
        to: Math.min(blockCount, selection.index + 1),
      });
    }
    const from = selection.path[0] ?? 0;
    const to = Math.min(blockCount, (selection.endPath[0] ?? from) + 1);
    return Object.freeze({ from, to });
  }

  private onVirtualBeforePrint = (): void => {
    if (!this.virtualized) return;
    this.virtualPrintResume = true;
    this.setVirtualizationSuspended(true);
  };

  private onVirtualAfterPrint = (): void => {
    if (!this.virtualPrintResume) return;
    this.virtualPrintResume = false;
    this.setVirtualizationSuspended(false);
  };

  private collectDecorations(state: EditorState): DecorationSet {
    const decorations: Decoration[] = [];
    state.plugins.forEach((plugin) => {
      const provided = plugin.spec.props?.decorations?.(state);
      if (provided instanceof DecorationSet) decorations.push(...provided.decorations);
      else if (provided) decorations.push(...provided);
    });
    return DecorationSet.create(state.doc, decorations);
  }

  private moveSelection(position: EditorFocusPosition, extend = false, structuralEdges = false): void {
    if (position === 'current') return;
    const doc = this.editor.state.doc, path: number[] = [];
    const forward = position === 'start';
    let target: AnySelection | undefined;
    let targetPosition = forward ? 0 : doc.nodeSize - 2;
    const visit = (node: Node, before: number, root = false): void => {
      if (node.isText) {
        target = Selection.cursor(path, forward ? 0 : node.text?.length ?? 0);
        targetPosition = before + (forward ? 0 : node.nodeSize);
        return;
      }
      // Empty source carriers retain their established focus behavior. A
      // selectable media NodeView is an edge, not an empty text paragraph.
      if (path.length && !node.childCount && (node.type.isBlock || node.type.spec.code)
        && (!node.type.spec.nodeView || node.type.spec.code || node.type.spec.paragraphFlow === 'text')
        && !node.type.spec.atom && node.type.spec.content
        && matchesContentExpression([node.type.schema.text('')], node.type.spec.content)) {
        target = new NodeSelection(doc, path);
        targetPosition = before + 1;
        return;
      }
      if (node.type.spec.atom || !node.childCount) {
        if (!structuralEdges) return;
        targetPosition = before + (forward ? 0 : node.nodeSize - (root ? 2 : 0));
        target = selectionAtPosition(doc, targetPosition);
        return;
      }
      let at = forward ? before + (root ? 0 : 1) : before + node.nodeSize - (root ? 2 : 1);
      for (let index = forward ? 0 : node.childCount - 1; forward ? index < node.childCount : index >= 0; index += forward ? 1 : -1) {
        const child = node.child(index), childBefore = forward ? at : at - child.nodeSize;
        path.push(index);
        visit(child, childBefore);
        path.pop();
        if (target) break;
        at = forward ? at + child.nodeSize : childBefore;
      }
    };
    visit(doc, 0, true);
    if (!target) return;
    if (extend) {
      const previous = this.editor.state.selection, native = this.dom.ownerDocument.getSelection();
      const range = native?.rangeCount ? native.getRangeAt(0) : undefined;
      const backward = range && !native!.isCollapsed && native!.anchorNode === range.endContainer && native!.anchorOffset === range.endOffset;
      const anchorPath = backward ? previous.endPath : previous.path, anchorOffset = backward ? previous.to : previous.from;
      const anchor = previous instanceof RangeSelection ? previous.anchor : previous instanceof GapSelection ? previous.position
        : this.selections.anchorPosition() ?? (previous instanceof NodeSelection ? previous.structuralFrom
          : textPointToPosition(doc, anchorPath, anchorOffset));
      const a = resolveDocumentPoint(doc, anchor), b = resolveDocumentPoint(doc, targetPosition);
      if (anchor === targetPosition) target = selectionAtPosition(doc, anchor);
      else if (!(previous instanceof RangeSelection) && a.kind === 'text' && b.kind === 'text') {
        const anchorText = previous.kind === 'text' && textPointToPosition(doc, anchorPath, anchorOffset) === anchor
          ? { path: anchorPath, offset: anchorOffset } : a;
        const targetText = target instanceof Selection ? { path: target.path, offset: target.from } : b;
        target = anchor < targetPosition ? Selection.range(anchorText.path, anchorText.offset, targetText.path, targetText.offset)
          : Selection.range(targetText.path, targetText.offset, anchorText.path, anchorText.offset);
      } else target = new RangeSelection(doc, anchor, targetPosition);
    }
    this.editor.dispatch(this.editor.state.createTransaction().setSelection(target));
  }

  private destroyNodeViews(): void {
    this.selectedNodeView?.deselectNode?.();
    this.selectedNodeView = undefined;
    this.nodeViews.forEach(({ nodeView }) => nodeView.destroy?.());
    this.nodeViews = [];
  }

  private reusableNodeViewMap(document: Node, transaction?: Transaction): Map<string, MountedNodeView> {
    const reusable = new Map<string, MountedNodeView>();
    if (!this.nodeViews.length) return reusable;
    // Whole-block reconciliation follows immutable identity, not positional
    // mapping (which may model a move as delete + insert). Match that choice
    // before considering same-path update fallbacks, or a moved DOM subtree
    // can acquire another block's NodeView and live getPath callback.
    const available = new Map<Node, number[]>();
    this.documentNodes.forEach((entry, index) => {
      const indexes = available.get(entry.node) ?? [];
      indexes.push(entry.index ?? index);
      available.set(entry.node, indexes);
    });
    const oldByIndex = new Map(this.documentNodes.map((entry, index) => [entry.index ?? index, entry.node]));
    const moved = new Map<number, number>();
    document.content.forEach((node, index) => {
      const old = oldByIndex.get(index) === node && !moved.has(index)
        ? index : available.get(node)?.find(candidate => !moved.has(candidate));
      if (old !== undefined) moved.set(old, index);
    });
    const retained = new Set<MountedNodeView>();
    this.nodeViews.forEach(entry => {
      const index = moved.get(entry.path[0]);
      if (index === undefined) return;
      reusable.set([index, ...entry.path.slice(1)].join('.'), entry);
      retained.add(entry);
    });
    this.nodeViews.forEach((entry) => {
      if (retained.has(entry)) return;
      try {
        let path: readonly number[] | null = entry.path;
        const samePathNode = getNodeAtPath(document, entry.path);
        if (samePathNode === entry.node) {
          if (!reusable.has(path.join('.'))) reusable.set(path.join('.'), entry);
          return;
        }
        if (transaction) {
          const range = nodeRangeAtPath(transaction.originalDoc, entry.path);
          const from = transaction.mapping.map(range.from, 1);
          const to = transaction.mapping.map(range.to, -1);
          path = this.findNodePath(document, entry.node.type.name, from, to);
          // Attribute/history steps may describe a same-size node replacement
          // without a useful positional range. In that case the NodeView's own
          // update hook remains the authority on whether same-path reuse is safe.
          if (!path && samePathNode.type === entry.node.type) path = entry.path;
        } else {
          const candidate = getNodeAtPath(document, path);
          if (candidate.type !== entry.node.type) path = null;
        }
        if (path && !reusable.has(path.join('.'))) reusable.set(path.join('.'), entry);
      } catch { /* A deleted or structurally replaced view is recreated or destroyed. */ }
    });
    return reusable;
  }

  private findNodePath(document: Node, typeName: string, from: number, to: number): readonly number[] | null {
    let found: readonly number[] | null = null;
    document.descendants((node, path) => {
      if (found || node.type.name !== typeName) return !found;
      const range = nodeRangeAtPath(document, path);
      if (range.from === from && range.to === to) {
        found = Object.freeze([...path]);
        return false;
      }
      return true;
    });
    return found;
  }

  private syncNodeViewSelection(selection: AnySelection): void {
    const next = selection instanceof NodeSelection
      ? this.nodeViews.find((entry) => this.samePath(entry.path, selection.nodePath))?.nodeView
      : undefined;
    if (next === this.selectedNodeView) return;
    this.pauseMutationObserver(() => {
      this.selectedNodeView?.deselectNode?.();
      next?.selectNode?.();
    });
    this.selectedNodeView = next;
  }

  private shouldStopNodeViewEvent = (event: Event): boolean => {
    const target = event.target;
    if (!(target instanceof globalThis.Node)) return false;
    const entry = [...this.nodeViews]
      .sort((left, right) => right.path.length - left.path.length)
      .find(({ nodeView }) => nodeView.dom === target || nodeView.dom.contains(target));
    if (!entry?.nodeView.stopEvent) return false;
    try { return entry.nodeView.stopEvent(event); }
    catch { return true; }
  };

  private restoreCompositionDOM = (rejected: boolean): void => {
    if (!rejected && !this.deferredCompositionSelection) {
      this.resumeVirtualHostFrames();
      return;
    }
    const snapshot = this.editor.state.doc;
    queueMicrotask(() => {
      if (this.destroyed || this.input.composing || this.editor.state.doc !== snapshot) return;
      this.deferredCompositionSelection = undefined;
      const ownsSelection = this.selections.ownsDOMSelection() || this.dom === this.dom.ownerDocument.activeElement;
      this.decorations = this.collectDecorations(this.editor.state);
      this.render(snapshot, this.decorations, undefined, false, false, this.editor.editable);
      this.syncNodeViewSelection(this.editor.state.selection);
      this.selections.sync(this.editor.state.selection, ownsSelection);
    });
  };

  private onMutations = (mutations: MutationRecord[]): void => {
    if (mutations.some(affectsDOMPaths)) dirtyDOMPaths.add(this.dom);
    if (this.destroyed || this.input.composing) return;
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && [
        'data-fountain-selected-node',
        'data-fountain-selected-cell',
        'data-fountain-gap',
        'data-fountain-block-reorderable',
        'data-fountain-block-active',
        'data-fountain-block-handle-active',
        'data-fountain-block-grabbed',
        'data-fountain-drop-position',
        'data-fountain-dragging',
        'data-fountain-editable-page',
        'data-fountain-editable-page-intent',
        'draggable',
      ].includes(mutation.attributeName ?? '')) continue;
      if (isEditablePageStyleMutation(mutation)) continue;
      if (isInlineImageLoadingMutation(mutation)) continue;
      const entry = [...this.nodeViews]
        .sort((left, right) => right.path.length - left.path.length)
        .find(({ nodeView }) => nodeView.dom === mutation.target || nodeView.dom.contains(mutation.target));
      if (!entry) continue;
      try {
        if (entry.nodeView.ignoreMutation?.(mutation)) continue;
      } catch { /* Restore the model-owned DOM after a failing hook. */ }
      const ownsDOMSelection = this.selections.ownsDOMSelection() || this.dom === document.activeElement;
      this.render(this.editor.state.doc, this.decorations, undefined, false);
      this.syncNodeViewSelection(this.editor.state.selection);
      queueMicrotask(() => this.selections.sync(this.editor.state.selection, ownsDOMSelection));
      return;
    }
  };

  private pauseMutationObserver(run: () => void): void {
    this.mutationObserver?.disconnect();
    try { run(); }
    finally {
      this.mutationObserver?.takeRecords();
      this.observeMutations();
    }
  }

  private observeMutations(): void {
    if (this.destroyed) return;
    this.mutationObserver?.observe(this.dom, {
      attributes: true,
      attributeOldValue: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  }

  private samePath(left: readonly number[], right: readonly number[]): boolean {
    return left.length === right.length && left.every((part, index) => part === right[index]);
  }
}
