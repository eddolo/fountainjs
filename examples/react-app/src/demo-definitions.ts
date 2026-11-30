import type { MarkJSON, NodeJSON } from 'fountainjs-editor';

export type DemoRuntime = 'react' | 'vue' | 'svelte' | 'angular' | 'dom' | 'element' | 'headless';

export interface DemoDefinition {
  index: number;
  slug: string;
  title: string;
  host: string;
  surface: string;
  runtime: DemoRuntime;
  summary: string;
  boundary: string;
  capabilities: readonly string[];
  content: NodeJSON;
  code: string;
  markdown?: string;
  accent: string;
}

const text = (value: string, marks: readonly MarkJSON[] = []): NodeJSON => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks } : {}),
});
const paragraph = (...content: NodeJSON[]): NodeJSON => ({ type: 'paragraph', content });
const heading = (level: number, value: string): NodeJSON => ({ type: 'heading', attrs: { level, align: 'left' }, content: [text(value)] });
const doc = (...content: NodeJSON[]): NodeJSON => ({ type: 'doc', content });
const listItem = (value: string): NodeJSON => ({ type: 'list_item', content: [paragraph(text(value))] });
const taskItem = (value: string, checked = false): NodeJSON => ({ type: 'task_item', attrs: { checked }, content: [paragraph(text(value))] });
const cell = (value: string, header = false): NodeJSON => ({
  type: header ? 'table_header' : 'table_cell',
  attrs: header ? { colspan: 1, rowspan: 1, scope: 'col' } : { colspan: 1, rowspan: 1 },
  content: [paragraph(text(value))],
});
const row = (...content: NodeJSON[]): NodeJSON => ({ type: 'table_row', content });

