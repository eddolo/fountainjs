import { EditorView, isMarkActive, setBlockType, toggleList, toggleMark } from 'fountainjs-editor';
import { addWhiteboardItem, canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, createWhiteboardCardEditor, exportWhiteboardJSON, openWhiteboard, parseWhiteboard,
  prepareWhiteboardImage, redoWhiteboard, removeWhiteboardItems, undoWhiteboard, updateWhiteboardCard, updateWhiteboardCustomShape, updateWhiteboardDocumentFrame, updateWhiteboardImage, whiteboardItems,
  WHITEBOARD_FILE_CHARACTER_LIMIT, WHITEBOARD_IMAGE_BYTE_LIMIT, type WhiteboardCard, type WhiteboardCustomShape, type WhiteboardDocumentFrame, type WhiteboardImage, type WhiteboardPen } from 'fountainjs-editor/whiteboard';
import { mountWhiteboard, type WhiteboardTool } from 'fountainjs-editor/whiteboard/dom';
import { createBoardDocuments } from './whiteboard-documents';
import { approvalLabel, approvalType, mountApprovalShape, renderApprovalArtwork } from './whiteboard-approval';
import 'fountainjs-editor/whiteboard/styles.css';
import './whiteboard.css';

const editor = createWhiteboard({ items: [
  { kind: 'note', id: 'brief', x: 32, y: 42, width: 175, height: 124, text: 'Launch brief\nConfirm the audience and the date.', color: 'sun' },
  { kind: 'rectangle', id: 'review', x: 294, y: 48, width: 178, height: 109, text: 'Editorial review\nResolve open questions', color: 'lilac' },
  { kind: 'ellipse', id: 'release', x: 551, y: 48, width: 175, height: 108, text: 'Release ready', color: 'mint' },
  { kind: 'note', id: 'support', x: 296, y: 247, width: 198, height: 126, text: 'Support handoff\nShare the changelog and FAQs.', color: 'plain' },
  { kind: 'connector', id: 'brief-review', from: 'brief', to: 'review' },
  { kind: 'connector', id: 'review-release', from: 'review', to: 'release' },
  { kind: 'connector', id: 'review-support', from: 'review', to: 'support' },
] });

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = byId<HTMLFormElement>('card-form');
const field = <T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(name: string) => form.elements.namedItem(name) as T;
const message = byId('board-status');
const stage = byId('stage');
const imageForm = byId<HTMLFormElement>('board-image-form');
const imageChooser = byId<HTMLInputElement>('board-image-input');
const imageDescription = imageForm.elements.namedItem('description') as HTMLTextAreaElement;
const imageWidth = imageForm.elements.namedItem('width') as HTMLInputElement;
const imageHeight = imageForm.elements.namedItem('height') as HTMLInputElement;
const customForm = byId<HTMLFormElement>('custom-shape-form');
const openShapeControls = byId<HTMLButtonElement>('open-shape-controls');
const customWidth = customForm.elements.namedItem('width') as HTMLInputElement;
const customHeight = customForm.elements.namedItem('height') as HTMLInputElement;
const frameForm = byId<HTMLFormElement>('document-frame-form');
const frameTitle = frameForm.elements.namedItem('title') as HTMLInputElement;
const frameWidth = frameForm.elements.namedItem('width') as HTMLInputElement;
const frameHeight = frameForm.elements.namedItem('height') as HTMLInputElement;
const frameAutoHeight = frameForm.elements.namedItem('autoHeight') as HTMLInputElement;
const updateFrameHeightLabel = () => { byId('frame-height-label').textContent = frameAutoHeight.checked ? 'Minimum height' : 'Frame height'; };
frameAutoHeight.onchange = updateFrameHeightLabel;
const documents = createBoardDocuments();
const dialog = byId<HTMLDialogElement>('rich-card-dialog');
const richError = byId('rich-card-error');
const richTools = dialog.querySelector<HTMLElement>('.rich-card-tools')!;
const formatControls = [...dialog.querySelectorAll<HTMLButtonElement>('[data-card-mark]')];
const drawingTools = [...document.querySelectorAll<HTMLButtonElement>('[data-tool]')];
const inkColor = byId<HTMLSelectElement>('ink-color');
const inkWidth = byId<HTMLSelectElement>('ink-width');
let selected: readonly string[] = [];
let inspected: WhiteboardCard | undefined;
let inspectedImage: WhiteboardImage | undefined;
let inspectedFrame: WhiteboardDocumentFrame | undefined;
let inspectedCustom: WhiteboardCustomShape | undefined;
let latestFile = 0;
let draft: { card: WhiteboardCard; view: EditorView; baseline: EditorView['editor']['state']['doc']; release: () => void;
  opener: HTMLElement | null } | undefined;

