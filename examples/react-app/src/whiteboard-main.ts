import { EditorView, isMarkActive, setBlockType, toggleList, toggleMark } from 'fountainjs-editor';
import { addWhiteboardItem, canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, createWhiteboardCardEditor, openWhiteboard,
  redoWhiteboard, removeWhiteboardItems, undoWhiteboard, updateWhiteboardCard, whiteboardItems,
  type WhiteboardCard, type WhiteboardPen } from 'fountainjs-editor/whiteboard';
import { mountWhiteboard, type WhiteboardTool } from 'fountainjs-editor/whiteboard/dom';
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
const dialog = byId<HTMLDialogElement>('rich-card-dialog');
const richError = byId('rich-card-error');
const richTools = dialog.querySelector<HTMLElement>('.rich-card-tools')!;
const formatControls = [...dialog.querySelectorAll<HTMLButtonElement>('[data-card-mark]')];
const drawingTools = [...document.querySelectorAll<HTMLButtonElement>('[data-tool]')];
const inkColor = byId<HTMLSelectElement>('ink-color');
const inkWidth = byId<HTMLSelectElement>('ink-width');
let selected: readonly string[] = [];
let inspected: WhiteboardCard | undefined;
let draft: { card: WhiteboardCard; view: EditorView; baseline: EditorView['editor']['state']['doc']; release: () => void } | undefined;

const board = mountWhiteboard(stage, editor, {
  onSelectionChange(ids) {
    selected = ids;
    refresh();
  },
  onEditCard() { focusCardDetails(); },
});

function focusCardDetails() {
  if (inspected?.body) showRichCard();
  else field<HTMLTextAreaElement>('text').focus();
}

function showRichCard() {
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
  draft = { card, view, baseline: text.state.doc, release: text.subscribe(updateFormatting) };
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
  const { card, view, release } = draft;
  draft = undefined;
  release();
  view.destroy();
  view.editor.destroy();
  dialog.close();
  board.focus(card.id);
}

byId('format-card').onclick = showRichCard;
byId('rich-card-cancel').onclick = closeRichCard;
dialog.oncancel = event => {
  event.preventDefault();
  closeRichCard();
};

byId('rich-card-save').onclick = () => {
  if (!draft) return;
  const { card, view, baseline } = draft;
  const current = whiteboardItems(editor.state.doc).find(item => item.kind !== 'connector' && item.id === card.id) as WhiteboardCard | undefined;
  if (!editor.editable || !current || current.text !== card.text || JSON.stringify(current.body) !== JSON.stringify(card.body)) {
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
  const cards = new Map(items.flatMap(item => item.kind === 'connector' || item.kind === 'stroke' ? [] : [[item.id, item]]));
  const card = selected.length === 1 ? cards.get(selected[0]) : undefined;
  if (card !== inspected) {
    inspected = card;
    if (card) {
      field('text').value = card.body ? '' : card.text;
      field('color').value = card.color;
      field('width').value = String(card.width);
      field('height').value = String(card.height);
    }
  }
  form.hidden = !card;
  byId('plain-card-text').hidden = !!card?.body;
  byId('format-card').hidden = !editor.editable && !card?.body;
  byId('format-card').textContent = card?.body ? (editor.editable ? 'Edit text' : 'Read text') : 'Format text';
  form.querySelector('fieldset')!.disabled = !editor.editable;
  byId('selection').textContent = card ? (editor.editable ? 'Edit and apply changes to this card.' : 'Viewing a card.')
    : selected.length ? `${selected.length} ${selected.every(id => cards.has(id)) ? 'cards' : 'objects'} selected` : 'Select a card to edit its details.';
  byId<HTMLButtonElement>('connect').disabled = !editor.editable || selected.length !== 2 || !selected.every(id => cards.has(id));
  const inspect = byId<HTMLButtonElement>('inspect');
  inspect.disabled = !card || (!editor.editable && !card.body);
  inspect.textContent = editor.editable ? 'Card details' : 'Read card';
  byId<HTMLButtonElement>('delete').disabled = !editor.editable || !selected.length;
  byId<HTMLButtonElement>('undo').disabled = !canUndoWhiteboard(editor);
  byId<HTMLButtonElement>('redo').disabled = !canRedoWhiteboard(editor);
  byId<HTMLInputElement>('open').disabled = !editor.editable;
  document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(button => { button.disabled = !editor.editable; });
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
    const label = (id: string) => cards.get(id)?.text.trim().split('\n')[0] || 'Untitled card';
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

function newCardPosition(width: number, height: number) {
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
    if (addWhiteboardItem(editor, { kind, id, ...newCardPosition(width, height), width, height, text, color, body })) {
      board.select([id]);
      board.focus(id);
      focusCardDetails();
      if (!body) field<HTMLTextAreaElement>('text').select();
      message.textContent = `${text} added.`;
    }
  };
}

byId('connect').onclick = () => {
  if (selected.length !== 2) return;
  const [from, to] = selected;
  if (addWhiteboardItem(editor, { kind: 'connector', id: crypto.randomUUID(), from, to })) {
    message.textContent = 'Cards connected.';
    board.focus(to);
  }
};
byId('inspect').onclick = focusCardDetails;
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

byId('download').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(editor.getJSON())], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'launch-plan.fountain-board.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const input = byId<HTMLInputElement>('open');
let latestFile = 0;
input.onchange = async () => {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const request = ++latestFile;
  try {
    if (file.size > 6_000_000) throw new Error('This file exceeds the board size limit.');
    const source = await file.text();
    if (request !== latestFile) return;
    if (!openWhiteboard(editor, source)) throw new Error('The board could not be opened. The current plan was kept.');
    board.select([]);
    board.fit();
    message.textContent = 'Board opened.';
  } catch (error) {
    if (request === latestFile) message.textContent = error instanceof Error ? error.message : 'The board could not be opened.';
  }
};
