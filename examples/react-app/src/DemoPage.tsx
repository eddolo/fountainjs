import { useEffect, useMemo, useRef, useState } from 'react';
import { HTMLContainerWorkshop } from './HTMLContainerWorkshop';
import { HTMLCommentWorkshop } from './HTMLCommentWorkshop';
import { HTMLFlowWorkshop } from './HTMLFlowWorkshop';
import { HTMLInertWorkshop } from './HTMLInertWorkshop';
import { WebComponentFormDemo } from './WebComponentFormDemo';
import {
  HTMLExporter,
  HTMLContainerExtension,
  HTMLCommentExtension,
  HTMLFlowExtension,
  ClipboardHistoryExtension,
  JSONExporter,
  LeanExtension,
  LeanInfoView,
  GapSelection,
  MarkdownExporter,
  MarkdownImporter,
  MathExtension,
  Schema,
  StarterKit,
  EditorState,
  EditorView,
  addTableColumn,
  addTableRow,
  composeExtensions,
  createEditor,
  createHistoryPlugin,
  deleteTable,
  deleteTableColumn,
  deleteTableRow,
  getActiveMath,
  getActiveMedia,
  getActiveTableCell,
  isInsideNode,
  insertList,
  insertMathBlock,
  insertTable,
  redo,
  registerFountainElement,
  mergeTableCells,
  selectTableColumn,
  selectTableRow,
  selectAll,
  selectGap,
  setMark,
  setMathSource,
  setMediaAttributes,
  setTextAlignment,
  setTextDirection,
  topLevelPosition,
  splitTableCell,
  deleteMedia,
  toggleQuote,
  toggleTableHeaderCell,
  toggleTableHeaderColumn,
  toggleTableHeaderRow,
  toggleMark,
  unsetMark,
  undo,
  type Editor,
  type FountainEditorElement,
  type LeanService,
  type Node,
} from 'fountainjs-editor';
import { FountainComposer, useFountain, useFountainState } from 'fountainjs-editor/react';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { createReactWidgetExtension, type ReactWidgetProps } from 'fountainjs-editor/react/widgets';
import { StableNodeIdsExtension } from 'fountainjs-editor/node-ids';
import { defineWidget, insertWidget } from 'fountainjs-editor/widgets';
import { createDOMWidgetExtension } from 'fountainjs-editor/widgets/dom';
import { createTemplateSlotBindings, createTemplateSlotProtection, insertTemplateField, insertTemplateSlot, resolveTemplateFields, TemplateFieldExtension } from 'fountainjs-editor/template-fields';
import { demoDefinitions, getDemo, type DemoDefinition } from './demo-definitions';
import { SiteHeader } from './SiteHeader';

type OutputFormat = 'json' | 'markdown' | 'html';

function createDOCXSampleImage(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot create the DOCX sample image.');
  const gradient = context.createLinearGradient(0, 0, 640, 360);
  gradient.addColorStop(0, '#6c43ff');
  gradient.addColorStop(1, '#2e1c70');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 640, 360);
  context.fillStyle = '#ffffff';
  context.font = '700 44px sans-serif';
  context.fillText('FountainJS', 52, 155);
  context.font = '24px sans-serif';
  context.fillText('embedded DOCX image', 52, 205);
  return canvas.toDataURL('image/png');
}

function documentImages(root: Node | undefined): Node[] {
  if (!root) return [];
  const result: Node[] = [];
  const visit = (node: Node) => {
    if (node.type.name === 'image_super' || node.type.name === 'inline_image') result.push(node);
    node.content.forEach(visit);
  };
  visit(root);
  return result;
}

