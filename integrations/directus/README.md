# Directus Data Studio integration

The Directus Data Studio HTML field passed [local qualification](#local-qualification-for-the-html-field) against [Directus v12.7.0](https://github.com/directus/directus/releases/tag/v12.7.0), revision `3e3bdddd20bc5f80200452d2b1aad4e3029c95e4`. The comparison uses the real Data Studio item form, authenticated API, SQLite and field metadata. The standalone container image is pinned by digest in [the browser audit](audit-stock.mjs).

## Editor contract

| Surface | Contract to retain | Upstream implementation |
| --- | --- | --- |
| HTML field | The registered interface is `input-rich-text-html` on a `text` column. Its form value is an HTML fragment or null. A rich edit emits `input`, and an empty editor emits null. Directus owns item Save. | [Registration](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/index.ts) · [Field component](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/input-rich-text-html.vue) |
| Authoring and source fidelity | Fields configure toolbar actions, link protocols, inline styles, custom formats and contributed extensions. Raw HTML editing and the markup-loss warning have separate paths. Immutable fields and comparison views have distinct behavior. | [Field source and upstream tests](https://github.com/directus/directus/tree/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html) |
| Assets and links | Media drawers and image selection use Directus file IDs, project URLs and settings. Saved asset references must reopen with the appropriate account permissions. | [Editor composables](https://github.com/directus/directus/tree/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/composables) |
| Review and lifecycle | Data Studio owns item Save, drafts, versions, revisions and preview. Its revision dialog supplies each field with one snapshot. The Fountain adapter compares the two snapshots when both belong to the same field and item in that dialog. | [Item form](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/modules/content/routes/item.vue) · [Comparison](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/views/private/components/comparison/use-comparison.ts) |

The separately registered Markdown field and Editor.js JSON block field have different storage contracts. This integration starts with the HTML field. [Other Directus interfaces](https://github.com/directus/directus/tree/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces)

## Try the interface on an existing HTML field

1. From the FountainJS checkout, run `node integrations/directus/build.mjs`. The build writes the interface package to `artifacts/directus-extension/`. Its `identity.json` records the source commit, build ID and SHA-256 of `index.js`.
2. On a local Directus 12.7.0 instance, mount that directory read-only at `/directus/extensions/directus-extension-fountain-html` and start the container with the mount in place.
3. On a test `text` field using `input-rich-text-html`, record the original interface and its options. Set `meta.interface` to `fountain-rich-text-html` using the Directus fields API. Open the item in Data Studio. The mounted field’s `data-fountain-directus-build` attribute should match `identity.json`’s `buildId`.
4. To roll back, restore the field’s original interface and options. Reopen the item in Data Studio and check the saved HTML. For a versioned collection, open an existing draft too. The switch changes field metadata and uses the same stored items and versions.

## Reproduce the first workflow

With the FountainJS checkout's dependencies, Docker and Playwright Chromium installed, run from the repository root. The audit uses a disposable container bound to loopback, generates its own credentials, and removes the container on exit.

```sh
docker pull directus/directus@sha256:f197911d949a37d882f781b0381955b851c86625435014cd67bdaf3eabcff2a7
node integrations/directus/audit-stock.mjs
node integrations/directus/build.mjs
node integrations/directus/audit-stock.mjs --paired
```

The stock audit creates a collection and a formatted item, signs in through the browser, edits a paragraph, undoes and redoes it, saves and compares the complete HTML with the API. A fresh signed-in browser reopens the record after the service restarts. Each run records the image ID and loaded stock editor chunk hash.

The handover audit changes only the field's interface metadata on the same item. It checks the mounted Fountain build ID and installed bundle digest, saves through Directus, restarts the service, then switches the field back and saves a further edit in the stock editor. Receipts and screenshots are written under `artifacts/directus-stock/` and `artifacts/directus-handover/`.

The [paired run with reopened editor captures](../../artifacts/directus-handover/31510dd9-e3ff-43bd-9dda-16acf4ed8729/report.json) retained the item heading and bold owner across all three saves. The receipt identifies the installed Fountain bundle by SHA-256 and the loaded stock editor chunk. [Fountain field](../../artifacts/directus-handover/31510dd9-e3ff-43bd-9dda-16acf4ed8729/fountain.png) · [Same item after rollback](../../artifacts/directus-handover/31510dd9-e3ff-43bd-9dda-16acf4ed8729/stock-rollback.png).

In the default desktop theme, the reopened heading, body, bold text and paragraph gaps matched stock on all nine recorded measurements. The same audit exercised a nullable HTML field in both editors. Two Enter presses preserved the intervening empty paragraph through save and reopen. Clearing the whole field saved `null`. Reopening that field and entering only U+200B preserved the character in the stored HTML.

## Local qualification for the HTML field

**All 57 workflows passed** for Directus 12.7.0 on desktop Chromium 151.0.7922.34. The frozen Fountain build came from `868171f`. Every contributing receipt matched the pinned Directus image, Chromium version, stock editor chunk hash, installed Fountain build ID, and Fountain bundle SHA-256. The extension-settings receipt was recorded earlier on the identical bundle.

| Workflows | Passed | Receipts |
| --- | ---: | --- |
| Structure through custom formats | 15 | [First batch](../../artifacts/directus-handover/2e3b08cf-02eb-4b1c-bd93-3454dafca0ad/report.json) |
| Table guides through HTML source editing | 15 | [First four](../../artifacts/directus-handover/6f44a1d4-878f-494a-a997-6125db88b271/report.json) · [Resumed from legacy emphasis](../../artifacts/directus-handover/9479a3f2-182b-43ef-97c6-f203863da95c/report.json) |
| Comment clipboard through image presets | 15 | [Third batch](../../artifacts/directus-handover/bf5c214d-cd18-4aad-a8d1-a66edbceedf2/report.json) |
| Toolbar through configured asset tokens | 11 | [First ten](../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/report.json) · [Asset-token rerun](../../artifacts/directus-handover/79b67636-5829-411b-822f-b65c94c8de56/report.json) |
| Installed extension options | 1 | [Same-bundle comparison](../../artifacts/directus-handover/66de968f-50cd-43b6-b970-d18da1cc75b5/report.json) |

| Gate | Verified behavior |
| --- | --- |
| Installation and rollback | The recorded bundle loaded in Data Studio. The same stored item reopened after a Directus restart and remained editable after restoring the stock interface. |
| Editing and stored HTML | The paired suite exercised the toolbar, editable structure, clipboard, formatting, links, images, media and supported legacy field options. Source review protected HTML outside the visual editor’s supported markup. |
| Asset access and review | Role checks covered collection-level asset permissions, access revocation, read-only fields and configured tokens. The app flows covered revisions, version conflicts and publication, public preview, shared drafts and field handoff. |
| Recovery | Authors used undo and redo, reopened saved items, recovered drafts and continued editing after switching back to stock. |

Custom Rules for per-file permissions require an entitled Directus instance. Private and named-draft previews require the application's own reader authorization. Third-party extensions with custom commands or specialized views require a corresponding adapter. Hosted staging and physical-device checks need those environments.

The two interrupted batches kept their completed workflows. The legacy emphasis test resumed after waiting for editor focus before applying Undo. The asset-token comparison resumed after resetting the shared fixture’s versioning setting, which the automatic draft workflow had enabled. Both fixes were in the audit harness.

[Published item preview](../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/fountain-published-preview.png) · [Two-author field handoff](../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/fountain-shared-draft.png) · [Editable item after rollback](../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/stock-rollback.png)

## Configure an HTML field toolbar

In Data Studio, open **Settings → Data Model**, select the collection and open its Fountain HTML field. On the **Interface** tab, use **Toolbar** to select controls, then save. The default includes Bold, Italic, Underline, Heading 1–3, numbered lists, bulleted lists, Clear formatting, Block quote, Link, Image, Horizontal rule, Edit HTML source and Full screen. Administrators can also enable Heading 4–6, Strikethrough, Subscript, Superscript, Inline code, Unlink, Undo and Redo. An empty selection of controls leaves the field editable.

The [paired Chromium workflow](../../artifacts/directus-handover/7b6786bb-966f-4dec-8437-6255931d49a7/report.json) applied each mark to a selected word, used the toolbar to undo and redo, and checked the complete stored HTML on both editors. In the [administrator screen](../../artifacts/directus-handover/7b6786bb-966f-4dec-8437-6255931d49a7/toolbar-settings.png), the administrator then enabled only Italic. An author reopened the item, removed that mark with the keyboard, regained editor focus and saved the remaining formatting intact. [Fountain toolbar](../../artifacts/directus-handover/7b6786bb-966f-4dec-8437-6255931d49a7/fountain-toolbar.png) · [Stock toolbar](../../artifacts/directus-handover/7b6786bb-966f-4dec-8437-6255931d49a7/stock-toolbar.png).

### Show a soft character limit

In the HTML field’s interface settings, open **Advanced** and enter a positive **Soft Length**. Authors see the remaining count in the lower corner of the field. It changes to the warning color below 10% remaining and the danger color below 5%. Authors can keep typing and save over the limit. Clear the setting to hide the count.

The stock field counts UTF-16 code units, so a calendar emoji uses two units. Backspace or Delete removes the whole emoji in one keystroke. Reproduce the stock and Fountain workflow with `node integrations/directus/audit-stock.mjs --soft-length` after building the extension.

On Directus 12.7.0 in Chromium, both editors saved the same formatted HTML at one unit over the limit. The comparison checks Backspace during composition of the brief and forward Delete and Undo on a freshly reopened item. The stock field showed the same count after rollback. [Builds, counts and saved HTML](../../artifacts/directus-handover/0a503aa0-c69d-4e48-bde5-33d61e1df6e2/report.json) · [Fountain](../../artifacts/directus-handover/0a503aa0-c69d-4e48-bde5-33d61e1df6e2/fountain-soft-limit.png) · [Stock](../../artifacts/directus-handover/0a503aa0-c69d-4e48-bde5-33d61e1df6e2/stock-soft-limit.png)

### Preserve legacy bold and italic HTML

Enable **Legacy Formatting Tags** in the field’s advanced interface settings when existing articles use `<b>` or `<i>`. For example, if only “Release” in “Release notes” is wrapped in `<b>`, selecting both words and clicking **Bold** extends that same tag over the phrase. Applying Bold to a new, unformatted word writes `<strong>`. Italic works the same way with `<i>` and `<em>`. With the option off, Fountain offers source review for markup that visual editing would rewrite.

The local Directus 12.7.0 Chromium comparison exercised both toolbar buttons, undo, redo, saving, and a further edit in stock after rollback. Both editors stored identical HTML. Build the extension and run `node integrations/directus/audit-stock.mjs --legacy-emphasis`. [Exact builds and saved HTML](../../artifacts/directus-handover/92e07428-c421-4539-865f-ce68438a0f44/report.json) · [Stock field](../../artifacts/directus-handover/92e07428-c421-4539-865f-ce68438a0f44/stock-legacy-emphasis.png) · [Fountain field](../../artifacts/directus-handover/92e07428-c421-4539-865f-ce68438a0f44/fountain-legacy-emphasis.png)

### Named inline styles

Set **Custom Formats** in the field's Interface settings to offer named styles in the editor. For example, this configuration adds **Notice** to the **Styles** menu.

```json
[{
  "title": "Notice",
  "inline": "span",
  "classes": "notice",
  "attributes": { "title": "Editorial notice" },
  "styles": { "color": "#205880", "font-size": "20px" }
}]
```

Select text and choose **Notice**. To remove it from a word, select that word and choose **Notice** again. Bold and italic inside the selection remain independently editable. Use an entry with a `title` and an `items` array to group related inline styles.

The matched Directus 12.7.0 Chromium run applied this style across normal and bold text and compared the complete saved HTML. Fountain reopened the stock item, removed the style from one word, used undo and redo, and applied a grouped citation. Stock reopened the result and saved a further edit. Reproduce with `node integrations/directus/audit-stock.mjs --custom-formats` after building the extension. [Build identities and stored HTML](../../artifacts/directus-handover/5e6300a3-7edf-4014-ad2d-ca5204d63fd5/report.json) · [Fountain field](../../artifacts/directus-handover/5e6300a3-7edf-4014-ad2d-ca5204d63fd5/fountain-custom-formats.png) · [Stock field](../../artifacts/directus-handover/5e6300a3-7edf-4014-ad2d-ca5204d63fd5/stock-custom-formats.png)

The adapter accepts a bounded set of inline elements, static attributes and CSS properties. Stored HTML that fails the exact round-trip check opens in source review.

### Named paragraph and heading styles

In **Custom Formats**, an entry with `"block": "h2"` and `"classes": "section-lead"` can turn a paragraph into a level-two heading. An entry with `"selector": "p,h2"` and `"attributes": { "data-stage": "review" }` can tag both kinds of block while retaining their individual types. Give each entry a `title` to display in **Styles**. Select a style a second time to clear its classes and attributes. A converted heading keeps its level.

The stock and Fountain editors saved identical HTML after converting a paragraph containing bold text, applying approval metadata across two blocks, and using Undo and Redo. Fountain then reopened the stock item and cleared its section style. Stock reopened the heading with its original class, language and approval metadata, and saved a further text edit. Reproduce the Directus 12.7.0 desktop Chromium comparison with `node integrations/directus/audit-stock.mjs --block-formats` after building the adapter. [Build identities and saved HTML](../../artifacts/directus-handover/c2953bb4-435f-4429-91a8-14d5e814f26c/report.json) · [Fountain field](../../artifacts/directus-handover/c2953bb4-435f-4429-91a8-14d5e814f26c/fountain-block-formats.png) · [Stock field](../../artifacts/directus-handover/c2953bb4-435f-4429-91a8-14d5e814f26c/stock-block-formats.png)

These formats support classes, titles, language, `aria-label` and supported `data-*` attributes.

### Named table styles

Use `table`, `tr`, `th` or `td` to target parts of a Directus table. For example, give a style the title **Reviewed cell**, the selector `th,td` and the class `reviewed`. Place the cursor in a cell and choose **Styles → Reviewed cell**. The field writes the class onto the cell so project CSS can give reviewed cells their own appearance. Choose the style again to remove it. A `tr` style selected at the same cursor applies to the containing row.

In Directus 12.7.0 and desktop Chromium, stock and Fountain applied a table class, a subtotal row attribute, and a visible green review style to a header spanning two columns and a body cell spanning two rows. Both saved identical HTML, including 120 px and 80 px column widths. Fountain reopened the stock item, cleared only the header style, used undo and redo, and saved. Stock reopened the result and edited the merged body cell. Run `node integrations/directus/audit-stock.mjs --table-formats` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/4551deee-d00f-4c3e-b569-8278d9e3b123/report.json) · [Stock field](../../artifacts/directus-handover/4551deee-d00f-4c3e-b569-8278d9e3b123/stock-table-formats.png) · [Fountain field](../../artifacts/directus-handover/4551deee-d00f-4c3e-b569-8278d9e3b123/fountain-table-formats.png)

Table-style commands currently target grids in the stock Directus HTML format.

### Named media styles

In the HTML field’s **Interface** settings, give a style the title **Release figure**, the selector `figure` and the class `release-figure`. In the editor, click inside the figure and choose **Styles → Release figure**. Directus project CSS can then target `.richtext-content figure.release-figure` in either editor. Use `img` to style the image itself or `figcaption` for its caption. The same menu supports `audio`, `video` and `iframe`. Use the Image or Media drawer to change content such as alternative text or video width.

Both editors saved identical HTML for a styled inline image, a linked image with a formatted caption, native audio and video, and a titled frame. Project CSS displayed the figure border and caption color in both fields. Fountain reopened the stock item, edited the image description and video width, and retained the frame’s title and sandboxed editor preview. After rollback, both recordings played in the stock editor and a further caption edit preserved the media attributes. Run `node integrations/directus/audit-stock.mjs --media-formats` after building the adapter. [Build identities and saved HTML](../../artifacts/directus-handover/2286cbbb-e94e-4b8e-9611-262f6e0dfd71/report.json) · [Stock field](../../artifacts/directus-handover/2286cbbb-e94e-4b8e-9611-262f6e0dfd71/stock-media-formats.png) · [Fountain field](../../artifacts/directus-handover/2286cbbb-e94e-4b8e-9611-262f6e0dfd71/fountain-media-formats.png)

### Keep an installed extension’s inline mark editable

A Directus rich-text extension can store an editorial check as `<span data-editorial-check="">…</span>`. Its stock toolbar command uses Tiptap. To give authors the same action in Fountain, configure a native mark for that saved HTML.

1. In the Fountain HTML field’s **Interface** settings, keep the extension ID in **Enabled rich-text extension IDs**. For the [installed editorial review example](fixtures/editorial-review/index.js), the ID is `editorial-review`.
2. In **Extension bindings**, enter the JSON below. The button key is the stock extension ID and its button key joined by a colon.
3. Select **Editorial check** in **Toolbar** and save the field. Select text in an item and click the button to apply the mark. Click it again to remove it. Hiding the button in **Toolbar** still lets the editor read the mark on existing items.

```json
[
  {
    "button": "editorial-review:checked",
    "title": "Editorial check",
    "inline": "span",
    "attributes": { "data-editorial-check": "" }
  }
]
```

This binding supports an inline mark whose command toggles fixed HTML attributes or classes. Restore the stock interface with the extension still installed and enabled to resume using its original command. Run `node integrations/directus/audit-stock.mjs --contributed-mark` after building the adapter to exercise the handover.

In the matched Chromium run, an administrator entered the extension ID and mark definition in Data Studio, enabled the button, saved the field and reopened its settings. An author then opened the existing stock item in Fountain. Both editors saved the same marked text. Fountain removed and reapplied the mark with undo and redo, retained it with the toolbar button hidden, and showed the stored source when the field opted out. After rollback, stock reopened the item and saved a change inside the mark. [Reopened settings](../../artifacts/directus-handover/2b749516-70f4-4cfc-be3e-61289c8e5faa/extension-mark-settings.png) · [Build identities, settings and saved HTML](../../artifacts/directus-handover/2b749516-70f4-4cfc-be3e-61289c8e5faa/report.json) · [Stock button and selection](../../artifacts/directus-handover/2b749516-70f4-4cfc-be3e-61289c8e5faa/stock-contributed-mark.png) · [Fountain button and selection](../../artifacts/directus-handover/2b749516-70f4-4cfc-be3e-61289c8e5faa/fountain-contributed-mark.png)

### Edit a callout from a contributed extension

For an extension that groups paragraphs under a single HTML element, add a container entry to **Extension bindings** and enable its button in **Toolbar**. For example, the editorial review extension saves its callouts as `<aside data-editorial-callout="review">`.

```json
{
  "button": "editorial-review:callout",
  "title": "Review callout",
  "container": "aside",
  "attributes": { "data-editorial-callout": "review" }
}
```

Place this entry inside the settings array alongside any mark bindings. Select the paragraphs to group and click **Review callout**. To take one paragraph out, place the caret inside it and click the same button. The paragraphs on either side keep their callout formatting. The binding accepts `aside`, `section`, `article` or `div` with identifying attributes or classes and editable block children. Nodes with specialized child schemas, computed attributes or custom interactive views require a separate adapter.

Run `node integrations/directus/audit-stock.mjs --contributed-block` after building the adapter. Stock and Fountain saved identical HTML for three selected paragraphs, including bold text. The fourth paragraph stayed outside the callout. Fountain reopened the stock item, lifted the middle paragraph, used undo and redo, then inserted a paragraph in the remaining callout. The stock editor reopened both callouts and saved another edit. [Build identities and saved HTML](../../artifacts/directus-handover/11b45f41-1a3e-452a-974d-d53d6ba4b140/report.json) · [Stock selection](../../artifacts/directus-handover/11b45f41-1a3e-452a-974d-d53d6ba4b140/stock-contributed-block.png) · [Fountain selection](../../artifacts/directus-handover/11b45f41-1a3e-452a-974d-d53d6ba4b140/fountain-contributed-block.png)

### Field font and selected text

In the field's **Interface** settings, **Font** sets the base typeface for unformatted text. Enable **Select Font** and **Select Font Size** in the toolbar to let authors override it within a paragraph. Choose **Default font** to remove a family override from the selection while keeping its size. These controls also indicate mixed selections.

In Directus 12.7.0 and desktop Chromium, both editors displayed the same serif field font and saved identical HTML after applying 24 px Courier New across regular and bold text. Fountain reopened the stock item, resized just the bold word to 16 px, and retained the surrounding 24 px text through save and rollback. Stock reopened the result and saved a further edit. Reproduce it with `node integrations/directus/audit-stock.mjs --fonts` after building the extension. [Results and build identities](../../artifacts/directus-handover/90524d75-c099-4a87-a1db-40194e0c1558/report.json) · [Stock field](../../artifacts/directus-handover/90524d75-c099-4a87-a1db-40194e0c1558/stock-fonts.png) · [Fountain field](../../artifacts/directus-handover/90524d75-c099-4a87-a1db-40194e0c1558/fountain-fonts.png)

### Text and background colors

Enable **Foreground Color** or **Background Color** in the field toolbar. Select the words to change, open the picker and choose a swatch or enter a six-digit hex value. Clear the value in that picker to remove just that color. Formatting with unsupported CSS, including translucent colors and theme-variable references, goes through source review.

In Directus 12.7.0 and desktop Chromium, stock and Fountain saved identical HTML for purple text on a yellow background across regular and bold 24 px text. Fountain reopened the stock item, removed only the bold word’s background, and applied a keyboard-entered custom color to a second paragraph with one-step undo and redo. Stock reopened the result and saved a further edit with the colors intact. Run `node integrations/directus/audit-stock.mjs --colors` after building the extension. [Results and build identities](../../artifacts/directus-handover/70db7ad4-d536-415c-a20a-3f9a8d3f4d65/report.json) · [Stock field](../../artifacts/directus-handover/70db7ad4-d536-415c-a20a-3f9a8d3f4d65/stock-colors.png) · [Fountain field](../../artifacts/directus-handover/70db7ad4-d536-415c-a20a-3f9a8d3f4d65/fountain-colors.png)

### Insert a date or time

Enable **Insert Date/Time** in the field toolbar. Place the caret or select text, then choose **Date**, **Time**, **Date & Time** or **Localized**. The field inserts the current local date or time as editable text. **Localized** uses the author's Data Studio language.

On Directus 12.7.0 in desktop Chromium, the stock and Fountain fields replaced bold text, undid and redid the edit, and saved identical HTML for all four choices. A UK account produced day/month/year timestamps, including when the author chose **Localized** again the following day. After rollback, the stock editor reopened and edited the Fountain item. Run `node integrations/directus/audit-stock.mjs --date-time` after building the extension. [Matched results and build identities](../../artifacts/directus-handover/86de2e8a-9e15-460b-998b-ff05ccfa56d1/report.json) · [Stock field](../../artifacts/directus-handover/86de2e8a-9e15-460b-998b-ff05ccfa56d1/stock-timestamps.png) · [Fountain field](../../artifacts/directus-handover/86de2e8a-9e15-460b-998b-ff05ccfa56d1/fountain-timestamps.png)

### Full-screen editing

Choose **Full screen** to expand the field. The toolbar stays visible while the document scrolls. Press **Escape** to return to the item and continue typing at the same caret. **Save** on the item writes the draft. In Fountain, if the HTML source drawer is open, the first Escape closes the drawer and keeps the field expanded.

Build the extension and run `node integrations/directus/audit-stock.mjs --fullscreen`. In local desktop Chromium, both editors covered the 1280 × 900 viewport, retained the word selected before expanding, accepted its replacement, and saved identical HTML. Stock reopened the Fountain-edited item. In this run, Escape in the stock source drawer also exited full screen. The Fountain test additionally cycled keyboard focus between the toolbar and document. [Build and results](../../artifacts/directus-handover/b4eb8f25-3edc-4b17-8296-02416295a40f/report.json) · [Fountain](../../artifacts/directus-handover/b4eb8f25-3edc-4b17-8296-02416295a40f/fountain-fullscreen.png) · [Stock](../../artifacts/directus-handover/b4eb8f25-3edc-4b17-8296-02416295a40f/stock-fullscreen.png)

### Tables

Enable **View invisible elements** in the toolbar settings to give authors a table-guide toggle. Dashed lines reveal the cells and merged headers while editing a borderless table. Toggling guides leaves Save and Undo inactive on a clean item. The guides start off when the item reopens.

Run `node integrations/directus/audit-stock.mjs --table-guides` after building the interface. In the borderless Data Studio theme tested on desktop Chromium, both editors placed the table 39 CSS pixels below the top of the editing surface and the following paragraph 21 pixels below the table. Both saved identical HTML after a cell edit, undo and redo. Stock reopened the Fountain item and saved a further edit. [Matched results](../../artifacts/directus-handover/1f5cc652-fc94-41de-8814-feddc3e8ecd9/report.json) · [Guides off](../../artifacts/directus-handover/1f5cc652-fc94-41de-8814-feddc3e8ecd9/fountain-borderless.png) · [Fountain guides](../../artifacts/directus-handover/1f5cc652-fc94-41de-8814-feddc3e8ecd9/fountain-guides.png) · [Stock guides](../../artifacts/directus-handover/1f5cc652-fc94-41de-8814-feddc3e8ecd9/stock-guides.png)

Enable **Table** in the field’s Toolbar settings. Choose **Table → Insert table…**, enter the number of rows and columns (1–10 each), then type into the first cell. With a cell selected, the same menu offers row, column, header, merge, split and delete actions. Drag a column divider to resize it.

In Directus CE 12.7.0 on desktop Chromium, both editors saved byte-identical HTML for a two-row, three-column estimate after editing the grid and setting a header row. Both restored the table with the Undo button. In Fountain, dragging the first column from 177 to 223 CSS pixels updated both rows and survived reopening. After switching the field back to stock, Data Studio saved a further cell edit with the 223-pixel width intact. The tested stock field showed no resize handle or geometry change under the same pointer gesture. Its loaded plugin list contained the table bubble menu and no column-resize plugin.

Run `node integrations/directus/build.mjs`, then `node integrations/directus/audit-stock.mjs --tables`. [Build identity, saved HTML and comparison](../../artifacts/directus-handover/3c75bf0c-9d0b-4592-b2f9-623421ef4ef7/report.json) · [Fountain](../../artifacts/directus-handover/3c75bf0c-9d0b-4592-b2f9-623421ef4ef7/fountain-tables.png) · [Stock](../../artifacts/directus-handover/3c75bf0c-9d0b-4592-b2f9-623421ef4ef7/stock-tables.png)

Run `node integrations/directus/audit-stock.mjs --table-selection` for the empty-row and cell-selection case. After appending a blank row below **Testing | 42**, the author clicked the new row and chose **Delete row**. Fountain removed the blank row and retained both populated rows. Stock removed **Testing | 42** in that editing session. The comparison discarded the unsaved stock draft and checked the original stored HTML. In Fountain, Shift-clicking the second cell, merging, and splitting again kept both original paragraphs in the first cell and created an empty second cell. Both editors displayed the stored 223-pixel column at 223 pixels. [Selection results](../../artifacts/directus-handover/49f9b799-a5f1-46d7-8301-109b63e8ad6d/report.json) · [Stock after row deletion](../../artifacts/directus-handover/49f9b799-a5f1-46d7-8301-109b63e8ad6d/stock-empty-row.png) · [Merged cells in Fountain](../../artifacts/directus-handover/49f9b799-a5f1-46d7-8301-109b63e8ad6d/fountain-merged.png)

### Preformatted code blocks

Enable **Code block** in the field’s Toolbar settings. Place the caret in a paragraph and choose **Code block** to make it a multiline sample. Enter adds a line inside the sample. At its end, three consecutive presses return to prose and remove the two trailing blank lines. Choosing **Code block** again converts the sample to a paragraph with line breaks. Existing language classes such as `language-js` survive editing and reopening.

In the matched Directus 12.7.0 Chromium workflow, both editors retained the language, indentation, quotes and escaped operators in the same JavaScript sample. Stock Data Studio reopened the Fountain-authored code and saved a visual edit. Converting an indented sample back to prose produced `<br>  done` on both editors. When stock reopened either result, its formatting review proposed removing both spaces after the break. Choosing **Edit Raw HTML** preserved the spaces while saving a further edit. Run `node integrations/directus/audit-stock.mjs --code-blocks` after building the interface. [Stored source, formatting differences and rollback](../../artifacts/directus-handover/e8d66c84-500c-4bd3-afac-aa27350b7140/report.json) · [Stock](../../artifacts/directus-handover/e8d66c84-500c-4bd3-afac-aa27350b7140/stock-code.png) · [Fountain after the handover edit](../../artifacts/directus-handover/e8d66c84-500c-4bd3-afac-aa27350b7140/fountain-code.png)

An author can also open a saved empty sample and type directly into it. Pressing Backspace after deleting the last character converts the empty block to a paragraph at the same position. Both editors then saved the replacement paragraph between the original neighboring paragraphs. Run `node integrations/directus/audit-stock.mjs --empty-code`. [Matched saved items](../../artifacts/directus-handover/116a1e56-e387-4023-92d9-4daa5e64d499/report.json)

### Inline code

Enable **Inline code** in the field toolbar. Select a command or identifier and click the control to format it. Clicking it again removes the formatting. After a save and reopen, pressing Enter at the end of the code span starts a plain-text paragraph. Splitting inside a code span keeps the existing source on both sides formatted.

Build the extension and run `node integrations/directus/audit-stock.mjs --toolbar` for the matched toolbar workflow. It checks the saved HTML, undo and redo, the reopened code styling, and the ordinary text saved in the next paragraph. [Directus 12.7.0 receipt](../../artifacts/directus-handover/6a86e135-ec9f-441b-953c-2f53d2853958/report.json) · [Fountain field](../../artifacts/directus-handover/6a86e135-ec9f-441b-953c-2f53d2853958/fountain-reopened-formatting.png) · [Stock field](../../artifacts/directus-handover/6a86e135-ec9f-441b-953c-2f53d2853958/stock-reopened-formatting.png)

### Headings and lists

Select paragraphs and choose a heading level. Choosing the same level again returns them to paragraphs. The numbered and bulleted list buttons wrap selected paragraphs or lift selected items out of an active list. Switching list type from a caret changes the containing list and leaves the caret in the same item, as in stock Data Studio.

To let authors change list depth, enable **Indent list items** and **Outdent list items** in the field’s Toolbar settings. Select a list item or several adjacent siblings and choose **Indent list items** to nest them under the preceding item. **Outdent list items** lifts them one level. If you lift a middle item from a nested list, its following siblings become its children. Both controls are disabled in an ordinary paragraph.

Build the extension and run `node integrations/directus/audit-stock.mjs --list-depth` to reproduce the comparison. In Directus 12.7.0 on desktop Chromium, the stock and Fountain fields kept a backward selection across two moved items, reversed and reapplied the indent, and saved identical nested HTML after an outdent and a keystroke. Stock reopened and edited the Fountain outline after rollback. [Build IDs and saved HTML](../../artifacts/directus-handover/883caf92-3a6e-4cbe-a3fc-125819730a72/report.json) · [Fountain outline](../../artifacts/directus-handover/883caf92-3a6e-4cbe-a3fc-125819730a72/fountain-list-depth.png) · [Stock outline](../../artifacts/directus-handover/883caf92-3a6e-4cbe-a3fc-125819730a72/stock-list-depth.png)

Run `node integrations/directus/audit-stock.mjs --structure` after building the extension to reproduce the [structural editing comparison](../../artifacts/directus-handover/fa43cade-3094-4d38-8396-db0eb01428b2/report.json). Both editors produced the same HTML for a release note containing two headings, two list items and inline bold text. The reopened numbered lists had 40 px indentation. After switching the field back, stock Directus edited and saved the same list created in Fountain. [Fountain field](../../artifacts/directus-handover/fa43cade-3094-4d38-8396-db0eb01428b2/fountain-structure.png) · [Stock field](../../artifacts/directus-handover/fa43cade-3094-4d38-8396-db0eb01428b2/stock-structure.png).

### Text alignment

Choose the alignment options in the field’s Toolbar settings. They appear together in the **Text alignment** menu. An author can align a heading, a paragraph, or multiple selected paragraphs left, center, right or justified. **Clear alignment** returns the text to its natural alignment and keeps its reading direction. For example, clearing explicit left alignment on an Arabic heading with `dir="rtl"` moves the heading back to the right.

Build the extension and run `node integrations/directus/audit-stock.mjs --alignment` to reproduce the stock and Fountain comparison. The workflow checks all five choices, a backward selection across two paragraphs, undo and redo, saved HTML, and editing after rollback. [Builds and results](../../artifacts/directus-handover/33e58e31-7338-4ae4-8bd9-80650e86ae20/report.json) · [Fountain field](../../artifacts/directus-handover/33e58e31-7338-4ae4-8bd9-80650e86ae20/fountain-alignment.png) · [Stock field](../../artifacts/directus-handover/33e58e31-7338-4ae4-8bd9-80650e86ae20/stock-alignment.png)

### Reading direction

The stock field saves its paired direction controls as `ltr rtl`. Keeping that toolbar setting during handover enables both buttons in Fountain. [Stored-configuration comparison and rollback](../../artifacts/directus-handover/4159dc14-a0b8-481f-bb07-5caa91575487/report.json)

Enable **Right-to-left text** and **Left-to-right text** in the field toolbar to edit a bilingual brief. Direction controls the reading order. A centered heading stays centered when its reading direction changes. Paragraphs with no explicit alignment follow their reading direction. Inside a nested list, the surrounding list and quote can also acquire a direction, as in stock Data Studio.

Build the extension and run `node integrations/directus/audit-stock.mjs --direction` for the matched desktop Chromium workflow. It switches a backward selection across two paragraphs, inserts an Arabic numeral in a nested list, and checks saved HTML, reopening, and continued editing after rollback. Both fields saved the same HTML in Directus 12.7.0. [Build IDs and stored HTML](../../artifacts/directus-handover/fe67895b-5e3f-4f1b-991c-46a1af8d5403/report.json) · [Fountain field](../../artifacts/directus-handover/fe67895b-5e3f-4f1b-991c-46a1af8d5403/fountain-direction.png) · [Stock field](../../artifacts/directus-handover/fe67895b-5e3f-4f1b-991c-46a1af8d5403/stock-direction.png)

### Clear formatting

Select text and choose **Clear formatting**. In a heading this makes the block a paragraph and removes marks from the selected text. Selecting the last word of a bold link, for example, leaves the preceding words bold and linked. In a list or quote, the selected paragraph moves out of its wrapper. The text stays selected so you can type a replacement immediately.

Build the extension and run `node integrations/directus/audit-stock.mjs --clear-formatting`. The Chromium comparison covers a directed heading, a partial link, a list item, a quoted paragraph, undo, redo, saving and reopening the item in stock Data Studio. [Build and saved HTML](../../artifacts/directus-handover/d7cce221-2f83-485e-b4ac-cf386c3af940/report.json) · [Fountain selection](../../artifacts/directus-handover/d7cce221-2f83-485e-b4ac-cf386c3af940/fountain-clear-formatting.png) · [Stock selection](../../artifacts/directus-handover/d7cce221-2f83-485e-b4ac-cf386c3af940/stock-clear-formatting.png)

### Horizontal rules

Place the caret where two sections should separate and choose **Horizontal rule**. In the middle of a paragraph, the text after the caret moves below the line with its inline formatting intact. At the end of the document, continue typing below the line. Choosing the command with a word selected replaces the word. One undo restores it.

Build the extension and run `node integrations/directus/audit-stock.mjs --dividers`. Stock Directus 12.7.0 and Fountain saved identical HTML for rules inserted at the beginning, middle and end of paragraphs in desktop Chromium. Both rendered the rules one CSS pixel high, and stock reopened the Fountain-edited item after rollback. [Matched results](../../artifacts/directus-handover/70bf462b-ca28-4c0f-b485-77edc140773d/report.json) · [Fountain](../../artifacts/directus-handover/70bf462b-ca28-4c0f-b485-77edc140773d/fountain-dividers.png) · [Stock](../../artifacts/directus-handover/70bf462b-ca28-4c0f-b485-77edc140773d/stock-dividers.png)

### Clipboard and selection

Enable **Copy**, **Cut**, **Paste**, **Select all**, or **Delete selection** in the field’s Toolbar settings. Select a word and choose **Copy** to put rich HTML and plain text on the clipboard. Select a destination word and choose **Paste** to replace it. **Select all** selects the field document, and **Undo** can restore a deleted selection. If the browser declines a toolbar clipboard operation, the field shows the platform keyboard shortcut.

Build the extension and run `node integrations/directus/audit-stock.mjs --clipboard` to compare the toolbar in both editors. The workflow pastes into a separate browser editing surface, pastes back into the original field, cuts and pastes at the same caret, checks saved formatting, and reopens the Fountain-edited item in stock Directus.

In Directus 12.7.0 on desktop Chromium, both editors copied the bold word “draft” into the external field with its formatting intact. When replacing “pending” in “Inbox: pending” via the toolbar, Fountain saved “Inbox: **draft**” in one paragraph. Stock Directus saved the bold word in a separate paragraph. The difference remained visible after reopening. [Builds and saved HTML](../../artifacts/directus-handover/0aa12323-4da6-40e2-9064-c9d0b98482e4/report.json) · [Fountain result](../../artifacts/directus-handover/0aa12323-4da6-40e2-9064-c9d0b98482e4/fountain-clipboard.png) · [Stock result](../../artifacts/directus-handover/0aa12323-4da6-40e2-9064-c9d0b98482e4/stock-clipboard.png)

### Page breaks

Enable **Page break** in the field’s Toolbar settings. Place the caret between two words and choose **Page break** to split the paragraph there. The field shows a dashed line labeled **Page break**. Click the line and press Delete to remove it. Saving writes the Directus storage marker `<!-- pagebreak -->`, which the stock editor can reopen. The application that publishes the field determines how to paginate that content.

Build the extension and run `node integrations/directus/audit-stock.mjs --page-break` to reproduce insertion, typing, undo and redo, deletion after reopening, and continued editing after switching back to stock. On Directus 12.7.0 in desktop Chromium, both editors put the next keystroke after the new break and saved identical HTML. [Builds and results](../../artifacts/directus-handover/d425bd39-f6ba-4072-b8bb-77aa8d4b073f/report.json) · [Fountain field](../../artifacts/directus-handover/d425bd39-f6ba-4072-b8bb-77aa8d4b073f/fountain-page-break.png) · [Stock field](../../artifacts/directus-handover/d425bd39-f6ba-4072-b8bb-77aa8d4b073f/stock-page-break.png)

### Block quotes

Select paragraphs and click **Block quote** to quote them. To remove quoting from only one paragraph, place the caret there and click the button again. Other quoted paragraphs keep their formatting. At the end of the last quoted paragraph, pressing Enter twice starts an ordinary paragraph after the quote.

Run `node integrations/directus/audit-stock.mjs --quote` after building the extension. The [matched Chromium run](../../artifacts/directus-handover/08ffaa2a-a85e-4394-bbc5-7eb4e8258d20/report.json) checked exact saved HTML after quoting three paragraphs, lifting the middle one, undoing and redoing, and typing outside the quote. After rollback, stock Directus reopened and edited the same Fountain item. The receipt includes the keyboard observations. [Fountain quote](../../artifacts/directus-handover/08ffaa2a-a85e-4394-bbc5-7eb4e8258d20/fountain-quote.png) · [Stock quote](../../artifacts/directus-handover/08ffaa2a-a85e-4394-bbc5-7eb4e8258d20/stock-quote.png).

### Text links

Select text and choose **Link**, or place the caret in an existing link to edit it. The drawer shows its URL, display text, tooltip and **New Tab** setting. When a selection spans two paragraphs, keep the display text to link both parts and retain their formatting. Enter a different display text to replace the selection with one linked phrase. Applying the link updates the form. Save the item to persist it. **Unlink** removes the destination and leaves the text in place. The field undo and redo controls also work after unlinking.

Build the extension and run `node integrations/directus/audit-stock.mjs --links` to compare against the stock HTML field. In the [paired Chromium run](../../artifacts/directus-handover/9b23455d-4a18-4054-9393-147954b3fa52/report.json), the two editors saved identical HTML for creating a new-tab link, changing its label and destination, unlinking it, editing a partly bold link with an author-supplied `nofollow` relationship, and inserting a URL at an empty caret with Ctrl+K. Stock Directus then edited the tooltip on that same Fountain-authored link after rollback. [Fountain drawer](../../artifacts/directus-handover/9b23455d-4a18-4054-9393-147954b3fa52/fountain-link.png) · [Stock drawer](../../artifacts/directus-handover/9b23455d-4a18-4054-9393-147954b3fa52/stock-link.png)

In the [cross-paragraph comparison](../../artifacts/directus-handover/33977b65-d43f-46a9-aa0c-f3c939d4975b/report.json), an author dragged backward across two paragraphs, including a bold phrase. Both editors saved identical HTML when retaining the display text and when replacing it. One undo restored both paragraphs in each case. After rollback, the stock editor reopened the linked paragraphs, retained the bold text, and saved a further edit. [Fountain selection](../../artifacts/directus-handover/33977b65-d43f-46a9-aa0c-f3c939d4975b/fountain-linked-paragraphs.png) · [Stock selection](../../artifacts/directus-handover/33977b65-d43f-46a9-aa0c-f3c939d4975b/stock-linked-paragraphs.png)

The text-link audit also selects a formatted link backward from the boundary of the following text. The two editors reopen the existing destination and save identical HTML with the bold word and the authored `nofollow` relationship intact.

Mixed selections that include an atomic block, such as an image between paragraphs, are outside this text-link workflow.

To link to records in another application, open the HTML field in **Settings → Data Model → Interface** and add its scheme under **Link Protocols**. For example, adding `issue` lets authors enter `issue:42` as a text or image link. Image and media sources continue to use Fountain’s standard URL policy. Opening an application link as a reader requires a handler for that scheme on the reader’s device.

The [matched Directus 12.7.0 run](../../artifacts/directus-handover/d1dfe165-e630-46b0-8bd4-692a790b7efb/report.json) saved identical text and figure links in stock and Fountain. It checked that an unconfigured scheme disabled the save action, removing the setting protected the original HTML, and a stock author could edit the Fountain-authored link after rollback. Reproduce with `node integrations/directus/audit-stock.mjs --link-protocols` after building the extension. [Fountain field](../../artifacts/directus-handover/d1dfe165-e630-46b0-8bd4-692a790b7efb/fountain-ticket-links.png) · [Stock field](../../artifacts/directus-handover/d1dfe165-e630-46b0-8bd4-692a790b7efb/stock-ticket-links.png)

### Choose the folder for new uploads

In **Settings → Data Model**, open the HTML field, choose **Interface → Folder**, select a folder in the Directus file library, and save. When an author uploads a new file through **Image** or **Media**, Directus files it in that folder. Changing the setting affects subsequent uploads. Existing articles keep their asset references and previously uploaded files stay in their original folders.

Build the extension and run `node integrations/directus/audit-stock.mjs --upload-folder`. The local Chromium comparison on Directus 12.7.0 verifies the saved field setting, the folder and original bytes of all four uploads, and reopening the Fountain brief in stock after rollback. Both editors produced the same HTML apart from the new file IDs assigned by Directus. [Builds and file records](../../artifacts/directus-handover/9e6d2313-3033-4470-8a87-775e4b14fffc/report.json) · [Fountain folder picker](../../artifacts/directus-handover/9e6d2313-3033-4470-8a87-775e4b14fffc/fountain-upload-folder.png) · [Fountain brief](../../artifacts/directus-handover/9e6d2313-3033-4470-8a87-775e4b14fffc/fountain-uploaded-brief.png) · [Stock brief](../../artifacts/directus-handover/9e6d2313-3033-4470-8a87-775e4b14fffc/stock-uploaded-brief.png)

### File-library images and captions

Place the caret in a paragraph and choose **Image**. Use the folder button to choose a Directus file. The drawer previews the original image and lets you set alternative text, a caption and lazy loading. On a project allowing image transformations, you can set the dimensions. **Apply image** places the figure in the form. Choose **Save** on the item to persist it. To change a saved image, select it in the editor and reopen **Image**.

Build the extension and run `node integrations/directus/audit-stock.mjs --images`. The [comparison in Directus 12.7.0](../../artifacts/directus-handover/509e4110-f6e3-49bf-be9f-9014a25bb195/report.json) uploaded a 400 × 60 PNG through stock Directus, selected that same file from Fountain’s library picker, and requested a 200 × 30 image in both editors. The test compared the saved HTML, original file bytes, decoded image pixels and caption appearance. It exercised caption undo/redo and saved another caption edit on the same record in stock Directus after rollback. [Fountain figure](../../artifacts/directus-handover/509e4110-f6e3-49bf-be9f-9014a25bb195/fountain-asset.png) · [Stock figure](../../artifacts/directus-handover/509e4110-f6e3-49bf-be9f-9014a25bb195/stock-asset.png)

When the project allows only named transformations, choose a preset in the image drawer. Directus stores its key in the asset URL. When the project also allows custom sizes, the drawer shows the selected preset’s dimensions. Clear the preset to edit those dimensions yourself. If the administrator disables transformations, the next time you apply the image the field removes its transformation parameters and displays the original image.

Build the extension and run `node integrations/directus/audit-stock.mjs --image-presets` to reproduce this workflow. The [paired comparison](../../artifacts/directus-handover/ba1efef5-0d41-4328-92d6-959f65e5f63b/report.json) checked the loaded PNG at 240 × 36, 120 × 18 and its original 400 × 60. Both editors saved identical HTML for both presets, the manual size and the restored original. After rollback, stock Directus reopened the same Fountain-edited item, changed its preset and kept the caption. [Fountain preset drawer](../../artifacts/directus-handover/ba1efef5-0d41-4328-92d6-959f65e5f63b/fountain-preset.png) · [Stock preset drawer](../../artifacts/directus-handover/ba1efef5-0d41-4328-92d6-959f65e5f63b/stock-preset.png)

To place an image inside a sentence, put the caret between the words, choose **Image**, select the file, and enable **Show in the line of text**. Click **Apply image**, then save the item. To move an existing inline image onto its own line, select it and clear the same option. Returning it to inline puts it in its own paragraph, as in stock Data Studio. Captioned figures stay on their own line. A linked image can move between inline and block placement. Inline images with additional formatting or distinct image and link tooltips keep their inline placement to preserve those attributes. Edit formatted captions directly in the document to keep their inline images and formatting.

Run `node integrations/directus/audit-stock.mjs --inline-images` after building the extension. The [paired Chromium comparison](../../artifacts/directus-handover/febd6b32-84d2-460f-9777-8f18ad5e6a0e/report.json) checked insertion between two parentheses, the adjacent bold text, alt-text undo and redo, moving the image onto its own line and back, and a further edit after rollback. The reopened paragraph screenshots were byte-identical. A separate Fountain edit changed the main figure’s alt text and retained its caption’s inline image and bold text. [Fountain paragraph](../../artifacts/directus-handover/febd6b32-84d2-460f-9777-8f18ad5e6a0e/fountain-inline.png) · [Stock paragraph](../../artifacts/directus-handover/febd6b32-84d2-460f-9777-8f18ad5e6a0e/stock-inline.png)

### Link an image

Click the image, then choose **Link**. Set the destination, tooltip and **New Tab** preference. Click **Apply link**, then save the item. To update the destination, select the image and reopen **Link**. **Unlink** leaves the image and its caption in place.

When text and an inline image share a link, select the image or place the caret in its linked text. **Link** updates the destination for both. Edit the wording directly in the document. **Unlink** keeps the image and text formatting, and **Undo** restores their shared link. The linked-image audit verifies that both editors save one anchor around the existing content, leave a separate link with the same original URL alone, and reopen the shared link after switching the field back to stock.

Run `node integrations/directus/audit-stock.mjs --linked-images` after building the extension. In Directus 12.7.0 and desktop Chromium, stock and Fountain saved identical HTML for linked standalone images, inline images and captioned figures. The comparison edited a reopened figure link, removed it, exercised undo and redo, and moved a linked 160 × 24 image inline and back. After switching the same field back to stock, an author edited the remaining inline link and saved the item. Both editors outlined the selected figure. Chromium also drew a selection tint over the Fountain image. [Matched report and build IDs](../../artifacts/directus-handover/9c297f54-9d0b-4d63-b927-ebd4a7217c8b/report.json) · [Fountain](../../artifacts/directus-handover/9c297f54-9d0b-4d63-b927-ebd4a7217c8b/fountain-linked-images.png) · [Stock](../../artifacts/directus-handover/9c297f54-9d0b-4d63-b927-ebd4a7217c8b/stock-linked-images.png)

### Audio and video files

Place the caret where the clip belongs and open **Media**. Upload a recording or use the folder button to choose a file from the Directus library. Play the preview, adjust the dimensions, then choose **Save Media**. The recording appears in the form. Use the item’s **Save** to persist it. To resize an existing video, select it and open **Media** again.

The field stores the Directus asset URL and MIME type in a child `<source>` element. Authors can also configure looping and reader playback controls.

Build the extension and run `node integrations/directus/audit-stock.mjs --media` to reproduce the desktop Chromium comparison. It uploads a one-second WAV and a two-second WebM through the stock editor, selects the same assets from Fountain’s library, clicks each native player, compares downloaded bytes and saved HTML, then reopens the Fountain items in stock. For video it also resizes the clip, undoes and redoes the change, and compares the players’ rendered dimensions and corner radius. [Report and build identities](../../artifacts/directus-handover/87a2d192-8885-4ffb-a599-be4feb7f1c6e/report.json) · [Fountain video](../../artifacts/directus-handover/87a2d192-8885-4ffb-a599-be4feb7f1c6e/fountain-video.png) · [Stock video](../../artifacts/directus-handover/87a2d192-8885-4ffb-a599-be4feb7f1c6e/stock-video.png)

### Paste media embed markup

Open **Media**, choose **Embed**, and paste markup containing an `<audio>`, `<video>` or `<iframe>`. **Save Media** inserts the first media element into the draft. Select the inserted frame and reopen **Media** to edit its source or dimensions. For audio and video snippets with multiple sources or caption tracks, use **Edit HTML source** to retain the full markup.

Fountain previews frames with scripts disabled and a no-referrer policy. Providers that require scripts can display differently in Data Studio. The saved field keeps supported authored frame attributes, including the title, sandbox and referrer policy.

After building the extension, run `node integrations/directus/audit-stock.mjs --media-embed`. The local Chromium comparison uses a real WAV, WebM and framed PNG from Directus, checks the stored HTML after resizing, undo and redo, and reopens the field after switching back to stock. [Comparison and build identities](../../artifacts/directus-handover/795448e8-8ec8-41e3-a1dc-126ccfe2f551/report.json) · [Embed drawer](../../artifacts/directus-handover/795448e8-8ec8-41e3-a1dc-126ccfe2f551/fountain-embed-drawer.png) · [Fountain item](../../artifacts/directus-handover/795448e8-8ec8-41e3-a1dc-126ccfe2f551/fountain-embeds.png) · [Stock item](../../artifacts/directus-handover/795448e8-8ec8-41e3-a1dc-126ccfe2f551/stock-embeds.png)

### Non-admin authors and read-only users

A reader who opens a Fountain field with read-only item permissions sees the formatted content without a formatting toolbar. The reader can select the text for copying. Typing leaves the saved HTML intact. [Read-only browser check on the two-author build](../../artifacts/directus-handover/177cfdea-cd42-419e-bad3-89a6cb93e336/report.json).

Build the extension and run `node integrations/directus/audit-stock.mjs --asset-access` to compare both fields with the same non-admin account, item and two files. On Directus 12.7.0, revoking file read access produced HTTP 403 for both images. An author could still edit a paragraph and save the original image references and alternative text intact. Restoring file read access made both images visible again.

With item update permission removed, the reader could select the full revised paragraph in either editor. Typing over the selection left both the displayed text and saved HTML intact. After switching back to the stock field, an administrator reopened both images and saved another edit. [Comparison receipt](../../artifacts/directus-handover/c9193fc0-d5f9-44a3-b8af-8a7286c3b1db/report.json) · [Fountain reader](../../artifacts/directus-handover/c9193fc0-d5f9-44a3-b8af-8a7286c3b1db/fountain-restored-access.png) · [Stock reader](../../artifacts/directus-handover/c9193fc0-d5f9-44a3-b8af-8a7286c3b1db/stock-restored-access.png)

**Per-file filtering needs verification on an entitled instance.** Directus 12.7.0 requires its Custom Rules entitlement to create a file-ID filter. The local instance returned HTTP 403 during policy setup, before either editor opened. To run this comparison with an authorized offline Directus license, provide it through the `FOUNTAIN_DIRECTUS_AUDIT_LICENSE_TOKEN` environment variable and run `node integrations/directus/audit-stock.mjs --filtered-assets`. The command checks the non-admin file picker, both images, the saved references and stock rollback. [Local setup result](../../artifacts/directus-handover/2810c186-b4f1-4b69-a5c1-65d1a9e08d1c/report.json) · [Directus entitlement tests](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/tests/e2e/tests/license/entitlements.sb.test.ts)

### Edit HTML source

#### Preserve HTML comments during visual edits

In the HTML field’s interface settings, enable **HTML Comments** to retain stored comments in the visual editor. Authors can toggle **Show HTML comments** to see their text and placement without changing the item. Use **Edit HTML source** to change a comment deliberately. With the setting disabled, a stored comment that would disappear during conversion triggers the field’s source review.

In Directus 12.7.0 desktop Chromium, both editors retained a leading comment, an inline comment and a comment between paragraphs after an ordinary edit. A second sequence hid the comments, used Backspace beside the inline comment, joined the paragraphs, then undid and redid the join. Fountain preserved all three comments. The stock editor retained the leading comment and dropped the other two. After rollback, stock reopened the Fountain result and saved a further text edit with all three intact. Run `node integrations/directus/audit-stock.mjs --html-comments` after building the extension. [Exact builds and stored HTML](../../artifacts/directus-handover/8eddcc14-bb14-4310-8791-18caaf0ded24/report.json) · [Fountain with comments shown](../../artifacts/directus-handover/8eddcc14-bb14-4310-8791-18caaf0ded24/fountain-html-comments.png) · [Stock with comments shown](../../artifacts/directus-handover/8eddcc14-bb14-4310-8791-18caaf0ded24/stock-html-comments.png)

With **HTML Comments** enabled, copying a paragraph and pasting it in the same field retained its inline comment in both editors. Pasting it into a newly opened item transferred the text and omitted the comment. Both editors also kept bold formatting from an external clipboard fragment while omitting its hidden comment.

Pasting an external paragraph containing only a hidden comment over the selected words **Keep me** left the words selected and the Fountain form clean. Stock Directus cleared those words in the open form. After switching the field back to stock, an author reopened the Fountain item containing the copied paragraph and saved a further edit with both comments intact. To reproduce this desktop Chromium comparison, build the extension and run `node integrations/directus/audit-stock.mjs --comment-clipboard`. [Builds and saved HTML](../../artifacts/directus-handover/439e4178-ee20-46fb-8173-a87ffb1a3a11/report.json) · [Fountain selection after paste](../../artifacts/directus-handover/439e4178-ee20-46fb-8173-a87ffb1a3a11/fountain-comment-paste.png) · [Stock field after paste](../../artifacts/directus-handover/439e4178-ee20-46fb-8173-a87ffb1a3a11/stock-comment-paste.png)

#### Edit the stored fragment

Open **Edit HTML source** in the field toolbar. **Apply source** updates the item form. Choose **Save** on the item to write that change to Directus. Closing the drawer discards edits made since opening it. For HTML that the visual editor can represent exactly, the source edit also supports the field’s undo and redo controls.

If an existing fragment would change during visual editing, the field displays its stored HTML as text and offers the same source drawer. Authors can edit that markup directly. Applying HTML that the editor can represent exactly restores visual editing. A field configured as read-only displays the stored source without editing controls.

After building the extension, run `node integrations/directus/audit-stock.mjs --source`. The [Data Studio comparison](../../artifacts/directus-handover/a2f533a8-91ea-4b84-abad-7d65ac5ecb29/report.json) saved and reopened a legacy tag and its single-quoted attribute in both editors. In Fountain, typing into a fragment with mixed CRLF, LF and CR line endings preserved each existing separator in the saved field. On reopening, Backspace between an adjacent CRLF and LF removed the CRLF and retained the LF. The audit checked the saved HTML through the Directus API after each edit. After rollback, stock Directus reopened and edited the item that Fountain had returned to visual mode. [Source drawer](../../artifacts/directus-handover/a2f533a8-91ea-4b84-abad-7d65ac5ecb29/source-drawer.png)

### Review changes before visual editing

Stock Directus writes quotation marks literally in paragraph text and saves a nonbreaking space as `&nbsp;`. Both that spelling and the equivalent HTML written by earlier Fountain fields can reopen for visual editing. In the matched Chromium handover, editing the first paragraph and using undo and redo preserved the second paragraph byte for byte, including bold text, an apostrophe, quotes, a nonbreaking space, an ampersand, angle brackets and the literal example `&quot;`. Stock then reopened the same item and saved another edit. Run `node integrations/directus/audit-stock.mjs --text-entities` after building the interface. [Stored HTML and build identity](../../artifacts/directus-handover/973c76bf-d931-4992-8d95-2afa8625def0/report.json) · [Reopened field](../../artifacts/directus-handover/973c76bf-d931-4992-8d95-2afa8625def0/stock-reopened-quotation.png)

If opening stored HTML in the visual editor would rewrite it, Fountain displays the original source. Choose **Review visual editing changes** to compare the stored HTML with the proposed HTML. Close the drawer to keep the original, choose **Edit HTML source** to work on it directly, or choose **Use visual editor** to accept the conversion for this editing session. Acceptance alone leaves the item clean. To persist a visual edit, edit the document and choose **Save**. A change of item, value or editing permission invalidates the previous review.

Build the extension and run `node integrations/directus/audit-stock.mjs --normalization`. In a matched Directus 12.7.0 Chromium run, the preview showed a legacy marquee becoming a paragraph and retaining the separate bold author credit. Both editors preserved the original after cancellation and after accepting and reloading without editing. They saved identical HTML after a deliberate edit. Stock reopened the converted item after rollback. [Matched results](../../artifacts/directus-handover/443f4a92-f78c-4f0a-a6af-59e79eba3b54/report.json) · [Fountain preview](../../artifacts/directus-handover/443f4a92-f78c-4f0a-a6af-59e79eba3b54/fountain-normalization.png) · [Stock preview](../../artifacts/directus-handover/443f4a92-f78c-4f0a-a6af-59e79eba3b54/stock-normalization.png) · [Raw-source and read-only checks on the same build](../../artifacts/directus-handover/46567d9f-8aad-4a8d-b453-8361f000ec5e/report.json)

## Compare and restore an item revision

Open **Revisions** on the item and select its creation entry to compare it with the latest saved value. Supported HTML appears as formatted text in both panes. Fountain marks removed words with strikethrough and added words with underline. A revision containing HTML outside the visual schema displays its source. **Apply** copies the selected historical field into the item form. **Save** writes it to Directus.

Build the extension and run `node integrations/directus/audit-stock.mjs --revisions`. In the matched Chromium run, both editors highlighted Monday and Friday in a publication schedule, preserved the current item after Cancel, then restored the earlier heading and bold text exactly. A second item retained its abbreviation, title attribute and HTML comment through restoration. Stock Directus reopened the schedule after switching back. The run covers the item revision dialog on Directus 12.7.0. [Comparison receipt](../../artifacts/directus-handover/fe6aeac0-3074-460a-b28d-c6bc08f8e79a/report.json) · [Fountain screenshot](../../artifacts/directus-handover/fe6aeac0-3074-460a-b28d-c6bc08f8e79a/fountain-revision-comparison.png) · [Stock screenshot](../../artifacts/directus-handover/fe6aeac0-3074-460a-b28d-c6bc08f8e79a/stock-revision-comparison.png)

## Start a draft by editing a published item

When a versioned item is eligible for automatic draft switching, start typing in the published body. Data Studio switches to **Draft** and autosaves there. You can keep typing at the same position. Reopen the draft and choose **Publish**, then **Apply** to update the published body.

For stored HTML that requires source editing, opening **Edit HTML source** in Fountain also starts the draft. Applying a source change saves it to that draft and leaves the published markup intact. Switching the field back to the stock editor lets the author reopen the same draft in **Edit Raw HTML**.

After building the extension, run `node integrations/directus/audit-stock.mjs --auto-draft` to compare the two editors on Directus 12.7.0 in local Chromium. The test checks consecutive edits inside a word, the exact published and draft HTML through the API, and source preservation after rollback. [Builds and results](../../artifacts/directus-handover/e32a9611-f981-4d4f-a276-b75f0a460655/report.json) · [Fountain draft](../../artifacts/directus-handover/e32a9611-f981-4d4f-a276-b75f0a460655/fountain-automatic-draft.png) · [Stock draft](../../artifacts/directus-handover/e32a9611-f981-4d4f-a276-b75f0a460655/stock-automatic-draft.png)

## Preview a published brief in Data Studio

The [local reader](preview-reader.mjs) fetches the saved HTML through the public Directus items API. It uses Fountain’s server HTML importer and exporter to render a read-only page. The example handles published text briefs with headings and inline formatting. It requests the item without forwarding the author’s credentials.

1. On a development instance, create a collection named `preview_briefs` with an integer `id` and an HTML field named `body`. Use a collection whose contents you intend to make public. Give the public policy read access to that collection.
2. From the Fountain checkout, run `pnpm build`, then `node integrations/directus/preview-reader.mjs http://127.0.0.1:8055 4174`. Use your Directus origin as the first argument. The reader listens on loopback.
3. Set the collection’s **Preview URL** to `http://127.0.0.1:4174/briefs/{{id}}?version={{$version}}`. Allow the reader origin in the Studio host’s `frame-src` content security policy, retaining the other origins your project uses.
4. Open a saved item and enable **Live Preview** in the header. Type in its body, then save. The reader reloads the saved item. Named draft URLs and items unavailable to the public reader return HTTP 404.

Build the Studio extension with `node integrations/directus/build.mjs`, then run `node integrations/directus/audit-stock.mjs --live-preview`. On Directus 12.7.0 in Chromium, both editors kept an unsaved sentence out of the public preview. Saving produced identical HTML and refreshed the reader. After rollback, the stock editor reopened the Fountain item and published a further edit. Revoking the public read grant made the same preview URL return HTTP 404. [Build identities and saved HTML](../../artifacts/directus-handover/5e016cb4-22de-45b6-86bf-d284e19bba2a/report.json) · [Fountain editor and reader](../../artifacts/directus-handover/5e016cb4-22de-45b6-86bf-d284e19bba2a/fountain-published-preview.png) · [Stock editor and reader](../../artifacts/directus-handover/5e016cb4-22de-45b6-86bf-d284e19bba2a/stock-published-preview.png)

## Publish a named content version

On a versioned collection, open the version menu on a published item, choose **Create Version**, and give the draft a name and key. Data Studio autosaves edits to that draft. **Publish** opens a comparison with the current published item. **Cancel** leaves the draft available. **Apply** publishes the selected changes.

If another author updates the published item after the comparison opens, Directus rejects the stale publication. Reopen **Publish** to review the new difference before applying. In the matched Chromium run, both editors kept Wednesday in the published item and Monday in the draft after this conflict. Reviewing again and applying published Monday while retaining the other author's credit field. An independent non-admin account made the intervening edits through the Directus API. The draft author used Data Studio throughout.

Build the extension and run `node integrations/directus/audit-stock.mjs --versions`. The run covers creating the named draft, autosaving, reopening in a fresh browser session, canceling review, recovery after a competing update and reopening the published item after switching back to stock. [Comparison receipt](../../artifacts/directus-handover/a39cac45-a598-4814-8ec0-aa0aba470913/report.json) · [Fountain review after the competing edit](../../artifacts/directus-handover/a39cac45-a598-4814-8ec0-aa0aba470913/fountain-refreshed-version.png) · [Stock review](../../artifacts/directus-handover/a39cac45-a598-4814-8ec0-aa0aba470913/stock-refreshed-version.png)

## Edit one item from two Data Studio forms

With Directus collaborative editing enabled, two authors can open the same item and edit different fields. When one author focuses the body, the other sees their changes and can keep typing in the section field. The formatting buttons stay in place and become available again when the body unlocks. Saving from the first form writes both field values. The second author can then take over the body, edit it and save.

Build with `node integrations/directus/build.mjs`, then run `node integrations/directus/audit-stock.mjs --two-authors`. On Directus 12.7.0, two admin-role accounts used separate Chromium sessions. The test checked the visible drafts against the still-unchanged database before Save, then compared the exact stored HTML and section in both editors. The section input moved zero pixels when the body locked. Stock reopened both saved fields after rollback. This exercises Directus’s WebSocket field locking and handoff. [Build and results](../../artifacts/directus-handover/1691696a-b484-428b-913d-b956f6d1f8c2/report.json) · [Fountain form](../../artifacts/directus-handover/1691696a-b484-428b-913d-b956f6d1f8c2/fountain-shared-draft.png) · [Stock form](../../artifacts/directus-handover/1691696a-b484-428b-913d-b956f6d1f8c2/stock-shared-draft.png)

## Compatibility gaps for existing HTML fields

For a combined desktop Chromium comparison, build the extension and run `node integrations/directus/audit-stock.mjs --paired`. The report records each completed workflow and the active workflow if execution stops. Use `--paired-from=<workflow>` and `--paired-through=<workflow>` to run an inclusive range in a fresh instance, using the function names in the report. Partial reports list earlier skipped workflows and later deferred workflows. When combining evidence, match the Directus image, stock editor chunk, Chromium version and Fountain bundle digest across the reports.

The 27 November 2026 comparison completed all 48 scheduled workflows across two runs of the same Fountain bundle (`5d45a3e`), Directus 12.7.0 image and desktop Chromium 151. Both runs identified the same stock editor chunk. The first run completed 22 workflows before Windows logged TCP port exhaustion at 03:40:35 and Chromium returned `ERR_NO_BUFFER_SPACE`. The second started at text-entity editing and completed the remaining 26, including service restart, continued editing after rollback, multi-author field locking, version conflict recovery, public preview and draft recovery. [First run](../../artifacts/directus-handover/be014fda-2a94-4fa7-8749-53a4cb30e621/report.json) · [Resumed run](../../artifacts/directus-handover/7e63aad2-d279-49b5-bfe0-705e5a617146/report.json) · [Stock after rollback](../../artifacts/directus-handover/7e63aad2-d279-49b5-bfe0-705e5a617146/stock-rollback.png) · [Fountain public preview](../../artifacts/directus-handover/7e63aad2-d279-49b5-bfe0-705e5a617146/fountain-published-preview.png)

The Fountain adapter exposes all 48 built-in toolbar choices registered by Directus 12.7.0 and uses the same 16 default choices in the same order. Those counts cover toolbar configuration. The workflow reports above identify the behaviors tested for each control. [Stock registration](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/index.ts) · [Stock defaults](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/toolbar-default.ts)

Check the field’s existing interface options before switching it to Fountain.

| Existing field configuration | Current migration status |
| --- | --- |
| `keepInlineStyles` | Partially verified. The workflows below cover styled text, stylesheet tags, layout containers, structured tables, images, figures, captions, and iframe previews. CSS declarations that reference external resources go through source review. |
| `keepFormElements` | Verified for the form and editable label workflow below. Enable **Form Elements** to keep supported forms and loose controls in storage. |
| `keepLegacyAttributes` | Verified for the table and iframe workflow below. Enable **Legacy Attributes** on a field that stores these attributes. |
| `keepWrapperElements` | Verified for the nested layout workflow below. Enable **Layout Tags** to keep `div`, `aside`, `header`, `footer`, `nav` and `main`. |
| `noContainerParagraphs` | Verified for the mixed list, quote and table workflow below. Keep this setting enabled when switching a field that already uses it. |
| `extensionOptions` | Supported for scalar field options that supply HTML attribute defaults to a declared mark or container binding. Extension-specific commands, menus and specialized views still need their own adapter. |
| `imageToken` | Verified for image and audio inserted from the file library. The setting applies to Directus asset URLs in drawer previews and new library inserts. |
| Per-file permission rules | Needs verification on a Directus instance with the Custom Rules entitlement. The local permission results above cover collection-level file access. |

Directus itself treats the earlier `tinymceOverrides` setting as deprecated and ignores it. [Pinned field behavior](https://github.com/directus/directus/blob/3e3bdddd20bc5f80200452d2b1aad4e3029c95e4/app/src/interfaces/input-rich-text-html/input-rich-text-html.vue)

### Keep field-specific options for installed extensions

On the **Interface** tab, enable the extension and edit its settings through Directus’s extension options form. Keep the same extension ID and saved option values when switching interfaces. In **Extension bindings**, map an HTML attribute to an option key declared by that extension. The literal in `attributes` supplies the fallback when the option has no configured scalar value. New marks and containers use the resolved value. Existing HTML retains the attribute it already contains.

```json
[
  {
    "title": "Review callout",
    "button": "editorial-review:callout",
    "container": "aside",
    "attributes": { "data-editorial-callout": "review" },
    "attributeOptions": { "data-editorial-callout": "calloutKind" }
  }
]
```

On Directus 12.7.0 in desktop Chromium, an administrator changed **Callout kind** to `urgent` in the native settings form and reopened the form to confirm it persisted. Stock and Fountain saved identical HTML when the author added a new urgent callout beside an existing review callout. Both callouts kept their values after reopening. Run `node integrations/directus/audit-stock.mjs --extension-options` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/66de968f-50cd-43b6-b970-d18da1cc75b5/report.json) · [Reopened field settings](../../artifacts/directus-handover/66de968f-50cd-43b6-b970-d18da1cc75b5/extension-options-settings.png) · [Fountain field](../../artifacts/directus-handover/66de968f-50cd-43b6-b970-d18da1cc75b5/fountain-extension-options.png) · [Stock field](../../artifacts/directus-handover/66de968f-50cd-43b6-b970-d18da1cc75b5/stock-extension-options.png)

### Use the configured asset access token

Keep the field's existing **Image Token** setting when switching to Fountain. It applies to both the Image and Media drawers, including audio. A newly inserted library asset carries the configured token in its saved URL, where readers of the field's HTML can see it. Editing the field does not rewrite previously stored URLs. Drawer previews use the current setting for absolute asset URLs on the configured Directus origin and API path. External URLs and pasted embeds keep their own sources.

On Directus 12.7.0 in desktop Chromium, both editors previewed a private image and audio file picked from the library and saved identical HTML. The saved URLs returned HTTP 200 with the disposable read-only token and HTTP 403 without it. Run `node integrations/directus/audit-stock.mjs --asset-token` after building the extension. [Build identities and access results](../../artifacts/directus-handover/25a7b2f2-6588-4c7a-a663-fd38d6b3cc01/report.json)

### Keep existing paragraph wrappers during migration

With `noContainerParagraphs` enabled, the editor preserves whether the first paragraph in a list item, quote, header cell or table cell had a `<p>` wrapper in storage. New first paragraphs use bare HTML where that preserves their content and attributes. The visual editor still uses paragraphs for editing.

In the Directus 12.7.0 desktop Chromium comparison, authors split a wrapped list item to create a bare item, edited the bare content in a quote and a table cell, and saved and reopened the brief. Both editors saved byte-identical HTML. After rollback, an author edited the new list item in stock Directus and saved it with the same markup. Run `node integrations/directus/audit-stock.mjs --container-paragraphs` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/506c4a52-0a58-48e5-83dd-f25e9821f528/report.json) · [Fountain after reopen](../../artifacts/directus-handover/506c4a52-0a58-48e5-83dd-f25e9821f528/fountain-container-paragraphs.png) · [Stock after reopen](../../artifacts/directus-handover/506c4a52-0a58-48e5-83dd-f25e9821f528/stock-container-paragraphs.png)

### Keep legacy layout tags

With **Layout Tags** enabled, authors can edit existing nested layout elements in the visual editor. Fountain preserves explicit paragraph tags, classes, IDs and supported data and accessibility attributes as part of the stored structure. Stored wrappers carrying unsupported attributes or in locations that the stock schema normalizes go through source review if the visual projection changes their HTML.

In the Directus 12.7.0 desktop Chromium comparison, both editors saved byte-identical HTML after editing bare text and a wrapped paragraph, using undo and redo, and reopening the item. After switching back to stock, the author saved another edit inside the footer. Run `node integrations/directus/audit-stock.mjs --layout-tags` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/5fac1169-60e0-4cea-8a10-9789349f0a93/report.json) · [Fountain after reopen](../../artifacts/directus-handover/5fac1169-60e0-4cea-8a10-9789349f0a93/fountain-layout-tags.png) · [Stock after reopen](../../artifacts/directus-handover/5fac1169-60e0-4cea-8a10-9789349f0a93/stock-layout-tags.png)

### Keep legacy table and iframe attributes

With **Legacy Attributes** enabled, Fountain preserves the field's supported table, row, cell, and iframe attributes. A stored cell width stays separate from the editor's saved column widths. A cell alignment attribute remains on the cell. Fountain keeps its iframe preview sandboxed while retaining the frame's original options in stored HTML. Older tables that require structural normalization go through source review, with supported attribute values carried into the proposed HTML.

In Directus 12.7.0 on desktop Chromium, both editors saved byte-identical HTML after an edit inside a table cell. Resizing the iframe through the media drawer preserved all six legacy frame attributes in Fountain. The stock media drawer removed them on save. After switching back to stock, the author reopened the resized Fountain frame and saved a paragraph edit with the attributes intact. Run `node integrations/directus/audit-stock.mjs --legacy-attributes` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/bae5f86e-4187-49bf-a422-88aca6142401/report.json) · [Fountain after resize](../../artifacts/directus-handover/bae5f86e-4187-49bf-a422-88aca6142401/fountain-legacy-attributes.png) · [Stock after resize](../../artifacts/directus-handover/bae5f86e-4187-49bf-a422-88aca6142401/stock-legacy-attributes.png)