export const demoDefinitions: readonly DemoDefinition[] = [
  {
    index: 1,
    slug: 'react-article',
    title: 'Newsroom article studio',
    host: 'React',
    surface: 'React hooks + composer',
    runtime: 'react',
    summary: 'A long-form publishing surface with rich content, history, a React-rendered portable workflow control, and live output.',
    boundary: 'React owns layout and controls; FountainJS owns document state and editing.',
    capabilities: ['Text, block, and document selection', 'Rich formatting', 'React portable widget', 'Live JSON/HTML/Markdown'],
    content: doc(
      heading(1, 'The city designed around shade'),
      paragraph(text('A newsroom can compose '), text('structured stories', [{ type: 'strong' }]), text(' without making React the document model. Select across these paragraphs and use the full toolbar.')),
      { type: 'review_priority', attrs: { priority: 'Normal' } },
      heading(2, 'Reporting notes become publishable structure'),
      paragraph(text('Links, highlights, colour, semantic headings, images, tables, and custom blocks all remain typed content.')),
      { type: 'blockquote', content: [paragraph(text('One source of truth can feed the website, app, newsletter, and archive.'))] },
      { type: 'bullet_list', content: [listItem('Edit with the supplied React composer'), listItem('Persist lossless JSON'), listItem('Publish through a format module')] },
    ),
    code: `import { StarterKit, composeExtensions } from 'fountainjs-editor'
import { FountainComposer, useFountain } from 'fountainjs-editor/react'
import { createReactWidgetExtension } from 'fountainjs-editor/react/widgets'
import { defineWidget } from 'fountainjs-editor/widgets'

const priority = defineWidget({
  name: 'review_priority',
  attributes: {
    priority: { default: 'Normal', validate: value => ['Low', 'Normal', 'High'].includes(value) },
  },
})
const priorityExtension = createReactWidgetExtension(priority, ({ attributes, set }) => (
  <label>Review priority
    <select value={attributes.priority} onChange={event => set('priority', event.target.value)}>
      <option>Low</option><option>Normal</option><option>High</option>
    </select>
  </label>
))
const kit = composeExtensions([...StarterKit.extensions, priorityExtension])

function ArticleEditor({ value, save }) {
  const editor = useFountain({
    schema: kit.schema,
    plugins: kit.plugins,
    content: value,
    onUpdate: state => save(state.doc.toJSON()),
  })

  return <FountainComposer editor={editor} placeholder="Write the story…" />
}`,
    accent: '#6d4aff',
  },
  {
    index: 2,
    slug: 'plain-dom-notes',
    title: 'Knowledge-base notes',
    host: 'Plain DOM',
    surface: 'Editor + EditorView',
    runtime: 'dom',
    summary: 'A dependency-free browser integration for teams that do not want a UI framework around the editor.',
    boundary: 'An HTMLElement mount, commands, and one subscription are the complete integration.',
    capabilities: ['First-class portable widget', 'Atomic attribute editing', 'Author versus reader rendering', 'Focus-safe mapped lifecycle'],
    content: doc(
      heading(1, 'Incident response notes'),
      paragraph(text('The incoming shift checks for customer reports and confirms the mitigation is holding.')),
      { type: 'status_panel', attrs: { label: 'Incident status', status: 'Investigating', severity: 'SEV-2', owner: 'Mina' } },
      paragraph(text('Incident handoff contact: '), { type: 'template_field', attrs: { key: 'incident_owner' } }),
      heading(2, 'Handoff notes'),
      { type: 'template_slot', attrs: { key: 'handoff_notes', binding: 'shared_notes' }, content: [paragraph(text('Summarize the latest checks.'))] },
      heading(2, 'First checks'),
      { type: 'ordered_list', attrs: { start: 1 }, content: [listItem('Confirm the affected service and region'), listItem('Link the active incident channel'), listItem('Record decisions as they happen')] },
      heading(2, 'Shift summary'),
      { type: 'template_slot', attrs: { key: 'shift_summary', binding: 'shared_notes' }, content: [paragraph(text('Summarize the latest checks.'))] },
      paragraph(text('Post an update in the incident channel when the next check is complete.')),
    ),
    code: `import {
  CoreExtension, EditorView, HistoryExtension,
  composeExtensions, createEditor, toggleMark,
} from 'fountainjs-editor'
import { defineWidget, insertWidget } from 'fountainjs-editor/widgets'
import { createDOMWidgetExtension } from 'fountainjs-editor/widgets/dom'

const status = defineWidget({
  name: 'status_panel',
  attributes: {
    label: { default: 'Incident status' },
    status: {
      default: 'Investigating',
      validate: value => ['Investigating', 'Monitoring', 'Resolved'].includes(value),
    },
    severity: { default: 'SEV-2' },
    owner: { default: '' },
  },
})

const statusExtension = createDOMWidgetExtension(status, context => {
  const label = document.createElement('input')
  const state = document.createElement('select')
  const severity = document.createElement('select')
  const owner = document.createElement('input')
  const save = document.createElement('button')
  save.textContent = 'Done'
  ;['Investigating', 'Monitoring', 'Resolved'].forEach(value => state.append(new Option(value)))
  ;['SEV-1', 'SEV-2', 'SEV-3', 'SEV-4'].forEach(value => severity.append(new Option(value)))
  save.onclick = () => context.update({
    label: label.value,
    status: state.value,
    severity: severity.value,
    owner: owner.value,
  })
  context.controls.append(label, state, severity, owner, save)
  return { update: next => {
    label.value = next.attributes.label
    state.value = next.attributes.status
    severity.value = next.attributes.severity
    owner.value = next.attributes.owner
  } }
})
const kit = composeExtensions([CoreExtension, HistoryExtension, statusExtension])

const editor = createEditor({
  schema: kit.schema,
  plugins: kit.plugins,
  content: savedJSON,
  onUpdate: state => save(state.doc.toJSON()),
})

const view = new EditorView(document.querySelector('#notes'), editor)
document.querySelector('#bold').onclick = () => toggleMark(editor, 'strong')
document.querySelector('#add-status').onclick = () => insertWidget(editor, status)

window.addEventListener('pagehide', () => {
  view.destroy()
  editor.destroy()
}, { once: true })`,
    accent: '#196c55',
  },
  {
    index: 3,
    slug: 'web-component-cms',
    title: 'Portable CMS field',
    host: 'Web standards',
    surface: '<fountain-editor>',
    runtime: 'element',
    summary: 'A reusable custom field that can move between admin systems without changing its content contract.',
    boundary: 'The element accepts JSON through value and emits bubbling fountain-change events.',
    capabilities: ['Custom Element lifecycle', 'Portable value property', 'Composed change event', 'Any host framework'],
    content: doc(
      heading(1, 'Product launch brief'),
      paragraph(text('This field is a real registered Custom Element backed by the same FountainJS core.')),
      heading(2, 'Message'),
      paragraph(text('Make the technical capability concrete, show the workflow, and keep every claim verifiable.')),
      { type: 'horizontal_rule' },
      paragraph(text('Status: ready for editorial review.', [{ type: 'highlight' }]))
    ),
    code: `import { StarterKit, registerFountainElement } from 'fountainjs-editor'

registerFountainElement({
  schema: StarterKit.schema,
  plugins: StarterKit.plugins,
  placeholder: 'Write CMS content…',
})

const field = document.querySelector('fountain-editor')
field.value = savedJSON
field.addEventListener('fountain-change', event => {
  save(event.detail.value)
})`,
    accent: '#c34972',
  },
  {
    index: 4,
    slug: 'vue-runbook',
    title: 'Interactive task runbook',
    host: 'Vue',
    surface: 'Vue composables + component',
    runtime: 'vue',
    summary: 'A Vue-mounted task runbook with real checkboxes, reactive document data, and an editor view you can hide and reopen without losing history.',
    boundary: 'The gallery shell uses React. This editor, toolbar, and inspector run in a real Vue app using the optional fountainjs-editor/vue entry; that binding has no React dependency.',
    capabilities: ['Vue lifecycle ownership', 'Reactive state', 'Task toggles', 'View remount with history'],
    content: doc(
      heading(1, 'Release runbook'),
      paragraph(text('Tick each item, edit the instructions, and hide then reopen the editor. Vue tracks the same Fountain document and undo history.')),
      { type: 'task_list', content: [taskItem('Run the full verification suite', true), taskItem('Inspect the packed npm artifact'), taskItem('Publish and verify the registry'), taskItem('Confirm the deployed demo pages')] },
      heading(2, 'Rollback note'),
      paragraph(text('Every change is represented in portable JSON for the release service to store.')),
    ),
    code: `<script setup lang="ts">
import { StarterKit } from 'fountainjs-editor'
import { FountainEditor, useFountain, useFountainState } from 'fountainjs-editor/vue'
import 'fountainjs-editor/styles.css'

const editor = useFountain(() => ({
  schema: StarterKit.schema, plugins: StarterKit.plugins,
}))
const state = useFountainState(editor)
const options = { ariaLabel: 'Runbook editor' }
</script>

<template>
  <FountainEditor :editor="editor" :options="options" />
  <p>{{ state?.doc.textContent.length ?? 0 }} characters</p>
</template>`,
    accent: '#42b883',
  },
  {
    index: 5,
    slug: 'svelte-report',
    title: 'Structured data report',
    host: 'Svelte',
    surface: 'Svelte stores + action',
    runtime: 'svelte',
    summary: 'A report editor where tables, prose, and format exports coexist in one document instead of separate widgets.',
    boundary: 'The gallery shell uses React; this report is a compiled Svelte 5 app using the optional fountainjs-editor/svelte stores and action, with no React inside the editor mount.',
    capabilities: ['Real Svelte stores', 'Table editing', 'View and owner lifecycle', 'HTML and Markdown export'],
    content: doc(
      heading(1, 'Quarterly service report'),
      paragraph(text('Move through cells with Tab, edit values, or add rows and columns from the toolbar.')),
      { type: 'table', content: [row(cell('Service', true), cell('Availability', true), cell('Trend', true)), row(cell('API'), cell('99.98%'), cell('Improving')), row(cell('Dashboard'), cell('99.95%'), cell('Stable'))] },
      paragraph(text('Tables remain part of the same validated document tree as the narrative.')),
    ),
    code: `<script lang="ts">
  import { StarterKit } from 'fountainjs-editor'
  import { createFountain, fountainState, fountainEditor } from 'fountainjs-editor/svelte'
  import 'fountainjs-editor/styles.css'

  const editor = createFountain(() => ({ schema: StarterKit.schema, plugins: StarterKit.plugins }))
  const snapshot = fountainState(editor)
  const options = { ariaLabel: 'Report editor' }
</script>

<div use:fountainEditor={{ editor: $editor, options }}></div>
<p>{$snapshot?.doc.textContent.length ?? 0} characters</p>`,
    accent: '#ff3e00',
  },
  {
    index: 6,
    slug: 'angular-media',
    title: 'Media-rich campaign story',
    host: 'Angular',
    surface: 'Angular signals + directive',
    runtime: 'angular',
    summary: 'A campaign editor mixing images, native audio and video, downloadable files, approved embeds, captions, tracks, and rich narrative blocks.',
    boundary: 'The gallery shell is React. This campaign is a compiled Angular app using the optional fountainjs-editor/angular directive and signals. Raster images embed locally; audio/video/file uploads require your persistent-URL storage adapter.',
    capabilities: ['Block and inline images', 'Native audio and video', 'File attachments and safe embeds', 'Local image bytes and editable metadata'],
    content: doc(
      heading(1, 'A launch story with real media'),
      paragraph(text('Images are typed nodes with source, alt text, title, caption, layout, and responsive metadata. This '), { type: 'inline_image', attrs: { src: '../demo-media.svg', alt: 'inline media example', width: '1.5em', height: '1.5em' } }, text(' image lives inside the sentence.')),
      { type: 'image_super', attrs: { src: '../demo-media.svg', alt: 'Abstract purple and mint shapes representing composable content', title: 'Composable content', caption: 'Select me to edit the caption or resize from either side.', width: '60%', align: 'center', srcset: '../demo-media.svg 800w', sizes: '(max-width: 700px) 100vw, 60vw' } },
      { type: 'audio', attrs: { src: 'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3', title: 'Campaign sound', caption: 'Native audio with host-controlled metadata and controls.', controls: true, preload: 'metadata' } },
      { type: 'video', attrs: { src: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', title: 'Campaign film', caption: 'Native video remains a portable typed node.', width: '100%', height: 'auto', controls: true, playsInline: true, preload: 'metadata' } },
      { type: 'file_attachment', attrs: { src: '../demo-media.svg', name: 'campaign-artwork.svg', mimeType: 'image/svg+xml', size: 1726, description: 'An image attachment with a visible preview, portable metadata, and a separate download action.' } },
      { type: 'embed', attrs: { src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', provider: 'youtube', title: 'Approved campaign embed', caption: 'Provider-gated, privacy-enhanced, and sandboxed.', width: '100%', height: '360px', allow: 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen', sandbox: 'allow-scripts allow-same-origin allow-presentation', allowFullscreen: true } },
      paragraph(text('Choose, paste, or drop a PNG, JPEG, GIF or WebP image to embed its original bytes locally. Edit media metadata using the selection controls. Audio, video and file uploads require a host storage adapter returning a persistent URL.')),
    ),
    code: `import { Component } from '@angular/core'
import { StarterKit } from 'fountainjs-editor'
import { createFountain, fountainState, FountainEditorDirective } from 'fountainjs-editor/angular'

@Component({
  standalone: true,
  imports: [FountainEditorDirective],
  template: \`<div [fountainEditor]="editor()" [fountainOptions]="options"></div>
    <p>{{snapshot()?.doc.textContent.length ?? 0}} characters</p>\`,
})
export class CampaignEditor {
  readonly editor = createFountain(() => ({
    schema: StarterKit.schema, plugins: StarterKit.plugins,
  }))
  readonly snapshot = fountainState(this.editor)
  readonly options = { ariaLabel: 'Campaign editor' }
  // Provide imageUpload/assetUpload options to connect your storage service.
}`,
    accent: '#dd0031',
  },
  {
    index: 7,
    slug: 'node-markdown',
    title: 'Server document conversion',
    host: 'Node.js',
    surface: 'Headless core + formats',
    runtime: 'headless',
    summary: 'DOM-free Markdown, standards-oriented HTML, and bounded Word DOCX conversion—including verified embedded images—to validated FountainJS documents.',
    boundary: 'Only the document/schema/format modules run; no editor view or frontend framework is required.',
    capabilities: ['Headless schema', 'Pure-Node HTML without jsdom', 'Word DOCX + embedded images', 'Reference links + titles', 'Aligned tables', 'Explicit conversion reports'],
    markdown: '# Release notes\n\nFountainJS can keep inline math such as $E=mc^2$, [reference links][formats], and Lean source in its portable document without mounting a view.\n\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$\n\n```lean\nexample : 1 = 1 := rfl\n```\n\n- Parse content\n- Validate the schema\n- Emit several formats\n\n| Boundary | Behavior |\n| :--- | :---: |\n| Markdown \\| text | Portable |\n\n> The portable document stays in the middle.\n>\n> - Nested structure stays nested.\n> - Reference titles survive.\n\n[formats]: https://github.com/eddolo/fountainjs/blob/master/docs/FORMATS.md "Format boundary guide"',
    content: doc(paragraph(text('Headless Markdown content'))),
    code: `import {
  MarkdownImporter, MarkdownExporter, HTMLExporter,
  LeanExtension, MathExtension, Schema, StarterKit, composeExtensions,
} from 'fountainjs-editor'

const kit = composeExtensions([
  ...StarterKit.extensions, MathExtension, LeanExtension,
])
const schema = new Schema(kit.schema)
const document = MarkdownImporter.parse(markdownSource, schema, {
  autolinkLiterals: true, // false keeps bare URLs/email addresses as plain text
})

// The optional entry is isolated from browser/editor bundles.
const { ServerHTMLImporter } = await import('fountainjs-editor/html/server')
const importedHTML = ServerHTMLImporter.parseWithReport(htmlSource, schema)

// The same bounded OOXML entry runs in Node and browsers.
const { importDOCX, exportDOCX } = await import('fountainjs-editor/docx')
const importedWord = importDOCX(uploadedBytes, schema, {
  createImageSource: image => mediaStore.put(image.bytes, image.contentType),
})
const generatedWord = exportDOCX(document, {
  title: 'Release notes',
  resolveImage: source => authorizedMedia.read(source),
})

await database.save(document.toJSON())
const { markdown, losses } = MarkdownExporter.exportWithReport(document, {
  linkStyle: 'reference',
  onLoss: detail => telemetry.record('markdown-projection', detail),
})
const html = HTMLExporter.export(document, { document: true })`,
    accent: '#4385be',
  },
  {
    index: 8,
    slug: 'python-content-api',
    title: 'Multilingual content API',
    host: 'Python',
    surface: 'React editor ↔ JSON API',
    runtime: 'react',
    summary: 'A browser editor backed by a Python service that stores and returns the portable document without HTML coupling.',
    boundary: 'Python handles ordinary JSON; the browser schema validates rich editor semantics on import and update.',
    capabilities: ['Language-neutral JSON', 'FastAPI-style contract', 'Rich browser editing', 'Backend-independent storage'],
    content: doc(
      heading(1, 'Localised product description'),
      paragraph(text('The same structured document can be stored by Python, indexed, translated, and returned to any FountainJS surface.')),
      heading(2, 'Content contract'),
      paragraph(text('No React elements, DOM references, or model-provider objects cross the API boundary.')),
    ),
    code: `from fastapi import FastAPI
from pydantic import BaseModel, Field
from typing import Any

app = FastAPI()

class Document(BaseModel):
    type: str
    content: list[dict[str, Any]] = Field(default_factory=list)

@app.put('/documents/{document_id}')
def save_document(document_id: str, document: Document):
    database.upsert(document_id, document.model_dump())
    return {"saved": True, "document": document}

# The browser sends editor.state.doc.toJSON().`,
    accent: '#3776ab',
  },
  {
    index: 9,
    slug: 'go-docs-service',
    title: 'Developer documentation service',
    host: 'Go',
    surface: 'Plain DOM editor ↔ JSON service',
    runtime: 'dom',
    summary: 'Technical documentation with stable node IDs, code, native LaTeX, tables, and headings stored behind a typed Go HTTP boundary.',
    boundary: 'Go treats extension attributes as JSON, including portable nodeId values that survive moves and updates.',
    capabilities: ['Stable node identities', 'Code, LaTeX, and Lean', 'Structured tables', 'Framework-free frontend'],
    content: doc(
      heading(1, 'Create an API client'),
      paragraph(text('Technical prose, equations such as '), { type: 'inline_math', attrs: { latex: 'T(n)=O(n \\log n)', ariaLabel: 'T of n is order n log n' } }, text(', and runnable-looking examples live in one structured document.')),
      { type: 'code_block', attrs: { language: 'typescript', lineNumbers: true }, content: [text("const client = createClient({ baseURL: '/api' });\nawait client.documents.list();")] },
      { type: 'math_block', attrs: { latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}', ariaLabel: 'Sum of the first n integers' } },
      { type: 'code_block', attrs: { language: 'lean', lineNumbers: true }, content: [text('example : 1 = 1 := rfl')] },
      heading(2, 'Response fields'),
      { type: 'table', content: [row(cell('Field', true), cell('Type', true)), row(cell('items'), cell('Document[]')), row(cell('cursor'), cell('string | null'))] },
    ),
    code: `type Node struct {
    Type    string                 \`json:"type"\`
    Attrs   map[string]any         \`json:"attrs,omitempty"\`
    Content []Node                 \`json:"content,omitempty"\`
    Text    string                 \`json:"text,omitempty"\`
    Marks   []map[string]any       \`json:"marks,omitempty"\`
}

func saveDocument(w http.ResponseWriter, r *http.Request) {
    var document Node
    if err := json.NewDecoder(r.Body).Decode(&document); err != nil {
        http.Error(w, "invalid JSON", http.StatusBadRequest)
        return
    }
    store.Save(r.Context(), document)
}`,
    accent: '#00add8',
  },
  {
    index: 10,
    slug: 'java-approval-workflow',
    title: 'Enterprise approval workflow',
    host: 'Java',
    surface: 'Web Component ↔ Spring JSON',
    runtime: 'element',
    summary: 'A policy document with tasks and review status moving through a Java service without editor-specific server code.',
    boundary: 'The Custom Element emits JSON; Jackson maps the portable tree while product workflow stays in Spring.',
    capabilities: ['Policy documents', 'Approval tasks', 'Jackson JSON boundary', 'Web Component frontend'],
    content: doc(
      heading(1, 'Security exception request'),
      paragraph(text('Reviewers edit a structured request and complete approval steps without coupling the Java domain to a frontend framework.')),
      heading(2, 'Approval checklist'),
      { type: 'task_list', content: [taskItem('Business owner supplied', true), taskItem('Compensating controls documented'), taskItem('Security reviewer approved')] },
      { type: 'blockquote', content: [paragraph(text('Portable content can travel with the workflow record and render in any client.'))] },
    ),
    code: `public record FountainNode(
    String type,
    Map<String, Object> attrs,
    List<FountainNode> content,
    String text,
    List<Map<String, Object>> marks
) {}

@RestController
class ApprovalDocumentController {
  @PutMapping("/approvals/{id}/document")
  FountainNode save(@PathVariable UUID id, @RequestBody FountainNode document) {
    return approvalService.saveDocument(id, document);
  }
}

// Jackson reads the same JSON emitted by <fountain-editor>.`,
    accent: '#e76f00',
  },
];

export function getDemo(slug: string | undefined): DemoDefinition {
  return demoDefinitions.find((demo) => demo.slug === slug) ?? demoDefinitions[0]!;
}
