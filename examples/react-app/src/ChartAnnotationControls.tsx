import { useRef, useState } from 'react';
import type { Editor, Node } from 'fountainjs-editor/core';
import { CHART_ANNOTATION_LIMIT, setChartAnnotations, type ChartAnnotation } from 'fountainjs-editor/charts';

interface DraftAnnotation {
  key: number;
  kind: ChartAnnotation['kind'];
  label: string;
  start: string;
  end: string;
}

function AnnotationForm({ editor, settings }: { editor: Editor; settings: readonly ChartAnnotation[] }) {
  const [draft, setDraft] = useState<DraftAnnotation[]>(() => settings.map((item, key) => ({ key, kind: item.kind,
    label: item.label, start: String(item.kind === 'line' ? item.value : item.from), end: item.kind === 'band' ? String(item.to) : '',
  })));
  const [feedback, setFeedback] = useState('');
  const focusRow = useRef<number | undefined>(undefined);
  const update = (key: number, changes: Partial<DraftAnnotation>) => {
    setDraft(items => items.map(item => item.key === key ? { ...item, ...changes } : item));
    setFeedback('');
  };
  const add = (kind: DraftAnnotation['kind']) => {
    const key = (draft.at(-1)?.key ?? -1) + 1;
    focusRow.current = key;
    setDraft(items => [...items, { key, kind, label: '', start: '', end: '' }]);
    setFeedback('');
  };

  return <form onSubmit={event => {
    event.preventDefault();
    const settings = draft.map((item): ChartAnnotation => item.kind === 'line'
      ? { kind: 'line', label: item.label, value: Number(item.start) }
      : { kind: 'band', label: item.label, from: Number(item.start), to: Number(item.end) });
    const invalid = settings.findIndex(item => item.kind === 'band' && item.from >= item.to);
    if (invalid >= 0) {
      setFeedback(`Range ${invalid + 1} needs an upper value greater than its lower value.`);
      (event.currentTarget.elements.namedItem(`upper-${draft[invalid]!.key}`) as HTMLInputElement)?.focus();
      return;
    }
    const summary = event.currentTarget.parentElement?.querySelector('summary');
    if (setChartAnnotations(editor, settings)) summary?.focus();
    else setFeedback('Annotations are unchanged.');
  }}>
    {draft.map((item, index) => <fieldset key={item.key}>
      <legend>{item.kind === 'line' ? 'Reference line' : 'Shaded range'} {index + 1}</legend>
      <label>Label <input value={item.label} maxLength={120} ref={element => {
        if (element && focusRow.current === item.key) { focusRow.current = undefined; element.focus(); }
      }} onChange={event => update(item.key, { label: event.target.value })} /></label>
      <label>{item.kind === 'line' ? 'Value' : 'Lower value'} <input type="number" step="any" required value={item.start}
        onChange={event => update(item.key, { start: event.target.value })} /></label>
      {item.kind === 'band' && <label>Upper value <input name={`upper-${item.key}`} type="number" step="any" required value={item.end}
        onChange={event => update(item.key, { end: event.target.value })} /></label>}
      <button type="button" onClick={event => {
        event.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
        setDraft(items => items.filter(row => row.key !== item.key));
        setFeedback('');
      }}>Remove annotation {index + 1}</button>
    </fieldset>)}
    <div className="chart-annotation-actions">
      <button type="button" disabled={draft.length >= CHART_ANNOTATION_LIMIT} onClick={() => add('line')}>Add reference line</button>
      <button type="button" disabled={draft.length >= CHART_ANNOTATION_LIMIT} onClick={() => add('band')}>Add shaded range</button>
      <button type="submit">Apply annotations</button>
    </div>
    <output aria-live="polite">{feedback}</output>
  </form>;
}

export function ChartAnnotationControls({ editor, chart }: { editor: Editor; chart: Node }) {
  const settings = (chart.attrs.annotations ?? []) as readonly ChartAnnotation[];
  const position = [];
  let node = editor.state.doc;
  for (const index of editor.state.selection.path) {
    position.push(index);
    node = node.child(index);
    if (node === chart) break;
  }
  return <details className="chart-axis-titles chart-annotations">
    <summary>Reference lines and ranges</summary>
    <AnnotationForm key={JSON.stringify([position, settings])} editor={editor} settings={settings} />
  </details>;
}
