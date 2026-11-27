import { EditorState, NodeSelection, Plugin, ReplaceTextStep, createEditor, indentListItem, insertBlock, insertDocument,
  isMarkActive, outdentListItem, setBlockType, setMark, setNodeAttributes, toggleBlockWrapper, toggleList, toggleMark, toggleTaskItem } from '../../src/core';
import { blockSelectionRange } from '../../src/core/block-range';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { COLLABORATION_REMOTE_META, createCoreCollaborationExtension } from '../../src/extensions/collaboration-core';
import { createSyntaxHighlightPlugin } from '../../src/extensions/plugins/syntax-highlight';
import { insertInlineAtom } from '../../src/extensions/inline-atom';
import { EditorView } from '../../src/view';
import styles from '../../src/styles.css?inline';
import { createOutlineCommentAnchor, outlineCommentSelection } from './comment-anchor';
import { noticeStyles, outlineSchema, readOutlineDocument, writeOutlineDocument } from './document';
import { OUTLINE_PASTE, OUTLINE_REVISION, captureOutlineCaret, captureOutlineMathSelection, createOutlineUndoManager, isOutlineInlineTyping,
  outlineMathEditPath, prepareOutlineTransaction, readOutlineRoom, resolveOutlineCaret, resolveOutlineMathSelection } from './room';
import { createOutlineSearch, outlineSearch } from './search';
import { createOutlineTableControls } from './table-controls';
import { createOutlineImageControls } from './image-controls';
import { createOutlineAttachmentControls } from './attachment-controls';
import { createOutlineVideoControls } from './video-controls';
import { setChecklistVisibilityPreferences } from './checklist-view';
import { createOutlineLinkControls } from './link-controls';
import { setOutlineTogglePreferences } from './toggle-view';
import { createOutlineMathControls } from './math-controls';
import { createOutlineMentionControls } from './mention-controls';
import { setOutlineEmojiResolver } from './emoji';
import { createOutlineEmojiControls } from './emoji-controls';
import { setOutlineEmbedPreview } from './embed';
import { createOutlineEmbedControls } from './embed-controls';
import { createOutlineUrlPaste } from './paste-url';
import { expandOutlinePlaceholderSelection, fillOutlinePlaceholder, selectOutlinePlaceholder } from './placeholder';

export const buildId = __FOUNTAIN_OUTLINE_BUILD__;
const codeHighlight = createSyntaxHighlightPlugin({ lineNumbers: false });

function copyOutlineContent(node, newOutlineId) {
  if (node.type.name === 'outline_image' && node.attrs.assetMarks?.some(mark => mark.type === 'comment'))
    return node.withAttrs({ ...node.attrs, assetMarks: node.attrs.assetMarks.filter(mark => mark.type !== 'comment') });
  if (node.marks.some(mark => mark.type.name === 'outline_comment'))
    return node.withMarks(node.marks.filter(mark => mark.type.name !== 'outline_comment'));
  const children = node.content.map(child => copyOutlineContent(child, newOutlineId));
  const copy = children.some((child, index) => child !== node.content[index]) ? node.copy(children) : node;
  if (node.type.name === 'task_list') return copy.withAttrs({ ...copy.attrs, outlineChecklistId: newOutlineId() });
  if (node.type.name === 'outline_toggle') return copy.withAttrs({ ...copy.attrs, id: newOutlineId() });
  if (node.type.name === 'outline_mention') return copy.withAttrs({ ...copy.attrs, id: newOutlineId() });
  return copy;
}

