# FountainJS Book Studio

[Open Book Studio](https://eddolo.github.io/fountainjs/book-studio.html) from the website's primary navigation. The first visit opens a blank manuscript. Return to the same address in the same browser profile to resume it.

1. Enter the book title, author and language under **Book details**. These supply the title page and EPUB metadata.
2. Type a section title and write in the FountainJS editor. Use **Add chapter** or the **+** beside **Front matter** for additional sections. On a phone, open **Manuscript outline** to switch sections or add front matter. On a larger screen the outline scrolls independently. **Move up** and **Move down** change the reading order within each group.
3. Open **Page layout** to see complete sheets, including blank space, margins, and chapter and manual page breaks. Use the outline to jump to a section. Choose A4, A5, Letter, 6 × 9 in, or **Custom…**. **Fit page** shows a whole sheet, and **Fit width** makes the text larger. **Print / Save PDF** prints those sheets at the selected size. In the browser print dialog, select the same paper size if prompted and turn off browser headers and footers.
4. Download a reflowable EPUB or a Word document. Where the adapter reports conversion changes, review them before downloading. Check the finished EPUB in [Kindle Previewer](https://kdp.amazon.com/en_US/help/topic/G202131170) before submitting it to KDP. Amazon performs its own conversion and acceptance checks.

In **Write**, choose **Show pages** to keep that print preview open while editing. The preview refreshes after a pause in typing and keeps the last sheets on screen while it updates. On narrow screens it appears below the editor. Printing is available when the preview reflects the current draft.

If a linked illustration fails to load, the page preview shows its alternative text and reports how many images are missing. Choose **Retry missing images** once the source is reachable. Printing becomes available again after the preview has rebuilt the pages.

Select a chapter in the table of contents inside **Page layout** to jump to that chapter's first page.

Choose **Custom…** under **Paper size** to set the width, height, and all four margins in millimetres or inches. **Custom paper settings** lets you edit a saved size. Studio remembers those settings even when you switch to a preset. The custom size applies to the page preview, PDF and Word. A reflowable EPUB uses the reader's screen and text settings.

Turn on **Mirror margins for facing pages** in the custom settings to enter an **Inside margin** for binding and an **Outside margin**. The inside margin is on the left of the first sheet and on the right of the second. The preview, PDF, and Word export carry that page setup. Print services specify their own margin requirements. [KDP trim and margins guide](https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6)

**Export Word document** uses the paper setup selected in **Page layout**. Standard sizes use 22 mm margins. When you open a Word file as its own manuscript, **Original Word paper** keeps the source dimensions, orientation, and margins if the file has one section with explicit nonnegative margins and no gutter. Choose a standard size at any time and switch back to **Original Word paper** to restore the source setup. The choice and the original setup travel with the saved `.fbook`. Chapter starts and manual page breaks carry over. Word and LibreOffice paginate the editable content using their own font metrics.

Supported Word running headers and footers appear in **Page layout** and **Print / Save PDF**, including distinct first and even pages and automatic page counts. Studio counts the manuscript sheets it generates, including the title and contents pages. Word exports keep editable running text and let Word recalculate the page fields. The scrolling **Book preview** shows the reading text without running headers and footers.

Use **Page layout → Page numbers** to add a number or **Page X of Y** to the footer. **Outside edge** puts the number on the right of odd sheets and on the left of even sheets. You can hide the number on the first sheet while keeping it in the count. The settings travel with the project, and imported page-number fields take precedence over generated numbers.

For a paperback with a separately uploaded cover, set **Page layout → Print contents → Paperback interior (no bleed)**. The page preview, PDF and Word export begin with the interior title page and retain its artwork. The setting travels with the project. **Book preview** and EPUB still include the ebook cover. Studio checks the no-bleed margins against its projected page count, rounded up to an even number for KDP. Check the final PDF’s page count and confirm that your chosen trim size, ink and paper meet KDP’s submission requirements. [KDP paperback submission guidelines](https://kdp.amazon.com/en_US/help/topic/G201857950)

Place the cursor in a paragraph or heading, or select several, then choose **Paragraph spacing** in the writing toolbar. Set space before and after in points. For line height, use **Normal**, a multiplier such as `1.5`, or a fixed height such as `18 pt`. Blank fields keep the current values. One undo reverses the whole operation.

The EPUB includes a linked contents page after the title page. It also identifies that contents page and the first chapter after front matter for readers that support navigation landmarks. Moving a chapter changes its place in the contents and, when applicable, the start-of-text destination. Kindle sets its own opening location during conversion. See [Amazon's navigation guidelines](https://kdp.amazon.com/en_US/help/topic/GY3AD8C6C6GAG42N).

Each chapter and front-matter section gets its own reading file in the EPUB. The title page, packaging files and embedded images also count toward the 1,200-file archive limit. Text-heavy and image-heavy books can reach the byte or document-structure limits first. The editable `.fbook` preserves the full project if export reaches a limit.

## Manuscripts and backups

On a wide screen, drag either divider to resize the chapter outline or book details. Focus a divider and use the arrow keys to resize by keyboard. Double-click a divider to restore its default width. Studio remembers the widths on this browser and stacks the panels on phones.

Choose a JPEG or PNG of up to 4 MiB under **Book details → Book cover**. The image travels with the project and appears in book preview. The EPUB identifies it as the internal cover in the package manifest. KDP collects the store listing cover separately. [Amazon’s cover guidelines](https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX)

Drop files on **Drop or open manuscripts or PDFs**, or click it to choose one or several files. EPUB, DOCX, Book Studio projects, Markdown and plain text open in separate manuscript tabs. Book Studio lists any file it could not import and continues with the rest. PDFs selected together appear as separate actions for PDF Workspace. Switch back using the manuscript titles above the editor. Each tab keeps its draft and chapter undo history while open. **Close tab** becomes available after local saving finishes. The Library keeps saved manuscripts after you close a tab or reload.

The Library loads the latest saved copy when you open a manuscript that is closed. If the last manuscript cannot be read, Studio resumes the newest readable draft and keeps the unreadable entry in the Library. You can continue saving and open your other manuscripts.

Reloading Book Studio in the same browser tab restores the manuscript tabs in order and resumes the last chapter you had open. Other manuscripts load from local storage when you select their tabs. Close a saved manuscript tab to remove it from this workspace while keeping it in the Library. Keyboard focus moves to the next active manuscript tab or to **Library** when only one manuscript remains. If a close is waiting for another manuscript to load and the current draft has unsaved edits, the draft stays open so you can finish saving. Undo history starts fresh after a page reload.

**Import notes** keeps EPUB and Word conversion messages with each source filename, including Word chapters added to an existing manuscript. The notes stay available in the Library and saved `.fbook` files after reopening. Reader previews and published files leave them in the author’s project.

You can also drop a manuscript directly on the writing surface. EPUB chapters follow the file's reading order. Studio accepts EPUB archives up to 8 MiB. Supported stylesheet settings, including alignment, emphasis and indents, remain editable. If a reflowable EPUB includes a centered illustrated title page before its first explicit page break, Studio can keep that page and its portrait artwork ahead of the contents. A recognized title page stays in place through Book preview and EPUB export. Check **Import notes** for conversion details and keep the original EPUB for the full stylesheet. Dropping a Word file starts a separate book. Use **Import Word chapter** to add it to the book you already have open.

**Download original EPUB** retrieves the exact file imported into this manuscript. New EPUB imports keep the source in the browser's Library and in saved `.fbook` project files, including its original XHTML, complete stylesheets, images, navigation and metadata. **Export EPUB** builds the edited edition from the supported document content. An imported book that stores its illustrated opening and main text in one reading file can be split at its highest-level headings for editing and export.

Open **EPUB preview** on an imported book to switch between the imported file and the verified edited edition. **Contents** follows the book’s EPUB 3 or EPUB 2 table of contents. You can also select a **Reading file** directly or follow links within the book, including footnote references and their return links. **Download this EPUB** saves the edition on screen. The preview loads packaged XHTML, styles, images, and fonts locally and omits scripts and external resources from the book. Its browser layout may differ from an ebook reader’s pagination.

Choose **Export EPUB with original layout** after correcting text or applying bold, italic, underline, strikethrough, subscript, or superscript. You can remove those formats from whole passages or selections in identifiable, attribute-free XHTML tags or spans carrying only an underline or strikethrough style. More complex styles, stylesheet rules, and tags carrying IDs may require **Export EPUB**. You can add paragraphs, remove blanks or ordinary prose paragraphs, and change paragraph and heading alignment and spacing at uniquely identifiable source locations. Prose removal also works inside quotations. Enter can split an ordinary paragraph, including within a quotation, while retaining its source styles. Backspace can join adjacent paragraphs with matching source attributes. Studio checks that the edited EPUB reopens as the current manuscript. A join across a source comment or other intervening markup requires **Export EPUB**. A paragraph with a bookmark, internal link, source comment, or specialized markup requires **Export EPUB** instead. Studio can update plain-text title, author, language, and description in the EPUB package. Those fields describe the book in reading libraries. An illustrated title page is editable manuscript content and keeps its existing design and text. Studio leaves untouched archive parts byte-for-byte intact and reopens the candidate to verify the edited manuscript.

If words repeat in the book, Studio compares the original paragraph or heading and its surrounding passages to locate the edit. Original-layout export stops when several equally good source locations remain, the EPUB signature would become invalid, or a metadata change would discard source markup or change how the manuscript opens. The draft remains available. Use **Export EPUB** for broader formatting, cover, or structure changes.

Studio can apply emphasis and other supported typography across several existing XHTML spans, including a selection that contains a text correction. The correction must fit in one identifiable source text node. When the full paragraph matches the source, Studio can include whitespace between styled spans without rewriting the original spacing or line breaks. The surrounding tags, styles, and unchanged entity spelling stay in the file. Removing typography still requires identifiable source formatting tags. Text replacements or link changes spanning several source spans may require **Export EPUB**.

To change a web or email destination, place the caret in the existing link, choose **Add or edit link**, and save. Studio can write the new address onto the same original anchor when the edit covers the whole link. You can also add links to unlinked text or remove a plain link. Existing in-book links and contents stay in the original archive. Relative book links, anchors carrying additional meaning when unlinked, and changes to part of an existing destination may require **Export EPUB**.

An imported EPUB can link several contents entries to headings within the same reading file. Studio reads EPUB 3 navigation documents and older EPUB 2 NCX contents. Open **Imported contents** in the sidebar and select an entry to move the writing cursor to its bookmark. **Book preview** also displays the nested links. When a section falls between a linked contents heading and one of its subentries, Studio adds its link within that group in reading order. Preview and EPUB show imported labels as written. Word exports include the indented contents and use native links to the relevant headings.

When a chapter move separates a subentry from its group, Studio moves that link to the nearest level that follows the reading order. Review the nesting change before downloading the EPUB or Word edition. The imported contents tree stays in the draft.

Studio keeps each imported EPUB chapter's declared language and reading direction in the writing view, **Book preview**, saved `.fbook` projects, and EPUB export. A chapter can use a different language from the main publication. Explicit direction on a supported paragraph or other block still applies within that chapter.

Use **Insert page break** to start the next block on a new page. **Page layout** shows the remaining blank area before the break. The writing view and scrolling **Book preview** show a labeled marker. Book preview also previews the linked contents and continuous reading flow. EPUB import keeps supported explicit page breaks editable, and EPUB, Word, and print exports carry those boundaries into the output. A reflowable EPUB’s page count depends on the reader’s screen and text settings.

**Page layout** uses the supported line heights and first-line indents inherited from EPUB chapter containers. A paragraph with its own spacing can override the chapter style.

Amazon Kindle Previewer 4.0.5 converted the Studio test book *Coastal records* (a preface and 585 chapters) to KPF with Enhanced Typesetting and zero errors. Its tablet view opened at the first chapter and showed the title page and preface in the contents. For *The Tidal Atlas*, the same converter processed a Studio EPUB with an embedded JPEG cover and reported zero errors and zero notices. KDP submission is a separate step.

**Import Word chapter** brings a `.docx` into the current manuscript. The default adds the document body as one chapter. If the file uses top-level **Heading 1** paragraphs, select **Split at Heading 1** to see the proposed chapters in reading order. Opening material before the first heading gets its own chapter. Lower-level headings, lists, tables and supported images stay with their chapter. Review the conversion notes and choose **Add to manuscript**.

Supported Word footnotes stay editable in their chapter and appear on the page where they are first referenced. Word export keeps them as native notes. Headings that share one note stay together during import so the same note can still serve both references.

In **Write**, place the cursor after the words you want to cite and choose **Insert footnote**. Selecting text first adds the reference after the selection and preserves the words. Type in the note, then choose **Back to reference** to keep writing. To revisit a note, click its numbered reference or move the cursor next to the number and choose **Edit footnote**. When the note and its references share one chapter, **Remove footnote** removes them together. Undo restores them.

**Export EPUB** gives each footnote a link back to the passage that cites it. If you reopen the EPUB in Studio, the note stays editable and the generated return link stays out of the manuscript.

Studio also opens supported numbered EPUB 3 footnotes as editable notes, including references that point to another chapter. **Back to reference** returns to the marker you followed. Import notes explains the numbering change. The retained original EPUB preserves the publisher’s markers and layout.

In a new manuscript, **Replace empty Chapter 1** uses the starter chapter’s place for the import. Clear it to keep that blank chapter. In a split chapter, edit the first heading directly to rename it in the chapter list and table of contents. Keep the original Word file for review threads, page-specific layout and other content identified in the import notes.

**Library** lists the drafts stored in this browser’s IndexedDB. It also lets you start another manuscript. Open it with the keyboard, then use Tab to reach saved drafts or **New manuscript**. Escape or **Close** returns focus to **Library**. Opening another manuscript from the Library focuses its tab. Chapter text, formatting, order and metadata save together. Wait for **Saved locally** before closing. If another browser tab saves a newer revision while you are editing, choose **Save as local copy** to keep your edits in a separate manuscript. The editor stays open with its undo history and both drafts are available in Library.

To work without a connection, open **Library → Make Studio available offline** while online. After Studio confirms it is ready, you can close the tab and return to the same website address in the same browser profile. Writing, local projects, Word chapter import, book preview and EPUB and Word exports run on the device. Images embedded in the manuscript travel with it. Media linked to another website can still require a connection. The offline copy is available on the production site in browsers that support service workers. Keep a project file as a separate backup.

**Save project file** downloads an editable `.fbook` with the manuscript, its metadata and its embedded illustrations. Opening it creates a separate local copy and keeps the book's publication identifier. Use the file to move between devices, browser profiles or the hosted and local versions. Large illustrated backups can take longer to open and need enough device memory. You can cancel while Studio reads the file. Clearing the site's storage removes browser drafts. Linked online resources still need their original hosts.

When a newer offline copy finishes downloading, it takes over after you close all Book Studio tabs. An open manuscript can keep using the editor and exporters it started with.

## Work with PDFs

Drop a PDF on Studio or choose it with the file picker. Select **Open in PDF Workspace** to open the selected file in a separate browser tab and keep the manuscript and its undo history. **Open PDF** in the header opens the workspace's own file picker page.

Use **Draw signature**, **Add text**, or **Highlight** on the original pages. **Add image** places a scanned signature or stamp. Drag the image to position it and use its handles to resize it. Image annotations require browser support for canvas in a web worker. Fill existing AcroForm fields in **Read** mode. **Download PDF** saves a new copy with those annotations and field values. The original page text and graphics stay in place. PDF Workspace handles files locally.

Enter the PDF's password when prompted. Downloads retain the encryption and still require the password. When a protected PDF allows form filling and restricts annotation editing, the existing form fields remain editable. PDFs with certificate signatures or permissions that forbid editing and form filling open read-only. **Draw signature** and **Add image** place visible marks. Creating certificate signatures and changing text already drawn on the page are separate capabilities.

Use **Undo** and **Redo** to step through annotation edits in the open PDF. Each file starts a fresh editing history when opened.

## Run locally

From the repository, install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev` and open `/book-studio.html` at the displayed address. Use the same hostname and port on subsequent visits. The site also builds as static files with `pnpm build` followed by `pnpm exec vite build`.

Book-specific state and publishing code live under `examples/react-app/src/book-studio`. The application uses FountainJS's public editor, React, DOCX and EPUB entry points. The browser journey in `tests/browser/book-studio.spec.ts` exercises authoring, reordering, recovery, preview, project reopening and the downloaded books.
