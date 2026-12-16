# Text integrity, invisibles, and verbatim input

FountainJS separates three operations that editors often blur together:

1. inspection reports what text actually contains without changing it;
2. view decorations make selected invisible characters visible without storing markers;
3. sanitization changes text only after the application supplies an explicit policy and reviews a preview.

The inspector counts warnings across the full input, even when the displayed list is capped. If ordinary spaces fill the list, the inspector prioritizes warnings and keeps their original offsets. Use `scanInvisibleCharacters(text, { warningsOnly: true })` for a warning-only list.

The headless APIs are in `fountainjs-editor/integrity`. They run in Node.js
without `document`, `window`, `TextEncoder`, jsdom, or another fake DOM.

```ts
import { inspectTextIntegrity, previewTextSanitization } from 'fountainjs-editor/integrity'

const report = inspectTextIntegrity('wallet\u200b-id')
console.log(report.invisibleCharacters[0])
// ZERO WIDTH SPACE, U+200B, UTF-16 offset 6

const preview = previewTextSanitization(report.text, {
  zeroWidthSpace: 'remove',
  mongolianVowelSeparator: 'preserve',
})
if (confirmDiff(preview.source, preview.result, preview.edits)) save(preview.result)
```

## What inspection reports

`scanInvisibleCharacters()` recognizes ordinary and non-breaking spaces, tabs,
LF/CR/CRLF, zero-width space/non-joiner/joiner, word joiner, BOM, bidi controls,
soft hyphen, combining grapheme joiner, C0/DEL controls, and isolated UTF-16
surrogates. Every finding includes its exact UTF-16 offset, length, code-point
label, readable name, marker, and informational/warning severity.

`inspectTextIntegrity()` additionally returns every inspected code point with
its UTF-8 bytes, a complete UTF-8 hexadecimal view, line-ending counts,
normalization-form facts, bounded/truncated state, and a screen-reader-friendly
summary. Limits reject unexpectedly large input instead of allocating without
bounds.

Safe HTML export writes authored carriage returns as `&#13;` in text/attributes
so HTML tokenization does not silently change them to LF. Retained raw-source
blocks preserve mixed CR, CRLF and LF through the tested edit/history/export
workflow. This is code-point retention, not a promise that every control has a
visible glyph: a lone CR remains visually inconspicuous in the normal code view.
Use inspection or invisibles decorations to distinguish it. Ordinary HTML input
still follows HTML newline normalization; this does not reconstruct original
file bytes or solve every unrepresentable control (such as NUL).

This is a text-integrity API, not a byte-provenance claim. Once an operating
system, decoder, clipboard, or browser has converted bytes to a JavaScript
string, the original byte sequence cannot be reconstructed. Products that
validate signatures, hashes, keys, or exact files should retain and hash the
original bytes at their import boundary, then use this module to inspect the
decoded text.

## Show invisibles without changing the document

Compose the DOM extension directly after the core so its optional literal-input
handler runs before rewriting input extensions:

```ts
import { CoreExtension, composeExtensions } from 'fountainjs-editor'
import {
  createInvisibleCharacterExtension,
  setShowInvisibles,
  setVerbatimMode,
} from 'fountainjs-editor/integrity/dom'

const integrity = createInvisibleCharacterExtension({
  scan: { spaces: true, zeroWidth: true, bidiControls: true },
})
const kit = composeExtensions([CoreExtension, integrity, typography])

setShowInvisibles(editor, true)
setVerbatimMode(editor, true)
```

The extension renders inline markers plus hard-break and paragraph markers as
decorations. They never enter JSON, Markdown, HTML, text export, clipboard
payloads, history, or collaboration. Decoration count is bounded. The CSS in
`fountainjs-editor/styles.css` is a replaceable reference presentation.

Verbatim mode is requested globally but becomes active only when the current
single-text selection is in a code block or a block carrying `verbatim: true`.
While active, typed text and plain-text paste are inserted literally before
typography-style input handlers can rewrite them. A custom schema can supply
`isVerbatimEligible`. This does not bypass a parser selected by the host, alter
already-decoded bytes, or make rich clipboard HTML byte-exact.

## Preview-first selection cleanup