### Keep form elements in stored HTML

With **Form Elements** enabled, supported forms and loose controls appear as inert placeholders in the editor. Authors can edit standalone label text in place. Use **Edit HTML source** to change the form or control itself. Forms with unsupported tags or attributes go through source review before a visual edit can rewrite their HTML.

In Directus 12.7.0 on desktop Chromium, an author changed a loose input label, used undo and redo, and edited the surrounding paragraph. Both editors saved byte-identical HTML, including the existing form, default selection, submit destination and loose input. Stock reopened the Fountain item after rollback and saved a further paragraph edit with the form intact. Run `node integrations/directus/audit-stock.mjs --form-elements` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/5b47124a-dbdf-44bb-8c73-eac3f7a0bf5b/report.json) · [Fountain after reopen](../../artifacts/directus-handover/5b47124a-dbdf-44bb-8c73-eac3f7a0bf5b/fountain-form-elements.png) · [Stock after reopen](../../artifacts/directus-handover/5b47124a-dbdf-44bb-8c73-eac3f7a0bf5b/stock-form-elements.png)

### Preserve supported text styling and stylesheet source

**Inline Styles** preserves supported declarations on paragraphs, headings, styled spans, links and common emphasis marks. The editor shows stored stylesheet contents as text. Source review protects input when the visual projection would change its stored HTML.

