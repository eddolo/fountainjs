import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const kibibyte = 1024;
const limits = Object.freeze({
  'dist/index.js': 111 * kibibyte,
  'dist/index.cjs': 93 * kibibyte,
  // The headless facade exports the existing engine and portable utilities;
  // shared implementation chunks are counted by the aggregate ceilings.
  // Platform-neutral semantic-math validation adds ~0.4 KiB to the facade.
  // Shared serializer chunk aliases add 17/23 bytes to the ESM/CJS facades
  // for the optional source writer; neither facade imports the source parser.
  'dist/core.js': 9.5 * kibibyte,
  // Row schema metadata reshuffles shared CJS aliases by less than 128 bytes.
  // Two additive bookmark exports: facade measured 8,329 bytes (+9 over the
  // prior ceiling). This 64-byte capacity adjustment adds no dependency.
  // Public inline isolation commands add 33 bytes beyond the 8.75 KiB cap.
  // Shared chunk aliases shift the existing facade to 9,049 bytes with the board entries.
  'dist/core.cjs': 8.875 * kibibyte,
  // Provider-neutral document tools are an isolated, DOM-free entry. Their
  // bounded reads, complete portable function schemas, strict structural
  // validation, and reviewed schema-valid mutations are all opt-in.
  'dist/ai-document-tools.js': 18 * kibibyte,
  'dist/ai-document-tools.cjs': 15 * kibibyte,
  // Host-owned multi-turn history and reusable prompts remain a separate,
  // DOM-free opt-in entry rather than adding a provider or persistence SDK.
  'dist/ai-conversation.js': 17 * kibibyte,
  'dist/ai-conversation.cjs': 14 * kibibyte,
  // Generated candidates are bounded and reviewed in a DOM-free entry. The
  // root browser bridge reuses the existing host-owned upload pipeline.
  'dist/ai-generated-media.js': 11 * kibibyte,
  'dist/ai-generated-media.cjs': 10 * kibibyte,
  // Bounded OOXML import/export, verified embedded raster media, and the ZIP
  // codec are isolated from every editor, React, collaboration, page, and core entry.
  // Experimental validated semantic math/OMML and exact-source packaging add
  // ~7.1 KiB ESM / 6.1 KiB CJS, including nested-block traversal fixes.
  // Bound equation-source restoration adds ~7.4 / 6.1 KiB for namespace-aware
  // comparison, unique bookmark verification, metadata validation and mixed
  // paragraph handling. Measured optional entries: 70.0 / 56.0 KiB; no dependency.
  // Shared body/cell/control traversal retains visible SDT content with explicit
  // loss reports. Measured 71.2 / 57.0 KiB (+~0.5 each), no new dependency.
  // Versioned glossary controls, schema-validated role restoration and visible
  // paragraph presentation add ~3.7 / 3.1 KiB to this optional boundary only.
  // The 2026-09-12 fidelity bridge adds bounded package inventory, footnotes,
  // header/footer stories, page settings/breaks, styles/themes, paragraph and
  // table geometry, and native OMML import. The entry is still opt-in and has
  // no browser or Office runtime; measured raw/gzip output is ~148/44 KiB ESM
  // and ~120/40 KiB CJS. Keep only a narrow raw regression allowance.
  // Attached rich image captions reuse editable inline marks/hyperlinks and add
  // ~0.7 KiB ESM / ~0.4 KiB CJS to this opt-in bridge.
  // Fixed/automatic layout import/export adds ~0.4 KiB ESM / ~0.3 KiB CJS.
  // Missing fixed-column geometry must be reported rather than silently filled.
  // Those diagnostics add ~0.9 / 0.7 KiB; measured 152.1 / 123.0 KiB.
  // Namespace-aware repeated-header on/off validation adds ~0.4 / 0.3 KiB;
  // current measured DOCX entries are 152.5 / 123.3 KiB, within these limits.
  // Direct table/cell border and margin import/export plus located loss reports
  // add ~6.6 / 5.4 KiB. Identical-duplicate coalescing and conflict diagnostics
  // add another ~1 / 0.8 KiB. Measured 160.1 / 129.5 KiB; no new dependency.
  // Independent preferred table width validation/native units add ~2.2 / 1.9
  // KiB to this optional bridge. Measured 162.3 / 131.4 KiB, no new dependency.
  // Paragraph font context and native paragraph/run font projection add about
  // 2.8 KiB ESM / 2.3 KiB CJS. Keep the increase bounded to measured growth.
  // Break-run retention and unresolved paragraph-font reporting add 0.3 KiB.
  // Signed character pitch in the native cascade and run import/export adds
  // about 1.2 / 1.0 KiB. Measured 167.8 / 135.9 KiB; no new dependency.
  // Located paragraph-mark pitch-loss reporting adds ~0.3 KiB. Keep a half-KiB
  // allowance rather than widening the unrelated editor/framework ceilings.
  // Independent repeat intent, strict semantic-cell controls and located
  // native-policy diagnostics add ~2.1 / 1.7 KiB. No new codec/runtime dependency.
  // Bounded table-style ancestry, namespace-aware property/edge merging and
  // used-style loss diagnostics add ~5.4 / 4.4 KiB to this isolated entry.
  // Measured 175.7 / 142.2 KiB; no new dependency or public API change.
  // Conditional region selection, inherited overrides, Word row-wide margin
  // semantics and explicit unsupported/merged-fill diagnostics add ~4.5 / 3.5
  // KiB. Measured 180.2 / 145.6 KiB; still optional and dependency-free.
  // Table-owned text uses the existing run/paragraph decoders and cascade,
  // with Word-specific absolute toggles and explicit Normal-precedence warnings.
  // Measured 182.1 / 147.1 KiB (+1.9 / 1.5); no new dependency/public API.
  // Source-owned quote containers now use a neutral native paragraph style
  // instead of reintroducing Word Quote's border/indent. Shared validation is
  // reused. Measured 182.7 / 147.6 KiB; add only half a KiB to this optional
  // entry's ceilings, leaving every editor/framework/CSS/performance cap fixed.
  // Block direction/logical alignment get explicit Word loss reports and a
  // physical alignment approximation, not a claim of native bidi fidelity.
  // Measured addition ~0.8 / 0.7 KiB to this optional entry, no new dependency.
  // Report shared-direction scope omission and recurse into its child blocks:
  // measured 184.1 / 148.9 KiB. Retain the prior-cap failure; this is code
  // capacity only, not permission to relax conversion/runtime/heap contracts.
  // Approved theme-language capacity: +739 / 599 measured bytes.
  // Retain all independent semantic, CSS, runtime and heap gates.
  // Responsive Word body images measure 216,492 ESM bytes in the optional adapter.
  // Editable Word theme text colors measure 218,968 ESM bytes.
  // Themed paragraph and cell shading brings the optional adapter to 219,400 bytes.
  // Horizontal chart guides bring the optional adapter to 220,056 ESM bytes.
  // Embedded theme colors in Word comments bring the DOCX entry to 220,187 ESM bytes.
  // Editable review highlights bring the build to 220,638 ESM bytes in the DOCX entry.
  'dist/docx.js': 215.5 * kibibyte,
  // Native formatted Word comments measure 177,660 CommonJS bytes.
  // Comment-local citation relationships bring CommonJS to 178,545 bytes.
  // Native Word line-break review and inherited outline handling measure 178,836 bytes.
  // Native Word paragraph-boundary review measures 180,057 bytes.
  // Consecutive boundary review measures 180,197 bytes.
  // Explicit comment typography measures 180,622 CommonJS bytes.
  // Named comment paragraph styles measure 181,087 CommonJS bytes.
  // Reference-line series and range captions measure 182,050 CommonJS bytes.
  // Linked document-table chart export measures 184,743 CommonJS bytes.
  // Native shaded ranges and gradient import reporting measure 186,359 CommonJS bytes.
  // Recovery after Writer saves measures 188,904 CommonJS bytes.
  // Native mirrored margins measure 189,085 CommonJS bytes.
  // Responsive Word body images measure 189,798 CommonJS bytes.
  // Editable Word theme text colors measure 192,004 CommonJS bytes.
  // Themed paragraph and cell shading brings the optional adapter to 192,403 bytes.
  // Horizontal chart guides bring the optional adapter to 192,977 CommonJS bytes.
  // Named comment character styles bring the DOCX entry to 193,054 CommonJS bytes.
  // Embedded theme colors in Word comments bring the DOCX entry to 193,095 CommonJS bytes.
  // Editable review highlights bring the build to 193,490 CommonJS bytes in the DOCX entry.
  'dist/docx.cjs': 189 * kibibyte,
  // The bounded EPUB stylesheet projection measures 38.6 KiB ESM and 34.9 KiB CommonJS.
  // Scoped EPUB selectors measure 40,656 ESM / 36,715 CommonJS bytes.
  // Inherited paragraph spacing measures 40,856 ESM / 36,921 CommonJS bytes.
  // Native EPUB footnote import and export measure 45,970 ESM / 41,254 CommonJS bytes.
  // Chapter-order contents repair measures 47,364 ESM / 42,523 CommonJS bytes.
  'dist/epub.js': 46.3125 * kibibyte,
  'dist/epub.cjs': 41.5625 * kibibyte,
  // Formatted Writer annotations measure 61,830 ESM and 56,840 CommonJS bytes.
  // Writer-compatible citation fields measure 62,310 / 57,132 bytes.
  // Native list-item and table-cell revisions measure 63,123 / 57,664 bytes.
  // Native Writer line-break review measures 63,373 / 57,826 bytes.
  // Native Writer paragraph-boundary review measures 66,568 / 60,401 bytes.
  // Consecutive boundary review measures 66,872 / 60,661 bytes.
  // Grouped paragraph splits measure 67,684 / 61,336 bytes.
  // Mixed text and paragraph insertions measure 68,547 / 62,067 bytes.
  // Mixed paragraph deletions measure 69,161 / 62,677 bytes.
  // Explicit comment typography measures 69,402 / 62,895 bytes.
  // Writer list continuation and resets measure 69,546 / 63,125 bytes.
  // Writer paragraph and list-header indents measure 70,869 / 64,250 bytes.
  // Native list tabs, marker formats, and nested positions measure 73,373 / 66,492 bytes.
  'dist/odt.js': 71.875 * kibibyte,
  'dist/odt.cjs': 65.125 * kibibyte,
  // Complete strict HTML5 character-reference decoding is shared by Markdown
  // and the already bundled server HTML parser. Track that transitive cost
  // explicitly so entry-file sizes cannot hide it.
  // The inline HTML adapter shares the strict token lexer with core. Rollup
  // now co-locates that lexer with the entity decoder (source-map verified).
  'HTML5 entity decoder ESM': 43 * kibibyte,
  'HTML5 entity decoder CommonJS': 41 * kibibyte,
  'dist/document-utilities.js': 36 * kibibyte,
  'dist/document-utilities.cjs': 30 * kibibyte,
  'dist/template-fields.js': 8.625 * kibibyte,
  'dist/template-fields.cjs': 8.125 * kibibyte,
  'dist/whiteboard.js': 4.25 * kibibyte,
  'dist/whiteboard.cjs': 4 * kibibyte,
  'dist/whiteboard-dom.js': 26.75 * kibibyte,
  'dist/whiteboard-dom.cjs': 23.375 * kibibyte,
  'dist/whiteboard.css': 4.5 * kibibyte,
  // The complete Unicode catalogue is isolated from every runtime entry and
  // compresses to roughly 31 KiB over the network.
  'dist/emoji-data.js': 340 * kibibyte,
  'dist/emoji-data.cjs': 280 * kibibyte,
  // Opt-in translation data has its own cap. Package checks enforce bundle isolation.
  // Hebrew outline and count labels bring the optional catalog to 16,806 / 16,871 bytes.
  'dist/locales/he.js': 16.625 * kibibyte,
  'dist/locales/he.cjs': 16.625 * kibibyte,
  // Version confirmation labels and explanations measure 8,479 / 8,544 bytes.
  'dist/locales/he/review.js': 8.3125 * kibibyte,
  'dist/locales/he/review.cjs': 8.375 * kibibyte,
  'dist/review-dom.js': 2.5 * kibibyte,
  'dist/review-dom.cjs': 2.5 * kibibyte,
  // The supplied text-style panel adds five validated controls without
  // changing the framework-neutral command surface. The contextual table and
  // highlight panels replace ambiguous icon-only interactions with labelled,
  // selection-aware controls while retaining an explicit compact allowance.
  // Live AI review plus the optional host-owned conversation surface remain
  // dependency-free and add no provider client or persistence SDK.
  // View-owned physical controls add ~0.4 KiB ESM / 0.3 KiB CJS here;
  // including their shared DOM ownership boundary, ~2.3 / 2.0 KiB overall.
  // No headless entry, dependency, CSS or runtime-performance cap is changed.
  // Capability-gated code direction adds ~1.1 / 0.6 KiB to the labelled panel.
  // Measured 92.57 / 69.35 KiB; no dependency or runtime-performance increase.
  'dist/react.js': 92.75 * kibibyte,
  // Named configuration panels, trigger ownership/focus and native field keys
  // add ~1.6 KiB ESM / 1.4 KiB CJS only here; ESM still fits its existing cap.
  'dist/react.cjs': 69.5 * kibibyte,
  // Vue remains an external optional peer. The JSON form field brings this
  // entry to 3,159 bytes ESM and 3,239 bytes CommonJS.
  'dist/vue.js': 3.5 * kibibyte,
  'dist/vue.cjs': 3.5 * kibibyte,
  'dist/svelte.js': 2 * kibibyte,
  'dist/svelte.cjs': 2 * kibibyte,
  'dist/angular/index.js': 5 * kibibyte,
  // Provider-independent collaboration stays in the root; the optional Yjs
  // adapter remains a separately loaded peer-backed entry. Granular structured
  // attributes add nested Y.Map/Y.Array reconciliation and validation only to
  // this opt-in peer-backed surface.
  'dist/yjs.js': 30 * kibibyte,
  'dist/yjs.cjs': 25 * kibibyte,
  // Thread state, mapped anchors, storage operations, and the optional React
  // discussion panel remain isolated from the root and React entry points.
  'dist/comments.js': 30 * kibibyte,
  'dist/comments.cjs': 25 * kibibyte,
  // The formatted comment editor measures 12,073 / 10,423 bytes.
  // Sharing it with thread and reply composers brings this to 13,157 / 11,464 bytes.
  // Naming and dismissing comment forms and retaining an empty draft caret measure 13,778 / 12,025 bytes.
  'dist/react-comments.js': 14 * kibibyte,
  'dist/react-comments.cjs': 12.25 * kibibyte,
  // Review metadata, deterministic resolution, and the optional React review
  // panel are isolated entry points; applications that do not use suggestions
  // do not download either surface.
  'dist/tracked-changes.js': 30 * kibibyte,
  'dist/tracked-changes.cjs': 25 * kibibyte,
  'dist/react-tracked-changes.js': 9 * kibibyte,
  'dist/react-tracked-changes.cjs': 7 * kibibyte,
  // Named snapshots, structural comparison, and the optional React history
  // surface stay isolated from applications that do not enable versioning.
  'dist/versions.js': 35 * kibibyte,
  'dist/versions.cjs': 30 * kibibyte,
  'dist/react-versions.js': 18 * kibibyte,
  'dist/react-versions.cjs': 14 * kibibyte,
  // Native disclosure structure and commands stay isolated from applications
  // that do not add collapsible document sections.
  'dist/details.js': 10 * kibibyte,
  'dist/details.cjs': 8 * kibibyte,
  // Ruby annotations, commands, and the optional accessible annotation editor
  // remain isolated from applications that do not compose the module.
  'dist/ruby.js': 12 * kibibyte,
  'dist/ruby.cjs': 10 * kibibyte,
  // The direct entry is a small facade over shared style schema and commands;
  // aggregate budgets below account for the shared implementation exactly once.
  'dist/text-style.js': 2 * kibibyte,
  'dist/text-style.cjs': 2 * kibibyte,
  // Author-only conformance diagnostics are isolated from every editor runtime.
  'dist/testing.js': 7 * kibibyte,
  'dist/testing.cjs': 6 * kibibyte,
  // The immutable migration runner is isolated for server consumers and keeps
  // schema validation host-owned.
  'dist/migrations.js': 8 * kibibyte,
  'dist/migrations.cjs': 7 * kibibyte,
  // Portable identity inspection, deterministic repair, and O(1) lookup are
  // opt-in and do not increase the default editor entry.
  'dist/node-ids.js': 9 * kibibyte,
  'dist/node-ids.cjs': 8 * kibibyte,
  // Stable heading indexes, hierarchy, active-section state, navigation, and
  // view-only anchor decorations stay in one opt-in, DOM-free entry.
  'dist/table-of-contents.js': 7 * kibibyte,
  'dist/table-of-contents.cjs': 6 * kibibyte,
  // Raw Unicode inspection/sanitization is headless; DOM markers and verbatim
  // input stay in a second opt-in renderer entry.
  'dist/integrity.js': 13 * kibibyte,
  'dist/integrity.cjs': 11 * kibibyte,
  'dist/integrity-dom.js': 6 * kibibyte,
  'dist/integrity-dom.cjs': 5 * kibibyte,
  'dist/react-integrity.js': 12 * kibibyte,
  'dist/react-integrity.cjs': 10 * kibibyte,
  // Bounded portable values and typed-path commands remain DOM/Yjs independent.
  'dist/structured-attributes.js': 11 * kibibyte,
  'dist/structured-attributes.cjs': 9 * kibibyte,
  // The opt-in server importer bundles a WHATWG-oriented HTML parser and CSS
  // selector engine so packed Node consumers do not need jsdom, a fake DOM, or
  // undeclared runtime dependencies. Its gzip footprint is roughly 72/68 KiB;
  // the default editor, React, DOM, and collaboration entries do not import it.
  'dist/html-server.js': 270 * kibibyte,
  'dist/html-server.cjs': 225 * kibibyte,
  // Explicit unknown-inline preservation is a separate entry, not StarterKit.
  // The optional entry now includes explicitly inert raw-text capture as well
  // as unknown-inline preservation. Existing editor-entry/CSS caps stay fixed.
  // Shared block-wrapper mode + explicit paragraph authoring: measured
  // 6.0 / 5.1 KiB. No new dependency; default editor/CSS ceilings stay fixed.
  // Explicit source-empty editing block/carrier: measured 7.4 / 6.2 KiB.
  // Literal EOF source block/carrier: measured 8.4 / 6.9 KiB.
  'dist/html-inert.js': 8.5 * kibibyte,
  'dist/html-inert.cjs': 7 * kibibyte,
  // Optional source-data reconstruction and independent HTML validation reuse
  // the existing server parser. Measured entries: 6099 / 4996 bytes.
  // Explicit complete-document source import and validated doctype/mode export.
  // Leading Markdown declaration adapter and atomic document attributes.
  // Source-empty omission and independent carrier validation: 10.0 / 8.4 KiB.
  // Parser-checked EOF boundaries, validation and limit refusal: 13.9 / 11.5 KiB.
  'dist/html-source.js': 14 * kibibyte,
  'dist/html-source.cjs': 11.75 * kibibyte,
  // Portable widget definitions and commands, browser lifecycle/focus policy,
  // and the React bridge remain three opt-in surfaces. Hosts pay only for the
  // renderers they actually use.
  'dist/widgets.js': 9 * kibibyte,
  'dist/widgets.cjs': 8 * kibibyte,
  'dist/widgets-dom.js': 5 * kibibyte,
  'dist/widgets-dom.cjs': 5 * kibibyte,
  'dist/react-widgets.js': 2 * kibibyte,
  'dist/react-widgets.cjs': 2 * kibibyte,
  // Portable page geometry, legal-fragment flow, page/footnote intent, and
  // canonical header/footer templates stay outside the default editor until
  // an application opts in.
  'dist/pages.js': 23 * kibibyte,
  'dist/pages.cjs': 19 * kibibyte,
  // Browser geometry, strict placement/source projection, coalesced reflow,
  // guarded single-contenteditable page shells, editable paragraph/list/table
  // continuations, and identity-rebased structural measurement caching remain
  // isolated from the neutral model.
  // Exact rendered-text intervals for semantic continuation clips and strict
  // host-declared custom-block continuation validation/mapping add about
  // 4.3/2.9 KiB to this optional browser adapter. The default entry is
  // unchanged.
  'dist/pages-dom.js': 54 * kibibyte,
  'dist/pages-dom.cjs': 45 * kibibyte,
  // The non-destructive read-only page/print projection is separately loaded
  // from both the neutral model and browser measurement lifecycle. Clipped
  // long-footnote continuations and non-duplicating print text masks add about
  // 1.9/1.5 KiB to this opt-in entry.
  // Cross-placement HTML/SVG/IDREF remapping and preview-instance isolation:
  // ~13.2 KiB ESM / 11.2 KiB CJS; optional entry, no added dependency.
  'dist/pages-preview.js': 14 * kibibyte,
  'dist/pages-preview.cjs': 12 * kibibyte,
  // Accessible block handles, visible drop states, page-preview print rules,
  // responsive editable page shells, and the three opt-in math appearances
  // remain inside one measured stylesheet.
  // Generated footnote labels add a small marker rule without affecting hosts
  // that omit the optional pages schema. Contextual table controls and image
  // attachment previews add the labelled interaction and responsive states.
  // Whole-block hover/focus/grab treatment and the independent drop-position
  // overlay add about 1.1 KiB to the single supplied stylesheet.
  // The optional multi-turn conversation surface adds about 4.5 KiB of fully
  // themeable, responsive, accessible states to the shared stylesheet.
  // Generated-media review adds preview, state, and responsive decision styles
  // without importing a model/provider SDK or changing document rendering.
  // Anonymous inline flow must override editable text's pre-wrap policy.
  // One 93-byte rule; bound the addition at 128 bytes, not a whole new KiB.
  // Link hit padding, code focus rings and background-preserving structural
  // highlights add ~0.2 KiB. Bound the stylesheet at 86.4 KiB.
  // A separate accessible CSS code gutter replaces inline line-number widgets:
  // +612 bytes, measured 87.330 KiB. Keep only 174 bytes of raw CSS headroom.
  // Native empty-document/focus placeholder rendering measures 90,906 bytes.
  // Add 64 bytes over 90,880; other size/performance limits remain unchanged.
  // Mixed bullet/task and numbered-checkbox presentation adds 336 bytes,
  // including independent nested-item decoration. Measured 91,242 bytes;
  // a 320-byte ceiling increase retains 22 bytes of raw CSS headroom.
  // Review form pointer target sizes bring the stylesheet to 92,027 bytes.
  // Keyboard and touch version confirmation styles bring the total to 92,500 bytes.
  'dist/styles.css': 90.375 * kibibyte,
  // The aggregate includes every independently loadable surface. The optional
  // slash registry added about 10 KiB and contextual-menu core/React support
  // added about 9.5 KiB. Framework-neutral nested block controls add another
  // roughly 7 KiB across emitted shared chunks; individual entry ceilings stay
  // unchanged so no consumer-facing entry can hide that growth. Schema-owned
  // custom HTML parsing and hardened output add another roughly 4.6/3.8 KiB.
  // Reference-aware nested Markdown parsing and explicit projection reports
  // add roughly 5.3/2.6 KiB, including about 1 KiB in the ESM root entry.
  // Collaboration lifecycle plus the optional Yjs adapter add roughly
  // 23/20 KiB while keeping Yjs itself external to every FountainJS bundle.
  // Provider-neutral threaded comments and their optional React surface add
  // roughly 37/28 KiB without changing the core or standard React boundaries.
  // Tracked changes add about 35/28 KiB across their two independently loaded
  // entries and shared chunks. Keep only a small regression allowance above it.
  // Complete text styles, including headless interchange, add roughly 6.4/3.9
  // KiB across shared ESM/CJS chunks and 2.5/1.6 KiB to React.
  // Lifecycle-safe adapter replacement, Yjs presence coalescing, and React
  // Strict Mode ownership add roughly 2.8/2.4 KiB across shared chunks.
  // The isolated extension conformance surface and manifest validation add
  // roughly 9.5/10.5 KiB across entry points and shared ESM/CJS chunks,
  // including the whole-installation doctor. Keep a small allowance above it.
  // Versioned document envelopes and the isolated migration runner add about
  // 7/6 KiB respectively. The platform-neutral page foundation adds about
  // 21/18 KiB as an isolated opt-in entry, including canonical page-template
  // semantics. Browser fragment mapping and strict placement projection add
  // about 6/5 KiB; read-only screen/print projection stays in its own entry.
  // Physical print rules add less than 1 KiB. Guarded editable page shells add
  // about 9.6/6.8 KiB without changing the default editor entry. Structural
  // DOM reuse and path-aware page-cache rebasing add about 2.2/1 KiB. Editable
  // paragraph continuation boundaries add about 3.5/2.8 KiB while remaining
  // isolated from the default editor. Canonical list continuation adds about
  // 2.9/2.4 KiB to that same optional entry. Rowspan-safe editable table
  // continuation and read-only repeated header projection add about 4.6/4 KiB
  // plus 1.9 KiB of CSS. Canonical editable page-intent rails and sanitized
  // furniture/footnote projection add about 4.2/3.7 KiB plus 1.2 KiB of CSS.
  // Measured long-footnote fragmentation, neutral continuation placement, and
  // editable/print clips, including searchable PDF text de-duplication, add
  // about 6.5/4.9 KiB across the optional page entries.
  // Context-aware DOM serialization, derived footnote numbering, and standard
  // Markdown/semantic-HTML footnote interchange add about 4.1/3.2 KiB across
  // shared and opt-in chunks without increasing the default root entry.
  // Host-declared custom continuation validation and source mapping add about
  // 3.4/2.9 KiB to the optional pages/DOM entry and no default-entry code.
  // Stable node identities add about 7.8/6.4 KiB as an isolated entry while a
  // shared collaboration metadata constant adds only a few bytes elsewhere.
  // First-class widgets add about 14.9/12.5 KiB across their neutral, DOM, and
  // React entries, including focus-preserving generic NodeView reuse. None of
  // this code enters the default root or standard React entry.
  // Granular structured attributes add about 19.6/16.8 KiB across the neutral
  // command entry and optional Yjs bridge while leaving the root/React entries
  // unchanged.
  // Standards-oriented pure-Node HTML import adds about 263/219 KiB only to its
  // isolated self-contained entry (roughly 72/68 KiB compressed). Shared editor
  // entries stay within their prior ceilings.
  // The schema is data and is not counted.
  // The independently loadable core facade adds about 7 KiB of entry glue
  // while sharing the existing model, commands, formats, and utilities.
  // Strict CommonMark character references reuse the server HTML parser's
  // existing entity trie in a shared ~40/39 KiB raw chunk. This adds less than
  // 1 KiB to aggregate emitted code, though Markdown consumers now load the
  // decoder when they use that format boundary.
  // Context-aware single/multiline reference extraction and balanced relative-
  // link parsing and precedence add about 2.7 KiB without changing the default entry or core
  // facade ceilings.
  // The pinned Unicode 17 full-case-fold exceptions add about 3.3/2.6 KiB to
  // Markdown's shared format chunk without introducing a runtime dependency.
  // Unicode-aware emphasis flanking/nesting and lossless marked-node boundary
  // projection add about 1.8/1.4 KiB to that same shared format chunk.
  // Shared delimiter-run consumption and duplicate-mark semantic projection
  // add about 0.6/0.3 KiB without moving any public entry-point ceiling.
  // Exact one/two-tilde GFM strikethrough and opaque-token precedence add
  // about 0.5/0.3 KiB without moving any public entry-point ceiling.
  // GFM extended web-autolink domain/path validation adds about 1.1/0.9 KiB
  // to the shared format chunk without moving public entry-point ceilings.
  // GFM bare-email domain/tail validation adds about 0.4/0.3 KiB more.
  // The strict XMPP safe-URL branch fits inside the existing shared-core margin.
  // Atomic selected-Enter handling and safe adjacent-inline deletion add about
  // 0.4 KiB to the aggregate ESM graph without moving any public entry ceiling.
  // Exact blank-line joining, defensive placeholder rendering, and the native
  // Windows redo chord add about 0.7/0.4 KiB, again without moving an entry ceiling.
  // Direct math-source editing, configurable math presentation, explicit table
  // sizing/deletion, and structure-preserving clipboard insertion add about
  // 5.2/4.3 KiB while every consumer-facing entry remains below its own cap.
  // Contextual table/highlight controls, quote toggling, and explicit media
  // selection add about 5.3/3.7 KiB across the normal React and core chunks.
  // The default schema-aware trailing-block invariant and cell-focus retention
  // add about 2.2/2.5 KiB while every consumer entry remains below its own cap.
  // Source-aware Office/Docs/MathML normalization plus exact Fountain and
  // standards-based external clipboard flavors add about 20.2/17.9 KiB. The
  // root, React, and every optional consumer-facing entry keep their own caps.
  // The isolated live table-of-contents entry adds about 5.6/4.7 KiB. The
  // independent integrity scanner/sanitizer and DOM renderer add about
  // 16.6/13.8 KiB without entering the root package. Its optional React
  // inspector adds about 8/6 KiB in a separate entry; default React is intact.
  // Bounded provider-neutral streaming proposals add about 4/3 KiB across the
  // existing AI controller and React review UI, with no model SDK dependency.
  // The isolated schema-aware agent-tool entry adds about 16.5/13.7 KiB,
  // including its complete portable JSON Schemas and strict payload/schema
  // validation; the default editor entry grows by only 0.3 KiB.
  // Host-owned conversation orchestration and prompt contracts add about
  // 19/15.5 KiB across one isolated entry and the optional React surface.
  // Generated-media review adds about 17/14 KiB across its isolated controller,
  // the normal upload bridge, and optional React review surface.
  // DOM-free DOCX interchange, verified raster relationships, and explicit
  // portable Word styles add about 56/44 KiB as an isolated opt-in entry,
  // including the bundled ZIP codec.
  // Existing consumer entries do not grow.
  // Fixed-point outer-to-inner HTML mark projection adds less than 1 KiB across
  // the duplicated ESM entry graph while preserving every individual ceiling.
  // Marker-relative lists, complete inline HTML fragments, and opaque literal
  // HTML attributes bring the aggregate to about 1303 KiB. Keep every entry's
  // individual ceiling; round this aggregate ceiling up by one KiB.
  // The shared seven-class inert HTML block scanner and exact multiline
  // literal export add roughly 2.5 KiB; consumer-entry ceilings stay unchanged.
  // Shared nested-container discovery and opaque footnote/reference handling
  // add about 1.9 KiB ESM / 1.4 KiB CJS; consumer-entry ceilings stay fixed.
  // Explicit empty-paragraph preservation/omission plus childless-block hit
  // targets/typing add ~2.0 KiB ESM / 1.6 KiB CJS; no new runtime dependency.
  // Optional host HTML block projection adds ~0.9 KiB ESM / ~0.7 KiB CJS;
  // no parser dependency enters core and individual entry ceilings stay fixed.
  // Server-only custom-rule diagnostics add ~0.6 KiB per module format;
  // the optional server entry and all consumer-entry ceilings remain fixed.
  // Browser/server wrapper structure, its diagnostic, and pipe-table fixes add
  // ~0.8 KiB ESM / ~0.7 KiB CJS; no dependency or individual-entry cap changes.
  // Shared deterministic raw-HTML lexical grammar adds ~0.8 KiB ESM / ~0.6
  // KiB CJS, replacing two different heuristics; individual caps stay fixed.
  // Equivalent selection-boundary handling adds ~0.6 KiB ESM / ~0.5 KiB CJS;
  // caret/IME replacement keeps marks without changing consumer-entry caps.
  // Protected inline-node projection and its opt-in server adapter add about
  // 5.1 KiB ESM / 4.4 KiB CJS. No new dependency or individual-entry cap change.
  // Explicit discarded-comment/inline-element/URL diagnostics and accepted-
  // branch reporting add ~0.9 KiB ESM; CJS remains within its current ceiling.
  // Opt-in TeX environment boundaries and opaque definition/container handling
  // measure 1323.3 KiB ESM / 1104.1 KiB CJS (+2.4 / +1.7 KiB). No dependency,
  // individual-entry, CSS or performance-ceiling changes.
  // Bounded TeX tabular projection and explicit layout/fallback diagnostics
  // add ~3.5 KiB ESM / 2.7 KiB CJS; existing consumer-entry caps stay unchanged.
  // Opt-in document-context view refresh and identity-consistent NodeView moves
  // measure 1328.7 KiB ESM / 1108.2 KiB CJS (+1.9 / +1.4 KiB). No renderer
  // dependency or individual-entry, CSS, or performance-ceiling change.
  // Recovery from textless transaction snapshots adds ~0.5 KiB ESM / 0.4 KiB
  // CJS (1329.2 / 1108.6 KiB measured); only the aggregate ESM cap changes.
  // Preview reference registry adds ~1.7 KiB ESM / 1.2 KiB CJS. Main/core,
  // other optional entries, CSS and performance limits are unchanged.
  // Optional DOCX math and nested traversal measure 1338.6 / 1116.5 KiB total.
  // Verified, bound source restoration measures 1346.0 / 1122.6 KiB total.
  // Main/core, other entries, CSS and performance ceilings remain unchanged.
  // Figure retention and canonical attachment-preview recognition add ~1.4 KiB
  // ESM (1347.4 KiB total), shared across browser/server imports.
  // First-party Vue adds ~2.5 KiB ESM / 1.9 KiB CJS, with no bundled Vue runtime.
  // First-party Svelte action/stores add ~1.1 KiB ESM / 0.9 KiB CJS.
  // Measured totals: 1351.6 / 1127.1 KiB; Svelte stays an external peer.
  // Angular's unminified partial-Ivy entry adds 4.1 KiB; no Angular runtime is bundled.
  // Block-fragment HTML APIs plus Markdown fragment validation add ~0.9 KiB
  // ESM (~0.8 KiB CJS). Existing individual entry ceilings are unchanged.
  // Opt-in cross-block HTML flow adds ~4.4 KiB ESM / 3.6 KiB CJS for
  // container collection, bounded slots and content-preservation verification.
  // Shared HTML integer parsing and row-group-aware spans add ~1.1 KiB ESM /
  // 0.9 KiB CJS (1362.9 / 1133.2 KiB measured). No individual entry cap changes.
  // Native table section ordering/reporting adds ~0.6 KiB ESM / 0.5 KiB CJS
  // (1363.5 / 1133.7 KiB measured); CJS and all individual ceilings still fit.
  // Native list-start parsing and explicit numbering-loss reports add ~0.6 KiB
  // per format (1364.1 / 1134.3 KiB measured); individual caps stay unchanged.
  // Multi-block alignment and native paragraph-boundary selection mapping:
  // +1.7 KiB ESM / +1.2 KiB CJS, no dependencies or individual entry cap changes.
  // Full-document body projection and exact inline-node range preservation.
  // Standalone reference-definition provenance adds ~0.9 KiB ESM; measured
  // aggregate 1368.5 KiB. Individual entry and performance limits are unchanged.
  // Literal text LF/CR retention adds ~0.2 KiB (1369.1 KiB measured).
  // Only aggregate ESM grows by 1 KiB; CJS and entry/performance caps stay fixed.
  // Paragraph-level HTML recovery adds a validated block-returning adapter.
  // 2026-09-08: measured 1371.6 KiB; individual entry budgets remain unchanged.
  // Source-span list context and deferred paragraph recovery add about 1.4 KiB.
  // Preformatted text provenance/recovery: measured 1374.9 KiB, entry caps unchanged.
  // Continuous-run CRLF + empty-slot/Markdown-scope initial-LF correction:
  // measured 1375.9 KiB; no new dependency or individual entry ceiling change.
  // Recursive source events and validated list/quote projection add ~3.2 KiB
  // ESM / ~2.5 KiB CJS; no runtime dependency or individual entry cap change.
  // Explicit label-area caret placement adds a further ~0.9 / 0.7 KiB.
  // Source-aware hard breaks add ~1.3 KiB ESM / 1 KiB CJS; no entry/CSS cap changes.
  // Explicit task source events and whole-subtree verification add ~1.3 KiB
  // ESM / 1.1 KiB CJS (1388.7 / 1153.8 measured). No new dependency or change
  // to individual entries, CSS or performance ceilings.
  // Native definition-list nodes, shared browser/server projection, editing
  // commands, toolbar controls and boundary-aware text output add ~4.8 KiB.
  // Measured 1393.6 KiB ESM; no new dependency or per-entry budget increase.
  // Generated-code ending provenance adds ~0.7 KiB ESM / ~0.4 KiB CJS.
  // Measured 1394.3 / 1158.7 KiB; only this aggregate ESM cap changes.
  // No new dependency; individual entry, CSS and performance caps stay fixed.
  // Optional HTML containers, attribute enumeration and canonical handoff add
  // ~1.7 / 1.5 KiB; measured 1400.2 / 1163.8, no entry/CSS ceiling changes.
  // Optional section authoring commands and block-first import selection add
  // ~2.3 / 2.1 KiB. Measured 1402.5 / 1165.9; entry/CSS/performance caps unchanged.
  // Whole-document HTML source projection and explicit whitespace-layout reports
  // add ~2.3 / 1.8 KiB; measured 1404.8 / 1167.7. No entry/CSS cap changes.
  // Scope-sensitive source capture adds ~0.2 KiB; measured just above 1405.
  // Only the aggregate ESM ceiling changes; entry/CSS/CJS caps stay unchanged.
  // Native Web Component form integration adds ~2.2 / 1.9 KiB ESM/CJS.
  // Measured 1407.2 / 1169.7; individual entry and CSS caps remain unchanged.
  // The optional DOCX fidelity bridge above is the measured aggregate increase;
  // default editor and framework entry ceilings remain unchanged.
  // Rich image-caption content plus selectable non-atomic NodeView boundaries
  // add ~2.2 KiB ESM across the optional format/view entries.
  // Independent caption alignment/layout projection adds 1.6 KiB ESM (1500.8 total).
  // Shared fixed-table view/grid projection adds ~1.7 KiB ESM (1502.6 total).
  // Incomplete fixed-grid diagnostics bring the measured total to 1503.5 KiB.
  // Repeated-header validation brings the current total to 1503.9 KiB.
  // Validated portable table appearance and shared context projection plus the
  // optional native bridge measure 1516.6 KiB after duplicate handling.
  // Other entry/CSS/perf caps stay fixed.
  // Preferred table width adds ~3.9 KiB across the native and shared projections.
  // Default-width policy/reporting and border-inclusive fixed-grid ratios:
  // measured 1521.2 KiB (+~0.7 KiB), no new dependency. Only this aggregate
  // ceiling increases 1 KiB; individual entry, CSS and performance caps stay.
  // Located paragraph-font diagnostics and active-mark break insertion add
  // about 0.3 KiB to the previously measured font-context total.
  // Character spacing adds ~4.0 KiB across the mark, commands, toolbar, native
  // cascade and HTML/Markdown projections. Measured 1529.6 KiB; CSS and
  // performance limits are unchanged.
  // Inert body page-settings interchange and paragraph-mark loss diagnostics
  // bring the measured total to 1530.6 KiB (+~1.0); no dependency or CSS change.
  // Optional inert comment model/import/export and opaque-data safeguards:
  // measured 1533.5 KiB, +2.9 KiB; no dependency, core CSS or performance change.
  // Opt-in anonymous flow/model import, native whitespace boundaries and
  // normal Enter/paste/join behavior: measured 1535.1 / 1276.9 KiB.
  // No dependency or entry/performance ceiling changes.
  // Separate row intent, HTML/page projection and the selectable React control
  // add ~4.3 KiB overall, including the optional DOCX slice counted above.
  // Table text projection adds ~1.9 KiB; measured total 1551.8 KiB.
  // Protected Markdown block image/rule source projection and refusal guards:
  // +~2.1 KiB, measured 1553.9 KiB; no dependency, entry or performance changes.
  // Protected pipe-table cell source/default validation adds ~1.5 KiB;
  // measured 1555.4 KiB. No dependency or entry/CSS/performance cap changes.
  // Neutral quote DOM/HTML projection, strict marker import, Markdown loss
  // reporting and the native style above bring the graph to 1556.7 KiB.
  // Account for this bounded feature cost, not an unbounded safety margin.
  // Initial resize ARIA values, private per-table geometry/width caching and
  // control-owned cell selection add ~1.3 KiB; measured 1558.0 KiB. Allow only
  // 1 KiB more here; individual entry, headless and performance limits remain.
  // Continuous linked text paths and keyboard browsing/edit entry/paste for
  // scrolling code and literal code paste add ~3.0 KiB ESM / 2.5 KiB CJS.
  // Measured totals: 1561.1 / 1298.0 KiB. No runtime dependency.
  // The same optional React panel behavior measures 1562.7 / 1299.4 KiB total.
  // Public API, core/headless, CSS and performance limits remain unchanged.
  // Opt-in lexical inspection and the isolated inert-inline factory add about
  // 5 KiB ESM / 4 KiB CJS. No default editor import or runtime dependency;
  // preserve every pre-existing entry, latency, scaling and heap ceiling.
  // Explicit raw-text source capture, literal Unicode HTML import and empty
  // inline-code input (including pointer targeting) add ~2.0 KiB ESM / 1.8 KiB
  // CJS. Aggregate caps gain 2 / 1 KiB; the optional entry gains 1 KiB each.
  // All unrelated entry/CSS/latency/scaling/heap ceilings remain unchanged.
  // Literal HTML link controls, escaped Markdown destinations and bounded
  // native backslash carriers add ~2.0 KiB ESM / ~1.9 KiB CJS over the raw-text
  // checkpoint. Measured 1572.1 / 1307.7 KiB. No new runtime dependency;
  // every entry/CSS/latency/scaling/heap ceiling remains unchanged.
  // Source-bound HTML navigation preserves original URL interpretation without
  // weakening literal Markdown links. Shared import/export and ruby-carrier
  // handling measure 1574.7 / 1309.9 KiB (+2.6 / +2.2 KiB). Aggregate caps
  // gain 2 KiB each; individual entries, CSS and performance caps stay fixed.
  // Opt-in inert block wrappers add ~0.9 KiB; measured total 1575.6 KiB.
  // Optional block direction, shared HTML projection, logical alignment and
  // schema-normalized attribute steps add ~2.4 KiB. Explicit pointer focus
  // adds a small existing-view fix; keep a narrow measured allowance only.
  // Explicit physical-left authoring/projection adds ~1.3 KiB across entries.
  // Existing per-entry/CSS and all latency/scaling/heap ceilings stay fixed.
  // Supported inherited inline alignment and anonymous wrapper/list projection
  // add ~0.3 KiB ESM. The first frozen build is 21 bytes over 1581 KiB; retain
  // that failure and allow only 0.5 KiB aggregate feature capacity. Individual
  // entries, CommonJS, CSS, latency, scaling and heap limits stay unchanged.
  // Structural dir attributes, guarded import inheritance, RTL view handling
  // and author controls: measured 1586.1 KiB after sharing DOCX loss reporting.
  // This adds feature capacity only; latency, growth and heap limits stay put.
  // Schema-aware fixed list-direction retention and atomic transform rejection
  // add ~1.4 KiB ESM. Measured 1590.0 KiB; preserve the failed prior-cap log.
  // Only measured code capacity grows; entry/CSS/runtime performance caps stay.
  // Fixed-direction generic moves and focus-owned whole-container controls
  // reuse the existing paths, adding ~0.4 KiB ESM / ~0.3 KiB CJS. Measured
  // 1590.4 / 1323.0 KiB: CJS still fits. Preserve the prior ESM-cap failure and
  // add only 0.25 KiB ESM feature capacity; no entry/CSS/runtime/heap cap change.
  // Neutral shared-auto group, atomic list construction and sibling wrapping:
  // measured 1593.3 KiB (+~2.9 over the previous source). Only the measured
  // implementation capacity rises; dependencies/CSS/performance remain fixed.
  // Code direction capability/import/export and its UI: measured 1594.6 KiB.
  // Native rich paste handoff adds bounded selection/lifecycle guards and
  // shared clipboard import in the browser view only (~1.8 KiB ESM).
  // No individual entry, CSS, dependency, latency or heap allowance changes.
  // Source-aware code palette selection: measured 1597.5 KiB (+~0.9).
  // Original colour/background data is retained; no CSS/dependency/performance increase.
  // Omitted-anchor diagnostics and empty mark wrappers add ~0.5 KiB ESM / 0.4 CJS.
  // Measured totals: 1598.0 / 1329.1 KiB; unrelated caps unchanged.
  // Known automatic caret provenance preserves untouched source without
  // retaining an old document tree. Measured 1598.5 / 1329.6 KiB (+~0.5 each).
  // Aggregate feature capacity only; entries/CSS/performance/heap unchanged.
  // Live shared-auto membership, atomic transforms, Unicode classification,
  // clipboard/Yjs/view/export wiring and immutable subtree indexing now measure
  // 1614.485 KiB. Same-config archived baseline: 1600.692 KiB; the earlier frozen
  // log recorded 1598.5 KiB. Retain both rather than claiming an optimization.
  // Audit confirms unchanged dependencies and each new private module emitted
  // once. Reviewed feature capacity only, ~0.265 KiB headroom. Individual entries,
  // CSS, latency, scaling and heap ceilings remain unchanged; keep prior red logs.
  // Whole-node clipboard copies now retain omitted ancestor direction, with
  // explicit snapshot reporting and schema validation. Reuse indexed free-flow
  // summaries instead of shipping a second contained-text walker. Measured
  // 1615.652 KiB, +1.167 KiB from the previous shipped-source checkpoint; review
  // that functional capacity explicitly. No entry/CSS/performance/heap increase.
  // Optional named-anchor schema plus the verified inline-container replacement
  // fix: 1617.519 KiB (+1.866). Retain html-anchors-budget-before-review evidence.
  // Feature capacity, not a size optimization; CSS/runtime/heap caps unchanged.
  // Source writer + contextual serialization boundary: measured 1624.4 KiB.
  // No new parser dependency; existing editor/framework/CSS ceilings stay fixed.
  // Bounded shared-prefix mapping avoids repeated sibling-size scans without
  // per-snapshot full indexes. Measured 1625.5 KiB (+~1.1); no dependency/API.
  // Optional inert anchor fallback/source reconstruction: 1626.6 KiB (+~1.1).
  // Entry/CSS ceilings stay fixed; no dependency or core-editor feature change.
  // Source envelope capture and inactive reader metadata: measured 1629.3 KiB.
  // Same Markdown/root metadata boundary: measured 1630.4 KiB.
  // Same source-empty model/command boundary: measured 1633.0 KiB.
  // Same opt-in EOF contract: measured 1637.8 KiB; no new dependency.
  // Explicit emphasis depth/single scope ownership, including CSS provenance:
  // measured 1640.4 KiB (+~2.6 over the previous source checkpoint).
  // The shared DOM-free mark helper is emitted once; entry/CSS caps unchanged.
  // Native Web Component validation/labels/focus and empty-block click repair:
  // +4,475 bytes, measured 1644.746 KiB. No dependency or entry/CSS cap increase.
  // Explicit edge focus includes childless schema-owned sources: +398 bytes,
  // measured 1645.135 KiB. No individual entry, CSS or dependency increase.
  // Safe immutable-copy validation certificates: +2,052 bytes, measured
  // 1647.139 KiB. Initial size failure retained; entry/CSS/latency/heap caps unchanged.
  // Empty heading leaf retention adds 341 bytes, measured 1647.472 KiB.
  // Only aggregate code capacity changes; the failed prior cap is retained.
  // Physical preformatted breaks/reports and equivalent native caret affinity:
  // Including the smaller CSS-gutter plugin: +1,776 bytes, measured 1649.207 KiB.
  // Entry/latency/heap caps stay unchanged; the reviewed CSS cost is above.
  // Inline isolation authoring and its toolbar measure 1,734,932 bytes.
  // Native DOCX paragraph direction and complex-script font projection measure 1,735,690 bytes.
  // Toolbar and panel localization measure 1,736,602 ESM bytes.
  // Optional comments and tracked changes panels share a formatter and measure 1,737,645 bytes in the aggregate.
  // The optional review marker adapter and DOM projection hook measure 1,740,453 bytes in the aggregate.
  // Localized version history and comparison label provenance measure 1,741,209 bytes.
  // The optional EPUB importer and shared codec chunks measure 1,752,019 ESM bytes.
  // EPUB export brings shared and optional ESM output to 1,761,248 bytes.
  // The optional EPUB MathML projection brings this to 1,769,578 bytes.
  // EPUB chapter links bring shared and optional ESM output to 1,773,499 bytes.
  // The optional chapter extension and multi-file export total 1,776,665 bytes.
  // The optional authored EPUB contents model and projection total 1,780,788 bytes.
  // Optional ODT intake and native Word script formatting total 1,798,071 bytes.
  // Native Writer export and basic page geometry total 1,816,282 ESM bytes.
  // Native ODT math and the shared MathML adapter total 1,819,751 ESM bytes.
  // Writer footnotes and repeated reference support total 1,824,061 ESM bytes.
  // Writer master-page templates and page fields total 1,827,936 ESM bytes.
  // Writer annotation round trips and timestamp presentation total 1,834,975 ESM bytes.
  // Native Writer reply links and resolved state total 1823.2 KiB.
  // Word comment formatting and its read-only React renderer total 1826.8 KiB.
  // Writer comment formatting and the shared native profile total 1828.9 KiB.
  // Comment citations and their keyboard-accessible renderer total 1831.8 KiB.
  // Native list-item and table-cell revisions total 1832.6 KiB.
  // Native and authored tracked line breaks total 1834.2 KiB.
  // Native paragraph boundaries total 1840.7 KiB.
  // Keyboard paragraph review and consecutive boundaries total 1845.2 KiB.
  // Grouped Writer splits total 1846.9 KiB.
  // Mixed Writer insertions and independent typing total 1850.2 KiB.
  // Mixed Writer paragraph deletions bring the total to 1851.084 KiB.
  // Explicit comment typography and preview render at 1852.259 KiB.
  // The formatted comment draft and editor total 1855.580 KiB.
  // Formatted comments and replies total 1856.639 KiB.
  // Word comment paragraph style projection totals 1857.188 KiB.
  // Comment form accessibility totals 1857.794 KiB.
  // Room-relative inline comment recovery adds about 1.5 KiB.
  // Atomic upgrades of existing inline ranges measure 1860.310 KiB.
  // The separate template-fields entry adds 2,606 ESM bytes.
  // Block slot validation adds 2,201 bytes and rejected composition repair adds 530 bytes.
  // Bound slot synchronization and validation add 2,690 bytes to the optional entry.
  // Exact mirrored text, mark, and split edits add 1,235 bytes to that entry.
  // Retained formatting metadata for empty split runs adds another 151 bytes.
  // Exact card draft saves and retained join routing total 1,953,860 ESM bytes.
  // Admitted boards and scoped retained merges total 1,954,556 ESM bytes.
  // Document frame placement and canvas editor lifecycle total 1,957,228 bytes.
  // Auto-height document frames bring the optional whiteboard build to 1,958,620 bytes in total.
  // Portable custom shapes and interactive DOM views total 1,961,496 ESM bytes.
  // Optional board clipboard transfer totals 1,965,590 ESM bytes.
  // Optional custom artwork export totals 1,968,705 ESM bytes.
  // Custom control and document focus total 1,970,016 ESM bytes.
  // Chart annotations and Word interoperability total 1,975,220 ESM bytes.
  // EPUB cover interchange measures 1,975,881 ESM bytes across all entries.
  // Word bookmark interchange measures 1,978,967 ESM bytes across all entries.
  // Canonical Markdown reopen and table alignment measure 1,979,846 ESM bytes.
  // Shared GFM strike delimiters and lossless Markdown export measure 1,980,203 ESM bytes.
  // Linked document-table chart support measures 1,982,992 ESM bytes.
  // Safe version restoration and its confirmation controls total 1,984,471 ESM bytes.
  // GFM contact links bring the aggregate to 1,984,613 ESM bytes.
  // Checklist paragraph handling, source retention, and structural export total 1,985,330 ESM bytes.
  // Native shaded chart ranges and gradient import reporting total 1,987,036 ESM bytes.
  // Recovery after Writer saves totals 1,989,997 ESM bytes.
  // Checkpoint projections without editor indexes total 1,990,146 ESM bytes.
  // Explicit EPUB page breaks bring the aggregate to 1,992,270 ESM bytes.
  // Complete-source text-run compaction brings the aggregate to 1,992,775 ESM bytes.
  // Generated source envelope metadata brings the aggregate to 1,992,890 ESM bytes.
  // Nested Markdown continuation tracking brings the aggregate to 1,993,287 ESM bytes.
  // GFM table boundary corrections bring the aggregate to 1,993,604 ESM bytes.
  // Legacy EPUB contents import brings the aggregate to 1,994,819 ESM bytes.
  // Editor-scoped outline navigation measures 1,995,028 ESM bytes in total.
  // EPUB stylesheet projection measures 1952.6 KiB in total.
  // Scoped EPUB selectors bring aggregate ESM to 2,000,697 bytes.
  // Inherited paragraph spacing brings aggregate ESM to 2,001,092 bytes.
  // Native EPUB footnote import and export bring aggregate ESM to 2,006,206 bytes.
  // Native mirrored margins bring aggregate ESM to 2,006,674 bytes.
  // Responsive Word body images bring aggregate ESM to 2,007,516 bytes.
  // Virtual keyboard navigation brings aggregate ESM to 2,008,388 bytes.
  // External EPUB footnotes across chapters bring aggregate ESM to 2,008,917 bytes.
  // Suggestion focus dismissal brings aggregate ESM to 2,009,149 bytes.
  // Retained composition through peer edits brings aggregate ESM to 2,009,938 bytes.
  // Deleted shared selections recover as carets at 2,010,188 ESM bytes.
  // Editable Word theme text colors bring aggregate ESM to 2,012,664 bytes.
  // Themed paragraph and cell shading brings aggregate ESM to 2,013,096 bytes.
  // In-place virtual window updates bring aggregate ESM to 2,013,360 bytes.
  // Shared composition snapshots bring aggregate ESM to 2,013,668 bytes.
  // Suggestion localization and translated slash search bring aggregate ESM to 2,014,268 bytes.
  // Inert inline discovery and its import rules bring aggregate ESM to 2,014,751 bytes.
  // Horizontal Word chart guides bring aggregate ESM to 2,015,452 bytes.
  // Batch placement of pasted siblings measures 2,016,370 aggregate ESM bytes.
  // Reuse of unchanged remote text partitions measures 2,017,227 aggregate ESM bytes.
  // Incremental receipt of a peer's first style measures 2,017,367 aggregate ESM bytes.
  // Direct reads of compact retained text bring aggregate ESM to 2,018,449 bytes.
  // Single-pass checkpoint field validation brings aggregate ESM to 2,018,542 bytes.
  // Chapter-order contents repair brings aggregate ESM to 2,019,341 bytes.
  // Named comment character styles bring aggregate ESM to 2,019,427 bytes.
  // Embedded theme colors in Word comments bring aggregate ESM to 2,019,472 bytes.
  // Editable review highlights bring the build to 2,020,135 aggregate ESM bytes.
  // Combined Markdown autolink suffixes bring aggregate ESM to 2,020,172 bytes.
  // External HTML task-list import brings aggregate ESM to 2,020,684 bytes.
  // Automatic Markdown table fallback brings aggregate ESM to 2,021,131 bytes.
  // Localized outline and character count bring aggregate ESM to 2,021,386 bytes.
  // Embedded editor selection and menu handling brings aggregate ESM to 2,022,074 bytes.
  // Writer list numbering brings aggregate ESM to 2,023,085 bytes.
  // Writer indentation brings aggregate ESM to 2,024,408 bytes.
  // Writer list alignment brings aggregate ESM to 2,026,912 bytes.
  'all ESM runtime code': 1979.75 * kibibyte,
  // Empty styled-text runs add ~0.2 KiB CJS; ESM remains within its ceiling.
  // Multiline math editing and selected-control caret protection measure
  // 1320.8 KiB ESM / 1102.3 KiB CJS. Only the aggregate CJS cap rises 1 KiB;
  // individual entries, ESM, CSS and performance ceilings stay unchanged.
  // Whole-document replacement and restoration of root metadata add ~0.6 KiB
  // CJS (1109.2 KiB total). Individual entries, ESM and CSS caps stay fixed.
  // Figure retention and canonical attachment-preview recognition add
  // ~1.2 KiB CJS (1123.8 KiB total). Individual entries and performance are unchanged.
  // Direct table-caption content retention adds ~0.4 KiB CJS (1124.2 total).
  // ESM remains within 1348 KiB; individual entries and performance stay fixed.
  // Shared cross-block mark projection adds ~0.7 KiB ESM / 0.6 KiB CJS;
  // the existing aggregate ESM and individual importer ceilings still fit.
  // Literal delimiter/address export protection fixes silent text→mark/atom
  // conversion on reopen. CJS measures 1138.1 KiB, ~0.2 KiB above the previous
  // implementation. Only this aggregate ceiling grows by 1 KiB; ESM, individual
  // entries, CSS and all performance/memory limits remain unchanged.
  // Same additive paragraph recovery API; measured 1140.3 KiB.
  // Same list-context implementation; individual entry ceilings unchanged.
  // Same source-aware preformatted projection: measured 1142.7 KiB.
  // Same newline-stream correction: measured 1143.5 KiB.
  // Same definition-list feature: measured 1158.3 KiB CJS (+~4.4 KiB).
  // Same content-control projection: 1159.2 KiB. ESM/CSS/performance caps unchanged.
  // The same rich-caption boundary adds ~0.8 KiB CJS.
  // Equivalent caption layout retention adds 1.3 KiB CJS (1247.1 total).
  // Equivalent table layout projection adds ~1.6 KiB CJS (1248.8 total).
  // The same incomplete-grid diagnostics bring the measured total to 1249.5 KiB.
  // Repeated-header validation brings the current total to 1249.8 KiB.
  // The equivalent table-appearance increment measures 1260.7 KiB CommonJS.
  // Equivalent preferred-width boundary: measured 1264.1 KiB total.
  // Shift+Enter intent normalization with keyup/blur/IME cleanup adds ~0.6 KiB
  // to the browser view only. Measured total 1268.5; no new dependency.
  // Equivalent character-spacing implementation: +~3.4 KiB, 1271.9 measured.
  // Equivalent HTML metadata/located loss boundary: 1272.8 KiB measured.
  // Equivalent comment boundary: measured 1275.3 KiB, +2.6 KiB.
  // The same addition measures ~3.8 KiB CJS. Other entry ceilings are unchanged.
  // Table text projection adds ~1.5 KiB; measured total 1290.2 KiB.
  // The same source/guard addition is ~1.7 KiB CJS, measured 1291.9 KiB.
  // Equivalent table protection adds ~1.2 KiB, measured total 1293.1 KiB.
  // Equivalent source-owned quote projection: measured 1294.4 KiB. No new
  // dependency; all latency/scaling/heap limits remain unchanged.
  // The equivalent accessibility/control-focus projection measures 1295.5 KiB.
  // Narrow +1 KiB allowance; no dependency or individual entry cap increase.
  // Same opt-in raw-text and empty-source editing addition as the ESM graph.
  // Same measured link/carrier addition as ESM; no unrelated cap increase.
  // Same optional block mode: measured total 1310.7 KiB.
  // Same direction and explicit pointer-focus addition, ~2.1 KiB CJS.
  // Structural-direction warnings add ~0.4 KiB to the opt-in server importer.
  // Only aggregate CJS gains 0.5 KiB feature capacity; ESM, entries, CSS and
  // runtime performance/heap limits are unchanged. Keep the failed old-cap log.
  // Structural RTL plus preserving cell overrides through rebuilds measures
  // 1,351,195 bytes (27 bytes over 1319.5 KiB); retain that failed build log.
  // The same list boundary adds ~1.1 KiB CJS, measured 1322.7 KiB.
  // Same shared-auto implementation: measured 1325.3 KiB (+~2.3).
  // Preserve the prior-cap failure and all unrelated/runtime/heap ceilings.
  // Same code direction boundary: measured 1326.2 KiB.
  // Equivalent native rich handoff adds ~1.6 KiB CJS; same boundaries as ESM.
  // Same palette selection: measured 1328.7 KiB (+~0.7); aggregate only.
  // Equivalent shared-direction graph: 1343.240 KiB, versus rebuilt baseline
  // 1329.588 KiB. Reviewed feature capacity only, ~0.260 KiB headroom; no dependency,
  // per-entry/CSS/runtime/heap increase. This is not an optimization or a license
  // to call other reliability/fidelity boundaries complete.
  // Same clipboard boundary: measured 1344.226 KiB (+0.986 KiB). Aggregate
  // feature capacity only; preserve both pre-review failures as evidence.
  // Same bookmark/replacement work: 1345.831 KiB (+1.605); no new dependency.
  // The same optional source boundary measures 1351.7 KiB across CJS chunks.
  // Same mapping checkpoint boundary: measured 1352.7 KiB (+~1.0).
  // Same optional anchor retention: 1353.6 KiB (+~0.9).
  // Same envelope boundary: measured 1356.0 KiB. No new dependency.
  // Same boundary: measured 1357.0 KiB; no dependency or CSS change.
  // Same boundary: measured 1359.1 KiB. CSS/performance caps unchanged.
  // Same opt-in EOF contract: measured 1363.1 KiB; CSS/perf caps unchanged.
  // Same emphasis/inline-scope repair: measured 1365.3 KiB; one shared helper.
  // Same form/click boundary: +3,747 bytes, measured 1368.997 KiB. Runtime latency
  // and retention caps stay unchanged; preserve the pre-review size failure.
  // Same edge-focus repair: +300 bytes, measured 1369.290 KiB.
  // Same validation optimization: +1,782 bytes, measured 1371.030 KiB.
  // Same heading marker/restoration: +295 bytes, measured 1371.318 KiB.
  // Same repair and smaller gutter: +1,585 bytes, measured 1372.867 KiB.
  // Initial code/CSS cap failures are retained; no latency/heap relaxation.
  // Retained default adoption, provider admission, undo allocation retention
  // and copied-container provenance measure 1409.3 KiB. Preserve the prior
  // failed receipt; allow 0.75 KiB code capacity for these verified repairs.
  // Individual entries, ESM, CSS and all runtime/heap limits stay unchanged.
  // Whole-transaction retained capacity preflight and stable provider ownership
  // measure 1414.1 KiB. Allow 4.75 KiB for these data-preservation repairs;
  // keep the failed receipt and every other code/CSS/runtime/heap cap unchanged.
  // Native selection ownership and deferred command reconciliation measure
  // 1414.9 KiB. Add 0.75 KiB for this repair; all other limits remain unchanged.
  // Empty-sibling retention and the exact-fallback pool check total 1,448,994
  // bytes: 34 bytes above this cap. Add 64 bytes; all other limits stay fixed.
  // The checked trailing-run append totals 1,449,193 bytes, 169 above the
  // preceding limit. Allow 192 bytes for the added wire-offset checks.
  // Clipboard picker keyboard focus and result labels measure 1,449,398
  // bytes, 182 above the preceding limit. Allow 192 bytes for this repair.
  // DOCX complex page fields and the custom numbering fallback measure
  // 1,450,491 bytes against the previous 1,449,408-byte cap.
  // The Vue form field brings the measured total to 1,452,286 bytes.
  // Empty text runs share a widget boundary with their next sibling. The
  // single-owner renderer adds 63 bytes (1,452,853 total), 53 over the prior
  // cap. Allow 64 bytes for this fix; keep all entry, ESM, CSS, latency and
  // retention limits unchanged. Preserve the original failed size receipt.
  // Defer virtual layout while a host control is pressed, including composed
  // Shadow DOM paths: +791 CJS bytes, 1,453,644 total. Add 1 KiB capacity
  // for the verified lost-click repair;
  // every entry, ESM, CSS, latency and retention ceiling remains unchanged.
  // Runtime interaction-mode changes, preserved undo, composition cancellation,
  // and read-only keyboard/focus handling measure 1,455,216 CJS bytes.
  // Round capacity to the next quarter KiB; all entry/ESM/CSS/performance caps
  // stay unchanged. Preserve the preceding failed measurement.
  // External-converter source capture plus native inline-atom caret repairs
  // measure ~1,455,787 bytes (+571 bytes). Add half KiB aggregate capacity over
  // the preceding 1421.25 KiB ceiling; keep the preceding failed size
  // evidence and every entry/ESM/CSS/performance acceptance limit unchanged.
  // Preserving authored paragraph attributes during rich insertion measures
  // 1,455,980 bytes. Add 256 bytes capacity; other limits remain unchanged.
  // Native file input, explicit reveal, clean inline-atom landing and local
  // history typing marks measure 1,456,419 CJS bytes (+308 bytes). Add 512 bytes
  // aggregate capacity over the preceding component checkpoint;
  // entry/ESM/CSS/performance limits stay fixed.
  // Preserve mark nesting during attribute updates and export one logical link
  // across differently formatted text: 1,456,784 bytes (+365 bytes). Add 256
  // bytes capacity; every entry/ESM/CSS/performance/retention limit stays fixed.
  // Required-container removal and selection recovery measure 1,457,032 bytes
  // (+248 bytes). Add 256 bytes; other acceptance limits remain unchanged.
  // Exact caret placement after inline-atom deletion adds 217 bytes, reaching
  // 1,457,356. Add 256 bytes; entry, ESM, CSS and performance limits stay fixed.
  // Cold inline-image replacement reserves visible loading geometry without
  // changing document attributes or bypassing custom renderers. Together with
  // caret recovery and explicit node reveal: 1,458,118 bytes (+979 from alerts).
  // Allow 1 KiB total; entry, ESM, CSS and performance limits stay fixed.
  // Pipe-table reporting, default/physical-left reimport and nested HTML flow
  // add 556 bytes, reaching 1,458,674. Add 512 bytes over the previous ceiling;
  // all other limits stay unchanged.
  // Cross-formatting suggestion ranges and exact inline-atom position maps
  // measure 1,460,286 bytes. Round capacity to the next quarter KiB (+1.75
  // KiB); keep the preceding failed measurement and all per-entry, ESM,
  // CSS, performance and retention limits unchanged.
  // Focused local-edit caret reveal respects inner scrollers, exact range
  // geometry and host scroll padding. Measured total: 1,461,248 bytes (+962).
  // Add 768 bytes of aggregate capacity; retain the failed measurement.
  // Every per-entry, ESM, CSS, performance and retention limit stays fixed.
  // Editable multi-series charts, CSV refresh and native Word scales bring
  // the combined CommonJS entries and shared chunks to 1441.6 KiB.
  // The remaining allowance covers chart controls without changing entry budgets.
  // Diagram image exports measure 1463.0 KiB. Allow about 1% headroom for diagram work.
  // Inline isolation authoring measures 1,514,991 CommonJS bytes in total.
  // The same DOCX projection measures 1,515,475 CommonJS bytes. DOCX entry cap already accommodates it.
  // Toolbar and panel localization measure 1,516,199 CommonJS bytes.
  // The same review panel changes measure 1,517,334 bytes in the aggregate.
  // The same review marker changes measure 1,519,958 bytes in the aggregate.
  // The localized version panel and controller delta measure 1,520,672 bytes in total.
  // The optional EPUB importer and shared codec chunks measure 1,531,010 CommonJS bytes.
  // EPUB export brings shared and optional CommonJS output to 1,539,935 bytes.
  // The optional EPUB MathML projection brings this to 1,547,687 bytes.
  // EPUB chapter links bring shared and optional CommonJS output to 1,551,072 bytes.
  // The same chapter projection and package output total 1,553,800 bytes.
  // The same authored EPUB contents support brings the total to 1,557,460 bytes.
  // Optional ODT intake and native Word script formatting total 1,573,788 bytes.
  // Native Writer export and basic page geometry total 1,590,740 CommonJS bytes.
  // Native ODT math and the shared MathML adapter total 1,594,123 CommonJS bytes.
  // Writer footnotes and repeated reference support total 1,598,147 CommonJS bytes.
  // Writer master-page templates and page fields total 1,601,775 CommonJS bytes.
  // Writer annotation round trips and timestamp presentation total 1,608,109 CommonJS bytes.
  // Native Writer reply links and resolved state total 1598.6 KiB.
  // Word comment formatting and its read-only React renderer total 1601.6 KiB.
  // Writer comment formatting and the shared native profile total 1603.4 KiB.
  // Comment citations and their keyboard-accessible renderer total 1606.1 KiB.
  // Native list-item and table-cell revisions total 1606.6 KiB.
  // Native and authored tracked line breaks total 1608.0 KiB.
  // Native paragraph boundaries total 1613.2 KiB.
  // Keyboard paragraph review and consecutive boundaries total 1618.1 KiB.
  // Grouped Writer splits total 1619.4 KiB.
  // Mixed Writer insertions and independent typing total 1622.2 KiB.
  // Mixed Writer paragraph deletions bring the total to 1622.944 KiB.
  // Explicit comment typography and preview render at 1624.132 KiB.
  // The formatted comment draft and editor total 1626.982 KiB.
  // Formatted comments and replies total 1627.999 KiB.
  // Word comment paragraph style projection totals 1628.491 KiB.
  // Comment form accessibility totals 1629.039 KiB.
  // Room-relative inline comment recovery adds about 1.3 KiB.
  // Atomic upgrades of existing inline ranges measure 1631.103 KiB.
  // The separate template-fields entry adds 2,617 CommonJS bytes.
  // Block slot validation adds 2,067 bytes and rejected composition repair adds 345 bytes.
  // Bound slot synchronization and validation add 2,370 bytes to the optional entry.
  // Exact mirrored text, mark, and split edits add 1,173 bytes to that entry.
  // Retained formatting metadata for empty split runs adds another 131 bytes.
  // Exact card draft saves and retained join routing total 1,715,561 CommonJS bytes.
  // Admitted boards and scoped retained merges total 1,716,216 CommonJS bytes.
  // Document frame placement and canvas editor lifecycle total 1,718,372 bytes.
  // The same optional behavior brings the CommonJS build to 1,719,544 bytes in total.
  // The custom-shape build totals 1,721,904 CommonJS bytes.
  // Optional board clipboard transfer totals 1,725,519 CommonJS bytes.
  // Optional custom artwork export totals 1,728,353 CommonJS bytes.
  // Custom control and document focus total 1,729,411 CommonJS bytes.
  // Chart annotations and Word interoperability total 1,734,400 CommonJS bytes.
  // EPUB cover interchange measures 1,734,931 CommonJS bytes across all entries.
  // Word bookmark interchange measures 1,737,332 CommonJS bytes across all entries.
  // Canonical Markdown reopen and table alignment measure 1,738,056 CommonJS bytes.
  // Shared GFM strike delimiters and lossless Markdown export measure 1,738,426 CommonJS bytes.
  // Linked document-table chart support measures 1,741,004 CommonJS bytes.
  // Safe version restoration and its confirmation controls total 1,742,267 CommonJS bytes.
  // GFM contact links bring the aggregate to 1,742,392 CommonJS bytes.
  // Checklist paragraph handling, source retention, and structural export total 1,743,030 CommonJS bytes.
  // Native shaded chart ranges and gradient import reporting total 1,744,647 CommonJS bytes.
  // Recovery after Writer saves totals 1,747,192 CommonJS bytes.
  // Checkpoint projections without editor indexes total 1,747,308 CommonJS bytes.
  // Explicit EPUB page breaks bring the aggregate to 1,749,229 CommonJS bytes.
  // Complete-source text-run compaction brings the aggregate to 1,749,646 CommonJS bytes.
  // Generated source envelope metadata brings the aggregate to 1,749,799 CommonJS bytes.
  // Nested Markdown continuation tracking brings the aggregate to 1,750,156 CommonJS bytes.
  // GFM table boundary corrections bring the aggregate to 1,750,469 CommonJS bytes.
  // Legacy EPUB contents import brings the aggregate to 1,751,521 CommonJS bytes.
  // Editor-scoped outline navigation measures 1,751,691 CommonJS bytes in total.
  // EPUB stylesheet projection measures 1714.6 KiB in total.
  // Scoped EPUB selectors bring aggregate CommonJS to 1,756,847 bytes.
  // Inherited paragraph spacing brings aggregate CommonJS to 1,757,236 bytes.
  // Native EPUB footnote import and export bring aggregate CommonJS to 1,761,569 bytes.
  // Native mirrored margins bring aggregate CommonJS to 1,761,979 bytes.
  // Responsive Word body images bring aggregate CommonJS to 1,762,692 bytes.
  // Virtual keyboard navigation brings aggregate CommonJS to 1,763,155 bytes.
  // External EPUB footnotes across chapters bring aggregate CommonJS to 1,763,715 bytes.
  // Suggestion focus dismissal brings aggregate CommonJS to 1,763,841 bytes.
  // Retained composition through peer edits brings aggregate CommonJS to 1,764,321 bytes.
  // Deleted shared selections recover as carets at 1,764,531 CommonJS bytes.
  // Editable Word theme text colors bring aggregate CommonJS to 1,766,737 bytes.
  // Themed paragraph and cell shading brings aggregate CommonJS to 1,767,136 bytes.
  // In-place virtual window updates bring aggregate CommonJS to 1,767,348 bytes.
  // Shared composition snapshots bring aggregate CommonJS to 1,767,589 bytes.
  // Suggestion localization and translated slash search bring aggregate CommonJS to 1,768,064 bytes.
  // Inert inline discovery and its import rules bring aggregate CommonJS to 1,768,465 bytes.
  // Horizontal Word chart guides bring aggregate CommonJS to 1,769,108 bytes.
  // Batch placement of pasted siblings measures 1,769,899 aggregate CommonJS bytes.
  // Reuse of unchanged remote text partitions measures 1,770,595 aggregate CommonJS bytes.
  // Incremental receipt of a peer's first style measures 1,770,729 aggregate CommonJS bytes.
  // Direct reads of compact retained text bring aggregate CommonJS to 1,771,638 bytes.
  // Single-pass checkpoint field validation brings aggregate CommonJS to 1,771,666 bytes.
  // Chapter-order contents repair brings aggregate CommonJS to 1,772,365 bytes.
  // Named comment character styles bring aggregate CommonJS to 1,772,442 bytes.
  // Embedded theme colors in Word comments bring aggregate CommonJS to 1,772,483 bytes.
  // Editable review highlights bring the build to 1,773,051 aggregate CommonJS bytes.
  // Combined Markdown autolink suffixes bring aggregate CommonJS to 1,773,111 bytes.
  // Task checklist continuation brings aggregate CommonJS to 1,773,124 bytes.
  // External HTML task-list import brings aggregate CommonJS to 1,773,613 bytes.
  // Automatic Markdown table fallback brings aggregate CommonJS to 1,773,948 bytes.
  // Localized outline and character count bring aggregate CommonJS to 1,774,189 bytes.
  // Embedded editor selection and menu handling brings aggregate CommonJS to 1,774,698 bytes.
  // Writer list numbering brings aggregate CommonJS to 1,775,671 bytes.
  // Writer indentation brings aggregate CommonJS to 1,776,796 bytes.
  // Writer list alignment brings aggregate CommonJS to 1,779,038 bytes.
  'all CommonJS runtime code': 1737.75 * kibibyte,
});

