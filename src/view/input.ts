import { batchPosition, filePosition } from './file-batch';
import { caretRangeAtPoint } from './caret-range';
import {
  deleteBackward,
  deleteForward,
  deleteSelection,
  extendCellSelection,
  extractTableSelection,
  getActiveTableCell,
  insertPlainText,
  insertHardBreak,
  insertDocument,
  insertText,
  indentListItem,
  isInsideNode,
  moveTableCell,
  moveBlock,
  outdentListItem,
  selectAdjacentNode,
  selectAll,
  setNodeAttributes,
  splitBlock,
  toggleMark,
  pasteTableCells,
  type Editor,
  type AnySelection,
  type Transaction,
  AllSelection,
  NodeSelection,
  CellSelection,
  TableMap,
  Node,
  Selection,
  RangeSelection,
} from '../core';
import { isCompositionKey } from '../core/composition-key';
import { clipboardTextObservers, FOUNTAIN_CLIPBOARD_MIME, forgetClipboardCut, getClipboardCut, rememberClipboardCut, type ClipboardCutTransfer } from '../core/clipboard-write';
import { HTMLExporter } from '../core/exporters/html-exporter';
import { HTMLImporter } from '../core/importers/html-importer';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';
import { mapSelection } from '../core/transaction/mapping';
import { textReplacementSelection } from '../core/text-replacement-selection';
import { extractDocumentRange } from '../core/transaction/document-fragment';
import { copySharedDirectionGroups, snapshotIncompleteSharedDirections, snapshotInheritedNodeDirection } from '../core/shared-direction';
import { getActiveInlineDirection } from '../extensions/inline-direction';
import { redo, setHistoryGroup, undo } from '../extensions/plugins/history';
import {
  insertAssetFile,
  insertImageFile,
  type AssetUploadHandler,
  type FileInputHandler,
  type ImageUploadHandler,
} from './media';
import {
  FOUNTAIN_LEGACY_BLOCK_DRAG_TYPE,
  FOUNTAIN_NODE_DRAG_TYPE,
  type BlockHandleManager,
} from './block-handles';
import type { SelectionHandler } from './selection-handler';
import type { DropCursorManager } from './drop-cursor';
import {
  createExternalPasteReport,
  detectExternalPasteSource,
  normalizeExternalPasteHTML,
  type ExternalPasteIssue,
  type ExternalPasteOptions,
  type ExternalPasteReport,
} from './paste';

const MAX_FOUNTAIN_CLIPBOARD_CHARACTERS = 5_000_000;

interface FountainClipboardPayload {
  readonly version: 1;
  readonly document: import('../core').NodeJSON;
  readonly directionSnapshots?: number;
  readonly cutToken?: string;
}

function directionSnapshotIssues(count: unknown): readonly ExternalPasteIssue[] {
  return typeof count === 'number' && Number.isInteger(count) && count > 0 && count <= 100_000
    ? [Object.freeze({ code: 'source-metadata-removed' as const, count, lossy: true,
      message: 'Copied fragments omitted part of their automatic context; a direction snapshot preserves their appearance, not the omitted live context.' })] : [];
}

interface PendingNativeRichPaste {
  readonly document: Node;
  readonly selection: AnySelection;
  readonly text: string | undefined;
  readonly timeout: ReturnType<typeof setTimeout>;
}

function clipboardText(node: Node, render?: (node: Node, serialize: (child: Node) => string) => string | undefined): string {
  const serialize = (child: Node) => clipboardText(child, render);
  const custom = render?.(node, serialize);
  if (custom !== undefined) return custom;
  if (node.isText) return node.text ?? '';
  const childText = () => node.content.map(serialize).join('');
  switch (node.type.name) {
    case 'doc': return node.content.map(serialize).join('\n');
    case 'hard_break': return '\n';
    case 'horizontal_rule': return '---';
    case 'blockquote': return node.content.map(serialize).join('\n')
      .split('\n').map((line) => `> ${line}`).join('\n');
    case 'bullet_list': return node.content.map((item) => (
      `- ${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~] ' : item.attrs.checked ? '[x] ' : '[ ] ' : ''}${serialize(item).split('\n').join('\n  ')}`
    )).join('\n');
    case 'ordered_list': {
      const start = Number(node.attrs.start ?? 1);
      return node.content.map((item, index) => (
        `${start + index}. ${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~] ' : item.attrs.checked ? '[x] ' : '[ ] ' : ''}${serialize(item).split('\n').join('\n   ')}`
      )).join('\n');
    }
    case 'task_list': return node.content.map((item) => (
      `${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~]' : item.attrs.checked ? '[x]' : '[ ]' : '-'} ${serialize(item).split('\n').join('\n    ')}`
    )).join('\n');
    case 'list_item': case 'task_item':
    case 'definition_list': case 'definition_term': case 'definition_description': case 'html_container': case 'direction_scope':
      return node.content.map(serialize).join('\n');
    case 'table': return node.content.map(serialize).join('\n');
    case 'table_row': return node.content.map(serialize).join('\t');
    case 'table_header': case 'table_cell': return node.content.map(serialize).join('\n');
    case 'paragraph': case 'heading': case 'code_block': case 'figcaption': case 'inline_direction': return childText();
    default: return node.textContent;
  }
}

function selectedTextDocument(document: Node, selection: Selection): Node | null {
  if (selection.isCollapsed) return null;
  const visit = (node: Node, path: readonly number[]): Node | null => {
    if (node.isText) {
      if (comparePaths(path, selection.path) < 0 || comparePaths(path, selection.endPath) > 0) return null;
      const from = comparePaths(path, selection.path) === 0 ? selection.from : 0;
      const to = comparePaths(path, selection.endPath) === 0 ? selection.to : node.text?.length ?? 0;
      if (to < from || (to === from && selection.isSingleText)) return null;
      return node.withText((node.text ?? '').slice(from, to));
    }
    const content = node.content.flatMap((child, index) => {
      const selected = visit(child, [...path, index]);
      return selected ? [selected] : [];
    });
    if (content.length) return node.copy(content);
    const afterStart = comparePaths(path, selection.path) > 0;
    const beforeEnd = comparePaths(path, selection.endPath) < 0;
    return node.childCount === 0 && afterStart && beforeEnd ? node : null;
  };
  const content = document.content.flatMap((child, index) => {
    const selected = visit(child, [index]);
    return selected ? [selected] : [];
  });
  return content.length ? document.copy(content) : null;
}

function sameMarks(left: readonly import('../core').Mark[], right: readonly import('../core').Mark[]): boolean {
  return left.length === right.length && left.every((mark) => right.some((candidate) => candidate.eq(mark)));
}

