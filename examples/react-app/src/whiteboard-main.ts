import { addWhiteboardItem, canRedoWhiteboard, canUndoWhiteboard, createWhiteboard, openWhiteboard,
  redoWhiteboard, removeWhiteboardItems, undoWhiteboard, updateWhiteboardCard, whiteboardItems,
  type WhiteboardCard } from 'fountainjs-editor/whiteboard';
import { mountWhiteboard } from 'fountainjs-editor/whiteboard/dom';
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
let selected: readonly string[] = [];
let inspected: WhiteboardCard | undefined;

const board = mountWhiteboard(stage, editor, {
  onSelectionChange(ids) {
    selected = ids;
    refresh();
  },
  onEditCard() { field<HTMLTextAreaElement>('text').focus(); },
});

function refresh() {
  const items = whiteboardItems(editor.state.doc);
  const cards = new Map(items.flatMap(item => item.kind === 'connector' ? [] : [[item.id, item]]));
  const card = selected.length === 1 ? cards.get(selected[0]) : undefined;
  if (card !== inspected) {
    inspected = card;
    if (card) {
      field('text').value = card.text;
      field('color').value = card.color;
      field('width').value = String(card.width);
      field('height').value = String(card.height);
    }
  }
  form.hidden = !card;
  form.querySelector('fieldset')!.disabled = !editor.editable;
  byId('selection').textContent = card ? (editor.editable ? 'Edit and apply changes to this card.' : 'Viewing a card.')
    : selected.length ? `${selected.length} cards selected` : 'Select a card to edit its details.';
  byId<HTMLButtonElement>('connect').disabled = !editor.editable || selected.length !== 2;
  byId<HTMLButtonElement>('inspect').disabled = !editor.editable || !card;
  byId<HTMLButtonElement>('delete').disabled = !editor.editable || !selected.length;
  byId<HTMLButtonElement>('undo').disabled = !canUndoWhiteboard(editor);
  byId<HTMLButtonElement>('redo').disabled = !canRedoWhiteboard(editor);
  byId<HTMLInputElement>('open').disabled = !editor.editable;
  document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(button => { button.disabled = !editor.editable; });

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

const multi = byId<HTMLButtonElement>('multi');
multi.onclick = () => {
  const enabled = multi.getAttribute('aria-pressed') !== 'true';
  multi.setAttribute('aria-pressed', String(enabled));
  board.setMultiSelect(enabled);
};

function newCardPosition(width: number, height: number) {
  const centre = board.centre();
  const cards = whiteboardItems(editor.state.doc).filter(item => item.kind !== 'connector');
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
    const color = kind === 'note' ? 'sun' : kind === 'ellipse' ? 'mint' : 'lilac';
    const text = kind === 'note' ? 'New note' : kind === 'ellipse' ? 'New milestone' : 'New step';
    const width = 170, height = 100;
    if (addWhiteboardItem(editor, { kind, id, ...newCardPosition(width, height), width, height, text, color })) {
      board.select([id]);
      board.focus(id);
      field<HTMLTextAreaElement>('text').focus();
      field<HTMLTextAreaElement>('text').select();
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
byId('inspect').onclick = () => field<HTMLTextAreaElement>('text').focus();
byId('delete').onclick = () => {
  if (removeWhiteboardItems(editor, new Set(selected))) {
    message.textContent = 'Selected cards and attached connections removed.';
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
  const text = field('text').value, color = field('color').value as WhiteboardCard['color'];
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
  const url = URL.createObjectURL(new Blob([JSON.stringify(editor.getJSON(), null, 2)], { type: 'application/json' }));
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
    if (file.size > 2_000_000) throw new Error('This file exceeds the board size limit.');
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
