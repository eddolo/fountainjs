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

- `exportWhiteboardJSON(editor.state.doc)` returns the editable board. Store this JSON with your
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

## Copy board objects

With the canvas focused, select objects and use your system's Copy, Cut, or
Paste shortcut. A selection carries its formatted cards, ink, embedded images,
custom shape data, and connections between selected objects. Paste places
the group near the center of the canvas, gives it new IDs, and selects the
copies. One undo removes the whole paste. Other text applications receive a
plain list of object labels. A reader can copy objects.

Use `exportWhiteboardSelection(doc, ids)` and `pasteWhiteboard(editor, source)`
for a host-managed clipboard. Document frames receive fresh document IDs.
The board view's `clipboard.serialize` and `clipboard.preparePaste` hooks let
the host validate and carry document contents it can share. The latter returns
a function that installs validated snapshots under the new IDs supplied in
`WhiteboardPasteResult.documents`. The launch demo uses these hooks so each
pasted document has its own editing history. A frame whose document content
was unavailable still shows its title. [Attachment example](../examples/react-app/src/whiteboard-documents.ts)

## Formatted text and document cards

Choose **Format text** on a plain card or **Edit text** on a formatted
card. A document card starts with an editable heading and paragraph. The demo
opens a separate editor for the text, so typing and undo stay in the draft.
**Save text** writes one board history entry and **Cancel** discards the draft.
Readers can open a formatted card's full text even when it exceeds the space
on the canvas.
Escape or Cancel returns focus to the control that opened the editor. Escape
also discards the draft.

Hosts can call `createWhiteboardCardEditor(card.body ?? card.text)` to create
the draft and mount it with `EditorView`. For an existing formatted card,
call `saveWhiteboardCardDraft(board, card.id, draft)` to commit its editing
operations as one board undo entry. Use `updateWhiteboardCard` with the draft's
JSON when first converting a plain card or supplying a snapshot. Destroy the
draft when the edit ends. Canvas connections still reference
the card's ID. For formatted cards, `whiteboardItems` returns a structured
`body` and a derived plain `text` label. Use `body` to update that content.

The card schema supports paragraphs, headings, bullet and numbered lists,
line breaks, bold, italic, underline, and strikethrough. It bounds each body
to 2,400 text characters, 110 nodes and marks, and 5,200 serialized characters.
Board files with unsupported constructs fail validation without replacing the
current board. Clipboard verification covers a supported HTML fragment.
Assistive-technology qualification remains open.

## Custom shapes

The launch board's **+ Approval card** inserts an application component. Select
its tile and press F2 to focus the approval button, or choose **Open shape
controls** in Object details. The canvas zooms in when necessary. Escape
restores the focus and camera from before the control opened. Drag the
card's background to move it with a pointer. The approval action becomes
disabled in read-only mode.

Add a `WhiteboardCustomShape` using `kind: 'custom'`, its geometry and `id`, a
stable `shapeType`, an accessible `label`, and an object of JSON `data`.
`updateWhiteboardCustomShape` can set the label, data, or geometry in one
transaction. The data may contain nested JSON values up to eight levels and
4,096 serialized characters per shape. Connectors refer to the shape ID.
Retained Yjs merges a shape's movement with another author's update to its
data. The `data` object is one attribute for concurrent replacements.

Supply `mountCustomShape(shape, container, editable)` to `mountWhiteboard`
and return a view for shape types your application recognizes. Its `update`
receives model and editability changes. Optional `focus` and `destroy` hooks
handle F2 and component cleanup. Native controls receive pointer and keyboard
input directly. A host can mark other interactive elements with
`data-board-interactive`. Use the supplied editability flag to disable
mutating controls. [Approval renderer](../examples/react-app/src/whiteboard-approval.ts)

Call `view.openCustomShape(id, opener?)` to open the component from a host
control. Provide `opener` to send keyboard focus back to that control on
Escape. The host can scroll the canvas into view if the control sits outside it.

The JSON file preserves data even when a viewer lacks the renderer. The
plain label remains available for selection and drawing connections.

### Export custom artwork

Supply `renderCustomShapeArtwork(shape)` to `mountWhiteboard` to draw a
custom shape in SVG and PNG downloads. The callback receives the committed
shape. Coordinates start at the shape's top-left corner, the bounds clip
the drawing, and export works at any canvas zoom. The launch demo exports
the approval card with its current status badge. The interactive control
stays on the live board. [Approval renderer](../examples/react-app/src/whiteboard-approval.ts)

