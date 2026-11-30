# Whiteboard

The optional whiteboard surface uses Fountain's document model, transactions,
and undo history to edit a spatial plan. The launch planning demo illustrates
the complete flow from adding a note to downloading and reopening an editable
board. Run the development site and open `/whiteboard.html`.
[Demo source](../examples/react-app/whiteboard.html)

## Mount a board

```ts
import { createWhiteboard } from 'fountainjs-editor/whiteboard';
import { mountWhiteboard } from 'fountainjs-editor/whiteboard/dom';
import 'fountainjs-editor/whiteboard/styles.css';

const editor = createWhiteboard({ items: [
  { kind: 'note', id: 'brief', x: 48, y: 48, width: 200, height: 120,
    text: 'Confirm the launch date.', color: 'sun' },
  { kind: 'rectangle', id: 'review', x: 340, y: 48, width: 180, height: 100,
    text: 'Editorial review', color: 'lilac' },
  { kind: 'connector', id: 'handoff', from: 'brief', to: 'review' },
] });
const stage = document.querySelector<HTMLElement>('#stage')!;
const view = mountWhiteboard(stage, editor, {
  onSelectionChange: ids => console.log(ids),
});
view.fit();

// On unmount
view.destroy();
editor.destroy();
```

The host supplies a labelled stage, tool controls, and any inspector or
file controls. Card buttons expose their selected state to assistive technology.
Use `onEditCard` to open the host's card editor with F2. The demo shows how to
offer connector actions as text controls alongside the drawing and how to
enable multiple selection on touch screens.

## Save and edit

- `editor.getJSON()` returns the editable board. Store this JSON with your
  application's own identity and revision policy. Camera and selection belong
  to the view and stay out of the saved file.
- `parseWhiteboard(source)` validates JSON boards on a server or in a
  browser. It accepts the earlier version 1 files with plain card labels.
  Saved boards use version 2. The schema accepts up to 300 objects and requires unique
  IDs, bounded card geometry, and valid connector endpoints. `openWhiteboard`
  applies a valid file to the current editor in one undoable operation.
- `addWhiteboardItem`, `updateWhiteboardCard`, `moveWhiteboardCards`,
  and `removeWhiteboardItems` write model transactions. A move keeps
  connections attached to the same IDs. Deleting a card removes its attached
  connections in the same transaction. Set `editable: false` for a reader.
- Each drag commits once. Use `undoWhiteboard` and `redoWhiteboard` for
  history controls. The demo keeps the model and the file format outside the
  React bundle and uses only the optional DOM entry and stylesheet for the view.

## Formatted text and document cards

Choose **Format text** on a plain card or **Edit text** on a formatted
card. A document card starts with an editable heading and paragraph. The demo
opens a separate editor for the text, so typing and undo stay in the draft.
**Save text** writes one board history entry and **Cancel** discards the draft.
Readers can open a formatted card's full text even when it exceeds the space
on the canvas.

Hosts can call `createWhiteboardCardEditor(card.body ?? card.text)` to create
the draft, mount it with `EditorView`, and pass its JSON to
`updateWhiteboardCard(board, card.id, { body: draft.getJSON() })` when they
save. Destroy the draft when the edit ends. Canvas connections still reference
the card's ID. For formatted cards, `whiteboardItems` returns a structured
`body` and a derived plain `text` label. Use `body` to update that content.

The card schema supports paragraphs, headings, bullet and numbered lists,
line breaks, bold, italic, underline, and strikethrough. It bounds each body
to 2,400 text characters, 110 nodes and marks, and 5,200 serialized characters.
Board files with unsupported constructs fail validation without replacing the
current board. Clipboard verification covers a supported HTML fragment.
Embedded full editor documents, custom shapes, real-time
board collaboration, and assistive-technology qualification
remain open.

## Drawing

Choose **Pen**, pick a color and width, and drag on the canvas. A tap
creates a dot. From the keyboard, focus the canvas in Pen mode and press
Enter to start at its center. Use arrow keys to draw, Shift and the arrow
keys for longer steps, Enter to finish, or Escape to cancel.

Switch to **Select** to move ink, or select a stroke from the **Drawings**
list and use arrow keys or Delete. The **Eraser** removes entire strokes
and collects the strokes hit during one gesture into one undoable edit.
Read-only mode disables drawing and erasing.

In a host, call `view.setTool('pen')` or `view.setTool('eraser')`, and set
the pen with `view.setPen({ color: 'teal', width: 4 })`. Strokes have a
stable ID, up to 256 integer point pairs, a palette color, and a line
width. Long gestures are sampled to fit that bound. The JSON file keeps
points in board coordinates. Use `moveWhiteboardItems` to move cards and
strokes together in one transaction.

## Images

Use **+ Image**, drop a file on the canvas, or paste a copied image while
the canvas has focus. The demo imports PNG, JPEG, and WebP files as one
undoable edit per batch. Select an image to enter a description and set its
size. Images can move with cards and serve as connector endpoints. Their
original bytes travel in the board JSON so reopening requires no separate
asset server.

Hosts can call `prepareWhiteboardImage(bytes)` and supply its result as
the `asset` of an image passed to `addWhiteboardItem`. The headless model
checks the raster signature and dimensions, up to 512 KiB and 12 million
pixels per image, with a total of 2 MiB and 24 million pixels per board.
The browser demo also checks that the images can be decoded before inserting
them or replacing the current board. `updateWhiteboardImage` changes the
description or box while preserving the asset.

## Export an image of the board

**Download SVG** and **Download PNG** capture the whole committed board,
including objects outside the current viewport. The download contains
formatted card text, connectors, ink, and embedded images. It excludes
selection outlines, toolbars, and changes still in progress. The separate
**Download board** action keeps the editable Fountain JSON.

Call `view.exportSVG(title?)` for a standalone SVG string, or
`await view.exportPNG({ title, scale })` for a PNG blob. Both methods use
the mounted board's browser text layout. Text wraps and clips to each card
box. SVG stores text as text and uses fonts available to the viewer.
PNG defaults to 2× and scales down to stay within 4,096 pixels per side
and eight million pixels in total. Both formats are available in read-only mode.
