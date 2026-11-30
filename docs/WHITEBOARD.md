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
- `parseWhiteboard(source)` validates a version 1 JSON board on a server
  or in a browser. The schema accepts up to 300 objects and requires unique
  IDs, bounded card geometry, and valid connector endpoints. `openWhiteboard`
  applies a valid file to the current editor in one undoable operation.
- `addWhiteboardItem`, `updateWhiteboardCard`, `moveWhiteboardCards`,
  and `removeWhiteboardItems` write model transactions. A move keeps
  connections attached to the same IDs. Deleting a card removes its attached
  connections in the same transaction. Set `editable: false` for a reader.
- Each drag commits once. Use `undoWhiteboard` and `redoWhiteboard` for
  history controls. The demo keeps the model and the file format outside the
  React bundle and uses only the optional DOM entry and stylesheet for the view.

Current card labels are plain text. Rich text and document frames, drawing,
images, custom shapes, real-time board collaboration, image export, and
assistive-technology qualification remain open.
