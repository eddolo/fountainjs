# FountainJS Book Studio

[Open Book Studio](https://eddolo.github.io/fountainjs/book-studio.html) from the website's primary navigation. The first visit opens a blank manuscript. Return to the same address in the same browser profile to resume it.

1. Enter the book title, author and language under **Book details**. These supply the title page and EPUB metadata.
2. Type a section title and write in the FountainJS editor. Use **Add chapter** or the **+** beside **Front matter** for additional sections. **Move up** and **Move down** change the reading order within each group.
3. Open **Book preview** to read the assembled manuscript. The contents links jump to the chapters. **Print / Save PDF** uses the browser's print dialog.
4. Download a reflowable EPUB or a Word document. Where the adapter reports conversion changes, review them before downloading. Check the finished EPUB in [Kindle Previewer](https://kdp.amazon.com/en_US/help/topic/G202131170) before submitting it to KDP. Amazon performs its own conversion and acceptance checks.

## Manuscripts and backups

**Import Word chapter** lets you bring an existing `.docx` into the current manuscript. Review the conversion notes and choose **Add to manuscript**. The file body becomes one new chapter with its supported headings, lists, tables and embedded images. Rename it using the section title. Keep the original Word file for review threads, page-specific layout and other content identified in the notes.

**Library** lists the drafts stored in this browser’s IndexedDB. It also lets you start another manuscript. Chapter text, formatting, order and metadata save together. Wait for **Saved locally** before closing. Concurrent writes from a stale tab are rejected so it can save a project copy instead of overwriting newer work.

**Save project file** downloads an editable `.fbook`. **Open project** opens a separate local copy. Use project files to move between devices, browser profiles or the hosted and local versions. Clearing the site's storage removes browser drafts. Linked online resources still need their original hosts.

## Run locally

From the repository, install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev` and open `/book-studio.html` at the displayed address. Use the same hostname and port on subsequent visits. The site also builds as static files with `pnpm build` followed by `pnpm exec vite build`.

Book-specific state and publishing code live under `examples/react-app/src/book-studio`. The application uses FountainJS's public editor, React, DOCX and EPUB entry points. The browser journey in `tests/browser/book-studio.spec.ts` exercises authoring, reordering, recovery, preview, project reopening and the downloaded books.
