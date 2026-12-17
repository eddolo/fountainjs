# FountainJS Book Studio

## Working across a manuscript

**Continuous scroll** in Write shows the sections before and after the active editor. Click text in another section to start typing at that point, including inside a table cell. Drag the mouse in either direction within a neighboring section to select text and edit it immediately. A selection stays within one section. Choose **Edit** to start at the beginning of the section. Each section keeps its own editing history. Turn continuous scrolling off to focus on one section. **Show pages** pairs that section with the print layout.

If an older Word import numbers the cover and Contents as chapters, choose **Fix opening pages in a copy** above the manuscript. This option appears for a recognized opening illustration and Contents heading. The copy keeps the current manuscript text, including your edits, and the original stays open. Check the suggested title against the cover and enter the author in Book details. If you want to start again from the original file, dropping it opens a separate book.

**Book preview** shows a continuous reading view. **Page layout** prepares numbered sheets for printing. Choose **Select manuscript** to select the entire print preview. Then choose **Copy text** or **Copy formatted**. With the keyboard, activate **Select manuscript** with Enter, press Tab once for plain text or twice for formatted text, then press Enter again. It copies the manuscript in reading order as HTML and plain text, omitting running headers and repeated page fragments. If a block cannot be copied with formatting, use **Copy text** for the whole manuscript. The plain text keeps quote markers, list numbering and tab-separated table columns. A figure with distinct alternative text and a caption includes both. To copy across sheets or chapters, start and end in paragraph or heading text. The selection can include complete tables, illustrations, lists, quotes and code blocks. **Copy text** gives you plain text with tab-separated cells and image descriptions. **Copy formatted** sends the selected passage as both rich HTML and plain text, so a compatible destination can retain emphasis and paragraph breaks. A table split across sheets copies once. You can also start or end in table cell text, quoted paragraphs and list items. Copying part of a numbered list keeps the original numbering. Whole rows keep their column positions with unselected cells blank. Repeated print headers are skipped between sheets. A merged cell stops at the last copied row. If it begins above your selection, its columns stay blank. Use Write for selections starting inside other complex blocks. Editing a selection still requires a single section without manual breaks.

If Ctrl+A leaves nothing selected in **Page layout**, use **Select manuscript** above the pages. Some browsers restrict shortcuts inside the print preview. Choosing **Copy text** without a selection leaves your previous clipboard contents unchanged.

**EPUB preview** opens a reflowable ebook with the packaged images and styles. Use **Next file** or the contents menu to navigate. Rebuilt drafts can be previewed before adding an author. Downloads still require an author. For large rebuilt ebooks, Studio runs conversion and final compression in background workers when available. Switch back to Write to stop a running preview. Preparing the manuscript and laying out the reading file still use the browser’s main thread.

When you open a Word book or import a chapter, the percentage measures how much of the file Studio has read locally. **Processing Word document** means the file has been read and Studio is converting its contents. For large imports, **Checking Word blocks** counts the paragraphs, tables and other top-level blocks Studio has validated for editing. **Cancel opening** and **Cancel chapter import** still work during this step.

In the development build, the background Word reader waits for Studio to validate each batch before sending the next. Cancelling discards the unfinished import. Studio groups repeated warnings before transfer. Developers who need every affected location can read the full report from [the DOCX adapter](DOCX.md).

When you return to Studio, **Opening your manuscript** shows progress while Studio checks a large saved draft. Studio checks every section before opening it for editing. If a draft is unreadable, it stays in the Library and Studio tries the next saved manuscript.

In **Page layout**, the preparation percentage counts manuscript blocks. Once Studio measures the text and images, the next bar counts printed sheets. Switch to **Write** at any time to stop layout and continue editing.

On desktop, use the arrow beside either column to collapse it. Both can be folded away at once. Choose **Outline** or **Book settings** at the edge to restore that column at its previous width. Book details apply to the whole manuscript. Section settings follow the section you select.

Drag the outside edge to resize a table within the text column. Drag an inside divider to move space between adjacent columns. Click the grid handle beside the table or use **Select table**, then choose **Center table** under **Table alignment**. This leaves the cell text alignment alone. A full-width table needs a narrower **Table width** before you can see it move. **Compact rows** removes fixed heights and reduces vertical padding throughout the table.

Word processors may round percentage widths. In the glossary example, Book Studio
exported a centered DOCX table at 54.9% of the text area. LibreOffice Writer
24.2.7.2 rendered it at 54% and wrote 54% into the resaved DOCX. Reopening
both files with the Book Studio schema preserved the six cell texts, centering
and the first column's 29.5% share to one decimal place. Microsoft Word
rendering was not checked in this comparison.

To reproduce, run `pnpm exec playwright test tests/browser/book-studio.spec.ts --project=chromium --grep "long manuscript controls"`.
The test output folder contains `terms.png`, `terms.docx`, `terms.epub` and
`published-terms.png`. Open the DOCX in Writer, compare the glossary with
the screenshots and save a separate DOCX copy before reimporting.

Select an illustration and drag its bottom handle to change the height. Choose **Auto height** to restore its proportions at the current width. The formatting toolbar stays at the top as you scroll through a chapter. Use its arrow to hide or show it.

Table and chart controls appear in sections containing a table. Click inside a table to use them. On small screens, scroll inside the expanded toolbar to reach the remaining commands.

On import, a leading illustration followed by a Contents heading and chapters can become the book cover and front matter. Check the outline and Book details after importing. Book preview shows the selected cover separately. Page layout fits the artwork to its own sheet, preserving its proportions. Choose **Interior only** to leave a separate cover out of print.

In a rebuilt EPUB, an uncaptioned opening image selected as the book cover scales to the reader’s width while keeping its proportions. If Studio recognized the manuscript’s own Contents page and turned off the generated print list, **Next file** goes straight from the cover to that page. The ebook’s **Contents** menu still links to the chapters. Printed page numbers in the original text remain as written and may differ from the reader’s page numbers.