const board = mountWhiteboard(stage, editor, {
  onSelectionChange(ids) {
    selected = ids;
    refresh();
  },
  onEditCard() { focusCardDetails(); },
  mountDocument(frame, container, editable) { return documents.mount(frame, container, editable, () => board.closeDocument(true)); },
  mountCustomShape(shape, container, editable) { return mountApprovalShape(editor, shape, container, editable); },
  renderCustomShapeArtwork: renderApprovalArtwork,
  renderDocumentFrameArtwork: documents.artwork,
  clipboard: {
    serialize: documents.serialize,
    preparePaste: documents.preparePaste,
    onAction(action) {
      message.textContent = { copy: 'Board selection copied.', cut: 'Board selection cut.', paste: 'Board objects pasted.',
        rejected: 'The clipboard selection could not be transferred.' }[action];
    },
  },
});

function focusCardDetails(opener?: HTMLElement) {
  if (inspectedFrame) board.openDocument(inspectedFrame.id);
  else if (inspectedCustom) customWidth.focus();
  else if (inspectedImage) imageDescription.focus();
  else if (inspected?.body) showRichCard(opener);
  else field<HTMLTextAreaElement>('text').focus();
}

function showRichCard(opener = document.activeElement instanceof HTMLElement ? document.activeElement : null) {
  const editable = editor.editable;
  if (!inspected || (!editable && !inspected.body) || draft) return;
  const card = inspected;
  let text;
  try {
    text = createWhiteboardCardEditor(card.body ?? field<HTMLTextAreaElement>('text').value);
  } catch {
    message.textContent = 'This card has too many text blocks to open in the formatted editor.';
    return;
  }
  if (!editable) text.setEditable(false);
  const view = new EditorView(byId('rich-card-editor'), text, { ariaLabel: 'Formatted card text', dropCursor: false });
  const updateFormatting = () => {
    for (const button of formatControls) button.setAttribute('aria-pressed', String(isMarkActive(text, button.dataset.cardMark!)));
  };
  draft = { card, view, baseline: text.state.doc, release: text.subscribe(updateFormatting), opener };
  richError.textContent = '';
  updateFormatting();
  byId('rich-card-title').textContent = editable ? 'Edit card text' : 'Read card text';
  richTools.hidden = !editable;
  byId('rich-card-save').hidden = !editable;
  byId('rich-card-cancel').textContent = editable ? 'Cancel' : 'Close';
  dialog.showModal();
  view.focus();
}

function closeRichCard() {
  if (!draft) return;
  const { card, view, release, opener } = draft;
  draft = undefined;
  release();
  view.destroy();
  view.editor.destroy();
  dialog.close();
  if (opener?.isConnected && opener.checkVisibility() && !opener.matches(':disabled')) opener.focus();
  else board.focus(card.id);
}

const formatCard = byId('format-card');
formatCard.onclick = () => showRichCard(formatCard);
byId('rich-card-cancel').onclick = closeRichCard;
dialog.oncancel = event => {
  event.preventDefault();
  closeRichCard();
};