const demoStatusWidget = defineWidget({
  name: 'status_panel',
  label: 'Incident status',
  attributes: {
    label: { default: 'Incident status', validate: (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 80 },
    status: { default: 'Investigating', validate: (value) => ['Investigating', 'Monitoring', 'Resolved'].includes(String(value)) },
    severity: { default: 'SEV-2', validate: (value) => ['SEV-1', 'SEV-2', 'SEV-3', 'SEV-4'].includes(String(value)) },
    owner: { default: '', validate: (value) => typeof value === 'string' && value.length <= 80 },
  },
  keyPolicy: { Tab: 'allow' },
  toText: (node) => `${String(node.attrs.label)}: ${String(node.attrs.status)} · ${String(node.attrs.severity)} · Owner: ${String(node.attrs.owner || 'Unassigned')}`,
});
const handoffRespondents = new WeakSet<Editor>();
const demoStatusExtension = createDOMWidgetExtension(demoStatusWidget, (context) => {
  const respondent = handoffRespondents.has(context.controller.editor);
  const ownerDocument = context.dom.ownerDocument;
  const summary = ownerDocument.createElement('div');
  summary.className = 'demo-status-summary';
  const summaryCopy = ownerDocument.createElement('div');
  const heading = ownerDocument.createElement('strong');
  const summaryMeta = ownerDocument.createElement('span');
  summaryCopy.append(heading, summaryMeta);
  const edit = ownerDocument.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Edit attributes';
  summary.append(summaryCopy, edit);
  const form = ownerDocument.createElement('div');
  form.className = 'demo-status-form';
  const explanation = ownerDocument.createElement('span');
  explanation.textContent = 'Authoring mode · Done saves these fields as one undoable document change';
  const label = ownerDocument.createElement('input');
  label.setAttribute('aria-label', 'Status block label');
  label.maxLength = 80;
  const status = ownerDocument.createElement('select');
  status.setAttribute('aria-label', 'Incident state');
  ['Investigating', 'Monitoring', 'Resolved'].forEach((value) => status.append(new Option(value)));
  const severity = ownerDocument.createElement('select');
  severity.setAttribute('aria-label', 'Incident severity');
  ['SEV-1', 'SEV-2', 'SEV-3', 'SEV-4'].forEach((value) => severity.append(new Option(value)));
  const owner = ownerDocument.createElement('input');
  owner.setAttribute('aria-label', 'Incident owner');
  owner.placeholder = 'Unassigned';
  owner.maxLength = 80;
  const field = (labelText: string, control: HTMLElement) => {
    const label = ownerDocument.createElement('label');
    const text = ownerDocument.createElement('span');
    text.textContent = labelText;
    label.append(text, control);
    return label;
  };
  context.controls.setAttribute('role', 'group');
  context.controls.setAttribute('aria-label', 'Incident status block');
  const done = ownerDocument.createElement('button');
  done.type = 'button';
  done.textContent = 'Done';
  form.append(
    explanation,
    field('Block label', label),
    field('State', status),
    field('Severity', severity),
    field('Owner', owner),
    done,
  );
  context.controls.append(summary, form);
  let editing = context.selected && context.editable && !respondent;
  let closedWhileSelected = false;
  let wasSelected = context.selected;
  let latestAttributes = context.attributes;
  let latestEditable = context.editable;
  const render = (attributes: Readonly<Record<string, unknown>>, selected: boolean, editable: boolean) => {
    editable = editable && !respondent;
    if (!selected) {
      editing = false;
      closedWhileSelected = false;
    } else if (!wasSelected && !closedWhileSelected) editing = editable;
    wasSelected = selected;
    latestAttributes = attributes;
    latestEditable = editable;
    heading.textContent = String(attributes.label);
    summaryMeta.textContent = `${String(attributes.status)} · ${String(attributes.severity)} · ${String(attributes.owner || 'Unassigned')}`;
    label.value = String(attributes.label);
    status.value = String(attributes.status);
    severity.value = String(attributes.severity);
    owner.value = String(attributes.owner);
    summary.hidden = editing;
    form.hidden = !editing;
    edit.hidden = !editable;
  };
  const onEdit = () => {
    closedWhileSelected = false;
    editing = latestEditable;
    context.select();
    render(latestAttributes, true, latestEditable);
  };
  const onDone = () => {
    if (!label.value.trim()) {
      label.setAttribute('aria-invalid', 'true');
      label.focus();
      return;
    }
    label.removeAttribute('aria-invalid');
    context.update({
      label: label.value,
      status: status.value,
      severity: severity.value,
      owner: owner.value,
    });
    closedWhileSelected = true;
    editing = false;
    render(latestAttributes, wasSelected, latestEditable);
  };
  edit.addEventListener('click', onEdit);
  done.addEventListener('click', onDone);
  render(context.attributes, context.selected, context.editable);
  return {
    update(next) { render(next.attributes, next.selected, next.editable); },
    destroy() {
      edit.removeEventListener('click', onEdit);
      done.removeEventListener('click', onDone);
    },
  };
}, { className: 'demo-status-widget', controlsClassName: 'demo-status-controls' });

const demoPriorityWidget = defineWidget({
  name: 'review_priority',
  label: 'Review priority',
  attributes: {
    priority: { default: 'Normal', validate: (value) => ['Low', 'Normal', 'High'].includes(String(value)) },
  },
});
function DemoPriorityWidget({ attributes, editable, selected, set }: ReactWidgetProps) {
  return <label className="demo-priority-control">
    <span>Review priority · choose a value{selected ? ' · selected' : ''}</span>
    <select
      aria-label="Review priority"
      disabled={!editable}
      value={String(attributes.priority)}
      onChange={(event) => set('priority', event.target.value)}
    >
      <option>Low</option><option>Normal</option><option>High</option>
    </select>
  </label>;
}
const demoPriorityExtension = createReactWidgetExtension(
  demoPriorityWidget,
  DemoPriorityWidget,
  { className: 'demo-priority-widget' },
);

const statusDemoKit = composeExtensions([...StarterKit.extensions, demoStatusExtension, TemplateFieldExtension]);
const docsDemoKit = composeExtensions([
  ...StarterKit.extensions,
  StableNodeIdsExtension,
  MathExtension,
  LeanExtension,
]);
const reactDemoKit = composeExtensions([
  ...StarterKit.extensions,
  ClipboardHistoryExtension,
  demoPriorityExtension,
]);
const headlessDemoKit = docsDemoKit;
const HEADLESS_HTML_SOURCE = `<h1>Server-native document</h1>
<p style="text-align:center"><strong>DOM-free HTML</strong> becomes validated Fountain JSON.</p>
<p><span data-fountain-math="inline" data-latex="E=mc^2" data-math-aria-label="E equals m c squared">E=mc²</span></p>
<ol start="3"><li>Parse the source<ul><li>Keep nested structure</li></ul></li><li>Validate every node</li></ol>
<table><thead><tr><th>Boundary</th><th>Behavior</th></tr></thead><tbody><tr><td>Node.js</td><td>no jsdom</td></tr></tbody></table>`;

function outputFor(document: Node | undefined, format: OutputFormat): string {
  if (!document) return '';
  if (format === 'html') return HTMLExporter.export(document, { document: false });
  if (format === 'markdown') return MarkdownExporter.export(document);
  return JSONExporter.export(document);
}

function OutputPanel({ document }: { document: Node | undefined }) {
  const [format, setFormat] = useState<OutputFormat>('json');
  const [copied, setCopied] = useState(false);
  const [htmlTables, setHTMLTables] = useState(false);
  const markdown = useMemo(() => document && format === 'markdown'
    ? MarkdownExporter.exportWithReport(document, { tableFormat: htmlTables ? 'html' : 'pipe' })
    : undefined, [document, format, htmlTables]);
  const output = useMemo(() => markdown?.markdown ?? outputFor(document, format), [document, format, markdown]);
  const copy = async () => {
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return <section className={`demo-output${format === 'markdown' ? ' demo-output--markdown' : ''}`}>
    <header><span><strong>Portable document data</strong><small>Developer inspection · not the reader UI</small></span><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></header>
    <nav aria-label="Document output format">{(['json', 'markdown', 'html'] as const).map((item) => <button type="button" aria-pressed={format === item} className={format === item ? 'active' : ''} onClick={() => setFormat(item)} key={item}>{item}</button>)}</nav>
    {format === 'markdown' && <div className="demo-output-policy">
      <label><input type="checkbox" checked={htmlTables} onChange={event => setHTMLTables(event.target.checked)} /> Keep table structure with HTML</label>
      <p>{htmlTables ? 'Preserves supported cell blocks and layout. Re-import with “Convert HTML blocks to rich content” enabled. Arbitrary metadata still belongs in JSON.' : 'Pipe tables may flatten rich cell content and omit merged cells or column widths.'}</p>
      {!!markdown?.losses.length && <details><summary>{markdown.losses.length} export note{markdown.losses.length === 1 ? '' : 's'}</summary><ul>{markdown.losses.map((loss, index) => <li key={index}>{loss.type} at {loss.path.join('.') || 'root'}: {loss.detail}</li>)}</ul></details>}
    </div>}
    <pre tabIndex={0} role="region" aria-label="Document output"><code>{output}</code></pre>
  </section>;
}

function DemoControls({ editor }: { editor: Editor | null }) {
  const state = useFountainState(editor);
  const [mathSource, setMathInput] = useState('a^2 + b^2 = c^2');
  const [tableRows, setTableRows] = useState('2');
  const [tableColumns, setTableColumns] = useState('2');
  const [highlightColor, setHighlightColor] = useState('#fff3a3');
  const [tableToolsOpen, setTableToolsOpen] = useState(false);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaDescription, setMediaDescription] = useState('');
  const selectedMath = editor ? getActiveMath(editor) : null;
  const activeTable = editor ? getActiveTableCell(editor) : null;
  const activeMedia = editor ? getActiveMedia(editor) : null;
  const insertionGap = state?.selection instanceof GapSelection
    && state.selection.parentPath.length === 0
    && state.selection.index === 1;
  const selectedMathPath = selectedMath?.path.join('.') ?? '';
  const selectedMathSource = String(selectedMath?.node.attrs.latex ?? '');
  useEffect(() => {
    if (selectedMathPath) setMathInput(selectedMathSource);
  }, [selectedMathPath, selectedMathSource]);
  useEffect(() => {
    if (!activeTable) setTableToolsOpen(false);
  }, [activeTable]);
  const activeMediaPath = activeMedia?.path.join('.') ?? '';
  const activeMediaSignature = activeMedia
    ? JSON.stringify([
      activeMediaPath,
      activeMedia.node.attrs.name,
      activeMedia.node.attrs.title,
      activeMedia.node.attrs.description,
      activeMedia.node.attrs.caption,
    ])
    : '';
  useEffect(() => {
    if (!activeMedia) return;
    setMediaTitle(String(activeMedia.node.attrs.name ?? activeMedia.node.attrs.title ?? ''));
    setMediaDescription(String(activeMedia.node.attrs.description ?? activeMedia.node.attrs.caption ?? ''));
  }, [activeMediaSignature]);
  return <div className="demo-controls" aria-label="Editor controls" onMouseDown={(event) => {
    if (!(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) event.preventDefault();
  }}>
    <button disabled={!editor} onClick={() => editor && undo(editor)}>Undo</button>
    <button disabled={!editor} onClick={() => editor && redo(editor)}>Redo</button>
    <button disabled={!editor} onClick={() => editor && toggleMark(editor, 'strong')}>Bold</button>
    <label className="demo-colour-control" title="Choose a highlight colour">
      <span>Highlight</span>
      <input aria-label="Highlight colour" type="color" value={highlightColor} onChange={(event) => setHighlightColor(event.target.value)} />
    </label>
    <button disabled={!editor} onClick={() => editor && setMark(editor, 'highlight', { color: highlightColor })}>Apply highlight</button>
    <button disabled={!editor} onClick={() => editor && unsetMark(editor, 'highlight')}>Remove highlight</button>
    <button disabled={!editor} onClick={() => editor && setTextAlignment(editor, 'center')}>Centre</button>
    <button disabled={!editor} title="Set right-to-left reading direction without changing text" onClick={() => editor && setTextDirection(editor, 'rtl')}>RTL</button>
    <button disabled={!editor} title="Set left-to-right reading direction without changing text" onClick={() => editor && setTextDirection(editor, 'ltr')}>LTR</button>
    <button disabled={!editor} title="Let the first strong character choose this block's direction" onClick={() => editor && setTextDirection(editor, 'auto')}>Auto direction</button>
    <button disabled={!editor} title="Align to the start of the reading direction" onClick={() => editor && setTextAlignment(editor, 'start')}>Align start</button>
    <button disabled={!editor} title="Align physically left, independently of reading direction" onClick={() => editor && setTextAlignment(editor, 'left')}>Align left</button>
    <button aria-pressed={Boolean(editor && isInsideNode(editor, 'blockquote'))} disabled={!editor} title="Turn the selected paragraph(s) into a quote, or remove the current quote" onClick={() => editor && toggleQuote(editor)}>{editor && isInsideNode(editor, 'blockquote') ? 'Remove quote' : 'Quote'}</button>
    <button disabled={!editor} onClick={() => editor && selectAll(editor)}>Select all</button>
    <button
      aria-pressed={insertionGap}
      disabled={!editor || editor.state.doc.childCount < 2}
      title="Places the insertion point after the title; it does not insert a page break"
      onClick={() => editor && selectGap(editor, topLevelPosition(editor.state.doc, 1))}
    >Place cursor after title</button>
    <button disabled={!editor} onClick={() => editor && insertList(editor, 'task', ['A new task'])}>+ Task</button>
    {editor?.state.schema.nodes.status_panel && <button title="Insert a new portable incident-status block after the current selection" onClick={() => insertWidget(editor, demoStatusWidget)}>+ Incident status</button>}
    {editor?.state.schema.nodes.template_field && <button title="Place the caret in a paragraph to insert a reference to the incident owner" onClick={() => insertTemplateField(editor, 'incident_owner')}>Insert owner field</button>}
    {editor?.state.schema.nodes.template_slot && <button onClick={() => insertTemplateSlot(editor, 'follow_up')}>Insert follow-up slot</button>}
    {editor?.state.schema.nodes.template_slot && <button disabled={state?.doc.content.some((node) => node.type.name === 'template_slot' && node.attrs.key === 'handoff_repeat')} onClick={() => insertTemplateSlot(editor, 'handoff_repeat', undefined, 'shared_notes')}>Repeat handoff notes</button>}
    <label className="demo-table-control"><span>Table</span><input aria-label="Table rows" type="number" min="1" max="50" value={tableRows} onChange={(event) => setTableRows(event.target.value)} /><b>×</b><input aria-label="Table columns" type="number" min="1" max="20" value={tableColumns} onChange={(event) => setTableColumns(event.target.value)} /></label>
    <button disabled={!editor} onClick={() => editor && insertTable(editor, { rows: Number(tableRows), columns: Number(tableColumns), headerRow: true })}>+ Table</button>
    {editor?.state.schema.nodes.math_block && <div className="demo-math-control" role="group" aria-label="LaTeX controls">
      <span aria-hidden="true">LaTeX</span>
      <textarea aria-label="Math source" rows={2} value={mathSource} onChange={(event) => setMathInput(event.target.value)} />
      <button disabled={!mathSource.trim()} onClick={() => insertMathBlock(editor, mathSource, 'Editable math expression')}>+ New Math</button>
      {selectedMath && <button disabled={!mathSource.trim()} onClick={() => setMathSource(editor, mathSource, '', selectedMath.path)}>Update selected</button>}
    </div>}
    {activeTable && <button aria-expanded={tableToolsOpen} onClick={() => setTableToolsOpen((open) => !open)}>Table options</button>}
    {activeTable && tableToolsOpen && <div className="demo-table-tools" role="group" aria-label="Table options">
      <p>Select adjacent cells with Shift-click before merging.</p>
      <fieldset><legend>Selection</legend><button onClick={() => editor && selectTableRow(editor)}>Select row</button><button onClick={() => editor && selectTableColumn(editor)}>Select column</button><button disabled={state?.selection.kind !== 'cell' || state.selection.cellPaths.length < 2} onClick={() => editor && mergeTableCells(editor)}>Merge selected cells</button><button disabled={activeTable.cell.colspan === 1 && activeTable.cell.rowspan === 1} onClick={() => editor && splitTableCell(editor)}>Split merged cell</button></fieldset>
      <fieldset><legend>Rows</legend><button onClick={() => editor && addTableRow(editor, 'before')}>Add row above</button><button onClick={() => editor && addTableRow(editor, 'after')}>Add row below</button><button onClick={() => editor && deleteTableRow(editor)}>Delete row</button><button onClick={() => editor && toggleTableHeaderRow(editor)}>Make/unmake header row</button></fieldset>
      <fieldset><legend>Columns</legend><button onClick={() => editor && addTableColumn(editor, 'before')}>Add column left</button><button onClick={() => editor && addTableColumn(editor, 'after')}>Add column right</button><button onClick={() => editor && deleteTableColumn(editor)}>Delete column</button><button onClick={() => editor && toggleTableHeaderColumn(editor)}>Make/unmake header column</button></fieldset>
      <fieldset><legend>Cell</legend><button onClick={() => editor && toggleTableHeaderCell(editor)}>Make/unmake this cell a header</button></fieldset>
      <button className="is-danger" onClick={() => { if (editor) deleteTable(editor); setTableToolsOpen(false); }}>Delete entire table</button>
      <button onClick={() => setTableToolsOpen(false)}>Close</button>
    </div>}
    {activeMedia && <div className="demo-object-tools" role="group" aria-label="Selected media details">
      <strong>{activeMedia.kind === 'file_attachment' ? 'Selected attachment' : `Selected ${activeMedia.kind}`}</strong>
      <label>{activeMedia.kind === 'file_attachment' ? 'File name' : 'Title'}<input value={mediaTitle} onChange={(event) => setMediaTitle(event.target.value)} /></label>
      <label>{activeMedia.kind === 'file_attachment' ? 'Description' : 'Caption'}<textarea value={mediaDescription} onChange={(event) => setMediaDescription(event.target.value)} /></label>
      <button disabled={activeMedia.kind === 'file_attachment' && !mediaTitle.trim()} onClick={() => editor && setMediaAttributes(editor, activeMedia.kind === 'file_attachment'
        ? { name: mediaTitle, description: mediaDescription }
        : { title: mediaTitle, caption: mediaDescription })}>Save details</button>
      <button className="is-danger" onClick={() => editor && deleteMedia(editor)}>Delete selected item</button>
    </div>}
    {insertionGap && <span className="demo-control-status" role="status">Insertion point ready — the next task, table, or math block will be placed here. This is not a page break.</span>}
  </div>;
}

function ReactRuntime({ demo }: { demo: DemoDefinition }) {
  const editor = useFountain({ schema: reactDemoKit.schema, plugins: reactDemoKit.plugins, content: demo.content });
  const state = useFountainState(editor);
  return <div className="demo-workspace">
    <section className="demo-surface"><div className="surface-label"><span>LIVE {demo.surface.toUpperCase()}</span><i>One supplied toolbar. Select text or a document object to reveal the relevant controls.</i></div><FountainComposer editor={editor} placeholder="Start writing…" /></section>
    <OutputPanel document={state?.doc} />
  </div>;
}

function DOMRuntime({ demo }: { demo: DemoDefinition }) {
  const mount = useRef<HTMLDivElement>(null);
  const readerMount = useRef<HTMLDivElement>(null);
  const responseMount = useRef<HTMLDivElement>(null);
  const responseView = useRef<{ editor: Editor; view: EditorView } | null>(null);
  const leanMount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [currentDocument, setCurrentDocument] = useState<Node>();
  const [responseDocument, setResponseDocument] = useState<Node>();
  const [responseError, setResponseError] = useState('');
  const [mode, setMode] = useState<'author' | 'respondent' | 'reader'>('author');
  const hasReader = demo.slug === 'plain-dom-notes';

  useEffect(() => {
    if (!mount.current) return;
    const kit = demo.slug === 'plain-dom-notes'
      ? statusDemoKit
      : demo.slug === 'go-docs-service' ? docsDemoKit : StarterKit;
    const plugins = demo.slug === 'plain-dom-notes' ? [...kit.plugins, createTemplateSlotBindings()] : kit.plugins;
    const nextEditor = createEditor({ schema: kit.schema, plugins, content: demo.content });
    const view = new EditorView(mount.current, nextEditor, { placeholder: 'Edit this document…' });
    const unsubscribe = nextEditor.subscribe((state) => setCurrentDocument(state.doc));
    setEditor(nextEditor);
    setCurrentDocument(nextEditor.state.doc);
    setResponseDocument(undefined);
    setResponseError('');
    setMode('author');
    const leanController = demo.slug === 'go-docs-service'
      ? (kit.services.lean as LeanService).createController(nextEditor)
      : undefined;
    const leanInfo = leanController && leanMount.current
      ? new LeanInfoView(leanMount.current, leanController)
      : undefined;
    return () => {
      leanInfo?.destroy();
      void leanController?.dispose();
      responseView.current?.view.destroy();
      responseView.current?.editor.destroy();
      responseView.current = null;
      unsubscribe();
      view.destroy();
      nextEditor.destroy();
      setEditor(null);
    };
  }, [demo]);

  useEffect(() => {
    if (!editor || mode !== 'respondent' || responseView.current || !responseMount.current) return;
    const { doc: template, schema } = editor.state;
    let protection;
    try { protection = createTemplateSlotProtection(template); }
    catch (error) {
      setResponseError(error instanceof Error ? error.message : 'Could not open this template.');
      return;
    }
    const respondent = createEditor({ schema: schema.spec, state: EditorState.create({
      schema, doc: template, plugins: [createHistoryPlugin(), protection],
    }), onUpdate: ({ doc }) => setResponseDocument(doc) });
    handoffRespondents.add(respondent);
    setResponseDocument(template);
    setResponseError('');
    const view = new EditorView(responseMount.current, respondent, { ariaLabel: 'Fill incident handoff' });
    responseView.current = { editor: respondent, view };
  }, [editor, mode]);

  const shownDocument = mode === 'author' ? currentDocument : responseDocument ?? currentDocument;

  useEffect(() => {
    if (mode !== 'reader' || !readerMount.current || !shownDocument) return;
    const status = shownDocument.content.find((node) => node.type.name === 'status_panel');
    const content = resolveTemplateFields(shownDocument,
      (key) => key === 'incident_owner' ? String(status?.attrs.owner || 'Unassigned') : undefined,
      { keepUnresolved: true });
    const schema = shownDocument.type.schema;
    const reader = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc: content }), editable: false });
    const view = new EditorView(readerMount.current, reader, { ariaLabel: 'Incident handoff preview' });
    return () => { view.destroy(); reader.destroy(); };
  }, [mode, shownDocument]);

  return <div className="demo-workspace">
    <section className="demo-surface">
      <div className="surface-label">
        <span>{mode === 'reader' ? 'READER PREVIEW' : mode === 'respondent' ? 'RESPONDENT' : `LIVE ${demo.surface.toUpperCase()}`}</span>
        <i>{mode === 'reader' ? 'The current handoff with resolved fields.' : mode === 'respondent'
          ? 'Fill the outlined sections. Both copies of the handoff notes share one answer.'
          : 'No React editor components are used inside this mount.'}</i>
      </div>
      {hasReader && <div className="demo-controls" role="group" aria-label="Incident handoff view">
        <button type="button" aria-pressed={mode === 'author'} onClick={() => setMode('author')}>Edit handoff</button>
        <button type="button" aria-pressed={mode === 'respondent'} onClick={() => setMode('respondent')}>Fill handoff</button>
        <button type="button" aria-pressed={mode === 'reader'} onClick={() => setMode('reader')}>Reader preview</button>
      </div>}
      <div hidden={mode !== 'author'}><DemoControls editor={editor} /><div className="bare-editor" ref={mount} /></div>
      {mode === 'respondent' && responseError && <p role="alert">{responseError}</p>}
      {hasReader && <div hidden={mode !== 'respondent'}><div className="bare-editor" ref={responseMount} /></div>}
      {mode === 'reader' && <div className="bare-editor handoff-reader" ref={readerMount} />}
      {demo.slug === 'go-docs-service' && <div className="lean-demo-info" ref={leanMount} />}
    </section>
    <OutputPanel document={shownDocument} />
  </div>;
}