export interface InputManagerOptions {
  imageUpload?: ImageUploadHandler;
  assetUpload?: AssetUploadHandler;
  handleFiles?: FileInputHandler;
  maxInlineImageBytes?: number;
  onError?: (error: unknown) => void;
  shouldStopEvent?: (event: Event) => boolean;
  restoreCompositionDOM?: (rejected: boolean) => void;
  blockHandles?: BlockHandleManager;
  dropCursor?: DropCursorManager;
  /** Mounts any virtualized selection content before the native clipboard reads it. */
  prepareClipboard?: () => void;
  paste?: ExternalPasteOptions;
}

export class InputManager {
  private compositionSelection?: AnySelection;
  private compositionHandled = false;
  private composingValue = false;
  private shiftEnterPending = false;
  private draggedNodePath?: readonly number[];
  private suppressNativeDragDeleteUntil = 0;
  private pendingNativeRichPaste?: PendingNativeRichPaste;

  get composing(): boolean { return this.composingValue; }

  mapComposition(transaction: Transaction): void {
    const selection = this.compositionSelection;
    if (!selection || !transaction.docChanged) return;
    // A collaboration adapter can preserve native identities inside a replaced
    // block, beyond what the whole-document step map can represent.
    this.compositionSelection = transaction.getMeta('fountain$collaborationRemote') === true
      && selection.eq(transaction.originalSelection) ? transaction.selection
      : mapSelection(selection, transaction.originalDoc, transaction.doc, transaction.mapping);
  }

  cancelComposition(): void {
    this.clearPendingNativePaste();
    forgetClipboardCut(this.editor);
    this.composingValue = false;
    this.shiftEnterPending = false;
    this.compositionSelection = undefined;
    this.compositionHandled = false;
  }

  constructor(
    private readonly editor: Editor,
    private readonly dom: HTMLElement,
    private readonly selections: SelectionHandler,
    private readonly options: InputManagerOptions = {},
  ) {
    dom.addEventListener('beforeinput', this.onBeforeInput);
    dom.addEventListener('keydown', this.onKeyDown);
    dom.addEventListener('keyup', this.clearBreakIntent);
    dom.addEventListener('blur', this.clearBreakIntent, true);
    dom.addEventListener('paste', this.onPaste);
    dom.addEventListener('copy', this.onCopy);
    dom.addEventListener('cut', this.onCut);
    dom.addEventListener('dragover', this.onDragOver);
    dom.addEventListener('dragstart', this.onDragStart);
    dom.addEventListener('dragend', this.onDragEnd);
    dom.addEventListener('dragleave', this.onDragLeave);
    dom.addEventListener('drop', this.onDrop);
    dom.addEventListener('compositionstart', this.onCompositionStart);
    dom.addEventListener('compositionend', this.onCompositionEnd);
    dom.addEventListener('change', this.onChange);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('click', this.onClick);
  }

  destroy(): void {
    this.clearPendingNativePaste();
    this.composingValue = false;
    this.shiftEnterPending = false;
    this.compositionSelection = undefined;
    this.compositionHandled = false;
    this.draggedNodePath = undefined;
    this.suppressNativeDragDeleteUntil = 0;
    this.dom.removeEventListener('beforeinput', this.onBeforeInput);
    this.dom.removeEventListener('keydown', this.onKeyDown);
    this.dom.removeEventListener('keyup', this.clearBreakIntent);
    this.dom.removeEventListener('blur', this.clearBreakIntent, true);
    this.dom.removeEventListener('paste', this.onPaste);
    this.dom.removeEventListener('copy', this.onCopy);
    this.dom.removeEventListener('cut', this.onCut);
    this.dom.removeEventListener('dragover', this.onDragOver);
    this.dom.removeEventListener('dragstart', this.onDragStart);
    this.dom.removeEventListener('dragend', this.onDragEnd);
    this.dom.removeEventListener('dragleave', this.onDragLeave);
    this.dom.removeEventListener('drop', this.onDrop);
    this.dom.removeEventListener('compositionstart', this.onCompositionStart);
    this.dom.removeEventListener('compositionend', this.onCompositionEnd);
    this.dom.removeEventListener('change', this.onChange);
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('click', this.onClick);
  }

  private clearBreakIntent = (): void => { this.shiftEnterPending = false; this.clearPendingNativePaste(); };

  private clearPendingNativePaste(): void {
    if (this.pendingNativeRichPaste) clearTimeout(this.pendingNativeRichPaste.timeout);
    this.pendingNativeRichPaste = undefined;
  }

  private pendingPasteIsCurrent(pending: PendingNativeRichPaste): boolean {
    return !this.editor.isDestroyed && this.editor.editable && this.editor.state.doc === pending.document
      && this.editor.state.selection.eq(pending.selection);
  }

  private deferNativeRichPaste(text: string | undefined): void {
    const pending: PendingNativeRichPaste = {
      document: this.editor.state.doc, selection: this.editor.state.selection, text,
      timeout: setTimeout(() => {
        if (this.pendingNativeRichPaste !== pending) return;
        this.pendingNativeRichPaste = undefined;
        if (this.editor.isDestroyed) return;
        this.selections.capture();
        if (this.pendingPasteIsCurrent(pending)) this.insertRichClipboard(undefined, pending.text, '', '', null, true);
      }, 0),
    };
    this.pendingNativeRichPaste = pending;
  }

  private focusedCodeRegion(event: Event): HTMLElement | undefined {
    const target = event.target;
    return target instanceof HTMLElement && target.tagName === 'PRE'
      && Boolean(this.editor.state.schema.nodes[target.dataset.fountainNode ?? '']?.spec.code) && target === this.dom.ownerDocument.activeElement
      && !target.contains(this.dom.ownerDocument.getSelection()?.anchorNode ?? null) ? target : undefined;
  }