byId('rich-card-save').onclick = () => {
  if (!draft) return;
  const { card, view, baseline } = draft;
  const current = whiteboardItems(editor.state.doc).find(item => item.id === card.id);
  if (!editor.editable || !current || !('text' in current) || current.text !== card.text || JSON.stringify(current.body) !== JSON.stringify(card.body)) {
    richError.textContent = 'This card changed while the dialog was open. Your text is still here to copy.';
    return;
  }
  if (card.body && view.editor.state.doc.eq(baseline)) {
    closeRichCard();
    return;
  }
  if (!updateWhiteboardCard(editor, card.id, { body: view.editor.getJSON() })) {
    richError.textContent = 'Card text could not be saved. Shorten the text or simplify the layout, then try again.';
    return;
  }
  closeRichCard();
  message.textContent = 'Card text saved.';
};

function runTextCommand(command: (text: EditorView['editor']) => boolean) {
  if (draft) {
    command(draft.view.editor);
    draft.view.focus();
  }
}
richTools.addEventListener('mousedown', event => {
  if ((event.target as HTMLElement).closest('button')) event.preventDefault();
});
for (const button of formatControls) button.onclick = () => runTextCommand(text => toggleMark(text, button.dataset.cardMark!));
byId('card-heading').onclick = () => runTextCommand(text => setBlockType(text, 'heading', { level: 2 }));
byId('card-bullets').onclick = () => runTextCommand(text => toggleList(text, 'bullet'));
byId('card-numbered').onclick = () => runTextCommand(text => toggleList(text, 'ordered'));

