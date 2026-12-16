# Changelog

## Unreleased

- Copying or cutting part of a formatted paragraph now keeps it inline when pasted into LibreOffice Writer. Selecting a whole paragraph still carries its block formatting.

- Reduce retained memory when decoding Yjs formatting references in large V1 snapshots. The [5,000-paragraph measurements](docs/PERFORMANCE.md#memory-after-reopening-a-shared-manuscript) include first-edit timing.

- Book Studio can format and link a plain caption on an existing EPUB figure and add a local illustration with a formatted caption between uniquely identifiable paragraphs in an imported EPUB 3 book while retaining the original chapter markup and artwork.

- Table and image handles now ignore small finger movements before a touch drag starts. Selected images have larger touch targets, and tapping the caption in Chrome places focus in the text field.

- Book Studio lets phone users hide the outline and publishing panels independently. The writing toolbar keeps the caret and search controls visible. Draft comparison now distinguishes partial selections and keeps wording choices open when you clear the last one.

- PDF Studio returns focus to the button that opened a protected PDF when you cancel the password prompt in WebKit.

- Fixed Home jumping to the previous paragraph in WebKit when a line ended with a footnote marker. The caret position exists only in the editor and adds no break to saved content.

- Fixed a Firefox selection error after an inline footnote or equation. Home now moves the caret to the start of the line, so Shift+End and Copy include the preceding text.

- The Pages clipboard accepts an optional `resolveFootnote` callback. Book Studio uses it to copy footnotes stored in other chapters and keep pasted notes independent.

- The shared Pages command `insertFootnote` accepts optional `otherSections` indexes for documents with cross-chapter notes. Book Studio can insert new notes beside these references and write an undoable replacement for one broken marker.

- Book Studio warns before deleting a section another chapter needs for a footnote. Check links and images locates missing or ambiguous markers. Rebuilt Word and EPUB downloads wait for a repair while draft EPUB preview remains available.

- Book Studio keeps a footnote linked to its original marker when a chapter split separates them in older projects with reused Word note numbers.

- In WebKit, collaborators now see the selected emoji without neighboring text or emoji being highlighted. The underlying selection coordinates are unchanged.

- Paragraph and Book Studio chapter splits now reject cuts inside a visible character, even across adjacent text runs with different formatting. Forward Delete in WebKit keeps the preceding letter when removing a joined emoji. Runtimes without `Intl.Segmenter` protect Unicode code points only.

- Read Word title, creator and description separately with `includeCoreProperties`. Book Studio uses the document title when opening a manuscript and offers the file creator as a byline for confirmation.

- `ImageNodeView` now implements the optional `updateEditable(editable: boolean)` hook. Failed images keep their retry action when editing resumes. A collaborator can resize or align an image while you type its caption without interrupting your draft. Replacing the image source or caption itself still takes precedence.

- Keep fitted tables inside narrow editors when a resize starts. In Book Studio, the Quick guide explains table alignment, image sizing and side panels. [Word export](docs/BOOK_STUDIO.md) now measures illustrated tables against the print margins and reports scaling of oversized fixed grids.

- Keep hidden image error messages out of manuscript selections. On narrow screens, embedded menus and PDF Studio controls fit the viewport.

- Add optional `tableLabels` for table and column resize tooltips, accessible names and width announcements. The developer guide demonstrates switching languages without resetting the grid or undo history.

- Distinguish table edges from column dividers with hover labels and cursors. Table and image resize handles now ignore movement, release and cancellation from other pointers. If the window loses focus during a table drag, the original widths are restored.

- Add optional `imageLabels` to `EditorView`, `FountainEditor` and `FountainComposer`. Switch built-in image captions, resize labels and load recovery messages in place. The [API guide](docs/API.md) includes a translation example.

- Copy and cut use the visible text selection even when the browser has yet to fire `selectionchange`. If a plugin rejects that selection, the editor prevents clipboard commands, typing, deletion and composition from acting on the old range. This also covers delayed rich paste. Pasting a phrase selected in either direction keeps its inline marks without adding extra paragraphs.

- Speed up retained Yjs history comparisons when two authors reconnect after offline edits. [Paired measurements](docs/PERFORMANCE.md#paired-reconnects-with-identical-drafts) found no consistent change for local-only Node drafts.

- Reduce repeated parsing when opening shared documents with alternating marks such as bold and italic. Existing retained Yjs snapshots use the same format.

- Translate the React text integrity inspector with optional `lang`, `dir` and `translate` props. Changing language preserves pending cleanup reviews. Text and selection inspections return a `TextIntegrityInspection` with full `invisibleCount` and `warningCount` totals even when the findings list is capped. Select All works for a document containing a single text-only block.

- Save large Book Studio drafts in a background worker when available and count words in shorter batches to keep the editor responsive.

- Transfer large Word manuscripts to Book Studio in validated batches and group repeated diagnostics in the background reader. The DOCX adapter still reports individual locations.

- Choose worksheet values per chart during Word import in Book Studio. Review horizontal and vertical ranges across worksheet tabs in Conversion Lab and apply numeric changes to a Word chart in one undoable edit. DOCX import accepts an optional `chartSources` weak map to associate native chart nodes with their package parts.
- Check the publication language before Kindle downloads in Book Studio. Standard EPUB export still supports undetermined language.

- Fit fixed-width tables to narrow EPUB reading areas while preserving the editable grid, row heights, header repetition and row splitting policy on reimport.

- Share `compactTableRows(editor)` between Book Studio and the React toolbar. The new `compact-rows` action clears fixed and minimum heights and preserves tighter cell padding. The `select-table` action selects the whole table for alignment. Hosts translating the table options hint should update its source string.
- Resize fitted tables from their free edge in both reading directions. Resize handles report rendered widths. Image handles support height adjustments and editor history.
- `EditorConfig.schema` now accepts a Schema instance as well as a schema specification. Use the owning instance for native nodes. Malformed text nodes with children are rejected before content is lost.
- Set `warningsOnly` on invisible-character scans to reserve the results limit for warnings. React AI panels now start a fresh session when their controller changes, keeping late responses from updating a different session.

- Book Studio prepares long page layouts in batches and shows sheet progress. The new `renderDOMPagePreviewSteps` iterator lets hosts yield to the browser between sheets or abandon a pending preview.

- Illustrated EPUB exports skip HTML tokenization of embedded image data. EPUB and ODT exports decode images directly into byte arrays to reduce memory use.

- Book Studio now supports cancellable large Word imports, continuous manuscript scrolling, standalone cover previews and table alignment within the writing area. Recognized Word covers and contents open as front matter in newly imported books.
- Add the optional `illustrated` profile to EPUB import and export for larger manuscripts. The standard limits remain the default. EPUB metadata and export options now support `pageProgression` independently of paragraph direction.
- Allow trusted Yjs snapshot readers to pass `{ gc: false }` when retaining deleted content for version history. Existing calls keep the Yjs default.
- Use the browser's text replacement range for spelling corrections and reject stale ranges that would delete intervening blocks or inline objects.

- Add opt-in [atomic groups for shared attributes](docs/COLLABORATION.md#sharing-paragraph-settings). Editors can keep mutually exclusive indents and dependent line-height settings together while merging other fields independently. Use matching definitions in new rooms.

- Separate zero-width space cleanup from joiners, byte order marks and Mongolian vowel separators in the inspector. The optional `mongolianVowelSeparator` policy overrides the legacy `zeroWidthSpace` behavior for U+180E.

- Inspect and clean adjacent formatted text runs in one selection. The optional `SelectionSanitizationPreview.endPath` identifies the last run. Cleanup preserves marks and refuses changes that would compose characters across styles.
- Include optional `publishers` and `rights` arrays in imported EPUB metadata. Book Studio can edit these entries and contributor credits.

- Preserve a fresh text range inside a selected NodeView when a host restores focus after a toolbar command. This protects the figure during a caption correction.
- Guide authors to edit formatted captions beneath images in the React toolbar and add the corresponding Hebrew toolbar message.
- Preserve image titles, plain figure captions, selected illustration replacements and separate library covers in Book Studio original-layout EPUB exports. Keep earlier image files in the archive.

- Add optional `onUnresolvedLink(href, chapterIndex)` and `onOmittedImage(src, chapterIndex)` callbacks to EPUB export. Issues can include `chapterIndexes` in zero-based reading-file order. Callback values can contain private document data.
- Jump from Book Studio export warnings to affected sections, unresolved EPUB links and omitted Word or EPUB images. Keep the image panel in sync after replacing a file.
- Preserve figure placement and caption alignment across EPUB export and reimport. Keep inline image proportions for automatic dimensions in Word.
- Set section language and reading direction in Book Studio. Original-layout EPUB edits preserve unrelated files, and fixed section direction carries into Word paragraphs and headings.
- Retry interrupted local manuscript saves and protect unsaved work when switching or closing tabs.

- Export selected whiteboard objects as SVG or PNG with their internal connectors and bounds.
- Allow hosts to include an authorized document frame preview in whiteboard SVG and PNG exports. The launch board shows its saved checklist and table.
- Preserve unchanged blocks when receiving shared widget values, so pending image replacements stay attached through offline edits.
- Preserve tab-aligned Writer lists with nested indents and supported Roman, alphabetic, decimal, or bullet markers.
- Preserve Writer paragraph indents and supported list-header alignment through the editor and ODT and DOCX downloads.
- Keep continued and restarted Writer list numbers and unnumbered list-header text when importing ODT and exporting to ODT or DOCX.
- Open and position React contextual toolbars inside shadow-root and same-origin iframe editors.
- Localize the React outline and live character and word counts with the optional Hebrew catalog or host translations.
- Add an automatic Markdown table export option that uses HTML for tables with reported pipe-format losses.
- Import rendered HTML checklists and Tiptap task lists with an independent checked state for each item.
- Keep indented notes and subtasks attached to a Markdown checkbox on its own line, and recognize a tab inside an unchecked marker.
- Keep mixed trailing punctuation out of Markdown web autolinks and avoid repeatedly rescanning long links.
- Let Book Studio split and join identifiable styled paragraphs while preserving the original EPUB layout.
- Preserve comment highlights when editing imported Word and Writer comments and exporting them to DOCX and ODT.
- Preserve Word comment colors from embedded document themes in the review panel and in DOCX and ODT exports.
- Preserve supported formatting from named Word comment character styles in the editor and in DOCX and ODT exports.
- Keep EPUB contents links in reading order when chapters move across imported groups, and report entries whose nesting changes.
- Insert new sections in reading order within imported contents groups in Book Studio’s preview and EPUB and Word exports.
- Remove identifiable body paragraphs and paragraphs inside quotations when exporting an EPUB with its original layout in Book Studio.
- Keep the surviving paragraph’s formatting when a selection deletes everything up to its first character.
- Reduce work during collaboration checkpoint validation by checking each stored field once.
- Open saved collaboration rooms faster when their text streams contain a single retained run.
- Apply a newly joined collaborator's first text edit incrementally when it adds a fresh style definition.
- Reuse validated text partitions when a remote structural edit leaves their streams untouched.
- Speed up multi-block paste in collaborative rooms by inserting consecutive new siblings together at their destination.
- Reduce the saved size of new collaboration rooms by writing each parent's child references together.
- Open large saved collaboration rooms faster by sorting only application attributes during retained node reads.
- Preserve unregistered HTML wrappers as editable inert data in CommonMark source review, including their stored attributes, supported inline formatting, and nested document blocks.
- Translate the React suggestion popup and search the built-in slash commands in Hebrew or English while keeping the document’s language and direction.
- Keep long drafts visible during input-method composition and preserve the composing caret through scrolling and peer edits.
- Resolve supported Word theme colors into editable text, paragraph and table-cell colors that survive DOCX export and reopening.
- Retain `normal` as a supported paragraph line-height rule when a source clears an inherited line height.
- Export verified text corrections and added bold or italic in the original EPUB layout from Book Studio, including combined edits within one source run.
- Locate edits to repeated EPUB passages from their original paragraphs and neighboring text when exporting with the original layout.
- Add and remove subscript and superscript in Book Studio’s original-layout EPUB export.
- Preserve underline and strikethrough edits in original-layout EPUB exports, including additions to EPUB 2 books.
- Add, update, and remove external web and email links in original-layout EPUB exports. Updating a whole link preserves its existing XHTML anchor and formatting.
- Recover Book Studio’s Library when a local draft is unreadable and load the latest saved revision when reopening a closed manuscript.
- Reopen an installed offline Book Studio on static hosts that vary asset responses by the request’s Origin header.
- Restore Book Studio’s manuscript tabs and active chapters after a reload, loading other drafts when their tabs are selected.
- Keep EPUB and Word conversion notes with their source filenames in Book Studio’s local drafts and project files.
- Draw visible horizontal-bar chart targets and reference lines inside Word plots and recover their numeric values on reimport.
- Save supported title, author, language, and description changes in the original EPUB package while preserving its reading files.
- Insert new paragraphs at uniquely matched locations when exporting an EPUB with its original layout.
- Remove identifiable blank paragraphs when exporting an EPUB with its original layout, including when other paragraphs were inserted.
- Expose the archive-relative package path on EPUB import results.
- Show explicit page breaks in Book Studio’s scrolling preview.
- Preview and print full-size Book Studio sheets with saved paper size, margins and page breaks.
- Keep the print preview open while writing in Book Studio and refresh it after edits.
- Preserve the line spacing of EPUB paragraphs with a uniform imported font in Book Studio’s print layout.
- Import explicit EPUB page breaks from embedded and packaged chapter stylesheets.
- Preserve supported EPUB quote and chapter formatting from descendant, direct-child, and ID selectors.
- Preserve inherited EPUB line spacing and first-line indents in editable paragraphs and printed pages, including explicit resets.
- Set before and after spacing and line height for selected paragraphs in Book Studio, with undo and original-layout EPUB export for identifiable paragraphs.
- Retry linked illustrations that failed to load in Book Studio’s print preview.
- Keep the printed table of contents links inside the Book Studio page preview.
- Use Book Studio’s selected paper size and print margins in Word exports, and preserve chapter starts when the manuscript already has a page break or opens with a table.
- Set custom paper dimensions and four individual margins in inches or millimetres for Book Studio's page preview, PDF, and Word exports.
- Mirror inside and outside margins on facing pages in Book Studio and preserve the setting in Word and Writer files.
- Add automatic page numbers or “Page X of Y” in Book Studio, with outside-edge alignment, an optional blank first sheet, and editable Word page fields.
- Prepare a no-bleed paperback interior in Book Studio with a projected KDP margin check and a separate cover outside the PDF and Word exports.
- Fit responsive body images to the Word page width and preserve their raster proportions when height is automatic.
- Save paragraph and heading alignment changes in the original EPUB layout from Book Studio.
- Remove bold or italic from selected text in plain XHTML emphasis tags while exporting with the original EPUB layout.
- Preview the imported or edited original-layout EPUB with packaged styles and assets before downloading from Book Studio.
- Navigate authored EPUB 3 and EPUB 2 contents in Book Studio’s EPUB preview, including books with several sections in one reading file.
- Open several files together in Book Studio while keeping each manuscript and its undo history in a separate tab.
- Retain supported Word paper sizes, orientation, and margins when opening a DOCX as a Book Studio manuscript.
- Show imported Word running headers, footers, and dynamic page counts in Book Studio's page layout and printed PDF.
- Keep imported Word footnotes with their chapters in Book Studio and preserve independent notes from separate files in the published manuscript.
- Insert, edit, navigate and undo removal of footnotes while writing in Book Studio.
- Export EPUB footnotes with links in both directions, and reopen those exports as editable notes without importing their generated return links into the manuscript.
- Import chapter-local numbered EPUB 3 footnotes as editable notes and retain reader links for cross-file notes and custom symbols.
- Preserve supported EPUB stylesheet formatting, place recognized illustrated title pages and their cover artwork before the contents, and keep the exact original EPUB in Book Studio projects.
- Serve schema-validated FountainJS draft snapshots through the local HTTP reference and preserve drafts when a newer revision is already saved.
- Queue review notification events atomically in the SQLite comments reference and deliver signed webhooks with restart-safe retries.
- Add a local HTTP and SQLite comments reference with document-scoped permissions, retry-safe writes, and a browser adapter.
- Keep keyboard focus when opening or dismissing the Book Studio Library and when selecting a manuscript from it.
- Open password-protected PDFs with their password and retain encryption when saving permitted form and annotation edits.
- Send smaller checkpoint deltas during saves and catch-up in the local shared whiteboard and checklist.
- Apply the missing Yjs operations, including deletions, when an existing collaboration client catches up from a verified checkpoint.
- Reuse the verified document model when a collaboration client opens a checkpoint with matching wire state and root types. Skip the repeated wire check when the staged checkpoint has only been read.
- Keep React outline navigation in its own editor when a separate view contains the same heading anchor.
- Keep imported EPUB chapter languages and reading directions in Book Studio, saved projects, and EPUB exports.
- Fill and save protected PDF forms when the file permits form filling, with annotation tools disabled.
- Preserve EPUB 2 nested NCX contents and bookmarks and carry them into EPUB 3 exports.
- Keep numbered lists and indented code out of adjacent Markdown tables while preserving short rows and reference-like cell text.
- Keep Markdown continuation text inside nested lists and quotes when `--` or `=` is literal rather than a heading underline.
- Distinguish the generated HTML5 wrapper from an authored declaration when reopening reconstructed HTML source, including documents that end in an unfinished tag.
- Keep text runs consistent when a complete-source Markdown document is exported to safe HTML and reopened, including multiline links and formatted preformatted text.
- Undo and redo PDF annotations from the workspace toolbar. The controls show when there is an edit to undo or redo.
- Keep explicit EPUB page breaks editable in Book Studio and retain them in the exported reading copy.
- Open large collaboration checkpoints faster by skipping editor-only indexes on temporary validation copies.
- Render shaded chart ranges on the exported DOCX plot while retaining the editable chart and embedded workbook.
- Recover editable shaded ranges from DOCX files saved by LibreOffice Writer when the chart’s original extension metadata has been dropped.
- Keep collaboration status tied to the provider during connection setup, offline undo, and replay of shared edits.
- Keep heading, quote, and list prefixes typed on the checkbox line as checklist text. Authored nested blocks survive Markdown export and reopen.
- Preserve GFM `mailto:` and `xmpp:` contact links, including XMPP resources, when importing and reopening Markdown.
- Preserve edits that arrive while a version restore is saving its backup. Restore and Delete use keyboard-accessible confirmation dialogs with explicit cancellation.
- Open a PDF selected in the Conversion Lab in a separate PDF Workspace tab. The original pages and the lab’s existing drafts stay available.
- Open a PDF dropped or chosen in Book Studio in a separate workspace and keep the manuscript and its undo history.
- Place and resize an image, such as a scanned signature, on an original PDF page. The edited copy saves the image as a PDF stamp annotation.

- Insert a chart linked to an existing document table. One table can supply several charts. JSON and HTML preserve the link, and Word exports the current values in an editable chart workbook.

- EPUB import exposes the first Dublin Core creator and description, when present, as optional strings on `result.metadata`. Book Studio uses them to restore the author and description when opening a manuscript.
- EPUB import returns the declared raster cover in the optional `coverImage` field. Pass it to EPUB export to retain the book's cover when the image is outside the reading order.
- Word import and export preserve supported body bookmarks and their internal text links when the editor uses `HTMLAnchorExtension`. Book Studio writes the nested contents as links to the corresponding headings.
- Keep oversized illustrations together on one page when printing or saving a PDF from Book Studio.
- Retain hard breaks in Markdown headings and table cells, literal closing hashes in headings, and title text on links and images when exporting and reopening a document.
- Keep values in their original columns when pipe-table export flattens merged cells. The export report identifies where the merge was flattened.

## 0.5.0-beta.9 — 2026-11-30

- Preserve relative comment anchors when a tracked insertion splits a text run in a shared document, including paginated lists and tables.
- Keep the Vue 3 demo and the GitLab Vue 2 verification fixture on separate dependency-cache entries.
- Carry forward the GitLab, Directus and Outline integration showcases and their reproducible test evidence.

## 0.5.0-beta.8 — 2026-11-30

- Put Font family first in the Text styles panel, so keyboard activation moves focus to that field. The Selected text direction control stays in the same panel.

## 0.5.0-beta.7 — 2026-11-30

- Allow the whiteboard package to type-check in TypeScript applications that omit the DOM library. This beta also includes the GitLab, Directus and Outline integration showcases from beta.6.

## 0.5.0-beta.6 — 2026-11-30

- Showcase three real application integrations with reproducible local evidence. GitLab covers issue and merge request editing plus two-node rollback, Directus covers the Data Studio HTML field, and Outline covers shared document editing and rollback to the stock editor.
- Add multiple reference lines and shaded value ranges to charts, with one-step undo, image downloads, and editable reference-line series in Word column and line charts.
- Add an optional whiteboard model and DOM surface for arranging and connecting cards, with keyboard and touch controls, transaction history, and editable JSON board files.
- Add formatted notes and editable document cards to the whiteboard, with a separate text draft and read-only view. Earlier plain board files still open.
- Draw, select, move, and erase whiteboard strokes. Each stroke and erase gesture is undoable, and the board file preserves stroke geometry and ink.
- Add embedded PNG, JPEG, and WebP images to the whiteboard from a file picker, drop, or clipboard. Images can be described, resized, moved and connected, and their original bytes travel with the saved board.
- Download the entire whiteboard as SVG or PNG, including cards, formatted labels, connectors, ink, and embedded images outside the current viewport.
- Add optional Yjs collaboration for whiteboards, with author-specific undo, offline edits to separate text ranges, and portable snapshots of the visible board.
- Preserve a peer's typing when formatting the same shared whiteboard card, with independent undo for text and formatting.
- Preserve offline typing when a peer splits a paragraph on the same shared whiteboard card. Undoing the split keeps the other author's text.
- Keep offline edits on both sides of an adjacent paragraph join in the collaborative editor and shared whiteboard, including when the joining author undoes the change.
- Save a shared whiteboard card draft as one undoable change while retaining its typing, formatting and paragraph operations. Keep offline joined text with the correct fragment when another author splits the paragraph.
- Open a shared whiteboard from an admitted room and merge validated checkpoints while retaining pending edits. The local SQLite example demonstrates restart recovery across separate browser sessions.
- Place an independently stored Fountain document on a whiteboard with a document frame. The launch demo supports in-canvas editing, separate document history, read-only viewing, and board files that carry the attached document.
- The local shared-board example gives the attached checklist its own retained room, permissions, undo, and browser recovery through a server restart and tab reload.
- Document frames can fit their contents above an authored minimum height. Long documents scroll within the canvas. Automatic measurement leaves board history and saved geometry intact.
- Add portable custom whiteboard shapes with application-owned controls, board history, connectors, and a text fallback for unregistered renderers and graphics export.
- Copy and cut whiteboard selections across boards with their internal connectors, embedded assets, and authorized document snapshots. Paste creates independent copies and supports group undo.
- Export custom whiteboard artwork as standalone SVG or PNG through a host renderer, with portable labels for unavailable artwork.
- Restore focus after closing a whiteboard card editor, make focus visible in inline documents, and keep approval and document controls usable on narrow touch layouts.

- Preserve exact text, formatting and split positions when mirroring edits across bound slots so retained Yjs can merge those edits and keep author-local undo.
- Preserve formatting on empty text runs created by retained Yjs paragraph splits at marked boundaries.
- Bind multiple block slots to one editable answer. Mirroring and undo happen in a single transaction, and the issued-template validator rejects divergent responses.
- Add editable block slots with atomic fills and issued-template validation. The incident handoff demo separates the author template, protected response, and reader view.
- Restore the displayed document when the editor rejects a native composition, including edits to protected text in Firefox.
- Let template authors collect numbers, dates and Yes/No answers with typed draft storage, repeated fields and numeric comparisons.
- Add optional template fields for inserting reusable placeholders and projecting them to plain or formatted text in browsers and on servers. The plain DOM incident handoff shows the saved author document and its resolved reader view.
- Let template authors select host-registered text resolvers. Respondents can preview the result, and submissions preserve the completed document even if the resolver changes later.
- Upgrade older saved inline comments when their original quote and context match the current retained Yjs room. The reference comment store applies the upgrade only if the saved anchor still matches.
- Keep new inline comments attached through concurrent typing and paragraph splits in retained Yjs rooms. Comment providers can persist the optional room-relative range alongside the portable quote and positions.
- Improve review comment accessibility with named forms, Escape dismissal, focus restoration, and larger targets for touch. Apply chosen formatting from the first keystroke in an empty draft.
- Preserve keyboard focus while a new comment posts and return it to New comment if the author is still in the composer when it closes.
- Keep supported typography inherited from named Word comment paragraph styles, including direct formatting overrides on individual runs.
- Add formatting to new comments and replies. Keep newer drafts and formatting through delayed or failed submissions.
- Edit supported formatted comments in place with a separate undo history, preserving their links, formatting, and native Word and Writer export.
- Preserve explicitly assigned font faces, sizes and text colors in Word and Writer review comments, including when converting between the two formats.
- Review Writer deletions that span ordinary paragraphs. Rejecting restores the removed text, breaks, and supported styling. Accepting keeps independent edits typed later.
- Review supported Writer insertions that span text and paragraph breaks as one decision. Keep later typing inside the affected paragraphs independent from the imported insertion.
- Keep a Writer insertion spanning consecutive empty paragraph breaks as one review decision. Preserve text added between the breaks when reviewing or exporting it.
- Record Enter, Backspace and Delete at ordinary paragraph boundaries as single review decisions. Adjacent decisions stay independently reviewable in Fountain and are written as distinct DOCX and ODT revisions.
- Keep native tracked paragraph splits and joins reviewable in Word and Writer files. Accept or reject a boundary while keeping subsequent text edits.
- Record manual line breaks as single suggestions with the caret on the new line. Preserve pending breaks through both DOCX and ODT conversion.
- Keep Word headings with an explicitly unnumbered outline free of invented bullets.
- Review Writer text insertions and deletions inside list items and table cells. Keep them pending when converting to DOCX or saving to ODT.
- Keep web and email citations clickable in Word and Writer comments while preserving the label across differently styled runs.
- Keep supported comment formatting and paragraph breaks when converting in either direction between Word DOCX and Writer ODT.
- Preserve common Word comment formatting and line breaks through DOCX import and export. The React review panel and new `FountainCommentContent` renderer display supported comment formatting.
- Keep direct Writer comment replies, their authors and dates, and resolved threads through ODT import, export, and Word conversion.
- Keep direct Word comment replies, their authors and dates, and resolved threads through DOCX import and export.
- Retain supported Word row additions and deletions as pending DOCX review decisions. Ordinary imports omit deleted rows.
- Retain supported Word run-formatting revisions as pending DOCX review decisions, including the earlier marks for rejection.
- Keep supported Word text insertions and deletions pending through DOCX and ODT review in the Conversion Lab.
- Import and export attached Word range and point comments, including DOCX and ODT conversion in the Conversion Lab.
- Review pending Writer insertions and deletions in the Conversion Lab and export them as native ODT tracked edits.
- Keep Writer range and point comments attached through ODT import, editing, and export. The Conversion Lab opens them in its local comments panel.
- Preserve editable Writer headers and footers, including first-page and even-page variants and live page number and page count fields.
- Keep Writer footnotes editable through ODT import and export, including multi-paragraph note bodies and repeated number references.
- Import and export supported Writer formulas as editable native ODT math. The Conversion Lab compiles edited TeX and keeps unsupported source readable with an export issue.
- Export an editable native Writer ODT from the Conversion Lab or Node. Preserve supported lists, table placement and spans, embedded raster bytes, and single-style paper dimensions and margins.

- Import ODT locally in the Conversion Lab and pure Node. Keep supported Writer text styling, list numbering, table spans, and embedded raster images in an editable draft.
- Preserve subscript and superscript on ordinary text through native Word export and reopen.
- Preserve authored EPUB 3 contents labels, groups and bookmark destinations through editing and EPUB export.
- Keep EPUB chapters as editable document sections. EPUB export follows the draft's chapter order and rewrites cross-chapter links to the resulting files.
- Keep supported EPUB chapter links clickable in the Conversion Lab preview and reading export, with warnings for unresolved destinations.
- Import supported native EPUB MathML as editable inline and block equations, and export validated semantic math as offline MathML with the original TeX.
- Export a reflowable EPUB with a heading-based contents list and packaged raster images. The Conversion Lab can reopen the generated book and report unsupported content.
- Import reflowable EPUB through the optional DOM-free `fountainjs-editor/epub` entry or the Conversion Lab. Keep the linear chapter order and supported embedded raster images, report omissions, and download the untouched original.
- Download a standalone Angular Reactive Forms starter from the developer guide and Angular demo. It validates, saves and reopens an incident handoff with rich-text notes.
- Translate the supplied React toolbar, configuration panels, upload messages and clipboard history through the host. Set the toolbar language and direction independently of the editor document.
- Opt into the Hebrew toolbar and clipboard picker with `fountainjs-editor/locales/he`. The default editor and React bundles do not load the catalog.
- Translate both React review panels with a host callback or the optional `fountainjs-editor/locales/he/review` catalog. Switching language keeps comment drafts, filters and open suggestions.
- Localize comment anchors and tracked change markers inside an existing view with the optional `fountainjs-editor/review-dom` binding.
- Localize version history, preview, comparison and restore controls. Comparisons distinguish an authored version named “Current document” from the live document.
- Round-trip fixed paragraph and heading direction in DOCX with native Word paragraph properties. Preserve logical alignment and write declared font size and family for complex-script text.
- Preserve editable inline HTML direction isolation with `<bdi>` in the default schema. Nested isolation, formatting, and surrounding automatic direction survive HTML reopening.
- Set, change, or remove inline direction isolation under **Text styles**. The DOM-free command preserves character order, marks, and mapped text positions.
- Paste text copied from inside an isolation as an inline fragment. Plain-text copies preserve explicit line breaks inside the isolate.
- Keep mention, emoji, and slash-command suggestions linked to the editor while options are available. Improve default contrast for suggestions and editor controls.
- Join or reconnect to verified collaboration checkpoints faster when the client has no saved updates, already holds the checkpoint, or merges to the same wire state.
- Reuse the verified merge projection when reconnecting with unsynced edits.
- Compare checkpoint bytes directly to reduce validation time on large collaboration rooms.
- Build eligible plain text leaves directly when projecting a collaboration room and collect the proof the first edit needs in the same pass.
- Rebuild only the affected text path after a verified local Yjs edit. The writer checks the resulting shared text against the editor transaction before reusing the projection.
- Refresh only the affected Yjs streams for eligible remote text edits and preserve the room’s existing partition map.
- Skip syntax highlighting in document branches with no code blocks and avoid a redundant collaboration update when the connection status stays healthy.
- Replace an isolated block directly when the DOM paths and surrounding render context are still current.
- Rebuild only the changed text leaf and its ancestors for eligible remote Yjs edits. Custom factory rules and structural or formatting changes use the full projection.
- Reuse collaboration text indexes after a checked edit with unchanged structure. This reduces receive time in the recorded 5,000-paragraph replay.
- Keep a pending image replacement attached to its block when another author edits neighboring content.
- Skip the block-move lookup during isolated DOM updates with a new block identity. This reduces mounted rendering time for the recorded large-document collaboration replay.
- Restore a disclosure’s stored open state when the application rejects a native toggle. Read-only expansion stays local to the reader.
- Keep audio and video players, their playhead positions and their load status when switching the editor between editing and read-only modes.
- Changing a Vue document field between editable, read-only and disabled keeps its existing view mounted. Custom blocks can preserve their controls and local UI state by implementing `updateEditable`.
- Set `fountainReadOnly` on Angular document fields to keep their values available for selection and form submission. Disabling, enabling and changing read-only mode now keep the same editor view.
- Use `fountainDocumentField` from `fountainjs-editor/svelte` to edit portable document JSON in a Svelte form, track blur, set read-only or disabled mode, and reset the editor from an external value.
- Share repeated bundle literals to reduce the distributed ESM and CommonJS code.
- Clear all marks from a text selection or wrap selected blocks in a schema-defined container with one undoable command.
- Import an existing DOM body with `HTMLImporter.parseBody`. Schema extensions can retain attributes on imported containers, own a mark’s HTML formatting, and register application link protocols. Use `isSafeLinkHref` to check destinations against the host’s link policy.
- Set `readOnly` on the Vue document field to keep its content available for selection and copying while preventing edits.

## 0.5.0-beta.5 — 2026-11-22

- Display invalid chart axis ranges inline. Firefox users can correct a value and apply it with the next click.
- Verify a restarted chart feed refreshes once and makes no further requests across three intervals after Stop.

## 0.5.0-beta.4 — 2026-11-22

- Open the homepage at the top on a fresh visit. Direct links to sections still work while the collaboration and tracked-changes examples initialize.
- Update the public declaration snapshot for the chart and diagram exports and optional HTML serialization hook for marks. The release check verifies 468 declaration files.

## 0.5.0-beta.3 — 2026-11-22

- Completed the six local acceptance gates for GitLab CE 19.5.3 on build `1f16e1b0`, including two-node deployment and rollback. Physical mobile and hosted staging verification remain open. [Qualification ledger](https://github.com/eddolo/fountainjs/blob/v0.5.0-beta.3/integrations/gitlab/COMPATIBILITY_SUITE_PLAN.md)
- Added a Directus 12.7.0 HTML field integration for evaluation. Its matched browser workflows cover toolbar editing, source preservation, inline and captioned images, image presets and stock-editor rollback. [Integration status](https://github.com/eddolo/fountainjs/blob/v0.5.0-beta.3/integrations/directus/README.md)

- `toggleQuote(editor, 'selection')` can lift part of a block quote while preserving quoted content on either side. The Directus Block quote button uses this mode.

- `toggleList` accepts an optional `'list'` scope for switching an entire bullet or numbered list while keeping the selection. The Directus toolbar uses this mode.

- Smart typography preserves literal punctuation inside code blocks and inline code, including Mermaid arrows typed character by character.

- Block insertion at a text cursor now reports when the application rejects the edit.

- Add `fountainjs-editor/diagrams` for editable Mermaid code blocks and read-only previews. Applications supply a Mermaid browser script URL. The diagram source survives Markdown export and reopening.

- Markdown typing shortcuts now preserve literal markers in code and existing text after the caret in prose.

- Paste tab-separated spreadsheet rows at a table or chart cell. The grid grows to fit, extends column headers across new columns, and Undo restores the original cells. Quoted tabs, line breaks and quotes survive plain-text grid copying.

- Keep table headings visible in DOCX viewers and restore header scope when reopening older Fountain exports.

- Add optional table-backed bar, column, line and pie charts to the editor with SVG and bitmap image downloads. Convert an existing table to a chart and back while keeping its cells and formatting. HTML retains the plot and editable data. DOCX export includes a native Office chart, an embedded Excel worksheet and the formatted table. Label the category and value axes and set their numeric display range and major tick interval in the editor, image downloads and native Word charts. The table and exported workbook retain values outside that range. Add a labeled target from the chart controls. Column and line targets export as editable Word series. Grouped bars, columns and lines compare multiple named data series on one scale. Paste spreadsheet rows or delimited text, preview the chart and insert it with one undo step. Type `:::` in an empty playground paragraph to draw chart rows in place and undo back to the source. Reopen a chart as CSV to revise multiple values and its type in one edit while keeping the title, target, scale and matched cell formatting. Import a UTF-8 CSV or JSON file or link an API feed and refresh it on demand or at an author-selected interval. Scheduled checks preserve the caret and discard a pending response if the chart has been edited. Detach a feed to edit its snapshot, then reconnect when ready. A failed reconnect keeps the draft. Undo restores its data and detached state together. Refresh preserves matching cell formatting and supports undo. Use the chart table or the new `insertChart` command. Reimport restores supported plotted series and keeps independently edited companion tables. Download the original embedded XLSX from the Conversion Lab, or request its bytes with the DOCX importer.

## 0.5.0-beta.2 — Shared editor views and collaboration performance

- Keep the caret in the active editable view when two views share an editor.
  Typing and formatting in a repeated rich-text field retain focus and share undo history.
- Report rejected widget operations to their callers. Widget controls can restore their displayed
  value when an application refuses a transaction.
- Avoid rewriting unchanged DOM cursor paths while typing. Moving a block still updates its path.
- Reuse eligible retained collaboration lookup indexes and plain-text partitions when applying
  remote changes. The comparison records report separate measurements for processing updates
  and for the full editing workflow on large documents.
  [Typing measurements](https://github.com/eddolo/fountainjs/pull/27) ·
  [Remote update measurements](https://github.com/eddolo/fountainjs/pull/32)

## 0.5.0-beta.1 — 2026-11-17

- Require explicit interaction before loading third-party iframe content in an
  editable view. Returning to prose unloads the provider so late script-driven
  focus cannot truncate typing. Reader playback and stored/exported attributes
  remain unchanged.

- Reuse proven unchanged retained-collaboration position indexes after native
  text edits while preserving complete factory validation and full fallbacks.
  Keep held/fresh anchors coherent through length changes and reentrant reads.

- Avoid quadratic copying when indexing many duplicate stable node IDs. Preserve
  complete immutable collision groups, fail-closed lookup, paths and snapshots;
  remove the redundant private dictionary copy during ordinary index rebuilding.

- Add an explicit JSON export option to omit only a proven automatic trailing
  caret repair before persistence. Preserve authored blanks and root metadata.

- Add optional canonical Markdown block serializers for host-defined syntax,
  retaining native list/quote indentation and explicit fallback loss reports.
  Preserve GitLab suggestion source and range metadata in typed nodes through
  editing and JSON/HTML clipboard; active inline review/apply remains guarded.
  Route specialized code-region focus and nested Tab input to their code source.

- Support GitLab not-applicable tasks with N/A controls, keyboard activation,
  undo and explicit third-state validation. Preserve state through Markdown,
  HTML and clipboard; verify concurrent peer typing and real MR/wiki saving
  across application restart. Keep numbered task text aligned.

- Preserve mixed ordinary/task lists and numbered checkboxes through Markdown,
  HTML, clipboard and GitLab source conversion. Keep item kinds through list
  editing, undo and concurrent peer typing; render nested bullets and numbered
  checkboxes correctly. Report unsupported checkbox state in DOCX export.
  Verify actual MR/wiki editing and persistence across application restart.

- Prevent GitLab checkbox spacing and structural list newlines from accumulating
  in task text during rich/source conversion. Preserve authored whitespace and
  newline entities; verify task undo/redo and repeated MR/wiki edits through restart.

- Accept GitLab's inactive null suggestion context in ordinary thread edits and
  replies. Keep active suggestion guards; verify real MR discussion persistence
  through rich editing, replies, whole-thread resolution and application restart.

- Load KaTeX styles on direct entry to the private GitLab editor, avoiding
  duplicate visual equations. Add real merge-request/wiki save and restart checks.

- Keep the private GitLab Note control with related document tools. Stack note
  actions, separate removal, and preserve keyboard focus and mobile docking.

- Preserve shared footnote identity when moving a successful cut within one
  editor. The first matching paste reuses unchanged owned bodies; changed
  dependencies, ordinary copies and later pastes remain independent. Restore
  definitions removed by the destination selection. Cut/paste undo separately,
  refused pastes retain the transfer, and undo/replacement/view teardown clear
  it. GitLab keeps the original labels for reused notes. Refused cuts report
  that content was copied but not removed, and a copy observer cannot redirect
  deletion to another selection.

- Group the private GitLab toolbar by history, text formatting, lists and
  document tools so wrapping preserves related controls. Keep attachment,
  Markdown paste and media together; shorten the visible media trigger while retaining
  its accessible name and keyboard shortcut. Give media actions separate rows,
  a prominent Properties action and a divided destructive action.

- Render individual footnotes as `aside` elements, where `doc-footnote` is an
  allowed role. Keep importing older `section` carriers with their native IDs
  and private GitLab source labels intact. Put `doc-noteref` and its accessible
  name on each reference link instead of the superscript wrapper.

- Copy cell selections through the structured clipboard pipeline, including
  owned footnote definitions and span-aware TSV. Rich grid paste preserves
  marks, custom cell/widget data and merged geometry, grows table bounds and
  maps untouched content through the existing restructuring transaction.
  `pasteTableCells` additionally accepts a table `Node`;
  `extractTableSelection` returns a model slice. Single-cell fill retains target
  merges, source tiles clip at an explicit selection boundary, and crossing
  target spans split while retaining content anchored outside the paste.
  Plain TSV behavior and explicit nested-table insertion remain available.
  Deferred rich-paste fallback still distributes TSV when HTML is unavailable,
  with an explicit loss report. Refused model pastes preserve the exact editor
  state and publish no intermediate update; TSV placement honors transaction
  filters.

- Keep copied footnote references together with their complete owned bodies.
  Pages paste remaps colliding note identities and retains shared references,
  nested note links and marks in one undoable operation. Add optional model
  clipboard hooks to `PluginProps` and `createFootnoteClipboardPlugin` in the
  Pages entry for host-specific labels and validation. Clipboard text formatting
  leaves `Node.textContent` unchanged. A refused model paste rolls back without
  silently retrying as lossy plain text. Cell selections use these same ownership
  hooks.

- Isolate handled native copy/cut/paste events in the private GitLab view so its
  page-wide reader clipboard transformer cannot overwrite Fountain's formats.
  Unhandled events still delegate to the host.

- Keep the native typing caret visible after local edits in the focused DOM
  view, including after scrolling to toolbar controls. Reveal the caret range
  through nested vertical/horizontal scrollers rather than centering a whole
  long paragraph. Respect host scroll padding and the visual viewport; remote
  updates, active composition and focus in external controls do not trigger
  this automatic reveal.

- Match mention, emoji and slash suggestions across contiguous formatted text
  leaves. `InlineAtomRange.endPath` optionally identifies the final text leaf in
  the same inline parent; existing single-leaf ranges and call signatures remain
  valid. Inline-atom insertion now maps only the replaced query, keeping outside
  anchors stable through edits and rebased undo/redo. Suggestions choose the
  nearest eligible trigger and support bounded prefixes up to 64 characters,
  including technical reference prefixes such as `[vulnerability:`.

- Keep representable pipe-table column alignment free of false loss reports;
  report cells whose physical alignment differs from their column. Standalone
  physical-left and logical alignment reporting remains in place. Reopening an
  explicit `:---` column retains physical-left intent under RTL presentation;
  implicit `---` columns stay implicit during canonical export and reopening.
  The optional HTML-flow cell descriptor adds `explicitLeft?: true` so adapters
  can preserve this distinction without changing existing callers.

- Keep cold inline-image replacements visible while lazy loading, then release
  their temporary minimum geometry after decoding. Preserve custom renderers,
  authored dimensions, and the document's saved/exported attributes.
  Explicit selection reveal also scrolls selected nodes into view, including
  image replacements below the current viewport.

- Keep the caret at a deleted inline atom's position when neighboring text
  cannot own it. Typing after deletion, including undo/redo, stays in the same
  paragraph instead of creating an extra blank paragraph or replacing a neighbor.

- Add opt-in `MarkdownExportOptions.omitTrailingCaret` to omit only the editor's
  still-empty automatic trailing paragraph. Authored blank paragraphs and the
  document itself remain unchanged; default export behavior is preserved.

- Preserve required list, quote and table-cell containers when removing their
  final block, recover selection through empty intermediate containers, and land
  the caret in the immediate replacement or following block.

- Preserve the nesting order of existing marks when their attributes change.
  Markdown export keeps a continuous outer link across differently formatted
  text, including reference links, instead of creating separate reader links.

- Add `EditorViewOptions.handleFiles` for host-owned upload/insertion after native
  paste selection and drop positioning. Configured handlers receive all file
  types; rejection reports an error without default image embedding. Existing
  image/asset upload behavior remains the default when no handler is configured.
- Add `view.scrollSelectionIntoView()` for explicit post-insertion reveal,
  including collapsed native ranges without a measurable caret rectangle.
- Keep the caret after the final inline item in rich paste, including image-only
  fragments in empty paragraphs and insertion into a non-first formatted text
  fragment. Preserve its location through undo/redo and report host-filter refusal.
- Keep generated empty caret anchors unformatted in exports while preserving the
  next typing format. Local history snapshots now retain optional `storedMarks`
  so undo/redo restores that format as well as the document and selection.

- Show placeholders for an actually empty document, including its normal empty
  paragraph/text node. Hide the hint during focus and typing, restore it after
  deletion, and keep it out of document content and exports.

- Preserve authored paragraph attributes when inserting rich content. Alignment,
  explicit direction and custom structured metadata stay attached to their block
  instead of disappearing when a single paragraph is merged into surrounding text.

- Add `MarkdownSourceSnapshot.capture(source, document)` for explicit source
  binding after a host-owned Markdown converter. It validates the supplied
  document and preserves untouched source exactly without requiring Fountain's
  parser or AST. It does not infer frontmatter or block/source mappings;
  edited output remains canonical unless the host supplies its own mapping.
- Repair native End/typing at inline-atom boundaries, including Firefox's
  caret endpoint inside an uneditable atom's display text. Structural caret
  mapping retains the correct side of the atom and leaves widget controls alone.

- Add `editor.setEditable(boolean)` to change interaction mode without
  replacing the document, selection or undo history. Views update accessibility
  state and task/custom controls; unfinished composition is cancelled. Read-only
  editing/history shortcuts stay blocked, including Backspace browser navigation.
  Undo/redo commands and availability queries now respect read-only mode.
  Explicit host/remote document transactions remain possible; interaction mode
  does not replace backend authorization.

- Paste reports now distinguish refused insertions with `outcome: 'rejected'`
  and an `insertion-rejected` issue instead of falsely reporting inserted text.
  Refused valid rich content is not retried as plain text to bypass editing
  rules. Hosts handling the outcome union exhaustively should add the new case.
  The homepage displays its character limit and explains refused pastes.

- Defer pending virtual viewport/measurement work during an external control
  press so it cannot move the target before the click. Resume on pointer release,
  cancellation or window blur, and remove the handlers when the view is destroyed.
  Composed event paths also preserve controls inside open Shadow DOM.

- Demo export messages report a download request rather than claiming the
  browser completed the download. Actual file delivery remains independently
  checked in browser journeys.

- The default `fountainjs-editor/yjs` entry now uses retained storage.
  Existing XML rooms require `fountainjs-editor/yjs/legacy` or an explicit
  migration. Supported Yjs versions start at 13.6.32. Read
  `docs/YJS_DEFAULT_ADOPTION.md` before upgrading a persisted room.

- Distinguish omitted Word automatic width from a new Fountain table's
  full-width/complete-fixed-grid defaults. DOCX export reports default-width
  materialization rather than silently switching sizing policy on reopen.
  Native layout certification remains outstanding.

- Avoid duplicate cursor labels when empty formatted text runs share a position,
  including after edits across paragraph boundaries.

- Keep document undo and redo shortcuts working when focus returns to a toolbar
  button after an image edit or a configuration panel closes. Native form
  fields retain their own keyboard handling.

- Keep keyboard-selected slash commands, mentions, and emoji visible in their
  picker, and let Tab dismiss the picker and continue normal navigation.

- Add a Vue document field with JSON `v-model`, disabled state, and a form demo
  covering typing, submission, undo and reset.

- Retain complex Word page-number and page-count fields in supported headers
  and footers so pagination and DOCX export can recalculate them after edits.

- Keep a comment thread marked as saving until all of its writes settle.
  Late edit responses preserve newer revisions and deleted threads.

- Keep newer comment text and target changes while a submitted comment is
  posting, and prevent duplicate sends while waiting for the provider.

- Retain comment edits across homepage room switches and after a failed save.
  A completed save keeps any newer text entered while it was pending.

- Restore the homepage's new comment and reply drafts when returning to their
  room, including the saved inline selection when the document matches.

- Keep both homepage editors and their open comment in the original room when
  preparing a room switch fails, so the switch can be retried.

- Keep private edits when a detached retained Yjs editor tries to rejoin.
  Shared undo and redo resume after the room opens again.

- Honor collaboration cancellation or room replacement requested from an
  editor status subscriber, and stop publishing selection to retired adapters.

- Keep keyboard focus in the Conversion Lab after removing files or footnotes.
  Removing a file selects the neighboring file.

- Stop retired Yjs sessions before they can apply shared content or start transport.

- Preserve local drafts that change during a retained Yjs checkpoint install.

- Hide nested Word field values that occur inside another field's instruction.

- Reconnect unreferenced DOCX footnotes at the cursor in the Conversion Lab.
  Undo preserves the original note.

- Preserve cached Word field results as editable text and report omitted
  field instructions in the document body.

- Preserve line breaks and structural selections in clipboard history by
  saving the same plain text as ordinary copy and cut.

- Preserve DOCX hyperlinks on hard line breaks and embedded inline pictures.

- Preserve custom blocks’ native drag controls when editor selection changes.

- Restore editor selections by looking up their exact DOM paths, avoiding
  temporary lists of every mounted text or block path.

- Preserve Word nonbreaking and optional hyphens as editable text and restore
  their native DOCX elements on export.
- Keep Conversion Lab print previews stable when images are unavailable.
  Printable pages keep captions and omit image editing controls.
- Preserve the UTF-8 byte-order mark on Markdown round trips in the Conversion
  Lab and Node.js starter. The starter rejects malformed UTF-8.
- Let the collaboration demo recover in a new tab after a failed bundle load
  and let the migration fixture retry blocked local storage without discarding
  a saved draft.
- Reduce temporary allocations when checking retained collaboration metadata.

- Name checklist checkboxes from their own task text in the editor, reader
  and standalone HTML. Blank tasks have a fallback name.

- Announce read-only editor surfaces as read-only textboxes and show saved task
  states with disabled checkboxes. In editable documents, refused task edits
  restore the displayed checkbox value.

- Retain Word row splitting rules, including inherited table defaults and
  explicit overrides, through Fountain HTML and DOCX. The import report flags
  the difference when a row may split in Word and the page preview keeps it
  whole.

- Retain signed Word table indents through DOCX and Fountain HTML. The editor
  and page preview apply leading indentation. Native-only placement and
  unsupported indentation declarations are identified in the import report.

- Top-align cells in tables with physical appearance when the cell leaves
  alignment implicit. Explicit alignment stays in control.
- Preserve Word table row minimum and exact heights in JSON, Fountain HTML
  and DOCX. The editor and paged preview allow rows to grow to fit text.
- Add the DOCX export option `omitTrailingCaret`. The Conversion Lab enables
  it so an untouched automatic typing paragraph cannot move a terminal table
  in a native Word reader.
- Preserve top, center, and bottom Word table cell alignment in the editor,
  page previews, HTML and DOCX. Cell appearance now accepts
  `verticalAlign` as an optional property.
- Keep the original Markdown and HTML spelling when appending blocks in source
  review, provided the complete file reparses to the edited document.
- Keep native disclosures and media controls on visual page sheets out of the
  tab order. The continuous reading view provides the keyboard controls.
- Show the continuous reading view when keyboard focus enters a paged
  preview's links. Cross-references keep focus within that view, and printing
  still uses the physical sheets.
- Keep inline Word tables free of editor-only outer margins in the editor,
  HTML and paged output. Report unsupported floating-table positioning.
- Keep display equations with paragraph layout from adding default renderer
  spacing on top of the imported paragraph spacing.
- Let figure captions with their own paragraph layout use the document column
  in the editor, HTML and page previews while the image keeps its own size.
- Build a paged preview of the active Conversion Lab draft and print it or save
  it as a PDF. The preview uses supported DOCX header and footer offsets, keeps
  site styling out of the document, and clears when the draft changes.
- Use `omitTrailingCaret` in DOM page measurement for read-only output that
  skips the editor's automatic typing paragraph while retaining authored blanks.
- Reopen HTML and Fountain JSON downloads from CommonMark source review in
  the Conversion Lab with the source-review schema.
- Restore keyboard focus after closing clipboard history or pasting from it.
  Enter in search pastes a single match, and each Paste button names its entry.
  Removing or clearing clips returns focus to search and updates the live
  result status.
- Build collaboration projection reuse indexes with the existing path bindings
  to reduce repeated work in large documents.
- Decode plain collaboration text runs directly and check for empty field
  aliases only when projecting an empty run.
- Speed up continued collaborative typing when formatting leaves the final
  text run at a nonzero offset in shared storage. Appending there preserves
  the existing author undo and relative anchors.
- Keep an untouched empty paragraph's original shared text record when an
  earlier block is split or moved. Undoing that split no longer removes layout
  metadata needed by a peer's concurrent typing in the empty paragraph.
- Avoid repeated whole-pool counting during retained collaboration and skip
  reconciliation of unchanged sibling text when splitting a paragraph. Exact
  capacity checks remain in place when the conservative key-count bound is
  insufficient; storage limits and the shared representation are unchanged.

- Preserve native caret movement and backward selections during collaboration
  presence and decoration updates. Capturing a browser selection no longer
  schedules a stale restoration after the next arrow-key movement; explicit
  editor commands still restore their intended selection. Structural commands
  remain responsive when nested presence updates arrive before the new document
  has rendered.

- Reserve retained collaboration storage for a complete transaction before
  changing shared data. Storage/formatting capacity refusals keep the local
  draft and leave peers unchanged, including multi-step and hidden-text cases.
  Ordinary metadata changes and edits in a 25,000-paragraph document remain
  supported without reserving replacement nodes for untouched content.
- Stop a local Lean check when its browser request is cancelled, including
  cancellation after the full source has already reached the bridge.
- Bind retained collaboration admission, writes and cleanup to the original
  document, provider and awareness objects. Reusing the caller's options can
  no longer redirect a pending checkpoint into another document or leave the
  original provider and cursor listeners attached.

- Breaking beta collaboration change: `/yjs` now uses retained character and
  node identities. Existing XML rooms require the explicit `/yjs/legacy`
  entry or a verified migration; an import change never migrates stored data.
  The supported Yjs peer range now starts at 13.6.32. See
  [the adoption guide](docs/YJS_DEFAULT_ADOPTION.md) before upgrading.
- Keep offline child edits recoverable when another author deletes their
  containing block or undoes its creation. Undo changes visibility while
  retaining the shared storage needed by peers and later redo.
- Refuse to initialize an empty shared document attached to a provider before
  a verified room has loaded, preventing an upgraded client from sending a
  different storage format into an existing room.

- Let the room migration reference review a saved legacy paragraph and apply
  an explicit edit to the corresponding retained paragraph. The write checks
  the reviewed revision and keeps the archived draft intact. The demo lists
  changed text-only paragraphs and preserves proposed text during review refresh.
  A lost apply reply can be retried after reload without writing a second revision.
  Pending reviews block keyboard undo and nested controls; rejected custom
  proposals remain recoverable through another reload.

- Keep React toolbar keyboard navigation moving past hidden and disabled
  controls, and within the toolbar that owns the focused control.

- Keep malformed Markdown link and image destinations literal while parsing
  valid quoted titles that contain parentheses.

- Keep retained rooms editable after competing quote and list wraps. A
  displaced empty wrapper stays out of the document view, and undo can recover
  the surviving paragraph placement without losing a peer's typing.

- Switch a mounted editor to a verified retained or XML room using
  `bound.createAdapter`. The destination gets its own undo history, and a
  rejected initial document leaves the local draft available for recovery.

- Reduce retained Yjs checkpoint growth from block moves using shorter
  private identifiers. Existing rooms and application node IDs stay readable.

- Keep the original stable ID when an editor pastes a copy before its source.
  The collaboration demo gives offline copies distinct IDs and keeps its
  settings controls attached to the original card.

- Preserve a rejected local collaboration draft through later peer updates.
  The public demo labels incomplete room switches and can download each copy.

- Preserve structured Yjs map entries outside the editing client's ownership
  while still removing and undoing entries for its own deleted nodes.
- Preserve deletion history while the retained room authority builds a
  checkpoint, so valid deletes can pass the exact reopen check.

- Verify saved structured field maps when opening retained rooms. Incomplete
  definitions are refused, and reopened editors see the merged field values.
  Coordinated room offers declare the required map name, including custom
  names, so a client can detect missing configuration before admission.
  Checkpoint-based admission also validates the merged map before binding and
  refuses a local update that would rename the authority's saved map.

- Load the legacy XML adapter when a verified room selects the legacy format.
  Retained-only room sessions avoid that module during startup.

- Keep untouched Markdown source after proven visual edits in a document with
  a whole-document HTML projection. Report when the Conversion Lab falls back
  to rewritten Markdown.
- Add CommonMark source review to the Conversion Lab. Preserve supported raw
  HTML as inactive data, retain Markdown spelling through edits, and export
  an offline HTML reader.

- Suspend shared writes, undo and presence when a mounted Yjs editor cannot
  apply a peer document update. Keep the local draft editable while the host
  opens a fresh collaboration session.

- Assemble DOCX package relationships and manifests once per export, bringing
  the CommonJS DOCX entry below its size limit.

- Pin the admitted room root through editor mount and live editing. A replaced
  retained root or detached XML fragment leaves the local draft available and
  suspends shared writes and undo.

- Keep the saved revision when an already-integrated retained Yjs update is
  retried after a lost reply, including updates to a retired recovery branch.

- Resolve Word footnote IDs and types by namespace and reject IDs shared by a
  separator and an ordinary note. Verify that an edited footnote survives a
  browser download and renders in LibreOffice.

- Preserve Word's whole-table left, center and right placement through editing,
  safe HTML and native DOCX export, separately from cell text alignment.

- Preserve Word inline drawing distances and omitted sides through DOCX, JSON
  and safe HTML. The scientific DOCX fixture's repeated header now matches its
  original logo and text positions in LibreOffice.

- Use the next distinct rule when a custom HTML import rule declines. Browser
  paste now skips duplicate registrations of the same rule object, matching
  headless HTML import.

- Add `fountainjs-editor/yjs/room` for authority-backed collaboration. The
  opener defaults to retained storage, verifies the room before mounting, and
  creates the matching adapter. Existing XML rooms require explicit legacy
  support or an authorized migration.

- Keep the editor's local draft and disable shared undo and redo if an
  incompatible room update reaches a collaboration session. Reconnecting the
  same session cannot replace the draft with subsequently repaired shared data.

- Reuse verified retained checkpoint bytes when admitting peers and serving a
  changed room snapshot. The returned bytes still match the saved archive.

- Add an optional Angular 22 Reactive Forms document field with portable JSON
  values, touched state, disabled state, programmatic writes and undo-safe form
  reset. The Angular campaign demo includes a form you can validate and submit.

- Start editor plugins and connect collaboration only after React commits the
  editor. Keep the live editor across a temporary Suspense fallback and dispose
  it on unmount. The homepage collaboration demo now uses a lazy Suspense
  boundary. Direct `Editor` construction and `createEditor` still start
  plugins immediately.

- Speed up ordinary remote typing in the retained Yjs preview by reusing the
  checked document structure. Continue full reads for structural changes and
  queued observer writes.

- Reduce retained room setup and split ordering work. Restore checkpoint
  compatibility with Yjs 13.6.0 while continuing to refuse subdocument state.

- Swap comment providers on mounted editors and scope homepage discussions to
  their own rooms. Late callbacks and writes from the old provider stay out of
  the replacement editor state.

- Show the retained Yjs preview on the homepage with separate room documents,
  simulated offline edits, quote merging, and author-specific undo.

- Skip redundant formatting history in the retained Yjs preview when a peer
  has already deleted the affected text.

- Use author-only collaboration history from the standard Undo and Redo
  controls. Restore the author's caret through repeated undo/redo while
  keeping peer edits.

- Serve unchanged SQLite cursor heartbeats without taking the writer lock
  between renewals. Cursor changes and token expiry retain their room fence.

- Share retained cursor presence across SQLite connections with an atomic
  room-session check. Presence leaves the saved document revision intact.

- Let the SQLite collaboration authority open existing rooms under their
  persisted format and provision missing rooms with retained collaboration.
  Unsupported clients are refused before adapter attachment.

- Restore a saved paragraph location after an offline move while keeping the
  live paragraph and its formatting. The recovery review requires stable
  destination anchors and the current room revision.

- Compose a formatted paragraph from either version during offline recovery.
  Refreshing a stale review keeps the local composition and its marks.

- Preview and restore saved paragraph formatting in the retained recovery
  reference, including marks and links. The live paragraph keeps its location
  and attributes.

- Add manual review of an offline paragraph in the retained SQLite reference.
  Applying the author's replacement is conditional on the reviewed revision.

- Preserve an exact offline checkpoint separately from its merged branch in
  the retained SQLite handoff reference, with a read-only comparison in the demo.

- Add a minimum checkpoint savings guard to the retained SQLite room handoff
  reference. Successful compaction archives the original room. [Compaction reference](docs/YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#guarded-live-checkpoint-compaction).

- Recover explicitly selected embedded Yjs fragments in the legacy migration
  reference. The source archive preserves the original fragment identity and
  host container for rollback. [Migration audit](docs/YJS_NAMESPACE_MIGRATION_AUDIT.md#embedded-legacy-documents).

- Add `preserveConcurrentRoots` to the legacy Yjs adapter. When enabled, peers
  that initialized independently keep their shared roots and local drafts for
  review. [Collaboration guide](docs/COLLABORATION.md#preserve-conflicting-room-roots).

- Keep a queued awareness update from overwriting a newer cursor in either Yjs
  adapter when the throttle timer runs late. [Transport reference](docs/YJS_LIVE_HTTP_REFERENCE.md).

- Read room metadata alone for idle polling and presence in the retained
  SQLite reference. Changed documents keep the existing checkpoint and
  generation verification. [Transport reference](docs/YJS_LIVE_HTTP_REFERENCE.md).

- Preserve the active end of native backward text selections in collaboration.
  A peer's caret follows the selection direction even when the highlighted
  text stays the same. [Browser audit](docs/YJS_LIVE_HTTP_REFERENCE.md).

- Add a local HTTP/SQLite reference for the retained collaboration preview.
  It demonstrates automatic edit exchange, offline catch-up, write retry and
  retired-session draft recovery. The revision-aware polling method belongs
  to the internal room authority. [Transport reference](docs/YJS_LIVE_HTTP_REFERENCE.md).

- Preserve blocked Markdown URI autolinks as inactive data when the import
  policy and inert anchor extension are enabled. The safe HTML reader keeps
  the addresses non-clickable. The explicit complete-file source profile
  matches all 652 CommonMark body examples. [Markdown source policies](docs/MARKDOWN_SOURCE.md).

- Let HTML exports omit untouched Markdown caret children while retaining
  empty containers and authored blank paragraphs. The conversion lab
  exposes the option for Markdown-to-HTML downloads. The explicit
  complete-source body profile reaches 648/652. [Markdown source policies](docs/MARKDOWN_SOURCE.md).

- Let Markdown source capture parse leading delimiters as document content
  with `frontmatter: 'markdown'`. The conversion lab exposes this choice with
  literal bare addresses, and the complete-file source profile reaches
  638/652 CommonMark body matches. [Markdown source policies](docs/MARKDOWN_SOURCE.md).

- Add an atomic load-or-create path for the retained room authority. Simultaneous
  first joins receive the same saved checkpoint. Retries use the latest revision
  and preserve frozen or incompatible rooms. [Provisioning audit](docs/YJS_RETAINED_PROVISIONING_AUDIT.md).

- Add an opt-in `experimental/yjs-retained` package entry for the retained
  collaboration adapter, authoritative admission types and isolated checkpoint
  capture/restore. Existing rooms continue using the XML format. Document
  one-authority initialization, separate wire formats, provider ordering and
  remaining adoption limits. COLLAB-01 remains partial. [Guide](docs/YJS_RETAINED_PREVIEW.md).

- Bind private retained admission to an active authority snapshot and immutable
  session lease before provider start. Refuse frozen rooms, incompatible keys/
  protocols/revisions and a pinned epoch change before reading checkpoint bytes;
  recheck the draft after asynchronous binding. Add a read-only server admission
  fence with post-validation generation checks. Fix reconnect imports entering
  author undo by using the existing repair origin, and verify retained drafts,
  explicit new-session choice, native identity, catch-up and author undo/redo in
  compiled Node and recorded HTTP/SQLite workflows. The public default adapter,
  its six concurrency failures and safe replacement adoption remain unchanged.
  [Audit](docs/YJS_AUTHORITY_ADMISSION_AUDIT.md).

- Add private retained-room admission from an authoritative existing checkpoint
  before provider connection. Validate and stage the full same-room offline
  merge, preserve a pending local draft across refusal/retry, and abort retired
  requests without reviving or disconnecting another session. Keep legacy and
  independently initialized source rooms intact on conflict. Verify pure-Node
  ESM/CommonJS and recorded HTTP/SQLite browser workflows. The default adapter
  remains unchanged; safe public adoption and its six concurrency failures are
  still open. [Audit](docs/YJS_RETAINED_ADMISSION_AUDIT.md).

- Add explicit private legacy-room namespace mapping for retained migration.
  Preserve original Unicode/spaced or explicitly empty top-level XML names in
  recovery checkpoints; require a compatible host-selected destination when
  necessary. Bind archive metadata, retry and rollback to actual namespaces,
  retain native references and structured state, and read older same-name
  archives. Nested fragment handles, six default concurrency failures and safe
  replacement adoption remain open. [Audit](docs/YJS_NAMESPACE_MIGRATION_AUDIT.md).

- Honor `addToHistory: false` in the default Yjs adapter using its existing
  untracked repair origin. Neutral imported text, review metadata and remote
  stable-ID maintenance no longer become authored undo entries; grouped typing
  and locally appended maintenance retain normal undo/redo behavior. Verify
  both adapters in shared source regressions and the default adapter in recorded
  browser workflows and built public package-entry consumers. The six separate
  offline-concurrency failures remain open. [Audit](docs/YJS_HISTORY_POLICY_AUDIT.md).

- Fix collaboration rebroadcast of appended maintenance: adapters receive only
  repair steps based on the accepted remote document, preserving nested and
  multi-step remote provenance. Preserve authored history intent when composing
  notifications with neutral repairs; the private retained adapter now excludes
  independent repair writes from author undo. Add source, compiled Node and
  recorded browser regressions for stable IDs, offline typing and trailing
  paragraphs. The public default adapter's six concurrency failures and safe
  replacement adoption remain open. [Audit](docs/COLLABORATION_APPENDED_REPAIR_AUDIT.md).

- Add private atomic legacy/retained migration and reversible rollback through
  one persistent live-room authority. Archive source and replacement state,
  reject stale writers, retain late updates in their source protocol, and commit
  exact checksummed raw batches together with recovery branches. Durable retry
  and recorded clients preserve pending edits after lost acknowledgements and
  unsaved drafts on historical receipt replay. General fragment mapping, the
  six default-adapter concurrency failures, production storage costs and safe
  adoption remain open. See the [cross-format audit](docs/YJS_CROSS_FORMAT_HANDOFF_AUDIT.md).

- Add private read-only decoding and full-wire recovery archives for existing
  public-adapter XML rooms, plus verified retained-engine conversion candidates.
  Preserve technical source, metadata, application IDs, explicit auxiliary roots
  and granular widget state; translate native text/node references and actual
  legacy selections. Refuse ambiguous source data and verifier/source mutation
  instead of repairing or dropping it. Authoritative cross-format activation,
  general fragment mapping and default-adapter adoption remain open. See
  [the legacy conversion audit](docs/YJS_LEGACY_MIGRATION_AUDIT.md).

- Add private atomic fresh-room installation and durable recovery archives to
  the retained Node/SQLite reference. Retain late old-room edits in a separate
  validated branch; rollback archives accepted replacement-room edits before
  restoring the selected original/branch. Guard competing writes and rollback
  races; replay durable operation receipts after lost acknowledgements without
  reinstalling superseded rooms. Test actual process termination and recorded
  three-engine HTTP/editor journeys. Cross-room semantic reconciliation,
  production deployment and default-adapter adoption remain open. See
  [the handoff audit](docs/YJS_RETAINED_HANDOFF_AUDIT.md).

- Add private fresh retained-room candidate construction with explicit history,
  offline and external-state policies, full source recovery, declared auxiliary
  root ownership, relative-anchor/selection/node-ID translation and structured
  attribute migration. Require read-only semantic verifiers and refuse unknown
  roots, detached references and source/content mutations. Exercise actual
  candidate preview editing, selection and undo. Authoritative activation,
  offline reconciliation, compaction deployment and adapter adoption remain open.

- Add a private persistent retained-room coordinator and Node/SQLite reference.
  Atomically persist revision/epoch/generation, frozen barriers, preparation and
  latest completion receipts; reject post-validation CAS races and replay a
  completed handoff without rotating twice. Exercise separate writer processes,
  interrupted transactions, transition/restart recovery and stored corruption.
  This remains same-room backend reference work, not fresh-room compaction,
  public provider deployment or a default-adapter fix.

- Add a private in-memory retained-room authority with writer epochs, exact
  revision freeze, isolated update validation, concurrent-write CAS, abort and
  verified same-room resume. Reject stale/frozen writers before reading update
  bytes; retain explicit retry paths for offline or incomplete updates. Cover
  real editor handoff/abort/failure journeys. This is reference boundary work,
  not a public provider, durable migration, compaction or default-adapter fix.

- Add internal retained-room checkpoint capture and isolated restore, preserving
  full wire/auxiliary state and empty roots with schema, room and integrity
  checks. Refuse source races, retain stored relative anchors and own binary
  inputs. Repair a discovered UTF-8 fidelity gap by rejecting unpaired UTF-16
  text before retained writes/capture; preserve escaped metadata without Unicode
  cleanup. This is not a public entry, .fjs format, history restoration,
  compaction, migration or replacement-adapter adoption.

- Build retained projection identity, text and partition bindings in one pass,
  retain frozen numeric paths, and use private delimiter-separated tuple keys
  instead of JSON-encoding each text binding. Avoid empty scratch attributes
  only for attribute-free text with no specifications; keep live defaults and
  validators. Cover nested cursor ownership through moves and collaborative
  undo/redo, unusual identities and schema changes. The adapter remains private
  and experimental; adoption, storage/history growth and migration remain open.

- Prove native single-step retained text provenance without constructing a
  whole-document text plan. Capture validated operation fields before Yjs
  transaction hooks, preserve complete preflight for custom/multi-step cases,
  and retain generic reconciliation for ineligible shared partitions. Add
  metadata, sibling-copy, dishonest-map and transaction-hook regressions.
  This is private experimental work; normalization, history/storage growth,
  migration and safe adoption remain unfinished.

- Reuse weakly owned immutable retained-document portability and subtree bounds.
  Count every repeated occurrence and its actual depth; retain current schema
  validation, type-name inventory checks and live host serializer/mutable-value
  handling. Inspect serializer eligibility without invoking prototype getters.
  Add bound, mutation and schema-delegation regressions. Normalization, planning,
  storage/history growth and safe adoption remain unfinished.

- Reuse a privately checked retained-Yjs shared frame only across eligible clean
  native text edits. Reread the entire changed stream, check unchanged outside
  types/styles, retain fresh factory/model rules, track insertion and deletion
  writes, and invalidate/release the frame through the Yjs lifecycle. Explicit
  reads and uncertain/structural/remote edits retain full shared acquisition.
  Add adversarial freshness, shifted-partition and listener-release contracts;
  whole-model work, storage/history growth and safe adoption remain unfinished.

- Avoid two complete JSON document allocations when an already fresh, validated
  private retained-Yjs projection equals its native target model. Retain the
  portable comparison for equivalent reordered attributes and keep unexpected
  shared changes as errors. Allocation diagnostics improve; typing timings are
  mixed, and full projection/history/adoption remain unfinished.

- Reuse unchanged immutable model nodes in the private retained-Yjs projection
  after fresh decoding, validation and exact ownership/binding checks. Preserve
  mutable defaults, custom per-run text validation and factory normalization;
  share unchanged attribute-processing functions through an internal module.
  Add snapshot-retention diagnostics without claiming a general typing speedup.
  Full projection, history growth and safe adoption remain unfinished.

- Apply eligible single-step native text edits directly to an existing private
  retained-Yjs partition after full document/map preflight. Keep the general
  path for pending shared writes, custom transformations, mixed partitions,
  empty/full replacement and multi-step transactions. Preserve final fresh
  projection, exact shape checks and observer handling; add encoded-state,
  author-history and recorded native marked replacement/deletion regressions.
  Large-document cost, history growth and safe adoption remain unfinished.

- Read private retained-Yjs node records once per projection and reuse checked
  placements during ownership resolution and tree traversal. Preserve fresh
  reads between calls, including pending outer transactions, and retain all
  malformed-input, deletion, duplicate and cycle handling. Full projection,
  large-document latency and history growth still require further work.

- Avoid canonical sorted document copies in private retained-Yjs comparisons,
  preserving order-independent object metadata, ordered arrays and explicit
  null/missing distinctions. Reuse preflight text planning for single-step
  transactions while preserving all-step preflight before writes. Keep the
  public adapter and protocol unchanged; large-document projection/editing,
  history growth, compaction and migration remain adoption work.

- Initialize fresh private retained-Yjs text pools with validated run snapshots
  and pre-reserved style capacity, avoiding repeated scans of growing pools.
  Keep ordinary live checks, insertion-owned provenance and encoded state
  unchanged. Add recorded 1,000-paragraph native collaboration/history coverage;
  large-document editing and history growth remain adoption concerns.
  Bind the plain-core audit host's keyboard history to the collaboration
  commands, and document the host-owned shortcut recipe without installing
  snapshot history on a shared room.

- Seed fresh private retained-Yjs node trees in one validated pass, preserving
  identity, metadata, text layout and ordering while avoiding repeated scans of
  growing pools/sibling lists. Reject malformed or intervening shared input
  before node writes. Keep ordinary editing validation and the public adapter
  unchanged; verify old/new candidate convergence and both authors' history.

- Reuse validated stream/partition reads within individual private retained-Yjs
  text operations while preserving fresh reads between calls, including inside
  an outer transaction. Add compiled long-session evidence for offline edits,
  complete author undo/redo, reopen and destruction. History growth and mixed
  timing results remain explicit adoption concerns; public adapter, protocol
  and acceptance limits are unchanged.

- Avoid duplicate projection in the private retained-Yjs candidate while
  preserving fresh reads after relevant observer/cleanup writes, including
  matching-origin transactions. Validate the returned model and release the
  temporary listener on all paths. Public runtime entries/default adapter stay
  unchanged; no protocol adoption is implied.

- In the private retained-Yjs candidate, read pending shared edits without a
  stale stream cache, batch validated node/text reads, and preserve unchanged
  text groups only with exact parent identity and full character provenance.
  Keep capacity checks and refresh child orders after moves. Public runtime
  entry points and the default adapter remain unchanged.

- Keep remote name labels within clipped editors, including long/RTL names and
  top-edge scrolling, without moving carets or changing document content. In the
  private retained-Yjs candidate, retain unique unchanged text ownership through
  block moves and avoid repeated sibling-list validation between actual moves.
  The candidate still needs substantial performance work before adoption.

- Paint remote carets outside editable text, preserving native character
  navigation, backward selections, emoji/combining sequences and selected text.
  Add optional `DecorationSpec.overlay` for passive widgets; refresh their
  measured geometry on layout/scroll changes and remove resources on teardown.
  Paint peer range edges at safe grapheme boundaries while retaining exact
  presence coordinates. In-flow widget behavior remains available. No storage
  protocol or default collaboration-adapter switch.

- Integrate the unexported retained-Yjs candidate with the real collaboration
  lifecycle, selection bookmarks, author history, awareness and granular
  attributes. Preserve copied-container position maps and refuse legacy writes
  into unfamiliar shared roots. Full source tests retain six default-adapter
  failures; native browser testing preserves a newly found remote-cursor arrow
  regression. No default switch or release. See the
  [adapter work](docs/YJS_RETAINED_ADAPTER_WORK_IN_PROGRESS.md).

- Reduce storage and repeated format-decoding cost in the isolated retained-Yjs
  candidate using shared style definitions and exact wire-match caching. Keep
  deletion/undo checks, validate missing references and saved state, and record
  controlled diagnostic measurements. The public adapter's six retention failures
  and large-document/integration requirements remain; no public release change.
  See the [compact-format work](docs/YJS_COMPACT_FORMAT_WORK_IN_PROGRESS.md).

- Preserve source formatting through concurrent full deletion in the isolated
  retained-document candidate, including undo/redo and mixed styles. Keep
  insertion provenance immutable and mark removals explicit. Candidate tests pass,
  but measured wire/projection overhead blocks adoption; the public adapter's six
  retention failures remain. No public adapter or release change. See the
  [format work in progress](docs/YJS_RETAINED_FORMAT_WORK_IN_PROGRESS.md).

- Add an unexported retained-document bridge that exercises actual Fountain
  transactions against the candidate pools. Check composed concurrent-cut order,
  native history, combined-scope author undo and mixed-content saved state.
  Preserve an additional failing deletion/format-ownership regression; the six
  existing default-adapter failures remain. No adapter or release promotion.
  See the [bridge work in progress](docs/YJS_RETAINED_DOCUMENT_WORK_IN_PROGRESS.md).

- Add unexported candidate Yjs text/node pools and an exact transaction-mapping
  bridge for continued retention work. These components are not connected to
  the default adapter or demos; the six existing collaboration failures remain
  required. Runtime bundles and public exports were unchanged at that storage
  checkpoint. See the
  [storage work in progress](docs/YJS_RETAINED_STORAGE_WORK_IN_PROGRESS.md).

- Retain text/media block identities and metadata through quote/list wrapping,
  and preserve backward native selections when wrapping changes their paths.
  Split paragraphs/headings/list items without reporting retained text as
  deleted. Local history records exact map sequences so comments remain anchored
  through split undo/redo; independent same-leaf text insertions, deletions and
  replacements survive snapshot restoration. Optional compound-step mappings
  preserve the original custom-step contract. Six required offline Yjs retention
  failures remain unresolved; this work does not certify collaboration parity.
  See the [retention audit](docs/STEP_RETENTION_WORK_IN_PROGRESS.md).

- Keep the table resize handle focused through keyboard resizing, pointer drag
  and undo/redo. Handle focus establishes an actual cell selection; NodeViews
  retain gesture ownership when release occurs outside the handle. Column-width
  changes preserve content positions, text/node/cell selections and atomic
  command-batch history, and report transaction-filter rejection. Public
  signatures are unchanged. See the
  [table resize audit](docs/TABLE_RESIZE_RETENTION_AUDIT.md).

- Narrow raw-host focus restoration to a pending explicit local command from
  an external control. Preserve fresh native caret/range placement, including
  an explicit host notification that supersedes a deferred toolbar caret.
  Retain native input focus and the existing table-column command landing.
  Two SelectionHandler declaration files gain a private field and an optional
  internal synchronization parameter; existing calls remain compatible.
  This corrects the broader focus behavior described in the previous checkpoint.
  See the [focus audit](docs/NATIVE_FOCUS_AUDIT.md).

- Apply headings, alignment and reading direction only to text blocks intersected
  by a directed structural range, including empty paragraphs. Heading conversion
  also accepts whole-document and cell selections, excludes a next paragraph at
  offset zero, and retains portable IDs and compatible attributes. Unchanged
  content positions stay valid; Yjs preserves shared text during conversion,
  including concurrent offline typing and author undo/redo. Validate the completed
  conversion atomically against its container schema. Restore the model caret
  when focus returns from a toolbar without taking over native pointer placement.
  Two declaration hashes change only for a private focus handler; public method
  signatures and wire/document formats are unchanged. General command coverage,
  open slices and physical mobile validation remain open.

- Add directed `RangeSelection`, structural document-point resolution and
  `ReplaceRangeStep`/`Transform.replaceRange` for mixed text, media and gap
  endpoints. Preserve direction in history and Yjs relative selections; keep
  remote insertions from expanding a collapsed text caret. Add closed structural
  clipboard projection and report unrepresentable open fragments without cutting
  them. Extend `AnySelection`/`SelectionKind` with `range`; downstream exhaustive
  switches need that case. Existing text-selection signatures and `view.focus()`
  semantics stay intact. Recorded journeys check ordinary/virtual media-edge
  selection, history, visible caret placement, export/reopen and clipboard
  behavior across three desktop engines. General open-slice fitting, complete
  command coverage and physical mobile certification remain open. See
  [range contracts](docs/SELECTION_RANGES.md).

- Keep native caret movement across virtual viewport refreshes and reveal the
  edited caret after deleting a long virtual range. Paste replaces an empty text
  carrier without adding blank surrounding paragraphs; a pasted terminal media
  block leaves an insertion caret so following typing does not replace it.

- Fit text-range replacement across quote/list ancestors instead of clearing
  selected text while retaining selected media. Map actual retained text and
  balancing structure, preserve unselected container attributes, and keep partial
  grids, inline IDs and custom required content valid. General atom/gap range
  endpoints and mixed structural clipboard behavior remain open. See
  [text range contracts](docs/SELECTION_RANGES.md).

- Avoid allocating parse-rule lists for HTML schema types that currently have no
  rules. Keep rule callbacks live, including additions/removals during an import;
  preserve model, diagnostic and source-token results. Large-document paired
  samples improve about 8–9%; this is not a universal performance guarantee.

- Handle code-label pointer gestures before native focus can restore an unrelated
  caret in Firefox. Add optional `PluginProps.handlePointerDown` for document
  chrome; preserve native source selection, modified gestures and NodeView-owned
  controls. Test mouse and touch label entry, history and source/reader handoff.

- Replace selected sibling paragraphs inside quotes, list items and table cells
  without leaving fully selected media behind. Preserve the first block's
  attributes, unselected marked text, outside content and undo/redo. Keep
  Shift-click within one table cell available for native text selection;
  cross-cell gestures still select rectangular cell ranges. Mixed structural
  endpoints remain open; cross-container text replacement is described above.

- Load optional demo-site fonts without delaying editor startup. Keep the original
  typography and system fallbacks; prove native typing while the font response
  is pending in Chromium, Firefox and WebKit production journeys. Library
  runtime, public API and acceptance ceilings are unchanged.

- Keep full Markdown serialization out of issue-workflow typing. Check source
  preservation/losses on request, source entry or download; invalidate displayed
  reports when document, source snapshot or export option changes. Use viewport
  rendering for long author/reader documents. Virtual Ctrl+Home/End and Mac
  document-boundary keys now navigate the model, support native Shift anchors,
  and respect plugins, embedded controls and composition. Acquire owned text
  pointer focus without scrolling to a remembered offscreen caret. Public signatures are
  unchanged; two declaration hashes are reviewed for one new private view field.

- Repair Markdown boundaries in affected sequences before proposing complete
  source after a child block changes kind. Avoid the repeated rejected-draft
  path for supported heading/code-to-paragraph conversions; retain unaffected
  compact source, complete-document proof and existing fallback. Add permanent
  three-engine toolbar/history/download coverage and ordered/bulleted package/
  Worker cases. Public signatures, syntax scores and numerical limits stay the
  same; broader failed-draft and host input responsiveness work remains open.

- Reduce redundant parsing during source-preserving Markdown export when a
  captured complete-document parser can prove the proposed result. Retain exact
  Fountain-node equality, original-policy validation and the existing repair
  fallback; do not cache acceptance of different edited documents. Contain loss
  observer errors consistently on aligned and structurally mapped source paths,
  and deliver only accepted conversion reports. Syntax coverage and release
  certification are unchanged.

- Preserve supported Markdown source with local HTML adapters and shared link
  definitions, including nested list/quote/task edits. Validate nonlocal source
  projections against the complete Fountain document. Retain external links
  when a defining container is moved, removed, replaced or unwrapped by keeping
  a proven fallback definition footer. Clarify that the existing
  `MarkdownSourceSnapshot.referenceDefinitions` property can include definitions
  recovered from containers; its TypeScript signature is unchanged. Materialized
  footnote, nested HTML-adapter and independent inline source ownership remain
  open. No CommonMark-score or release-certification promotion.

- Validate source-preserving Markdown boundaries with the original link-reference
  context, including the appended definition footer. Close unsafe moved/terminal
  fences instead of allowing them to consume document content. Retain original
  definition precedence and unrelated source. Fix Enter at the end of a linked
  block carrying that link into a new empty paragraph; keep emphasis and existing
  linked text on mid-link splits. Bound exact-input footer-check caching avoids
  repeated parsing of unchanged large definition sections; cold and warm export
  costs are recorded separately. All 3,719 units, recorded three-engine workflows,
  package/workerd, types/API/headless, unchanged conformance and local performance
  checks pass. Aggregate size review and full CI remain pending.

- Preserve untouched source inside existing reference-free Markdown lists and
  quotes after supported nested edits, including task-checkbox characters and
  quoted paragraph-boundary repair. Validate patches against complete Fountain
  nodes and preserve the editor's trailing caret paragraph in edited exports.
  Report accepted export losses once. Structural edits and unsupported/shared
  scopes retain canonical fallback; inline source ownership remains open.
  All 3,678 units, recorded three-engine workflows, actual packed consumers,
  real workerd, API/types/headless, unchanged conformance and local performance
  checks pass. Aggregate size review and full CI remain pending; no semantic-
  score or release promotion. Document actual import-closure and export costs.

- Use parser-owned spans to retain Markdown source regions that contain blank
  lines or have adjacent block boundaries. Prevent moved open fences, separate
  lists and indented code buffers from consuming or merging neighbouring blocks
  during partial export. Preserve original separators when valid, and repair
  boundaries when needed. Nested edits and external projection ownership retain
  their documented limitations. Full units (3,656), three recorded desktop
  workflows, actual packed ESM/CJS and workerd pass. Full CI, latency acceptance
  and aggregate-size review remain pending; conformance scores are unchanged.

- Resolve the published document schema in TypeScript's legacy module-resolution
  mode. CI and release validation now discover public entry points automatically,
  including newer integrity, table-of-contents and HTML modules; Angular remains
  separately checked under its ESM-only contract. That metadata repair changes
  no runtime/declaration bytes. The separately reviewed seven-limit layout
  capacity allowance is now approved and applied; other limits remain unchanged.

- Preserve fractional table-column widths through Word and safe HTML instead of
  rounding at import. Retain partial unknown-column metadata, report actual native
  quantization, and preserve fractions through editing and pointer resizing.
  Stationary resize handles no longer change widths or consume undo. Native table
  placement and broader fidelity remain separate work. Full units pass 3,628;
  recorded desktop journeys, packed ESM/CJS, workerd and independent native column
  geometry pass. The approved size gate passes; refreshed full cloud CI and broader
  fidelity remain open.

- Retain equation-only Word paragraph geometry and font context on display math;
  preserve it through live source edits, history, safe HTML and native semantic
  DOCX export. Report missing receiving-schema ownership and mixed-paragraph
  geometry loss. Inline math and unsupported contextual-flow boundaries remain
  separate. Independent native PDFs now match all 11 profiled paragraph/caption
  positions, repairing the cumulative +1/+2 pt equation drift. Full units pass
  3,609; recorded desktop, packed ESM/CJS and real workerd checks pass. Broader
  fidelity and size acceptance remain unfinished.

- Retain an image body's portable paragraph layout separately from its caption
  through JSON, safe HTML and native DOCX. Validate and expose the optional body,
  caption-layout and caption-alignment fields in the block-image factory; remove
  stale live image styles when formatting is cleared. Keep fractional image sizes
  until conversion to Word integer units, and report paragraph layout omitted by
  ordinary Markdown. Four native page images were reviewed; the retained paper's
  two caption offsets are now zero (previously -3.2/-6.4 pt). The complete 3,597-test
  suite, three recorded browser journeys, actual packed ESM/CJS and workerd pass.
  Image/caption contextual-flow projection remains explicitly unsupported; broader
  layout and release acceptance are unfinished.

- Emit native document settings for every DOCX export so receiving engines
  initialize Word paragraph-spacing defaults. Repair the retained paper's
  initial 7 pt offset without rewriting its spacing declarations. Independent
  PDF coordinates now gate the setup heading and instruction positions, with
  an actual pre-fix PDF as the negative control. Full units pass 3,582; broader
  figure/caption/header layout and release acceptance remain unfinished.

- Write native DOCX paragraph-group identities and contextual spacing rules;
  retain declared geometry through export/reopen. Use native heading outlines
  and bounded part/paragraph bindings for code/caption roles, while treating
  native formatting as authoritative. Record unsupported flows and code line-ending
  normalization. Full units (3,577) and recorded browser round trips pass.
  Independent native rendering confirms repaired instruction steps, with a common
  7 pt vertical offset and broader layout/release acceptance still unfinished.

- Verify numbered-marker paint and complete document retention through
  Enter/Backspace in three recorded real-paper browser journeys, with independent
  positive/negative paint controls. Correct the earlier missing-marker report;
  the number already rendered and no production repair was needed.

- Bind imported Word contextual-spacing rules to actual paragraph identities,
  including default styles and omitted/off neighbours, without rewriting declared
  spacing. The retained paper's imported and standalone-HTML list gaps now resolve
  to zero. Diagnose unsupported flow conversions and unresolved identities.
  The later native bridge above repairs supported export/reopen flows; no full
  Word-fidelity or release-readiness claim.

- Add optional opaque `spacingGroup` and `contextualSpacing` paragraph-layout
  data, DOM-free gap resolution, and schema-defined paragraph flows. Keep the
  declarations through JSON/HTML, history, reordering and collaboration; derive
  current margins for mounted/virtualized editor views and HTML readers.
  Native markers use the paragraph's declared font context to avoid Chromium
  adding an unintended list-item gap. Native Word mapping is covered by the later
  bridge above; isolated/custom flows remain explicitly unfinished. No full DOCX
  spacing claim.

- Resolve Word contextual-spacing on/off declarations through the bounded
  paragraph cascade, including explicit false overrides. Locate the remaining
  adjacency-rule loss on each affected paragraph; this does not yet implement
  contextual spacing in the portable model or browser/native projection.

- Add optional portable list geometry and marker-format attributes on ordered
  lists, bullet lists and items. Keep paragraph indentation local to that origin
  through Word import/export, safe HTML, editing/history and collaboration.
  Preserve native marker fallbacks in HTML fragments without the stylesheet.
  This branch work remains partial: contextual spacing, multi-paragraph list
  ownership, broader marker behavior and final release gates are unfinished.

- Add task deletion with one-step recovery of edited descriptions, metadata and
  undo histories to the task workflow demo. Handle an empty workspace and
  restore focus after deletion. Add clickable breadcrumbs and parent arrows
  to the workflow hub, issue editor and task workspace.

- Resolve declared Word theme languages to embedded supplemental script fonts
  or the appropriate regional default. Retain named fallback diagnostics for
  unresolved languages; reject ambiguous supplemental declarations. Keep
  major/minor fonts and Latin/East Asian/complex-script language roles separate.
  This repairs the scientific fixture's Calibri title and headings without
  changing source bytes, embedding fonts or fetching them.

- Recover repeated identical native Word table-shading declarations through the
  existing appearance coalescing policy. Report conflicting fills without
  discarding readable content, choosing one value or falling through to a lower
  fill. Retain the original scientific audit fixture and add isolated Linux
  native-rendering CI for original versus actual browser-downloaded DOCX files.
  Rendering setup is not native Word or pixel-fidelity certification.

- Name affected formatting and show document locations in conversion-lab export
  findings. Preserve Word package locations and apply the existing content
  opt-in consistently to source paths in both import and round-trip diagnostic
  downloads. This website improvement does not change import/export semantics.

- Preserve supported text formatting inside HTML preformatted code through
  browser/server import and safe HTML export, including typed font/layout
  context, safe links and extension-defined marks. Keep literal source intact.
  Share the source-aware code palette with the standalone HTML reader and
  preserve owned foreground colours inside highlights. Report formatting/layout
  omitted by ordinary Markdown fences without false losses for exact source
  reuse or an explicit HTML export policy. Arbitrary CSS/media/layout fidelity
  and original text-leaf segmentation remain outside this bridge.

- Avoid rebuilding parser attribute-object arrays for read-only server HTML
  lookups. Preserve case handling, lookup order, empty/missing values, frozen
  name enumeration and existing import/validation policies; retain no cache.

- Preserve explicit HTML breaks inside preformatted code, separately from
  adjacent real newlines, and report unsupported preformatted markup/attributes.
  Strengthen the neutral oracle with six physical-break controls (v13); retain
  all fixture example ranges and existing CommonMark profile scores.
  Preserve equivalent native caret endpoints across decoration widgets so
  clicking a code line and pressing End does not jump to the previous row.
  Render line numbers in a separate CSS gutter rather than non-editable inline
  widgets, repairing incorrect WebKit touch caret placement across code blocks.

- Preserve one empty heading text leaf through safe HTML with an explicit
  writer marker. Keep ordinary childless headings unchanged and never let the
  marker override source children. Browser/server importers agree; no public
  API, schema or reference semantic-comparator change.

- Avoid repeatedly validating unchanged siblings in wide immutable document
  copies. Reuse only fully validated immutable source ranges; check changed
  children, schema ownership, attributes, marks and node invariants. Reuse
  content grammar only with unchanged ordered types and current declarations.
  Private weak certificates retain no old document or content array and add
  no public API, document fields, dependencies or format changes.

- Explicit view start/end focus now includes valid childless text sources,
  nested text blocks and extension-defined source blocks. Focus preserves the
  document until typing, fills the selected source with its attributes intact,
  and retains side-effect-free capability checks and atomic undo. Current
  focus and intentional gap selections keep their existing behavior.
  Reserve the complete touch-control gutter so 44-pixel block-reorder buttons
  do not cover the current or adjacent block's text on narrow screens.

- Add opt-in Web Component required-content validation, host custom errors,
  native validity/check/report APIs and associated-label focus/naming. Keep
  browser validation UI outside document rendering, preserve document JSON,
  and retain native disabled/reset semantics. Application authorization and
  server validation remain host responsibilities.
  Correct clicking into a childless text block after document replacement:
  typing fills that block instead of creating an unintended following paragraph.

- Preserve explicit nested emphasis through browser/server HTML import,
  including formatting wrappers around blocks. Count each wrapper once;
  retain CSS reassertion, nearest-color and safe-link behavior. Nineteen
  official Markdown cases now keep their complete native marks on HTML reopen.
  Give custom inline containers one enclosing scope with local child scopes;
  retain outer/base formatting and undo when removing Ruby annotations.
  Exact safe-HTML model retention improves to 1,286/1,304 corpus checks without
  changing the existing CommonMark semantic profiles, schema or public API.

- Verify the optional complete-file HTML source route against all 652 CommonMark
  examples in LF/CRLF: 635 body-semantic matches with the unchanged neutral
  reducer. Separately check declaration/mode, actual EOF data, exact untouched
  Markdown and native JSON; add eighteen positive/negative oracle controls.
  Keep source capture's two YAML-frontmatter differences explicit (633 matches)
  and record HTML/native model differences. Default/safe/fragment profiles stay
  563/613/631. No runtime, dependency, API or npm version change; full CommonMark
  and exact HTML-to-native-model retention remain unclaimed.

- Add opt-in literal unfinished-tag EOF blocks. Preserve them through native
  editing, history and safe saving; reconstruct raw source only at actual EOF.
  Refuse completed/moved/duplicated tokens or following content without returning
  partial source. Use parser-checked bounded candidate locations, including
  quoted angle brackets and text spans that extend across discarded tokens.

- Add opt-in source-empty body blocks, distinct from authored empty paragraphs.
  Keep their safe HTML/JSON identity; omit only a sole unformatted empty block
  from validated source output. Include the new type in text-block join and
  conversion commands; Enter creates an ordinary authored paragraph.

- Add atomic document attributes to the whole-document Markdown HTML adapter
  result, while accepting existing block arrays. The optional
  `createHTMLSourceMarkdownAdapter` retains leading declaration data through
  editing and complete HTML/source reopening. Failed block/root validation
  keeps the original inert document with an explicit fallback report.

- Add opt-in `importHTMLSourceDocument` for bounded original doctype spelling
  and compatibility-mode data. Retain it through native/history and complete
  reader HTML, restore it in validated complete source export, and refuse
  fragment source export that would omit the envelope. The workshop exposes
  the option and prevents Markdown reopening from discarding that data.

- Optional `createInertHTMLAnchorExtension()` retains unsupported anchor
  attributes/destinations as inactive editable source data. The public workshop
  exposes an explicit opt-in; supported hyperlinks keep their behavior.

- Reuse bounded shared-prefix position checkpoints across immutable document
  copies. Avoid repeated sibling-size scans without retaining full indexes for
  every historical snapshot; preserve branching edits, selection and undo.
  Add a historical-snapshot memory gate including ArrayBuffer memory. Cold,
  divergent-suffix and reverse-position lookups can still require traversal.

- Separate first-edit, initial-window and sustained-typing measurements in the
  performance gate. Retain raw readings and outliers, detect slow startup and
  p95 regressions, and keep every numerical latency/scaling/heap limit fixed.
  This corrects phase-sensitive measurement; it is not an editor speedup.

- Add optional DOM-free `fountainjs-editor/html/source` reconstruction with
  independent structure validation, explicit refusals and native-model loss
  reporting. The HTML workshop can inspect/download current retained source,
  invalidate stale results and undo refused edits. Reconstructed source is
  explicitly unsanitized data; safe reader exports remain unchanged. The new
  separate reference profile matches 629/652 cases, not full conformance.

- Preserve authored carriage returns in safe HTML text/attributes using numeric
  references, including retained raw-source blocks and canonical Markdown HTML
  carriers. Reopening no longer silently normalizes those CR/CRLF code points.

- Add per-file HTML structure preservation to the conversion lab. Supported
  sections, comments, anonymous flow and non-link bookmarks use the same schema
  through import, editing, export and reader preview. Changing next-import
  options leaves existing drafts and history intact. Keep live Markdown source
  provenance instead of erasing automatic-caret identity through JSON copying.
- Fix nested configured HTML imports losing comment/source context. Preserve
  comment origins while keeping speculative diagnostics isolated; retain real
  loss reports for comments that the selected projection cannot represent.

- Add optional `HTMLAnchorExtension` / `htmlAnchor` exports for non-hyperlink
  HTML bookmarks, with browser and server import rules. Preserve absent versus
  empty attributes and distinguish an absent `href` from an empty hyperlink.
  Reject nested anchors/link content instead of letting HTML reparsing relocate
  it. Unsupported attributes still produce conversion losses. This does not
  enable the extension in StarterKit or certify arbitrary HTML fidelity.
- Keep replacement typing inside inline content containers when Firefox's
  native word selection starts at the preceding text run's end. Do not move
  selections across atoms, empty structural nodes or a whole selected wrapper.

- Retain omitted ancestor direction when copying/cutting a whole child node.
  Standard HTML and Fountain JSON retain fixed inherited direction; automatic
  contexts become explicitly reported snapshots without hidden source text.
  Preserve own child direction, authored physical alignment and exact history.
  Reuse indexed eligible text for local automatic owners; restricted schemas
  must represent the boundary or defer to native copying. Register native
  whole-child and complete/partial-context clipboard regression journeys for
  serial Linux display-backed testing. This does not certify every clipboard,
  renderer or external application, and does not change the npm version.

- Verify weak-only shared automatic direction through public import, list lift,
  native edits/removal, exact history and HTML export under LTR/RTL parents: six
  desktop journeys pass; independent native RTL arrow selections match. Register
  the six cases and review six final screenshots. No engine/fallback rewrite.
  Audit shared-direction code size with same-config archived builds: dependencies
  unchanged, private modules emitted once, current outputs byte-identical to the
  package. Review only aggregate capacity at 1614.75 KiB ESM / 1343.5 KiB CJS for
  measured 1614.485 / 1343.240 KiB output. Preserve old red logs, baseline variation
  and all unrelated caps. This is feature capacity, not an optimization. Fresh
  API/types/performance/size pass; Linux/Safari/remaining parity are not certified.

- Index shared-direction projection with private weakly held scalar subtree
  summaries: unchanged block contents are reused, with no retained document/node
  references in cache values. Eight indexing tests cover mixed groups, barriers,
  inert text, 100k blocks and 10k nesting. Focused set: 81 / four files; full
  units: 2,971 / 221. Fifteen desktop journeys pass, including native typing,
  offscreen anchors, viewport checks and history in a 100k virtual view; twelve
  final PNGs reviewed. Register the three virtual cases in the regular desktop
  matrix and bounded indexed-retention checks in the performance command. API,
  headless, packed-package and framework types pass. Keep the initial timing
  failure, passing confirmation, size overrun and remaining portability/fidelity
  boundaries explicit; no release or parity-row promotion.

- Integrate private live shared-direction ownership across fragmented list/move
  transactions, view/HTML projection, history and Yjs stable identity. Give
  complete clipboard groups fresh identity per paste and report partial-copy
  direction snapshots without hidden anchors. Focused regression: 158 tests /
  ten files; four recorded Chromium/Firefox copy journeys pass. Full units pass
  2,963 / 220 files; API/headless/package/framework types pass. Trace-guided
  dependency preloading fixes the draft-destroying cold development reload:
  twelve unchanged nested journeys pass across three desktop engines and now
  register in the normal matrix. Six final PNGs reviewed. Windows WebKit
  clipboard, huge-document incremental group
  resolution and aggregate size remain open. Disable automatic browser opening
  in isolated test servers. Trace-guided preloading of the conversion lab's
  preview/archive/entity dependencies is confirmed from a forced cold start.
  No public API/ledger/npm promotion; retain earlier red evidence.

- Verify completed Linux CI/Pages for the Markdown caret-source runtime fix
  `f457ec3`: 2,890 units / 217 files, 763 clean unique browser passes / 16 skips,
  with 67 repeated preflights counted separately and no reported retry. Retain
  raw verify/browser/performance logs. Performance stays within unchanged
  limits; uploaded artifact contents for this run are not yet reviewed. This
  does not explain the historical Firefox retry or fix shared-auto direction.

- Historical foundation at `779aabe`: add a private, DOM-free Unicode first-strong classifier and live fragmented
  context fold, with pinned Unicode 17 data, reproducible generation and full
  license notices. Thirty-two focused tests include exhaustive classification,
  streaming, deep traversal and shared-context edit/delete/reorder; seventeen
  bounded native controls agree in each desktop engine. Three final PNGs
  reviewed, videos not watched. Stable full suite passes 2,922 / 218. No public
  API or model/view/export integration yet; six public direction failures stay
  open and this does not promote parity or publish npm.

- Add a recorded, isolated public nested-direction audit with six explicit
  failures and six passing controls across three desktop engines. It reproduces
  direction loss in Indent/Lift and downloaded HTML while whole-JSON history
  and native typing pass. This is unresolved reliability evidence, not an engine
  fix, expected-failure test, release-matrix pass or parity promotion. Document
  shared-ownership requirements and retain twelve reviewed PNGs. Verify the
  earlier diagnostics commit's Linux checkpoint and actual selection-event
  artifacts without claiming the historical Firefox retry was fixed.
- Preserve untouched Markdown source when StarterKit adds its default empty
  root caret paragraph. Private weak provenance plus exact preceding-document
  and root-metadata comparison prevents generic empty-block omission; authored,
  copied, JSON-reopened, typed/formatted, custom and nested blanks do not qualify.
  Canonical exports/portable JSON remain unchanged. Fix the public inert
  workshop's reopen comparison to inspect initialized editor data, and add a
  rejected cross-block link workflow with real typing, exact undo/redo, source
  export and safe reader preview. Three recorded desktop journeys pass; nine
  PNGs directly reviewed. Keep initial source-loss failures and Chromium's
  iframe-body capture timeout visible; capture the actual reader frame without
  raising the timeout. Corpus diagnostics now include adapter issues as well
  as refusals; CommonMark scores and URL policy remain unchanged. Declaration
  signatures are unchanged; source-matching documentation is updated.
  Final local regression: 2,890 tests / 217 files; packed root/core ESM/CJS,
  Node/workerd, headless, framework types and corpus gates pass. Performance
  ratios are 7.30x / 6.52x / 14.53x against the unchanged 15x ceilings.
  Measured aggregate feature cost is ~0.5 KiB per format; individual entry,
  CSS, dependency, performance and heap ceilings remain unchanged. Unreleased.

- Verify `e06c6d8` Linux CI and Pages: 2,872 units / 215 files, 760 clean
  unique browser passes / sixteen skips across 776 cases; 67 repeated
  preflights are separate. Preserve failed-attempt traces, screenshots and
  context even when CI passes on retry, and isolate every preflight's output
  directory. Add passive Angular attachment-selection snapshots without
  changing runtime behavior, timeouts, retries or assertions. Three final
  recorded Windows journeys and six earlier repeats pass; nine PNGs reviewed.
  Types, 26 focused units and two workflow retention contracts pass. The older
  Linux Firefox retry is still unresolved. No npm/parity promotion.

- Record the successful `0928289` Linux checkpoint separately: 2,855 units /
  214 files; 756 clean unique browser passes, one Firefox Angular retry-pass
  and sixteen skips across 773 cases. Keep the retry visible as follow-up work;
  this older commit does not certify subsequent runtime changes.

- Report default HTML anchor/bookmark identity and unavailable link navigation
  instead of silently omitting it. Reuse `unmapped-inline-element` with bounded,
  source-free messages; accepted custom projections keep ownership. Supported
  empty hyperlink metadata remains intact in JSON/HTML; the empty live view
  remains intentionally non-actionable. Preserve empty mark wrappers when a
  boundary widget prevents shared-link grouping, without fake text or document
  mutation. This does not implement bookmarks or relax
  URL policy. Correct public CommonMark counts and regression-lock them against
  the enforced fixtures. Add an isolated serial video/trace recording config
  rather than stopping an occupied user editor server.
  Local suite: 2,872 tests / 215 files; three recorded desktop journeys pass.
  Add thirteen named-anchor privacy/retention contracts to packed ESM/CJS root
  and headless consumers, emitted Node and real workerd. The unchanged remote
  scaling gate fails once at 17.11x and passes on repeat at 10.58x (limit 15x);
  preserve both logs, with no performance/heap-limit changes. No npm promotion.

- Complete the `1e90cde` Linux checkpoint: all jobs pass, 2,831 units / 213 files,
  and 757 unique browser passes / sixteen existing skips. Twelve strict serial
  display clipboard cases and 761 headless cases form the exact 773-case matrix;
  67 repeated preflights are not added to unique coverage. Directly inspect nine
  Linux native-source/control/Fountain captures: retained structure and readable
  code, not pixel-equivalent themes/layout. Later edits need their own evidence;
  wider parity, physical-device proof and nested-auto gaps remain open.

- Strengthen the development-only CommonMark comparator with three absent-href
  placeholder versus empty-href hyperlink guards. Add 24 official LF/CRLF
  Node-only inert-adapter source/data/reopening contracts, keeping native HTML
  behavior separate from safe retention. All six profile fixtures advance to
  comparator version 12 without changing required matches or published scores.
  Document the remaining 22 unclassified strongest-profile cases explicitly;
  no runtime parser, dependency, API, release or parity-row change.

- Keep imported code readable with a source-aware live default palette, retaining
  original solid colour marks, owned backgrounds, source and history. Explicit
  light/dark host choices still win; unstyled and standalone code remain dark.
  The real native-paste contrast regression first fails Chromium/WebKit at 1.28:1,
  then passes all three Windows browsers after the fix; nine PNGs are directly
  reviewed. Mixed conflicting colours/custom CSS are not general contrast approval.
  The complete single-worker regression passes 2,831 tests / 213 files; final
  packed consumers, API/headless, types, unchanged CommonMark, Node/workerd,
  measured size and website checks pass. The separate completed `1e90cde` Linux
  checkpoint is recorded above. Aggregate-only
  measured code capacity grows ~0.9 KiB ESM / ~0.7 KiB CJS; all unrelated caps remain.
  Linux headed Xvfb controls retain rich clipboard data that headless WebKit loses;
  run the four affected workflows serially in a strict display-backed gate, with
  the remaining matrix headless. No new Linux skip or relaxed assertion.

- Fix native rich clipboard handoff when a browser advertises HTML at `paste`
  but releases its value only at cancelable `beforeinput`. Use the existing
  sanitized importer and atomic history; keep explicit plugin ownership, original
  line-separated plain fallback, selection/document guards and teardown cleanup.
  Add the `rich-html-unavailable` paste-report issue (exhaustive issue-code handlers
  must account for it). No new functions or runtime dependency. Windows real
  native research-note paste passes Chromium/Firefox/WebKit after reproducing
  WebKit's lost headings/marks/RTL quote/code/table. This is structural retention,
  not pixel fidelity: imported black code marks on a dark theme remain a visible
  readability gap. Linux headless WebKit native rich controls themselves lose
  bold; diagnose headed transport separately, without skipping editor assertions.
  The complete guarded local suite passes 2,823 tests / 213 files. Package/API,
  headless/types and measured budgets pass; only aggregate code capacity grows,
  leaving entry/CSS/dependency/performance/heap caps and npm unchanged.
  Final guarded-source browser regression: nine passes / three existing Windows
  WebKit event-authored clipboard skips; all 33 PNGs reviewed directly or by exact
  hashes. CommonMark, Node/workerd and website build pass. The two-core low-priority local
  performance run fails four unchanged server-HTML latency limits; this remains
  failed evidence, not a relaxed budget or claimed performance pass.

- Preserve disabled code line numbers through standard HTML export/import and
  native internal clipboard fallback. Emit the non-default data flag only, so
  default Markdown/CommonMark HTML stays unchanged. Recorded Windows desktop
  checks pass 11 journeys / one existing WebKit clipboard skip; all 79 PNGs are
  visually reviewed or exact-hash matched. Firefox's real HTML-only restoration
  preserves the tested code settings. `599deae` Linux preflight passes all nine
  code-direction journeys but retains two shared-auto WebKit paste failures
  (64 passes / two failures, full matrix not run). Record clipboard delivery
  before assertions and expand independent controls to native rich-text targets;
  do not claim full metadata fidelity or mask the Linux failure. The complete
  single-worker local suite passes 2,808 tests / 212 files; package/API/headless,
  types, unchanged CommonMark/budgets and website build pass. Npm is unchanged.

- Add optional reading direction to first-party code buffers, capability-gated
  code-property controls, DOM-free/browser HTML agreement and exact source,
  selection, undo and Yjs retention. Code alignment remains unsupported; Markdown
  and DOCX report direction loss. Strengthen browser evidence with real rendered
  line geometry: syntax decoration previously overrode native per-line automatic
  bidi despite correct `pre` computed direction. Restore that native presentation
  with scoped plaintext-bidi CSS. Nine retry-free recorded desktop journeys and
  2,807 local tests / 212 files pass; all 63 final PNGs are reviewed directly or
  by exact hashes to inspected captures. New-source Linux verification is required.
  Keep `a9af193` Linux WebKit's two rich-paste failures and the six nested-auto
  boundary gaps open. Add native MIME-delivery observations and an independent
  clipboard control, not a Linux skip or cached-text workaround. Four Windows
  Chromium/Firefox restoration journeys assert rich structure and 0/2 numbering;
  Firefox's private-JSON omission makes broader HTML-fallback fidelity a separate
  audit. Package/API/headless/types/CommonMark/budgets/site pass. Only measured
  React/aggregate code capacity grows; CSS/dependency/runtime/heap caps and npm
  stay unchanged. Evidence: `artifacts/code-direction-verification-20261008.json`.

- Add a neutral `direction_scope` block to the default core schema, exported as
  `directionScope` from root/core. Format-only partial conversion/lift of an
  automatic list retains one live shared context, not guessed fixed direction
  or independent automatic fragments. Preserve selections, default stable group
  identity, undo, JSON/Yjs and canonical HTML; permit sibling text blocks to be
  rewrapped inside their existing parent. Restricted schemas/filter rejection
  refuse unsupported transforms. Markdown uses an explicitly reported HTML
  projection; DOCX reports shared-context loss and preserves the child blocks.
  This does not certify reparenting shared-auto children, CSS, native devices,
  Word bidi or full parity. 87 focused checks and ten recorded desktop journeys
  pass, with all 50 captured results visually reviewed. Two Windows WebKit
  clipboard cases remain explicit skips backed by fresh native diagnostics.
  Build/package/headless/API/framework types/CommonMark/site checks pass;
  all 2,792 local unit tests / 211 files pass. Current-source Linux verification
  remains required. Aggregate code measures 1,593.3 / 1,325.3 KiB ESM/CJS;
  only measured code capacity and the ~0.1 KiB DOCX reporting entries increase.
  Dependency/CSS/runtime/heap limits and npm stay unchanged.
- Correct plain-text clipboard numbering for lists starting at zero. Neutral
  direction groups copy as separate child lines, retaining intentional portable
  list markers; native copy/paste and outbound text-field verification accompany
  the shared-auto browser journeys.
- Retain known fixed model direction during generic cross-container node moves,
  preserving source, explicit child alignment/direction and identity/history.
  Keep keyboard and before/after handles on whole containers instead of their
  mapped inner text leaves; prevent stationary hover from stealing focused or
  grabbed controls. Give controls/drop-rule beads the editor's computed direction,
  not the outer mount's. A dedicated bilingual reordering lab is linked from the
  gallery and guide, with a whole-block chooser, reader preview and JSON/HTML
  download. 52 focused tests and nine recorded Windows desktop journeys pass;
  all 57 capture results are visually reviewed. Package/headless/API/types and website build
  pass. HTML host-theme/view-setting differences are explicit. Aggregate ESM
  code grows about 0.4 KiB; add 0.25 KiB ESM capacity only, retaining the prior
  failure. No CJS/entry/CSS/runtime/heap threshold changes. Current-source Linux
  verification remains required; shared auto/CSS/mobile/broader bidi stay open.
- The preceding `b614858` list/Conversion Lab checkpoint passes complete Linux
  CI: 2,753 tests / 209 files, 721 browser passes / 16 skips, 36 structural
  preflight passes, performance and Lean. Pages succeeds. Retain raw logs;
  this baseline does not certify later reordering source.
- Preserve known fixed inherited LTR/RTL across list indent/lift boundaries,
  including unwrapping inside quotes/table cells and reparented nested tails.
  Keep explicit child directions/physical alignment and same-type item identity;
  carry shared declared attributes during list-kind conversion. Reject invalid
  schema and host-filtered indent/lift transactions atomically. Conversion Lab
  exposes the existing list/quote/alignment toolbar controls. 64 focused tests,
  build/package/headless/API/types and 12 recorded desktop journeys pass; visually
  inspect all 36 editor/downloaded-reader results. Packed ESM/CJS root/core
  consumers verify list lift/history/HTML without a fake DOM. Removed shared
  automatic scopes and host CSS/custom direction-incapable blocks remain open.
  Code capacity increases by measured ~1.4/1.1 KiB ESM/CJS only; retain the old
  budget failure. No API/dependency/CSS/runtime performance/heap cap changes.
- Make the supplied toolbar's left/right column insertion follow the mounted
  table's physical LTR/RTL/automatic/inherited CSS layout, independently of cell
  text direction. Keep logical core `before`/`after` commands unchanged and
  DOM-free. Track view ownership/focus privately; disable ambiguous or unmounted
  physical controls instead of guessing. 35 focused tests and 15 recorded
  single-worker desktop journeys pass, including merged/row-spanning cells,
  pointer/keyboard activation, actual typing and undo. Visually inspect all
  30 result captures. A final identity-based ownership check removes dependence
  on root CSS classes; three further recorded merged-cell journeys pass with
  six SHA-256-identical reviewed results. Public signatures remain unchanged;
  refresh only the private cleanup-field declaration hashes. `acfd54f` complete
  Linux CI is green (2,734 units, 709 browser passes, 16 skips, performance and
  Lean), including 24 structural preflight journeys. Narrow measured bundle capacity grows;
  runtime latency/growth/heap limits and npm version are unchanged.
- Distinguish a non-editable native line-number widget caret from an editing
  reference. Linux diagnostics show real Fountain typing/undo succeeds while
  raw/Tab-stop-only clones receive keys but emit no input. Preserve those raw
  observations and narrowly assert the known widget endpoint. Require actual
  click/End/typing in a separate source-only native control without editor handlers before
  comparing Fountain focus. Keep all Fountain functional assertions unchanged.
  Nine Windows desktop journeys pass; `14b3642` also passes complete Linux CI:
  2,724 units / 207 files, 694 browser passes / 16 skips, performance and Lean.
  No runtime change or performance-threshold adjustment.
- Restore ordinary quotes' existing attribute-free DOM output after complete
  Linux tests exposed an empty-attributes regression. Keep structural direction
  and explicit appearance unchanged. Add passive native/Fountain code-input
  event, editability, document-focus and caret/widget diagnostics; native source
  insertion remains a failing assertion but no longer prevents collecting actual
  Fountain typing/undo. No runtime code-input workaround or threshold relaxation.
- Retain optional validated LTR/RTL/auto direction on built-in lists/items,
  quotations, tables/rows/cells and definition lists in browser/server HTML,
  JSON, Yjs and HTML readers. Child blocks inherit parent changes. Whole-node
  direction commands and table controls are undoable; quote/glossary decorations
  use logical sides. RTL table selection and pointer/keyboard resizing follow
  physical column geometry, including merged cells with independent text
  direction. Preserve that override when table commands rebuild cells. Ordinary
  Markdown and native DOCX report unsupported direction rather than implying
  fidelity. 196 focused tests and nine recorded desktop journeys pass; native
  source, imported editor and downloaded reader captures are visually checked.
  Add an independent Linux structural-direction preflight. Measured bundle
  capacities grow narrowly; runtime latency/growth/heap limits do not change.
  Broader bidi, mobile, locale and Word evidence remains outstanding.
- Initially report structural HTML direction loss for built-in lists, definition lists,
  quotations and tables, including inherited fixed and own automatic contexts.
  Retained paragraph direction is not proof of preserved markers, column order
  or container layout. A recorded three-engine conversion-lab diagnostic checks
  a native original, real typing/undo and actual downloaded HTML; the known
  layout gaps remain explicit. No schema or public API change. Only aggregate
  CJS feature capacity grows 0.5 KiB for the measured optional server warnings;
  all other limits remain unchanged.
- Distinguish the raw native code-region focus baseline from an independent
  native source-editing control. Preserve Linux WebKit's observed failure to
  insert text into the focused raw region rather than requiring Fountain to
  copy it. Keep Fountain's real typing, caret/focus, no-stray-paragraph and undo
  checks; run the diagnostic in both WebKit and Firefox CI preflights and the
  full matrix. Nine recorded Windows workflows pass; Linux follow-up remains
  required. No runtime, API, dependency, threshold or release change.
- Retain supported inherited inline HTML text alignment in both importers,
  including nearest overrides, explicit inheritance/reset values and anonymous
  wrapper/list/cell text. Keep physical left distinct from inherited/default
  left without guessing automatic direction or evaluating arbitrary CSS.
  Recorded conversion-lab import/edit/history/downloaded-reader checks compare
  with an independent native surface; wider stylesheet fidelity stays open.
- Add recorded retained-auto section direction checks using the existing
  optional container module: first-strong editing, geometry, undo/redo and
  reader snapshots in all desktop engines, plus pure-Node and browser HTML
  retention contracts. Do not reinterpret flattened auto wrappers as separate
  automatic paragraphs. Keep generated native Quote style's physical-left
  declaration in the expected DOCX defaults, without removing full-tree or
  emphasis assertions. Verify code text-click focus against a plain native
  DOM/style copy: Firefox can focus its accessible code region while typing
  works. Keep exact native host/region focus, caret, typing and undo checks;
  label-click host handoff remains unchanged. Linux verification is pending.
- Distinguish authored physical-left alignment from the ordinary legacy default
  with optional paragraph/heading `alignExplicit: true`. Keep direction
  independent; preserve the override through history, heading conversion,
  Enter, JSON/Yjs, browser/server HTML and supported DOCX paragraph projection,
  including rich code-style fallback. Markdown reports its loss. Recorded
  desktop browser journeys verify RTL-host geometry and exported/reopened
  reader views, not native Word fidelity. Only aggregate runtime bundle
  allowances rise narrowly for the measured feature; other limits stay fixed.
- Make RTL keyboard journeys compare each selection endpoint to an untouched
  native control: Linux Firefox's Shift-arrow policy differs from Windows.
  Keep exact selected-source replacement, Enter/history/direction/export
  assertions. Let the CI release-policy guard recognize the independent
  performance job only when mandatory, prepared and failure-gating; reject
  seven bypass/unprepared variants. Runtime `d0dc2e7` passes unchanged Linux
  performance limits, while failed local runs remain recorded.
- Preserve an already-matching native text selection instead of reconstructing
  its range after capture. This retains browser-only bidi caret affinity while
  changed model endpoints and replaced DOM nodes still synchronize. Keep the
  RTL journey's selection/edit/history assertions and record a plain native
  baseline; Linux Firefox certification remains pending.
- Reuse immutable node-size calculations with weak ownership and check the final
  sibling before scanning equal shared content. Preserve complete equality,
  fresh-equal/net-zero transaction detection and schema validation. Reuse each
  block's already-read HTML direction for alignment instead of walking its
  ancestors twice. Performance limits remain unchanged; performance has its
  own mandatory CI job so failures cannot hide functional-suite evidence.

- Add optional paragraph/heading LTR, RTL and automatic direction, a selection-wide `setTextDirection` command, and logical start/end alignment. Keep text unchanged, retain supported direction/alignment across heading conversion and Enter, and share browser/server HTML projection. Simple demos expose direction controls; ordinary Markdown and DOCX explicitly report unretained direction rather than claiming a complete bidi bridge. Normalize schema-declared optional attributes when applying attribute steps so clearing direction becomes absence in live state and JSON/Yjs.
- Explicit pointer selection of an inert atom or table-cell range now focuses the document before applying its native range. Background rendering still leaves native input controls focused. This addresses the comment-copy failure after an external checkbox interaction; verification is separate from the RTL feature.

- Prevent colour-control navigation keys from moving focus into an old editor selection. Linux WebKit reproduces this default behaviour even on a plain page without Fountain. The guard applies only to actual native colour inputs; text fallbacks, other field caret keys, Tab and picker activation retain native defaults. Preserve focus/document assertions and compact equivalent toolbar selectors to stay within existing bundle caps. Linux preflight, the complete local gate (2,636 tests), and nine recorded Windows workflows pass; full browser CI remains pending. Native OS picker interaction is not certified.
- Keep native inputs, textareas and selects in control of focus when document formatting remaps a selection; ignore automatic stale-range changes while an external control owns focus. Explicit `EditorView.focus()` still restores the logical selection. The existing private DOM-sync latch is now JavaScript-private; supported methods/signatures are unchanged and the declaration snapshot records only that private-field change. Wait for the inert workshop's populated JSON field before inspecting it in browser tests. Linux native-color verification remains separate from Windows WebKit's text fallback.
- Report unsafe-link import cases as separate threat families with every previous input/assertion retained. Time the same 100,000 stable-ID lookups without including matcher allocations; retain the 1.5-second limit. The complete default unit suite passes, but a separate server-import performance failure remains recorded and is not release approval.

- Reuse compiled server HTML selectors in a private, bounded per-tree cache, never on the importer/schema or globally; preserve relative/scoped query behavior and diagnostics, and pass existing performance, heap and bundle limits without increasing them. Verify separate imports, 270-rule eviction, full functional checks and recorded editing/reopening; retain the initial concurrent timing-test failure and document the unchanged isolated pass. Linux native-color focus remains separate and open.

- Reduce shared-subtree edit allocations and redundant deep equality: skip cached child validation before creating paths, match exact single groups without token arrays, and compare unchanged child identity directly. Preserve mutable-host revalidation, foreign-schema refusal, marks/attributes/text equality, and existing budgets. The original edit-scaling check passes locally; a server HTML p95 performance failure and Linux WebKit native-color focus remain open.
- Scope the public headless demo's JSON-tab browser selector to its output navigation, avoiding ambiguity with the inert workshop's JSON reopen action. Capture native color focus state before and after arrow navigation without skipping the Linux WebKit assertion.

- Space the homepage italic tagline away from the preceding framework line so descenders do not collide. Recorded Chromium, Firefox, and WebKit checks cover 1162px, 1440px, and 390px widths, with screenshot review.

- Fix visually collapsed blank paragraphs in the default standalone HTML export
  and inert workshop reader. A paragraph occupies at least its computed line
  height, including empty marked runs; no fake text, `<br>` or document mutation
  is added. Unstyled documents/fragments remain host-styled. The workshop now
  downloads real standalone HTML for saved-file inspection. Recorded browser
  checks compare editor, reader and opened file geometry, including quotes,
  consecutive blanks and table cells. This is not native print certification.

- Preserve genuinely childless paragraphs through HTML document/fragment exports
  and nested Markdown HTML carriers using the existing empty-paragraph marker.
  Browser and server importers accept the marker only on elements with no child
  nodes; added visible content is parsed normally, never hidden. Ordinary empty
  paragraphs retain their default caret leaf. This does not preserve arbitrary
  adjacent text-node segmentation or certify whole-format fidelity.

- Fix canonical saved empty paragraphs being classified as unsupported when
  a document-wide HTML adapter was enabled. Preserve explicit empty paragraphs
  through the existing offset-bound block-slot guard; leave implicit list/quote
  caret fillers unchanged. Recorded block editing exposed this failure.

- Add opt-in `createInertHTMLBlockExtension({ tags })` and
  `appendInertHTMLBlockParagraph(editor, path)` to `html/inert`. Registered unknown
  wrappers retain editable block children and bounded inert source metadata;
  empty imports remain empty until an explicit undoable authoring action.
  Safe HTML/Markdown carriers do not apply original tags, handlers or CSS.
  The public inert workshop includes a structured-block sample. This is source
  retention, not original-layout reproduction; the default schema is unchanged.

- Preserve literal Markdown backslash destinations through export/reopening and
  encode their DOM hrefs without losing exact native data. Restore only safe,
  bounded carriers bound to the visible destination; do not encode ambiguous
  HTTP authority backslashes into different hostname/user-info data.
- Preserve supported HTML link controls as encoded data with explicit
  `normalized-link-url` diagnostics, while rejecting disguised unsafe destinations
  and reporting invalid native carriers/schema-over-limit expansion.
- Retain imported HTML navigation intent in optional bounded `link.htmlHref`,
  separate from literal Markdown URLs. Bind it to stored/visible href, reject
  forged or conflicting carriers, preserve source CR/LF/TAB through reopening,
  clear origin on manual URL editing, and cover generated ruby/styled-text links.
- Tighten the CommonMark URL oracle: raw control/backslash attributes are not
  encoded URL equivalents. Repair four previously hidden Markdown rendering
  failures; retain 563 default matches. Source-bound navigation repairs raw HTML
  example 21 and whole-document control cases 642/643; version-11 strongest
  opt-in is 613/652. Encoded controls are still not equated with stripped raw
  controls. No parity-row or release promotion.

- Add separate opt-in script/style/textarea inert-source registration through
  `createInertHTMLRawTextExtension`, without installing original active HTML,
  attributes or behavior. Preserve literal Unicode in text-only code import
  and supported user-applied display marks through canonical reopening.
  Reject modified badges that would hide media. Fix empty inline-code typing
  and Chromium pointer placement without replacing node identity; add recorded
  Enter/Backspace/history/reopen and desktop/narrow-reader checks. HTML parser
  normalization and CommonMark conformance scores remain unchanged.

- Refuse speculative Markdown HTML-flow conversion when an unfinished tag
  would consume raw source (`eof-in-tag`), retaining editable literal text
  and an explicit fallback even after diagnostic slots are exhausted.
  Add public source-fallback/parser diagnostics and a reproducible sample;
  direct HTML repair semantics and CommonMark conformance scores are unchanged.
- Add opt-in server HTML lexical-token inspection and the isolated
  `html/inert` extension factory for explicitly registered unknown inline tags.
  Retain bounded source data without executing original tags/attributes;
  decline modified carrier shells rather than swallowing visible siblings.
  Add a real Node/Markdown editing/reopening workshop. This does not promote
  CommonMark conformance or promise original behavior/layout reproduction.

- Make shared demo navigation opaque so scrolled document/toolbar text cannot
  bleed through the sticky header when backdrop blur is unavailable. Retain
  the reproduced Firefox failure and verify desktop/mobile-width reader and
  selection workflows across Chromium, Firefox and WebKit.

- Resolve text points with a streaming walk rather than constructing a
  full-document leaf table on every selection mapping. Preserve association,
  empty-run and nearest-point semantics, with independent oracle and compiled
  ESM/CommonJS regressions. Verify the complete gate and 51 recorded desktop
  editing/selection/collaboration/large-document cases without relaxing limits.

- Add explicit `NodeSpec.markdown: 'html'` canonical projection through the
  existing sanitized HTML exporter. Preserve neighboring paragraph/heading
  formatting and encode literal newlines; report the matching-reader boundary
  rather than promise arbitrary metadata retention. Default custom-node
  flattening and HTML security filters are unchanged. This is a schema-owned
  export boundary, not shipped universal unknown-HTML support or full CommonMark
  conformance.

- Avoid per-primitive ancestry Sets when freezing attributes, retaining cycle
  checks and non-portable-value cache refusal. Match top-level simple repeated
  schema names directly by cardinality/membership instead of allocating a
  position Set per child; complex extension expressions retain the general
  matcher. Add independent semantic/allocation regressions and verify the
  complete package gate without changing resource limits or public APIs.

- Runtime-freeze native node/mark instances so field replacement, deletion or
  redefinition cannot alter old snapshots or bypass cached child ownership.
  Preserve own portable attribute names including `constructor`/`__proto__`,
  and refuse inherited values as required fields or default overrides.
  Final public attributes stay ordinary frozen objects; mutable non-portable
  values remain uncached. Preserve text-node attributes through native JSON
  reopening with normal schema validation. Add permanent source/compiled-runtime regressions and
  recorded real editing/history checks. No full file-fidelity claim follows.

- Resolve unequal/surplus Markdown emphasis runs by nearest eligible delimiter
  precedence on Fountain's native nodes, keeping code, links, equations and
  extension tokens at the existing lexer boundary. Permanent generated LF/CRLF
  checks distinguish correct interpretation from exact source retention; full
  CommonMark conformance is still unclaimed. Match nesting independently of
  caller mark availability, keeping unsupported pairs literal in their original
  scope instead of shifting or suppressing available emphasis.

- Preserve literal CR/LF and trailing blank lines in canonical Markdown for
  optional anonymous HTML flow, instead of letting Markdown block parsing
  consume them. Native HTML stays unchanged; original-source retention and
  CommonMark semantic conformance remain separate guarantees.

- Keep native control focus and scroll-into-view immediate in the demo site,
  instead of animating pointer targets with a global smooth-scroll rule.
  Recorded desktop/narrow format switching checks retain complete JSON and
  ordinary pointer/Enter/Space activation; broader verification stays separate.

- Give headless import readiness and DOCX export warnings distinct accessible
  status names, so assistive tools and browser assertions can identify both
  announcements without confusing one for the other.

- Pre-optimize the lazy HTML-recovery parser dependencies in the demo server so
  first use cannot reload an active document. Add an isolated cold-cache browser
  regression command and reject navigation during the registered-wrapper import
  rather than retrying through a destroyed editor.

- Make the headless DOCX demo report idle/loading/ready/error states instead of
  claiming an unchosen file is valid. Prevent older asynchronous reads/errors
  from replacing a newer import, invalidate pending reads on schema changes or
  unmount, allow same-file retry, and disable previous-file export during
  replacement. Announce the chosen output format. Full import comparisons remain
  intact; scoped verification and remaining browser failures are documented in
  the fidelity checkpoint.

- Give React configuration forms named, instance-local trigger ownership,
  keyboard opening focus and composition-safe Escape/Close/Cancel return focus.
  Preserve native/custom field navigation and external control focus during view
  mutation repair, even when an old editor Range remains selected. Keep toolbar
  hover/pressed labels legible without removing active-background feedback.
  Wrap configuration fields/actions within their editor instead of clipping
  desktop Link and Find/Replace controls; test their actual horizontal bounds.
  Add language/title/main metadata to the controlled English comment reader,
  retaining its restrictive CSP and empty sandbox. Recorded interaction and
  accessibility evidence is tracked in the fidelity checkpoint; these changes
  do not claim WCAG, physical-device or full-browser-matrix certification.

- Keep consecutive mixed-format text links continuous in the view while
  preserving original leaf paths and source/export metadata. Suppress navigation
  for whitespace-only view links without deleting their marks. Make code regions
  keyboard-focusable/scrollable with deliberate source entry and native paste;
  avoid stale paragraph edits and automatic link rewriting inside code. Preserve
  source backgrounds under whole-block focus/handle feedback. Recorded focused
  regressions and initial main-page automated accessibility checks pass; manual
  screen-reader, reader/menu states and the fresh full browser matrix remain open.

- Announce table resize bounds/current width before interaction and keep values
  synchronized with preview, cancellation and undo/redo, including merged cells.
  Share private geometry/width projections per immutable table instead of
  rebuilding the grid for every handle. Preserve keyboard/pointer control focus
  and refuse obsolete queued view-selection snapshots after nested dispatch.
  Add recorded three-engine regression coverage. Improve demo contrast, task
  checkbox targets, keyboard-accessible recipe panels and visible-name toolbar
  labels. The initial scan failures are retained; the later main-page scan
  passes reported rules with incomplete/manual checks still open. No
  WCAG, screen-reader or full-browser-matrix certification is claimed.

- Give changed saved HTML-comment reader snapshots their own sandboxed iframe,
  without reloading identical saves or updating a saved reader for unsaved
  author edits. Add the snapshot lifecycle regression and synchronize the
  equation-file journey with actual editor initialization. The retained broad
  desktop audit has 568 passes, 15 skips and two failures; the original two
  workflows pass 18 recorded follow-up cases. This is not an all-matrix or
  physical-device certification.
- Preserve source-owned quote appearance without double borders/indentation in
  the editor, browser/server HTML and native DOCX. The optional explicit quote
  mode leaves ordinary quote defaults unchanged; a neutral native style prevents
  borderless imported quotes from acquiring Word Quote decoration. Unsupported
  host schemas and ordinary Markdown report their styling boundaries. Add
  compiled ESM/CommonJS no-DOM retention gates and recorded caption editing,
  history and re-export checks. Complete audit pages no longer clip the native
  preview; its missing table-header labels remain explicitly visible rather
  than being patched into a false reference. Native Word fidelity remains open.

- Preserve supported pipe tables inside optional mixed HTML/Markdown source
  conversion. Parser-derived cells, references and alignment validate complete
  defaults; source-offset slots retain the original table subtree without HTML
  re-parsing. Add a discoverable editable table workshop and real cell-navigation,
  history and reopening tests, plus compiled Node/CommonJS/Worker coverage.
  The default inert policy and CommonMark profiles are unchanged; this is not
  full GFM or pixel-perfect table reproduction. See
  [the contract](docs/MARKDOWN_DOCUMENT_FLOW.md#protected-markdown-tables-2026-10-05).
- Preserve syntax-derived Markdown dividers and standalone images when the
  optional whole-document HTML adapter is enabled. Protected source offsets
  retain the original image/rule nodes, schema defaults and nested list/quote
  placement, rather than refusing an otherwise supported document. Modified,
  flattened or reordered atoms and unrepresentable image link/formatting scopes
  still refuse the complete speculative conversion. Fix the Markdown workshop's
  Save/Reopen selectors so they cannot overwrite an image-caption control or
  image status. Add a discoverable images/dividers sample and compiled Node,
  CommonJS and Worker regressions. CommonMark scores and default HTML policy
  remain unchanged; see [the contract](docs/MARKDOWN_DOCUMENT_FLOW.md#protected-markdown-block-atoms-2026-10-05).
- Import supported table-owned run and paragraph formatting through the existing
  strict style decoders. Base/conditional text fonts, sizes, colour, emphasis,
  spacing and alignment become editable native declarations. Word table toggles
  are absolute resets, not ordinary style XOR; nested tables own their own
  context and reserved TableNormal children are ignored. Unsupported text stays
  reported. Normal/document-default precedence and native page appearance remain
  explicitly unverified; original live style bindings are not preserved.

- Materialize supported inherited and conditional Word table appearance as
  editable native declarations. Bounded table-style ancestry, actual default
  styles, independent border/margin edges, explicit nil/zero/clear resets,
  table width/layout, row/column bands, edge rows/columns and corners are covered.
  Office region precedence and row-wide conditional margins are format-boundary
  rules, not additions to the portable schema. Unsupported table text/row
  properties, omitted grid offsets and distinct merged-continuation fills have
  explicit diagnostics. Live style bindings and original style XML are not
  retained by native export; native Word page fidelity remains uncertified.

- Retain explicit empty text leaves and supported run marks in DOCX export/reopen,
  separately from childless paragraphs and property-only runs. This fixes the
  loss found in the recorded table-control journey; deleted text and empty field
  instructions do not create caret leaves. Third-party edit/save retention is
  still unverified.

- Separate native Word row repetition from semantic header cells. A validated
  `table_row.repeatHeader` choice survives HTML and native DOCX; ordinary repeated
  Word rows no longer acquire invented header fill or emphasis. Pagination uses
  only contiguous, rowspan-safe leading bands. Semantic Fountain cell scopes use
  strict versioned, behavior-free Word controls, with explicit third-party-save
  limitations. The customizable table menu adds `toggle-row-repeat-header`, and
  the conversion lab exposes table controls. Native Word layout is not certified.

- Preserve a cleared unmarked `html_flow` caret leaf in canonical Markdown
  instead of reopening it as a childless node. Browser/server parsing uses a
  strictly scoped inert marker; ordinary paragraphs and native HTML reader
  output are unchanged. The flow workshop adds unmarked/childless examples,
  explicit saved-source reopening and safe focus for childless inline blocks.
  Real Safari clipboard certification remains open; an independent Windows
  WebKit clipboard diagnostic is retained separately from editor success.

- Optional `HTMLFlowExtension` retains anonymous inline HTML without inventing
  paragraph spacing. Native HTML no longer adds pretty-printing newlines beside
  these flows or after a trailing flow in the document shell. Canonical Markdown
  has an inert, same-schema envelope; Enter creates a real paragraph, joins and
  inline paste work, and undo restores the original source. The recorded linked-
  paragraph example matches reference reader spacing in three desktop engines,
  including a narrow viewport. The 611/652 opt-in semantic baseline is unchanged;
  this is a layout repair, not a full-format or CommonMark completion claim.

- Optional `HTMLCommentExtension` retains safe inert HTML comment data during
  browser/server HTML and opted-in Markdown conversion. Editor source badges
  differ deliberately from native comment output; canonical paragraph/heading
  envelopes preserve neighboring Markdown formatting. Export never rewrites
  comment data while coalescing marks. Breakout payloads are rejected, and
  comments omitted by unsupported projections still produce located warnings.
  The additional opt-in CommonMark profile matches 611/652; default scores and
  security policies are unchanged. Hidden comments are not private data.
- Clipboard node copying now respects an explicit empty `toText` projection
  instead of leaking author-control labels. Nodes without a text contract retain
  their existing visible-text fallback, including surfaces without `innerText`.
- Standalone HTML now retains validated physical document page settings in
  inert `data-fountain-page-settings` body metadata. Browser and DOM-free HTML
  document import agree; nested blocks and clipboard fragments do not acquire
  page settings. Malformed/oversized metadata leaves visible content intact and
  the server importer reports the additive `invalid-page-settings` issue code.
  The conversion lab no longer reports supported HTML page settings as lost.
  This is model retention, not native pagination or arbitrary metadata retention.
- Report direct Word paragraph-mark character spacing as a located import loss
  rather than silently dropping it or applying it to unrelated text runs.
  Empty-line/caret pitch remains unsupported; text-run pitch is unchanged.

- Add validated signed character spacing as the `letter_spacing` mark and
  `setLetterSpacing` / `unsetLetterSpacing` commands. Core/StarterKit and the
  optional text-style module share the mark; the React Text styles panel exposes
  apply/remove controls. Word defaults, paragraph/character ancestry and direct
  zero resets import from signed twentieth-point values. Native export reports
  rounding, pixel normalization and unsupported relative units. Browser/server
  HTML and Markdown's bounded inline-HTML projection retain the mark. This is
  character pitch, not kerning or full native typography certification.

- Normalize WebKit's Shift+Enter `insertParagraph` event into a hard break using
  the pending keyboard intent. Keep beforeinput plugin precedence, literal code
  newlines, read-only/IME guards and keyup/blur cleanup. Recorded edit/export/
  reopen checks pass in Chromium, Firefox and WebKit; native layout remains open.

- DOCX text-wrapping breaks now retain their run formatting. Shift+Enter keeps
  active fonts/emphasis on the inserted break rather than only on subsequent
  text; explicitly switched-off marks remain off. Export reports unresolved
  paragraph fonts instead of implying generated defaults preserve source line
  geometry. Unknown-baseline pixel-fidelity failures remain open.

- Paragraph font context retains validated family/point size separately from
  inline marks, including empty paragraphs and image captions. Browser/server
  HTML no longer inject those paragraph fonts as inline marks; HTML wrappers
  retain font mark order. DOCX projects resolved style/paragraph-mark fonts only
  when text-run fonts are independently represented, otherwise reporting the
  limitation. Native export applies defaults to unmarked runs without replacing
  inline overrides. Imported headings no longer acquire generated keep flags
  when the source resolves them off. Native font-metric equivalence remains open.

- DOCX paragraph import resolves the supported Word cascade before materializing
  omitted spacing as zero before/after and a single-line multiple. Explicit
  native export prevents generated Word defaults from changing it on reopening;
  JSON and DOM-free HTML retain the values. Full native line-metric fidelity
  remains unverified; unsupported automatic/line-unit spacing remains reported.

- Tables retain an independent validated `preferredWidth` in points, percent,
  `auto` or `nil` through JSON, browser/server HTML and DOCX. Stored native
  preferences are no longer replaced by automatic width or a fixed-grid sum.
  The shared cell projection counts borders/padding inside grid widths instead
  of adding them twice. Unsupported units/lengths, row exceptions, schema gaps
  and native rounding receive reports; pipe Markdown reports width loss.
  This retains direct width preferences, not Word's full layout algorithm.
  Percentage views use the host's containing surface; page-width equivalence,
  inherited table styles and native visual certification remain open.

- Optional validated `TableAppearance` data retains direct table/cell physical
  borders and padding in points through JSON, browser/server HTML and DOCX.
  Explicit zero margins and border `none`/`nil` are distinct from omitted
  declarations. Borderless Word imports no longer acquire the application's
  generated grid/margins; fresh Fountain tables keep their existing defaults.
  Cells use the existing post-reconciliation refresh hook when their parent
  appearance changes without a cell edit. Unsupported styles/effects, schema
  gaps, rounding, row exceptions and distinct merge-fragment appearance receive
  located reports. Pipe Markdown reports appearance loss.
  Identical repeated native appearance groups are coalesced with a report;
  conflicting groups are omitted with a located warning without losing content.
  Native border-conflict behavior, table style inheritance, implicit margins and full layout fidelity
  remain unverified; this is not a 1:1 Word-rendering claim.

- Tables now retain explicit fixed/automatic layout through the portable model,
  browser/server HTML and DOCX. Fixed views derive column geometry from existing
  cell widths, wrap long text and update after undoable resizing. DOCX writes the
  native layout declaration; pipe Markdown reports layout loss. Invalid layout,
  row exceptions, incomplete grids and host schema gaps receive located reports.
  Word rows with explicitly disabled repeated-header flags remain ordinary
  editable cells instead of acquiring header styling/repetition on export.
  Invalid flags receive located warnings; ambiguous declarations are rejected.
  The public-lab
  edit/export/reopen journey passes in Chromium, Firefox and WebKit. Independent
  preview and native visual certification remain limited as documented in DOCX.md.

- Block images may now own editable rich caption content while retaining the
  legacy `caption` string for compatible documents. They also retain the
  caption's independent alignment and paragraph geometry in `captionAlign`
  and `captionLayout`. DOCX export uses a neutral Caption style so it does not
  invent italic text, a smaller font, a different colour or centred alignment
  for an imported caption. Browser/server HTML and the image view project the
  same portable attributes. Browser/server HTML and
  DOCX preserve supported caption marks and links; Word Caption paragraphs no
  longer collapse their rich runs to plain text. Caption typing, whole-image
  selection/deletion, alignment, resize and undo pass real Chromium, Firefox
  and WebKit interaction tests. `NodeSpec.selectable` lets a non-atomic NodeView
  expose a whole-node shell without stealing selection from its model-owned
  `contentDOM`. Costs remain tracked by the optional-entry and aggregate build
  budgets; default editor entry caps are unchanged. This does not yet cover arbitrary Word fields or block content in
  captions, floating image/text wrapping, or native Word/LibreOffice fidelity.

- Supported native Word equations now import as real editable inline/display
  math rather than placeholders. A bounded, platform-neutral `MathExpression`
  tree retains the interpreted semantics across Fountain JSON and HTML and is
  written directly back to OMML, without requiring a browser or reparsing
  generated TeX. Editing the TeX source invalidates the retained tree and remains
  undoable, so stale semantics cannot override the author's change. Unsupported
  Function application, upper/lower limits and equation arrays are now within
  the typed subset alongside fractions, radicals, scripts, matrices and operators.
  OMML still becomes an explicit visible placeholder and a located warning; this
  is not complete Office Math coverage or native Word/LibreOffice certification.
  All 15 public-lab import/edit/export/reopen journeys pass across Chromium,
  Firefox and WebKit; the four-equation fixture records the independent viewer's
  matching source/export upper-limit omission as a viewer limitation.
  The optional DOCX entry's raw size budget now records the complete fidelity
  bridge (package inventory, notes, page stories/settings/styles/layout/tables
  and OMML) at 150 KiB ESM / 122 KiB CJS; default editor/framework entry caps
  remain unchanged. This is an explicit distribution cost, not hidden core growth.

- DOCX tables now retain native `tblGrid` / `tcW` column geometry as validated
  Fountain cell `colwidth` values and write those widths back across ordinary,
  spanning and vertical-merge cells. Conflicting or ambiguous geometry and
  whole-pixel normalization are reported. Automatic Word layout remains
  automatic; imported fixed-layout behavior is explicitly reported as not yet
  represented rather than silently changing the table contract. The independent
  scientific-document audit now compares source/exported table dimensions and
  reopens the actual export in Chromium, Firefox and WebKit.

- Added platform-neutral paragraph layout data for paragraphs, headings and code
  blocks: spacing, line rules, start/end and first-line/hanging indents,
  keep-with-next/keep-lines/page-break-before, RGB shading and four-sided borders.
  DOCX import resolves these properties through document defaults and paragraph
  style ancestry; DOCX export writes native paragraph properties. HTML carries
  the typed value plus a CSS view projection, Markdown reports the unsupported
  presentation instead of silently discarding it, and block changes/splitting
  retain it. A conversion-page CSS leak that compressed imported heading letters
  was also isolated. This is not multi-section layout, table-style fidelity,
  character-spacing support or native Word/LibreOffice certification.

- DOCX import now resolves document run defaults and paragraph/character style
  ancestry from the relationship-owned styles part, then applies direct overrides.
  Supported formatting becomes editable marks and explicit block emphasis.
  Previously implicit Word defaults can become explicit on reimport; this is
  appearance materialization, not exact source JSON or live-style retention.
  Used unsupported style declarations receive located warnings. Conditional
  styles, native equations and native Word fidelity remain open.

- Paragraphs and headings can carry `emphasis: 'explicit'`: normal weight/style
  at the block boundary, with bold/italic controlled by existing editable marks.
  The mode survives supported HTML and native DOCX round trips, block conversion
  and splitting. Ordinary Markdown reports the appearance limitation. This is
  the editable boundary used by Word run-style projection.
  Declared attributes with `default: undefined` are now omitted when unset,
  keeping optional state JSON-compatible; ordinary documents keep their prior
  serialized shape. Existing non-optional attribute defaults are unchanged.

- DOCX direct Latin theme-font references now resolve embedded major/minor
  regional defaults through relationship-owned theme parts and become editable
  named-font marks. The import report explicitly states that live theme bindings
  are materialized, not preserved. External/invalid references and unsupported
  language-dependent or script-specific selection are not silently guessed.
  Broader script-specific and conditional style behaviour remains unfinished.

- Internal DOCX style-cascade groundwork now distinguishes style inheritance
  from direct overrides, retains explicit formatting resets and per-script font
  declarations, and bounds malformed ancestry. A namespace-aware XML reader now
  decodes document defaults and paragraph/character styles into that cascade;
  unsupported declarations are reported rather than marked preserved.
  It now feeds the public importer; its passing tests alone do not establish
  complete inherited-style or visual fidelity.

- DOCX direct run fonts now use existing `font_family` / `font_size` marks and
  native Word export properties. Missing schema support, unresolved theme/script
  fonts, unsupported relative CSS sizes/fallback stacks, half-point rounding and
  pixel-to-point normalization are reported. No fonts are fetched or embedded.
  Full inherited Word style resolution remains open.

- Added portable physical `DocumentPageSettings`, validation/read helpers and
  transactional settings changes through the Pages entry. Single-section DOCX
  paper dimensions, margins, header/footer edge distances and gutter now survive
  import/export; the conversion lab exposes editing with undo/redo. Missing
  values produce explicit export-default reports and become explicit on reimport,
  so callers must not assume a settings-free document remains JSON-identical.
  Multi-section/automatic layout, source styles and native Word math import are
  not certified by this change.
- DOCX intake now exposes `packageParts` (always present in import results), an
  optional issue `sourcePart`, and the optional `maxArchiveEntries` limit. Code
  constructing mock `DOCXImportResult` objects must supply the inventory. Source
  package inventory is not a semantic fidelity guarantee. Related local fixes
  retain supported table shading, native footnotes, single-section headers and
  footers, and explicit page breaks; see the DOCX fidelity checkpoint.

- Added a discoverable local conversion lab for Markdown, HTML, DOCX and Fountain
  JSON files, editable imports, explicit warnings, export/reopen checks and opt-in
  diagnostic downloads. Original-format visual fidelity is not certified.

## 0.4.0-beta.2 — Document retention and workflow checkpoint

This is an unfinished public beta, not completed ProseMirror/Tiptap parity.
Full local checks pass 1,745 tests. The latest five-configuration native-form
browser run passed four configurations and timed out in desktop WebKit after
a button detached; this checkpoint does not certify that journey as stable.
An isolated pre-release WebKit rerun passed; the intermittent failure is retained.
CommonMark, native Word page fidelity and complete form validation remain open.

- Added opt-in native Web Component form submission/reset/state restoration and
  fieldset disabling, with a public local FormData workshop. Full native-input
  validation/autofill parity is not claimed. Web Component value assignments and
  `setContent` now replace root metadata as well as content and report rejected updates.

- Enabling whole-document Markdown HTML conversion no longer forces canonical
  rewriting of unrelated blocks when no HTML conversion runs. Actual document
  HTML scopes, including refused projections, still disable unsafe block splicing.

- Added experimental parseHTMLDocument for one root HTML source conversion before
  local adapters, including cross-paragraph/list formatting scopes. Retains the
  entire inert document on refusal and exact untouched source; edits use canonical
  Markdown. Added a separate 599/652 combined-container reference profile and
  explicit reports for formatted-whitespace paragraphs whose layout may differ.

- Added optional section insert/append/unwrap commands and a public authoring
  workshop with properties, undo/redo and a separate reader snapshot. Fixed
  browser/server HTML import losing atom-only or empty-block section children,
  and plain-text section copying joining paragraphs without line breaks.

- Added optional HTMLContainerExtension for bounded section/div wrapper retention,
  shared browser/server parsing, canonical Markdown HTML handoff and low-priority
  host-overridable rules. Unsupported attributes decline to reported readable
  fallback. The conversion demo exposes the opt-in; StarterKit and inert Markdown
  defaults remain unchanged. Added portable attribute-name enumeration for rules.

- Added experimental DOCX glossary export and validated reimport using versioned
  Word content controls. Terms, descriptions and supported nested content retain
  their roles; visible external edits remain authoritative. Unsupported controls,
  host schemas and metadata produce explicit fallback reports. Native Word layout
  and complete third-party save retention remain unverified.

- Fixed DOCX import dropping visible block content controls, including controls
  inside table cells. Inline controls now read only their displayed content, not
  control properties. Supported content survives with explicit behavior-loss
  warnings; the public conversion page now shows Word import details.

- Fixed the optional Markdown/HTML source-recovery adapter adding a generated
  terminal newline to code buffers. Authored blank lines and raw HTML code endings
  remain intact. Added a separate 652-example source-recovery regression profile
  with LF/CRLF semantics and independent exact-source retention checks.
- Kept trailing authored blank lines visible in plain code-block reader views
  using an empty CSS layout marker, without adding document/clipboard characters.

- Added native definition-list terms and descriptions, browser/server HTML import,
  editing commands and contextual toolbar controls. Glossaries retain their
  structure through HTML and explicitly enabled Markdown handoff in the issue
  demo. Grouping-wrapper loss and Markdown HTML requirements remain reported.
- Preserved block boundaries in plain-text exports and definition-list clipboard
  payloads, without inserting line breaks between inline formatting runs.

- Kept large server-conversion results in a bounded, keyboard-scrollable output
  panel. Full output and copying remain available without stretching the entire
  demo page to the length of its JSON.

- Fixed silent omission of standard HTML wrappers in server conversion reports.
  Removed `div`, `section`, `article` and other unmapped block wrappers now report
  their loss, just like unknown custom tags. The demo distinguishes conversion
  details from parse recovery and does not equate an empty report with losslessness.

- Fixed registered HTML container rules falsely rejecting Markdown source
  recovery with hard breaks. Only accepted rule/content-shape attempts contribute
  preservation evidence; real dropped or reordered content is still refused.

- Fixed completed-task styling striking through unfinished nested subtasks.
  Task completion appearance now follows each task's own checked state.

- Added explicit task-list/item source events and checked-state-preserving task
  recovery to the optional Markdown/HTML adapter. Complete task subtrees are
  verified after conversion; altered/flattened tasks and custom task metadata
  retain original source through rollback. Default import behavior is unchanged.

- Added persistent visible labels to image URL, description, title, caption
  and responsive-source fields. Labels remain visible after values are filled.

- The optional structural Markdown/HTML adapter now retains inline images,
  links/marks, optional math/emoji nodes and custom inline metadata in supported
  editable structures. It still refuses projections that would flatten those
  objects into preformatted text, preserving complete source on fallback.

- Added source-aware plain Markdown hard-break recovery to the opt-in structural
  HTML adapter. Generated break tags and following line feeds stay distinct;
  custom/marked breaks and other unsupported atoms still retain source through
  safe fallback. Default imports and CommonMark corpus scores are unchanged.

- Fixed code-label clicks leaving typing outside the code in Firefox/WebKit.
  The syntax plugin maps its generated label area to the start of the code;
  normal text clicks and modified-selection gestures remain browser-owned.

- Added import-local list/quote source trees to the opt-in Markdown HTML recovery
  adapter. Nested bullet/ordered lists, tight/loose paragraphs, ordered starts,
  quotes and generated separators now survive supported source projection.
  Custom data, changed projections, tasks and atoms still cause inert rollback.
  Fixed nested code labels leaking onto an enclosing preformatted block.
  This does not change ordinary imports or claim full CommonMark conformance.

- Removed the supplied code schema's artificial label-length/punctuation limit;
  labels remain whitespace-free string metadata, safely escaped in HTML and
  canonical Markdown. Fence info is decoded before selecting its language word.
  Fixed inherited-property lookups for labels such as `constructor`/`__proto__`
  in syntax highlighting. Long visual labels wrap and expose original-spelling
  hover text without mutating document data. Host schemas can stay stricter.
  Thirty-four new reference-semantic/source/canonical contracts pass without
  changing the existing CommonMark scores or runtime budget thresholds.

- Fixed browser and server HTML code-language extraction truncating `c++`, `c#`
  and dotted language labels. Import now matches a complete supported class token,
  not a partial prefix or a substring of another class. This does not widen the
  code schema's separate fence-info restrictions.

- Extended explicit Markdown/HTML source recovery to ATX/Setext headings and
  fenced/indented code, with lazy syntax context and a separate text-block flow
  API. The conversion demo uses this default-off option. Literal code and empty
  fences retain their distinct renderer newlines; custom metadata, changed
  projections, nested lists and atoms are refused. Existing flow APIs and corpus
  scores are unchanged. Runtime growth is approximately 2.4 KiB ESM / 2.0 KiB CJS;
  aggregate caps rise 2 KiB each to 1382/1149, with individual/performance caps
  unchanged. This is not full CommonMark or HTML-wrapper fidelity.

- Added explicit, default-off paragraph-source HTML flow recovery and its live
  conversion-demo option. Pristine text-only paragraphs can recover into code
  blocks across raw HTML boundaries; changed/custom block data, non-paragraph
  structures and atoms are refused. The original identity-preserving flow is
  unchanged. Eight LF/CRLF code/source contracts include two full structural
  reference matches; outer-div mismatches and broader CommonMark gaps remain.
  Runtime growth is about 2.6 KiB ESM / 2.2 KiB CJS; aggregate ceilings rise to
  1380/1147 KiB, with all individual entry and performance limits unchanged.

- Added lazy paragraph-source inspection for HTML flow adapters through an
  optional third context argument. It retains normalized syntax input, raw tags,
  physical breaks, list context and output-block references without replaying
  host conversion callbacks. Syntax nodes are fresh, not live position mappings.
  Whole-container recovery remains unfinished; existing semantic baselines stay
  unchanged. Runtime growth is about 0.6 KiB ESM / 0.4 KiB CJS. The aggregate ESM
  ceiling rises from 1376 to 1377 KiB; CJS and individual limits are unchanged.

- Audited whole-container preformatted Markdown recovery and added eight pending
  reference fixtures with 48 safe-fallback/source checks. An executable collision
  proof shows why recovery requires earlier source provenance. This adds no
  runtime/API changes or CommonMark conformance claims.

- Hardened the Markdown browser audit against page reloads between selection and
  paste, with forced-reload sensitivity tests and a separate recorded Firefox
  journey. Documented evidence that the earlier Firefox failure crossed a Vite
  page restart during a concurrent rebuild. No runtime or public API changes.

- Fixed preformatted CRLF normalization across protected text segments, including
  a CR entity followed by a physical Markdown newline. Optional `textRun`
  provenance preserves Markdown formatting boundaries; raw tags/comments also
  prevent coalescing. Initial-LF handling now respects newly opened Markdown marks
  and empty original text nodes. Original positions/attributes remain intact.
  The change adds about 1 KiB ESM / 0.8 KiB CJS; aggregate ceilings rise to
  1376/1144 KiB, with no individual entry or performance limit change.

- Added source-aware, text-only preformatted recovery inside a single Markdown
  paragraph. Soft-break provenance restores LF only inside code content; HTML
  newline normalization and initial-LF handling are reported. Text attributes,
  marks and positional provenance survive; code export remains plain text.
  Atoms, active/foreign raw text, nested/orphan pre tags and cross-paragraph scopes
  remain explicit fallbacks. Default/inline-only behavior stays unchanged.
  Aggregate code measures 1374.9 KiB ESM / 1142.7 KiB CJS; caps rise 1 KiB each to
  1375/1143, with individual entry limits unchanged.

- Fixed phantom paragraph recovery in tight Markdown lists. Paragraph adapters
  receive frozen list-rendering context; the optional server adapter omits only
  the appropriate wrapper. Nested containers and opaque code/HTML use source
  boundaries, without replaying callbacks. The demo forwards the context.
  Empty-item placeholders, HTML comment retention and raw-text recovery remain
  separate gaps. Aggregate size caps rise to 1374 KiB ESM / 1142 KiB CJS for this
  implementation; individual entry limits and conformance baselines are unchanged.

- Added default-off, experimental Markdown paragraph HTML recovery. A separate
  block-returning adapter handles paragraph/heading/quote tags inside ordinary
  paragraphs while preserving original inline nodes and explicit failure paths.
  The conversion demo exposes the option. Raw-text/preformatted scopes
  remain documented limitations; existing inline
  behavior and CommonMark baselines are unchanged. Aggregate ESM/CJS budgets
  increase by 2 KiB each for the additive API; individual entry limits are unchanged.

- Strengthened the CommonMark semantic comparator for paragraph/heading
  formatting scopes, recognizing already-correct example 167 without changing
  runtime behavior. Added independent source/semantic and corruption checks;
  opt-in HTML is 579/652, default remains 563/652. Inline-block HTML fallbacks
  remain explicit nonconformance, not waived failures.

- Exposed the existing HTML-table export option in the issue workflow, with a
  table-scoped schema importer on source/file reopen. Headerless and mixed-role
  tables, merged cells and multi-paragraph content now have a demonstrated
  preservation route. Pipe Markdown remains the compatibility default, with
  explicit loss reports; this does not make arbitrary Markdown readers lossless.

- Fixed browser/server HTML import dropping bold, emphasis, colors and supported
  typography around multiple blocks, list items and table groups/rows/cells.
  Nearer supported inline colors now override outer colors. Shared portable
  typography rules no longer emit spurious DOM-only fallback warnings. This is
  not arbitrary CSS cascade or headerless-table Markdown fidelity support.

- Added a real-world workflow hub prominently linked above the ten integration
  demos, with GitLab-style issue editing and a new unofficial Todoist-style task
  workspace. The task demo exercises independent descriptions/history, host-owned
  metadata, reader preview and local Markdown download/reopen. Guides explain
  implementation and persistence boundaries; no original-product integration is implied.
- Fixed escaped tildes adjoining strikethrough markers and protected pipes after
  backslashes in GFM table cells. Added 420 text/mark/container round-trip checks,
  ten captured GitHub semantic fixtures and a recorded editing/handoff journey.
  Public API and bundle limits are unchanged; full CommonMark parity remains open.

- Fixed literal LF/CR text becoming spaces, headings, lists, or paragraphs on
  Markdown export/reopen. Character references now decode after source soft-break
  handling; canonical text encodes its own line endings, and multiline inline
  code uses the existing inert style envelope. Structural hard breaks and normal
  CommonMark code-span normalization are unchanged.

- Fixed canonical Markdown export turning literal delimiters or unlinked
  addresses into formatting, math nodes, or links on reopen. The same protection
  applies to regenerated blocks in source-preserving export; actual structured
  links/code/math and unchanged source blocks retain their existing semantics.

- Added `MarkdownImportOptions.autolinkLiterals`: hosts can keep bare web/email
  addresses as text while preserving explicit links and safe angle autolinks.
  Default GFM-style behavior is unchanged. The headless demo exposes the choice,
  with cross-browser DOCX handoff tests and a separate CommonMark policy gate.

- Normal push/PR CI now includes the API snapshot, Node/Worker smoke tests and
  independent math-reference checks already required locally and for releases.
  A regression test guards coverage of every constituent of `pnpm check`.

- Markdown source snapshots retain standalone root reference definitions after
  unrelated edits and block moves/deletions, including their duplicate-definition
  precedence. Container definitions and ambiguous boundaries still fall
  back to canonical output. The issue workflow now demonstrates reference-style
  source retention. These changes are **not** in the published 0.4.0-beta.1 tarball.
- Root definitions directly before a paragraph or heading now receive the same
  retention guarantees, including after movement/deletion. Only parser-proven
  prefixes are extracted; literal/rejected definitions and container fallbacks
  retain their existing semantics. The issue demo exercises this compact form.

## 0.4.0-beta.1 — Capability preview

Published capability preview (2026-09-07), approved by the maintainer on npm.
The intended default tag is `latest`; publishing and changing a tag are separate
npm approval operations. The verified tarball was built from commit `a8c4890`.
This is not completion of the ProseMirror + Tiptap parity programme. Full
CommonMark conformance, native Word/whole-paper export fidelity, physical-device
IME/accessibility certification and equivalent framework UI suites remain open.
The detailed changes below cover the work since 0.3.0.

### Added

- Unofficial issue-editor workflow lab with visual/source switching, explicitly
  reported Markdown preservation, separate reader preview, local draft download/
  reopen and a bounded raster-image adapter. No online issue submission or
  automatic persistence is implied. See `docs/ISSUE_EDITOR_DEMO.md`.
- Full-document server HTML import now projects only the parsed body, preventing
  head title/styles from becoming editable paragraphs. `document-shell-omitted`
  reports discarded page metadata/styles/attributes; fragment APIs retain their
  existing Markdown contract. HTML remains a lossy interchange format.
- Native ranges selecting inline atoms now retain their node selection through
  asynchronous selection events and Delete; ordinary text clicks still move
  the caret. This repairs a regression detected by full browser CI.

- Optional Markdown `parseHTMLFlow` / `onHTMLFlowFallback` and server HTML
  `parseFlow` / `parseFlowWithReport` resolve raw HTML scopes across blank-line
  block boundaries. Protected Markdown blocks retain source and attributes;
  unchanged paths stay shared and added mark paths are copied. Recovery that consumes them
  falls back to inert source. The conversion demo now reconstructs split HTML
  tables. Specialized raw-text scopes over protected blocks remain
  explicitly unsupported, not silently flattened; full CommonMark is not claimed.

- Server HTML `parseFragment` / `parseFragmentWithReport` return validated block
  arrays without adding a standalone document's empty caret paragraph. Markdown's
  optional HTML-block adapter accepts these arrays (including empty arrays), so
  comment-only HTML no longer inserts phantom paragraphs in the conversion demo.
  Existing document-returning adapters and default inert HTML remain unchanged.

- Optional `fountainjs-editor/angular` entry with injection-scoped
  `createFountain`, signal-based `fountainState`, and standalone
  `FountainEditorDirective`. Angular 22 remains an external optional peer;
  partial-Ivy compilation and inert SSR are separate from the no-DOM core.
  The campaign demo uses real Angular controls, retains local-image bytes,
  and supports media metadata editing, deletion/undo and view/owner lifecycles.
  Other media uploads explicitly require a host storage adapter. See
  `docs/ANGULAR.md`; equivalent optional framework UI suites remain open.

- Optional `fountainjs-editor/svelte` entry with `createFountain`, `fountainState`
  and `fountainEditor`: client ownership, lazy readable state and a DOM action
  that preserves external engine ownership. Svelte 5 is an optional external
  peer. The report demo now uses compiled Svelte components for its toolbar,
  editor and inspector, with view-remount/history, owner-reset, pure-Node SSR
  and custom-block teardown checks. See `docs/SVELTE.md`.

- Optional `fountainjs-editor/vue` entry with `useFountain`, `useFountainState`
  and `FountainEditor`: client-mount ownership, shallow state subscriptions,
  external-editor/view separation and inert SSR. Vue 3.5+ is an optional external
  peer, never bundled into the engine. The Vue runbook now runs actual Vue
  controls and an inspector, with lifecycle and three-browser interaction tests.
  Equivalent optional framework UI suites remain pending.

### Fixed

- Alignment applies to all selected paragraphs/headings, including nested and
  empty blocks, container/all-document selections and selected table cells, in
  one undoable transaction. A range ending at the next paragraph's start leaves
  that unselected paragraph alone. No-op, invalid, read-only and filtered changes
  return false without mutation. Native paragraph-element selection endpoints
  (for example Chrome Home/Shift+Up) now map to document text, preventing toolbar
  actions from using a stale caret. The declaration snapshot only adds a private
  selection-reader helper; public command signatures are unchanged.

- DOCX export gives each numbered/bullet list an independent instance and
  explicit base/restart definition, preserving supported custom starts and
  nested indentation instead of resetting every list to 1. Import respects
  numbering-instance identity and level/start overrides, keeping adjacent and
  nested restarted lists separate. Independent browser-viewer counters are
  visually checked; native Word rendering and arbitrary restart rules remain
  unverified.

- Zero-based ordered lists keep their original numbering when selected items
  are lifted or converted, including nested-list remainder slices. Browser and
  server HTML imports now parse list starts as HTML integer prefixes with a
  bounded native range instead of JavaScript numbers, avoiding an Infinity
  validation failure. Server reports explicitly identify unsupported reversed,
  negative, non-decimal and per-item override numbering; these are not yet
  preserved by the supplied schema.

- HTML import now uses native table section order (header, body, footer) in both
  browser and server paths, preserving stable row order within each section.
  Early footers and late headers no longer move to the wrong visible position
  when pasted. Source-group span calculation remains independent; nested tables
  are isolated. Server reports make source-order projection explicit.

- Browser and server HTML import now resolve `rowspan="0"` within its source
  row group instead of silently importing it as one row. Shared integer parsing
  avoids JavaScript-only numeric interpretations and invalid fractional spans.
  Server reports distinguish explicit zero-span expansion from the existing
  100-row/column geometry limit. Nested tables do not affect parent row counts.
  The CommonMark comparator also recognizes equivalent unit spans/cell wrappers
  while rejecting fourteen structural/content losses.

- Failed Markdown HTML flows now restore inline and nested HTML source as well
  as raw block tokens. With both conversion options enabled, an inline closing
  `</pre>` could previously disappear before the surrounding flow fell back.
  Recovery is scoped to the failed container; successful siblings stay converted.
  The corpus gate additionally locks 578 exact opt-in HTML semantic-projection
  matches separately from the default inert policy and source-retention checks.
  Remaining comparisons are explicitly unresolved, not a full-conformance claim.

- The CommonMark comparator now binds code-block terminator handling to actual
  Markdown-generated reference HTML offsets. Authored raw `<pre>` newlines are
  no longer mistaken for canonical code terminators. Twenty LF/CRLF contracts
  and six deliberate newline corruptions verify the distinction, including
  byte-identical HTML generated from different source kinds. No runtime change.

- Optional HTML flow conversion now carries surrounding semantic/style/custom
  marks into existing Markdown blocks. Original inline marks win collisions,
  inner HTML scopes override outer scopes, and unchanged subtrees remain shared.
  Source, attributes and block identifiers survive immutable mark-path copies.
  Raw-text scopes requiring source reinterpretation still fall back explicitly.

- Restored the Svelte report's structural cursor-placement control after its
  framework migration. Media metadata drafts no longer reset on unrelated
  selection updates in the Angular demo. Removed the obsolete demonstration
  adapters that substituted stock assets for the user's chosen file.

- Exact text endpoints no longer jump across a block boundary during selection
  mapping. This fixes the caret leaving a final paragraph converted to a quote
  when the trailing-editable-block plugin adds a paragraph. Adjacent marked
  spans still respect mapping association, and real structural gaps still
  resolve toward the requested side.

- Browser/server HTML imports retain table caption content, rich marks, links
  and paragraphs instead of silently discarding them. Captions become editable
  blocks before the table, with a server warning for lost caption association,
  placement and attributes; native table-caption support is not claimed.

- DOCX nested quotes/list items now traverse blocks rather than flattening
  tables/equations. Aligned quotes use a single paragraph-properties element;
  continuation paragraphs do not each receive a fresh list marker. Unsupported
  Office-math imports now show an explicit warning/placeholder instead of
  concatenating fraction/script text into a misleading equation.
- Paged-preview references now resolve across cloned blocks/pages rather than
  jumping back to the editor. Each render has isolated IDs; HTML/SVG links,
  local SVG resources and accessibility references stay within their visual
  or accessible projection. Missing fragment links are explicitly disabled.
- Whole-document opening, undo/redo, version restore and remote snapshots now
  retain root-level metadata rather than replacing only children and keeping
  stale attributes. `replaceDocument` validates same-schema roots, replaces
  attributes exactly and preserves positions for metadata-only updates.
- Transactions no longer throw when structural replacement removes every text
  leaf. Text carets/ranges and removed inline-node selections recover a nearby
  block gap; empty intermediate documents use an all-document selection.
  Nested insertion, explicit subsequent selection, undo/redo and native typing
  after atom-only replacement are covered. No synthetic text is added by mapping.

### Added

- Browser/server HTML figure imports preserve surrounding prose, multiple images,
  nested blocks and rich captions instead of extracting only media. Simple media
  captions stay attached; complex figure grouping loss is reported by the server
  importer and exposed through the optional Markdown HTML adapter.

- Opt-in DOCX equation-source restoration with versioned metadata and unique
  bookmark bindings. Unchanged projections restore exact TeX and accessibility
  labels; edited, missing, duplicated or namespace-mismatched projections are
  refused with warnings. Default import is unchanged. General Word equation
  import, native Word edit/save verification and full-file round trips remain open.
- Optional repository example converting a bounded base/AMS TeX subset into
  native DOCX math using MathJax. The recorded diagnostic now converts newly
  edited formulas, exposes unsupported-syntax reasons, and saves each actual
  export for inspection. No parser is added to the library runtime; complete
  TeX conversion and native Word/LibreOffice fidelity remain unverified.
- Recorded native-math export comparison against an independent browser DOCX
  viewer, with explicit missing/misrendered-equation diagnostics. Three-engine
  checks cover editing, stale-preview clearing, source fallback and undo; the
  observed viewer limitations are documented, not counted as Word fidelity.
- Experimental optional DOCX semantic math projection through `resolveMath`:
  validated fractions, roots, scripts, delimiters, matrices, accents and large
  operators emit OMML with original TeX metadata. No TeX parser or runtime
  dependency is added. Word/LibreOffice visual editing, source restoration and
  equation numbering/references remain open; reports remain explicitly lossy.
- Equation-lab browser printing/Save as PDF for current paged snapshots, with
  stale-output protection. Recorded Chromium exports are checked for physical
  page sizes, internal equation destinations and text duplication, and all sample
  pages were independently rendered and visually inspected. Native Word math,
  accessible PDF and full-paper layout fidelity are not claimed.
- Equation-lab paged snapshots with real SVG reference navigation and explicit
  rebuild feedback after edits. Landscape Letter geometry is a demonstration,
  not a reproduction of the source paper or certified PDF/DOCX output.
- Equation lab local JSON/Markdown downloads and validated JSON reopening,
  including fresh-instance reference rebuilding, undoable opening, file bounds,
  loss rejection and collision-free generated equation labels after reopening.
  Portable document JSON only; asset packaging and an `.fjs` reader are not shipped.
- Separate document-aware equation-reference lab with a host-owned MathJax SVG
  adapter, bundled TeX fonts/notices, namespaced reader links, source editing,
  reorder/renumbering and visible unresolved/duplicate-label failures. Optional
  website integration only: no MathJax runtime dependency or new package export.
  Synchronous resource limits, narrow-screen scrolling and glyph fallback are
  explicit; whole-paper, asynchronous and PDF/DOCX parity remain pending.
- Opt-in document-aware math renderer context and post-reconciliation NodeView
  document notifications, without adding a runtime math dependency. Real MathJax
  semantic tests cover forward references, reorder/undo/redo, deleted targets,
  isolated scopes and error recovery. The separate host lab supplies a visual
  adapter and reader; matching export rendering remains pending.
- Two-equation reorder/edit sample in the math renderer lab, with recorded
  source-editing, history and Markdown-export checks and a mobile control gutter.

- Development-only MathJax 4.1.3 reference checks for the original paper's
  numbered equations, suppressed rows, forward/backward references, reordering,
  deleted targets, duplicate labels and manual tags. Source hashes and runtime
  isolation are enforced. This establishes expected semantics, not delivered
  Fountain equation-reference rendering or a new engine dependency.

- Opt-in TeX `tabular` projection into editable cells with l/c/r alignment,
  escaped text and inline math. The real paper's 21 values are checked against
  pinned source. Float placement and rules produce explicit import diagnostics;
  unsupported commands, captions, spans, widths and row-spacing syntax stay
  literal. The public lab includes the table and visible conversion differences.

- Explicit `MarkdownImportOptions.texMathEnvironments` recognition for complete
  equation/align/gather/multline/displaymath source with labels and comments
  retained. Reference and footnote discovery cannot consume those math blocks.
  Both original JOSS paper equations now import through this opt-in dialect;
  unsupported label rendering, TeX tables and full-paper fidelity remain open.

- Public math-renderer capability lab with host-owned KaTeX, local fonts,
  source editing, history, document/export inspection, and visible failures.
  Two attributed, unchanged equation excerpts from the real JOSS reference
  paper expose unsupported labels rather than claiming whole-paper parity.
  KaTeX remains development/demo-only, with runtime bundle isolation checked.

- Development-only `commonmark@0.31.2` oracle for the explicit inert-HTML policy.
  It reproduces all 652 official outputs before checking 72 exact-token,
  rendered-semantic, source, and canonical-round-trip contracts plus 144
  generated block/container/inline variants. Ten deliberately corrupted
  outcomes test guard sensitivity. Runtime source maps must exclude the
  reference parser. Fountain retains its own parser and schema, and the
  default conformance classification remains 563 matching / 72 pending / 17
  intentional; opt-in HTML conversion/loss work is still unfinished.

- Opt-in `MarkdownImportOptions.parseHTMLInline` receives immutable raw-token /
  original-node segments after Fountain's own inline parsing. The isolated
  `ServerHTMLImporter.parseInline` / instance `parseInlineWithReport` methods
  apply HTML scopes without reparsing original Markdown nodes. Protected-slot
  checks reject content consumption, duplication, or reordering; failed or
  declined adapters retain the exact inert interpretation and report through
  `onHTMLInlineFallback`. Local Markdown marks survive on HTML-created atoms.
  The conversion demo exposes a separate default-off option and loss/fallback
  details. This is not full CommonMark HTML conformance or lossless HTML import.

- `MarkdownExportOptions.tableFormat: 'html'` emits safe HTML table fragments
  through Fountain's existing serializer, preserving supported rich cell
  blocks, spans, column widths, and header scope. Newlines are encoded as HTML
  character references so code with blank lines cannot terminate a Markdown
  HTML block. Pipe tables remain the default. A conservative compatibility
  note documents the required HTML-enabled reader and unverified arbitrary
  metadata boundary. Demo Markdown panels expose the choice and export notes
  separately from import diagnostics.

- Opt-in `MarkdownImportOptions.parseHTMLBlock` connects a host-owned,
  synchronous HTML importer to recognized raw HTML blocks without importing a
  DOM or HTML parser into the core. Nested lists, quotes, disclosures, and
  footnotes use the same adapter. Invalid/declined conversions retain literal
  source and report through `onHTMLBlockFallback`. Source snapshots verify
  provenance with the same parsing policy. The headless conversion demo exposes
  this option using the isolated server HTML importer. This is block-only
  projection, not complete CommonMark HTML conformance or lossless conversion.

### Fixed

- Reused custom block views now follow the same immutable block identity as DOM
  reconciliation after moves and deletions. Previously a moved DOM subtree could
  retain another block's live path, targeting the wrong source on later edits.
- Document-context hook errors no longer prevent other views from refreshing or
  leave the mutation observer disconnected.

- The KaTeX adapter now defaults to thrown syntax errors, so unsupported input
  reaches the existing editable-source fallback and error callback. An
  always-denying trust callback also reports rejected trust commands instead
  of returning a red pseudo-render. Caller options cannot enable trust.

- Multiline math source uses textareas in the node view and demo toolbar.
  Inspecting a formula no longer strips line breaks or clears an unchanged
  accessibility description. Display Enter inserts a line; Ctrl/Command+Enter
  finishes editing. Selected-node synchronization preserves focus in native
  controls instead of moving subsequent typing into the document. Live edits
  remain undoable; this does not add whole-document LaTeX import or layout.

- Server HTML reports now identify omitted comments, unmapped inline elements,
  and rejected built-in link/image URLs without copying private source payloads
  into diagnostics. Repeated losses are aggregated. Extension content candidates
  are evaluated lazily, and only the accepted candidate contributes content-loss
  reports, avoiding false warnings from discarded speculative interpretations.
  Both HTML and opt-in Markdown conversion demos expose these specific notes.

- Browser and server HTML import preserve multiple paragraphs, headings,
  lists, quotes, code, media, math, custom blocks, and nested tables within
  table/header cells instead of flattening the entire cell into one paragraph.
  Footer rows are retained, empty cells keep an editable paragraph, and loose
  inline cell content keeps the cell's alignment. This also applies to rich
  clipboard paste and opt-in Markdown HTML-block conversion.
- Standalone NBSP, narrow NBSP, BOM, and other non-collapsible Unicode text
  between HTML blocks no longer disappears as if it were markup indentation.
  Browser/server import only ignores plain HTML whitespace-only inline runs
  between blocks; the same rule covers list items and table cells.

- Server HTML import now reports invalid custom-rule projections instead of
  silently disguising thrown attribute readers, malformed results, missing
  content elements, or schema rejection as ordinary successful conversion.
  The additive `invalid-rule-result` issue identifies the contribution and
  selector, preserves readable fallback, and does not expose thrown payloads.
  Intentional `false` declines remain quiet and still allow later rules.

- Empty supported text marks survive Markdown and browser/server HTML
  interchange. Empty bold, emphasis, code, strike, underline, sub/superscript,
  highlight, nested marks, and formatted empty links no longer turn into
  delimiter characters or disappear. Canonical Markdown reuses the inert
  styled-text envelope; typing into a pasted blank retains its formatting,
  including after undo. Explicit blank-paragraph omission still reports the
  loss, while empty links keep their meaningful destinations.
- Markdown preserves authored empty paragraph blocks by default using a narrow,
  inert `<p data-fountain-empty="text"></p>` dialect marker (`block` for a
  childless paragraph). This includes leading/trailing/consecutive blanks and
  blanks before code in list items. The additive `emptyParagraphs: 'omit'`
  export option reports each omitted paragraph and keeps following blocks
  inside their list. Empty pipe-table cells retain their existing syntax.
  Existing source snapshots still return untouched original source exactly.
  General safe raw-HTML conversion remains separate, unfinished work.
  Childless text blocks also get a view-only hit target; clicking and typing
  fills the selected block without changing its type or attributes or adding
  model content merely by rendering it.
- Nested reference and footnote discovery respects list/quote containers,
  fenced code, and inert HTML. Browser/server HTML import no longer inserts
  a fake paragraph before list-first code, headings, or nested lists; explicit
  blank paragraphs and genuinely empty item caret hosts are retained.
- Markdown now recognizes all seven raw-HTML block boundary types and keeps
  their content as editable literal text rather than interpreting embedded
  headings, lists, reference definitions, or root footnote definitions.
  Canonical export preserves edge whitespace, consecutive hard breaks, and
  literal line-leading block syntax. All 44 official HTML-block fixtures have
  a separate exact Fountain round-trip gate; safe HTML schema projection and
  deeper container integration remain unfinished, not advertised as full
  CommonMark conformance. Empty document/list/quote caret hosts also have
  explicit typing, deletion, and undo browser coverage.
- Unknown inline HTML remains inert literal text without accidentally decoding
  backslash escapes or entities in its attribute source. The remaining 80
  CommonMark cases now have enforced work-group ownership: 72 raw-HTML cases
  and eight empty-document/container policy cases. This classification does
  not claim additional CommonMark matches or enable executable HTML.
- Empty Markdown link labels retain their destination and title instead of
  silently losing the link. Browser and server HTML import preserve safe empty
  anchors, top-level inline formatting, and surrounding text in mixed clipboard
  fragments. The CommonMark baseline now locks 563 matches, with 80 pending and
  nine intentional differences; unsafe or missing anchor destinations do not
  acquire link marks. Text links in the supplied editor stylesheet stay
  underlined despite a host's global anchor reset, with a customizable
  `--fountain-link-color` instead of styling attachment controls or navigation.
- Markdown list content now follows each marker's width and padding, including
  tabs, multi-digit numbering, nested containers, lazy paragraphs, and code.
  Canonical export preserves these structures, distinct adjacent lists, and
  blank code lines. Unclosed fences no longer acquire an extra EOF line.
  The CommonMark oracle preserves meaningful trailing code newlines and now
  locks 561 matching examples (82 pending, nine intentional differences).
  HTML link coalescing also stops at intervening links with other attributes.
- Product-style capabilities now have an explicit end-to-end completion gate
  covering developer integration, author configuration, end-user permissions,
  persistence/submission, failure paths, and paired documentation. Markdown
  import/export additionally preserves lazy blockquote `===` text, accepts safe
  empty reference destinations, rejects unseparated reference titles, and keeps
  one logical mixed-format link continuous in semantic HTML. Seven additional
  official CommonMark examples are regression-locked.
- HTML export now respects Fountain's outer-to-inner mark order, so nested
  emphasis, strong, code, and links remain one continuous semantic range instead
  of being inverted or fragmented across adjacent inline nodes. This promotes 28
  additional official CommonMark cases without changing Fountain's native AST.
- The ten demo pages now distinguish content-author controls, portable stored
  data, and the reader/product rendering instead of presenting those roles as
  one ambiguous "live" surface. The incident widget defaults to a clean product
  card and exposes label, state, severity, and owner only in explicit authoring
  mode; new instances can be inserted from the supplied toolbar.
- Markdown hard breaks now retain active emphasis, strong, and strike marks
  during import, canonical export, and HTML projection. Adjacent marked inline
  runs are emitted as one semantic wrapper instead of fragmenting around the
  break, promoting CommonMark 0.31.2 examples 369, 373, 389, 407-409, 419,
  425-427, and 638-639 into the regression gate.
- The neutral CommonMark oracle now recognizes Fountain's intentionally richer
  captionless block-image figure as the same portable image meaning. This keeps
  the native schemas independent and removes 18 false AST-shape mismatches.
- The public AI streaming demo now preserves leading and trailing whitespace at
  mark boundaries, so accepting a proposal beside bold, italic, or another
  adjacent fragment cannot silently join two words.
- Direct or supplied-toolbar LaTeX source editing now clears a stale custom
  accessibility description and falls back to announcing the new exact
  expression; programmatic callers may still replace source and description
  together.
- Native disclosure toggles now survive an equivalent selection/decorations
  view update that occurs before the browser's asynchronous `toggle` event.
  Selection-only table-of-contents updates also preserve the existing index
  when the active heading is unchanged.
- React's `FountainEditor` now forwards its declared source-aware `paste`
  policy to the DOM view instead of silently dropping that option.
- Word clipboard normalization now keeps numeric ordered-list starts, separates
  adjacent Office list identities instead of merging them, and removes reported
  external comment/annotation attributes from the portable HTML.

- Documents using `StarterKit` now retain a real editable paragraph after a
  terminal table, media item, divider, widget, quote, list, or other non-text
  block. The schema-aware repair is idempotent, history-neutral, configurable
  for nested roots, and safely rebroadcast after collaborative transactions.
  Focusing a table resize handle also keeps its owning cell active, so the next
  merge, split, or header command does not unexpectedly target the trailing
  paragraph.
- Block-style changes now apply to every paragraph/heading in a cross-block
  selection instead of changing only its first block. The supplied quote
  control now wraps the current block range and unwraps an existing quote,
  making the same visible control useful for creation and removal.
- Clipboard insertion now keeps rich HTML ahead of plain-text paste rules,
  commits a rich replacement as one editor action, keeps multi-block HTML
  inside nested containers such as table cells and list items, replaces inline
  atoms with inline content, and turns multiline text pasted over a structural
  selection into real visible blocks instead of embedding collapsed newline
  characters in one paragraph.
- A copied Fountain selection now carries exact schema document JSON alongside
  clean semantic HTML and readable plain text. Compatible Fountain editors keep
  nested blocks, marks, attributes, table spans, media tracks, and custom atoms;
  differently configured editors fall back safely, while unrelated rich and
  text-only editors receive standard usable clipboard content. Single atomic
  blocks are no longer misclassified as empty inline fragments during paste.
- Block handles now highlight the complete active block, show a stronger grabbed
  state for pointer and keyboard interaction, and render the before/after drop
  position as a separate overlay. Space/Enter grab, Arrow movement, and Escape
  release expose the same visual state as pointer dragging.
- Empty paragraphs now render a real caret line, repeated Enter/Backspace
  creates and removes visibly distinct lines without leaving phantom height,
  backward keyboard and pointer selections retain their direction, Enter
  replaces multi-format or multi-paragraph selections with a real block
  boundary, selected atomic blocks can be continued with Enter, adjacent
  inline atoms are deleted without eating surrounding text, blockquotes can be
  unwrapped or exited with ordinary editing keys, and both Ctrl/Cmd+Shift+Z
  and Ctrl+Y perform redo.
- Responsive block images now fall back from a failed `srcset` candidate to
  their ordinary `src` without triggering a NodeView remount loop; Retry
  deliberately restores the responsive candidates.
- Focused controls inside a retained custom NodeView now keep DOM identity and
  focus across model updates and undo/redo; compatible same-path history
  changes may be accepted by the NodeView's own `update` contract.
- Semantic HTML import no longer turns indentation-only whitespace between
  nested blocks into empty paragraphs.
- The ESM React entry now keeps `react-dom/client` external and has package
  import and build-budget gates, preventing an embedded CommonJS runtime from
  breaking ESM import or silently inflating release assets.

### Added

- An isolated DOM-free `fountainjs-editor/docx` entry now imports and exports
  bounded Word OOXML in browsers and server runtimes. It preserves common
  paragraphs, headings, marks, links, nested lists, quotes, code, table spans,
  header rows, A4/Letter geometry, and verified embedded PNG/JPEG/GIF/WebP
  block or inline images with alternatives, dimensions, and captions. Import
  and export enforce media byte/file limits; data images embed directly, while
  application URLs require an explicit host-owned byte resolver and are never
  fetched by Fountain. Oversized ZIP/XML/media input fails closed, and immutable
  fidelity reports cover tracked revisions and unsupported content. The public
  Node conversion demo provides real DOCX download and re-import controls, and
  the recorded human audit exercises the round trip.
- Export verification now includes a recorded side-by-side rendering of the
  same document in Fountain and an independent DOCX viewer, plus a real A4 PDF
  rasterized page by page with Poppler. The visual comparison corrected heading
  scale, paragraph spacing, raster-image alignment, quote treatment, table
  borders, and portable font fallback instead of relying on XML/text equality.
- A DOM-free `fountainjs-editor/ai/generated-media` entry now provides
  inspectable private-by-default requests, bounded byte-backed candidates,
  generation progress, cancellation, provenance, and explicit accept/reject
  decisions. Accepted candidates cross the existing host-owned image/media
  upload boundary before a portable node enters the document; an optional React
  surface provides local previews and distinct generation/upload status without
  bundling a model or storage SDK.
- A DOM-free `fountainjs-editor/ai/conversation` entry now supplies bounded
  multi-turn context, cancellable streaming, inspectable requests, optimistic
  host-store revisions, and reusable prompt-store contracts. The optional
  `FountainAIConversation` React surface exposes persisted turns, live output,
  prompt selection, stopping, and guarded history clearing without bundling a
  model client, database, account, or Fountain cloud.
- `pnpm audit:ui` now records repeatable human-style release journeys across
  the public playground and Go-documentation demo, covering ordinary editing,
  backward selection, quotes, tables, math, Lean source, real clipboard paste,
  outline/integrity/reordering feedback, streamed review, structured agent
  tools, and undo while failing on page or console errors.
- An isolated DOM-free `fountainjs-editor/ai/document-tools` entry now exposes
  bounded schema/path reads plus provider-neutral read, insert, replace, format,
  and structure descriptors. Mutation calls create immutable review proposals,
  validate portable JSON and the active schema, enforce allowlists and resource
  limits, refuse stale documents, and apply only after explicit acceptance as
  one ordinary undoable transaction. ESM/CommonJS package and no-DOM type/source
  gates exercise the actual published boundary.

- Provider-neutral AI adapters may now stream bounded append-only proposal and
  explanation deltas. Partial output remains transient, inspectable, and
  cancellable; it never mutates the document, cannot be accepted before
  completion, and becomes the same stale-checked one-transaction proposal only
  when the stream finishes. The optional React review UI exposes live progress
  and a Stop action, while the public demo uses a deterministic local stream.

- A hardened optional Lean 4 loopback workflow now pairs the browser-side
  `createLeanLoopbackProvider` with a separately launched
  `fountainjs-lean-bridge`. It binds only to loopback, uses exact-origin and
  per-session-secret checks, exposes no arbitrary command/path operation,
  bounds requests/output/time/concurrency, removes temporary source, and has a
  dedicated real-Lean CI proof gate. Source-only Lean remains the default.

- A default-on, framework-neutral general drop cursor now renders an inline
  caret or atomic/block boundary for native drags carrying data.
  It is state/selection-neutral, yields to schema-valid block reordering, is
  forwarded by React and Custom Elements, and can be restyled, replaced, or
  disabled by the host.

- Isolated text-integrity entries now provide DOM-free Unicode/code-point,
  UTF-8, line-ending, normalization, invisible-character, and invalid-surrogate
  inspection; preview-first per-category sanitization with stale-selection
  refusal; bounded view-only invisible markers; eligible literal code/verbatim
  input; and an optional accessible React inspector. No cleanup is automatic,
  and the default React bundle remains unchanged.

- An isolated `fountainjs-editor/table-of-contents` module with DOM-free flat
  and hierarchical heading indexes, stable identity-backed anchors,
  active-section state, framework-neutral navigation, validated configuration,
  view-only heading decorations, and an accessible React Navigator adapter.

- Source-aware external paste normalization for Microsoft Word, Excel, Google
  Docs, MathML, and generic HTML, with configurable list/revision/metadata
  policy, executable-content removal, schema validation, safe fallback, and an
  immutable report describing normalization and loss.

- The supplied toolbar now presents table editing through one contextual,
  labelled menu by default, with explicit selection, row, column, cell, header,
  sizing, merge/split, and whole-table deletion language. Products that prefer
  every table icon can opt into `tableControls: 'expanded'`. Highlight colour
  and removal are available from the Highlight control itself. Image-type file
  attachments render a safe thumbnail beside metadata and a separate download
  action; their editor NodeView also exposes an explicit selection action for
  host-owned edit/delete controls.
- Table insertion now accepts explicit row/column dimensions in the supplied
  toolbar and public demos, while `deleteTable` removes the complete active
  table. Math nodes can be edited directly when selected, external controls can
  inspect them with `getActiveMath`, and `createMathExtension` offers neutral
  `plain`, `tinted`, or `outlined` visual treatments; `plain` is the default.
  The public demos also expose arbitrary highlight colours and label structural
  gap insertion as an insertion point rather than a page break.
- An immutable Markdown source snapshot for raw/visual workflows:
  `parseWithSource` retains exact input, line endings, and inert YAML
  frontmatter; `exportWithSource` returns unchanged source exactly or
  preserves the frontmatter while canonicalizing a visually edited body; and an
  explicit `exact`/`blocks`/`mapped-blocks`/`frontmatter`/`canonical` result
  prevents false source-fidelity claims. Unknown body syntax is deliberately
  not promised after a model edit.
- Conservative top-level Markdown source spans preserve unchanged aligned
  blocks, their whitespace, and their original line endings around a visual
  edit. A `blocks` result makes that stronger outcome explicit; ambiguous
  ownership and reference-owning changes fall back to frontmatter-only or
  canonical output instead of guessing.
- Identity-first structural source mapping retains unchanged block spelling
  through insertion, deletion, and movement while canonicalizing inter-block
  separators. Preserved immutable node identity safely distinguishes equal
  originals; duplicated references and reconstructed ambiguous equals remain
  unmapped. The explicit `mapped-blocks` result distinguishes this from aligned
  preservation.
- An initial versioned CommonMark 0.31.2/GFM 0.29-oriented compatibility corpus,
  plus ATX/Setext headings, indented and variable backtick/tilde code fences,
  variable-delimiter code spans with standard whitespace normalization, safe
  angle-bracket URI/email autolinks, star emphasis, backslash hard breaks, and
  collision-safe code export. Tab-stop code now works inside blockquotes and
  list items, and list items may begin with nested lists or thematic breaks.
  This is documented as a supported subset, not a false claim of complete
  standards conformance.
- Strict semicolon-terminated HTML5 named, decimal, and hexadecimal character
  references now decode everywhere CommonMark permits them, including link
  destinations, titles, visible link text, and fence info strings, but remain
  literal in code. All ASCII punctuation escapes are recognized; escaped
  ampersands remain literal; decoded URLs pass protocol validation; and
  canonical export protects literal entity-shaped text from changing meaning.
- Safe path-relative and query-relative URLs now pass the shared link policy.
  Markdown links additionally handle balanced destination parentheses and
  angle destinations containing `)`, reject unescaped title closers and labels
  beyond CommonMark's 999-character reference bound, and no longer extract
  reference definitions from fenced/indented code or paragraph continuation
  text. Destinations and titles can continue across nonblank definition lines,
  including multiline titles and escaped closing brackets in labels, and
  definitions nested in blockquotes remain global as CommonMark requires.
  Malformed inline destinations can now fall back to a defined shortcut
  reference without consuming their literal suffix, while syntactically valid
  empty destinations keep inline precedence. A real link nested in link text
  suppresses the outer link; link-looking text inside a code span does not.
  Reference labels now use locale-neutral full Unicode 17 case folding rather
  than JavaScript lowercasing, backed by a pinned, reproducible exception table
  generated from the official Unicode Character Database.
  Definition labels may span nonblank physical lines and normalize internal
  whitespace for matching; unescaped nested brackets are rejected instead of
  being mistaken for a definition.
  Explicit empty links now round-trip as links through Markdown, browser HTML,
  server-only HTML, JSON, and DOM rendering. Anchors with no `href` remain
  ordinary content, and empty image/source/action URLs remain invalid.
  Link-label scanning now treats code spans, URI/email autolinks, and valid
  inline HTML tags/comments/declarations as opaque. Brackets inside them cannot
  close an outer label or create a hidden reference link; unknown HTML remains
  inert readable text in the Fountain document.
  Reference identifiers now match normalized source spelling as CommonMark
  requires: case and whitespace fold, but escape and entity spelling remains
  significant until the resolved link's visible label is parsed. Normalization
  collapses only spaces, tabs, and line endings, preserves other Unicode space
  characters, and measures the 999-character bound in Unicode code points.
  Adjacent full and shortcut references follow the specified precedence rather
  than allowing an earlier shortcut to steal a later link label.
  Markdown image descriptions now become plain alt text after parsing nested
  emphasis, links, and images, instead of leaking their source punctuation into
  accessibility metadata.
  Emphasis opening delimiters now use Unicode-aware flanking checks, preventing
  intraword underscores and whitespace-prefixed runs from becoming accidental
  formatting. Double underscores and triple star/underscore runs add strong
  and combined strong-emphasis support; canonical emphasis uses stars so
  adjacent word characters remain round-trip safe.
  Non-ambiguous nested strong/emphasis runs now resolve inside their enclosing
  mark, while links, code spans, autolinks, and inline HTML remain tighter than
  emphasis. When adjacent text-node boundaries cannot be represented safely by
  independent delimiters, canonical export uses Fountain's inert semantic span
  inside the requested inline/reference link form and re-imports it losslessly.
  Ambiguous star and underscore runs now apply CommonMark's rule-of-three and
  overlap precedence, preserving compact nested strong/emphasis forms where the
  inner run has no surrounding whitespace.
  Uneven delimiter runs now consume only the characters needed for the resolved
  mark; unmatched prefix/suffix characters remain literal and canonical export
  can re-import escaped markers immediately beside emphasis.
  Shared delimiter runs now retain parse-order nesting, including repeated
  emphasis and multiple strong levels. Duplicate identical marks use the inert
  semantic-span fallback so canonical export does not collapse a level.
  Indefinite mixed nesting now survives soft line breaks and link labels. A
  non-outermost link stays at its exact mark-stack position in semantic output,
  and generated inline HTML applies the shared safe-URL policy on import.
  GFM strikethrough recognizes exact one- and two-tilde runs, stops at paragraph
  boundaries, and treats code, links, autolinks, and inline HTML as opaque.
  Boundary-safe GFM bare web and email autolinks validate domains and trim only
  the specified path punctuation, unmatched parentheses, entity-looking
  suffixes, and final email periods. Angle autolinks add case-preserving XMPP
  alongside HTTP(S) and `mailto:` while unknown and scriptable schemes remain
  inert under the shared safe-URL policy.
  Physical line endings are retained until inline syntax validation, preventing
  a forbidden newline inside a link destination from becoming a valid space.
  Link-title separation now uses only CommonMark's ASCII whitespace rather than
  incorrectly treating non-breaking spaces as syntax.
  Marks can now belong to any inline node rather than text alone. Linked and
  emphasized image atoms import and export correctly through Markdown,
  browser/server HTML, DOM rendering, JSON, and Yjs; marks on block nodes remain
  invalid.
  Markdown emphasis closing delimiters now obey Unicode-aware CommonMark
  flanking through the end of an inline fragment, and list markers accept only
  ASCII spaces or tabs as syntax instead of consuming non-breaking spaces.
  Thematic breaks accept standard spaces or tabs between three or more matching
  markers, up to three leading spaces, and take precedence over list items.
  ATX headings discard trailing spaces and correctly recognize a hash-only
  optional closing sequence as syntax rather than document text.
  Bullet lists accept `+` markers, and a change of bullet marker or ordered-list
  delimiter starts a distinct adjacent list instead of merging list identity.
  Ordered lists beginning above `1` remain valid at a block boundary but no
  longer interrupt an existing paragraph.
  Setext underlines can terminate a multiline paragraph, producing one heading
  with inline formatting preserved across its soft line breaks.
- A public `fountainjs-editor/core` entry for the platform-neutral document
  engine, logical selection, transactions, commands, history, portable
  extensions, collaboration lifecycle, formats, migrations, stable node IDs,
  and structured attributes; the source graph is import-gated, the package
  declarations compile with `ES2023` and no DOM library, ESM/CommonJS exports
  are smoke-tested, and pure-Node behavior includes collaboration and Yjs with
  no fake DOM. Browser presence rendering remains in the compatible root entry.
- Opt-in top-level `EditorView` virtualization with a renderer-independent
  measured-height/position index, viewport and semantic-selection islands,
  stable structural scroll anchoring, full-model decoration positions,
  deterministic NodeView lifecycle, rich wide-selection copy/cut preparation,
  automatic full-document print rendering, an explicit accessibility/export
  suspension API, React and Web Component forwarding, and 100,000-block
  Chromium/Firefox/WebKit/mobile browser contracts.
- Pure-Node HTML conversion through the isolated
  `fountainjs-editor/html/server` entry: a standards-oriented parser and CSS
  selector engine bundled without jsdom; portable `parseHTML` extension rules;
  retained browser-only `parseDOM` compatibility; full schema validation;
  malformed-input and unsupported-rule reports; URL and attribute safety;
  configurable input/tree/depth/attribute/error bounds; ESM/CommonJS package
  smoke checks; browser/server semantic parity fixtures; and enforced
  10,000-block CPU, growth, memory, and bundle budgets.
- Granular collaborative structured attributes through the new DOM-free
  `fountainjs-editor/structured-attributes` entry and opt-in
  `YjsCollaborationAdapterOptions.structuredAttributes`: bounded immutable JSON
  contracts; typed nested set/delete/array commands; one-step schema-validated
  transactions; stable-ID-addressed nested `Y.Map`/`Y.Array` projection;
  concurrent non-overlapping field and array-insertion convergence; canonical
  flat-JSON repair; local-only undo across both representations; hostile shared
  value and identity failure containment; pure-Node coverage; package exports;
  developer documentation; and working controls in the two-editor public demo.
- First-class portable interactive widgets through isolated
  `fountainjs-editor/widgets`, `fountainjs-editor/widgets/dom`, and
  `fountainjs-editor/react/widgets` entries: immutable definitions; attribute
  and cross-field validation; block/inline/content shapes; protected identity;
  insert/update/remove/selection commands; live-path controllers; transaction
  metadata; one-step history; generic Yjs synchronization; safe bounded HTML
  state; explicit Tab/Enter/Escape focus policy; read-only and accessibility
  state; separate controls/contentDOM ownership; deterministic teardown; plain
  DOM and React renderers; package/API/bundle gates; documentation; unit tests;
  and two package-backed public demos.
- An isolated `fountainjs-editor/node-ids` module with configurable portable
  `nodeId` assignment; injected and deterministic generation; immutable O(1)
  lookup; fail-closed duplicate diagnostics; lookup, update, selection, pure
  normalization, and schema-valid JSON migration APIs; single-pass repair;
  history-neutral position mapping; generic Yjs repair rebroadcast; custom
  block/inline eligibility; package exports and budgets; and Node-only
  10,000-block performance plus legacy-peer convergence coverage.
- An isolated `fountainjs-editor/pages` foundation with DOM-independent
  A4/Letter/custom geometry and legal-fragment flow; manual page-break and rich
  footnote schema intent; one canonical rich header/footer template per
  default/first/odd/even variant; portable current-page/page-count fields;
  integrity diagnostics; atomic commands; explicit
  overflow/constraint results; JSON and semantic HTML interchange; generic
  history/Yjs behavior; an isolated browser measurement adapter for line boxes,
  list items, rowspan-safe table groups, footnotes, and manual breaks; package
  budgets; a coalesced mutation/resize/font/print reflow controller with timed
  snapshots and deterministic teardown; immutable per-page selection of
  canonical furniture, resolved fields, and footnotes; DOM fragment source maps
  with model/structural paths and clip geometry; strict page-placement/source
  projection with separated continuation overhead; an isolated read-only page
  preview/print renderer with repeated furniture, structural continuation,
  footnotes, width validation, ID/transient-editor-state isolation, one
  screen-only accessibility copy, physical print-page rules, and real A4/Letter
  PDF geometry plus page-content extraction checks; and an
  improved keep-with-next rule that reserves a splittable block's required
  opening lines; plus indexed top-level lookup, identity/footnote-safe
  mutation-cycle measurement reuse, and 1,000-/5,000-block browser reflow budgets
  covering repeated middle edits and alternating document-edge edits; plus
  identity-preserving top-level insertion/removal, exact rendered-path and
  cached-source rebasing, and a 5,000-block structural budget that retains every
  unchanged DOM block while limiting insertion/removal to two/one geometry reads;
  plus a guarded editable page-shell controller that retains one unchanged
  contenteditable/model-path tree, supports native cross-page selection and
  IME plus history across whole-block/manual boundaries, restores continuous
  editing for narrow viewports and embedding containers, returns to pages on
  resize without remounting, preserves tracked-change decisions and bidirectional
  Yjs convergence across automatic whole-block boundaries; plus selection-safe,
  accessibility-hidden paragraph continuation gaps at measured line boundaries
  with stable cleanup, exact page-body alignment, responsive fallback, IME,
  history, tracked-change decisions, and bidirectional Yjs coverage; plus
  canonical list-item continuation spacing that preserves ordered starts,
  selection, IME, history, tracked decisions, Yjs convergence, and exact
  page-body alignment without cloned or synthetic list items; plus canonical
  rowspan-safe table-row continuation with reversible non-model spacer rows,
  read-only repeated column-header projections, live header reflow, selection,
  IME, history, tracked decisions, and Yjs convergence without cloning the
  editable table; explicit oversized-row overflow without clipping or model
  splitting; and mapped shared-comment anchors plus top-level movement across
  continued lists and tables. Canonical page templates and footnote definitions
  now remain uniquely editable in ordered rails while sanitized,
  accessibility-hidden page-shell copies resolve fields and update after every
  edit. It still fails closed before cloning unsupported split content; plus an
  honest staged pagination contract; plus a keep-together policy for canonical
  images, audio, disclosures, code blocks, and custom NodeViews. Unsplittable
  content moves intact when it fits and receives explicit, non-clipping page
  overflow when it exceeds the body. Pagination-owned attributes and CSS
  variables no longer cause custom NodeViews to be mistaken for foreign DOM
  mutations, while unrelated mutations still recover from immutable state.
  Complex table measurement now keeps transitive body rowspans together,
  preserves merged-column geometry, and repeats multi-row headers only when
  every header rowspan remains inside the header band; a rowspan leaking into
  body rows disables the unsafe repeated copy. A real-browser fixture keeps the
  canonical merged table editable with history across continuation pages.
  Carets on either DOM side of an injected paragraph page gap now map to the
  same logical text offset; cross-gap ranges and composition from both sides are
  covered in Chromium, Firefox, and WebKit without persisting the widget.
  Mobile Chrome/Safari emulation additionally verifies composition at that
  boundary and selection preservation while responsive fallback removes gaps.
  A physical print-media contract now verifies A4/Letter sheet rectangles,
  stable normalized page names, headers/page numbers, page-local footnotes,
  forced breaks, accessibility isolation, and transient-editor-state removal in
  Chromium, Firefox, and WebKit while retaining Chromium PDF-byte verification.
  `renderDOMPagePreview` now accepts a framework-neutral `renderPlacement` hook
  for custom NodeViews and atomic media; returned host templates are cloned,
  namespaced, made read-only, and stripped of live editor state without moving
  either the template or canonical source DOM. `pages/dom` now also accepts a
  host-owned `blockContinuation` adapter for custom rendered blocks. It strictly
  validates ordered descendant bands, fragment minima, continuation overhead,
  geometry, and source ownership; maps them to neutral immutable flow sources;
  and lets the preview render exact sanitized band ranges without changing the
  model or live NodeView. A custom split remains read-only/print-only and causes
  guarded editable pagination to fall back to continuous mode. Long footnote definitions now
  expose measured line fragments to the neutral layout engine, continue without
  duplicated or dropped content, retain configurable opening/ending minima,
  and render exact sanitized clips in both editable page shells and print
  previews. Inline references outside a text line's vertical center fall back
  to the nearest legal line instead of losing their reservation.
  Footnote display numbers are now derived from first-reference order without
  changing stable JSON IDs, update after structural movement, stay shared by
  repeated references, and round-trip through standard Markdown footnotes and
  semantic HTML noteref/footnote roles. Context-sensitive node DOM output now
  receives document/path context and explicitly opts out of stale DOM reuse.
  Paged previews route repeated cross-page references to the first rendered
  fragment of their shared definition instead of a nonexistent local anchor.
  One-line headings now carry the same keep-with-next intent as measured
  multi-line headings, preventing an ordinary heading from being stranded at
  the bottom of a page while its following block moves to the next sheet.
  Read-only and print pagination now exposes `block-child` fragments and can
  continue a multi-block blockquote at its canonical direct-child boundaries,
  preserving repeated container decoration without cloning or mutating the
  source document. Imported styled semantic HTML is covered across Chromium,
  Firefox, and WebKit, including marks, nested quote/list structure, merged
  tables, math, manual breaks, and Chromium PDF text de-duplication.
  A mixed three-engine print fixture now combines reversed footnote-definition
  order, repeated citations, continued notes, merged tables, page furniture,
  a manual break, and Chromium PDF text de-duplication.
  Broader adversarial/cross-engine print fidelity remains active work rather
  than a claimed capability.
- A DOM-independent versioned document envelope and deterministic sequential
  migration runner, historical bare-JSON compatibility, typed fail-closed
  diagnostics, a published structural JSON Schema, schema-validation hooks,
  isolated ESM/CommonJS exports, package tests, and deployment guidance.
- A written API-stability, deprecation, security-support, release, and rollback
  contract plus a machine-checked package-version/tag/changelog gate and
  reviewed public-declaration snapshot, complete trusted-publisher package-entry
  verification, and intended-file dry-run.
- Versioned extension manifests, deterministic ordered requirements, a safe
  package scaffold command, a framework-neutral checked example, and an
  isolated `fountainjs-editor/testing` conformance entry covering composition,
  document round-trips, command dry-runs/execution, whole-installation doctor diagnostics, packaging,
  compatibility, and author guidance.
- A complete validated text-style suite in `CoreExtension` and `StarterKit`,
  with foreground/background colour, font family, font size, and line height;
  framework-neutral commands and mixed-selection inspection through the
  isolated `fountainjs-editor/text-style` entry; safe HTML and lossless
  Fountain Markdown interchange in browsers and headless Node.js; generic Yjs
  synchronization; a responsive React toolbar panel; documentation, package
  budgets, and desktop/mobile browser contracts.
- An isolated `fountainjs-editor/ruby` module for semantic furigana and other
  pronunciation guides, with marked editable base text, validated readings,
  set/update/unset/toggle commands, accessible and IME-safe replaceable editing
  UI, JSON/HTML/Markdown/text interchange, generic Yjs synchronization, package
  budgets, documentation, and browser contracts.
- An isolated `fountainjs-editor/details` module with semantic, editable native
  details/summary nodes; arbitrary and nested block bodies; public
  insert/wrap/unwrap/open commands; persisted disclosure state; summary/body
  keyboard transitions; JSON, safe HTML, Markdown, and text interchange; generic
  Yjs synchronization; package budgets; documentation; and desktop/mobile
  browser contracts.
- Isolated public MIT named-version entries with replaceable bounded providers,
  manual and debounced automatic checkpoints, optimistic heads and exact
  idempotency, immutable structural/text/format comparison, non-destructive
  preview, permission hooks, backup-first one-transaction restoration,
  tracked-change compatibility, an accessible confirmation-gated React panel,
  package budgets, tests, and production integration/security guidance.
- An isolated, provider-independent tracked-changes engine for text insertion,
  deletion, exact replacement, mark changes, node attributes, atoms, tables,
  and structural edits; portable author/time/reason/comment metadata;
  individual/range/author/filtered batch accept or reject; selection/hover and
  lifecycle events; programmatic proposals; history and Yjs integration;
  accessible full-text React review UI; package/bundle gates; documentation;
  and browser/unit contracts.
- An isolated, provider-independent threaded-comments engine with overlapping
  inline/cross-block, point, block, and document anchors; mapped movement,
  deterministic recovery and orphan reattachment; text or rich-JSON replies,
  editing, reactions, resolution, archival, deletion, immutable events and
  permission hooks; authoritative adapter operations and a shared in-memory
  store; plus an isolated accessible React panel, package gates, tests, public
  demo, and production integration/security guidance.
- A provider-independent collaboration extension plus optional
  `fountainjs-editor/yjs` adapter with conflict-free text/structure,
  deterministic simultaneous-room initialization, relative remote selections,
  accessible presence decorations, local-origin undo/redo, validated remote
  state, host-owned provider/persistence boundaries, package checks, detailed
  integration guidance, and real-browser two-editor coverage.
- Lifecycle-safe collaboration replacement with generation-scoped adapter
  contexts, stale document/provider isolation, one-time retirement, bounded
  Yjs presence publishing, duplicate-listener reconnect tests, and a
  Strict-Mode-safe React editor constructor lifecycle. Multi-editor DOM
  selection ownership now prevents an unfocused remote view from stealing the
  active editor's browser selection.
- Markdown full/collapsed/shortcut reference links and images with titles,
  deterministic deduplicated reference export, recursive quote and loose-list
  parsing, aligned tables with escaped pipes and row normalization, complete
  schema validation, and immutable path-based loss reports for unsupported
  nodes, marks, and attributes.
- Schema-owned `parseDOM` rules for extension-defined block/inline nodes and
  marks, nested `contentElement` parsing, complete imported-tree validation,
  custom-mark export, broader common CSS/link preservation, and hardened
  generic HTML tag/attribute/style serialization with real-browser paste
  coverage.
- Schema-safe `canMoveNode` / `moveNode` commands for same-parent and
  cross-parent nested moves, plus optional framework-neutral drag handles,
  before/after indicators, accessible move buttons, host candidate/label
  policy, React/Web Component passthrough, and desktop/mobile browser coverage.
- A configurable, icon-based React toolbar with stable group/action IDs,
  ordering and visibility controls, label/icon/render overrides, public
  root/group/button/icon primitives, composer passthrough, selection-preserving
  pointer behavior, RTL keyboard navigation, and responsive scrolling.
- Framework-neutral, opt-in bubble and floating menu controllers with named
  instances, safe visibility predicates, reusable selection geometry,
  collision-aware placement, accessible React toolbars, and package-backed
  desktop/mobile demos.
- A framework-neutral slash-command extension with ranked multi-term filtering,
  cancellable async sources, live runtime registrations, atomic rollback,
  eleven schema-aware defaults, an accessible React renderer, and package-backed
  desktop/mobile demo coverage.
- Independent mention, emoji, typography, and character-count extensions; a
  framework-neutral cancellable suggestion controller; accessible React
  suggestion/count UI; an isolated complete RGI emoji-data entry; enforced
  transaction filtering; safe interchange; package-backed desktop/mobile
  demos; and behavioral, packaging, accessibility, and browser contracts.
- A framework-neutral `MediaExtension`, included by `StarterKit`, with typed
  native audio/video and WebVTT tracks, file attachments, provider-gated
  sandboxed embeds, safe HTML/text/Markdown boundaries, mapped observable asset
  uploads, paste/drop events, React controls, a Web Component demo, and unit
  plus cross-browser contracts.
- Production block and inline images with mapped progress/cancel/retry uploads,
  safe replacement, editable captions, alignment, load recovery, accessible
  pointer/touch/keyboard resizing, responsive metadata, expanded interchange,
  framework-neutral commands, and complete React controls.
- Opt-in, editor-local clipboard history with bounded deduplicated slots,
  unchanged native copy/paste behavior, a Mod-Alt-V command, explicit host
  persistence, framework-neutral state/commands, and a searchable React picker
  with full-value expansion, paste, remove, and clear controls.
- Span-aware production tables with geometry repair, merged-cell-safe row and
  column transforms, merge/split, scoped header toggles, full-row/column
  selection, accessible pointer/keyboard resizing, persisted column widths,
  and TSV plus HTML clipboard exchange.
- Live language-aware code blocks with safe token decorations, non-persisted
  line numbers, canonical language aliases, host tokenizer injection, public
  settings commands, React language/line-number UI, and real-browser editing.
- Professional bullet, ordered, and task-list transforms with multi-block
  wrapping, range conversion, mixed nesting, multi-item indent/lift, correct
  ordered starts after splits, boundary joins, React controls, and nested
  HTML/Markdown round trips.
- Starter link behavior with safe normalization and validation hooks, typed
  web/email autolinking, selection/caret link-on-paste, whole-link editing and
  removal, host-owned activation events, and a complete React link popover.
- Opt-in Lean 4 foundation with portable source blocks, Unicode shortcut entry,
  highlighting, zero-provider source-only mode, explicit provider trust
  metadata, and cancellable/stale-safe check, diagnostic, goal, hover, and
  completion contracts, plus mapped transient diagnostics and a safe
  framework-neutral InfoView.
- Opt-in native mathematics extension with inline/display TeX nodes, insertion
  and source-update commands, isolated input/paste rules, accessible source
  fallback, caller-owned DOM rendering, a safe KaTeX adapter, format round
  trips, tests, and a live headless demo.
- Configurable local history depth and grouping delay, adjacent browser
  typing/composition/deletion groups, explicit `closeHistory` boundaries,
  browser history-input support, and focused undo contracts.
- Cross-engine input contracts for alternate IME commit ordering, mobile
  replacement input, rich structured paste, mixed RTL/LTR and nested text, and
  native undoable drag-move of selected top-level blocks.
- Pixel/Chromium and iPhone/WebKit emulation projects covering virtual-keyboard
  input types and public-site mobile overflow alongside the desktop matrix.
- Production NodeView reconciliation with transaction-mapped identity, live path
  accessors, update/recreate and cleanup contracts, model-owned `contentDOM`,
  semantic selection hooks, embedded-control event isolation, mutation recovery,
  reversible decorations, and real-browser coverage.
- An optional `createReactNodeView` adapter with typed component props, attribute
  and deletion helpers, selection state, separate React/model DOM ownership,
  mapped reuse, cleanup tests, and a live custom-node demo.
- A mapped selection hierarchy for text, node, structural-gap, all-document,
  and rectangular table-cell selections, including semantic command behavior,
  undo restoration, native DOM synchronization, pointer interaction, keyboard
  navigation, non-colour visual states, public demos, and cross-browser tests.

- Structural `StepMap` and composable `Mapping` primitives with inversion and
  deletion metadata.
- Automatic transaction-selection mapping through text edits, block changes,
  and mark-created text fragments.
- Public conversion helpers between path-based text points and structural
  document positions.
- Immutable inline, node, and widget decorations supplied by plugins and mapped
  through transactions without entering document JSON.
- DOM rendering for overlapping decorated text and non-editable widgets, with
  widget content excluded from selection offset calculations.
- Public, extension-owned input rules with ordered matching, transaction
  handlers, a text-replacement helper, and immediate Backspace undo.
- Markdown shortcuts rebuilt on the public input-rule API, including optional
  language names in fenced-code triggers.
- Playwright browser contracts for real input events, cross-block selection,
  mapped decorations, input-rule undo, and the public React playground across
  Chromium, Firefox, and WebKit, with CI traces retained on failure.
- Typed command managers with immediate commands, atomic fluent chains,
  short-circuit rollback, one-step history, and non-mutating `can()` checks.
- View-aware focus commands for current, start, and end positions, including
  side-effect-free capability checks and real-browser chained-edit coverage.
- Extension-owned paste rules with transaction/document/text results, repeated-
  match processing, and reusable text, mark, and block-wrapping helpers.
- Atomic multiline plain-text paste, so one clipboard action creates one history
  entry even when it inserts several document blocks.
- Deterministic segmentation for partially overlapping inline decorations,
  verified while mapping alongside node and widget decorations in real browsers.
- Immutable selection bookmarks that map through composed changes and recover
  to valid text cursors when their original ranges or blocks are deleted.
- A release-gated Tiptap parity programme that distinguishes delivered,
  partial, and missing capabilities.

## 0.3.0 — Rebuilt as a modular editor engine

This release replaces the `0.2.x` proof of concept.

### Added

- Immutable JSON document model with schema-owned construction and validation.
- Framework-neutral extension composition for nodes, marks, plugins, commands, formats, and host services.
- DOM API, standards-based Web Component, and isolated React entry point over the same editor store.
- Range-aware transactions, typed editing commands, and working 100-step undo/redo history.
- Selection, replacement, and formatting across inline mark boundaries and multiple document blocks.
- Rich-content commands for images, links, quotes, lists, tasks, tables, nested block splitting, and boundary-aware deletion.
- Text alignment, colour, subscript, superscript, semantic hard breaks, and cross-mark document find/replace.
- Image URL, upload-adapter, inline data, clipboard paste, and drag/drop workflows.
- Rich schema for headings, quotes, ordered/bullet/task lists, code, tables, media, links, highlights, dividers, and hard breaks.
- Markdown and HTML importers plus safe HTML, Markdown, JSON, and text exporters.
- Accessible DOM editor with selection synchronization, keyboard input, paste, and Markdown shortcuts.
- React composer, toolbar, state hooks, outline navigator, and optional AI review panel.
- Provider-neutral `AIController` with inspectable request envelopes, data-minimal defaults, before/after proposals, stale-target protection, accept/reject decisions, cancellation, and undoable acceptance.
- MCP Streamable HTTP client and `MCPAIAdapter` with lifecycle negotiation, sessions, pagination, tool discovery and calls, JSON/SSE responses, errors, and timeouts.
- Live loopback MCP integration coverage for the complete connect/discover/call/apply/close lifecycle.
- Interactive extension NodeViews plus beforeinput, paste, drop, and click plugin hooks.
- Behavioral tests, package smoke checks, CI, npm release automation, and GitHub Pages deployment.
- A dedicated, responsive developer guide plus a detailed repository architecture reference and source tour.
- A gallery of ten dedicated, interactive integration pages spanning React, plain DOM, Web Components, Vue, Svelte, Angular, headless Node.js, and Python/Go/Java JSON boundaries.

### Fixed

- Undo and redo are no longer placeholders.
- DOM edits no longer flatten every supported block into plain paragraphs.
- Selections no longer stop working when they cross paragraphs or formatting boundaries.
- Accept-change text remains visible on hover and keyboard focus.
- Outline entries show complete, wrapping heading labels and retain the full text in hover tooltips.
- Modularity walkthrough cards keep their numbers, titles, and descriptions on consistent rows.
- ESM and CommonJS consumers now receive unambiguous declarations with explicit internal module paths; legacy React subpath typing is included.
- Marks serialize by stable type names instead of class objects.
- HTML output escapes text and rejects unsafe image and link protocols.
- The README installs and imports the actual package name, `fountainjs-editor`.
- Git remote credentials are no longer embedded in the repository URL.

### Repository

- Removed thousands of committed dependency files and generated bundles.
- Removed duplicate completion reports and the unrelated portfolio demo.
- Removed the confusing screenplay positioning; FountainJS is a modular, framework-neutral editor library.
- Consolidated usage, API, formats, AI/MCP, contribution, and security documentation.

### Breaking changes

- React APIs live at `fountainjs-editor/react`; the framework-neutral root does not load React.
- `undo` and `redo` receive an `Editor`, not an `EditorState`.
- Mark transactions are range-aware.
- `MCPIntegration` speaks MCP Streamable HTTP instead of a proprietary `/messages` payload.
- `useFountain` returns an `Editor` rather than `Editor | null`.
- Fountain screenplay nodes and format helpers were removed from the core package.