function ElementRuntime({ demo }: { demo: DemoDefinition }) {
  const mount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [currentDocument, setCurrentDocument] = useState<Node>();
  const [uploadStatus, setUploadStatus] = useState('');

  useEffect(() => {
    if (!mount.current) return;
    const tagName = 'fountain-demo-editor';
    registerFountainElement({
      tagName,
      schema: StarterKit.schema,
      plugins: StarterKit.plugins,
      placeholder: 'Edit through the Custom Element…',
    });
    const element = document.createElement(tagName) as FountainEditorElement;
    element.value = demo.content;
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ state: { doc: Node } }>).detail;
      setCurrentDocument(detail.state.doc);
      setEditor(element.editor ?? null);
    };
    const onUpload = (event: Event) => {
      const snapshot = (event as CustomEvent<{ snapshot: { fileName: string; status: string; progress: number } }>).detail.snapshot;
      setUploadStatus(snapshot.status === 'uploading'
        ? `Uploading ${snapshot.fileName}: ${Math.round(snapshot.progress * 100)}%`
        : `${snapshot.fileName}: ${snapshot.status}`);
    };
    element.addEventListener('fountain-change', onChange);
    element.addEventListener('fountain-image-upload', onUpload);
    element.addEventListener('fountain-asset-upload', onUpload);
    mount.current.appendChild(element);
    setEditor(element.editor ?? null);
    setCurrentDocument(element.editor?.state.doc);
    return () => {
      element.removeEventListener('fountain-change', onChange);
      element.removeEventListener('fountain-image-upload', onUpload);
      element.removeEventListener('fountain-asset-upload', onUpload);
      element.remove();
      setEditor(null);
    };
  }, [demo]);

  return <div className="demo-workspace">
    <section className="demo-surface"><div className="surface-label"><span>LIVE {demo.surface.toUpperCase()}</span><i>The editable region below is a registered &lt;fountain-demo-editor&gt;.</i></div>{demo.slug === 'java-approval-workflow' && <p><a href="#native-form">Try native HTML form submission and reset →</a></p>}<DemoControls editor={editor} /><div className="element-editor" ref={mount} />{demo.slug === 'angular-media' && <p className="headless-status" role="status">{uploadStatus || 'Paste or drop an image, audio, video, or file to run the host upload adapters.'}</p>}</section>
    <OutputPanel document={currentDocument} />
    {demo.slug === 'java-approval-workflow' && <WebComponentFormDemo />}
  </div>;
}

