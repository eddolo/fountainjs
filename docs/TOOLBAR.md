# Toolbar composition

FountainJS supplies a complete React toolbar, but it does not make that toolbar
the editor architecture. The document commands remain framework-neutral. React
applications may configure the supplied toolbar, assemble the public primitives,
or replace the UI completely while using the same editor and commands.

Import toolbar APIs from `fountainjs-editor/react`.

## Translate the supplied toolbar

The optional Hebrew catalog provides the labels, help text and status messages
for the supplied toolbar and its clipboard picker. Import it only where your
app offers Hebrew.

```tsx
import { hebrewToolbar } from 'fountainjs-editor/locales/he'
import { FountainComposer } from 'fountainjs-editor/react'

<FountainComposer editor={editor} toolbarProps={hebrewToolbar} />
```

The catalog supplies `lang: 'he'` and `dir: 'rtl'` for the toolbar. It adds no
runtime dependencies and loads independently of the default editor and React
entries. The document and any product-owned controls keep their own language
and direction settings.

Use `FountainToolbar.translate` or `FountainComposer.toolbarProps.translate`
to supply translations for command and group names, panel labels, form controls,
hints, errors, upload status and the optional clipboard history picker. The
callback receives the English source message and any named values. Return
`undefined` to use English. The toolbar substitutes named placeholders such as
`{count}` after translation. The callback can also format values or choose a
plural form itself.

```tsx
import { FountainComposer, type FountainToolbarTranslate } from 'fountainjs-editor/react'

const french: Readonly<Record<string, string>> = {
  'Find and replace': 'Rechercher et remplacer',
  'Find text': 'Texte à rechercher',
  '{count} matches': '{count} résultats',
}

const translate: FountainToolbarTranslate = (source, values) =>
  source === '{count} matches' && values?.count === 1 ? 'Un résultat'
    : Object.hasOwn(french, source) ? french[source] : undefined

<FountainComposer editor={editor} toolbarProps={{ translate, lang: 'fr', dir: 'ltr' }} />
```

Use a locale tag accepted by `Intl` for `lang`. Set `dir` for the toolbar's
layout and keyboard order independently of the document's reading direction.
An explicit `toolbarLabel`, `groupLabels` or `actionLabels` entry takes
precedence over translation. The English messages are translation keys for
the installed build. The group and action IDs remain the stable keys for
command customization.