Return `WhiteboardArtworkElement[]` using groups, basic SVG shapes, paths,
text, and embedded local PNG, JPEG, or WebP bytes. Use numeric geometry,
plain text, and solid colors. Fountain constructs the SVG and accepts only
the supported drawing attributes. An application can render more complex
artwork into a local image and supply the bytes. Missing, invalid, or
oversized artwork falls back to the shape's geometry and label.
The renderer accepts up to 128 elements and eight levels per shape, with
16,384 characters of attributes and text. It uses the board's per-image
limits and allows a combined 2 MiB and 24 million pixels of custom
artwork images per download.

## Document frames

Choose **+ Document frame** to edit a launch checklist with a regular Fountain
editor and a table directly on the canvas. Press Escape or **Close document**
to return to the board. Use F2 or **Open document** to reopen the selected
frame. The editor keeps document undo separate from board actions. The board's
read-only mode opens the attached document for reading.

Create an item with `kind: 'document-frame'`, its own `id`, a `documentId`, a
`title` and its canvas geometry. Frames use the same move, selection,
connector and removal commands as other shapes. `updateWhiteboardDocumentFrame`
can change the title and geometry. The host can mount an editor with the
schema and extensions it needs.

```ts
const view = mountWhiteboard(stage, board, {
  mountDocument(frame, element, boardEditable) {
    const document = store.getAuthorizedDocument(frame.documentId);
    if (!document) return;
    const editor = document.openEditor({ editable: boardEditable && document.canEdit });
    const view = new EditorView(element, editor, { ariaLabel: frame.title });
    return { focus: () => view.focus(), destroy: () => { view.destroy(); editor.destroy(); } };
  },
});
```

The board stores frame IDs, document IDs and geometry. The application owns
document storage, permission checks and any separate collaboration session.
For shared boards, use a schema version that includes document frames on the
authority and every client.
The mounted frame exposes `--fountain-board-document-zoom`. The launch demo
uses this value to keep its document toolbar targets at least 44 CSS pixels
on coarse pointers while the canvas zooms the frame to fit.

The launch demo bundles authorized document JSON with the board file and
validates it before opening either. If a bundled document differs from an
existing document with the same ID, the import gets a new ID. Earlier board
history can still open the previous document. A placement without its document
shows an unavailable state. SVG and PNG can display a static preview of an
attached document. The launch demo includes the committed checklist and
simple table cells within the exported frame. Longer documents show the
opening blocks that fit. The editable board download keeps the complete
document.
[Local demo host code](../examples/react-app/src/whiteboard-documents.ts)

Supply `renderDocumentFrameArtwork(frame)` to include a document preview in
SVG or PNG. Look up the committed document using the frame's `documentId`
and apply the host's permission to include it in a download. Return
`WhiteboardArtworkElement[]` in the frame's local coordinates, using the same
bounded static drawing and image rules as custom shape artwork. The hook
works with the frame closed and does not mount its editor. Return
`undefined` when content is unavailable or may not be shared. Fountain
draws the frame's title in that case.

### Fit the document height

Use **Fit document contents** in the frame details to grow and shrink with the
document. The height field becomes the minimum. Long documents scroll within
the active frame so the text remains readable. The latest measurement in that
board view also controls the closed tile, its connector endpoints, and image
export bounds. If the frame has yet to open in a view, it uses the saved height.

Hosts can set `heightMode: 'auto'` when creating or updating a frame. The board
measures the normal-flow content in the container passed to `mountDocument`.
The board file stores the sizing mode and the authored minimum. View measurements stay
local, so local or remote document edits can resize a mounted frame without
adding board undo steps, changing its revision, or publishing font-dependent
geometry to peers. Use `heightMode: 'fixed'` for an exact authored size. Older
frames without a sizing mode use fixed height.

### Share a document frame

The local HTTP and SQLite example opens the checklist in its own retained Yjs
room. Authors can edit different table cells at the same time. The checklist
and its board have separate server versions and separate author undo. Closing
the frame keeps its document session alive while the board stays open. A
committed document edit also survives same-tab reload once the document is
reopened and the server is reachable.

The host checks membership on each request for the document. Board membership
alone grants access to the frame's placement and title. The document has its
own read and write permissions. The browser workflow verifies cross-room
lease refusal, a document-only outage, a SQLite restart, browser recovery,
and write refusal for a reader. This example runs locally with a fixed
checklist and a local membership fixture. Hosted deployment remains open.
[Server example](../examples/backends/whiteboard-room-server.ts) ·
[Browser journey](../tests/browser/whiteboard-room.spec.ts)