[Open Book Studio](https://eddolo.github.io/fountainjs/book-studio.html) from the website's primary navigation. The first visit opens a blank manuscript. Return to the same address in the same browser profile to resume it.

In **Write**, use **Show title as heading** to decide whether a section label
also appears above the text. Clearing it keeps the label in the outline and
leaves the table of contents settings alone. For example, a dedication can
stay easy to find while the printed page starts with the dedication itself.
When the heading is part of the manuscript, edit it directly instead.

Book Studio keeps imported EPUB navigation labels separate from the visible
text. To add a heading to an imported reading file, select the checkbox and
use **Export EPUB**. Original-layout export preserves the source heading
structure and flags this change. Save the project file to keep the checkbox
editable. Reopening a published heading can turn it into regular manuscript text.

Choose **Quick guide** in the top bar to jump to book details, the Library, page layout or publishing tools. Press **Escape** to close it. **Saved locally** means the draft lives in the current browser profile. Download a project file before clearing site data or changing devices.

For large manuscripts, Book Studio saves in the background and updates the word count in batches. If the browser blocks worker startup, Studio saves in the main window instead. Both paths check for edits from another tab before writing. Wait for **Saved locally** before closing the tab.

In **Write**, the count beside the section label shows words in the current section and the whole book. Select a passage to see its word count alongside both totals. The totals update after a short typing pause. It includes body text from chapters, front matter and back matter, including headings in the body. Separate section titles, book details and generated contents are excluded. Bookmarks, formatting and inline text direction changes keep words together. A hard line break separates words. Word boundaries use the section or book language where the browser supports it, so totals can vary between browsers and publishing tools.

Select the word count to open **Manuscript statistics**. Compare chapter lengths, see separate front and back matter subtotals, or check character limits with and without whitespace. Select a passage first to include it in the report. Ctrl+A or Command+A in the editor counts the current section body. In a table, use Alt+Shift and an arrow key to extend the selection. Only selected cells count, including each merged cell once. Modern browsers count a combined accent or joined emoji as one character. Browsers without Unicode segmentation count code points instead. Choose a section title to start editing there, or press **Escape** to return to the count.

To check imported text, select a phrase in **Write** and choose **Inspect text**. You can select across adjacent bold, italic, linked and plain text in either direction. Inspect each side of a hard break, embedded object or paragraph boundary separately. **Show invisibles** marks spaces, line breaks and hidden characters in the current section. **Back to writing** or **Escape** returns to the manuscript. The markers do not become part of your book.

To remove an accidental zero-width space, choose **Remove zero-width spaces (U+200B)** and select **Preview cleanup**. This leaves emoji joiners, non-joiners, Mongolian vowel separators and byte order marks intact. Each has a separate checkbox when present. A checked option affects every occurrence of that character in the selection. To remove just one occurrence, use **Find in book** with **Hidden characters** and review individual matches.

Review both versions, expanding **Unicode code points** if they look alike. **Apply reviewed cleanup** changes only the selected text. **Undo** restores the whole selection in one step. If a cleanup would combine characters across a formatting boundary, Studio asks you to narrow the selection or change the cleanup choices. Joining characters and direction controls may be intentional in multilingual writing, so leave them in place when unsure. [How text inspection works](TEXT_INTEGRITY.md#preview-first-selection-cleanup)

After editing body text, choose **Write** to return from preview or page layout and continue typing at the same caret.

In **Write**, choose **Last edit** to return to the last text edit in this draft, including a blank paragraph you started with Enter. Restoring a deleted chapter also restores its last editing position unless you made a newer text edit elsewhere. A fresh browser tab opens the last edited chapter without taking keyboard focus. Reloading a tab keeps the chapter you were viewing. The position is saved locally with the manuscript and stays out of project files and exports. Splitting a chapter or merging it with the previous one moves the saved position with the passage. **Replace in book** also adjusts the position for the changes you accept. If it was inside replaced words, **Last edit** takes you to the end of the replacement. **Undo replacements** restores the earlier position unless you have since edited another chapter. Undoing the operation restores the original position unless you have since edited another chapter. Removing the chapter or replacing its text without a matching position clears the shortcut.

1. Enter the book title, author and language under **Book details**. These supply the title page and EPUB metadata. For imported Word books, check that the document creator is the intended author. If the description is “generated by python-docx”, Studio flags it when you export a rebuilt EPUB, Kindle package or Word document. Choose **Review description** to edit it and export again, or **Download with these changes** to retain the credit.
2. Type a section title and write in the FountainJS editor. Use **Add chapter** or **Add** beside **Front matter** or **Back matter** for additional sections. On a phone, open **Manuscript outline** to switch sections or add front or back matter. On a larger screen the outline scrolls independently. In the section title or manuscript, press **Alt+Shift+O** to focus the current section in the outline. Press **Escape** to return without changing sections. With a section button focused, use Up and Down to browse sections or Home and End to reach the first and last. In **Write**, press Enter or Space to resume at the section’s caret. Adding a section by keyboard selects its suggested title for renaming. **Move up** and **Move down** change the reading order within each group.
3. Open **Page layout** to see complete sheets, including blank space, margins, and chapter and manual page breaks. Use the outline to jump to a section. Choose A4, A5, Letter, 6 × 9 in, or **Custom…**. **Fit page** shows a whole sheet, and **Fit width** makes the text larger. **Print / Save PDF** prints those sheets at the selected size. In the browser print dialog, select the same paper size if prompted and turn off browser headers and footers.
4. Download a reflowable EPUB or a Word document. Where the adapter reports conversion changes, review them before downloading. Check the finished EPUB in [Kindle Previewer](https://kdp.amazon.com/en_US/help/topic/G202131170) before submitting it to KDP. Amazon performs its own conversion and acceptance checks.

For mixed-language books, Studio checks the first strongly directional character in each generated title, byline and contents label. A title beginning with a year followed by Arabic text reads right to left. An explicit section direction takes precedence for its chapter heading and list entry. Set the direction of your manuscript text separately. **EPUB page direction** controls page turns.

To rename the generated table of contents, enter a **Contents heading** in **Book details**. Leave it blank to use **Contents**. The heading appears in Book preview, page layout, EPUB and Word. Changing it leaves the chapter titles and links alone. With a custom heading, the generated EPUB contents link to the title page using the book name. Studio reserves room for list numbers on the right when entries read right to left. When reopening a Studio export, Studio restores the heading if it can still identify the generated list. Imported custom lists use their own title.

For an appendix, acknowledgments or an author biography, choose **+** beside **Back matter**, then replace the suggested title. These sections stay after all numbered chapters, even when you add chapters later. Drag to reorder within the group. For a generated contents list, clear **Section settings → Table of contents → Include in contents** to leave a page out of the list while keeping it in the book.

If an import turned your preface or appendix into a chapter, select it and open **Section settings → Move to another group**. Choose **Move to front matter** or **Move to back matter**. The section keeps its links and text undo history. Use **Undo group change** before switching sections or editing the manuscript to restore the previous position and contents settings. Keep at least one chapter.

Only chapters can list subheadings in generated contents, and chapters always appear there. The controls warn when moving a section will change these settings. For an imported EPUB, choose **Export EPUB** to include the new grouping. Original-layout export requires the original grouping.

Save a project file for editing in this version of Studio. Earlier builds that only recognize chapters and front matter cannot open projects containing back matter. Standard EPUB export marks the start of back matter in the navigation landmarks. Studio recognizes its own exported groups when reopening a matching generated EPUB or a Word document with intact generated contents and section bookmarks.

In **Book details**, use **EPUB publisher** and **EPUB rights notice** for publication metadata. You can add several entries and keep line breaks inside a notice. Clear a field to omit it. Both EPUB exports include the entries in order. Original-layout export stops if deleting a field could detach linked information. Older projects recover missing fields from their retained EPUB when available. These fields alone do not change the visible manuscript.

To include a visible page in EPUB, Word and print, enter a rights notice and choose **Add copyright page**. Studio copies the notices and publishers into editable front matter before the other sections, keeping the title page first. It leaves the page out of the generated contents list unless you select **Include in contents**. An existing front matter section named “Copyright” opens for editing instead. Changes to the page and the EPUB metadata are independent. Use **Export EPUB** to include a newly added section in an imported book.

For a shared byline, enter the first name in **Author** and each remaining name on its own line in **Additional authors**. Commas inside a name stay intact. Generated title pages and Word exports use one combined byline. **Export EPUB** writes a separate creator for each name in order. Existing illustrated title pages remain editable separately.

After reopening an EPUB or Kindle ZIP with a simple title and byline, edit **Book title**, **Author** and **Additional authors**, then choose **Update title page** to copy those details onto the page. Studio preserves the heading bookmark and text formatting. **Undo title page update** restores the printed text and keeps your revised metadata. Studio does not split the printed byline into author records because a comma may be part of a name. Edit custom or linked title pages directly.

For a book with a retained EPUB, **Export EPUB** also carries over separate contributor credits such as translators and illustrators. It reads EPUB 2 role and sorting attributes and EPUB 3 `role` and `file-as` refinements, including MARC relator codes. Use **Book details → EPUB contributors** to add, remove or edit names, roles and sort names separately from the author byline. **Save credits** keeps changes in the project, including an intentionally empty list. **Cancel** or Escape discards unsaved edits. To return to the imported list, choose **Restore original credits** and then **Save credits**. Both EPUB export options support edited credits.

**Export EPUB with original layout** rewrites standard contributor entries in the package metadata and checks the credits on reopening. If credits are the only edit, chapter files and images remain byte-for-byte unchanged. EPUB 2 supports one role code and one sort name per contributor. If a credit has extra linked information such as an alternate script, original-layout export stops to avoid losing it. Restore the source credits to keep that information, or use **Export EPUB** to rebuild with the supported details. The rebuilt export assigns fresh IDs and does not reproduce custom metadata schemes.

Unchanged names in the same order keep their credits by position. If the list changes, credits follow unique matching names. Renaming an author or changing a list with duplicate names can leave a role or sorting name without a clear match. Review the warning before accepting an export that omits those details.

When opening an EPUB, Studio lists its creator entries in package order. Older projects can recover missing names from their retained source EPUB. **Export EPUB with original layout** can add, remove and reorder uniquely named authors. When you move a name, its original entry moves with it, including the ID, role and sort name. Removing an author also removes their standard role and sort entries. To correct spelling, keep the same order and number of authors so Studio can update the name in place.

If you need to correct a credited name and change the list, export the correction first and reopen that EPUB before rearranging the byline. Studio stops when it cannot match names safely, including ambiguous duplicates, a conflicting explicit display order or custom metadata on a removed author. You can also choose **Export EPUB** and review the warnings about unmatched credits.

If a required detail is missing, Book Studio opens **Book details** and focuses the first field to correct. If a section has no title, it opens that section in **Write** and selects its title field or imported heading. Correct the highlighted content, then export again. Original-layout EPUB exports also flag leading or trailing spaces in changed metadata so you can decide what to remove.

**Export Word document** stops if the manuscript contains a character that
Word XML cannot store. Stay on the export button and Studio selects the
character in the affected book detail or passage, even in another chapter.
Correct it and export again.

**Word, EPUB and Kindle EPUB** check alternative text, image titles and plain
captions. If a field contains an invalid XML character, Studio pauses export
and selects the affected picture. In **EPUB preview**, choose **Find image**
to open that picture in Write. A Kindle export that skips a duplicate cover
checks the pictures included in that edition. Choose **Remove U+…** to delete
only the identified character, or **Edit selected image** to rewrite the field.
**Undo** restores the character. If you move away, choose **Find image** to
return to the same occurrence. Export never edits the draft automatically.

If the title, author or description contains a character that XML cannot represent, EPUB export selects it in **Book details** and shows its Unicode code point. Replace or delete it and export again. Studio checks the final package metadata and navigation file against its 1 MiB per-file limit after adding your details and contents labels.

**Review these export changes** names the file awaiting confirmation. When exporting with the keyboard, focus moves to the review heading if you are still on the export button. Press **Tab** to reach the review actions or **Escape** within the review to cancel. Cancelling or confirming the download returns focus to the export button. When Word or EPUB reports a change at a known manuscript location, choose **View section** to inspect the affected text. A repeated warning lists each affected section once. For unresolved EPUB or Word text links with a known location, choose **Find link** to place the caret in the linked phrase. In **Book preview**, a dotted underline marks a missing internal destination. Choose **Check links and images** to locate it in the manuscript. Use **Add or edit link** to correct its destination or **Remove link** to keep the words without a link. This checks whether the address can be included in the EPUB. It does not contact websites to check availability. For an illustration that would export as text in Word or EPUB, choose **Find image**. Open **Edit selected image** if the image panel is closed, confirm the alternative text and choose **Replace file** to embed a local image. Each occurrence is separate, even when several images share a URL. Changes without a known section remain book-wide. Editing the manuscript clears the prepared download. Export again after making corrections, or choose **Cancel export** to discard the pending file.

If a section title or a generated **Contents label** contains a character EPUB cannot store, export pauses. Stay on the export button and Book Studio will open the affected section and select that character. If the title comes from a formatted heading, correct it directly in the manuscript. For a custom label, the **Table of contents** panel opens automatically. Hidden labels remain in the project and are excluded from the check. Export again after each correction.

Before rebuilding an EPUB or exporting Word, Studio checks the book title, author names, section titles and any custom labels or heading for the generated contents. If a field contains only spaces and invisible formatting characters, enter visible text or clear the optional override. Blank lines between authors are fine. **Check links and images** also flags chapters whose only text consists of these characters. These checks leave the draft untouched and keep joiners and direction marks inside names and other visible text.

When editing an imported EPUB, **Edit contents labels** checks the heading and nested entries for invisible-only text. Original-layout export checks changed names, titles and navigation labels. It can preserve an unchanged source label and an absent author. Rebuilding the book requires visible labels and an author name.

If EPUB export warns about a replacement symbol, choose **Find character** to select the first unsupported character in that section. Type a replacement or delete the selection, then export again. A label such as **U+0000** identifies a character that can be invisible on screen. Accepting the download leaves the draft unchanged.

If an edit cannot be placed safely in the original XHTML, **View section** opens the affected chapter in Write. When several chapters share the same file and Studio cannot identify the chapter, it leaves the message at book level. For a repeated divider between block quotes, Studio compares the neighboring quotations, including their paragraph breaks. If the surrounding passages repeat too, the correction can still be ambiguous. Your draft keeps the edit. Choose **Export EPUB** to rebuild the book with your changes, including added or removed chapters.

**Export EPUB with original layout** stops if the manuscript contains a character that XHTML cannot store. Book Studio names the section and character. If you stay on the export button, it opens the section and selects the character for you. Correct it and export again. You can still preview the imported edition unchanged.

In **Write**, choose **Show pages** to keep that print preview open while editing. The preview refreshes after a pause in typing and keeps the last sheets on screen while it updates. On narrow screens it appears below the editor. Printing is available when the preview reflects the current draft.

If a linked illustration fails to load, the page preview shows its alternative text and reports how many images are missing. Choose **Retry missing images** once the source is reachable. Printing becomes available again after the preview has rebuilt the pages.

**Print / Save PDF** opens **Review before printing** if an illustration failed to load, a manuscript reference points to a missing or duplicated bookmark or an imported contents link lost its destination. For a broken manuscript reference, choose **Find link** and use **Link to chapter** to select the intended destination. Review the image descriptions and affected labels. For an illustration in the manuscript, choose **Find image** to select that occurrence in **Write**, even if several copies have the same description. Use **Edit selected image** and **Replace file**, then check **Page layout** again. Choose **Retry missing images**, **Repair contents links**, or **Cancel**. **Print anyway** continues with the text replacements and omitted links shown in the page preview. Use Studio’s print button for this check. The browser’s own Print command bypasses it.

In **Page layout**, click a contents label or its page number to jump to the passage. The full row also works in PDFs saved from Chromium. Press Tab after **Edit selection** to enter the preview. Some browsers stop on the frame first. When a contents link receives focus, the text reflows to fit the window. Press Enter to jump to its chapter. Tab out of the reading view to return to the printed sheets. In **Book preview**, activating a generated contents link moves keyboard focus to the section.

In **Page layout** or **Show pages**, highlight a phrase and choose **Edit selection** to keep it selected in **Write**. You can replace the phrase or apply formatting directly. Select part of a heading, a single paragraph, or several consecutive body paragraphs in one section. You can cross automatic page turns. Start and end the selection inside visible text when a paragraph spans several sheets. Studio skips repeated preview text, running headers and page numbers. For selections spanning paragraphs, use ordinary text paragraphs outside lists, quotes and tables, with no inline objects or bookmarks. Bold and italic changes can fall inside the selection. If the range crosses a break, bookmark or embedded object, Studio leaves the preview open.

In **Page layout** or **Show pages**, highlight a passage or choose **Select manuscript** for all the sheets in the current print preview, then choose **Copy text**. The selection can cross chapters and manual page breaks. Choose **Copy formatted** to retain formatting for a passage. Both buttons need permission to write to the clipboard. In Chromium and Firefox the usual copy shortcut also supplies formatted HTML across sheets. Some WebKit versions suppress copy handlers inside the print preview. When the warning appears, use the buttons because the keyboard shortcut can include clipped or repeated text. If the browser denies formatted copy, use **Copy text** or copy from **Write**.

Choose **Edit paragraph** to move to the start of the selected paragraph or heading. With no selection, this opens the first visible editable paragraph or heading. You can also select paragraphs inside quotes, list items and table cells. Selecting a generated heading, contents entry or running text leaves the preview open so you can choose a manuscript paragraph instead. Wait for the preview to refresh after typing.

Select a chapter in the table of contents inside **Page layout** to jump to that chapter's first page. The contents list shows destination page numbers in Page layout and **Print / Save PDF**. These follow your print numbering and update when the layout changes. By default they count from the first sheet, including any cover. EPUB and Word keep their own navigation links.

Choose **Custom…** under **Paper size** to set the width, height, and all four margins in millimetres or inches. **Custom paper settings** lets you edit a saved size. If you apply invalid measurements, Studio highlights the affected fields and focuses one for correction. When margins leave no room for text, the last measurement you changed gets focus if it contributes to the problem. Studio remembers those settings even when you switch to a preset. The custom size applies to the page preview, PDF and Word. A reflowable EPUB uses the reader's screen and text settings.

Turn on **Mirror margins for facing pages** in the custom settings to enter an **Inside margin** for binding and an **Outside margin**. The inside margin is on the left of the first sheet and on the right of the second. The preview, PDF, and Word export carry that page setup. Print services specify their own margin requirements. [KDP trim and margins guide](https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6)

**Export Word document** uses the paper setup selected in **Page layout**. Standard sizes use 22 mm margins. When you open a Word file as its own manuscript, **Original Word paper** keeps the source dimensions, orientation, and margins if the file has one section with explicit nonnegative margins and no gutter. Choose a standard size at any time and switch back to **Original Word paper** to restore the source setup. The choice and the original setup travel with the saved `.fbook`. Chapter starts and manual page breaks carry over. Word and LibreOffice paginate the editable content using their own font metrics.

For manuscript paragraphs and headings, including those in lists, quotations
and table cells, Studio requests Georgia and rounds the preview size to
Word's nearest half point. An explicit paragraph font or inline font takes
precedence. If the requested font is unavailable, the reader may substitute
another font and wrap lines differently.

For adjacent paragraphs and headings, Studio combines an EPUB's inner
padding with the facing space on the next paragraph. Word stores the total
once as space before the second paragraph. Ordinary paragraph margins and
explicit page breaks keep their separate settings.

When all text and line breaks in a paragraph share one line height,
Studio converts unitless, percentage and em values to Word line spacing
multiples and pixel lengths to exact points. Explicit paragraph spacing
takes precedence. Review mixed values or root-relative sizes in the export
warnings. Page breaks can still differ between reading applications.

Image captions use 11-point Georgia in Word to match the page preview.
Explicit caption fonts and sizes take precedence, including formatting on
individual words.

Studio exports table header text in bold unless the paragraph specifies
its own emphasis. The first paragraph after a table gets 16 points of
space above it unless it starts a new page or has its own **Space before**
setting. Headers without a fill stay unshaded. Explicit cell colors carry
over to the Word file.

Rebuilt EPUBs leave out Word running headers and footers, including logos in those areas. If a logo belongs in the ebook, put it in the chapter body or title page. Studio keeps the running templates in the saved project for printing and Word export.

For a top-level automatic table of plain or formatted text paragraphs,
Studio measures column proportions at the selected paper's text width
and writes them to the Word grid. This leaves the saved manuscript unchanged.
Explicit widths take precedence. For merged cells, Studio uses all rows to
locate column boundaries. If a merge hides a boundary in every row, Studio
keeps the regular DOCX grid. Studio sizes embedded raster figures and inline
images to their page layout dimensions inside table cells. If the manuscript
doesn't specify a layout for a measured table containing pictures, Studio
uses a fixed grid with proportional columns in Word so the pictures fit
when you reopen it in a narrower editor.

When a fixed grid exceeds the printable width, Studio scales its columns
together in the Word copy and reports the change before download. This
requires a complete grid without an indent and either an inferred width
or a physical width wider than the text area. If fitting would make a column
narrower than 40 pixels, Studio warns you and keeps the original grid.
The project keeps the original image and column sizing rules.

For automatic column measurement, the following exceptions apply.
Tables with external images, responsive image sources (srcset), other media,
fixed layouts, custom table placement or width, and columns outside the supported 40–2,000 px
range use the regular DOCX conversion. Word can still adjust an automatic
grid to fit the available space and fonts.

When Studio recognizes its title and contents pages in a reopened Word book, it reads the publishing title, creator and description from the standard Word properties file. The printed page stays intact. If those names differ, review the import notice and **Book details** before publishing. Missing names fall back to the printed page. Unreadable or ambiguous properties leave the manuscript available with a warning. Adding a Word chapter to an existing book leaves its publishing details alone.

After changing **Book title** or **Author**, choose **Update title page** in Book details to copy both values to a recognized Word title page. Studio keeps the formatting and updates simple running headers that exactly match the old title or byline. **Undo title page update** restores the previous page and headers while keeping your new book details. If you edited the page itself, choose **Use title page for book details** to update Word and EPUB metadata and matching running headers. **Undo book details update** keeps your manuscript edits. If you leave the two versions different, exports use Book details for metadata and the manuscript for the visible title page. Custom layouts and linked text require manual editing.

Supported Word running headers and footers appear in **Page layout** and **Print / Save PDF**, including distinct first and even pages and automatic page counts. Studio counts the manuscript sheets it generates, including the title and contents pages. Word exports keep editable running text and let Word recalculate the page fields. The scrolling **Book preview** shows the reading text without running headers and footers.

Choose **Page layout → Running headers** to centre the author or book title above the text. Choose each side separately, or leave either side blank. The first sheet stays clear unless you enable **Show header on the first sheet**. Changes to **Book details** update these headers in the project, print preview, PDF and future Word exports. Word receives the current text. Imported headers take precedence. Reflowable EPUBs omit these print settings.

Use **Page layout → Page numbers** to add a number or **Page X of Y** to the footer. **Outside edge** puts the number on the right of odd sheets and on the left of even sheets. You can hide the number on the first sheet while keeping it in the count. The settings travel with the project, and imported page-number fields take precedence over generated numbers.

When you open a Word manuscript exported by Studio, Studio checks the contents links against the opening bookmarks for each section. Matching books recover the title page, byline, separate cover, front matter, custom contents labels and omitted entries. Simple number and **Page X of Y** footers become editable page-number settings. Word files created before section roles were recorded may reopen with front matter grouped as chapters. If you add prose to the contents in Word, Studio keeps it as manuscript text. Check for a second contents page before publishing.

For separate front matter numbering, choose **Page numbers → Add automatic page numbers → Number format → i, ii, iii then 1, 2, 3**. In the page preview and PDF, the first sheet counts as i even when its number is hidden. The first chapter starts at 1. For example, a title page, contents and preface occupy i through iii, so the contents link for page 1 takes you to the fourth sheet. Outside-edge alignment and mirrored margins still follow the physical sheets. Word export starts a new section at the first chapter and uses editable page fields. Keep your original project file. Studio can reopen its two-section Word export when the paper and header/footer references still match, the restart lands on a chapter heading and the footer contains simple page numbers. A linked contents list that matches every heading in order is rebuilt. Check **Import notes** for custom contents or differing section layouts. Imported headers retain their Word text and do not follow later changes to Book details.

Two test books edited and saved in LibreOffice Writer 24.2.7.2 reopened with the edited chapter text, original page counts and matching footer numbers. One used **Page X of Y** and the other switched from Roman to decimal numbering. Font and spacing differences can still change line and page breaks in other books.

If your manuscript already has a table of contents, open **Page layout** and clear **Add generated contents to print and PDF**. The page preview repaginates without the extra list. Studio saves this choice in the project. Your own contents remain in the manuscript, including any page numbers you typed, so check those numbers after changing the layout. EPUB navigation and Word export are unchanged.

In **Page layout**, expand **Review typed page numbers** to compare entries such as “Departure - pg.10”, “Departure — page 10” or “Departure p. 10” with the printed page labels. Put the reference at the end of a line, before any synopsis. Studio matches section titles, ignoring case, extra spaces and leading section numbers such as “1.”. When numbered chapter headings skip a complete sequence of numbered paragraphs, Studio labels those matches **Possible chapter start** and suggests the page containing each paragraph. Check them before applying corrections. Select these titles in **Link titles to chapters** to bookmark the paragraphs directly. This keeps the section structure intact. **Undo title links** removes both the new links and their bookmarks. A missing or repeated unlinked title shows **No unique match**. When a chapter is renamed, Studio checks the destination of an existing link before suggesting a new page. If the title points elsewhere, choose **Review link** to select it in Write. External links and separately linked page references also stay out of batch corrections. Choose **Edit** to select the number in Write, type the correction, then return to Page layout to check the new pagination. For multiple corrections, tick individual entries or choose **Select all corrections**, then **Update selected numbers**. This edits the manuscript, including the text that goes into other exports. Studio skips ambiguous destinations and numbers split across different formatting runs. Check the recalculated layout again in case a line wrapped differently. After applying or undoing number or title link changes, keyboard focus returns to **Review typed page numbers** when the pages are ready. Press Enter to reopen it. **Undo page number updates** restores the batch during this session while the affected sections remain unchanged and before another batch replaces it.

To make your own list clickable, expand **Review typed page numbers**, choose **Link titles to chapters**, select entries and choose **Link selected titles**. Studio links each selected title to the matching section opening or numbered paragraph. It skips existing links, ambiguous titles and links back to the current section opening. **Undo title links** reverses the latest batch. Use **Export EPUB** for the linked edition. The links work in reflowable EPUBs, where device page numbers can differ from the printed copy.

For a digital edition, choose **Publish manuscript → Hide print numbers after linked titles in ebooks**. In **EPUB preview**, choose **Rebuilt EPUB** or **Kindle EPUB** and check the number of hidden references. Studio omits the trailing page reference when the line starts with a linked title matching its destination section or a possible chapter start bookmarked through title review. For paragraph destinations, Studio checks that the numbered sequence still matches. After reopening an EPUB, Studio recognizes unique bookmarks at section openings and at the start of paragraphs that still fill a gap in chapter numbering. Unlinked titles, unrelated interior bookmarks, ordinary prose citations and unsupported formatting stay visible. The choice is saved in the project. Write, Page layout, PDF, Word and the original-layout EPUB keep the printed numbers.

For a paperback with a separately uploaded cover, set **Page layout → Print contents → Paperback interior (no bleed)**. The page preview, PDF and Word export begin with the interior title page and retain its artwork. The setting travels with the project. **Book preview** and EPUB still include the ebook cover. Studio checks the no-bleed margins against its projected page count, rounded up to an even number for KDP. Check the final PDF’s page count and confirm that your chosen trim size, ink and paper meet KDP’s submission requirements. [KDP paperback submission guidelines](https://kdp.amazon.com/en_US/help/topic/G201857950)

Place the cursor in a paragraph or heading, or select several, then choose **Paragraph spacing and indents** in the writing toolbar. Set space before and after in points. For line height, use **Normal**, a multiplier such as `1.5`, or a fixed height such as `18 pt`. Blank fields keep the current values. One undo reverses the whole operation.

On a fresh EPUB import, **Write** and **Page layout** distinguish supported top and bottom padding from margins. Two neighbouring paragraphs with 12 points of padding each leave 24 points between their lines. Two adjacent 12-point margins can collapse to 12 points. Older saved projects retain their numeric spacing. To see the distinction in an older manuscript, open the original EPUB as a separate project and keep the edited project as a backup.

In **Page layout** and Word export, empty paragraphs and headings after a manual page break keep their spacing without triggering another automatic break before the next chapter. Explicit breaks stay in the manuscript, including consecutive breaks. If an imported EPUB places two chapter headings directly together in the same reading file, Studio keeps them on the same page when space allows. They remain separate outline entries. Moving them apart or adding body text between them restores normal chapter breaks.

For rebuilt and one-cover Kindle EPUBs, Studio keeps adjacent imported headings in one reading file when each has a unique opening link in the authored contents, their language and direction agree, and the second heading has no explicit page break. Each contents link still opens its own heading. A reader can still wrap them across pages depending on font size and screen space. Studio records the grouping in the navigation file to restore separate editable sections on reopening. Other conversion tools may remove that information.

Under **Page breaks**, choose **Keep with next paragraph** to keep a caption or heading beside the beginning of the next paragraph. Choose **Keep lines together** to move a short passage, such as a verse, to the next page when it cannot fit in the remaining space. Headings default to keeping the next paragraph with them in page layout. A dash in a checkbox means the selection has mixed settings. Leave it untouched to preserve the differences. Use **Show pages** to check the result. Manual page breaks take precedence, and passages taller than a page can still split. EPUB readers may choose their own break positions.

For a bilingual passage, open **Paragraph spacing and indents** and set **Paragraph direction** to **Left to right**, **Right to left** or **Automatic**. Choose **Inherit from surrounding text** to remove the override. A selection with different directions starts on **Mixed** so you can change spacing without changing direction. Both EPUB export options support paragraph direction. Original-layout export updates matching XHTML paragraphs and headings and checks the reopened result. Use a fixed direction for EPUB 2 and Word. An explicitly chosen alignment stays in place.

**Start indent** and **End indent** follow the paragraph's reading direction. Set **First line** to `18` for a first-line indent of 18 points. For a hanging indent in a bibliography, set **Start indent** to `18` and **First line** to `-18`. Enter `0` to reset a field. **Export EPUB with original layout** writes these settings on the matching XHTML passages. When you set both indents and the text direction is fixed, both EPUB export options write left and right margins for older readers. Standard **Export EPUB** also writes top and bottom margins for paragraph spacing. In large chapters, Studio can share repeated margins through a stylesheet. When you reopen the EPUB and adjust spacing, **Export EPUB with original layout** replaces the Studio margins on the edited paragraphs. Single-sided indents and automatic text direction still require support for CSS logical margins.

To divide a draft while writing, place the cursor in a chapter paragraph and choose **Section settings → Split chapter at cursor**. The text after the cursor and all following blocks move to a new chapter immediately below the current one. To start the chapter with an existing heading, put the cursor at the beginning of that heading. Studio keeps its formatting and uses it as the chapter title. Otherwise the numbered chapter inherits **Show title as heading** from the original chapter. You can rename it in Write.

If an imported chapter title looks like a heading but is stored as ordinary text, place the cursor anywhere in its paragraph. Choose **Section settings → Start chapter with this paragraph**. The entire paragraph becomes the next chapter's heading, keeping its formatting and bookmarks. The new chapter appears in the contents even when smaller headings within it already have links. If an imported link to the opening heading used its original title, renaming the new chapter updates that label. Custom labels for the same destination stay as written. Use a single line of up to 512 characters.

**Undo split** in the new chapter restores the original text before you edit either half, split again or reload. Each half starts with a fresh editor history. Both chapters save together in the local draft. For an imported book, use **Export EPUB** to publish the new chapter structure. Original-layout export cannot add reading files.

To combine two chapters, open the **second** chapter in Write and choose **Section settings → Merge with previous chapter**. The dialog names both chapters. A visible section title becomes a subheading by default. An outline-only label stays out of the text unless you select **Add the outline label**. Headings already in the manuscript stay formatted. If the chapters have different language or reading direction settings, match them first.

Studio opens the combined chapter at the join. Links to the second chapter land on its retained heading or, if you remove that heading, the start of its text. **Undo merge** restores both chapters before you edit the combined text, split or merge again, or reload. The merged chapter starts a fresh editing history. Use **Export EPUB** to publish the revised structure.

To reorder the book, drag a chapter in the outline and drop it above or below another chapter. The line shows where it will land. You can also use **Section settings → Move up** or **Move down**. For groups of three or more, enter the final position, check the destination title and press **Enter** or **Move**. Moving a section shifts the intervening sections and keeps the current editor open. Front matter moves within its own group. The title page stays first. Use **Export EPUB** to publish a new reading order.

**Export EPUB with original layout** can reorder imported EPUB 2 and EPUB 3 books when each chapter has its own reading file and each top-level contents group links within one file. Multiple entries for the same chapter move together in their original order. Pages omitted from the contents stay unlisted. Supplemental pages marked as non-linear keep their positions. Subheadings move with the chapter if they link into that same file. Studio updates the reading order, the EPUB 3 contents and any legacy NCX navigation, including playback numbers. It reopens the result to check the order and link destinations. Moving a chapter alone leaves its XHTML unchanged.

When you reopen an EPUB published by Studio, you can move a different chapter to the beginning without moving the generated title and contents pages. Studio updates the **Start of text** link to the new first chapter, after any front matter.

Use **Export EPUB** to rebuild books with shared reading files, groups spanning multiple chapters, separate NCX page or navigation lists, or uncertain matches in an older project.

### Customize the table of contents

To include links within a chapter, open **Section settings → Table of contents** and select **List subheadings under this chapter**. Each nonempty H2–H6 directly in the chapter body gets a link one level below the chapter. Headings inside tables, quotes and lists stay out of the list. Repeated titles lead to separate passages. The chapter title appears once. Check the links in **Book preview** and the printed list in **Page layout**.

This option applies to automatically generated contents. Books with publisher-authored navigation keep their own links. Project files retain the setting. Use **Export EPUB** to create new destinations or change which chapters list headings. A Studio EPUB with generated subheading links restores the option on import. **Export Word document** links each entry to its heading with a Word bookmark. When you reopen the Word file, Studio restores the setting if the indented links still match every eligible heading in order. If a link has a custom label or a different destination, Studio keeps the original contents page editable so you can review it.

For a book with automatically generated contents, open **Section settings → Table of contents**. Enter a shorter **Contents label** to keep a long chapter heading on the page while using a short link in the contents. Clear the field to follow the section title again. For a dedication or other front matter, uncheck **Include in contents** to keep the page in the book without a link in the list.

These choices apply to Book preview, Page layout, print, Word and **Export EPUB**. Save a project file to keep all settings, including labels on hidden entries. Reopening a Studio EPUB restores its visible labels and hidden front matter. When reopening a Studio book, **Export EPUB with original layout** can also change the generated labels and show or hide front matter in the list. A hidden entry’s custom label stays in your project file and is omitted from both EPUB exports. To restore it, reopen the project and check **Include in contents**.

For imported publisher navigation, choose **Section settings → Edit contents labels**. Rename the contents heading, group titles and individual links. The dialog shows the imported hierarchy and destination chapters so you can distinguish identical labels. The manuscript headings and bookmarks stay in place. Choose **Save labels** and follow the links in **Book preview**.

**Check links and images** also asks your browser to decode embedded PNG, JPEG, GIF and WebP files across the whole book, including the cover and unopened chapters. It checks each distinct file once and lists each affected placement. Choose **Find image** for an illustration or **Book cover** for the cover. Replace the file and run the check again. Studio checks PNG chunk boundaries and looks for the end of the main JPEG image, skipping embedded thumbnails. A browser can display part of either file even when the rest is missing. Print review flags incomplete files and shows their alternative text on the page. This check cannot validate every checksum or pixel. It leaves the manuscript unchanged and does not fetch web images. It cannot predict how every reading device will display your book.

EPUB (including Kindle and original layout), Word and Markdown downloads also check embedded manuscript images automatically. **Download this EPUB** in the edited preview shows the same warnings. Choose **Imported EPUB** to retrieve the untouched source file directly. If the browser cannot decode one, Studio pauses the download for review. Choose **Find image** to repair the illustration, or **Download with these changes** to keep the file as prepared. A separate library cover is checked when included. Markdown and interior-only Word exports skip that separate cover. The check covers artwork represented in the manuscript and does not inspect every resource kept in an original EPUB archive.

**Footnotes across chapters.** Book Studio warns before deleting a section that holds another section’s only footnote destination. If you delete it by mistake, choose **Section settings → Restore section** before deleting another section. **Check links and images** lists missing or ambiguous footnote destinations. Choose **Find footnote** to select a marker in Write. Rebuilt EPUB and Word exports stop at the first unresolved marker until you restore the note or replace the marker. Draft EPUB preview remains available. Independent Word chapters can reuse local note numbers. When a split separates a marker from its definition, Studio keeps that pair linked, and merging chapters preserves their separate notes.

When you copy or cut text with a footnote and paste it into another chapter, the pasted note is independently editable. Other passages that cited the original note still point to it. Both notes stay editable when you save and reopen the project file.

If the original note is unavailable, click its marker in **Write** and choose **Write note for this marker**. Type the replacement, then choose **Back to reference**. Only the chosen marker changes. Other references that used the same number still need a destination. Undo reverses the replacement after you undo any typing. You can also insert an independent note in a chapter that links to notes elsewhere in the book.

Deleting a section warns you if the imported table of contents links to it. **Check links and images** flags missing or repeated bookmark destinations, including nested entries. If two headings share a bookmark, Studio marks the destination unavailable and keeps valid child links. Choose **Repair contents links** to point the entry to a unique heading or chapter opening. Standard EPUB and Word exports flag omissions before download. Use **Restore section** to recover the last deletion, or choose **Repair contents links** and select a chapter opening for each broken link. You can choose a newly written chapter. Book Studio adds the bookmark at publication time so your manuscript text and editing history stay intact. **Save labels** applies the new destinations. **Cancel** leaves them unchanged. If you keep a link unresolved, the project retains it and the export omits the link.

If you deleted a chapter deliberately, choose **Remove this link** in the destination list. A parent with surviving links becomes a group. Empty groups disappear. Removing the last link switches to a generated chapter list and drops the imported contents heading. Review the changes before saving. Restoring a deleted section later restores its text but does not undo saved changes to the contents list.

If an imported contents heading, group or nested link contains a character the EPUB contents list cannot store, export pauses. Stay on the export button to open **Edit contents labels** with the character selected. Replace or delete it and choose **Save labels**. The dialog moves to the next affected label until the list is valid. Export again to download the book. **Cancel** leaves the project unchanged.

**Export EPUB with original layout** can update labels within a single source text run in an EPUB 3 navigation document or an EPUB 2 NCX file. You can also rename both parts of a styled label such as **Chapter 1** — *Foreword* if the separator occupies its own text run with spaces on both sides. Keep the same unique separator (em dash, en dash, vertical bar or middle dot). When a book includes both formats, Studio updates them together if their labels, hierarchy and link destinations agree. Use **Export EPUB** to regenerate the contents if the two versions disagree, a required heading is absent or an edit crosses styling boundaries.

The EPUB includes a linked contents page after the title page. It also identifies that contents page and the first chapter after front matter for readers that support navigation landmarks. Moving a chapter changes its place in the contents and, when applicable, the start-of-text destination. Kindle sets its own opening location during conversion. See [Amazon's navigation guidelines](https://kdp.amazon.com/en_US/help/topic/GY3AD8C6C6GAG42N).

Each chapter and front-matter section gets its own reading file in the EPUB. The title page, packaging files and embedded images also count toward the 1,200-file archive limit. Text-heavy and image-heavy books can reach the byte or document-structure limits first. The editable `.fbook` preserves the full project if export reaches a limit.

## Write equations

Place the cursor in a paragraph and choose **Equation**. Enter LaTeX such as
`\sqrt{x}` without dollar signs. Check the preview, choose inline or a separate
line, and optionally add a description for readers. Select an existing equation
and choose **Edit equation** to change its LaTeX and description together.
Updating just the description keeps the original mathematical structure.
To convert existing LaTeX, select plain text within a paragraph and choose
**Equation**. Select the expression itself, without dollar signs. Check the
preview and choose **Replace selection** to put the formula inline. When the
selection covers an entire plain top-level paragraph, you can
also choose **Replace paragraph with display equation**. Use **Keep text and
add equation below** to show the source and result together. Undo restores
the previous text. Selections that include links, marks or multiple text
runs are left in place. Use a Studio project to retain the original TeX.

To turn a formula back into text, select it and choose **Edit equation**.
Set **Format** to **Editable LaTeX text**, then choose **Replace with text**.
Studio selects the source so you can edit it or immediately convert it back.
An inline equation stays in its sentence. A display equation becomes a paragraph
with the same layout settings. Plain text drops the accessible description and
imported math structure. Use **Undo** to restore those details.

You can also edit the source directly by clicking the formula. Changing the
source this way clears its previous description so screen readers don't
announce a stale formula. Use **Edit equation** to add a new description.
Typing or pasting prices in prose leaves the dollar signs alone.

When opening Markdown, Studio recognizes `$x^2$` inline and a pair of
`$$` lines around display math. Price ranges such as `$5–$8` stay literal.
For other ambiguous dollar signs, escape each one as `\$` in the Markdown file.
Keep a Studio project backup for accessible descriptions and imported formula
structure that Markdown cannot store.

In **Page layout**, Studio can reduce a rendered equation's font size by
up to 20% to fit the available width. This leaves the manuscript source
unchanged. If a formula is still too wide, **Print / Save PDF** stays
disabled and Studio identifies the first affected page. Split the expression
into shorter equations or choose a wider page before printing.

**Book preview** renders supported expressions with MathML. If a formula
appears as LaTeX, open **Review equations** and select the affected entry
to jump to it in Write. The list distinguishes rendering errors from the
preview limit of 128 equations or 128,000 source characters per section.
Reaching that limit leaves the source intact. **Page layout** separately
flags the first page that would print raw LaTeX.

**Export EPUB with original layout** can correct an existing native MathML
formula or its accessible description. If a formula appears several times,
edit the occurrence you want to change. Studio matches the source and
description in reading order and checks the occurrence count in the original
XHTML file. Description edits leave the presentation markup intact.
Source edits replace the formula inside the existing math element. In a
Studio EPUB, this also updates the stored TeX, expression tree and accessible
labels so the editor and ebook reader show the same correction. Studio
reopens the result and checks it against the manuscript before download.

Use **Export EPUB** to rebuild after adding or removing equations, or if
Studio reports a mismatch in the number of occurrences, extra annotations
or conflicting editor and reader labels. Keep the original file for any
annotations the rebuilt book cannot represent. Supported formulas become native
MathML in EPUB and editable Office Math in DOCX. Complex TeX commands can
fall back to source. Check export warnings and inspect the result in your
target reader before publishing.

If formulas appear blank in LibreOffice Writer, check that LibreOffice Math
is installed. In a four-page Studio export tested with LibreOffice 24.2.7.2
on Linux, Writer alone showed blanks for all nine native equations. With
Math available, the same DOCX displayed the inline expressions, fractions,
roots and matrix. The unsupported custom command remained readable TeX in
both runs. This check does not verify Microsoft Word rendering.

If **Export EPUB** or **Export Word document** reports that an equation
will appear as TeX, choose **Find equation** under the affected section.
The number counts every formula in that section, including formulas that
converted successfully. Choose **Edit equation**, save the correction and
export again. If Studio cannot match the exported formulas to the draft in
order, it offers section navigation only. **Download with these changes**
keeps the reported fallback in the file and leaves the manuscript untouched.

## Turn a table into a chart

Click a cell and choose **Chart this table**. Use the first column for categories and the remaining columns for numbers. Use **Chart type** to choose **Bar chart**, **Column chart**, **Line chart** or **Pie chart**. A pie needs one numeric series with nonnegative values and a positive total. Edit the cells to change the graph. **Keep as table** removes the plot and retains the data.

To name any chart, including a pie chart, click a cell and open **Chart settings**. Enter a **Chart title** and choose **Apply settings**. The title becomes an editable paragraph above the table. Clear the field to remove a plain title. Edit titles with mixed formatting or multiple lines directly in the manuscript to keep their formatting. The title appears in the exported Word chart and EPUB picture.

For a bar, column or line chart, click a data cell and choose **Chart settings**. Name the category and value axes, set the minimum, maximum and tick interval, or choose **Use automatic scale**. To draw a reference line, enter a **Target value** and an optional label. **Remove target** clears both. Check the preview, then choose **Apply settings**. One undo restores the previous settings. **Cancel** or Escape discards the draft.

Use **Add shaded range** for an interval such as expected sales from 5 to 10. Use **Add reference line** for a single value such as a zero baseline. You can combine up to six of these guides with a target. Choose **Remove** within a guide to delete it. The preview updates before you apply changes.

Word export draws visible ranges behind the editable chart using the exported axis limits. If you change the scale in Word, check the plot fill against the new limits. Studio restores the numeric ranges from a matching export. EPUB readers see the shading in the picture.

Studio imports supported Word charts from their saved series. For direct numeric ranges in a supported embedded workbook, **Import notes** shows the first conflicting cell, both values and the number of differences. For workbooks with multiple sheets, the cell address includes its tab name. The plotted values are the default. [Conversion Lab](CONVERSION_LAB.md#word-chart-worksheets) lets you review the individual changes and download the original embedded workbook. Check formulas, complex references and large workbooks separately. A missing warning does not certify that the worksheet matches. The Studio project retains the editable chart. Word export can include a native chart with a workbook and an accompanying table. Book preview and Page layout show the plot alongside its table.

In the development build, **Chart values** appears during manuscript or chapter import when a worksheet correction can be applied safely. Check the chart title, series, cell address and before-and-after numbers. Select **Use worksheet values** for each chart you want to update. Clear the checkbox to keep its saved plot. Confirm with **Open manuscript** or **Add to manuscript**. The choice sets the starting document. Import notes record the decision. Keep the original DOCX for its worksheet tabs and formulas.

The same [worksheet limits as Conversion Lab](CONVERSION_LAB.md#word-chart-worksheets) apply. When Word revisions could change block positions, Studio keeps the plotted values and offers revision review alone. This prevents applying a cell change to another version of a chart.

Standard EPUB export includes a PNG and the data table so readers can inspect the values without a chart renderer. If a plot cannot be drawn, fix its data or choose **Keep as table** before retrying.

On reopening a standard Studio EPUB, Studio can rebuild an editable chart from a top-level table followed by its matching graph. Studio stores chart settings and a checksum in the PNG. It uses the visible table for the numbers. A changed table, image, caption or title can prevent recovery. In that case the table and picture remain separate. Check **Import notes** if Studio finds mismatched recovery data. An image optimizer or publishing service can strip the settings entirely. Older exports and unmarked images stay ordinary images.

After editing a recovered chart, **Export EPUB with original layout** updates the table and redraws the picture. Studio checks the result by reopening it before download. Use **Export EPUB** for structural changes such as adding or removing charts.

Keep the Studio project for the most reliable editing copy. The checksum detects changes and does not certify who created the book. Recovery needs browser support for Web Crypto and does not restore remote data connections.

## Add illustrations

In **Write**, drop image files onto a paragraph to place them after it. Studio embeds the images in the manuscript in the order received from the browser. You can also paste image files or choose **Upload image**. Each embedded file can be up to 8 MiB. Studio checks PNG, JPEG, GIF and WebP files before inserting or replacing an illustration. If the check fails, the original image and its description stay in place. If a file fails during a drop or paste, earlier images stay in place. Retry the failed file and any files that followed it.

To edit a caption or alternative text, leave **Replacement URL (optional)** blank to keep the embedded image. Enter a URL only if you want to replace it with a linked image.

After **Upload image** finishes, enter alternative text and a caption in the open form and choose **Save image**. If you kept typing or closed the form during the upload, select the illustration and choose **Edit selected image** to revise its alternative text, caption or alignment. **Replace selected image** changes that illustration. To add a separate image, click in the manuscript text first. Check the descriptions before exporting, since a filename alone may tell readers very little.

## Link to another chapter

In **Write**, select words, choose **Link to chapter**, pick a destination and choose **Apply link**. With an empty caret, Studio inserts the destination title. The picker lists other chapters and front matter in reading order. Click inside an existing link and open **Link to chapter** to change its destination or choose **Remove link** to keep just the text. For a bookmark inside a merged chapter, the dialog names the section containing the bookmark. If the destination is missing, Studio tells you so. Choose **Cancel** to leave the link untouched.

To link to a specific heading, place the cursor in a nonempty heading in the chapter body. Choose **Link to chapter → Bookmark this heading**. Then select the words that should link there and choose **Link to chapter → Destination → Bookmarked headings**. You can link within one chapter or across chapters. The numbers identify the section and heading in reading order, so two headings can have the same title. Renaming a heading keeps its links working and leaves existing link text alone. Undo reverses bookmark creation. If you split a chapter at a bookmarked heading and later merge it back, links to the chapter opening and the heading still work. The picker lists that heading once and keeps the original destination when you reopen either link.

For older projects, **Check links and images** flags duplicate bookmarks and lists affected links. Preview disables ambiguous links. Standard EPUB and Word exports warn before download and keep the link text without sending readers to the first of several identical bookmark IDs. If you choose **Print anyway**, the PDF retains the text or image and omits the ambiguous jump. To separate two bookmarked headings, choose **Find heading** for the copy, then **Link to chapter → Give this heading a new bookmark**. Existing references keep the old ID. If a link should lead to the copy, select it and choose the new destination. Undo reverses the bookmark change. For an ordinary paragraph, choose **Find paragraph**, then **Link to chapter → Give this paragraph a new bookmark**. To redirect an existing link, select its text and choose the repaired destination under **Bookmarked paragraphs**. When a paragraph has multiple bookmarks, the list includes each bookmark ID. This also works for paragraphs inside quotes, lists and table cells. For anchors on a title page or inside custom widgets, correct the source document.

When you copy a passage that includes a bookmarked heading and a link to it, the pasted link follows the new copy of the heading. Copying only the link keeps its existing destination. Cutting and moving a passage within a chapter or pasting it back over the same text keeps the original bookmark so other chapters can still link to it.

Select an inline image and choose **Link to chapter** to make the illustration a link. You can change the destination or choose **Remove link** while keeping the image and its alternative text. When words on either side of an image share its destination, you can change each text link and the image link independently. This applies to images within a paragraph. Separate figure blocks are outside this workflow.

Before publishing, choose **Publish manuscript → Check links and images**. The check lists chapters with only a title, whitespace, bookmarks, separators or page breaks. Choose **Review chapter** to open one in Write. For a chapter with only its heading, press Enter at the end of the heading to start writing. The check skips front and back matter, illustration chapters and imported titles paired with a following heading. Intentional blanks can stay. Run the check again after editing.

Studio scans every section for missing chapter and bookmark destinations. Choose **Find link** to open the passage or select the linked inline image in **Write**, then use **Link to chapter** to repair it.

Choose **Find image** to select an illustration with blank alternative text, then **Edit selected image** to describe it. Image numbers count all illustrations in the section, including ones with descriptions. Reusing the same file in two places lets you describe it differently in each. Leave decorative images blank. The check is advisory and excludes the separate book cover.

An image hosted on a website can appear in Write and still be missing from a standard EPUB. To include the artwork, turn on **Match web images by filename**, then **Choose local images**. Check each thumbnail and the number of uses before choosing **Attach matching images**. Studio embeds the file at every matching location and keeps each placement’s description and links. **Undo attached images** restores the previous references.

The check reads web addresses without fetching them. It hides credentials and query strings in the report. Different addresses sharing one filename, responsive images with multiple sources and addresses without a usable filename require individual replacement in Write. Editing clears the report. Run the check again after a correction and review any format-specific warnings during export.

The destination follows the section through renames and moves. When another section links to a section you are about to delete, the confirmation warns you before breaking those links. The words you linked stay as written. Follow the link in **Book preview** or **Page layout**. Use **Export EPUB** or **Export Word document** to publish newly added chapter links. Original-layout EPUB editing has a narrower set of supported changes.

## Navigate a long chapter

If a book jumps from a heading such as **1. Arrival** to **4. Departure**, open the earlier chapter in **Write**. The outline shows **Possible chapter starts** when top-level paragraphs fill the whole numbering gap in order, without duplicates. Choose one to move the caret there and inspect the surrounding text. Numbered paragraphs can also be ordinary prose. Opening a suggestion leaves the book unchanged.

Choose **Start chapter here** to promote that paragraph to a heading and move the following text into a new chapter. Use **Undo split** before further edits to reverse the change. For a retained EPUB, use **Export EPUB** to publish the new structure. Original-layout export keeps the original reading files and cannot publish a split.

The outline keeps an existing numeric title prefix such as **8.** without adding a second number. Reordering sections leaves the author's numbering intact.

In **Write**, expand **Headings in this section** under the active chapter or front matter page in the manuscript outline. On a phone, first open **Manuscript outline**. Choose a heading or press Enter on it to move the cursor there. The list follows heading edits and marks the heading above the cursor. On desktop, the expanded outline stays visible and scrolls to the current heading as you move between passages. Repeated headings have separate destinations. This writing aid leaves the published table of contents unchanged.

## Find text across chapters

### Find hidden characters across a manuscript

In **Find in book**, turn on **Hidden characters**. Choose a character by its Unicode number, name and count. **Next** and **Previous** take you to the matching text or section title. Search covers front matter and chapters, counting a heading that supplies a title just once. It scans the editable manuscript, excluding publication metadata, original file attachments, ordinary spaces, tabs and line endings.

For example, choose **U+200B · ZERO WIDTH SPACE** to find an unexpected break inside a word. Use **Replace in book…** and leave the replacement empty to review deletions. The highlighted marker shows the position of the match. Clear the checkbox for any section or occurrence to keep it. Joiners and direction marks may be essential to an emoji or a language. Nothing is removed until you confirm. **Undo replacements** restores the affected sections together. Turn off **Hidden characters** to return to your text query and filters.

After a cleanup in an imported EPUB, **Export EPUB with original layout** can remove hidden characters and convert nonbreaking spaces to ordinary spaces in the same text run. Removing the only character inside a language span between formatted words leaves the original span in the XHTML. Each correction is applied to its original XHTML location, keeping intervening styles, comments and character references. If identical characters straddle different source spans and Studio cannot tell which one was removed, use **Export EPUB** to rebuild the book. The original file remains available.

### Search for words and phrases

Search stays above the formatting toolbar as you move through a long chapter. To see more of the surrounding text, collapse the formatting toolbar with its arrow. On a small screen you can scroll inside each panel to reach additional controls.

In **Write**, choose **Find in book** or press **Ctrl+F** (**Command+F** on Mac) in the section title or manuscript. Select a single line of text first to search for that phrase (up to 512 characters). You can also type a new phrase in the search field. Search follows the reading order of the open manuscript, including front matter, section titles and editable text, even when a phrase spans bold or italic text, EPUB bookmarks or inline direction changes. A bookmark inside a word does not create a word boundary for **Whole words**. Punctuation is literal. Turn on **Match case** to distinguish “Rose” from “rose” and **Whole words** to skip “Rosemary”. Both options apply to section titles and body text.

Choose **Browse matches…** to compare passages before jumping to one. Pick a section by title and match count. **Previous** and **Next** show up to ten passages at a time and continue into adjacent sections with matches. Select a highlighted passage to edit it in the manuscript. **Escape** returns to the search bar without changing your selection. This also works with **Hidden characters**.

Press **Enter** for the first match or **Shift+Enter** for the last. Studio opens the section and selects the text for editing. Use **Next** or **Previous** to continue, or press **F3** or **Shift+F3** in the writing area. Type over a selected match to correct it. **Next** then selects the following occurrence, even if the correction changed the result count. The search wraps at either end. **Escape** closes search. If you opened it with the shortcut, you can resume editing at the selected match. If you used the button, focus returns to **Find in book**. The toolbar’s **Find and replace** still applies only to the active section’s editor.

For a recurring correction, choose **Replace in book…**, enter the replacement and select **Review changes**. Leave the field empty to delete matching text. Pressing **Enter** in the replacement field moves focus to the review summary. Pressing it again there leaves the manuscript unchanged. Use **Tab** to review the choices and activate **Replace all**, **Replace selected** or **Delete matches** to confirm. **Escape** and **Cancel** return to **Replace in book…**. Confirming or undoing a batch returns to the search field or hidden character picker. Check the proposed titles and compare each highlighted passage with the revised text below it. The revised text includes nearby selected changes. When a match crosses a bookmark or inline direction boundary, Studio puts the replacement in the first matched text run and removes the other matched characters. The bookmark and direction spans stay in the document. Check the preview if the original word used more than one style. A vertical line marks where deleted text used to be. When a match falls inside a right-to-left phrase, the preview keeps the original direction of the phrase and shows nearby prose on either side. Use **Previous** and **Next** within a section to inspect each body match. When a section has several matches, clear **Include match** to spare just the highlighted occurrence. You can review title and body matches separately. Uncheck a section to leave its title and text untouched. The confirmation count includes only the selected sections. The review skips matches that already have the requested spelling. If a change would empty a title or take it over 512 characters, exclude that section or revise the replacement before confirming.

Studio saves the batch as one manuscript update. Choose how far to undo it.

- **Undo replacements** in Find in book restores all affected titles and text, including each chapter’s previous Undo and Redo history. Edits in other sections stay in place. Use this before changing an affected section, applying another batch or reloading.
- **Undo** in the writing toolbar reverses the replacement in the current section’s text in one step. Earlier edits remain in its history. This works even if you first open that chapter after the replacement. Separate section titles stay as edited. Using chapter Undo on the replacement ends the option to undo the whole batch.

Undo history lasts for the current session. Save a named version before a major edit or download a project file for a separate backup.

## Manuscripts and backups

If the local library cannot open at startup or disconnects while you write, Studio keeps new work in memory. You can continue editing loaded manuscripts. Tabs that still need to load from storage become available after reconnection. Select **Reconnect library** to retry without reloading. Studio attempts to save changed manuscripts, including background tabs. It checks unchanged manuscripts against the library without rewriting them. If a draft is missing, choose **Save as local copy** or download a project file before leaving. If another window saved a newer revision during the interruption, Studio reports a draft conflict so you can keep your edits as a separate copy. Check each save status before leaving. Your earlier saved manuscripts are available under **Library** once storage returns.

**Saved locally** applies to the active manuscript. If another open manuscript fails to save or conflicts with a newer draft, choose **Review unsaved draft** above the workspace. Keyboard focus moves to **Retry local save** after a storage error or **Compare drafts** after a conflict. From **Compare drafts**, press Tab to reach **Save as local copy** and keep both versions. After a retry or copy, focus moves to the save status. Keep the window open until the save succeeds or download a project backup.

If local saving fails with multiple manuscripts open, you can still close a tab safely. Choose **Save project file**, then **Check project backup** and select the downloaded `.fbook`. Studio opens the file locally and compares its contents with the current draft. Choose **Close backed-up tab** only after it matches. Any further edit requires a fresh check. The browser library keeps its previous version, so reopen the downloaded file to resume. If a deleted section is still recoverable, restore it first to include it in your backup. The project file excludes undo history and named versions.

While writing, press **Ctrl+S** (Mac **Command+S**) to download the active manuscript as a new `.fbook` backup. This leaves your typing position and browser autosave intact. It does not overwrite the file you originally opened. Press **Ctrl+O** (Mac **Command+O**) to open files in separate tabs. These shortcuts apply in the main Studio window when no dialog is open. If your browser reserves a shortcut, use **Save project file** or **Drop or open manuscripts or PDFs**.

Studio normally switches to the first manuscript that opens successfully. If you resume typing or use the current draft’s controls while files are loading, Studio keeps your place. Choose the imported book from **Open manuscripts** when you’re ready.

When open books share a title, their tabs show the imported filenames. If the filenames also match, the tabs show their order within that group, such as **1 of 2** and **2 of 2**. These numbers can change when you close or rename a book. **Library** lists the filename with the saved draft. These local labels leave the book title and publication metadata unchanged.

To compare separate editions, open the newer draft and choose **Library → Compare** beside the earlier manuscript. The comparison reads the last locally saved copy of that manuscript. Wait for **Saved locally** in the earlier tab first if you just edited it. Choose **Show edits** under a changed chapter to see removed and added text. Press Escape to return to the Library. Neither manuscript changes.

Studio matches sections by shared ID first. For independent imports it can also pair a title that appears exactly once in each book within the same group (front matter, chapters or back matter). A renamed or repeated title without a shared ID can appear as separate removals and additions. The comparison covers manuscript content and selected book settings. It does not compare the entire EPUB archive or visual page layout.

For imported EPUBs, expand **Compare contents and destinations** to inspect differences in the linked outlines. Each side shows its own reading order, nested labels and the sections or headings they lead to. Reviewing the outlines leaves the links intact.

If a title was reused for different material, choose **Unpair** on the title match. Sections with a shared ID stay linked. For a chapter listed as **Added**, choose **Match saved section** and select the corresponding removed chapter by its reading position, title and opening words. Studio shows the differences and marks that saved chapter as paired. Choose **Unpair** to try another match. Closing the comparison clears all manual matches without changing the manuscripts.

Open **Library → Saved versions of this manuscript**, give the current draft a name and choose **Save version**. After editing or restarting, return to the same manuscript and choose **Open copy** beside a saved version. The copy opens in its own tab with independent edits and the same publication identifier. The original draft and the saved version remain available. **Delete version** asks for confirmation and removes only that version.

Choose **Compare** beside a version to review it against the current draft without opening a copy. The comparison lists changes to book details and section positions and identifies added, removed and renamed sections. Choose **Show edits** on an edited section to inspect text changes and formatting. Strikethrough marks the saved text and underlining marks the current text. Changed link destinations and illustration descriptions appear as text so you can check both values without following a link. Changed covers and illustrations appear side by side on wide screens and stack on phones. The comparison previews embedded JPEG and PNG images up to 4 MiB. External image addresses stay as text. Contents and print settings changes are summarized.

For imported EPUBs, **Restore saved contents labels** lets you select individual changes to the contents heading, group names and link labels. The chapter name beside each link identifies its current destination. A restored label that follows a chapter title will use the title in the recovered copy. If the outline structure or destinations changed, open the complete saved version to inspect it instead.

Choose **Restore saved cover** to bring back an earlier cover in a separate copy. If the saved version had no cover, choose **Remove cover in the copy**. You can recover the cover on its own or together with selected sections. To restore an illustration inside a chapter, restore that section, including its saved text and formatting. Press **Escape** to return to the version list.

To undo a reshuffle without losing later edits, choose **Compare → Restore saved reading order → Open recovered copy**. This option appears when sections shared by both drafts have changed relative order within their group. It keeps current text and titles. New sections and those moved between groups, split or merged since the saved version stay in place. Select individual sections as well only if you want their earlier content or settings back.

To recover chapters, front matter or back matter, select **Restore saved section** for each changed or deleted section in Compare, then choose **Open recovered copy**. The copy uses the current book details and keeps the current chapter order by default. Each selected section gets its saved title, body, formatting and section settings. Deleted sections and sections moved between groups return before the next surviving section in their saved group, or at the end of that group. If restoring the only chapter would move it out of the chapters group, select a saved chapter too. For splits and merges recorded since the saved version, Studio groups related chapters and lists which sections the copy will replace. Restoring a chapter from before a split replaces both halves in the copy, including later edits to those halves. The current draft keeps all edits. Older projects without this history still need a manual check for repeated passages. If bookmarks or footnotes conflict, include related sections or open the complete saved version.

For a backup of the draft open in this tab and its listed versions, open **Library → Saved versions of this manuscript → Back up draft and versions (ZIP)**. This option appears after you save a named version. If another tab adds or removes a version, Studio pauses the download and refreshes the list. Review it and start the backup again. If another tab saved a newer draft, **Choose a draft to back up** shows both titles and the Library save time. **Back up this tab** keeps the draft you see here. **Back up Library draft** includes the newer saved copy, even if it has no version name. Each ZIP contains one draft and the listed named versions. Neither choice changes either draft. Drop the Studio ZIP into the app or choose it with **Open**. Select **Current draft** or a dated version and choose **Open copy**. Studio checks the index and the selected file for corruption. If a version is damaged, reopen the ZIP and try another. Only the selected manuscript opens, in its own tab. This works with original Studio backups, including backups made offline.

To bring the entire history to a new browser, choose **Restore with version history**. This uses the current draft in the ZIP regardless of the version selected above. For a recovery backup without a draft, it starts from the newest saved version. Studio creates an independent manuscript and keeps the version labels and dates. Open **Library → Saved versions of this manuscript** to compare or open them. This option requires local browser storage and enough free space for the draft and all versions. If a version is damaged, use **Open copy** to recover a readable snapshot instead.

If you repacked the archive or prefer to extract it yourself, open `current.fbook` for the draft, or use `index.json` to match a version name and date to a numbered `.fbook` file, newest first. Each file opens as a separate manuscript. Opening an individual file leaves the other versions in the ZIP.

If the draft is unreadable, **Back up saved versions (ZIP)** includes only the listed versions of that manuscript. If a listed version cannot be read, Studio stops the backup. Reopen the list to refresh it or download individual readable versions.

Versions include the manuscript, metadata, illustrations and retained source files. Each version uses local storage. Undo history and deleted-section recovery stay separate. Clearing site data removes local drafts and versions. Use **Save project file** to back up the current draft. Choose **Download .fbook** beside a saved version to back up just that version without switching drafts. The filename includes its saved title and version name. Open the file later as a separate manuscript, even after deleting the local version.

**Section settings → Restore section** brings back the last deleted chapter or front matter in this manuscript. Studio keeps its text, formatting and illustrations and places it before the section that originally followed it when possible. Later edits to other sections stay in place. The restored section starts a fresh undo history.

Wait for **Saved locally** before reloading. Each manuscript keeps one recovery copy in this browser. Deleting another section replaces that copy after confirmation. **Discard recovery copy** clears it. The recovery copy is excluded from project downloads and publication exports. Imported projects can still contain the complete original EPUB, so deleting a section does not redact that source archive.

On a wide screen, the outline and book details stay beside the manuscript as you write. Scroll inside the outline to browse chapters or inside book details to reach the publishing controls without losing your place in the text. Hover over a shortened title or byline to see it in full.

Drag either divider to resize the chapter outline or book details. Focus a divider and use the arrow keys to resize by keyboard. Double-click a divider to restore its default width. Studio remembers the widths on this browser and stacks the panels on phones.

On a phone, **Files & outline** hides or shows the entire file and chapter panel. **Book settings ↓** jumps past the manuscript to book details and publishing tools, opening the panel if necessary. Use **Hide settings** to collapse it or **Manuscript ↑** to return to the top of the writing area.

Under **Book details → Book cover**, choose a JPEG or PNG of up to 4 MiB or drop one onto the cover panel. Dropping a new image on the thumbnail replaces the cover. An invalid file or a batch of images leaves the existing cover unchanged. The image travels with the project and appears in book preview. Check its format and pixel dimensions below the thumbnail. **Download cover** saves the current PNG or JPEG without resizing or recompressing it, including covers from imported EPUBs. **Replace cover** changes the library cover and leaves separate manuscript illustrations intact. The EPUB identifies it as the internal cover in the package manifest. KDP collects the store listing cover separately. [Amazon’s cover guidelines](https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX)

When a title page includes a standalone copy of the ebook cover, Kindle can show the same picture twice. Choose **Export Kindle EPUB with one cover** to keep the package cover and skip the matching image on the title page of that download. Studio leaves the project, original file and regular **Export EPUB** unchanged. If removing the image leaves the title page empty or with only blank lines, the Kindle edition shows the current book title and author names there. Check the result in **EPUB preview** by selecting the one-cover Kindle edition. Studio keeps linked images and images sharing a paragraph with text in place.

If you replaced only the cover, **Publish manuscript** shows a thumbnail when the title page contains a single different, standalone embedded illustration. If the thumbnail shows your old cover, select **Skip this image in Kindle downloads**. This affects the one-cover EPUB and the EPUB inside the Kindle ZIP. The regular EPUB, project and manuscript retain the illustration. Replacing the cover or editing the title page clears this choice.

Under **Publish manuscript**, choose **Inspect Kindle cover** to compare the artwork with the book title and authors. Select **Actual size** to check the lettering and scroll around the image. Select it again to fit the cover. **Change artwork** takes you to the cover picker. Inspection leaves the file untouched. If the lettering looks blurry, replace the cover with a higher-resolution original.

In the development build, Kindle downloads pause if the publication language is blank or undetermined (`und`). Set **Book details → Language** to the manuscript’s language, then retry. EPUB preview checks the packaged language for the selected edition. If an imported edition still shows the warning, select the rebuilt edition to use your current settings. Standard EPUB export still accepts `und`.

With a cover attached, choose **Publish manuscript → Download Kindle files (ZIP)**. Extract the ZIP on your computer. Open `manuscript.epub` in Kindle Previewer, then upload that EPUB as the manuscript and `cover.jpg` or `cover.png` separately as the store cover. The ZIP is for your own convenience. The EPUB uses the rebuilt export and skips a repeated title-page cover when the one-cover option is available. The separate image retains its original bytes. Keep your project file for editing.

To package the exact edition on screen, open **EPUB preview**, select **Edited EPUB**, **Rebuilt EPUB** or the one-cover Kindle edition, then choose **Download Kindle ZIP**. Studio bundles those preview bytes with the cover image. This lets you keep publisher styling from **Edited EPUB**. If the book uses title-page artwork as its only cover, review the warning before downloading. Switching editions clears the previous review. The untouched **Imported EPUB** remains available as a single file.

When renaming a book with an illustrated opening, **Book title** changes the library listing. Edit the printed words separately in **Write**. For a recognized illustrated title page that shares a reading file with the manuscript, original-layout EPUB 3 export adds a marker to the XHTML body when the new title no longer starts with the printed heading. Studio uses that marker and the page structure to recognize the opening again. The original download stays untouched.

**Edited EPUB** preserves the source layout, including any markup errors and external references already in the file. Check the actual download with EPUBCheck. If the source has validation errors, compare **Rebuilt EPUB** or the one-cover Kindle edition before publishing. Inspect the chapter list, formatting and cover after rebuilding.

For a separate copy with targeted fixes, choose **EPUB preview → Repaired EPUB**. Studio starts with the edited original layout. It can move a trailing horizontal rule out of a paragraph or heading, give a navigation document a missing title, and remove a leading remote stylesheet import in an embedded style block. It keeps the blank paragraph that HTML readers produce after a misplaced paragraph divider. Review fonts and spacing, especially if the source relied on downloaded fonts. The preview lists applied changes. With no matching repairs it keeps the edited bytes.

For an EPUB 3 book whose only cover is a standalone illustration on its opening page, choose **Kindle · repaired layout** under **Edition**. Studio declares the existing image as the package cover and removes its placement on the printed title page in this download. The original title text and page break stay in the reading file. Check **View packaged cover** and the start of the reading file. If Studio cannot identify one safe match, use the rebuilt Kindle edition or keep the illustrated page. This option does not increase the image resolution.

To upgrade the artwork, select **Also replace matching title-page artwork** before choosing **Replace cover**. Studio uses one copy of the new image for both placements. If you already replaced just the cover, inspect the old illustration under **Publish manuscript** and choose **Skip this image in Kindle downloads** only if it should disappear from the title page. In **Kindle · repaired layout**, verify the dimensions and **View packaged cover** before downloading. The old asset can remain inside the original-layout archive. Use the rebuilt one-cover edition if the old file must be excluded.

Studio reopens a repaired copy and checks the manuscript, reading files, section mapping and bookmarks before enabling download. Choose **Download this EPUB** or **Download Kindle ZIP** in that preview. The original file and the main original-layout export stay unchanged. This option covers specific source issues. Run EPUBCheck on the result and inspect the intended reader before publishing.

To review that edition, drop the Studio Kindle ZIP directly into Book Studio. It opens the published EPUB in a separate manuscript tab. Studio checks both files and compares the separate cover with the embedded image. If they differ, extract the ZIP and open the EPUB separately to review the artwork. Reopening in this source build allows a 64 MiB EPUB and a 4 MiB cover. The ZIP contains the published edition only. Keep the Studio project for the editable manuscript and a version backup for saved drafts.

Studio checks the [KDP marketing cover dimensions](https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX) before packaging. The longer side must reach 500 px, neither side may exceed 10,000 px and the aspect ratio must stay within 500 to 1. You can download the files after reviewing a warning and use a different store cover. The cover panel separately flags images below Amazon's recommended 1,600 × 2,560 px. The internal EPUB cover has its own quality check. Local checks cannot predict KDP acceptance.

For imported EPUB 2 and EPUB 3 books, **Export EPUB with original layout** can add, replace or clear the library cover. A new cover gets its own image file. By default, existing title-page artwork, chapter illustrations and earlier image files stay inside the package, even if the reader no longer displays them as the cover. Use a rebuilt export and inspect its contents if an old asset must be excluded. When exactly one title-page image matches the cover and has no alternate sources, select **Also replace matching title-page artwork** before choosing **Replace cover** to update both. Studio adjusts the height for the new proportions and keeps the alternative text. Check the description and page fit in the new edition. Undo in the title-page editor restores the previous illustration while keeping the new library cover. Conflicting cover declarations require **Export EPUB**.

Drop files on **Drop or open manuscripts or PDFs**, or click it to choose one or several files. EPUB, DOCX, Book Studio projects, Markdown and plain text open in separate manuscript tabs. Files received while the Library is opening wait for the current manuscript to load. Book Studio lists any file it could not import and continues with the rest. PDFs selected together appear as separate actions for PDF Studio. Switch back using the manuscript titles above the editor. Each tab keeps its draft and chapter undo history while open. **Close tab** becomes available after local saving finishes. The Library keeps saved manuscripts after you close a tab or reload.

For Markdown manuscripts, start each chapter with a top-level heading such as `# First watch`. A title underlined with equals signs works too. Edit the heading directly in **Write** to update the outline and contents. Smaller headings, quoted headings and code examples stay inside the chapter. Opening prose gets its own section without an extra printed heading. Studio keeps chapters together when they reference the same footnote and records this in **Import notes**.

Choose **Export Markdown** to take the current manuscript into a text editor. Studio writes fresh Markdown in reading order and updates links to unique, simple headings after renames. Review any conversion warnings before downloading. Keep the project for exact formatting, separate cover art, publishing metadata and page settings.

Books with embedded illustrations download as a ZIP. Drop the downloaded ZIP straight into Studio to open a separate manuscript with its PNG, JPEG, GIF and WebP illustrations. For editing elsewhere, extract the ZIP and keep the images beside `manuscript.md`. If you change the extracted files, select the Markdown and images together to reopen them. Web images stay linked.

To include illustrations, select **one Markdown manuscript and its PNG, JPEG, GIF or WebP files together** in the file picker or drop them as a group. For `![Water levels](figures/Water%20chart.png)`, include `Water chart.png`. Studio matches the exact filename, including capitalization, and keeps the image and alternative text in the draft. Each image can be up to 4 MiB. The total limit is 16 MiB, counting each occurrence. If two folders use the same filename, rename the files and update the references first. Check **Import notes** for missing, unreadable, ambiguous or unused files. Files from later drops are kept separate.

For new Markdown imports, Studio keeps unresolved local image paths in the draft. Write and page layout leave these images unloaded, and Book preview shows their descriptions. Studio does not request these filenames from the website. This applies to local paths in newly imported Markdown. Web addresses and previously saved projects without that distinction can still load images from the network.

Already started writing without the illustrations? Choose **Check links and images** under **Publish manuscript**, then **Choose local images**. Review the thumbnails, paths and number of uses. **Attach matching images** embeds the selected artwork wherever the same local path occurs, including other chapters. Unmatched paths stay in place. For images with responsive settings, use **Find image** and replace each one individually. **Undo attached images** restores the previous chapters while they remain unchanged. You can also use the editor’s Undo in one chapter.

A link such as `[Continue](#east-bay)` follows the chapter or subheading **East Bay** through renaming and reordering. Studio adds a bookmark to a referenced subheading, including in a file without chapters. Keep that bookmark when editing the heading. Studio recognizes unique, lowercase destinations formed from simple titles with spaces replaced by hyphens. Duplicate headings and custom Markdown ID conventions can leave unresolved links. Use **Check links and images** before exporting.

The Library loads the latest saved copy when you open a manuscript that is closed. If the last manuscript cannot be read, Studio resumes the newest readable draft and keeps the unreadable entry in the Library. You can continue saving and open your other manuscripts.

Select the unreadable entry in **Library** or on the **Your manuscripts** screen after closing the last tab to see **Recover saved versions**. If you previously saved a named version, choose **Open copy** to resume writing in a separate manuscript or **Download .fbook** to keep a backup. The damaged draft stays in the Library. Edits made after the saved version are outside that copy. If no versions are available, you can still open an existing project file.

Reloading Book Studio in the same browser tab restores the manuscript tabs in order and resumes the last chapter you had open. Other manuscripts load from local storage when you select their tabs. Close a saved manuscript tab to remove it from this workspace while keeping it in the Library. Keyboard focus moves to the next active manuscript tab or to **Library** when only one manuscript remains. If a close is waiting for another manuscript to load and the current draft has unsaved edits, the draft stays open so you can finish saving. Undo history starts fresh after a page reload.

**Import notes** keeps EPUB and Word conversion messages with each source filename, including Word chapters added to an existing manuscript. The notes stay available in the Library and saved `.fbook` files after reopening. Reader previews and published files leave them in the author’s project.

You can also drop a manuscript directly on the writing surface. EPUB chapters follow the file's reading order. This source build accepts EPUB archives up to 64 MiB using the [illustrated profile](EPUB.md#illustrated-books). Individual images are limited to 4 MiB, each XHTML chapter to 8 MiB and total reading-order XHTML to 24 MiB. Word imports allow up to 64 MiB for the DOCX file and 64 MiB for its selected media, with a maximum of 100 media files. Supported stylesheet settings, including alignment, emphasis and indents, remain editable. If a reflowable EPUB includes a centered illustrated title page before its first explicit page break, Studio can keep that page and its portrait artwork ahead of the contents. A recognized title page stays in place through Book preview and EPUB export. Check **Import notes** for conversion details and keep the original EPUB for the full stylesheet. Dropping a Word file starts a separate book. Use **Import Word chapter** to add it to the book you already have open.

**Download original EPUB** retrieves the exact file imported into this manuscript. New EPUB imports keep the source in the browser's Library and in saved `.fbook` project files, including its original XHTML, complete stylesheets, images, navigation and metadata. **Export EPUB** builds the edited edition from the supported document content. An imported book that stores its illustrated opening and main text in one reading file can be split at its highest-level headings for editing and export.

Open **EPUB preview** and choose **Rebuilt EPUB** to read the files produced by **Export EPUB**. For new manuscripts, enter a title to preview the draft. Add an author in **Book details** to enable downloading. When Studio can skip a title-page image for Kindle, choose **Kindle EPUB · one cover** to check that edition before downloading. The cover remains in the EPUB package outside the reading files. The one-cover preview shows the encoded cover dimensions when available. For smaller images, Studio suggests checking sharpness. Choose **Cover settings** to focus the cover picker without leaving the chapter. This advisory leaves the artwork and download unchanged. Choose **View packaged cover** to inspect the selected edition’s embedded image and pixel dimensions without losing your reading position. This works for declared PNG, JPEG, GIF and WebP covers up to 4 MiB. **Previous file** and **Next file** follow the EPUB reading order, including files omitted from the contents. The counter shows your position in the reading order. Focus either file button and use **Left** or **Right** to move in the direction of the arrows. **Home** opens the first file and **End** opens the last. For a right-to-left edition, **Next file** is on the left. The controls follow the selected file's spine, so switching to **Imported EPUB** shows the original direction. Reader default uses left-to-right controls in Studio.

Use **Preview current section** to jump from the beginning of the EPUB to the section open in Write. Browse to a different reading file and choose **Edit this section** to open it in Write. When multiple sections share one XHTML file, choose a chapter opening in **Contents**, then **Edit selected section**. As you scroll through a shared file, **Contents** and the outline follow recognized chapter openings near the top of the preview. **Write** returns to your previous writing position. **Edit selected section** switches to the highlighted chapter. Shortcuts appear only when Studio can identify the corresponding draft section. Generated contents pages have no editable section. Use Kindle Previewer to check how it displays on a device.

Switch **Edition** to compare the same chapter across EPUBs. Studio opens the chapter at its beginning when it can match the draft section, even if the editions group chapters into different files. The exact scroll position can change. If a rebuilt or Kindle edition has no matching chapter, preview starts at the first reading file.

Imported books also offer **Imported EPUB** and **Edited EPUB** for the original layout. **Contents** follows the book’s EPUB 3 or EPUB 2 table of contents. You can also select a **Reading file** directly or follow links within the book, including footnote references and their return links. **Download this EPUB** saves the edition on screen. For rebuilt and Kindle editions, review any export warnings before saving. Switching editions dismisses the pending review. The preview loads packaged XHTML, styles, images, and fonts locally and omits scripts and external resources from the book. Its browser layout may differ from an ebook reader’s pagination.

To rename an imported chapter, edit **Section title** in **Write**, or edit the opening heading if it supplies the title. A contents link to the chapter opening follows the rename when its label originally matched the title. Custom labels, subsection links and separately authored headings retain their text. Check **Imported contents** and **EPUB preview → Contents** before downloading.

**Export EPUB with original layout** supports plain chapter titles and matching navigation labels in EPUB 3 and EPUB 2 NCX files. In EPUB 3, a rename keeps the original styling when the changed text fits within one unambiguous part of the label, such as an italic title after a bold chapter number. When several chapters share one reading file, edit the chapter’s opening heading in **Write**. A matching contents label follows the heading. Custom labels, nested links and the shared file’s own title stay in place. Check **EPUB preview → Edited EPUB** before downloading. If the section has no editable heading or the label change spans several formatting runs, use **Export EPUB** to rebuild the navigation. When you reopen an older local draft or .fbook project, Book Studio uses the retained EPUB to reconnect chapter titles by their opening bookmarks, even after reordering. Your saved edits stay intact. If the archive is unreadable or the bookmarks are ambiguous, the affected labels stay as saved.

Choose **Export EPUB with original layout** after correcting text or applying bold, italic, underline, strikethrough, subscript, or superscript. For repeated words, Studio includes text inside bookmarks when locating the occurrence you edited. A correction across an empty bookmark and a direction span can keep both elements in the original XHTML. Studio checks the result by reopening it before download. When correcting several words in a paragraph, Studio can keep each word in its own publisher-styled span if the word count and spacing stay the same. A repeated word can also expand into the same longer name in multiple styled spans, such as “Rose” becoming “Violet Lake”. Each occurrence must fit inside a single span and the surrounding text must still match exactly. You can also change straight quotes and apostrophes to curly ones, two hyphens to an em dash, or three periods to an ellipsis. Each correction must fit within a single source span. Studio leaves these characters as you typed them. You can remove those formats from whole passages or selections in identifiable, attribute-free XHTML tags or spans carrying only an underline or strikethrough style. More complex styles, stylesheet rules, and tags carrying IDs may require **Export EPUB**. You can add paragraphs, remove blanks or ordinary prose paragraphs, and change paragraph and heading alignment and spacing at uniquely identifiable source locations. Prose removal also works inside quotations. Enter can split an ordinary paragraph, including within a quotation, while retaining its source styles. Backspace can join adjacent paragraphs with matching source attributes. Studio checks that the edited EPUB reopens as the current manuscript. For a list item with inline text, Studio can also match a correction after a line break when the full item text and character offsets identify a single source location. A join across a source comment or other intervening markup requires **Export EPUB**. A paragraph with a bookmark, internal link, source comment, or specialized markup requires **Export EPUB** instead. Studio can update plain-text title, author, language, and description in the EPUB package. Those fields describe the book in reading libraries. An illustrated title page is editable manuscript content and keeps its existing design and text. Studio leaves untouched archive parts byte-for-byte intact and reopens the candidate to verify the edited manuscript.

To turn an existing paragraph into a subheading, click inside it and choose **H2** or **H3**. You can also insert a new paragraph with **Enter** and apply a heading level there. **Export EPUB with original layout** updates the tags of identifiable body passages while retaining anchors, classes and inline formatting. The original stylesheet can change how a heading looks. Adding a chapter requires **Export EPUB**.

In **Write**, place the cursor in a top-level paragraph or heading and choose **Start new page here** or press **Ctrl+Enter** (**Command+Enter** on Mac). The text after the cursor moves to the next page. At the start of a paragraph the whole paragraph moves. At the end, the break follows the paragraph. A heading that supplies the chapter title stays at the beginning of its chapter. **Undo** reverses the split and break together. Check the result in **Page layout**. For an imported EPUB, **Export EPUB with original layout** can split a uniquely matched paragraph at a page break while keeping the publisher's paragraph class and inline formatting on both sides. You can revise the wording on either side before exporting when the unchanged half still identifies the split. You can also rewrite both halves of a uniformly styled paragraph in one export when the surrounding paragraphs stay unchanged and the source uses a single text run. For mixed publisher styles, export and reopen the split before rewriting both halves. After reopening, press **Backspace** at the start of the second paragraph to remove the break. Press it again to join the paragraphs. Original-layout export can preserve this join when both paragraphs have matching attributes and the explicit break has no protected content. If the source cannot be safely split or joined, use **Export EPUB** to generate a fresh layout.

To start an introduction on a new page, click the last paragraph before it and choose **Insert page break**. **Export EPUB with original layout** can add this break between uniquely identifiable paragraphs or headings in the same reading file. You can revise the text on both sides. If the same pair of passages repeats, Studio keeps your draft and asks you to use **Export EPUB** instead.

To remove a page break, press **Backspace** at the start of the paragraph after it or **Delete** at the end of the paragraph before it. Both paragraphs stay separate. **Undo** restores the break. To move it, insert a break at the new location. Original-layout export supports removing or moving a uniquely matched standalone marker while keeping the surrounding paragraphs. Some EPUBs put the break at the end of a paragraph. Removing that marker keeps the blank line visible in Write by saving it as an explicit empty paragraph. Use **Export EPUB** if the break comes from a paragraph style or carries a bookmark or publisher metadata.

To center a long passage or adjust its spacing, select the paragraphs in **Write**, apply the formatting and choose **Export EPUB with original layout**. You can format more than 64 paragraphs at once. For repeated lines such as em dashes between quotes, Studio uses the surrounding text to identify each occurrence. If you insert a separator, export and reopen the book, you can change **Space before** and **Space after** again. The new values replace the earlier spacing on that paragraph. For supported publisher styles, Studio checks each edge separately and overrides the margin or padding on the edited paragraph. Other paragraphs sharing its stylesheet keep their original spacing.

You can proofread hundreds of distinct paragraphs in one original-layout export. When the same word appears inside and outside a right-to-left phrase, Studio uses its exact position in the original paragraph to keep the other occurrences and their formatting intact. This requires a matching source paragraph. **Replace all** in the toolbar changes the active section only. Studio checks the source paragraph and its neighbors, including adjacent lists, to distinguish repeated passages. If the source location is ambiguous, Studio stops the export and keeps the edited manuscript. For text edits, the limit of 64 still applies to changes within one text run, edits sharing one paragraph key in a reading file, and edits requiring a file-wide fallback search. Use **Export EPUB** to rebuild a book that exceeds these limits.

To replace one illustration, select it in **Write**, choose **Edit selected image → Replace file**, then choose a local PNG, JPEG, GIF or WebP up to 4 MiB. For EPUB 2, use PNG, JPEG or GIF to keep the original layout. To use WebP in an older book, choose **Export EPUB** to rebuild it. Review **Alternative text** and choose **Save image**. **Export EPUB with original layout** updates that occurrence and retains its existing dimensions and surrounding markup. Other uses of the old image keep their original file. If the title-page image supplied the library cover, Studio records the old cover explicitly when it can identify its package entry. To update both at once, start from **Book cover** while the images still match.

To resize a figure, choose **Edit selected image**, set **Width** (for example, `240px` or `45%`) and **Height**, then choose its alignment and **Save image**. Use `auto` for height to keep the original proportions. Check **EPUB preview** before downloading. Original-layout export keeps the image file and updates the figure in the chapter. An image inside a line of text follows its paragraph alignment. If the source has no figure wrapper, use **Export EPUB** to change its placement.

Use **Edit selected image** to change the image title or alternative text. Edit a plain figure caption there or beneath the image. When typing beneath the image, press **Tab** to finish. Select words in the caption to apply bold, italic, underline, strikethrough, subscript or superscript. You can also use a line break. The caption stays directly editable after reopening the original-layout EPUB. For a formatted caption, select and edit its text directly under the image. Original-layout export can add a formatted caption to an existing figure, correct its text or clear it while keeping the caption element and its bookmarks. A standalone image without a figure wrapper requires **Export EPUB** to add a caption.

To add a new illustration to an imported EPUB 3 book, place the caret at the end of a paragraph before another paragraph. Choose **Upload image**, select a local PNG, JPEG, GIF or WebP up to 4 MiB, enter alternative text and choose **Save image**. Captions on new illustrations can include bold, italic, underline, strikethrough, subscript, superscript and line breaks. To credit a source on a new illustration or a previously plain caption, select the credit text beneath the image and choose **Add or edit link**. Use an HTTP, HTTPS or mailto address. In **EPUB preview**, check **Edited EPUB**. Studio adds the image to the package and inserts a figure between the two original paragraphs when that location is unique. It reopens the result before allowing a download.

The original archive retains older images. Use **Export EPUB** for new illustrations in EPUB 2, repeated or removed artwork, simultaneous additions and replacements in one section, responsive pictures with alternate sources, or an image whose original position cannot be verified. Check the export before sharing if any previous artwork is sensitive.

Studio matches each edit within its original XHTML reading file. You can correct a repeated instruction in one chapter even if another file contains exactly the same passage. If the text repeats within that file, Studio compares the original paragraph or heading and its surrounding passages to locate the edit. When the same formatted word appears twice in one paragraph, Studio can use its position to update just the selected occurrence if the full paragraph text matches the source. Original-layout export stops when several equally good source locations remain, the EPUB signature would become invalid, or a metadata change would discard source markup or change how the manuscript opens. The draft remains available. Use **Export EPUB** for broader formatting or structure changes.

When you correct separate words in one XHTML text node, original-layout export can keep the original entity spelling and spacing between those corrections. For example, an unchanged ampersand written as `&#38;` can keep that spelling. This depends on the browser being able to separate the changes into words.

Studio can apply emphasis and other supported typography across several existing XHTML spans, including a selection that contains a text correction. A correction can fit in one identifiable text node or cross adjacent text-only spans with matching class and style attributes. For example, you can replace a word split across two matching spans. Studio puts the replacement in the first affected span and keeps the original tags and intervening comments. Spans with IDs, different styles or embedded elements require **Export EPUB** for a correction across their boundary. When the full paragraph matches the source, Studio can include whitespace between styled spans without rewriting the original spacing or line breaks. The surrounding tags, styles, and unchanged entity spelling stay in the file. Removing typography still requires identifiable source formatting tags. Text replacements or link changes spanning several source spans may require **Export EPUB**.

To change a web or email destination, place the caret in the existing link, choose **Add or edit link**, and save. Studio can write the new address onto the same original anchor when the edit covers the whole link. To add one link across several styled spans, select the label and apply the destination. Original-layout export wraps the selection in a single XHTML link when it can keep the existing style tags intact. A selection that crosses a style boundary partway through a tag may require **Export EPUB**. You can also remove a plain link. Existing in-book links and contents stay in the original archive. Relative book links, anchors carrying additional meaning when unlinked, and changes to part of an existing destination may require **Export EPUB**.

An imported EPUB can link several contents entries to headings within the same reading file. Studio reads EPUB 3 navigation documents and older EPUB 2 NCX contents. Open **Imported contents** in the sidebar and select an entry to move the writing cursor to its bookmark. **Book preview** also displays the nested links. When a section falls between a linked contents heading and one of its subentries, Studio adds its link within that group in reading order. Preview and EPUB show imported labels as written. Word exports include the indented contents and use native links to the relevant headings.

If an imported link opens the wrong chapter, choose **Edit contents labels → Change destination** below that link. Choose a section opening or a destination under **Bookmarked headings** and select **Save labels**. To add a destination, first place the cursor in a heading and choose **Link to chapter → Bookmark this heading**. Studio excludes ambiguous bookmarks from the picker. Use **Cancel destination change** to keep the original bookmark, including a link to a specific passage. Check the result in **Book preview** and use **Export EPUB** for the changed navigation.

When a chapter move separates a subentry from its group, Studio moves that link to the nearest level that follows the reading order. Review the nesting change before downloading the EPUB or Word edition. The imported contents tree stays in the draft.

Under **Section settings → Language and direction**, use **Check spelling as I write** to enable or disable browser spelling suggestions for manuscript text and section titles. Choose **Apply to section** to save. This preference applies to all manuscripts in this browser and stays out of project files and exports. If browser storage is unavailable, the preference lasts until you reload Studio. Suggestions depend on your browser settings and dictionaries.

When your browser supplies a target word for a correction, Studio replaces that word even if the caret is elsewhere. Use **Undo** to restore the original spelling.

In the development build, select a chapter or front matter item and open **Section settings → Language and direction**. Enter a language code such as `ar` or `pt-BR`, choose the reading direction, then select **Apply to section**. Leave the language blank to follow the book language. **Inherit** clears the direction override. **Detect from text** lets the reader determine the direction. Language and direction are independent.

In **Book preview**, **Page layout** and **Export EPUB**, generated contents links carry each section’s language and direction, including custom labels. **Export Word document** also applies the section’s proofing language and fixed reading direction to these links. Choose a label in the same language as its section. When revising a Studio-generated EPUB, **Export EPUB with original layout** also updates the generated list after a section language or direction change. Publisher-authored navigation keeps its own language settings.

In the development build, choose **Book details → EPUB page direction** to set the page-turn direction for compatible readers. **Reader default** leaves the choice to the reader. For example, you can choose **Right to left** for an Arabic book with an English appendix. Keep chapters in reading order and set text direction separately for each section. Studio preserves the choice in the project, rebuilt EPUB and one-cover Kindle EPUB. Original-layout export can change this setting in EPUB 3. For an EPUB 2 source, use **Export EPUB** to change it. The scrolling preview does not simulate a device's page turns.

Both EPUB export options support section settings. **Export EPUB with original layout** updates the original XHTML language and direction declarations. Sections sharing a reading file must use matching settings. For separate settings or automatic direction in an EPUB 2 source, choose **Export EPUB**. Word export carries fixed section direction into paragraphs and headings, including those inside lists and tables. It respects explicit local overrides and reports automatic section direction for review. The book language sets the default Word proofing language. A section language overrides it for text in that section, including its headings and footnotes. Word needs the corresponding proofing tools installed. Opening a DOCX as a new book restores a consistent document proofing language as the book language. A chapter with one consistent proofing language can override that default. Studio also restores a fixed reading direction when all body headings and paragraphs in the chapter specify the same direction. Change that default in **Language and direction** to update the entire chapter. Mixed directions stay on individual paragraphs. When appending a Word chapter to an existing book, the existing book language stays unchanged.

For a mixed-direction phrase, **Export Word document** keeps formatting and links editable. Check punctuation in the Word file before publishing. Studio can restore the phrase direction when you reopen the file if the tagged content control remains intact.

If a chapter mixes proofing languages, contains conflicting script settings or has only partially tagged text, check **Import notes** and **Language and direction**. Studio leaves the chapter language unset when it cannot determine a single setting. When importing chapters, **Split at Heading 1** can keep differently tagged chapters separate. Individual word-level proofing choices stay in the original DOCX. A proofing language does not assign a reading direction.

Studio keeps each imported EPUB chapter's declared language and reading direction in the writing view, **Book preview**, saved `.fbook` projects, and EPUB export. A chapter can use a different language from the main publication. Explicit direction on a supported paragraph or other block still applies within that chapter.

Use **Insert page break** to start the next block on a new page. **Page layout** shows the remaining blank area before the break. The writing view and scrolling **Book preview** show a labeled marker. Book preview also previews the linked contents and continuous reading flow. EPUB import keeps supported explicit page breaks editable, and EPUB, Word, and print exports carry those boundaries into the output. A reflowable EPUB’s page count depends on the reader’s screen and text settings.

**Page layout** uses the supported line heights and first-line indents inherited from EPUB chapter containers. A paragraph with its own spacing can override the chapter style.

At commit `82d16348`, a local Chromium test opened a 30.8 MiB illustrated Word manuscript, supplied a test author and exported a reflowable EPUB. All 94 manuscript images matched the source bytes in the EPUB and again in the reopened six-section Studio project. The Word file thumbnail was excluded. The preview check sampled the cover and one interior diagram.

A second export from the same build (SHA-256 prefix `13a1b167d41b`) contained 150 tables, 94 image references and 86 internal links. All internal destinations and image paths resolved. EPUBCheck 5.4.0 reported no errors or warnings. Kindle Previewer 4.0.5 converted that EPUB with Enhanced Typesetting, zero errors, zero reported quality issues and no notices. The KPF contained a byte-identical EPUB. These checks cover local conversion. External link availability, every page's appearance on devices and KDP acceptance remain unverified.

Amazon Kindle Previewer 4.0.5 converted the Studio test book *Coastal records* (a preface and 585 chapters) to KPF with Enhanced Typesetting and zero errors. Its tablet view opened at the first chapter and showed the title page and preface in the contents. For *The Tidal Atlas*, the same converter processed a Studio EPUB with an embedded JPEG cover and reported zero errors and zero notices. KDP submission is a separate step.

For *Expedition report* at commit `b29d8dcb`, EPUBCheck 5.4.0 reported no errors or warnings. Kindle Previewer 4.0.5 converted the EPUB to KPF with Enhanced Typesetting, zero errors and zero quality issues. It issued notice W14016 because the test book had no cover. The EPUB embedded in the KPF matched the download byte for byte. Its three subheading links lead to different passages, including two titled “Readings”. This checks the EPUB destinations and conversion, without verifying navigation on a Kindle device. To reproduce the input, run the Book Studio browser test named `publishes distinct subheading links` and use its `expedition.epub` output file.

A local Chromium check of **Download Kindle files (ZIP)** on the 25-section anthology reopened the ZIP as a separate manuscript. The cover bytes, all 25 outline titles and all five opening quotations survived. Studio uses the editable heading for the outline when reopening a retained title page. All 126 links in the extracted EPUB navigation resolved to their files and, where present, unique anchors. EPUBCheck 5.4.0 reported no errors or warnings. Kindle Previewer 4.0.5 converted the extracted EPUB (SHA-256 prefix `d4214c61`) with Enhanced Typesetting and zero errors. The KPF contained a byte-identical EPUB. The conversion log still flagged the 396 × 610 px cover with notice W14019. This test did not submit a book to KDP.

A follow-up check at `21a22387` promoted three numbered paragraphs to chapter headings and exported 28 outline sections. Five linked title and subtitle pairs shared XHTML files. All 129 navigation links in the one-cover EPUB (SHA-256 prefix `5742a55e`) resolved, and the archive contained one copy of the cover. Both rebuilt and one-cover EPUBs passed EPUBCheck 5.4.0. Kindle Previewer 4.0.5 converted the one-cover file with Enhanced Typesetting, zero errors and zero reported quality issues. The individual conversion log still included notice W14019 for the 396 × 610 px artwork. The embedded EPUB matched the input byte for byte. This check covers local conversion only.

At commit `e2a20f68`, a Chromium run of **Download Kindle files (ZIP)** used a six-section Word book with its own Contents page. The embedded cover matched the separate PNG byte for byte and appeared in no reading file. The six reading files included the manuscript’s Contents once. All 94 media files matched the source bytes and all 77 internal fragment links resolved. Studio reopened the ZIP with four numbered chapters after the two front sections.

EPUBCheck 5.4.0 reported no errors or warnings for the bundled EPUB (SHA-256 prefix `d04324c03d44`). Kindle Previewer 4.0.5 converted those exact bytes to KPF with Enhanced Typesetting, zero errors, zero reported quality issues and no notices. The KPF contained a byte-identical EPUB. This local conversion leaves device appearance, external link availability and KDP acceptance unverified.

At `ca56e2f3`, a compacted Word glossary exported through Studio and a separate test EPUB containing 150 Word tables both passed EPUBCheck 5.4.0 and Kindle Previewer conversion with Enhanced Typesetting. Both had notice W14016 because the samples omitted covers. The 150-table test used the shared EPUB adapter with the illustrated profile and English specified. Reimport preserved cell text, spans, column widths and row settings. At 360 CSS pixels, Chromium, Firefox and WebKit showed no horizontal overflow, though the eight-column table broke some words into very short fragments. Check wide tables visually before publishing.

On Windows, the packaged Previewer 4 app exposes `kindlepreviewer4.exe`. Extract the ZIP, create an empty output folder, then run `kindlepreviewer4.exe manuscript.epub --convert --output output`. Check both `Summary_Log.csv` and the individual log in `Logs` for notices.

In a separate local test at commit `9fa1cfd0`, **Export EPUB** rebuilt a publisher EPUB as 25 reading files. Reopening it in Chromium preserved the text, measured paragraph positions, alignment and image dimensions across all 272 A5 pages. The 123 original navigation entries retained their order, labels and destination text after whitespace normalization. Studio added an opening-pages entry and two navigation landmarks. A5 pagination describes Studio's print layout. Kindle readers reflow the book.

EPUBCheck 5.4.0 reported no errors or warnings. Kindle Previewer 4.0.5 converted that same EPUB to KPF with Enhanced Typesetting and zero errors. Its conversion log included **W14019 (cover too small)** for the 396 × 610 px embedded cover. Check the conversion log even when the summary shows zero errors. Studio keeps the original artwork until you replace it. The separate Previewer quality check exited without a report. A local check resolved all 126 navigation links and both image references. This book had no footnote references.

In Previewer's portrait tablet view, the converted book opened at the prologue. The contents links for the centered title page, opening pages and chapter 5 reached their intended destinations. With Bookerly at size 4, four centered quotations and all four separators appeared on the first screen. The fifth quotation occupied the next screen and the introduction started on a fresh screen. At size 3 the fifth quotation split across screens. The EPUB contains a forced break only after the fifth quotation in this sequence. Check the actual reading view at several sizes before relying on a print layout.

To tighten a group of opening quotations, select the quotations and their separators together. Open **Paragraph spacing and indents**, enter **4** in both **Space before (pt)** and **Space after (pt)**, check **Keep lines together**, then choose **Apply spacing**. Leave mixed indent and line-height fields blank to preserve them. This edits the selected paragraphs, so save a separate project copy if you want to keep the print spacing.

In a second export of the same test book, those settings kept all five quotations and four separators on one portrait tablet screen at Bookerly sizes 3 and 4 in Kindle Previewer 4.0.5. The introduction began on the next screen at both sizes. EPUBCheck passed. The setting asks the reader to keep each paragraph together. Larger fonts and smaller screens can still spread the group over multiple screens.

The source EPUB had no declared cover. Studio marked the first image as the cover and retained its original placement after the title. In the regular export, Previewer showed the artwork at location 1 and again after the title. With **Export Kindle EPUB with one cover**, the portrait tablet preview showed one cover, the centered title and then the contents. Both PNG files matched the original bytes and the reading text matched after whitespace normalization. EPUBCheck passed and Previewer converted the file with Enhanced Typesetting. The small-cover notice remained.

A later test renamed a local copy of the same book, downloaded both preview editions as Kindle ZIPs and reopened each with 25 sections. The original-layout edition kept the printed text, navigation file and artwork. EPUBCheck 5.4.0 reported the same 31 errors and one warning on the source and that edition. The rebuilt one-cover edition passed with no errors or warnings. All 123 original contents labels remained in order, with one extra Opening pages link. All 124 destinations resolved. The optional repaired edition of the original book moved 30 dividers, removed one remote font stylesheet import and added a navigation title. It reopened with 25 sections. All 123 original contents labels and destinations matched in order, and every link resolved. Only the reading XHTML and navigation XHTML changed. EPUBCheck 5.4.0 reported no errors or warnings for this copy. Kindle Previewer 4.0.5 converted that repaired file with Enhanced Typesetting but logged W14016 because the publisher had not declared the cover. A separate **Kindle · repaired layout** download (SHA-256 prefix `eb43c387`) reused the existing PNG as the declared cover. The title page retained its text without the image. All 123 navigation links still resolved and both PNGs matched the original bytes. EPUBCheck reported no errors or warnings. Previewer converted this file with Enhanced Typesetting, zero errors and zero reported quality issues. The individual log reported W14019 for the small 396 × 610 px image. A separate test replaced both placements with a 1,600 × 2,560 px sample JPEG. The repaired Kindle edition reopened with all 25 sections. EPUBCheck passed and Previewer converted it with Enhanced Typesetting and no notices in the individual log. The original artwork was unchanged in the source book. These checks do not establish KDP acceptance.

**Check a local EPUB round trip.** After `pnpm build`, run
`node scripts/check-book-roundtrip.mjs "path/to/book.epub" "opening phrase"`.
Use a trusted book with a distinctive phrase in an editable paragraph.
By default the checker uses the section open after import. To check a
different section, add its exact, unique outline title as the third argument.
For example, run `node scripts/check-book-roundtrip.mjs "path/to/book.epub" "a line from the epigraph" "Opening pages"`.
The [diagnostic](../scripts/check-book-roundtrip.mjs) uses headless Chromium
and a local server on port 4293. It prefixes the first line of the matching
paragraph in a disposable copy, saves a project and exports with the
original layout. Each download opens in a fresh browser context. The
source file stays untouched.

The check compares each reopened A5 page with the edited manuscript in
Studio. It checks visible text, selected block positions, margins, padding,
indents, typography, page sizes and image dimensions. It permits one insertion
in one HTML or XHTML entry, either `Edited ` or `<span>Edited </span>` for a
separate plain run. Every other uncompressed byte must match, including
within that entry. Books that require package repairs, metadata changes or
other markup changes can fail this strict check.

On build `166b68ec` in Chromium 151.0.7922.34, separate edits to a local
anthology's title section and opening quotes each passed. Both edited
copies produced 253 matching A5 sheets across the manuscript, saved project
and reopened EPUB. This measures Studio's consistency after an edit.
Kindle Previewer and physical readers can paginate differently.

### Reopen a book after editing it in Word

To open a complete book, drop the DOCX on **Drop or open manuscripts or PDFs**. Studio opens a new project and uses the bookmarks it wrote during Word export to recover sections, including chapters that start with Heading 2 or an untitled paragraph. When the linked contents still match, Studio restores the title page and publishing details. It can also recover nested navigation from plain linked entries and match an unchanged title-page picture to the EPUB cover. Check **Book details** and **Import notes** before publishing.

If another application changes the artwork or removes bookmarks, check the cover and chapter boundaries. Extra prose added to the contents list stays editable in the manuscript. Check for a duplicate contents page before exporting. Page breaks can move with fonts and paragraph spacing. Keep the original project file for the retained EPUB source and Studio settings.

### Read feedback from a Word file

Expand **Word comments** before adding a chapter, or choose **Read Word feedback** in the left column after opening a DOCX or adding a chapter. Expand the comments under each filename to see the original quoted passage when available, authors, replies and resolution status. These are read-only snapshots in plain text. Editing the manuscript does not move the quotes or update Word.

Keep the original DOCX. Closing the manuscript or reloading Studio clears the feedback. Only the thread count goes into the import notes. Comment text and reviewer names stay out of the saved project and publication.

### Choose a version of a reviewed Word manuscript or chapter

Drop or open a DOCX with tracked changes to see **Review Word manuscript** before Studio creates a new book. Each file has its own choice. **Skip file** or Escape skips just that file and continues with the rest. Studio builds the chapter outline from the selected version.

In this dialog or **Import Word chapter**, expand **Review edits** to inspect the author and affected text for supported insertions, deletions and formatting changes. **Apply tracked edits** is the default. **Use wording before edits** restores the earlier text and supported formatting for the whole file. When adding chapters to an existing book, choose the version before splitting by heading. Changing versions clears the split selection so you can check the headings again.

A ¶ between two snippets marks a tracked paragraph break. Accept an inserted break to keep two paragraphs or reject it to join them. Accept a deleted break to join the paragraphs or reject it to keep them separate. This works for adjacent ordinary body paragraphs. Check more complex changes involving lists, headings or section boundaries in Word.

For independent inserted or deleted table rows, Studio shows the source cell values and whether the row will be kept. Reject a row deletion to restore the row and its matching deleted text. Accept a row insertion to keep the row and its matching inserted text. You can then change individual cell decisions. Omitted rows hide their cell edits. Tables with vertical merges or an inconsistent grid may still require review in Word.

Only the selected version becomes editable. For a mix of decisions, choose **Accept** or **Reject** beside each edit. Accepting a deletion removes the text. Rejecting a deletion keeps it. The two whole-file options reset every decision. The import notes record the totals for mixed choices. Keep the original DOCX for review history. If Studio detects a revision it cannot reverse, such as an unsupported structural change, it warns you and withholds the earlier version. You can skip the file or continue with the standard import and check the conversion notes.

### Add Word chapters to an existing book

**Import Word chapter** brings a `.docx` into the current manuscript. The default adds the document body as one chapter. If the file uses top-level **Heading 1** paragraphs, select **Split at Heading 1** to see the proposed chapters in reading order. Opening material before the first heading gets its own chapter. This option follows Heading 1 even if the file contains Studio bookmarks. Lower-level headings, lists, tables and supported images stay with their chapter. Review the conversion notes and choose **Add to manuscript**.

Supported Word footnotes stay editable in their chapter and appear on the page where they are first referenced. Word export keeps them as native notes. If two imported chapters each start at footnote 1, Studio numbers their separate notes in reading order. Older projects keep their stored chapter data. Recovering sections into a new copy separates reused local note numbers and stops if a cross-chapter reference could point to either definition. Headings that share one note stay together during import so the same note can still serve both references.

In **Write**, place the cursor after the words you want to cite and choose **Insert footnote**. Selecting text first adds the reference after the selection and preserves the words. Type in the note, then choose **Back to reference** to keep writing. To revisit a note, click its numbered reference or move the cursor next to the number and choose **Edit footnote**. When the note and its references share one chapter, **Remove footnote** removes them together. Undo restores them.

**Export EPUB** gives each footnote a link back to the passage that cites it. If you reopen the EPUB in Studio, the note stays editable and the generated return link stays out of the manuscript.

Studio also opens supported numbered EPUB 3 footnotes as editable notes, including references that point to another chapter. **Back to reference** returns to the marker you followed. Import notes explains the numbering change. The retained original EPUB preserves the publisher’s markers and layout.

For a correction to an existing note, choose **Export EPUB with original layout**. Studio distinguishes note text from matching body text, keeps the original numbering and return links, then reopens the file to check the result. If several notes still match equally well, Studio keeps your draft and stops the export. Use **Export EPUB** when adding or removing notes.

In a new manuscript, **Replace empty Chapter 1** uses the starter chapter’s place for the import. Clear it to keep that blank chapter. In a split chapter, edit the first heading directly to rename it in the chapter list and table of contents. Keep the original Word file for review threads, page-specific layout and other content identified in the import notes.

**Close tab** closes the current saved manuscript, including the last one. Closing the last tab takes you to **Your manuscripts**. Select a saved draft to reopen it, start a new manuscript, drop files or choose **PDF Studio ↗**. Reloading this page keeps the library open. Closing ends that editor's undo history. The saved book stays in the browser.

**Library** lists the drafts stored in this browser’s IndexedDB. It also lets you start another manuscript. Open it with the keyboard, then use Tab to reach saved drafts or **New manuscript**. Escape or **Close** returns focus to **Library**. Opening another manuscript from the Library focuses its tab. Chapter text, formatting, order and metadata save together. Wait for **Saved locally** before closing. If another browser tab saves a newer revision while you are editing, **Compare drafts** shows the saved snapshot alongside your unsaved changes. Use **Show edits** for chapter details. Closing the comparison leaves both drafts untouched. Choose **Save as local copy** to keep your edits in a separate manuscript. The editor keeps its undo history. Once the copy has finished saving, both drafts are available in Library. **Recovery copy** identifies the separate draft in Library and on its tab when another open manuscript shares its title. This local label leaves the title and exported files unchanged.

To combine changes from two tabs, choose **Save as local copy** in the tab with the conflict and wait for **Saved locally**. From that recovery copy, choose **Library → Combine with original**. The comparison reads the original as saved when you open the dialog.

A dash in a checkbox means you selected individual changes within that paragraph or section. A check mark means you selected the entire item.

Choose **Restore saved section** to take a whole section from the original. To keep edits from both drafts within a chapter, open **Show edits** and select individual paragraphs or other blocks. **In the copy** shows the selected text or removal. Each selected block includes all its formatting and nested content. A list or table is one block.

When a paragraph or heading contains several separate text changes, expand **Choose wording**. Press Space on a focused checkbox to select or clear a phrase. Clearing the last phrase keeps the choices open. **Hide edits** followed by **Show edits** brings back any selected phrases. Select the saved phrases you want and review **In the copy** before opening the result. The rest keeps the current wording. Choosing the whole block replaces individual wording choices. If the formatting boundaries, links or inline objects differ, the comparison is too large, or the browser lacks word segmentation, choose the whole block instead.

Selecting the whole section clears its individual choices. Chapters involved in a split or merge still restore together. Unselected blocks and book details come from the recovery copy. Choose **Open combined copy** to create a third manuscript. Both sources remain in Library. The link to the original stays in this browser and is available for new conflict copies.

If a local write fails, keep the tab open. Choose **Save project file** to download the current manuscript as a backup. If the Library is connected, **Retry local save** retries the latest edits without requiring you to change the manuscript. A failed recovery copy retries under its own ID, leaving the newer original intact. Wait for **Saved locally** before reloading.

To work without a connection, open **Library → Make Studio available offline** while online. After Studio confirms it is ready, you can close the tab and return to the same website address in the same browser profile. Writing, local projects, Word chapter import, book preview and EPUB and Word exports run on the device. Images embedded in the manuscript travel with it. Media linked to another website can still require a connection. The offline copy is available on the production site in browsers that support service workers. Keep a project file as a separate backup.

**Save project file** downloads an editable `.fbook` with the manuscript, its metadata and its embedded illustrations. Opening it creates a separate local copy and keeps the book's publication identifier. Use the file to move between devices, browser profiles or the hosted and local versions. Large illustrated backups can take longer to open and need enough device memory. You can cancel while Studio reads the file. Clearing the site's storage removes browser drafts. Linked online resources still need their original hosts.

Opening **Library** checks whether the offline copy still contains the launch page, editor and publishing files. If any are missing, reconnect and choose **Repair offline copy**. Studio downloads the missing files and checks again. It leaves your local manuscripts alone. This check verifies file presence, not the contents of your drafts. If the app cannot open offline, reconnect and open the same address first.

When a newer offline copy finishes downloading, it takes over after you close all Book Studio tabs. An open manuscript can keep using the editor and exporters it started with.

## Work with PDFs

**PDF Studio ↗** opens a separate app in a new browser tab. Choose **Open PDF** there to pick a file. Switch back to your original Book Studio tab to continue with the same manuscript and undo history.

If you cancel the password prompt with **Escape** or **Cancel**, keyboard focus returns to **Choose a PDF** or **Open PDF**, whichever you used. You can press **Enter** to choose another file. A failed file open also lets you retry from the same button.

To jump within a PDF, type a page number between the arrows and press **Enter**. Pages count from the first sheet, including any cover. Press **Escape** to cancel. If the number is outside the document, the page stays in place and the valid range appears below the controls.

You can also drop a PDF on Book Studio or choose it with the file picker. Select **Open in PDF Studio** to send that file to the new tab.

Use **Draw signature**, **Add text**, or **Highlight** on the original pages. **Add image** places a scanned signature or stamp. Drag the image to position it and use its handles to resize it. Full-color stamps require browser support for canvas in a web worker. When this is unavailable, **Trace signature** converts a cropped PNG or JPEG of dark ink on white or transparent paper to black vector outlines. Choose a file up to 8 MiB. Review the result before downloading because faint strokes, colors and background details can change. You can drag, resize or undo the signature. Fill existing AcroForm fields in **Read** mode. **Download PDF** saves a new copy with those annotations and field values. The original page text and graphics stay in place. PDF Studio handles files locally.

Enter the PDF's password when prompted. Downloads retain the encryption and still require the password. When a protected PDF allows form filling and restricts annotation editing, the existing form fields remain editable. PDFs with certificate signatures or permissions that forbid editing and form filling open read-only. **Draw signature** and **Add image** place visible marks. Creating certificate signatures and changing text already drawn on the page are separate capabilities.

Use **Undo** and **Redo** to step through annotation edits in the open PDF. Each file starts a fresh editing history when opened.

**Unsaved changes** means edits are still in memory. Switching to Book Studio opens a separate tab and keeps the PDF open. Choose **Download PDF** to save an edited copy. The indicator clears when the download starts. Check that your browser finished the download before closing, especially if it asked where to save the file.

**Close PDF** returns to the file picker in the same tab. If the PDF has changed since opening or starting the last download, Studio asks before discarding changes. Cancel to keep editing.

## Run locally

From the repository, install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev` and open `/book-studio.html` at the displayed address. Use the same hostname and port on subsequent visits. The site also builds as static files with `pnpm build` followed by `pnpm exec vite build`.

Book-specific state and publishing code live under `examples/react-app/src/book-studio`. The application uses FountainJS's public editor, React, DOCX and EPUB entry points. The browser journey in `tests/browser/book-studio.spec.ts` exercises authoring, reordering, recovery, preview, project reopening and the downloaded books.