function HeadlessRuntime({ demo }: { demo: DemoDefinition }) {
  const [preserveContainers, setPreserveContainers] = useState(false);
  const [preserveComments, setPreserveComments] = useState(false);
  const [preserveFlow, setPreserveFlow] = useState(false);
  const schema = useMemo(() => {
    const kit = demo.slug === 'node-markdown' ? headlessDemoKit : StarterKit;
    return new Schema(composeExtensions([...kit.extensions,
      ...(preserveContainers ? [HTMLContainerExtension] : []),
      ...(preserveComments ? [HTMLCommentExtension] : []),
      ...(preserveFlow ? [HTMLFlowExtension] : []),
    ]).schema);
  }, [demo.slug, preserveContainers, preserveComments, preserveFlow]);
  const [inputFormat, setInputFormat] = useState<'markdown' | 'html' | 'docx'>('markdown');
  const [markdownSource, setMarkdownSource] = useState(demo.markdown ?? '');
  const [htmlSource, setHTMLSource] = useState(HEADLESS_HTML_SOURCE);
  const [projectHTMLBlocks, setProjectHTMLBlocks] = useState(false);
  const [projectHTMLInline, setProjectHTMLInline] = useState(false);
  const [projectHTMLParagraphs, setProjectHTMLParagraphs] = useState(false);
  const [projectParagraphFlow, setProjectParagraphFlow] = useState(false);
  const [projectDocumentFlow, setProjectDocumentFlow] = useState(false);
  const [autolinkLiterals, setAutolinkLiterals] = useState(true);
  const [htmlBlockParser, setHTMLBlockParser] = useState<typeof import('fountainjs-editor/html/server').ServerHTMLImporter>();
  const [htmlBlockParserError, setHTMLBlockParserError] = useState('');
  useEffect(() => {
    if ((!projectHTMLBlocks && !projectHTMLInline && !projectHTMLParagraphs && !projectParagraphFlow && !projectDocumentFlow) || htmlBlockParser) return;
    let active = true;
    void import('fountainjs-editor/html/server').then(({ ServerHTMLImporter }) => {
      if (active) setHTMLBlockParser(() => ServerHTMLImporter);
    }).catch((error: unknown) => {
      if (active) setHTMLBlockParserError(error instanceof Error ? error.message : String(error));
    });
    return () => { active = false; };
  }, [projectHTMLBlocks, projectHTMLInline, projectHTMLParagraphs, projectParagraphFlow, projectDocumentFlow, htmlBlockParser]);
  const markdownParsed = useMemo(() => {
    if ((projectHTMLBlocks || projectHTMLInline || projectHTMLParagraphs || projectParagraphFlow || projectDocumentFlow) && !htmlBlockParser) {
      return { document: undefined, details: 0, error: htmlBlockParserError, loading: !htmlBlockParserError, issues: [] as string[] };
    }
    try {
      const issues: string[] = [];
      const document = MarkdownImporter.parse(markdownSource, schema, {
        autolinkLiterals,
        parseHTMLDocument: projectDocumentFlow && htmlBlockParser ? (segments, targetSchema, context) => {
          const result = new htmlBlockParser().parseTextBlockFlowWithReport(segments, targetSchema, context);
          issues.push(...result.issues.map(issue => issue.message));
          return result.nodes;
        } : undefined,
        parseHTMLFlow: (projectHTMLBlocks || projectParagraphFlow) && htmlBlockParser ? (segments, targetSchema, context) => {
          const parser = new htmlBlockParser();
          const result = projectParagraphFlow ? parser.parseTextBlockFlowWithReport(segments, targetSchema, context)
            : parser.parseFlowWithReport(segments, targetSchema);
          issues.push(...result.issues.map(issue => issue.message));
          return result.nodes;
        } : undefined,
        onHTMLFlowFallback: issue => issues.push(`Kept HTML as text: ${issue.message}`),
        parseHTMLInline: projectHTMLInline && htmlBlockParser ? (segments, targetSchema) => {
          const result = new htmlBlockParser().parseInlineWithReport(segments, targetSchema);
          issues.push(...result.issues.map(issue => issue.message));
          return result.nodes;
        } : undefined,
        onHTMLInlineFallback: issue => issues.push(`Kept inline HTML as text: ${issue.message}`),
        parseHTMLParagraph: projectHTMLParagraphs && htmlBlockParser ? (segments, targetSchema, context) => {
          const result = new htmlBlockParser().parseParagraphWithReport(segments, targetSchema, context);
          issues.push(...result.issues.map(issue => issue.message));
          return result.nodes;
        } : undefined,
        onHTMLParagraphFallback: issue => issues.push(`Kept paragraph HTML as text: ${issue.message}`),
      });
      const distinctIssues = [...new Set(issues)];
      return { document, details: distinctIssues.length, error: '', loading: false, issues: distinctIssues };
    } catch (error) {
      return { document: undefined, details: 0, error: error instanceof Error ? error.message : String(error), loading: false, issues: [] as string[] };
    }
  }, [schema, markdownSource, autolinkLiterals, projectHTMLBlocks, projectHTMLInline, projectHTMLParagraphs, projectParagraphFlow, projectDocumentFlow, htmlBlockParser, htmlBlockParserError]);
  const [htmlParsed, setHTMLParsed] = useState<{
    document: Node | undefined;
    details: number;
    error: string;
    loading: boolean;
    issues: readonly string[];
  }>({ document: undefined, details: 0, error: '', loading: false, issues: [] });
  const [docxParsed, setDOCXParsed] = useState<{
    document: Node | undefined;
    details: number;
    error: string;
    fileName: string;
    issues: readonly string[];
    loading: boolean;
  }>({ document: undefined, details: 0, error: '', fileName: '', issues: [], loading: false });
  const docxRequest = useRef(0);
  useEffect(() => {
    // A pending read belongs to the schema that started it. Invalidation also
    // prevents a completed read from publishing after this surface unmounts.
    setDOCXParsed(current => current.loading
      ? { ...current, document: undefined, loading: false, error: 'Document schema changed. Choose the file again.' }
      : current);
    return () => { docxRequest.current += 1; };
  }, [schema]);
  const [docxExportStatus, setDOCXExportStatus] = useState('');
  useEffect(() => {
    if (inputFormat !== 'html') return undefined;
    let active = true;
    setHTMLParsed((current) => ({ ...current, error: '', loading: true, issues: [] }));
    void import('fountainjs-editor/html/server').then(({ ServerHTMLImporter }) => {
      if (!active) return;
      const result = ServerHTMLImporter.parseWithReport(htmlSource, schema);
      setHTMLParsed({ document: result.document, details: result.issues.length, error: '', loading: false, issues: result.issues.map(issue => issue.message) });
    }).catch((error: unknown) => {
      if (!active) return;
      setHTMLParsed({ document: undefined, details: 0, error: error instanceof Error ? error.message : String(error), loading: false, issues: [] });
    });
    return () => { active = false; };
  }, [htmlSource, inputFormat, schema]);
  const parsed = inputFormat === 'html' ? htmlParsed : inputFormat === 'docx'
    ? docxParsed
    : markdownParsed;
  const importedImages = useMemo(() => documentImages(inputFormat === 'docx' ? docxParsed.document : undefined), [docxParsed.document, inputFormat]);
  const source = inputFormat === 'html' ? htmlSource : markdownSource;
  const setSource = inputFormat === 'html' ? setHTMLSource : setMarkdownSource;
  const detailLabel = inputFormat === 'docx'
    ? `${parsed.details ? `${parsed.details} reported DOCX conversion detail${parsed.details === 1 ? '' : 's'}` : 'bounded DOCX import with no reported losses'}`
    : inputFormat === 'html'
    ? `${parsed.details ? `${parsed.details} reported HTML conversion detail${parsed.details === 1 ? '' : 's'}` : 'no reported HTML conversion details'}`
    : `${parsed.details ? `${parsed.details} Markdown import detail${parsed.details === 1 ? '' : 's'}` : 'no reported Markdown import issues'}`;
  const downloadDOCX = (sourceDocument = parsed.document, fileName = 'fountainjs-document.docx') => {
    if (!sourceDocument) return;
    const result = exportDOCX(sourceDocument, { title: demo.title, creator: 'FountainJS demo' });
    const url = URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    setDOCXExportStatus(result.report.issues.length
      ? `DOCX download requested with ${result.report.issues.length} reported conversion detail${result.report.issues.length === 1 ? '' : 's'}. ${[...new Set(result.report.issues.map(issue => issue.message))].join(' ')}`
      : 'DOCX download requested with bounded conversion and no reported losses.');
  };
  const downloadImageSample = () => downloadDOCX(schema.node('doc', {}, [
    schema.node('heading', { level: 1, align: 'left' }, [schema.text('Embedded image handoff')]),
    schema.node('image_super', {
      src: createDOCXSampleImage(), alt: 'FountainJS violet sample', title: 'Embedded raster proof',
      width: '320px', height: '180px', align: 'center', srcset: '', sizes: '', loading: 'lazy', decoding: 'async',
      caption: 'A verified raster image packaged inside the Word document.',
    }),
    schema.node('paragraph', {}, [schema.text('Re-import this file to inspect the image node, dimensions, alternative text, and caption.')]),
  ]), 'fountainjs-embedded-image.docx');

  return <div className="demo-workspace">
    <section className="demo-surface headless-surface"><div className="surface-label"><span>LIVE HEADLESS FORMAT PIPELINE</span><i>This conversion panel uses no contenteditable or EditorView.</i></div><nav className="headless-input-tabs" aria-label="Headless input format"><button className={inputFormat === 'markdown' ? 'active' : ''} onClick={() => setInputFormat('markdown')}>Markdown</button><button className={inputFormat === 'html' ? 'active' : ''} onClick={() => setInputFormat('html')}>Server HTML</button><button className={inputFormat === 'docx' ? 'active' : ''} onClick={() => setInputFormat('docx')}>Word DOCX</button></nav>
      {inputFormat !== 'docx' && <div className="headless-html-policy"><label><input type="checkbox" checked={preserveContainers} onChange={event => setPreserveContainers(event.target.checked)} /> Preserve HTML section containers</label><p>Adds the optional HTMLContainerExtension. Keeps supported wrappers, IDs, classes, titles and language/direction attributes. Unknown attributes decline the wrapper with conversion details. Markdown still needs HTML conversion enabled separately.</p>{demo.slug === 'node-markdown' && <a href="#section-authoring">Try creating and editing sections below →</a>}</div>}
      {inputFormat !== 'docx' && <div className="headless-html-policy"><label><input type="checkbox" checked={preserveComments} onChange={event => setPreserveComments(event.target.checked)} /> Preserve inert HTML comments</label><p>Adds the optional HTMLCommentExtension. Comments are source data, never scripts or app review comments. Markdown still requires explicit HTML conversion. Comments inside unsupported projections can still be omitted with a warning.</p><a href="#comment-authoring">Try editing comment data and reader output below →</a></div>}
      {inputFormat !== 'docx' && <div className="headless-html-policy"><label><input type="checkbox" checked={preserveFlow} onChange={event => setPreserveFlow(event.target.checked)} /> Preserve anonymous inline HTML flow</label><p>Adds the optional HTMLFlowExtension. Retains inline content outside authored paragraphs without inventing paragraph spacing. Markdown still requires explicit HTML conversion. This does not preserve arbitrary HTML styles or behavior.</p>{demo.slug === 'node-markdown' && <a href="#anonymous-flow">Compare editor and reader spacing below →</a>}</div>}
      {inputFormat === 'markdown' && <div className="headless-html-policy">
        <label><input type="checkbox" checked={autolinkLiterals} onChange={event => setAutolinkLiterals(event.target.checked)} /> Turn bare URLs and email addresses into links</label>
        <p>On by default. Turn it off to keep unbracketed addresses as text. Explicit Markdown links and safe &lt;angle-bracket&gt; links still work. This import setting does not change editor typing rules or enable full CommonMark mode.</p>
        <label><input type="checkbox" checked={projectDocumentFlow} onChange={event => setProjectDocumentFlow(event.target.checked)} /> Convert HTML across the complete document</label>
        {projectDocumentFlow && <p>Experimental whole-document source conversion replaces the four local HTML options below. Inline HTML can carry across paragraphs and supported lists/quotes. Unsupported structures or active raw-text HTML cause an all-inert fallback; no partial conversion is kept. Source capture retains an untouched file exactly. Edits after document HTML conversion use canonical Markdown; ordinary Markdown still retains independent source blocks when no conversion runs. HTML repair can create extra formatted whitespace paragraphs: read the layout warning. <a href="https://github.com/eddolo/fountainjs/blob/master/docs/MARKDOWN_DOCUMENT_FLOW.md">Contract, examples and remaining gaps →</a></p>}
        <label><input type="checkbox" disabled={projectDocumentFlow} checked={projectHTMLBlocks} onChange={event => setProjectHTMLBlocks(event.target.checked)} /> Convert HTML blocks to rich content</label>
        <label><input type="checkbox" disabled={projectDocumentFlow} checked={projectHTMLInline} onChange={event => setProjectHTMLInline(event.target.checked)} /> Convert inline HTML formatting</label>
        <label><input type="checkbox" disabled={projectDocumentFlow} checked={projectHTMLParagraphs} onChange={event => setProjectHTMLParagraphs(event.target.checked)} /> Recover block tags inside paragraphs</label>
        <label><input type="checkbox" disabled={projectDocumentFlow} checked={projectParagraphFlow} onChange={event => setProjectParagraphFlow(event.target.checked)} /> Recover Markdown text across HTML blocks</label>
        {projectParagraphFlow && <p>Experimental source projection replaces ordinary block-flow conversion. Raw HTML, unchanged paragraphs, headings, code, and nested bullet/ordered lists and quotes use their syntax-derived wrappers and line endings. Task lists retain their complete structure and checked state or the conversion is refused. Inline images, math/emoji and inline metadata remain structured outside preformatted text. Block grouping can change; custom block data, modified content and conversions that would flatten tasks or inline objects are refused. Only plain hard breaks have a source-aware preformatted projection. Original file retention and rendered HTML fidelity are separate guarantees; unsupported HTML wrappers may be omitted.</p>}
        <p>HTML conversion is off by default. Experimental paragraph recovery can split one paragraph into several blocks; it takes precedence over inline conversion in ordinary paragraphs, not headings or pipe-table cells. Tight and loose lists use their own wrapper context. Closed, text-only preformatted spans become code blocks with restored line breaks; conversion details explain whitespace and plain-text export changes. Cross-paragraph spans need the separate source projection above. Unsupported atoms and active raw-text structures fall back to source. Markdown inside HTML blocks is not interpreted. Unsupported HTML attributes and comments may be omitted; empty list items retain an editable paragraph. This is not a lossless HTML round trip.</p>
        {markdownParsed.issues.length > 0 && <ul aria-label="Markdown HTML conversion details">{markdownParsed.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
      </div>}
      {inputFormat === 'html' && <div className="headless-html-policy">
        <p>HTML is converted into the supported document schema. Wrappers, attributes and layout can change. No reported details is not a guarantee of lossless conversion.</p>
        {htmlParsed.issues.length > 0 && <><p>HTML conversion details</p><ul aria-label="Server HTML conversion details">{htmlParsed.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul></>}
      </div>}
      {inputFormat === 'docx' && <div className="headless-html-policy">
        <p>Word content is converted into the supported schema. Form controls, layout and other features can change. Read the conversion details; an empty report does not prove full Word fidelity.</p>
        {docxParsed.issues.length > 0 && <ul aria-label="Word DOCX conversion details">{docxParsed.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
      </div>}
      {inputFormat === 'docx' ? <div className="headless-docx-controls"><label>Import a Word document<input aria-label="Import Word DOCX" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      event.target.value = '';
      const request = ++docxRequest.current;
      setDOCXExportStatus('');
      setDOCXParsed({ document: undefined, details: 0, error: '', fileName: file.name, issues: [], loading: true });
      try {
        const bytes = await file.arrayBuffer();
        if (request !== docxRequest.current) return;
        const result = importDOCX(bytes, schema);
        setDOCXParsed({ document: result.document, details: result.report.issues.length, error: '', fileName: file.name, issues: [...new Set(result.report.issues.map(issue => issue.message))], loading: false });
      } catch (error) {
        if (request !== docxRequest.current) return;
        setDOCXParsed({ document: undefined, details: 0, error: error instanceof Error ? error.message : String(error), fileName: file.name, issues: [], loading: false });
      }
    }} /></label><span>{docxParsed.fileName || 'Choose a .docx file; parsing stays in this browser.'}</span></div> : <><label htmlFor="headless-source">{inputFormat === 'html' ? 'Server HTML input' : 'Markdown input'}</label><textarea id="headless-source" value={source} onChange={(event) => setSource(event.target.value)} /></>}<div className="headless-format-actions"><button disabled={!parsed.document} onClick={() => downloadDOCX()}>Download as Word DOCX</button><button onClick={downloadImageSample}>Download embedded-image sample</button><span>Uses the same DOM-free import/export entry in browsers and servers. Fountain never fetches image URLs.</span></div>{docxExportStatus && <p className="headless-status" role="status" aria-label="DOCX export status">{docxExportStatus}</p>}{importedImages.length > 0 && <div className="headless-image-previews" aria-label="Imported DOCX image previews">{importedImages.map((image, index) => <figure key={`${String(image.attrs.src).slice(0, 40)}-${index}`}><img src={String(image.attrs.src)} alt={String(image.attrs.alt)} /><figcaption>{String(image.content.map(inline => inline.textContent).join('') || image.attrs.caption || image.attrs.alt || `Image ${index + 1}`)}</figcaption></figure>)}</div>}<p className={parsed.error ? 'headless-status error' : 'headless-status'} role={parsed.error ? 'alert' : 'status'} aria-label="Document import status" aria-busy={parsed.loading} data-import-state={parsed.error ? 'error' : parsed.loading ? 'loading' : parsed.document ? 'ready' : 'idle'}>{parsed.error || (parsed.loading ? inputFormat === 'docx' ? `Reading ${docxParsed.fileName}…` : 'Loading the isolated DOM-free parser…' : parsed.document ? `Valid document · ${parsed.document.childCount} top-level blocks · ${detailLabel}` : inputFormat === 'docx' ? 'Choose a .docx file; parsing stays in this browser.' : 'No document ready.')}</p></section>
    <OutputPanel document={parsed.document} />
    {demo.slug === 'node-markdown' && <HTMLContainerWorkshop />}
    {demo.slug === 'node-markdown' && <HTMLCommentWorkshop />}
    {demo.slug === 'node-markdown' && <HTMLFlowWorkshop />}
    {demo.slug === 'node-markdown' && <HTMLInertWorkshop />}
  </div>;
}

function VueRuntime({ demo }: { demo: DemoDefinition }) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void import('./vue-runbook').then(({ mountVueRunbook }) => {
      if (!cancelled && mount.current) dispose = mountVueRunbook(mount.current, demo);
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; dispose?.(); };
  }, [demo]);
  return <>{error && <p role="alert">Could not load the Vue editor: {error}</p>}<div ref={mount} /></>;
}

function SvelteRuntime({ demo }: { demo: DemoDefinition }) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void import('./svelte-report').then(({ mountSvelteReport }) => {
      if (!cancelled && mount.current) dispose = mountSvelteReport(mount.current, demo);
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; dispose?.(); };
  }, [demo]);
  return <>{error && <p role="alert">Could not load the Svelte editor: {error}</p>}<div ref={mount} /></>;
}