/** Mount Fountain over an existing Outline document. The caller owns the room and connection. */
export function mountOutlineRoom(host, { room, editable = false, connected = true, nonce, openComment, onCommentOrder, onBodyEmptyChange,
  uploadAttachment, getVideoDimensions, allowPdfPreviews = false, createBlockId, checklistVisibility, toggleVisibility,
  searchDocuments, searchMentions, mentionActorId, resolveEmojiGlyph, searchEmoji, renderEmbedPreview, canPasteEmbed, highlightColors = [] }) {
  const doc = readOutlineRoom(room);
  const origin = Symbol('fountain-outline');
  const untrackedOrigin = Symbol('fountain-outline-untracked');
  const history = createOutlineUndoManager(room, origin);
  const fragment = room.getXmlFragment('default');
  const owner = host.ownerDocument;
  const newOutlineId = createBlockId ?? (() => owner.defaultView.crypto.randomUUID());
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const formatting = owner.createElement('span');
  formatting.className = 'fountain-outline-formatting';
  formatting.setAttribute('role', 'group');
  formatting.setAttribute('aria-label', 'Text formatting');
  const formatButtons = [['strong', 'Bold', 'B'], ['em', 'Italic', 'I'], ['underline', 'Underline', 'U'],
    ['highlight', 'Highlight', 'Shift+H']].map(([mark, label, key]) => {
    const button = owner.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.outlineFormat = mark;
    button.setAttribute('aria-keyshortcuts', 'Control+' + key + ' Meta+' + key);
    formatting.append(button);
    return { mark, button };
  });
  const highlightColor = owner.createElement('select');
  highlightColor.setAttribute('aria-label', 'Highlight color');
  for (const [value, name] of [['', 'Highlight color'], ['default', 'Default'], ...highlightColors.map(({ hex, name }) => [hex, name])]) {
    const option = owner.createElement('option');
    option.value = value;
    option.textContent = name;
    option.disabled = !value;
    highlightColor.append(option);
  }
  highlightColor.value = '';
  formatting.append(highlightColor);
  const blockFormatting = owner.createElement('span');
  blockFormatting.className = 'fountain-outline-formatting';
  blockFormatting.setAttribute('role', 'group');
  blockFormatting.setAttribute('aria-label', 'Block formatting');
  const blockStyle = owner.createElement('select');
  blockStyle.setAttribute('aria-label', 'Block style');
  const blockStyles = new Map([
    ['paragraph', ['Paragraph', 'paragraph', {}]],
    ...[1, 2, 3, 4, 5, 6].map(level => ['heading-' + level, ['Heading ' + level, 'heading', { level }]]),
  ]);
  for (const [value, label] of [['', 'Block style'], ...[...blockStyles].map(([key, [name]]) => [key, name])]) {
    const option = owner.createElement('option');
    option.value = value;
    option.textContent = label;
    option.disabled = !value;
    blockStyle.append(option);
  }
  blockFormatting.append(blockStyle);
  const listButtons = [['bullet', 'bullet_list', 'Bulleted list'], ['ordered', 'ordered_list', 'Numbered list'],
    ['task', 'task_list', 'Task list']].map(([kind, type, label]) => {
    const button = owner.createElement('button');
    button.type = 'button';
    button.textContent = label;
    blockFormatting.append(button);
    return { kind, type, button };
  });
  const addCode = owner.createElement('button');
  addCode.type = 'button';
  addCode.textContent = 'Insert code block';
  blockFormatting.append(addCode);
  const noticeToggle = owner.createElement('button');
  noticeToggle.type = 'button';
  noticeToggle.textContent = 'Callout';
  const noticeStyle = owner.createElement('select');
  noticeStyle.setAttribute('aria-label', 'Callout style');
  for (const [value, label] of [['', 'Callout style'], ...noticeStyles]) {
    const option = owner.createElement('option');
    option.value = value;
    option.textContent = label;
    option.disabled = !value;
    noticeStyle.append(option);
  }
  noticeStyle.hidden = true;
  blockFormatting.append(noticeToggle, noticeStyle);
  const sectionToggle = owner.createElement('button');
  sectionToggle.type = 'button';
  sectionToggle.textContent = 'Collapsible section';
  blockFormatting.append(sectionToggle);
  const codeControls = owner.createElement('span');
  codeControls.className = 'fountain-outline-formatting fountain-outline-code-controls';
  codeControls.setAttribute('role', 'group');
  codeControls.setAttribute('aria-label', 'Code block');
  const language = owner.createElement('input');
  language.setAttribute('aria-label', 'Code language');
  language.placeholder = 'Plain text';
  const languageLabel = owner.createElement('label');
  languageLabel.append('Language ', language);
  const wrap = owner.createElement('button');
  wrap.type = 'button';
  wrap.textContent = 'Wrap code';
  codeControls.append(languageLabel, wrap);
  let selectedCode, selectedTask, selectedNotice, selectedSection;
  const comment = owner.createElement('button');
  comment.type = 'button';
  comment.className = 'fountain-outline-comment-action';
  comment.textContent = 'Comment on selection';
  let startComment;
  const surface = owner.createElement('div');
  surface.dataset.outlinePdfPreviews = String(allowPdfPreviews);
  const style = owner.createElement('style');
  const prepared = new WeakMap();
  const remoteCarets = new WeakMap();
  let compatible = true, context, view, mathHistory, plainPasteUntil = 0;
  const authorize = new Plugin({
    props: {
      handleKeyDown(activeEditor, event) {
        const { selection } = activeEditor.state;
        if (event.isComposing || event.altKey) return false;
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && event.key.toLowerCase() === 'v') plainPasteUntil = event.shiftKey ? Date.now() + 1000 : 0;
        if (urlPaste.handleKeyDown(event)) return true;
        if (!modifier && mentions?.handleKeyDown(event)) return true;
        if (!modifier && !event.shiftKey && ['Backspace', 'Delete'].includes(event.key)
          && fillOutlinePlaceholder(activeEditor, '', event.key === 'Backspace')) return true;
        if (modifier && !event.shiftKey && event.key.toLowerCase() === 'k') return links.open();
        if (modifier && event.shiftKey && event.key.toLowerCase() === 'h' && !highlightColor.disabled)
          return toggleMark(activeEditor, 'highlight');
        if (selection.kind !== 'text' || !selection.isCollapsed) return false;
        if (selectedTask && !modifier && event.key === 'Tab')
          return withChecklistIds(() => event.shiftKey ? outdentListItem(activeEditor) : indentListItem(activeEditor));
        if (selectedTask && event.key === 'Enter' && !event.shiftKey) {
          if (modifier) return toggleTaskItem(activeEditor);
          if (selectedTask.childCount === 1 && !selectedTask.textContent)
            return withChecklistIds(() => outdentListItem(activeEditor));
        }
        if (!selectedCode || event.key !== 'Enter' || event.shiftKey || modifier) return false;
        const { node } = selectedCode;
        const last = node.content.at(-1);
        if (selection.path.at(-1) !== node.childCount - 1 || selection.from !== last?.text.length
          || !last.text.endsWith('\n')) return false;
        return insertOutlineBlock('paragraph');
      },
      handleClick(activeEditor, event) {
        if (selectOutlinePlaceholder(activeEditor, event)) return true;
        return activeEditor.editable && event.detail > 0 && !event.ctrlKey && !event.metaKey
          && Boolean(event.target.closest?.('a')?.closest('[data-fountain-text-path], [data-fountain-node="outline_mention"]'));
      },
      handleTextInput(activeEditor, _from, _to, text) {
        return fillOutlinePlaceholder(activeEditor, text);
      },
      handlePaste(activeEditor, event) {
        const plain = Date.now() < plainPasteUntil;
        plainPasteUntil = 0;
        const text = event.clipboardData?.getData('text/plain');
        if (text && !event.clipboardData.files.length && !event.clipboardData.getData('text/html')
          && fillOutlinePlaceholder(activeEditor, text)) return true;
        if (expandOutlinePlaceholderSelection(activeEditor)) return false;
        return !plain && urlPaste.paste(event, view.dom);
      },
      handlePasteDocument(activeEditor, document, transfer) {
        if (!insertDocument(activeEditor, transfer.move ? document : copyOutlineContent(document, newOutlineId))) return false;
        return activeEditor.dispatch(activeEditor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true));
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
        room.on('beforeTransaction', captureRemoteCaret);
        fragment.observeDeep(receive);
      },
      disconnect() {
        room.off('beforeTransaction', captureRemoteCaret);
        fragment.unobserveDeep(receive);
        context = undefined;
      },
      onLocalUpdate({ transaction }) {
        const apply = prepared.get(transaction);
        if (!apply) return;
        prepared.delete(transaction);
        const tracked = transaction.getMeta('addToHistory') !== false;
        const mathGroup = tracked ? outlineMathEditPath(transaction)?.join('.') : undefined;
        const standalone = !tracked || (!mathGroup && !isOutlineInlineTyping(transaction)
          && transaction.steps.some(step => !(step instanceof ReplaceTextStep)));
        if (standalone || mathHistory !== mathGroup) history.stopCapturing();
        apply(tracked ? origin : untrackedOrigin);
        if (standalone) history.stopCapturing();
        mathHistory = mathGroup;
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
    state: EditorState.create({ schema: outlineSchema, doc, plugins: [authorize, outlineSearch, codeHighlight, ...collaboration.plugins] }),
  });
  setOutlineEmojiResolver(editor, resolveEmojiGlyph);
  setOutlineEmbedPreview(editor, renderEmbedPreview);
  const hiddenChecklists = new Set();
  setChecklistVisibilityPreferences(editor, checklistVisibility ?? {
    isHidden: id => hiddenChecklists.has(id),
    setHidden: (id, hidden) => hidden ? hiddenChecklists.add(id) : hiddenChecklists.delete(id),
  });
  // A newly wrapped section starts open in the author’s view.
  const sectionFolds = new Map();
  const sectionPreferences = {
    isFolded: id => sectionFolds.get(id) ?? toggleVisibility?.isFolded(id),
    setFolded(ids, folded) {
      ids.forEach(id => sectionFolds.set(id, folded));
      toggleVisibility?.setFolded(ids, folded);
    },
  };
  setOutlineTogglePreferences(editor, sectionPreferences);
  const search = createOutlineSearch(host, editor, () => view.focus());
  const links = createOutlineLinkControls(owner, editor, fragment, () => view.focus(), searchDocuments);
  formatting.append(links.toggle);
  const math = createOutlineMathControls(owner, editor, fragment, () => view.focus());
  blockFormatting.append(math.toggle);
  const mentions = searchMentions && mentionActorId && createOutlineMentionControls(owner, editor, fragment, () => view.focus(), {
    actorId: mentionActorId, createId: newOutlineId, search: searchMentions,
  });
  if (mentions) formatting.append(mentions.toggle);
  const emojis = searchEmoji && createOutlineEmojiControls(owner, editor, fragment, () => view.focus(), searchEmoji);
  if (emojis) formatting.append(emojis.toggle);
  const tableControls = createOutlineTableControls(owner, editor, () => view.focus());
  blockFormatting.append(tableControls.toggle);
  let destroyed = false;
  async function uploadAtCaret(file, name, insert, inspect) {
    const caret = captureOutlineCaret(fragment, editor.state.doc, editor.state.selection);
    if (!caret || !uploadAttachment || !editor.editable) return;
    try {
      status.textContent = 'Uploading ' + name + '…';
      const [src, dimensions] = await Promise.all([uploadAttachment(file), inspect?.(file)]);
      if (destroyed) return;
      const insertion = resolveOutlineCaret(fragment, editor.state.doc, caret);
      if (!editor.editable || !insertion) {
        status.textContent = 'The insertion point is no longer available.';
        return;
      }
      editor.dispatch(editor.createTransaction().setSelection(insertion));
      if (insert(src, dimensions)) view.focus();
      else status.textContent = 'The ' + name + ' could not be inserted at this position.';
    } catch {
      if (!destroyed) status.textContent = 'Outline could not upload this ' + name + '.';
    }
  }
  const images = createOutlineImageControls(owner, editor, file => uploadAtCaret(file, 'image', src => {
    const image = outlineSchema.node('outline_image', { src });
    return editor.runCommandBatch(() => insertInlineAtom(editor, image, undefined, '', true)
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
  }), () => view.focus());
  function insertAssetBlock(type, attrs) {
    const { selection, doc, schema } = editor.state;
    const index = selection.path[0] + 1;
    const asset = schema.node(type, attrs);
    const inserted = index === doc.childCount ? [asset, schema.node('paragraph', {}, [schema.text('')])] : [asset];
    const transaction = editor.createTransaction().replace(index, index, inserted).setMeta(OUTLINE_PASTE, true);
    return editor.dispatch(transaction.setSelection(new NodeSelection(transaction.doc, [index])));
  }
  const embeds = createOutlineEmbedControls(owner, editor, fragment,
    attrs => insertAssetBlock('outline_embed', attrs), () => view.focus());
  blockFormatting.append(embeds.toggle);
  const urlPaste = createOutlineUrlPaste(owner, editor, fragment, canPasteEmbed, () => view.focus());
  const attachments = createOutlineAttachmentControls(owner, editor, file => uploadAtCaret(file, 'file', href =>
    insertAssetBlock('outline_attachment', { href, title: file.name, size: file.size, contentType: file.type || 'application/octet-stream' }),
  ), () => view.focus(), allowPdfPreviews);
  const videos = createOutlineVideoControls(owner, editor, file => uploadAtCaret(file, 'video', (src, dimensions) =>
    insertAssetBlock('outline_video', { src, title: file.name, ...dimensions }), getVideoDimensions,
  ), () => view.focus());
  if (uploadAttachment) blockFormatting.append(images.add, videos.add, attachments.add);
  let commentOrder = [];
  let bodyEmpty;
  function publishCommentOrder(document) {
    if (!onCommentOrder) return;
    const ids = new Set();
    document.descendants(node => {
      for (const mark of node.marks) if (mark.type.name === 'outline_comment') ids.add(mark.attrs.id);
      if (node.type.name === 'outline_image')
        for (const mark of node.attrs.assetMarks ?? []) if (mark.type === 'comment') ids.add(mark.attrs.id);
    });
    const next = [...ids];
    if (next.length === commentOrder.length && next.every((id, index) => id === commentOrder[index])) return;
    commentOrder = next;
    onCommentOrder(next);
  }
  const unsubscribe = editor.subscribe((state, transaction) => {
    if (transaction.docChanged) publishCommentOrder(state.doc);
    if (transaction.docChanged || transaction.selectionSet) updateCommentAction();
    if (transaction.docChanged || transaction.selectionSet || transaction.storedMarksSet) updateFormatting();
    if (transaction.docChanged || transaction.selectionSet) links.refresh();
    if (transaction.docChanged || transaction.selectionSet) math.refresh();
    if (transaction.docChanged || transaction.selectionSet) mentions?.refresh(transaction);
    if (transaction.docChanged || transaction.selectionSet) emojis?.refresh();
    if (transaction.docChanged || transaction.selectionSet) embeds.refresh();
    if (transaction.docChanged) urlPaste.refresh();
    if (transaction.docChanged || transaction.selectionSet) tableControls.refresh();
    if (transaction.docChanged || transaction.selectionSet) images.refresh();
    if (transaction.docChanged || transaction.selectionSet) attachments.refresh();
    if (transaction.docChanged || transaction.selectionSet) videos.refresh();
  });
  function updateFormatting() {
    const { doc, selection } = editor.state;
    const getBlockContext = path => {
      let node = doc, list, style, code, task, notice, section;
      for (const [depth, index] of path.entries()) {
        node = node.content[index];
        if (!node) break;
        if (node.type.name === 'heading') style = 'heading-' + node.attrs.level;
        else if (node.type.name === 'paragraph') style = 'paragraph';
        else if (node.type.name === 'bullet_list' || node.type.name === 'ordered_list' || node.type.name === 'task_list') list = node;
        else if (node.type.name === 'task_item') task = node;
        else if (node.type.name === 'code_block') code = { node, path: path.slice(0, depth + 1) };
        else if (node.type.name === 'outline_notice') notice = { node, path: path.slice(0, depth + 1) };
        else if (node.type.name === 'outline_toggle') section = node;
      }
      return { list, style, code, task, notice, section };
    };
    const start = getBlockContext(selection.nodePath ?? selection.path);
    const end = getBlockContext(selection.nodePath ?? selection.endPath);
    selectedCode = start.code && start.code.node === end.code?.node ? start.code : undefined;
    selectedTask = start.list?.type.name === 'task_list' && start.task === end.task ? start.task : undefined;
    selectedNotice = start.notice && start.notice.node === end.notice?.node ? start.notice : undefined;
    noticeToggle.setAttribute('aria-pressed', String(Boolean(selectedNotice)));
    noticeStyle.hidden = !selectedNotice;
    noticeStyle.value = noticeStyles.has(selectedNotice?.node.attrs.style) ? selectedNotice.node.attrs.style : '';
    selectedSection = start.section && start.section === end.section ? start.section : undefined;
    sectionToggle.setAttribute('aria-pressed', String(Boolean(selectedSection)));
    sectionToggle.disabled = selection.kind === 'cell' || !selectedSection && Boolean(start.section || end.section);
    for (const { mark, button } of formatButtons) {
      button.disabled = Boolean(start.code || end.code);
      button.setAttribute('aria-pressed', String(isMarkActive(editor, mark)));
    }
    highlightColor.disabled = Boolean(start.code || end.code);
    codeControls.hidden = !editor.editable || !selectedCode;
    if (selectedCode) {
      if (owner.activeElement !== language) language.value = selectedCode.node.attrs.language ?? '';
      wrap.setAttribute('aria-pressed', String(selectedCode.node.attrs.wrap));
    }
    blockStyle.value = start.style === end.style && blockStyles.has(start.style) ? start.style : '';
    blockStyle.disabled = !(start.style || end.style);
    for (const { type, button } of listButtons) {
      button.disabled = !start.style;
      button.setAttribute('aria-pressed', String(start.list === end.list && start.list?.type.name === type));
    }
  }
  function updateCommentAction() {
    comment.hidden = !startComment;
    comment.disabled = !compatible || !connected || !outlineCommentSelection(editor.state.selection);
  }
  function updateAccess() {
    editor.setEditable(compatible && connected && editable);
    search.refresh();
    links.refresh();
    math.refresh();
    mentions?.refresh();
    emojis?.refresh();
    embeds.refresh();
    urlPaste.refresh();
    tableControls.refresh();
    images.refresh();
    attachments.refresh();
    videos.refresh();
    updateCommentAction();
    formatting.hidden = !editor.editable;
    blockFormatting.hidden = !editor.editable;
    codeControls.hidden = !editor.editable || !selectedCode;
    status.removeAttribute('title');
    status.textContent = !compatible ? 'This Outline document contains content this editor cannot preserve.'
      : !connected ? 'Waiting for the Outline connection.'
        : editable ? 'Connected to Outline' : 'Connected to Outline in read-only mode';
    const { content } = editor.state.doc;
    const empty = !content.length || (content.length === 1 && content[0].type.name === 'paragraph'
      && content[0].content.every(child => child.isText && !child.text));
    if (bodyEmpty !== empty) {
      bodyEmpty = empty;
      onBodyEmptyChange?.(empty);
    }
  }
  function captureRemoteCaret(transaction) {
    if (transaction.local) return;
    const { doc, selection } = editor.state;
    const math = captureOutlineMathSelection(fragment, doc, selection);
    const caret = math ? undefined : captureOutlineCaret(fragment, doc, selection);
    if (math || caret) remoteCarets.set(transaction, { math, caret });
  }
  function receive(_events, transaction) {
    if (transaction.origin === origin || transaction.origin === untrackedOrigin) return;
    try {
      const latest = readOutlineRoom(room);
      const previous = remoteCarets.get(transaction);
      const selection = previous?.math ? resolveOutlineMathSelection(fragment, latest, previous.math)
        : resolveOutlineCaret(fragment, latest, previous?.caret);
      context?.applyRemoteDocument(latest, { origin: transaction.origin, selection });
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
  function applyFormatting(event) {
    const button = formatButtons.find(control => control.button === event.target);
    if (button && editor.editable) toggleMark(editor, button.mark);
  }
  function applyHighlightColor() {
    const value = highlightColor.value;
    highlightColor.value = '';
    if (value && editor.editable && setMark(editor, 'highlight', { color: value === 'default' ? null : value })) view.focus();
  }
  function keepFormattingSelection(event) {
    if (event.target.closest?.('button')) keepSelection(event);
  }
  function applyBlockStyle() {
    const selected = blockStyles.get(blockStyle.value);
    if (selected && editor.editable) {
      const [, type, attrs] = selected;
      if (setBlockType(editor, type, attrs)) view.focus();
    }
    updateFormatting();
  }
  function applyListStyle(event) {
    const list = listButtons.find(control => control.button === event.target);
    if (list && editor.editable && withChecklistIds(() => toggleList(editor, list.kind, 'list'))) view.focus();
  }
  function withChecklistIds(action) {
    return editor.runCommandBatch(() => {
      if (!action()) return false;
      const transaction = editor.createTransaction();
      const seen = new Set();
      editor.state.doc.descendants((node, path) => {
        if (node.type.name !== 'task_list') return;
        const id = node.attrs.outlineChecklistId;
        if (!id || seen.has(id)) transaction.setNodeAttrs(path, { outlineChecklistId: newOutlineId() });
        else seen.add(id);
      });
      return !transaction.docChanged || editor.dispatch(transaction);
    });
  }
  function keepListSelection(event) {
    if ([addCode, noticeToggle, sectionToggle].includes(event.target)
      || listButtons.some(({ button }) => button === event.target)) keepSelection(event);
  }
  function toggleSection() {
    if (!editor.editable || sectionToggle.disabled) return;
    const toggle = () => toggleBlockWrapper(editor, 'outline_toggle', 'wrapper');
    if (selectedSection) {
      if (toggle()) view.focus();
      return;
    }
    const { doc, selection } = editor.state;
    const range = blockSelectionRange(doc, selection);
    if (!range) return;
    const path = [...range.parentPath, range.from];
    const id = newOutlineId();
    sectionFolds.set(id, false);
    const created = editor.runCommandBatch(() => toggle()
      && getNodeAtPath(editor.state.doc, path).type.name === 'outline_toggle'
      && setNodeAttributes(editor, path, { id }));
    if (created) {
      sectionPreferences.setFolded([id], false);
      view.focus();
    } else sectionFolds.delete(id);
  }
  function toggleNotice() {
    if (toggleBlockWrapper(editor, 'outline_notice', 'wrapper')) view.focus();
  }
  function applyNoticeStyle() {
    if (selectedNotice && noticeStyles.has(noticeStyle.value)
      && setNodeAttributes(editor, selectedNotice.path, { style: noticeStyle.value })) view.focus();
  }
  function insertOutlineBlock(type) {
    const inserted = editor.runCommandBatch(() => insertBlock(editor, type)
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
    if (inserted) view.focus();
    return inserted;
  }
  function setCodeLanguage() {
    if (!selectedCode) return;
    // An explicit plain-text choice must survive Outline’s legacy null default.
    setNodeAttributes(editor, selectedCode.path, { language: language.value.trim() || 'text' });
    language.value = selectedCode.node.attrs.language ?? '';
  }
  function onCodeLanguageKey(event) {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      setCodeLanguage();
      view.focus();
    }
  }
  function destroy() {
    destroyed = true;
    surface.removeEventListener('click', handleCommentClick);
    surface.removeEventListener('keydown', handleCommentShortcut);
    comment.removeEventListener('mousedown', keepSelection);
    comment.removeEventListener('click', startSelectionComment);
    formatting.removeEventListener('mousedown', keepFormattingSelection);
    formatting.removeEventListener('click', applyFormatting);
    highlightColor.removeEventListener('change', applyHighlightColor);
    blockStyle.removeEventListener('change', applyBlockStyle);
    blockFormatting.removeEventListener('mousedown', keepListSelection);
    blockFormatting.removeEventListener('click', applyListStyle);
    noticeToggle.removeEventListener('click', toggleNotice);
    noticeStyle.removeEventListener('change', applyNoticeStyle);
    sectionToggle.removeEventListener('click', toggleSection);
    unsubscribe();
    links.destroy();
    mentions?.destroy();
    emojis?.destroy();
    urlPaste.destroy();
    search.destroy();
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
      [data-fountain-outline-build] .fountain-editor ol ol { list-style-type: lower-alpha; }
      [data-fountain-outline-build] .fountain-editor ol ol ol { list-style-type: lower-roman; }
      [data-fountain-outline-build] .fountain-editor pre[data-outline-code-wrap] > code {
        min-width: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      [data-fountain-outline-build] .fountain-outline-comment:not([data-outline-resolved]) {
        background: color-mix(in srgb, #f6c344 34%, transparent);
        text-decoration: underline #a66900;
      }
      [data-fountain-outline-build] .fountain-outline-comment[data-outline-draft] {
        text-decoration-style: dashed;
      }
      [data-fountain-outline-build] .fountain-outline-search-match { background: #ffe391; color: #262000; }
      [data-fountain-outline-build] .fountain-outline-search-current { background: #ffd166; box-shadow: inset 0 -2px #a66000; }
      [data-fountain-outline-build] .fountain-outline-find:not([hidden]) {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: .4rem .65rem;
        margin-block: .75rem;
      }
      [data-fountain-outline-build] .fountain-outline-find label { display: inline-flex; align-items: center; gap: .35rem; }
      [data-fountain-outline-build] .fountain-outline-find input:not([type="checkbox"]) { width: min(9rem, 35vw); }
      [data-fountain-outline-build] .fountain-outline-table-panel {
        margin-block: .75rem;
        padding: .65rem;
        border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
        border-radius: .45rem;
      }
      [data-fountain-outline-build] .fountain-outline-table-panel > :is(form, [role="group"]):not([hidden]) {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: .4rem .65rem;
        margin-block-end: .5rem;
      }
      [data-fountain-outline-build] .fountain-outline-table-panel label { display: inline-flex; align-items: center; gap: .35rem; }
      [data-fountain-outline-build] .fountain-outline-table-panel input[type="number"] { width: 4.5rem; }
      [data-fountain-outline-build] .fountain-outline-table-panel button:disabled { opacity: .55; }
      [data-fountain-outline-build] .fountain-outline-formatting:not([hidden]) {
        display: inline-flex;
        flex-wrap: wrap;
        gap: .25rem;
        margin-inline-start: .75rem;
      }
      [data-fountain-outline-build] :is(.fountain-outline-comment-action, .fountain-outline-find-toggle) {
        margin-inline-start: .75rem;
      }
      [data-fountain-outline-build] .fountain-outline-comment-action,
      [data-fountain-outline-build] .fountain-outline-find-toggle,
      [data-fountain-outline-build] .fountain-outline-find :is(button, input:not([type="checkbox"])),
      [data-fountain-outline-build] .fountain-outline-table-panel :is(button, input[type="number"]),
      [data-fountain-outline-build] .fountain-outline-formatting :is(button, select, input:not([type="checkbox"])) {
        padding: .3rem .6rem;
        border: 1px solid currentColor;
        border-radius: .3rem;
        color: inherit;
        font: inherit;
      }
      [data-fountain-outline-build] :is(.fountain-outline-comment-action, .fountain-outline-find button):disabled { opacity: .55; }
      [data-fountain-outline-build] .fountain-outline-formatting button[aria-pressed="true"] {
        background: color-mix(in srgb, currentColor 16%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-links {
        border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
        border-radius: .45rem;
        padding: .65rem;
        margin-block: .5rem;
        align-items: center;
      }
      [data-fountain-outline-build] .fountain-outline-suggestion-search { flex-basis: 100%; }
      [data-fountain-outline-build] .fountain-outline-mentions { align-items: center; margin-block: .5rem; }
      [data-fountain-outline-build] .fountain-outline-mentions[data-typed-mention] {
        position: fixed;
        z-index: 20;
        inline-size: max-content;
        max-inline-size: min(22rem, calc(100vw - 1rem));
        margin: 0;
        padding: .4rem;
        border: 1px solid var(--fountain-toolbar-border, #7d7899);
        border-radius: .45rem;
        background: var(--fountain-toolbar-background, Canvas);
        box-shadow: 0 .5rem 1.7rem #0002;
      }
      [data-fountain-outline-build] .fountain-outline-mention {
        padding: .03em .28em;
        border-radius: .3em;
        color: inherit;
        background: color-mix(in srgb, var(--fountain-accent) 13%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-emoji img {
        display: inline-block;
        inline-size: 1em;
        block-size: 1em;
        border-radius: 0;
        object-fit: contain;
        vertical-align: -.1em;
      }
      [data-fountain-outline-build] .fountain-outline-emoji-picker { margin-block: .5rem; }
      [data-fountain-outline-build] .fountain-outline-equation {
        align-items: center;
        margin-block: .5rem;
      }
      [data-fountain-outline-build] .fountain-outline-equation label { display: inline-flex; align-items: center; gap: .4rem; }
      [data-fountain-outline-build] .fountain-outline-equation textarea { max-width: 100%; font-family: monospace; }
      [data-fountain-outline-build] .fountain-outline-suggestion-search output { margin-inline-start: .5rem; }
      [data-fountain-outline-build] .fountain-outline-suggestion-search ul {
        list-style: none;
        padding: 0;
        margin-block: .35rem 0;
        max-height: 11rem;
        overflow: auto;
      }
      [data-fountain-outline-build] .fountain-outline-suggestion-search li {
        padding: .3rem .5rem;
        border-radius: .3rem;
        cursor: pointer;
      }
      [data-fountain-outline-build] .fountain-outline-suggestion-search small { opacity: .7; margin-inline-start: .4em; }
      [data-fountain-outline-build] .fountain-outline-suggestion-search li:is(:hover, [aria-selected="true"]) {
        background: color-mix(in srgb, currentColor 12%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-mentions[data-typed-mention] output:empty { position: absolute; }
      [data-fountain-outline-build] .fountain-outline-mentions[data-typed-mention] ul { margin: 0; }
      [data-fountain-outline-build] .fountain-outline-code-controls input { width: 8rem; }
      [data-fountain-outline-build] .fountain-outline-notice {
        --outline-notice-color: #4269c4;
        border-inline-start: .25rem solid var(--outline-notice-color);
        border-radius: .35rem;
        padding: .65rem 1rem;
        margin-block: .75rem;
        background: color-mix(in srgb, var(--outline-notice-color) 13%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-notice[data-outline-notice="warning"] { --outline-notice-color: #b36a0b; }
      [data-fountain-outline-build] .fountain-outline-notice[data-outline-notice="tip"] { --outline-notice-color: #8a59c1; }
      [data-fountain-outline-build] .fountain-outline-notice[data-outline-notice="success"] { --outline-notice-color: #2b8253; }
      [data-fountain-outline-build] .fountain-outline-notice-label {
        margin-block-end: .4rem;
        font-size: .8em;
        font-weight: 650;
        user-select: none;
      }
      [data-fountain-outline-build] .fountain-outline-notice-content > :first-child { margin-block-start: 0; }
      [data-fountain-outline-build] .fountain-outline-notice-content > :last-child { margin-block-end: 0; }
      [data-fountain-outline-build] .fountain-outline-toggle {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: start;
        gap: .4rem;
        margin-block: .45rem;
      }
      [data-fountain-outline-build] .fountain-outline-toggle > button {
        min-width: 2rem;
        min-height: 2rem;
        border: 1px solid transparent;
        border-radius: .3rem;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      [data-fountain-outline-build] .fountain-outline-toggle > button:is(:hover, :focus-visible) {
        border-color: color-mix(in srgb, currentColor 40%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-toggle-content > :first-child { margin-block-start: 0; }
      [data-fountain-outline-build] .fountain-outline-toggle[data-outline-folded] > .fountain-outline-toggle-content > [data-fountain-node] ~ * {
        display: none;
      }
      [data-fountain-outline-build] .fountain-outline-checklist > button {
        margin-block-end: .25rem;
        padding: .15rem .5rem;
        border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
        border-radius: .35rem;
        font: inherit;
        font-size: .8em;
        color: inherit;
        background: transparent;
        cursor: pointer;
      }
      [data-fountain-outline-build] .fountain-outline-checklist[data-outline-checklist-hidden] [data-type="task-list"] > [data-checked="true"] {
        display: none;
      }
      [data-fountain-outline-build] .fountain-outline-image {
        display: block;
        text-align: center;
        margin-block: .75rem;
      }
      [data-fountain-outline-build] .fountain-outline-image.is-inline-icon {
        display: inline-block;
        margin-block: 0;
        vertical-align: middle;
      }
      [data-fountain-outline-build] .fountain-outline-image img { display: inline-block; max-width: 100%; object-fit: contain; }
      [data-fountain-outline-build] .fountain-outline-image[data-outline-image-layout="full-width"] img { width: 100%; height: auto; }
      [data-fountain-outline-build] .fountain-outline-image[data-outline-image-layout$="-50"] { width: 50%; }
      [data-fountain-outline-build] .fountain-outline-image[data-outline-image-layout="right-50"] { margin-inline-start: auto; }
      [data-fountain-outline-build] .fountain-outline-image-caption { display: block; font-size: .875em; }
      [data-fountain-outline-build] .fountain-outline-attachment {
        border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
        border-radius: .55rem;
        padding: .7rem 1rem;
        margin-block: .8rem;
        background: color-mix(in srgb, currentColor 4%, transparent);
      }
      [data-fountain-outline-build] .fountain-outline-attachment__header { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1rem; }
      [data-fountain-outline-build] .fountain-outline-attachment__header span { font-size: .82em; }
      [data-fountain-outline-build] .fountain-outline-attachment__header a { margin-inline-start: auto; }
      [data-fountain-outline-build] .fountain-outline-attachment embed { display: block; width: 100%; margin-block-start: .6rem; }
      [data-fountain-outline-build] .fountain-outline-video {
        max-inline-size: 100%;
        margin: 1rem auto;
        text-align: center;
      }
      [data-fountain-outline-build] .fountain-outline-video > video:not([hidden]) { display: block; width: 100%; height: auto; object-fit: contain; }
      [data-fountain-outline-build] .fountain-outline-video > figcaption { padding: .35rem; }
      [data-fountain-outline-build] .fountain-outline-video > a { font-size: .875em; }
      [data-fountain-outline-build] .fountain-outline-video-details input[type="number"] { width: 5rem; }
      [data-fountain-outline-build] .fountain-outline-embed {
        margin: 1rem auto;
        border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
        border-radius: .45rem;
        overflow: hidden;
      }
      [data-fountain-outline-build] .fountain-outline-embed__source {
        padding: .4rem .65rem;
        font-size: .875em;
        overflow-wrap: anywhere;
      }
      [data-fountain-outline-build] .fountain-outline-embed-details input[type="number"] { width: 5rem; }
      [data-fountain-outline-build] .fountain-outline-pasted-link:not([hidden]) {
        position: fixed;
        z-index: 20;
        margin: 0;
        padding: .3rem;
        border: 1px solid var(--fountain-toolbar-border, #7d7899);
        border-radius: .45rem;
        background: var(--fountain-toolbar-background, Canvas);
        box-shadow: 0 .5rem 1.7rem #0002;
      }
      [data-fountain-outline-build] [data-outline-placeholder] {
        border-bottom: 1px dashed currentColor;
        background: color-mix(in srgb, var(--fountain-accent) 11%, transparent);
        cursor: text;
      }
      [data-fountain-outline-build] .fountain-outline-table-panel button[data-destructive] { color: #b83239; }
    `;
    owner.head.append(style);
    host.replaceChildren(status, formatting, blockFormatting, codeControls, comment, search.toggle, links.panel, math.panel,
      ...(mentions ? [mentions.panel] : []), ...(emojis ? [emojis.panel] : []), search.panel,
      tableControls.panel, images.file, images.panel, attachments.file, attachments.panel, videos.file, videos.panel,
      embeds.panel, surface, urlPaste.menu);
    view = new EditorView(surface, editor);
    view.dom.setAttribute('aria-label', 'Fountain document body');
    mentions?.attach(view.dom);
    surface.addEventListener('click', handleCommentClick);
    surface.addEventListener('keydown', handleCommentShortcut);
    comment.addEventListener('mousedown', keepSelection);
    comment.addEventListener('click', startSelectionComment);
    formatting.addEventListener('mousedown', keepFormattingSelection);
    formatting.addEventListener('click', applyFormatting);
    highlightColor.addEventListener('change', applyHighlightColor);
    blockStyle.addEventListener('change', applyBlockStyle);
    blockFormatting.addEventListener('mousedown', keepListSelection);
    blockFormatting.addEventListener('click', applyListStyle);
    noticeToggle.addEventListener('click', toggleNotice);
    noticeStyle.addEventListener('change', applyNoticeStyle);
    sectionToggle.addEventListener('click', toggleSection);
    addCode.addEventListener('click', () => insertOutlineBlock('code_block'));
    language.addEventListener('change', setCodeLanguage);
    language.addEventListener('keydown', onCodeLanguageKey);
    wrap.addEventListener('mousedown', keepSelection);
    wrap.addEventListener('click', () => {
      if (selectedCode) setNodeAttributes(editor, selectedCode.path, { wrap: !selectedCode.node.attrs.wrap });
    });
    updateAccess();
    updateFormatting();
    publishCommentOrder(doc);
    host.dataset.fountainOutlineBuild = buildId;
    return {
      destroy,
      setSearchQuery: search.setUrlQuery,
      openFindAndReplace: search.open,
      readDocument() {
        return compatible && connected && editable ? writeOutlineDocument(editor.state.doc) : undefined;
      },
      insertTemplate(value) {
        if (!editor.editable) return false;
        try {
          const template = copyOutlineContent(readOutlineDocument(value), newOutlineId);
          const applied = editor.runCommandBatch(() => insertDocument(editor, template)
            && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
          if (applied) view.focus();
          return applied;
        } catch {
          return false;
        }
      },
      restoreDocument(value) {
        if (!editor.editable) return false;
        const before = editor.state.doc;
        try {
          const saved = readOutlineDocument(value);
          if (saved.eq(before)) return true;
          const content = [...saved.content];
          let prefix = 0;
          while (prefix < before.childCount && content[prefix]?.eq(before.content[prefix])) {
            content[prefix] = before.content[prefix];
            prefix++;
          }
          let oldLast = before.childCount - 1;
          for (let index = content.length - 1; index >= prefix && oldLast >= prefix && content[index].eq(before.content[oldLast]); index--, oldLast--)
            content[index] = before.content[oldLast];
          return editor.dispatch(editor.createTransaction().replaceDocument(saved.copy(content)).setMeta(OUTLINE_REVISION, true));
        } catch {
          return false;
        }
      },
      focus() {
        if (editor.editable) view.focus('start');
      },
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
