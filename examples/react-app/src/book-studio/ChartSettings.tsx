import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AnySelection, Editor, Node } from 'fountainjs-editor';
import { CHART_ANNOTATION_LIMIT, exportChartSVG, selectedChart, type ChartAnnotation } from 'fountainjs-editor/charts';
import { FountainToolbarButton } from 'fountainjs-editor/react';

const numeric = ['axisMin', 'axisMax', 'axisInterval', 'targetValue'] as const;
const labels = ['categoryAxisTitle', 'valueAxisTitle', 'targetLabel'] as const;

type Reference = { key: number; kind: ChartAnnotation['kind']; initial?: ChartAnnotation };

function chartTitle(chart: Node) {
  return chart.content[0]?.type.name === 'paragraph' ? chart.child(0) : undefined;
}

function richTitle(title?: Node) {
  return title && (title.childCount > 1 || title.content.some(child => !child.isText) || /[\r\n]/.test(title.textContent));
}

function titledChart(chart: Node, form: HTMLFormElement) {
  const title = chartTitle(chart);
  const value = (form.elements.namedItem('chartTitle') as HTMLInputElement).value;
  if (richTitle(title) || value === (title?.textContent ?? '')) return chart;
  if (!value.trim() && value) throw Error('Enter a chart title or clear the field.');
  const rest = title ? chart.content.slice(1) : chart.content;
  if (!value) return chart.copy(rest);
  const schema = chart.type.schema;
  const text = title?.content[0]?.withText(value) ?? schema.text(value);
  return chart.copy([title ? title.copy([text]) : schema.node('paragraph', {}, [text]), ...rest]);
}

function options(form: HTMLFormElement, chart: Node, references: Reference[]) {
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
  const annotations = references.map(({ key, kind, initial }, index): ChartAnnotation => {
    const input = String(values.get('label-' + key));
    const label = initial && input === initial.label.replace(/\r\n?/g, '\n') ? initial.label : input;
    const number = (name: string) => (form.elements.namedItem(name + key) as HTMLInputElement).valueAsNumber;
    const start = number('start-');
    if (kind === 'line') {
      if (!Number.isFinite(start)) throw Error('Enter a value for reference line ' + (index + 1) + '.');
      return { kind, value: start, label };
    }
    const end = number('end-');
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
      throw Error('Shaded range ' + (index + 1) + ' needs an upper value greater than its lower value.');
    return { kind, from: start, to: end, label };
  });
  if (annotations.some(({ label }) => label.length > 120)) throw Error('Use up to 120 characters per label.');
  const previous = (chart.attrs.annotations ?? []) as readonly ChartAnnotation[];
  if (previous.length !== annotations.length || annotations.some((item, index) => {
    const old = previous[index];
    return old.label !== item.label || (item.kind === 'line' ? old.kind !== 'line' || old.value !== item.value
      : old.kind !== 'band' || old.from !== item.from || old.to !== item.to);
  })) attrs.annotations = annotations;
  return attrs;
}