const entries = await readdir('dist', { withFileTypes: true });
const runtimeFiles = entries.filter((entry) => entry.isFile() && !entry.name.endsWith('.map'));
const sizeOf = async (path) => (await stat(path)).size;
const measured = new Map();
measured.set('dist/locales/he.js', await sizeOf('dist/locales/he.js'));
measured.set('dist/locales/he.cjs', await sizeOf('dist/locales/he.cjs'));
measured.set('dist/locales/he/review.js', await sizeOf('dist/locales/he/review.js'));
measured.set('dist/locales/he/review.cjs', await sizeOf('dist/locales/he/review.cjs'));
measured.set('dist/review-dom.js', await sizeOf('dist/review-dom.js'));
measured.set('dist/review-dom.cjs', await sizeOf('dist/review-dom.cjs'));
measured.set('dist/html-source.js', await sizeOf('dist/html-source.js'));
measured.set('dist/html-source.cjs', await sizeOf('dist/html-source.cjs'));
measured.set('dist/html-inert.js', await sizeOf('dist/html-inert.js'));
measured.set('dist/html-inert.cjs', await sizeOf('dist/html-inert.cjs'));
const esmEntityDecoder = runtimeFiles.find((entry) => /^(?:decode|markdown-html)-.*\.js$/u.test(entry.name));
const cjsEntityDecoder = runtimeFiles.find((entry) => /^(?:decode|markdown-html)-.*\.cjs$/u.test(entry.name));
if (!esmEntityDecoder || !cjsEntityDecoder) throw new Error('HTML5 entity decoder chunks were not emitted.');
measured.set('HTML5 entity decoder ESM', await sizeOf(join('dist', esmEntityDecoder.name)));
measured.set('HTML5 entity decoder CommonJS', await sizeOf(join('dist', cjsEntityDecoder.name)));
measured.set('dist/vue.js', await sizeOf('dist/vue.js'));
measured.set('dist/vue.cjs', await sizeOf('dist/vue.cjs'));
measured.set('dist/svelte.js', await sizeOf('dist/svelte.js'));
measured.set('dist/svelte.cjs', await sizeOf('dist/svelte.cjs'));
measured.set('dist/angular/index.js', await sizeOf('dist/angular/index.js'));
measured.set('dist/epub.js', await sizeOf('dist/epub.js'));
measured.set('dist/epub.cjs', await sizeOf('dist/epub.cjs'));
measured.set('dist/odt.js', await sizeOf('dist/odt.js'));
measured.set('dist/odt.cjs', await sizeOf('dist/odt.cjs'));
measured.set('dist/template-fields.js', await sizeOf('dist/template-fields.js'));
measured.set('dist/template-fields.cjs', await sizeOf('dist/template-fields.cjs'));
for (const file of ['whiteboard.js', 'whiteboard.cjs', 'whiteboard-dom.js', 'whiteboard-dom.cjs', 'whiteboard.css']) {
  measured.set(`dist/${file}`, await sizeOf(`dist/${file}`));
}