function refresh() {
  const items = whiteboardItems(editor.state.doc);
  const shapes = new Map(items.flatMap(item => item.kind === 'connector' || item.kind === 'stroke' ? [] : [[item.id, item]]));
  const shape = selected.length === 1 ? shapes.get(selected[0]) : undefined;
  const image = shape?.kind === 'image' ? shape : undefined;
  const frame = shape?.kind === 'document-frame' ? shape : undefined;
  const custom = shape?.kind === 'custom' ? shape : undefined;
  const card = shape?.kind === 'image' || shape?.kind === 'document-frame' || shape?.kind === 'custom' ? undefined : shape;
  if (card !== inspected) {
    inspected = card;
    if (card) {
      field('text').value = card.body ? '' : card.text;
      field('color').value = card.color;
      field('width').value = String(card.width);
      field('height').value = String(card.height);
    }
  }
  if (image !== inspectedImage) {
    inspectedImage = image;
    if (image) {
      imageDescription.value = image.alt;
      imageWidth.value = String(image.width);
      imageHeight.value = String(image.height);
      byId('board-image-meta').textContent = `${image.name || 'Image'} · ${image.asset.pixelWidth} × ${image.asset.pixelHeight}`;
    }
  }
  if (frame && (!inspectedFrame || inspectedFrame.id !== frame.id || inspectedFrame.title !== frame.title
    || inspectedFrame.width !== frame.width || inspectedFrame.height !== frame.height || inspectedFrame.heightMode !== frame.heightMode)) {
    frameTitle.value = frame.title;
    frameWidth.value = String(frame.width);
    frameHeight.value = String(frame.height);
    frameAutoHeight.checked = frame.heightMode === 'auto';
    updateFrameHeightLabel();
  }
  inspectedFrame = frame;
  if (custom && (inspectedCustom?.id !== custom.id || inspectedCustom.width !== custom.width || inspectedCustom.height !== custom.height)) {
    customWidth.value = String(custom.width);
    customHeight.value = String(custom.height);
  }
  inspectedCustom = custom;
  form.hidden = !card;
  imageForm.hidden = !image;
  frameForm.hidden = !frame;
  customForm.hidden = !custom;
  openShapeControls.hidden = !editor.editable || custom?.shapeType !== approvalType || typeof custom.data.approved !== 'boolean';
  customForm.querySelector('fieldset')!.disabled = !editor.editable;
  frameForm.querySelector('fieldset')!.disabled = !editor.editable;
  imageForm.querySelector('fieldset')!.disabled = !editor.editable;
  byId('plain-card-text').hidden = !!card?.body;
  byId('format-card').hidden = !editor.editable && !card?.body;
  byId('format-card').textContent = card?.body ? (editor.editable ? 'Edit text' : 'Read text') : 'Format text';
  form.querySelector('fieldset')!.disabled = !editor.editable;
  byId('selection').textContent = image ? (editor.editable ? 'Edit the image description or its size on the canvas.' : 'Viewing an image.')
    : frame ? 'Open the attached document directly on the canvas.'
    : custom ? custom.label
    : card ? (editor.editable ? 'Edit and apply changes to this card.' : 'Viewing a card.')
    : selected.length ? `${selected.length} objects selected` : 'Select a card or image to edit its details.';
  byId<HTMLButtonElement>('connect').disabled = !editor.editable || selected.length !== 2 || !selected.every(id => shapes.has(id));
  const inspect = byId<HTMLButtonElement>('inspect');
  inspect.disabled = editor.editable ? !shape : !frame && !card?.body;
  inspect.textContent = frame ? 'Open document' : editor.editable ? (image ? 'Image details' : 'Card details') : 'Read card';
  if (custom && editor.editable) inspect.textContent = 'Shape details';
  byId<HTMLButtonElement>('delete').disabled = !editor.editable || !selected.length;
  byId<HTMLButtonElement>('undo').disabled = !canUndoWhiteboard(editor);
  byId<HTMLButtonElement>('redo').disabled = !canRedoWhiteboard(editor);
  byId<HTMLInputElement>('open').disabled = !editor.editable;
  byId<HTMLButtonElement>('add-image').disabled = !editor.editable;
  document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(button => { button.disabled = !editor.editable; });
  byId<HTMLButtonElement>('add-document-frame').disabled = !editor.editable;
  byId<HTMLButtonElement>('add-approval').disabled = !editor.editable;
  for (const button of drawingTools) {
    button.disabled = !editor.editable && button.dataset.tool !== 'select';
    button.setAttribute('aria-pressed', String(button.dataset.tool === board.tool));
  }
  inkWidth.disabled = inkColor.disabled = !editor.editable;

  const drawings = items.filter(item => item.kind === 'stroke');
  byId('drawings-section').hidden = !drawings.length;
  byId('drawings').replaceChildren(...drawings.map((stroke, index) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `Stroke ${index + 1} · ${stroke.color}, ${stroke.width} px`;
    button.setAttribute('aria-pressed', String(selected.includes(stroke.id)));
    button.onclick = () => {
      board.setTool('select');
      board.select([stroke.id]);
      board.focus();
    };
    row.append(button);
    return row;
  }));

  const list = byId('connections');
  const working = document.createDocumentFragment();
  for (const item of items) {
    if (item.kind !== 'connector') continue;
    const label = (id: string) => {
      const target = shapes.get(id);
      return target?.kind === 'image' ? target.alt || target.name || 'Image'
        : target?.kind === 'document-frame' ? target.title || 'Document frame'
        : target?.kind === 'custom' ? target.label
        : target?.text.trim().split('\n')[0] || 'Untitled card';
    };
    const name = `${label(item.from)} to ${label(item.to)}`;
    const row = document.createElement('li');
    const description = document.createElement('span');
    description.textContent = `${label(item.from)} → ${label(item.to)}`;
    row.append(description);
    if (editor.editable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove connection from ${name}`);
      remove.onclick = () => {
        if (removeWhiteboardItems(editor, new Set([item.id]))) {
          message.textContent = 'Connection removed.';
          board.focus();
        }
      };
      row.append(remove);
    }
    working.append(row);
  }
  if (!working.childNodes.length) {
    const row = document.createElement('li');
    row.textContent = 'No connections yet.';
    working.append(row);
  }
  list.replaceChildren(working);
}

editor.subscribe(refresh);
refresh();
board.fit();

for (const button of drawingTools) {
  button.onclick = () => {
    const tool = button.dataset.tool as WhiteboardTool;
    board.setTool(tool);
    refresh();
    board.focus();
    if (tool === 'pen') message.textContent = 'Pen ready. Drag on the canvas, or press Enter and use the arrow keys.';
    else if (tool === 'eraser') message.textContent = 'Drag the eraser over strokes to remove them.';
    else message.textContent = 'Select and move cards or strokes.';
  };
}
function setInk() {
  board.setPen({ color: inkColor.value as WhiteboardPen['color'], width: Number(inkWidth.value) as WhiteboardPen['width'] });
}
inkColor.onchange = inkWidth.onchange = setInk;

const multi = byId<HTMLButtonElement>('multi');
multi.onclick = () => {
  const enabled = multi.getAttribute('aria-pressed') !== 'true';
  multi.setAttribute('aria-pressed', String(enabled));
  board.setMultiSelect(enabled);
};

function newObjectPosition(width: number, height: number) {
  const centre = board.centre();
  const cards = whiteboardItems(editor.state.doc).filter(item => item.kind !== 'connector' && item.kind !== 'stroke');
  const origin = { x: Math.round(centre.x - width / 2), y: Math.round(centre.y - height / 2) };
  const gap = 20;
  for (const distance of [0, 1, 2, 3]) {
    for (const [column, row] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const x = origin.x + column * distance * (width + gap);
      const y = origin.y + row * distance * (height + gap);
      if (!cards.some(card => x < card.x + card.width + gap && x + width + gap > card.x
        && y < card.y + card.height + gap && y + height + gap > card.y)) return { x, y };
      if (distance === 0) break;
    }
  }
  return origin;
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-add]')) {
  button.onclick = () => {
    const kind = button.dataset.add as WhiteboardCard['kind'];
    const id = crypto.randomUUID();
    const color = kind === 'document' ? 'plain' : kind === 'note' ? 'sun' : kind === 'ellipse' ? 'mint' : 'lilac';
    const text = kind === 'document' ? 'New document' : kind === 'note' ? 'New note' : kind === 'ellipse' ? 'New milestone' : 'New step';
    const [width, height] = kind === 'document' ? [260, 175] : [170, 100];
    const body = kind === 'document' ? { type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] },
      { type: 'paragraph' },
    ] } : undefined;
    if (addWhiteboardItem(editor, { kind, id, ...newObjectPosition(width, height), width, height, text, color, body })) {
      board.select([id]);
      board.focus(id);
      focusCardDetails();
      if (!body) field<HTMLTextAreaElement>('text').select();
      message.textContent = `${text} added.`;
    }
  };
}

byId('add-document-frame').onclick = () => {
  const id = crypto.randomUUID(), documentId = crypto.randomUUID();
  const width = 465, height = 260;
  if (addWhiteboardItem(editor, { kind: 'document-frame', id, documentId, title: 'Launch checklist', heightMode: 'auto',
    ...newObjectPosition(width, height), width, height })) {
    documents.seed(documentId);
    board.fit();
    board.openDocument(id);
    message.textContent = 'Document frame added.';
  }
};

byId('add-approval').onclick = () => {
  const id = crypto.randomUUID(), width = 218, height = 142;
  if (addWhiteboardItem(editor, { kind: 'custom', shapeType: approvalType, id, label: approvalLabel(false),
    ...newObjectPosition(width, height), width, height, data: { approved: false } })) {
    board.select([id]);
    board.fit();
    board.focus(id);
    message.textContent = 'Approval card added.';
  }
};

customForm.onsubmit = event => {
  event.preventDefault();
  if (inspectedCustom && updateWhiteboardCustomShape(editor, inspectedCustom.id, {
    width: customWidth.valueAsNumber, height: customHeight.valueAsNumber,
  })) message.textContent = 'Shape resized.';
};

frameForm.onsubmit = event => {
  event.preventDefault();
  if (inspectedFrame && updateWhiteboardDocumentFrame(editor, inspectedFrame.id, {
    title: frameTitle.value, width: frameWidth.valueAsNumber, height: frameHeight.valueAsNumber,
    heightMode: frameAutoHeight.checked ? 'auto' : 'fixed',
  })) message.textContent = 'Document frame updated.';
};

byId('connect').onclick = () => {
  if (selected.length !== 2) return;
  const [from, to] = selected;
  if (addWhiteboardItem(editor, { kind: 'connector', id: crypto.randomUUID(), from, to })) {
    message.textContent = 'Cards connected.';
    board.focus(to);
  }
};
const inspectButton = byId('inspect');
inspectButton.onclick = () => focusCardDetails(inspectButton);
openShapeControls.onclick = () => {
  if (inspectedCustom && board.openCustomShape(inspectedCustom.id, openShapeControls)) stage.scrollIntoView({ block: 'nearest' });
};
byId('delete').onclick = () => {
  if (removeWhiteboardItems(editor, new Set(selected))) {
    message.textContent = 'Selected objects removed.';
    board.focus();
  }
};
byId('undo').onclick = () => { if (undoWhiteboard(editor)) board.focus(); };
byId('redo').onclick = () => { if (redoWhiteboard(editor)) board.focus(); };
byId('smaller').onclick = () => board.zoomTo(board.zoom / 1.25);
byId('bigger').onclick = () => board.zoomTo(board.zoom * 1.25);
byId('fit').onclick = () => board.fit();
byId<HTMLInputElement>('read-only').onchange = event => {
  editor.setEditable(!(event.currentTarget as HTMLInputElement).checked);
};

form.onsubmit = event => {
  event.preventDefault();
  if (!inspected) return;
  const id = inspected.id;
  const color = field('color').value as WhiteboardCard['color'];
  const text = inspected.body ? undefined : field('text').value;
  if (updateWhiteboardCard(editor, id, { text, color, width: field<HTMLInputElement>('width').valueAsNumber,
    height: field<HTMLInputElement>('height').valueAsNumber })) {
    message.textContent = 'Card updated.';
    board.focus(id);
  }
};
form.onkeydown = event => {
  if (event.key === 'Escape' && !event.isComposing) board.focus(inspected?.id);
};

imageForm.onsubmit = event => {
  event.preventDefault();
  if (!inspectedImage) return;
  const { id } = inspectedImage;
  if (updateWhiteboardImage(editor, id, { alt: imageDescription.value, width: imageWidth.valueAsNumber, height: imageHeight.valueAsNumber })) {
    message.textContent = 'Image details updated.';
    board.focus(id);
  }
};
imageForm.onkeydown = event => {
  if (event.key === 'Escape' && !event.isComposing) board.focus(inspectedImage?.id);
};

async function decodeBoardImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

async function addImages(files: readonly File[], at?: { x: number; y: number }) {
  if (!editor.editable || !files.length) return;
  const request = latestFile;
  message.textContent = 'Reading images…';
  try {
    let totalBytes = 0;
    let totalPixels = 0;
    const images: Array<Pick<WhiteboardImage, 'asset' | 'name' | 'width' | 'height'>> = [];
    for (const file of files) {
      totalBytes += file.size;
      if (file.size > WHITEBOARD_IMAGE_BYTE_LIMIT || totalBytes > 2 * 1024 * 1024) {
        throw new RangeError('Use images up to 512 KiB each and 2 MiB per board.');
      }
      const bytes = await file.arrayBuffer();
      if (request !== latestFile || !editor.editable) return;
      const asset = prepareWhiteboardImage(new Uint8Array(bytes));
      totalPixels += asset.pixelWidth * asset.pixelHeight;
      if (totalPixels > 24_000_000) throw new RangeError('These images exceed the board pixel limit.');
      const preview = await decodeBoardImage(asset.src);
      const scale = Math.min(1, 300 / preview.naturalWidth, 220 / preview.naturalHeight);
      images.push({ asset, name: (file.name || 'Pasted image').slice(0, 200),
        width: Math.max(48, Math.round(preview.naturalWidth * scale)),
        height: Math.max(48, Math.round(preview.naturalHeight * scale)) });
    }
    if (request !== latestFile || !editor.editable) return;
    const ids: string[] = [];
    const added = editor.runCommandBatch(() => images.every((image, index) => {
      const id = crypto.randomUUID();
      const position = index === 0 && at ? { x: Math.round(at.x - image.width / 2), y: Math.round(at.y - image.height / 2) }
        : newObjectPosition(image.width, image.height);
      if (!addWhiteboardItem(editor, { kind: 'image', id, alt: '', ...image, ...position })) return false;
      ids.push(id);
      return true;
    }));
    if (!added) throw new RangeError('The images do not fit within the board limits.');
    board.setTool('select');
    board.select(ids);
    board.focus(ids[0]);
    message.textContent = ids.length === 1 ? 'Image added. Select Image details to describe or resize it.' : `${ids.length} images added.`;
  } catch (error) {
    if (request === latestFile) message.textContent = error instanceof Error ? error.message : 'The images could not be read.';
  }
}

byId('add-image').onclick = () => imageChooser.click();
imageChooser.onchange = () => {
  const files = Array.from(imageChooser.files ?? []);
  imageChooser.value = '';
  void addImages(files);
};
stage.ondragover = event => {
  if (!(event.target as Element).closest('.fountain-board__document-editor') && event.dataTransfer?.types.includes('Files')) {
    event.preventDefault();
    event.dataTransfer.dropEffect = editor.editable ? 'copy' : 'none';
  }
};
stage.ondrop = event => {
  if (event.defaultPrevented || (event.target as Element).closest('.fountain-board__document-editor')) return;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!files.length) return;
  event.preventDefault();
  void addImages(files, board.pointAt(event.clientX, event.clientY));
};
stage.onpaste = event => {
  if (event.defaultPrevented || (event.target as Element).closest('.fountain-board__document-editor')) return;
  const files = Array.from(event.clipboardData?.files ?? []);
  if (!files.length) return;
  event.preventDefault();
  void addImages(files);
};

function downloadFile(data: Blob, filename: string) {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
byId('download').onclick = () => {
  try {
    const doc = editor.state.doc;
    const source = documents.serialize(exportWhiteboardJSON(doc));
    downloadFile(new Blob([source], { type: 'application/json' }), 'launch-plan.fountain-board.json');
  } catch (error) { message.textContent = (error as Error).message; }
};
for (const format of ['svg', 'png'] as const) {
  const button = byId<HTMLButtonElement>(`export-${format}`);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const scope = byId<HTMLSelectElement>('image-export-scope').value === 'selection' ? 'selection' : 'board';
      const title = scope === 'selection' ? 'Launch planning selection' : 'Launch planning board';
      const file = format === 'svg' ? new Blob([board.exportSVG(title, scope)], { type: 'image/svg+xml' }) : await board.exportPNG({ title, scope });
      downloadFile(file, `launch-plan${scope === 'selection' ? '-selection' : ''}.${format}`);
      message.textContent = `${scope === 'selection' ? 'Selection' : 'Board'} exported as ${format.toUpperCase()}.`;
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : 'The board could not be exported.';
    } finally { button.disabled = false; }
  };
}
const input = byId<HTMLInputElement>('open');
input.onchange = async () => {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const request = ++latestFile;
  try {
    if (file.size > WHITEBOARD_FILE_CHARACTER_LIMIT * 3) throw new Error('This file exceeds the board size limit.');
    const source = await file.text();
    const items = parseWhiteboard(source);
    for (const item of items) {
      if (request !== latestFile || !editor.editable) return;
      if (item.kind === 'image') {
        try { await decodeBoardImage(item.asset.src); }
        catch { throw new Error(`Could not display ${item.name || 'an embedded image'}.`); }
      }
    }
    if (request !== latestFile || !editor.editable) return;
    const imported = documents.prepareImport(source);
    if (!openWhiteboard(editor, imported.source)) throw new Error('The board could not be opened.');
    imported.commit();
    board.select([]);
    board.fit();
    message.textContent = 'Board opened.';
  } catch (error) {
    if (request === latestFile) {
      const reason = error instanceof Error ? error.message : 'The board could not be opened.';
      message.textContent = `${reason} The current plan was kept.`;
    }
  }
};
