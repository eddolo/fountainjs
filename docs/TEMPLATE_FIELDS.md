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