`previewSelectionSanitization(editor, policy)` accepts only a non-collapsed
selection in one text node or across adjacent text siblings. Its preview stores the starting path, optional `endPath`, offsets, exact
source, result, before/after reports, and every edit. The policy may separately
remove zero-width categories, BOM, bidi controls, soft hyphens, controls, or
combining joiners; replace NBSP/tabs/invalid surrogates; normalize line endings;
and apply an explicit Unicode normalization form.

`applySelectionSanitization(editor, preview)` fails closed unless the current
selection, path, offsets, and source text still match the preview. An accepted
cleanup is one ordinary transaction and can be undone. FountainJS never enables
a sanitizer category automatically.

The inspector reads the selected string as a whole, so offsets count from the
start of the selection across marks. Cleanup preserves each run’s marks and
attributes. It returns no preview if cleaning runs independently would produce
a different string, for example when NFC would compose an italic accent with
a plain letter. Hard breaks, embedded objects and changes of parent also
require separate selections.

For compatibility, `zeroWidthSpace: 'remove'` includes both U+200B and
U+180E. Set `mongolianVowelSeparator: 'preserve'` alongside it to remove
only U+200B. Setting `mongolianVowelSeparator: 'remove'` by itself targets
only U+180E. The inspector offers these as independent choices alongside
individual controls for joiners, non-joiners and byte order marks.
For example, removing U+200B from a selection containing 👩‍💻 preserves
the U+200D between the two emoji unless you also select its removal.

React applications may import the optional reference inspector from
`fountainjs-editor/react/integrity`. `FountainIntegrityInspector` shows raw
facts, controls view/verbatim state, offers category checkboxes, and requires a
separate preview and apply action. Hosts can also render the same state and
commands with their own components.

In the development build, **Select All** works when the entire document is
one block containing only text runs. For multiple blocks or embedded objects,
select a continuous text passage within one block. Cleanup never skips a
leading or trailing object to make a selection fit.

Pass `lang`, `dir` and `translate(source, values)` to localize the inspector.
Return a string with placeholders such as `{count}` or `undefined` for the
English fallback. A custom `title` takes precedence. Switching languages keeps
the checked operations and preview intact. Code points and bytes stay in
left-to-right order. Try the [developer guide example](https://eddolo.github.io/fountainjs/developers.html#localized-toolbar)
in a build containing these changes. Its [Hebrew messages](../examples/react-app/src/hebrew-inspector.ts)
belong to the example application.

For a custom summary, use `invisibleCount` and `warningCount` from
`inspectTextIntegrity` or a non-null `inspectSelectionIntegrity` result.
Both counts reflect the full scan with the selected filters, even if
`maxFindings` limits the displayed list.

In the development build, readers can inspect selected text and show
invisibles while editing is locked. The inspector hides cleanup and verbatim
input controls in this mode. Locking the editor, switching editors, changing
the selection or editing the document clears the cleanup choices and preview.
Even two identical passages require separate review. Changing the display
of invisible characters alone keeps the review open.

After applying cleanup, keyboard focus returns to **Preview cleanup**.
If cleanup removes the entire selection, focus moves to the **Show invisibles**
or **Hide invisibles** button instead. Custom controls can still preview
changes while locked, but `applySelectionSanitization` returns `false`
without dispatching a change until editing is enabled.

For example, removing a zero-width space changes the preview from
`ABC123⟦U+200B ZWSP⟧xyz` to `ABC123xyz`. The preview doubles literal
`⟦` and `⟧` characters, shows ordinary spaces as dots, and labels detected
direction controls so they cannot reorder the displayed text. These markers
exist only in the preview. Expand **Unicode code points** under either value
to compare visually identical text, including composed and decomposed
characters. Long code-point lists indicate when only a prefix is shown.

## Security boundary

- Do not automatically remove bidi or joining controls; many are legitimate in
  international text.
- Do not normalize cryptographic identifiers unless that format explicitly
  defines normalization.
- Treat reports as untrusted user content when logging or rendering them.
- Keep original bytes when byte identity matters.
- Use bounded options for untrusted bulk input.

The repository tests non-mutation, exact offsets and UTF-8 replacement behavior,
category-specific cleanup, stale-preview refusal, decoration-only display,
literal input ordering, package imports, and the public browser workflow.
The complete 612-test package gate and 353-pass Chromium/Firefox/WebKit/mobile
[CI run for `734f151`](https://github.com/eddolo/fountainjs/actions/runs/34039546987),
successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34039547002),
and live rendered inspection certify the delivered contract.