The [developer guide example](https://eddolo.github.io/fountainjs/developers.html#localized-toolbar)
switches the full toolbar between English and Hebrew without replacing the
editor. Hosts can supply catalogs for other languages and translate additional
UI. Toolbar labels, command IDs and document content have independent roles.

## Translate the outline and counts

Pass `lang`, `dir`, and `translate` to `Navigator` and
`FountainCharacterCount`. The optional `hebrewToolbar` catalog includes
the outline label and empty message, singular and plural counts, and the
count with its configured limit.

```tsx
import { hebrewToolbar } from 'fountainjs-editor/locales/he'
import { FountainCharacterCount, Navigator } from 'fountainjs-editor/react'

<Navigator editor={editor} {...hebrewToolbar} />
<FountainCharacterCount editor={editor} service={characterCount} {...hebrewToolbar} />
```

The outline uses headings from the document and isolates their direction
inside the controls. Counts still use the supplied character-count service.
For a custom locale, the callback can choose a plural form and format numbers
using the values passed with the English message. Changing locale preserves
the editor, heading targets, and document history.

## Translate the review panels

`FountainComments` and `FountainTrackedChanges` accept their own `translate`,
`lang` and `dir` props. Updates apply to the mounted panel and keep reply and
edit drafts, suggestion filters and the current editor state. The callback
uses the same English fallback and named values as the toolbar. A supplied
`title` takes precedence over the default translated title.

```tsx
import { hebrewReview } from 'fountainjs-editor/locales/he/review'
import { FountainComments } from 'fountainjs-editor/react/comments'
import { FountainTrackedChanges } from 'fountainjs-editor/react/tracked-changes'

<FountainComments editor={editor} {...hebrewReview} />
<FountainTrackedChanges editor={editor} {...hebrewReview} />
```

The review catalog is a separate import. The panels format dates with
`lang`; comment bodies, author names, reasons and provider errors come from
the application or document.

To use the same language for the labels and tooltips inside a mounted editor,
bind the view where you manage its lifecycle:

```ts
import { localizeReviewMarkers } from 'fountainjs-editor/review-dom'

const restoreLabels = localizeReviewMarkers(view, hebrewReview)
// On cleanup, or to return to the default marker labels:
restoreLabels()
```

Use the mounted `EditorView` directly or read it from a React editor handle.
The binding applies to that view, including markers created after installation.
Another view sharing the editor may use a different language. A new binding
replaces the previous one on the same view. Marker labels are presentation
data, so changing them preserves the document, selection, and exports.
Open **Review this document** in the developer guide example to try posting
a comment and accepting a tracked edit in either language.

`FountainVersions` accepts the same props and works with `hebrewReview`.
The panel translates generated version labels, statuses, previews and comparison
controls on the existing controller. Saved names and document content are
shown as stored. Use `formatDate` to replace the panel's locale-based timestamp
formatting. The guide's **Save and compare versions** section exercises save,
preview, comparison, and backup-first restore.

## Contextual toolbar keyboard behavior

Press **Alt+F10** from the editor when a `FountainBubbleMenu` or
`FountainFloatingMenu` is visible to focus its first available control.
ArrowLeft and ArrowRight move between controls in the toolbar's rendered
direction, including RTL. Home and End jump to the first and last
available controls. Native fields and custom
controls with textbox, combobox, spinbutton or slider semantics keep their
own caret and value keys. Escape dismisses the menu and returns focus to its
editor when the event has not already been handled by the host. Keyboard events
marked as composition pass through to the input method.

The playground regression reproduced lost field focus in Chromium before the
fix. The field and RTL navigation checks, plus the main toolbar traversal
checks, passed in recorded Chromium, Firefox and WebKit runs. The Chromium
RTL focus capture was visually checked.

## Suggestion menu keyboard behavior

Arrow keys keep the active slash command, mention, or emoji in view while
DOM focus stays on the editor. The picker scrolls within its own bounds,
including when the active option wraps from the first to the last result.
Enter applies the active option. Escape dismisses the picker. Tab dismisses
it and continues normal focus navigation or the editor's structural Tab
behavior in a table, list, or code block. Moving focus outside the editor and
picker dismisses the suggestions and preserves the typed query.
[WAI-ARIA scrollable listbox guidance](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/examples/listbox-scrollable/).

## Suggestion menus during text composition

The editor leaves composition keystrokes to the input method before checking
keyboard shortcuts or suggestion menus. This covers an active composition
session, the browser's composition flag, and the legacy IME key code. Normal
suggestion navigation and confirmation resume when composition ends.

The public slash menu regression reproduced unwanted candidate navigation and
confirmation in Chromium. The fix passed recorded Chromium, Firefox, and
WebKit runs with simulated composition events followed by ordinary keyboard
selection. Existing composition and deletion checks also passed on emulated
Pixel and iPhone profiles. Physical keyboards and candidate windows still
need device verification.

## Physical table sides and document order

The table panel's **Add column left/right** controls follow the mounted table's
computed layout direction, including RTL, `dir="auto"` and inherited host CSS.
An individual cell's LTR text override does not reverse the table's columns.
The toolbar can be mounted separately from `FountainEditor`/`EditorView`; it
does not locate an editor by a global selector or a nearby CSS wrapper.
Ownership uses registered elements rather than root class names, so custom
surface styling does not decide which table belongs to the editor.

If one editor has multiple mounted views with different layouts, focus the
intended view before using its toolbar. Focus ownership survives moving into
toolbar fields. Unmounted or ambiguous physical controls are disabled with an
explanation; destroying a view removes its ownership and focus listeners.

The platform-neutral `addTableColumn(editor, 'before' | 'after')` command still
uses **document order**, not screen sides. Its default `after` and the expanded
toolbar's generic Add column action are unchanged. Custom UIs choose their own
physical-side mapping; no DOM state is added to the document or core engine.

## Configure the supplied toolbar

`FountainToolbar` and `FountainComposer.toolbarProps` accept stable group and
action IDs. A product can reorder groups, move selected actions to the front of
a group, hide controls, replace visible labels and icons, and wrap or replace a
rendered action.

```tsx
import { FountainComposer } from 'fountainjs-editor/react'

<FountainComposer
  editor={editor}
  toolbarProps={{
    toolbarLabel: 'Article formatting',
    groups: ['marks', 'block-types', 'history'],
    tableControls: 'menu', // default; 'expanded' restores every table icon
    actionOrder: {
      marks: ['highlight', 'bold', 'italic', 'underline'],
    },
    hiddenActions: ['strike', 'subscript', 'superscript'],
    groupLabels: { marks: 'Essential formatting' },
    actionLabels: { bold: 'Strong emphasis' },
    actionIcons: { bold: <MyStrongIcon aria-hidden="true" /> },
    renderAction: ({ actionId, defaultControl }) =>
      actionId === 'highlight'
        ? <FeatureHint name="New">{defaultControl}</FeatureHint>
        : defaultControl,
  }}
/>
```

The IDs listed in `actionOrder[group]` move to the front in that exact order;
omitted actions retain their default relative order. List every action in a
group when the DOM order must be exact. Duplicate group/action IDs are
deduplicated, and IDs that do not belong to the rendered group are ignored.
`hiddenActions` remains the explicit visibility control.

`renderAction` receives `{ actionId, label, defaultControl, editor }`. Return
`defaultControl`, wrap it, replace it, or return `null`. A replacement owns its
own semantics and focus behavior. `extraActions` remains available for controls
outside the built-in registry.

## Stable groups and actions

| Group ID | Default actions, in order |
| --- | --- |
| `history` | `undo`, `redo`, `search`, `clipboard-history` |
| `block-types` | `paragraph`, `heading-1`, `heading-2`, `heading-3` |
| `marks` | `bold`, `italic`, `underline`, `strike`, `inline-code`, `highlight`, `subscript`, `superscript`, `link`, `unlink`, `text-color`, `clear-text-color`, `text-style` |
| `alignment` | `align-left`, `align-center`, `align-right`, `justify` |
| `insert` | `quote`, `bullet-list`, `ordered-list`, `task-list`, `outdent-list`, `indent-list`, `code-block`, `insert-table`, `image`, `upload-image`, `media`, `upload-asset`, `divider`, `hard-break` |
| `table` | Contextual `table-menu`; its labelled panel exposes `add-table-row-above`, `add-table-row-below`, `add-table-column-left`, `add-table-column-right`, `delete-table-row`, `delete-table-column`, `delete-table`, `merge-cells`, `split-cell`, `toggle-header-row`, `toggle-header-column`, `toggle-header-cell`, `toggle-row-repeat-header`, `select-row`, `select-column`, and `column-width` |

`defaultFountainToolbarGroups` is the frozen default group order. TypeScript
exports `FountainToolbarGroupId` and `FountainToolbarActionId` so configuration
can be checked without copying string unions.

Set `tableControls: 'expanded'` to render the original always-present icon set:
`add-table-row`, `delete-table-row`, `add-table-column`,
`delete-table-column`, `delete-table`, `merge-cells`, `split-cell`, the three
header toggles, `toggle-row-repeat-header`, row/column selection, and `column-width`. Those stable IDs and
their `actionOrder` behavior remain available for dense application-specific
toolbars.

Availability follows the composed editor. Clipboard history appears only when
its extension service exists. Media actions appear only when the media schema is
installed; upload is disabled until the host supplies `assetUpload`. The
default table group appears only for an active table and explains each
operation in text; expanded table and list actions remain visible but disabled
when their command is not valid.

`insert-table` opens explicit row and column fields before insertion (1–50
rows, 1–20 columns). `delete-table` removes the complete table containing the
active cell; row and column deletion remain separate actions.
Unreleased: `toggle-row-repeat-header` is labelled **Repeat row on pages** and
updates the active row's boolean `repeatHeader` attribute in one undoable
transaction. Its pressed state shows effective repeat intent, not cell role.
It is unavailable when the host row schema cannot retain this attribute.
Changing semantic header cells does not overwrite explicit repeat intent.
Only consecutive leading rows repeat, and pagination omits an unsafe band whose
rowspan extends into body rows. This action does not recolour or bold the row.
`quote` wraps every selected compatible block and becomes Remove quote while
the selection is already inside one. `highlight` opens a colour picker with
explicit Apply and Remove actions.

## Build a completely custom toolbar

The public primitives have no dependency on a particular schema or command set:

```tsx
import {
  FountainToolbarButton,
  FountainToolbarGroup,
  FountainToolbarIcon,
  FountainToolbarRoot,
} from 'fountainjs-editor/react'
import { toggleMark, undo } from 'fountainjs-editor'

<FountainToolbarRoot label="Comment formatting">
  <FountainToolbarGroup label="History">
    <FountainToolbarButton
      actionId="undo"
      label="Undo"
      icon={<FountainToolbarIcon name="undo" />}
      onAction={() => undo(editor)}
    />
  </FountainToolbarGroup>
  <FountainToolbarGroup label="Text">
    <FountainToolbarButton
      actionId="bold"
      label="Bold"
      icon={<FountainToolbarIcon name="bold" />}
      active={isMarkActive(editor, 'strong')}
      onAction={() => toggleMark(editor, 'strong')}
    />
  </FountainToolbarGroup>
</FountainToolbarRoot>
```

`FountainToolbarIcon` is a dependency-free, `currentColor` SVG set covering all
built-in action IDs. It is decorative by default; the owning button supplies
the accessible name. Products may use any icon system instead.

## Selection, keyboard, and responsive behavior

- The root is a labelled horizontal `toolbar`; groups are labelled `group`
  elements and active toggles expose `aria-pressed`.
- Every built-in icon button has a complete `aria-label` and matching hover
  title. Meaning never depends on recognizing an icon.
- Text-bearing icons also include their visible abbreviation in that name:
  `H1 — Heading 1` and `A — Text styles`, for example. Custom icons/labels must preserve this
  relationship for speech-input users as well as screen-reader users.
- Tab enters normal controls. From a command button, Left/Right wraps across
  available controls and Home/End move to the first/last available control.
  This skips hidden controls, inert sections, disabled fieldsets and controls
  owned by a nested toolbar. Arrow direction follows computed LTR or RTL
  direction. Native inputs, selects, textareas,
  editable host fields and semantic text/combobox/spinbutton/slider widgets keep
  their own arrow/Home/End editing behavior rather than triggering traversal.
  Exception: actual native colour inputs suppress those four navigation defaults
  because Linux WebKit applies them to an old contenteditable range even on a
  plain page without Fountain. This keeps the control focused, not a toolbar
  traversal. Text fallbacks retain caret navigation; Tab, Enter, Space and
  Escape are not consumed by this guard. Native OS picker interaction is not
  certified by the headless focus test. See
  `artifacts/native-colour-arrow-verification-20261007.json`.
- Unreleased: configuration triggers announce `aria-expanded` and identify their
  named form through `aria-controls`. Opening focuses the first enabled field or
  action. Escape, unless already handled or composing text, closes the panel and
  returns focus to its trigger; Close/Cancel do the same. These are non-modal
  configuration forms, not dialogs or focus traps. Tab may leave them normally.
  Host `renderAction` replacements should retain the default control's ownership
  attributes or supply equivalent accessible behavior. Opening/cancelling a
  settings form does not rewrite document content. Inserting a new code block
  through its action remains a real, undoable insertion before its settings open.
- A selected native editor range is not permission to reclaim keyboard focus
  from an external control. View rendering and mutation repair preserve focus
  in configuration fields, including colour inputs that retain an old native
  range. Explicit `view.focus()` still returns to the logical editor selection.
  Unreleased follow-up: this also applies when a formatting transaction remaps
  the model selection. Automatic `selectionchange` events from a stale editor
  range are ignored while another control owns focus. Selection markers still
  update; only the browser Range application is deferred. Call the public view
  or React editor-handle `focus()` method to restore the mapped range; raw
  `HTMLElement.focus()` is not that API. Clicking the document places an ordinary
  user caret. Linux native-colour coverage is separate from Windows WebKit's
  hex-text fallback and runs first in CI before the complete browser matrix.
- Pointer activation is de-duplicated. Mouse and pen commands run on pointer
  down while preventing the browser from replacing the editor selection; touch
  uses the resulting click so horizontal toolbar scrolling remains possible.
- Desktop controls wrap. Narrow layouts keep groups intact in a horizontally
  scrollable toolbar with a visible thin scrollbar, contained overscroll, and
  scroll snapping. Configuration forms wrap their controls within the editor
  container, with border-box field bounds; they must not clip Link or
  Find/Replace actions at desktop widths. Popovers become single-column on
  narrow viewports rather than widening the page.

Custom replacements returned by `renderAction` should preserve these behaviors
where applicable. Use a real `<button type="button">`, provide an accessible
name, expose pressed/disabled state, and avoid moving focus before a selection
command runs.

## Styling contract

Unreleased view behavior: adjacent standard text leaves with equal link
attributes share one visible anchor even when bold or other marks differ.
Original text paths and document/export/source metadata do not change.
Whitespace-only links have no actionable `href` in the view; typing visible text
restores it, and undo preserves the original mark. This does not certify
accessibility of exported HTML or promise grouping across media/custom renderers.

Code blocks are labelled, tab-focusable scrolling regions. While browsing a
region without a source caret, plain Left/Right scroll horizontally and Tab
leaves it normally. Enter enters the source without inserting a newline;
typing or Ctrl/Cmd+V also enters at its first leaf. Once the source caret is
active, the existing code-editing key behavior applies. Read-only regions allow
scrolling but not editing. Automatic link input/paste rules do not interpret
literal code; explicit host commands remain available. These are view/input
behaviors, not additional toolbar action IDs.

The packaged stylesheet uses these intentional hooks:

- `.fountain-toolbar`, `.fountain-toolbar__group`, `.fountain-toolbar__button`
- `.fountain-toolbar__color`, `.fountain-toolbar__popover`
- `.fountain-toolbar__style-field`, `.fountain-toolbar__style-actions`
- `[data-fountain-toolbar-group="…"]`
- `[data-fountain-toolbar-action="…"]`

Data attributes are stable composition/test hooks, not persisted document data.
Override colors through the documented Fountain CSS custom properties or add
product selectors after importing `fountainjs-editor/styles.css`.

## Non-React products

There is no headless toolbar state to synchronize. Read `editor.state`,
subscribe with `editor.subscribe`, and call root-package commands from DOM,
Vue, Svelte, Angular, a Custom Element wrapper, or another UI system. Command
validity and transactions—not the supplied React control—remain authoritative.

### Block direction and logical alignment

`setTextDirection(editor, 'ltr' | 'rtl' | 'auto' | undefined)` changes the base
direction of selected paragraphs/headings. `undefined` removes the override;
it does not force LTR. The command leaves text and alignment unchanged, uses one
undoable transaction, and supports text ranges, container/all selections and
selected table cells. Code/media/custom blocks without a direction attribute
are not reformatted. Custom schema validation and transaction filters remain
authoritative.

Use `setTextAlignment(editor, 'start')` or `'end'` for alignment relative to the
reading direction. Existing left/right/center/justify values remain available;
an explicitly directed block with left alignment stays physically left-aligned.
Do not insert invisible Unicode controls merely to set paragraph direction.

```ts
import { setTextDirection, setTextAlignment } from 'fountainjs-editor/core';

setTextDirection(editor, 'rtl');
setTextAlignment(editor, 'start'); // right in RTL, left in LTR
```

The simple command-based demos provide RTL, LTR, Auto direction and Align start
buttons. These are examples of host-owned controls, not new action IDs in the
supplied React toolbar. The two calls above are separate undo steps; hosts can
use `editor.runCommandBatch` if a combined UI action should be one history step.

The document stores optional `dir` on paragraphs/headings. HTML import/export
and the DOM view use HTML `dir`, separately from `text-align`. Fixed inherited
LTR/RTL direction is materialized on imported text blocks, including list/cell
paragraphs: canonical HTML may therefore add explicit direction and start
alignment to children. Ordinary documents without direction keep their existing
default JSON. Heading conversion and Enter preserve supported direction and
alignment. JSON and Yjs retain these attributes without a DOM shim.

This is not a complete RTL/localization or Word bidi bridge. Inherited `auto`
depends on the ancestor's first strong character. The optional
`HTMLContainerExtension` retains supported section wrappers and their shared
automatic context; recorded author/edit/history/reader checks verify that
bounded route. See [HTML_CONTAINERS.md](HTML_CONTAINERS.md). Flattening that
wrapper or the document shell is not equivalent. Inline bidi isolation,
mirrored list/table structure, CSS-only
direction import, native mobile keyboards and translated locale packages remain
separate work. Ordinary Markdown reports omitted direction/logical alignment.
DOCX reports unprojected direction and conversion of logical alignment to a
physical approximation; it does not equate HTML `dir` with Word `w:bidi`.

An authored physical-left override is distinct from the legacy default. The
first `setTextAlignment(editor, 'left')` records optional `alignExplicit: true`
on first-party paragraphs/headings and is one undoable transaction. Repeating
it is a no-op; choosing another alignment clears the marker. Ordinary default
JSON and canonical HTML remain unchanged. Authored left emits `text-align:left`
and `data-fountain-align-explicit="true"`, independently of reading direction:
it works under an RTL host or a retained inherited-auto wrapper without
inventing a block `dir`. Heading conversion, Enter, JSON, Yjs, browser/server
HTML and supported DOCX paragraph projection retain the override. Custom
schemas can opt into the optional marker; those without it retain their old
command contract. Markdown reports its loss instead of silently discarding it.

Recorded Chromium/Firefox/WebKit journeys check actual left/right text geometry,
undo/redo, Enter, HTML readers and DOCX export/reopen into a Fountain reader.
That last check is not native Word appearance certification. Import currently
recognizes supported inline `text-align` inherited through ancestor wrappers,
including explicit and anonymous list/cell text. Nearest inline declarations
win; `inherit`/`unset` continue inheritance and `initial` resets to `start`.
An inherited physical-left declaration is retained independently of reading
direction. This is the bounded inline inheritance contract described by
[CSS Text](https://www.w3.org/TR/css-text-3/#text-align-property), not a computed
stylesheet cascade: class rules, `match-parent`, CSS variables, unsupported
values and CSS-only direction remain unprojected. Inherited-auto flattening and the other
bidi/localization boundaries above remain open.

The distinctions follow [W3C's structural direction guidance](https://www.w3.org/International/questions/qa-html-dir.en.html).
[Microsoft's `BiDi` remarks](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.bidi?view=openxml-3.0.1)
separately describe Word paragraph layout and run-level text ordering; those
need their own import/export and native-rendering evidence.