In Directus 12.7.0 on desktop Chromium, both editors changed alignment from center to right, kept the paragraph's 40 px margin and saved byte-identical HTML. The saved item kept the heading's letter spacing, the colored span's white-space handling, and the print stylesheet. Stock reopened the Fountain result after rollback and saved another paragraph edit. Run `node integrations/directus/audit-stock.mjs --inline-styles` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/34c45ab4-e44e-459f-8b5e-941b602fc162/report.json) · [Fountain after reopen](../../artifacts/directus-handover/34c45ab4-e44e-459f-8b5e-941b602fc162/fountain-inline-styles.png) · [Stock after reopen](../../artifacts/directus-handover/34c45ab4-e44e-459f-8b5e-941b602fc162/stock-inline-styles.png)

With **Inline Styles** enabled, supported layout declarations stay on lists, list items, quotes, and tables, rows and cells. Enable **Layout Tags** as well for styled `div`, `aside`, `header`, `footer`, `nav`, and `main` wrappers. The Directus 12.7.0 desktop Chromium comparison checked the computed styles before and after editing a list item and table cell. Both editors saved byte-identical HTML. After rollback, stock saved a further paragraph edit with the padding, list marker, row height and table width intact. Run `node integrations/directus/audit-stock.mjs --structural-styles` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/cf1433f0-0fb0-41b2-a8bf-703a9ff67aa6/report.json) · [Fountain after reopen](../../artifacts/directus-handover/cf1433f0-0fb0-41b2-a8bf-703a9ff67aa6/fountain-structural-styles.png) · [Stock after reopen](../../artifacts/directus-handover/cf1433f0-0fb0-41b2-a8bf-703a9ff67aa6/stock-structural-styles.png)

### Keep inline styles on images and media

With **Inline Styles** enabled, Fountain retains supported CSS on images, figures, captions and media. In Directus 12.7.0 on desktop Chromium, both editors saved byte-identical HTML after editing a paragraph alongside a styled figure and iframe. On reopen, both displayed the uploaded figure with its original image width, rounded corners and caption spacing. The stock iframe kept the authored CSS in storage and used its default border in the editor. Fountain displayed the authored border and preserved it through a resize in the Media drawer. Focused regressions cover styled linked images, image drawer edits, native media serialization and source review for styles that reference external resources. Run `node integrations/directus/audit-stock.mjs --media-styles` after building the extension. [Build identities and saved HTML](../../artifacts/directus-handover/dc3cc483-0846-40cd-87c6-b710df4c0020/report.json) · [Fountain after resizing](../../artifacts/directus-handover/dc3cc483-0846-40cd-87c6-b710df4c0020/fountain-media-styles.png) · [Stock after reopen](../../artifacts/directus-handover/dc3cc483-0846-40cd-87c6-b710df4c0020/stock-media-styles.png)
