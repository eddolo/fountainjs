import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor, Node } from 'fountainjs-editor';
import { exportChartSVG, selectedChart } from 'fountainjs-editor/charts';
import { FountainToolbarButton } from 'fountainjs-editor/react';

const numeric = ['axisMin', 'axisMax', 'axisInterval', 'targetValue'] as const;
const labels = ['categoryAxisTitle', 'valueAxisTitle', 'targetLabel'] as const;

function options(form: HTMLFormElement, chart: Node) {
  const values = new FormData(form);
  const attrs = { ...chart.attrs };
  for (const key of labels) {
    const value = String(values.get(key));
    // Preserve imported line endings when the user edits another field.
    if (value !== String(chart.attrs[key] ?? '').replace(/\r\n?/g, '\n')) attrs[key] = value;
  }
  for (const key of numeric) {
    const field = form.elements.namedItem(key) as HTMLInputElement;
    if (field.validity.badInput) throw Error('Enter a number or clear the field.');
    attrs[key] = field.value === '' ? null : field.valueAsNumber;
  }
  const { axisMin, axisMax, axisInterval } = attrs;
  if (typeof axisMin === 'number' && typeof axisMax === 'number' && axisMin >= axisMax)
    throw Error('Maximum must be greater than minimum.');
  if (typeof axisInterval === 'number' && axisInterval <= 0) throw Error('Tick interval must be positive.');
  if (attrs.targetValue == null && attrs.targetLabel) throw Error('Enter a target value or clear the target label.');
  return attrs;
}

export function ChartSettings({ editor, chart, focusEditor }: {
  editor: Editor; chart: Node | null; focusEditor: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<{ node: Node; doc: Node; path: number[] }>();
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const open = () => {
    const node = selectedChart(editor);
    if (!node || node.attrs.kind === 'pie') return;
    const { doc, selection } = editor.state;
    const start = selection.kind === 'node' ? selection.nodePath : selection.path;
    const path: number[] = [];
    let current = doc;
    for (const index of start) {
      current = current.child(index);
      path.push(index);
      if (current === node) break;
    }
    if (current === node) setDraft({ node, doc, path });
  };

  function refresh(form: HTMLFormElement) {
    if (!draft) return;
    try {
      const attrs = options(form, draft.node);
      const svg = exportChartSVG(draft.node.withAttrs(attrs), draft.doc);
      setPreview('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      setError('');
      return attrs;
    } catch (cause) {
      setPreview('');
      setError(cause instanceof Error ? cause.message : 'Check the chart values.');
    }
  }
  useLayoutEffect(() => {
    if (!draft || !dialog.current) return;
    dialog.current.showModal();
    refresh(dialog.current.querySelector('form')!);
  }, [draft]);

  const initial = (key: string) => String(draft?.node.attrs[key] ?? '');
  const clear = (keys: readonly string[]) => {
    const form = dialog.current!.querySelector('form')!;
    for (const key of keys) (form.elements.namedItem(key) as HTMLInputElement | HTMLTextAreaElement).value = '';
    refresh(form);
  };
  return <>
    <FountainToolbarButton label="Chart settings" aria-haspopup="dialog" disabled={!chart || chart.attrs.kind === 'pie' || !editor.editable}
      title="Axis labels, scale and target for bar, column and line charts" onAction={open} />
    {draft && createPortal(<dialog className="paragraph-spacing-dialog book-chart-dialog" aria-label="Chart settings"
      ref={dialog} onClose={() => { setDraft(undefined); focusEditor(); }}>
      <h2>Chart settings</h2>
      <form onInput={event => refresh(event.currentTarget)} onSubmit={event => {
        event.preventDefault();
        const attrs = refresh(event.currentTarget);
        if (!attrs) return;
        if (!editor.editable || editor.state.doc !== draft.doc) {
          setError('The manuscript changed. Cancel and reopen the chart settings.');
          return;
        }
        if (Object.keys(attrs).some(key => attrs[key] !== draft.node.attrs[key]) &&
          !editor.dispatch(editor.createTransaction().setNodeAttrs(draft.path, attrs))) {
          setError('The chart could not be updated.');
          return;
        }
        dialog.current?.close();
      }}>
        <div className="chart-settings-body">
          <div className="paragraph-spacing-fields">
            <label>Category axis<textarea name="categoryAxisTitle" rows={1} defaultValue={initial('categoryAxisTitle')} /></label>
            <label>Value axis<textarea name="valueAxisTitle" rows={1} defaultValue={initial('valueAxisTitle')} /></label>
            <label>Minimum<input name="axisMin" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisMin')} /></label>
            <label>Maximum<input name="axisMax" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisMax')} /></label>
            <label>Tick interval<input name="axisInterval" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisInterval')} /></label>
            <button type="button" onClick={() => clear(['axisMin', 'axisMax', 'axisInterval'])}>Use automatic scale</button>
            <label>Target value<input name="targetValue" type="number" step="any" placeholder="None" defaultValue={initial('targetValue')} /></label>
            <label>Target label<textarea name="targetLabel" rows={1} placeholder="Target" defaultValue={initial('targetLabel')} /></label>
            <button type="button" onClick={() => clear(['targetValue', 'targetLabel'])}>Remove target</button>
          </div>
          {preview && <img src={preview} alt="Chart preview" />}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" type="submit">Apply settings</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