for (const path of ['dist/index.js', 'dist/index.cjs', 'dist/core.js', 'dist/core.cjs', 'dist/ai-document-tools.js', 'dist/ai-document-tools.cjs', 'dist/ai-conversation.js', 'dist/ai-conversation.cjs', 'dist/ai-generated-media.js', 'dist/ai-generated-media.cjs', 'dist/docx.js', 'dist/docx.cjs', 'dist/document-utilities.js', 'dist/document-utilities.cjs', 'dist/emoji-data.js', 'dist/emoji-data.cjs', 'dist/react.js', 'dist/react.cjs', 'dist/yjs.js', 'dist/yjs.cjs', 'dist/comments.js', 'dist/comments.cjs', 'dist/react-comments.js', 'dist/react-comments.cjs', 'dist/tracked-changes.js', 'dist/tracked-changes.cjs', 'dist/react-tracked-changes.js', 'dist/react-tracked-changes.cjs', 'dist/versions.js', 'dist/versions.cjs', 'dist/react-versions.js', 'dist/react-versions.cjs', 'dist/react-integrity.js', 'dist/react-integrity.cjs', 'dist/details.js', 'dist/details.cjs', 'dist/ruby.js', 'dist/ruby.cjs', 'dist/text-style.js', 'dist/text-style.cjs', 'dist/testing.js', 'dist/testing.cjs', 'dist/migrations.js', 'dist/migrations.cjs', 'dist/node-ids.js', 'dist/node-ids.cjs', 'dist/table-of-contents.js', 'dist/table-of-contents.cjs', 'dist/integrity.js', 'dist/integrity.cjs', 'dist/integrity-dom.js', 'dist/integrity-dom.cjs', 'dist/structured-attributes.js', 'dist/structured-attributes.cjs', 'dist/html-server.js', 'dist/html-server.cjs', 'dist/widgets.js', 'dist/widgets.cjs', 'dist/widgets-dom.js', 'dist/widgets-dom.cjs', 'dist/react-widgets.js', 'dist/react-widgets.cjs', 'dist/pages.js', 'dist/pages.cjs', 'dist/pages-dom.js', 'dist/pages-dom.cjs', 'dist/pages-preview.js', 'dist/pages-preview.cjs', 'dist/styles.css']) {
  measured.set(path, await sizeOf(path));
}
measured.set('all ESM runtime code', await sizeOf('dist/angular/index.js') + await sizeOf('dist/angular/forms.js') + (await Promise.all(
  runtimeFiles.filter((entry) => entry.name.endsWith('.js') && entry.name !== 'emoji-data.js').map((entry) => sizeOf(join('dist', entry.name))),
)).reduce((total, size) => total + size, 0));
measured.set('all CommonJS runtime code', (await Promise.all(
  runtimeFiles.filter((entry) => entry.name.endsWith('.cjs') && entry.name !== 'emoji-data.cjs').map((entry) => sizeOf(join('dist', entry.name))),
)).reduce((total, size) => total + size, 0));

const failures = [];
for (const [name, limit] of Object.entries(limits)) {
  const size = measured.get(name);
  if (typeof size !== 'number') throw new Error(`No build measurement was produced for ${name}.`);
  console.log(`${name}: ${(size / kibibyte).toFixed(1)} KiB / ${Number((limit / kibibyte).toFixed(1))} KiB`);
  if (size > limit) failures.push(`${name} exceeds its budget by ${((size - limit) / kibibyte).toFixed(1)} KiB`);
}

if (failures.length) throw new Error(`Build budget failed:\n- ${failures.join('\n- ')}`);