export function ChartSettings({ editor, chart, focusEditor }: {
  editor: Editor; chart: Node | null; focusEditor: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const restore = useRef<{ doc: Node; selection: AnySelection } | undefined>(undefined);
  const [draft, setDraft] = useState<{ node: Node; doc: Node; path: number[] }>();
  const [references, setReferences] = useState<Reference[]>([]);
  const nextKey = useRef(0);
  const focusKey = useRef<number | undefined>(undefined);
  const add = (kind: Reference['kind']) => {
    const key = nextKey.current++;
    focusKey.current = key;
    setReferences(items => [...items, { key, kind }]);
  };
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const open = () => {
    const node = selectedChart(editor);
    if (!node) return;
    const { doc, selection } = editor.state;
    const start = selection.kind === 'node' ? selection.nodePath : selection.path;
    const path: number[] = [];
    let current = doc;
    for (const index of start) {
      current = current.child(index);
      path.push(index);
      if (current === node) break;
    }
    if (current !== node) return;
    const initial = (node.attrs.annotations ?? []) as readonly ChartAnnotation[];
    nextKey.current = initial.length;
    setReferences(initial.map((item, key) => ({ key, kind: item.kind, initial: item })));
    restore.current = { doc, selection };
    setDraft({ node, doc, path });
  };

  function refresh(form: HTMLFormElement) {
    if (!draft) return;
    try {
      const titled = titledChart(draft.node, form);
      const result = titled.attrs.kind === 'pie' ? titled : titled.withAttrs(options(form, titled, references));
      const svg = exportChartSVG(result, draft.doc);
      setPreview('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      setError('');
      return result;
    } catch (cause) {
      setPreview('');
      setError(cause instanceof Error ? cause.message : 'Check the chart values.');
    }
  }
  useLayoutEffect(() => {
    if (!draft || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    if (focusKey.current !== undefined) {
      dialog.current.querySelector<HTMLTextAreaElement>('[name="label-' + focusKey.current + '"]')?.focus();
      focusKey.current = undefined;
    }
    refresh(dialog.current.querySelector('form')!);
  }, [draft, references]);

  const title = draft && chartTitle(draft.node);
  const initial = (key: string) => String(draft?.node.attrs[key] ?? '');
  const clear = (keys: readonly string[]) => {
    const form = dialog.current!.querySelector('form')!;
    for (const key of keys) (form.elements.namedItem(key) as HTMLInputElement | HTMLTextAreaElement).value = '';
    refresh(form);
  };
  return <>
    <FountainToolbarButton label="Chart settings" aria-haspopup="dialog" disabled={!chart || !editor.editable}
      title="Chart title, axis labels, scale and reference lines" onAction={open} />
    {draft && createPortal(<dialog className="paragraph-spacing-dialog book-chart-dialog" aria-label="Chart settings"
      ref={dialog} onClose={() => {
        const saved = restore.current;
        restore.current = undefined;
        if (saved?.doc === editor.state.doc && !saved.selection.eq(editor.state.selection)) {
          editor.dispatch(editor.createTransaction().setSelection(saved.selection).setMeta('addToHistory', false));
        }
        setDraft(undefined);
        focusEditor();
      }}>
      <h2>Chart settings</h2>
      <form onInput={event => refresh(event.currentTarget)} onSubmit={event => {
        event.preventDefault();
        const result = refresh(event.currentTarget);
        if (!result) return;
        if (!editor.editable || editor.state.doc !== draft.doc) {
          setError('The manuscript changed. Cancel and reopen the chart settings.');
          return;
        }
        if (!result.eq(draft.node)) {
          const transaction = editor.createTransaction().setSelection(restore.current!.selection).replaceNode(draft.path, [result]);
          if (!editor.dispatch(transaction)) {
            setError('The chart could not be updated.');
            return;
          }
          restore.current = { doc: transaction.doc, selection: transaction.selection };
        }
        dialog.current?.close();
      }}>
        <div className="chart-settings-body">
          <div className="paragraph-spacing-fields">
            <label className="chart-title-field">Chart title
              <input name="chartTitle" defaultValue={title?.textContent} readOnly={!!richTitle(title)} placeholder="Optional" />
              {richTitle(title) && <small>Edit this formatted title directly above the chart table.</small>}
            </label>
            {draft.node.attrs.kind !== 'pie' && <>
              <label>Category axis<textarea name="categoryAxisTitle" rows={1} defaultValue={initial('categoryAxisTitle')} /></label>
              <label>Value axis<textarea name="valueAxisTitle" rows={1} defaultValue={initial('valueAxisTitle')} /></label>
              <label>Minimum<input name="axisMin" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisMin')} /></label>
              <label>Maximum<input name="axisMax" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisMax')} /></label>
              <label>Tick interval<input name="axisInterval" type="number" step="any" placeholder="Automatic" defaultValue={initial('axisInterval')} /></label>
              <button type="button" onClick={() => clear(['axisMin', 'axisMax', 'axisInterval'])}>Use automatic scale</button>
              <label>Target value<input name="targetValue" type="number" step="any" placeholder="None" defaultValue={initial('targetValue')} /></label>
              <label>Target label<textarea name="targetLabel" rows={1} placeholder="Target" defaultValue={initial('targetLabel')} /></label>
              <button type="button" onClick={() => clear(['targetValue', 'targetLabel'])}>Remove target</button>
              {references.map(({ key, kind, initial }, index) =>
                <fieldset key={key}>
                  <legend>{kind === 'line' ? 'Reference line' : 'Shaded range'} {index + 1}</legend>
                  <label>Label<textarea name={'label-' + key} rows={1} maxLength={120} defaultValue={initial?.label} /></label>
                  <label>{kind === 'line' ? 'Value' : 'Lower value'}
                    <input name={'start-' + key} type="number" step="any" required
                      defaultValue={initial?.kind === 'line' ? initial.value : initial?.from} /></label>
                  {kind === 'band' && <label>Upper value<input name={'end-' + key} type="number" step="any"
                    required defaultValue={initial?.kind === 'band' ? initial.to : undefined} /></label>}
                  <button type="button" aria-label={'Remove annotation ' + (index + 1)} onClick={() => {
                    const remaining = references.filter(row => row.key !== key);
                    focusKey.current = remaining[Math.min(index, remaining.length - 1)]?.key;
                    if (!remaining.length) dialog.current?.querySelector<HTMLButtonElement>('.chart-add-line')?.focus();
                    setReferences(remaining);
                  }}>Remove</button>
                </fieldset>)}
              <button type="button" className="chart-add-line" disabled={references.length >= CHART_ANNOTATION_LIMIT}
                onClick={() => add('line')}>Add reference line</button>
              <button type="button" disabled={references.length >= CHART_ANNOTATION_LIMIT}
                onClick={() => add('band')}>Add shaded range</button>
            </>}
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