  private enterCodeRegion(codeRegion: HTMLElement): void {
    const wrapper = codeRegion.querySelector('[data-fountain-text-path]') ?? codeRegion;
    const range = this.dom.ownerDocument.createRange();
    range.selectNodeContents(wrapper); range.collapse(true);
    this.dom.focus({ preventScroll: true });
    const selection = this.dom.ownerDocument.getSelection();
    selection?.removeAllRanges(); selection?.addRange(range);
    this.selections.capture();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    this.shiftEnterPending = false;
    if (this.options.shouldStopEvent?.(event)) return;
    // Leave candidate navigation and confirmation to the input method.
    if (this.composingValue || isCompositionKey(event)) return;
    const codeRegion = this.focusedCodeRegion(event);
    if (!this.editor.editable && !codeRegion) {
      const modifier = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
      if (modifier && !event.altKey && key === 'a') {
        event.preventDefault(); selectAll(this.editor);
      } else if (['Backspace', 'Delete', 'Enter'].includes(event.key)
        || modifier && !event.altKey && ['z', 'y', 'x', 'v'].includes(key)
        || !modifier && !event.altKey && event.key.length === 1) event.preventDefault();
      return;
    }
    let pluginsChecked = false;
    if (codeRegion) {
      // A tab-focused scrolling region is not a text caret. Capturing the old
      // range would steal focus and can edit the previous paragraph instead.
      for (const plugin of this.editor.state.plugins) {
        if (plugin.spec.props?.handleKeyDown?.(this.editor, event)) { event.preventDefault(); return; }
      }
      pluginsChecked = true;
      if (event.key === 'Tab') return;
      if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x') { event.preventDefault(); return; }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        codeRegion.scrollLeft += event.key === 'ArrowRight' ? 40 : -40;
        return;
      }
      const paste = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v';
      if (this.editor.editable && (paste || (!event.ctrlKey && !event.metaKey && !event.altKey
        && (event.key === 'Enter' || event.key.length === 1)))) {
        // Enter, typing or paste explicitly enters the source at its first leaf,
        // including the existing empty-block caret placeholder.
        // Chromium needs this caret before Ctrl+V to emit native paste at all.
        this.enterCodeRegion(codeRegion);
        if (event.key === 'Enter') { event.preventDefault(); return; }
      } else return;
    }
    this.selections.requestDOMSync();
    this.selections.capture();
    for (const plugin of pluginsChecked ? [] : this.editor.state.plugins) {
      if (plugin.spec.props?.handleKeyDown?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    // WebKit reports Shift+Enter as insertParagraph. Preserve keyboard intent
    // until beforeinput instead of bypassing plugins or inserting twice.
    this.shiftEnterPending = key === 'enter' && event.shiftKey && !modifier && !event.altKey
      && this.editor.editable;
    const mark = modifier && !event.altKey
      ? key === 'b' ? 'strong' : key === 'i' ? 'em' : key === 'u' ? 'underline' : null
      : null;
    if (modifier && !event.altKey && this.editor.editable
      && (key === 'z' || key === 'y' && !event.shiftKey)) {
      event.preventDefault();
      if (key === 'z' && !event.shiftKey) undo(this.editor);
      else redo(this.editor);
    } else if (modifier && !event.altKey && key === 'a') {
      event.preventDefault();
      selectAll(this.editor);
    } else if (event.altKey && event.shiftKey && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
      let direction = key.replace('arrow', '') as 'left' | 'right' | 'up' | 'down';
      const active = getActiveTableCell(this.editor);
      const table = active && this.dom.querySelector<HTMLElement>(`table[data-fountain-path="${active.tablePath.join('.')}"]`);
      if (table && getComputedStyle(table).direction === 'rtl') {
        if (direction === 'left') direction = 'right';
        else if (direction === 'right') direction = 'left';
      }
      if (extendCellSelection(this.editor, direction)) event.preventDefault();
    } else if (!modifier && !event.altKey && !event.shiftKey && (key === 'arrowleft' || key === 'arrowright')) {
      const direction = key === 'arrowleft' ? 'backward' : 'forward';
      if (selectAdjacentNode(this.editor, direction)) event.preventDefault();
    } else if (mark) {
      event.preventDefault();
      toggleMark(this.editor, mark);
    } else if (!modifier && !event.altKey && (key === 'backspace' || key === 'delete')) {
      const backward = key === 'backspace';
      const handled = this.runGroupedInput(
        backward ? 'delete-backward' : 'delete-forward',
        () => backward ? deleteBackward(this.editor) : deleteForward(this.editor),
      );
      if (handled) event.preventDefault();
    } else if (event.key === 'Tab' && (() => {
      const { doc, selection } = this.editor.state;
      for (let length = selection.path.length; length > 0; length--) {
        const node = getNodeAtPath(doc, selection.path.slice(0, length));
        if (node.isBlock && node.type.spec.code) return true;
      }
      return false;
    })()) {
      event.preventDefault(); insertText(this.editor, '  ');
    } else if (event.key === 'Tab' && (isInsideNode(this.editor, 'table_cell') || isInsideNode(this.editor, 'table_header'))) {
      event.preventDefault();
      moveTableCell(this.editor, event.shiftKey ? 'previous' : 'next');
    } else if (event.key === 'Tab' && (isInsideNode(this.editor, 'list_item') || isInsideNode(this.editor, 'task_item'))) {
      const handled = event.shiftKey ? outdentListItem(this.editor) : indentListItem(this.editor);
      if (handled) event.preventDefault();

    }
  };

  private textInput(event: InputEvent, data: string): boolean {
    const { state } = this.editor;
    const { from, to } = state.selection;
    for (const plugin of state.plugins) {
      if (plugin.spec.props?.handleBeforeInput?.(this.editor, event)) return true;
    }
    for (const plugin of state.plugins) {
      if (plugin.spec.props?.handleTextInput?.(this.editor, from, to, data)) return true;
    }
    return this.runGroupedInput(event.inputType === 'insertReplacementText' ? 'replacement' : 'typing', () =>
      data ? insertText(this.editor, data) : deleteSelection(this.editor));
  }

  private onBeforeInput = (event: InputEvent): void => {
    const pendingPaste = this.pendingNativeRichPaste;
    this.clearPendingNativePaste();
    const shiftEnter = this.shiftEnterPending;
    this.shiftEnterPending = false;
    if (this.options.shouldStopEvent?.(event)) return;
    if (!this.editor.editable) { event.preventDefault(); return; }
    const codeRegion = this.focusedCodeRegion(event);
    if (codeRegion) {
      if (event.inputType.startsWith('delete')) { event.preventDefault(); return; }
      this.enterCodeRegion(codeRegion);
    }
    this.selections.requestDOMSync();
    if (event.inputType === 'insertCompositionText' && event.isComposing) return;
    if (event.inputType === 'insertFromComposition' || event.inputType === 'insertCompositionText') {
      event.preventDefault();
      this.commitComposition(event.data ?? '');
      return;
    }
    if (event.isComposing) return;
    this.selections.capture();
    const { state } = this.editor;
    const selection = state.selection;
    const replacement = event.inputType === 'insertReplacementText';
    const data = event.data ?? (replacement ? event.dataTransfer?.getData('text/plain') || null : null);
    if ((replacement || event.inputType === 'insertText') && data !== null) {
      const ranges = replacement ? event.getTargetRanges?.() : undefined;
      if (!ranges?.length) {
        this.textInput(event, data);
        event.preventDefault();
        return;
      }
      const target = ranges.length === 1 && this.selections.replacementRange(ranges[0]);
      if (target && target.eq(selection)) this.textInput(event, data);
      // Run plugins against the browser's word, without publishing an interim
      // selection or redirecting a rejected correction to the visible caret.
      else if (target) this.editor.runCommandBatch(() => {
        if (!this.editor.dispatch(state.createTransaction().setSelection(target))) return false;
        const temporary = this.editor.state;
        return this.textInput(event, data) && this.editor.state !== temporary;
      });
      event.preventDefault();
      return;
    }
    for (const plugin of state.plugins) {
      if (plugin.spec.props?.handleBeforeInput?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }

    if (event.inputType === 'insertFromPaste' && pendingPaste) {
      // WebKit can advertise HTML at paste but release its value only here.
      // Never let native insertion race a second model transaction.
      if (!event.cancelable) return;
      event.preventDefault();
      if (!this.pendingPasteIsCurrent(pendingPaste)) return;
      const text = pendingPaste.text || event.dataTransfer?.getData('text/plain');
      if (this.pasteCodeSource(event, text)) return;
      const fountain = event.dataTransfer?.getData(FOUNTAIN_CLIPBOARD_MIME) ?? '';
      const fallback = this.insertFountainClipboard(event, fountain);
      if (fallback === true) return;
      const html = event.dataTransfer?.getData('text/html') ?? '';
      this.insertRichClipboard(event, text, html,
        fountain, fallback, !html.trim());
      return;
    }

    if (event.inputType === 'insertParagraph') {
      event.preventDefault();
      const textBlock = selection.kind === 'text'
        ? getNodeAtPath(state.doc, selection.path.slice(0, -1))
        : selection instanceof NodeSelection ? getNodeAtPath(state.doc, selection.nodePath)
        : undefined;
      if (textBlock?.type.spec.code) insertText(this.editor, '\n');
      else if (shiftEnter) insertHardBreak(this.editor);
      else splitBlock(this.editor);
      return;
    }

    if (event.inputType === 'insertLineBreak') {
      event.preventDefault();
      const textBlock = selection instanceof NodeSelection ? getNodeAtPath(state.doc, selection.nodePath)
        : selection.kind === 'text' ? getNodeAtPath(state.doc, selection.path.slice(0, -1)) : undefined;
      if (textBlock?.type.spec.code) insertText(this.editor, '\n');
      else insertHardBreak(this.editor);
      return;
    }

    const backwardDeletes = new Set(['deleteContentBackward']);
    const forwardDeletes = new Set(['deleteContentForward']);
    if (backwardDeletes.has(event.inputType) || forwardDeletes.has(event.inputType)) {
      event.preventDefault();
      if (backwardDeletes.has(event.inputType)) this.runGroupedInput('delete-backward', () => deleteBackward(this.editor));
      else this.runGroupedInput('delete-forward', () => deleteForward(this.editor));
      return;
    }

    if (event.inputType === 'deleteByDrag' && Date.now() <= this.suppressNativeDragDeleteUntil) {
      // WebKit can emit its native source deletion during an internal block drag.
      // The model transaction owns the move, so accepting that deletion as well
      // would either remove the source before drop or delete it a second time.
      event.preventDefault();
      this.suppressNativeDragDeleteUntil = 0;
      return;
    }

    if (event.inputType === 'deleteByCut' || event.inputType === 'deleteByDrag') {
      event.preventDefault();
      this.runGroupedInput(event.inputType, () => deleteSelection(this.editor));
      return;
    }

    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      if (event.inputType === 'historyUndo') undo(this.editor);
      else redo(this.editor);
      return;
    }

    const formatMap: Record<string, string> = { formatBold: 'strong', formatItalic: 'em', formatUnderline: 'underline', formatStrikeThrough: 'strike' };
    const mark = formatMap[event.inputType];
    if (mark) {
      event.preventDefault();
      toggleMark(this.editor, mark);
    }
  };

  private onPaste = (event: ClipboardEvent): void => {
    this.clearPendingNativePaste();
    this.selections.requestDOMSync();
    if (this.options.shouldStopEvent?.(event)) return;
    if (!this.editor.editable) return;
    const codeRegion = this.focusedCodeRegion(event);
    if (codeRegion) this.enterCodeRegion(codeRegion);
    this.selections.capture();
    const text = event.clipboardData?.getData('text/plain');
    if (!event.clipboardData?.files?.length && this.pasteCodeSource(event, text)) return;
    const fountain = event.clipboardData?.getData(FOUNTAIN_CLIPBOARD_MIME) ?? '';
    const fountainFallback = this.insertFountainClipboard(event, fountain);
    if (fountainFallback === true) return;
    const clipboardHTML = event.clipboardData?.getData('text/html') ?? '';
    // Fountain-rendered rich HTML must stay literal. Text paste rules must not
    // reinterpret it (for example, `$x$` as newly typed math).
    const internalRichPaste = clipboardHTML.includes('data-fountain-');
    if (!internalRichPaste) {
      for (const plugin of this.editor.state.plugins) {
        if (plugin.spec.props?.handlePaste?.(this.editor, event)) {
          event.preventDefault();
          return;
        }
      }
    }
    const files = Array.from(event.clipboardData?.files ?? [])
      .filter((file) => file.type.startsWith('image/') || Boolean(this.options.assetUpload || this.options.handleFiles));
    if (files.length) {
      event.preventDefault();
      void this.insertFiles(files, 'paste');
      return;
    }
    if (!clipboardHTML.trim() && !fountain && event.clipboardData?.types?.includes('text/html')) {
      this.deferNativeRichPaste(text);
      return;
    }
    this.insertRichClipboard(event, text, clipboardHTML, fountain, fountainFallback);
  };

  private pasteCodeSource(event: Event, text: string | undefined): boolean {
    const { doc, selection } = this.editor.state;
    if (!text || selection.kind !== 'text') return false;
    const parent = selection.path.slice(0, -1);
    if (comparePaths(parent, selection.endPath.slice(0, -1)) !== 0) return false;
    const block = getNodeAtPath(doc, parent);
    if (!block.isBlock || !block.type.spec.code) return false;
    // Rich editors put styling or a whole code block on the clipboard alongside the source.
    event.preventDefault();
    if (this.editor.runCommandBatch(() => insertText(this.editor, text))) {
      this.reportPaste(createExternalPasteReport('plain-text', 'inserted-plain-text', text, text));
    } else this.rejectPaste(event, 'plain-text', text);
    return true;
  }

  private insertFountainClipboard(event: Event, fountain: string): true | ExternalPasteIssue | null {
    if (fountain && fountain.length <= MAX_FOUNTAIN_CLIPBOARD_CHARACTERS) {
      let document: Node;
      let snapshots: unknown;
      try {
        const payload = JSON.parse(fountain) as Partial<FountainClipboardPayload>;
        if (payload.version !== 1 || !payload.document) throw new TypeError('Unsupported Fountain clipboard payload.');
        document = copySharedDirectionGroups(this.editor.state.schema.nodeFromJSON(payload.document));
        snapshots = payload.directionSnapshots;
      } catch {
        return Object.freeze({ code: 'fountain-document-fallback', count: 1,
          message: 'Fountain clipboard content is incompatible with this schema; HTML or text was used.', lossy: true });
      }
      const cut = getClipboardCut(this.editor);
      if (this.insertParsedClipboard(document, 'fountain', cut?.native === fountain ? cut : undefined)) {
        event.preventDefault();
        this.reportPaste(createExternalPasteReport(
          'fountain', 'inserted-fountain-document', fountain, fountain, directionSnapshotIssues(snapshots),
        ));
        return true;
      }
      this.rejectPaste(event, 'fountain', fountain);
      return true;
    } else if (fountain) {
      return Object.freeze({
        code: 'fountain-document-fallback',
        count: 1,
        message: 'Fountain clipboard content exceeds the import limit; HTML or text was used.',
        lossy: true,
      });
    }
    return null;
  }

  private insertParsedClipboard(document: Node, source: 'fountain' | 'html', cut?: ClipboardCutTransfer): boolean {
    if (cut) document = cut.document;
    try {
      const accepted = this.editor.runCommandBatch(() => {
        for (const plugin of this.editor.state.plugins) {
          const handled = plugin.spec.props?.handlePasteDocument?.(this.editor, document, { source, ...(cut ? { move: true } : {}) });
          if (handled !== undefined) return handled;
        }
        return insertDocument(this.editor, document);
      });
      if (accepted && cut) forgetClipboardCut(this.editor);
      return accepted;
    } catch (error) {
      // The command batch has already restored its original state. A semantic
      // refusal must never turn into a second, lossy HTML/plain-text insertion.
      try { this.options.onError?.(error); } catch { /* Observers cannot authorize a fallback. */ }
      return false;
    }
  }

  private insertRichClipboard(event: Event | undefined, text: string | undefined, html: string,
    fountain: string, fountainFallback: ExternalPasteIssue | null, missingRichHTML = false): void {
    let richIssues: readonly ExternalPasteIssue[] = fountainFallback ? [fountainFallback] : [];
    const snapshotMarker = html.match(/\bdata-fountain-clipboard-direction-snapshots="(\d{1,6})"/);
    if (snapshotMarker) richIssues = [...richIssues, ...directionSnapshotIssues(Number(snapshotMarker[1]))];
    if (missingRichHTML) richIssues = Object.freeze([...richIssues, Object.freeze({
      code: 'rich-html-unavailable' as const, count: 1,
      message: 'The browser advertised rich clipboard HTML but did not deliver it; Fountain used the original plain-text representation.',
      lossy: true,
    })]);
    // WebKit may offer bare TSV as text/html during beforeinput. Real markup
    // keeps priority over its plain-text projection.
    const plainGrid = text !== undefined && /[\t\r\n]/.test(text) && (!html.trim() ||
      !/<[!/a-z?]/i.test(html) && html.replace(/\r\n?/g, '\n') === text.replace(/\r\n?/g, '\n'));
    if (plainGrid) {
      const { doc, selection } = this.editor.state;
      const cell = selection instanceof Selection && selection.isCollapsed && text.includes('\t') && getActiveTableCell(this.editor);
      if (selection instanceof CellSelection || cell && getNodeAtPath(doc, selection.path.slice(0, cell.cell.path.length + 1)).type.name === 'paragraph') {
        event?.preventDefault();
        if (this.editor.runCommandBatch(() => pasteTableCells(this.editor, text))) {
          this.reportPaste(createExternalPasteReport('plain-text', 'inserted-table-grid', text, text, richIssues));
        } else this.rejectPaste(event, 'plain-text', text, richIssues);
        return;
      }
    }
    let richSource = fountain ? 'fountain' as const : html ? detectExternalPasteSource(html) : 'generic-html' as const;
    let normalizedHTML = html;
    if (html?.trim()) {
      let document: Node | undefined;
      try {
        if (this.options.paste?.normalize !== false) {
          const normalized = normalizeExternalPasteHTML(html, this.options.paste);
          normalizedHTML = normalized.html;
          if (!fountain) richSource = normalized.source;
          richIssues = Object.freeze([...richIssues, ...normalized.issues]);
        }
        if (normalizedHTML) {
          document = copySharedDirectionGroups(HTMLImporter.parse(normalizedHTML, this.editor.state.schema));
        } else if (!text) {
          this.rejectPaste(event, richSource, html, richIssues);
          return;
        }
      } catch (error) {
        this.options.onError?.(error);
        richIssues = Object.freeze([...richIssues, Object.freeze({
          code: 'rich-html-import-failed' as const,
          count: 1,
          message: 'Rich clipboard HTML could not be imported; Fountain used its plain-text representation.',
          lossy: true,
        })]);
      }
      if (document) {
        let cut = getClipboardCut(this.editor);
        // Browsers may wrap/reformat HTML. Require both our transfer marker and
        // equal parsed content, not a caller-supplied marker alone. The original
        // model then preserves attributes the HTML projection cannot represent.
        if (cut) {
          try {
            const offered = this.options.paste?.normalize === false ? cut.html
              : normalizeExternalPasteHTML(cut.html, this.options.paste).html;
            const delivered = HTMLImporter.parse(normalizedHTML, this.editor.state.schema);
            if (!html.includes(`data-fountain-cut="${cut.token}"`)
              || !delivered.eq(HTMLImporter.parse(offered, this.editor.state.schema))) cut = undefined;
          } catch { cut = undefined; }
        }
        if (this.insertParsedClipboard(document, 'html', cut)) {
          event?.preventDefault();
          this.reportPaste(createExternalPasteReport(
            richSource,
            'inserted-rich-html',
            html,
            normalizedHTML,
            richIssues,
          ));
          return;
        }
        this.rejectPaste(event, richSource, html, richIssues);
        return;
      }
    }
    if (text === undefined) return;
    event?.preventDefault();
    let insertedGrid = false;
    if (!this.editor.runCommandBatch(() => {
      if (this.editor.state.selection instanceof CellSelection && pasteTableCells(this.editor, text)) { insertedGrid = true; return true; }
      return insertPlainText(this.editor, text);
    })) {
      this.rejectPaste(event, html ? richSource : 'plain-text', html || text, richIssues);
      return;
    }
    this.reportPaste(createExternalPasteReport(
      html ? richSource : 'plain-text',
      insertedGrid ? 'inserted-table-grid' : 'inserted-plain-text',
      html || text,
      text,
      richIssues,
    ));
  }

  private reportPaste(report: ExternalPasteReport): void {
    try { this.options.paste?.onReport?.(report); }
    catch (error) { this.options.onError?.(error); }
  }

  private rejectPaste(event: Event | undefined, source: ExternalPasteReport['source'], input: string,
    issues: readonly ExternalPasteIssue[] = []): void {
    event?.preventDefault();
    this.reportPaste(createExternalPasteReport(source, 'rejected', input, '', [...issues, {
      code: 'insertion-rejected', count: 1, lossy: false,
      message: 'Paste refused by document limits or editing rules.',
    }]));
  }

  private selectedFountainDocument(): Node | null {
    const { doc, schema, selection } = this.editor.state;
    let document: Node | null = null;
    if (selection instanceof AllSelection) document = doc;
    else if (selection instanceof CellSelection) document = extractTableSelection(doc, selection);
    else if (selection instanceof RangeSelection && !selection.isCollapsed) {
      try { document = extractDocumentRange(doc, selection.structuralFrom, selection.structuralTo); }
      catch { return null; }
    }
    else if (selection instanceof Selection) document = selectedTextDocument(doc, selection);
    else if (selection instanceof NodeSelection) {
      const selected = getNodeAtPath(doc, selection.nodePath);
      if (selected.type.isInline && schema.nodes.paragraph) {
        document = schema.topNodeType.create({}, [schema.nodes.paragraph.create({}, [selected])]);
      } else document = schema.topNodeType.create({}, [selected]);
    }
    if (!document) return null;
    // Text inside an isolate owns its direction. Carry the inline fragment
    // without the source paragraph's layout, which would force a block paste.
    if (schema.nodes.paragraph && getActiveInlineDirection(this.editor)) {
      let scope = document;
      while (scope.childCount === 1 && !scope.child(0).type.isInline) scope = scope.child(0);
      if (scope.childCount && scope.content.every(node => node.type.isInline)) {
        try {
          const inline = document.copy([schema.nodes.paragraph.create({}, scope.content)]);
          schema.validate(inline);
          document = inline;
        } catch { /* A custom schema can require the original carrier. */ }
      }
    }
    try { schema.validate(document); }
    catch { return null; }
    return document;
  }

  private writeFountainSelection(event: ClipboardEvent, cutToken?: string): ClipboardCutTransfer | true | false {
    if (!event.clipboardData) return false;
    const fragmentDocument = this.selectedFountainDocument();
    if (!fragmentDocument) return false;
    let selected: Node = fragmentDocument;
    let inheritedSnapshots = 0;
    if (this.editor.state.selection instanceof NodeSelection) {
      const snapshot = snapshotInheritedNodeDirection(selected, this.editor.state.doc, this.editor.state.selection.nodePath);
      if (!snapshot) return false;
      selected = snapshot.document;
      inheritedSnapshots = snapshot.detached;
    }
    for (const plugin of this.editor.state.plugins) {
      const transformed: Node | undefined = plugin.spec.props?.transformCopiedDocument?.(this.editor, selected);
      if (transformed) {
        if (transformed.type !== this.editor.state.schema.topNodeType) throw new Error('Clipboard transforms must keep the editor schema.');
        this.editor.state.schema.validate(transformed);
        selected = transformed;
      }
    }
    const projection = snapshotIncompleteSharedDirections(selected, this.editor.state.doc);
    const document = projection.document, detached = projection.detached + inheritedSnapshots;
    const fragment = HTMLExporter.export(document, { document: false });
    const html = cutToken || detached ? `<div${cutToken ? ` data-fountain-cut="${cutToken}"` : ''}${detached ? ` data-fountain-clipboard-direction-snapshots="${detached}"` : ''}>${fragment}</div>` : fragment;
    const payload: FountainClipboardPayload = { version: 1, document: document.toJSON(),
      ...(cutToken ? { cutToken } : {}), ...(detached ? { directionSnapshots: detached } : {}) };
    const native = JSON.stringify(payload);
    let plainText = clipboardText(document, (node, serialize) => {
      for (const plugin of this.editor.state.plugins) {
        const text = plugin.spec.props?.serializeCopiedNode?.(this.editor, node, serialize);
        if (text !== undefined) return text;
      }
      if (this.editor.state.selection instanceof CellSelection && node === document.child(0) && node.type.name === 'table') {
        const map = TableMap.create(node);
        return Array.from({ length: map.height }, (_, row) => Array.from({ length: map.width }, (_, column) => {
          const cell = map.cellAt(row, column);
          return cell?.row === row && cell.column === column ? serialize(cell.node).replace(/[\t\r\n]+/g, ' ') : '';
        }).join('\t')).join('\n');
      }
      return undefined;
    });
    const selection = this.editor.state.selection;
    if (!plainText && selection instanceof NodeSelection
      && !getNodeAtPath(this.editor.state.doc, selection.nodePath).type.spec.toText) {
      const visual = Array.from(this.dom.querySelectorAll<HTMLElement>('[data-fountain-path]'))
        .find((element) => element.dataset.fountainPath === selection.nodePath.join('.'));
      plainText = visual?.innerText?.trim() || visual?.textContent?.trim()
        || `[${selection.nodeType.replace(/_/g, ' ')}]`;
    }
    event.clipboardData.setData('text/plain', plainText);
    event.clipboardData.setData('text/html', html);
    try { event.clipboardData.setData(FOUNTAIN_CLIPBOARD_MIME, native); }
    catch { /* Standards-based rich HTML remains available to every paste target. */ }
    event.preventDefault();
    clipboardTextObservers.get(this.editor)?.(plainText);
    return cutToken ? { token: cutToken, document, native, html } : true;
  }

  private onCopy = (event: ClipboardEvent): void => {
    const semanticSelection = this.editor.state.selection instanceof NodeSelection
      || this.editor.state.selection instanceof AllSelection;
    if (this.options.shouldStopEvent?.(event) && !semanticSelection) return;
    forgetClipboardCut(this.editor);
    for (const plugin of this.editor.state.plugins) {
      if (plugin.spec.props?.handleCopy?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
    try {
      if (!this.writeFountainSelection(event)) {
        if (this.editor.state.selection instanceof CellSelection
          || this.editor.state.selection instanceof RangeSelection && !this.editor.state.selection.isCollapsed) {
          event.preventDefault();
          this.options.onError?.(new Error('This selection cannot be copied without losing document structure.'));
        } else this.options.prepareClipboard?.();
      }
    } catch (error) { event.preventDefault(); this.options.onError?.(error); }
  };

  private onCut = (event: ClipboardEvent): void => {
    if (this.focusedCodeRegion(event)) { event.preventDefault(); return; }
    this.selections.requestDOMSync();
    const semanticSelection = this.editor.state.selection instanceof NodeSelection
      || this.editor.state.selection instanceof AllSelection;
    if ((this.options.shouldStopEvent?.(event) && !semanticSelection) || !this.editor.editable) return;
    forgetClipboardCut(this.editor);
    for (const plugin of this.editor.state.plugins) {
      if (plugin.spec.props?.handleCut?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
    try {
      const before = this.editor.state;
      const copied = this.writeFountainSelection(event, globalThis.crypto?.randomUUID?.());
      if (copied) {
        const unchanged = this.editor.state.doc === before.doc && this.editor.state.selection === before.selection;
        if (unchanged && deleteSelection(this.editor) && this.editor.state.doc !== before.doc) {
          if (copied !== true) rememberClipboardCut(this.editor, copied);
        } else this.options.onError?.(new Error('The selection was copied, but could not be removed safely.'));
      } else if (this.editor.state.selection instanceof CellSelection
        || this.editor.state.selection instanceof RangeSelection && !this.editor.state.selection.isCollapsed) {
        event.preventDefault();
        this.options.onError?.(new Error('This selection cannot be cut without losing document structure.'));
      } else this.options.prepareClipboard?.();
    } catch (error) { event.preventDefault(); this.options.onError?.(error); }
  };

  private onCompositionStart = (event: CompositionEvent): void => {
    this.shiftEnterPending = false;
    if (!this.editor.editable || this.options.shouldStopEvent?.(event)) return;
    this.compositionHandled = false;
    this.selections.capture();
    this.compositionSelection = this.editor.state.selection;
    this.composingValue = true;
  };

  private onCompositionEnd = (event: CompositionEvent): void => {
    this.selections.requestDOMSync();
    this.composingValue = false;
    if (this.options.shouldStopEvent?.(event)) {
      this.compositionSelection = undefined;
      this.compositionHandled = false;
      this.options.restoreCompositionDOM?.(false);
      return;
    }
    if (!this.commitComposition(event.data)) this.options.restoreCompositionDOM?.(false);
  };

  private commitComposition(data: string): boolean {
    let selection = this.compositionSelection;
    if (!this.editor.editable || this.compositionHandled || !selection || !data) return false;
    this.composingValue = false;
    if (selection.kind !== 'text') {
      return this.finishComposition(this.runGroupedInput('composition', () => insertText(this.editor, data)));
    }
    const { state } = this.editor;
    selection = textReplacementSelection(state.doc, selection);
    const transaction = state.createTransaction();
    const target = getNodeAtPath(state.doc, selection.path);
    let landingPath = selection.path;
    let landingOffset = selection.from + data.length;
    if (selection.isCollapsed && target.isText && !sameMarks(target.marks, state.storedMarks)) {
      const value = target.text ?? '';
      const index = selection.path.at(-1) as number;
      landingPath = [...selection.path.slice(0, -1), index + (selection.from > 0 ? 1 : 0)];
      landingOffset = data.length;
      transaction.replaceNode(selection.path, [
        ...(selection.from ? [target.withText(value.slice(0, selection.from))] : []),
        state.schema.text(data, state.storedMarks),
        ...(selection.from < value.length ? [target.withText(value.slice(selection.from))] : []),
      ]);
    } else if (selection.isSingleText) transaction.replaceText(selection.path, selection.from, selection.to, data);
    else transaction.replaceTextRange(selection.path, selection.from, selection.endPath, selection.to, data);
    setHistoryGroup(transaction, 'composition');
    if (selection.isCollapsed) transaction.setStoredMarks(state.storedMarks);
    transaction.setSelection(Selection.cursor(landingPath, landingOffset));
    return this.finishComposition(this.editor.dispatch(transaction));
  }

  private finishComposition(accepted: boolean): boolean {
    this.compositionHandled = true;
    this.compositionSelection = undefined;
    if (!accepted) this.options.restoreCompositionDOM?.(true);
    return accepted;
  }

  private runGroupedInput(group: string, command: () => boolean): boolean {
    return this.editor.runCommandBatch(() => {
      if (!command()) return false;
      const marker = this.editor.state.createTransaction().setMeta('force', true);
      setHistoryGroup(marker, group);
      this.editor.dispatch(marker);
      return true;
    });
  }

  private onChange = (event: Event): void => {
    if (this.options.shouldStopEvent?.(event)) return;
    const input = event.target instanceof HTMLInputElement
      ? event.target.closest<HTMLInputElement>('input[data-fountain-task-toggle]')
      : null;
    const item = input?.closest<HTMLElement>('[data-fountain-node="task_item"][data-fountain-path]');
    if (!input || !item) return;
    const path = (item.dataset.fountainPath ?? '').split('.').filter(Boolean).map(Number);
    const documentBefore = this.editor.state.doc;
    setNodeAttributes(this.editor, path, { checked: input.checked });
    // Restore the rendered value if the browser toggled before an edit was refused.
    if (this.editor.state.doc === documentBefore) input.checked = input.defaultChecked;
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.defaultPrevented || this.options.shouldStopEvent?.(event)) return;
    for (const plugin of this.editor.state.plugins) {
      if (plugin.spec.props?.handlePointerDown?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
  };

  private onClick = (event: MouseEvent): void => {
    if (this.options.shouldStopEvent?.(event)) return;
    for (const plugin of this.editor.state.plugins) {
      if (plugin.spec.props?.handleClick?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
  };

  private onDragOver = (event: DragEvent): void => {
    const types = Array.from(event.dataTransfer?.types ?? []);
    if (this.options.shouldStopEvent?.(event)) {
      const hasData = types.length > 0 || (event.dataTransfer?.items.length ?? 0) > 0;
      if (this.editor.editable && hasData) {
        this.options.dropCursor?.show(event);
      }
      return;
    }
    const sourcePath = this.options.blockHandles?.draggedPath ?? this.draggedNodePath;
    const internal = sourcePath !== undefined
      || types.includes(FOUNTAIN_NODE_DRAG_TYPE)
      || types.includes(FOUNTAIN_LEGACY_BLOCK_DRAG_TYPE);
    const uploadable = Array.from(event.dataTransfer?.items ?? []).some((item) => (
      item.kind === 'file' && (item.type.startsWith('image/') || Boolean(this.options.assetUpload || this.options.handleFiles))
    ));
    if (this.editor.editable && (internal || uploadable)) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = internal ? 'move' : 'copy';
      if (internal && sourcePath && this.options.blockHandles) {
        this.options.dropCursor?.clear();
        this.options.blockHandles.showDrop(event, sourcePath);
      } else this.options.dropCursor?.show(event);
      return;
    }
    const general = types.length > 0 || (event.dataTransfer?.items.length ?? 0) > 0;
    if (this.editor.editable && general) this.options.dropCursor?.show(event);
  };

  private onDragStart = (event: DragEvent): void => {
    if (this.options.shouldStopEvent?.(event) || !this.editor.editable || !event.dataTransfer) return;
    const selection = this.editor.state.selection;
    if (!(selection instanceof NodeSelection) || selection.nodePath.length !== 1) return;
    const target = event.target instanceof Element ? event.target : null;
    const selected = this.dom.querySelector<HTMLElement>(`[data-fountain-path="${selection.nodePath[0]}"]`);
    if (!target || !selected || !(selected === target || selected.contains(target))) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(FOUNTAIN_NODE_DRAG_TYPE, JSON.stringify(selection.nodePath));
    event.dataTransfer.setData(FOUNTAIN_LEGACY_BLOCK_DRAG_TYPE, String(selection.nodePath[0]));
    event.dataTransfer.setData('text/plain', getNodeAtPath(this.editor.state.doc, selection.nodePath).textContent);
    this.draggedNodePath = selection.nodePath;
    this.suppressNativeDragDeleteUntil = Date.now() + 5_000;
    selected.dataset.fountainDragging = 'true';
  };

  private onDragEnd = (): void => {
    this.draggedNodePath = undefined;
    this.options.blockHandles?.clearDrag();
    this.options.dropCursor?.clear();
    this.suppressNativeDragDeleteUntil = Math.min(this.suppressNativeDragDeleteUntil, Date.now() + 1_000);
    this.dom.querySelectorAll<HTMLElement>('[data-fountain-dragging]')
      .forEach((element) => { delete element.dataset.fountainDragging; });
  };

  private onDragLeave = (event: DragEvent): void => {
    const next = event.relatedTarget;
    if (!(next instanceof globalThis.Node) || !this.dom.contains(next)) this.options.dropCursor?.clear();
  };

  private onDrop = (event: DragEvent): void => {
    this.options.dropCursor?.clear();
    this.selections.requestDOMSync();
    if (this.options.shouldStopEvent?.(event)) return;
    if (!this.editor.editable) return;
    for (const plugin of this.editor.state.plugins) {
      if (plugin.spec.props?.handleDrop?.(this.editor, event)) {
        event.preventDefault();
        return;
      }
    }
    const sourcePath = this.options.blockHandles?.draggedPath
      ?? this.draggedNodePath;
    if (sourcePath) {
      event.preventDefault();
      if (this.options.blockHandles?.drop(event, sourcePath)) {
        this.suppressNativeDragDeleteUntil = Date.now() + 1_000;
        this.onDragEnd();
        return;
      }
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-fountain-path]')
        : null;
      const targetIndex = Number((target?.dataset.fountainPath ?? '').split('.')[0]);
      const sourceIndex = sourcePath.length === 1 ? sourcePath[0] : undefined;
      if (Number.isInteger(targetIndex) && Number.isInteger(sourceIndex)) {
        this.suppressNativeDragDeleteUntil = Date.now() + 1_000;
        const topLevel = this.dom.querySelector<HTMLElement>(`[data-fountain-path="${targetIndex}"]`);
        const bounds = topLevel?.getBoundingClientRect();
        const boundary = targetIndex + (bounds && event.clientY >= bounds.top + bounds.height / 2 ? 1 : 0);
        const destination = Math.max(0, Math.min(
          this.editor.state.doc.childCount - 1,
          boundary - ((sourceIndex as number) < boundary ? 1 : 0),
        ));
        moveBlock(this.editor, sourceIndex as number, destination);
      }
      this.onDragEnd();
      return;
    }
    const types = Array.from(event.dataTransfer?.types ?? []);
    if (types.includes(FOUNTAIN_NODE_DRAG_TYPE) || types.includes(FOUNTAIN_LEGACY_BLOCK_DRAG_TYPE)) {
      // Fountain drag payloads are intentionally accepted only from this view's
      // live drag state; paths from another editor instance are not transferable.
      event.preventDefault();
      return;
    }
    const files = Array.from(event.dataTransfer?.files ?? [])
      .filter((file) => file.type.startsWith('image/') || Boolean(this.options.assetUpload || this.options.handleFiles));
    if (!files.length) return;
    event.preventDefault();
    this.placeCaret(event.clientX, event.clientY);
    this.selections.capture();
    void this.insertFiles(files, 'drop');
  };

  private placeCaret(x: number, y: number): void {
    const owner = this.dom.ownerDocument;
    const range = caretRangeAtPoint(owner, x, y);
    if (!range) return;
    const selection = owner.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  private async insertFiles(files: readonly File[], source: 'paste' | 'drop'): Promise<void> {
    let unsubscribe: (() => void) | undefined;
    try {
      if (this.options.handleFiles) {
        await this.options.handleFiles(files, { editor: this.editor, source });
        return;
      }
      // The selection stays with the author. Map one right-biased position
      // through prior insertions and intervening edits for the entire batch.
      const batch = files.length > 1 ? { [batchPosition]: filePosition(this.editor) } : undefined;
      if (batch) unsubscribe = this.editor.subscribe((_state, transaction) => {
        batch[batchPosition] = transaction.mapping.map(batch[batchPosition], 1);
      });
      for (const file of files) {
        if (file.type.startsWith('image/')) {
          await insertImageFile(this.editor, file, {
            ...batch,
            upload: this.options.imageUpload,
            maxInlineBytes: this.options.maxInlineImageBytes,
            onStatusChange: (snapshot, task) => {
              this.dom.dispatchEvent(new CustomEvent('fountain-image-upload', {
                bubbles: true,
                composed: true,
                detail: { snapshot, task },
              }));
            },
          });
        } else if (this.options.assetUpload) {
          await insertAssetFile(this.editor, file, {
            ...batch,
            upload: this.options.assetUpload,
            onStatusChange: (snapshot, task) => {
              this.dom.dispatchEvent(new CustomEvent('fountain-asset-upload', {
                bubbles: true,
                composed: true,
                detail: { snapshot, task },
              }));
            },
          });
        }
      }
    } catch (error) {
      this.options.onError?.(error);
      const event = new CustomEvent('fountain-error', { bubbles: true, cancelable: true, detail: error });
      this.dom.dispatchEvent(event);
    } finally { unsubscribe?.(); }
  }
}