function AngularRuntime({ demo }: { demo: DemoDefinition }) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void import('./angular-generated/campaign.js').then(async ({ mountAngularCampaign }) => {
      if (cancelled || !mount.current) return;
      const cleanup = await mountAngularCampaign(mount.current, demo.content);
      if (cancelled) cleanup(); else dispose = cleanup;
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; dispose?.(); };
  }, [demo]);
  return <>{error && <p role="alert">Could not load the Angular editor: {error}</p>}<div ref={mount} /></>;
}

function Runtime({ demo }: { demo: DemoDefinition }) {
  if (demo.runtime === 'angular') return <AngularRuntime demo={demo} />;
  if (demo.runtime === 'svelte') return <SvelteRuntime demo={demo} />;
  if (demo.runtime === 'vue') return <VueRuntime demo={demo} />;
  if (demo.runtime === 'dom') return <DOMRuntime demo={demo} />;
  if (demo.runtime === 'element') return <ElementRuntime demo={demo} />;
  if (demo.runtime === 'headless') return <HeadlessRuntime demo={demo} />;
  return <ReactRuntime demo={demo} />;
}

function DemoPage() {
  const demo = getDemo(document.body.dataset.demo);
  const starter = demo.slug === 'react-article' ? 'react'
    : demo.slug === 'plain-dom-notes' ? 'plain-dom'
    : demo.slug === 'vue-runbook' ? 'vue'
    : demo.slug === 'svelte-report' ? 'svelte'
    : demo.slug === 'angular-media' ? 'angular'
    : demo.slug === 'node-markdown' ? 'node' : null;
  const previous = demo.index > 1 ? demo.index - 2 : 9;
  const next = demo.index < 10 ? demo.index : 0;

  return <main className="single-demo" style={{ '--demo-accent': demo.accent } as React.CSSProperties}>
    <SiteHeader page="Demos" base="../"><a className="site-section-link site-external-link" href="https://github.com/eddolo/fountainjs">Source ↗</a></SiteHeader>

    <section className="single-demo__hero">
      <div><p>{String(demo.index).padStart(2, '0')} · {demo.host.toUpperCase()}</p><h1>{demo.title}</h1><span>{demo.summary}</span></div>
      <aside><b>Integration boundary</b><p>{demo.boundary}</p><dl><div><dt>Host</dt><dd>{demo.host}</dd></div><div><dt>Surface</dt><dd>{demo.surface}</dd></div></dl></aside>
    </section>

    <section className="single-demo__runtime" id="live-demo">
      <div className="demo-role-guide" role="group" aria-label="How this demo maps to a product">
        <article><b>Content author</b><span>Uses the live editor and its authoring controls.</span></article>
        <article><b>Portable document</b><span>The data panel shows what an app stores, syncs, or sends—not the finished UI.</span></article>
        <article><b>Reader or product user</b><span>Sees the host’s read-only or interactive renderer, without author-only controls.</span></article>
      </div>
      <Runtime demo={demo} />
    </section>

    <section className="single-demo__details">
      <div className="demo-capabilities"><p>CAPABILITIES IN THIS PAGE</p>{demo.capabilities.map((capability, index) => <article key={capability}><b>0{index + 1}</b><span>{capability}</span></article>)}</div>
      <div className="host-recipe"><p>{demo.host.toUpperCase()} INTEGRATION RECIPE</p><pre tabIndex={0} role="region" aria-label={`${demo.host} integration code`}><code>{demo.code}</code></pre><span>This code documents the real boundary used by the live example. Product storage, authentication, and deployment remain host-owned. {starter && <a href={`../developers.html#starter-${starter}`}>Get the {demo.host} starter →</a>}</span></div>
    </section>

    <nav className="demo-pagination" aria-label="Other demos">
      <a href={`./${demoDefinitions[previous]!.slug}.html`}>← <span>Previous</span><b>{demoDefinitions[previous]!.title}</b></a><a href={`./${demoDefinitions[next]!.slug}.html`}><span>Next</span><b>{demoDefinitions[next]!.title}</b> →</a>
    </nav>
    <footer><span>FountainJS working demo · {demo.host}</span><span><a href="../demos.html">All demos</a> · <a href="../developers.html">How it works</a></span></footer>
  </main>;
}

export default DemoPage;
