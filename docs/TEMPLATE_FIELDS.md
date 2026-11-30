# Template fields

The optional `fountainjs-editor/template-fields` entry works with an editor or
in a DOM-free service. Add `TemplateFieldExtension` to a schema whose
paragraphs or custom nodes accept inline content. The template stores each
occurrence as a `template_field` node with a `key` attribute. The author sees a
placeholder such as `{{incident_owner}}`, including after JSON or supported
HTML round trips.

```ts
import { StarterKit, composeExtensions, createEditor } from 'fountainjs-editor'
import {
  TemplateFieldExtension, insertTemplateField, resolveTemplateFields,
} from 'fountainjs-editor/template-fields'

const kit = composeExtensions([...StarterKit.extensions, TemplateFieldExtension])
const editor = createEditor({ schema: kit.schema, plugins: kit.plugins })
insertTemplateField(editor, 'incident_owner')

const template = editor.state.doc
const published = resolveTemplateFields(template, key =>
  key === 'incident_owner' ? 'Ada' : undefined,
)
```

Insertion is undoable and supports a caret, an empty inline container, or a
forward or backward text selection within one inline parent. Keys start with a
lowercase letter and can contain up to 48 lowercase letters, digits or
underscores. The extension reserves JavaScript object prototype names.

A lookup runs once per distinct key in each projection. Return a string or an
array of text nodes from the document's own schema. The projection inherits
formatting from each field occurrence. A mark supplied on a value takes
precedence over the same mark type from the field. An empty string or empty
array removes the occurrence. A missing value throws by default, or can remain
visible during preview with `{ keepUnresolved: true }`. The original template
retains its placeholders and metadata. The projection validates against the
same schema before returning.

The host chooses when to fetch and authorize values. Resolve fields with the
authorized values before saving a completed document or exporting it to a
format that cannot carry Fountain field nodes. Strings are text, including
strings with markup. Render the resolved document in a read-only view or use
the headless HTML exporter for a published reader.

The [plain DOM incident handoff](https://eddolo.github.io/fountainjs/demos/plain-dom-notes.html)
shows the author and reader views. The [standalone template workspace](../examples/starters/templates/README.md)
adds respondent access, drafts, validation and submission on top of the
same portable `template_field` JSON shape.

## Edit block slots in an issued template

`insertTemplateSlot(editor, 'handoff_notes')` adds a named block container.
Its content can include paragraphs, lists, tables, and custom blocks supported
by the schema. Each slot needs a unique key. Slots can live in ordinary
containers and their bodies cannot contain another slot. JSON and supported
HTML preserve the key and body.

Create the respondent editor from the issued snapshot and add
`createTemplateSlotProtection(template, ['handoff_notes'])` to its plugins.
Pass the same list of allowed keys to the server validator for that invitation.
Omit the list to allow every slot in the issued template. Selection, copying,
editing allowed bodies, and in-slot undo are available to the respondent.

```ts
import {
  createTemplateSlotValidator, fillTemplateSlots,
} from 'fountainjs-editor/template-fields'

const acceptsResponse = createTemplateSlotValidator(issuedTemplate, ['handoff_notes'])
const submitted = issuedTemplate.type.schema.nodeFromJSON(responseJSON)
if (!acceptsResponse(submitted)) throw new Error('The response changed the issued template.')

const { schema } = respondentEditor.state
fillTemplateSlots(respondentEditor, new Map([
  ['handoff_notes', [schema.node('paragraph', {}, [schema.text('Alerts cleared.')])]],
]))
```

`fillTemplateSlots` applies all replacements in one undoable transaction. An
unknown key, nested slot, invalid body, or protected change rejects the batch.
To clear a slot, fill it with one empty paragraph. The protection also rejects
changes to slot keys, their order and surrounding instructions. Server-side
validation uses the same schema and an issued snapshot selected by the host
after authorizing the respondent. The editor demo keeps the response separate
from the author's editable template and uses the response in the reader view.

## Share one answer across block slots

Give each occurrence its own `key` and give all peers the same `binding`.
JSON and supported HTML preserve both values. Add `createTemplateSlotBindings()`
to the author editor's plugin list. `createTemplateSlotProtection()` already
enables synchronization in the respondent editor.

```ts
insertTemplateSlot(editor, 'handoff_notes', undefined, 'shared_notes')
insertTemplateSlot(editor, 'shift_summary', undefined, 'shared_notes')
```

A new occurrence takes the existing group's value. In a group, changing one
body updates its peers in the same transaction. Undo and redo apply to the
whole edit. A single operation that supplies two different answers for one
group is rejected. When issuing a protected template, allow editing at every
peer that should change. A group with a protected peer rejects changes that
would require updating that peer.

The issued-template validator checks that all peers agree when a host opens
or saves a response. It compares content and formatting while keeping
per-occurrence stable IDs separate. If the host uses a different identity
attribute, pass `{ identityAttribute }` to its binding plugin, respondent
protection, and server validator.

The retained Yjs adapter has local two-peer coverage for simultaneous typing,
scoped formatting, and paragraph splitting in different occurrences of one
binding. The slot plugin replays those edits at their original offsets in
each peer occurrence. Author undo keeps the other author's edits. The Planning
room in the [collaboration demo](https://eddolo.github.io/fountainjs/#collaboration)
shows the handoff note and release summary sharing a value across both editors.
Other adapters and concurrent arbitrary structural replacements remain open.