The board and the document frame use the same incremental HTTP receipts for
saves and catch-up within an open session. Each room retains its own last
accepted server checkpoint. An incompatible delta triggers one full, fenced
read through the authority. Opening a new session still fetches a full
checkpoint. [HTTP transport contract](YJS_LIVE_HTTP_REFERENCE.md#incremental-receipts)

## Share a board

The [shared launch board](../examples/react-app/whiteboard-collaboration.html)
uses two independent Yjs documents. Pause sync, bold “dates” in Ada's note,
and insert “all” after “Check” in Grace's note. Save both notes and resume sync.
Both edits appear in each board. Undo in one session removes that user's
edit. The demo exchanges Yjs updates in the browser and keeps an unsaved draft
available when the other session changes the shared note.

To check paragraph splitting, pause sync and press Enter after “Check” in
Ada's note. Add “launch” before “dates” in Grace's note. Save both and resume.
The new text appears in the second paragraph. Ada can undo the break while
keeping Grace's text.

To check joining, start with two saved paragraphs, pause sync and press
Backspace at the start of Ada's second paragraph. Edit both paragraphs in
Grace's note, then save both and resume. The merged paragraph keeps both
edits. Ada can undo the join to restore the break.

```ts
import { createWhiteboard, exportWhiteboardJSON, parseWhiteboard } from 'fountainjs-editor/whiteboard';
import { YjsCollaborationAdapter } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';

// Create a new room from a previously saved board.
const document = new Y.Doc();
const board = createWhiteboard({
  items: parseWhiteboard(savedBoardJSON),
  collaboration: {
    adapter: () => new YjsCollaborationAdapter({ document, user: currentUser, captureTimeout: 0 }),
  },
});
const saved = JSON.stringify(exportWhiteboardJSON(board.state.doc));
```

Seed the room once. For joining sessions, pass `createSharedWhiteboardSchema()`
and the host's schema version to `openYjsRoom`. Create the board with
`document: room.baseDocument` and use `room.createAdapter` to attach the
provider. The provider can pass verified room updates to
`room.mergeRetainedCheckpoint`. Use the same schema version on the authority
and all clients. Your application provides transport, membership permissions
and persistence. The editable
JSON snapshot is suitable for a new room, and `openWhiteboard` refuses to
replace the state of an active shared board. A connector that lost an endpoint
during a merge is omitted from the view and file. Undo can restore the endpoint
and make the connector visible again.
[Provider contract](COLLABORATION.md#attach-a-network-provider)

The [loopback room example](../examples/backends/whiteboard-room-server.ts)
uses HTTP and SQLite. Its [browser journey](../tests/browser/whiteboard-room.spec.ts)
opens separate author and reader sessions, interrupts one author's connection,
reopens the room server on the same database, and checks that pending and saved
edits merge. It also verifies author-local undo and server-side write refusal
for the reader. A second journey saves a pending edit in the browser, reloads
after the authority becomes reachable, and merges the edit with another
author's saved work. The page distinguishes a browser recovery copy from an
acknowledged room save. When a room is replaced, the old work is downloadable
as editable board JSON and stays out of the replacement room.

Reproduce these and the shared checklist with
`pnpm exec playwright test --workers=1 whiteboard-room.spec.ts`.
The test fixture supplies membership and SQLite. Recovery covers changes
already committed to the board with **Save note** or a canvas action. Unsaved
text in the note form and undo history are scoped to the current page session.
Opening the page still requires reaching the authority. Hosted deployment
remains open.

Use a card's structured `body` for concurrent text edits. The verified merge
preserves separate text edits, a formatting change alongside another
author's typing, and a single paragraph split or join alongside another
author's typing. The shared demo also saves typing, formatting and a
paragraph break together using `saveWhiteboardCardDraft`. Its operation
history survives draft undo and redo. If the shared card has changed since
opening the draft, the save returns `false` and the draft remains available.
For continuing to edit a saved card, open a fresh draft from the current
board. Plain labels use a single attribute. Combined structural edits sent
only as a replacement JSON snapshot, duplicate IDs supplied by a host,
and merges that exceed board quotas require separate qualification.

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
formatted card text, connectors, ink, embedded images, and custom artwork
from registered export renderers. It excludes
selection outlines, toolbars, and changes still in progress. The separate
**Download board** action keeps the editable Fountain JSON.

Choose **Selected objects** under **Image export scope** to download a
figure cropped to the selected cards, images, frames, and ink. A connector
is included when both endpoints are selected. The canvas zoom and pan
stay in place, and readers can export a selection.

Call `view.exportSVG(title?)` for a standalone SVG string, or
`await view.exportPNG({ title, scale })` for a PNG blob. Both methods use
the mounted board's browser text layout. For a selection use
`view.exportSVG(title, 'selection')` or `view.exportPNG({ title, scale, scope: 'selection' })`.
Select at least one object before exporting this scope.
Text wraps and clips to each card
box. SVG stores text as text and uses fonts available to the viewer.
Characters outside XML's text range render as U+FFFD in the export.
PNG defaults to 2× and scales down to stay within 4,096 pixels per side
and eight million pixels in total. Both formats are available in read-only mode.
