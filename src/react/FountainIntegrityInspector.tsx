import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '../core';
import {
  applySelectionSanitization,
  inspectSelectionIntegrity,
  previewSelectionSanitization,
  scanInvisibleCharacters,
  type TextIntegrityReport,
  type SelectionSanitizationPreview,
  type TextSanitizationPolicy,
} from '../integrity';
import {
  getIntegrityDisplayState,
  setShowInvisibles,
  setVerbatimMode,
} from '../integrity/dom';
import { visibleText } from './integrity-preview';
import { useFountainState } from './useFountain';

export interface FountainIntegrityInspectorProps {
  readonly editor: Editor | null;
  readonly className?: string;
  readonly title?: string;
  readonly maximumListedFindings?: number;
}

// Filter on the original string rather than the capped list of findings.
const operations: readonly [string, TextSanitizationPolicy, string?][] = [
  ['Remove zero-width spaces (U+200B)', { zeroWidthSpace: 'remove' }, '\u200b'],
  ['Remove byte order marks (U+FEFF)', { byteOrderMark: 'remove' }, '\ufeff'],
  ['Remove zero-width joiners (U+200D)', { zeroWidthJoiner: 'remove' }, '\u200d'],
  ['Remove zero-width non-joiners (U+200C)', { zeroWidthNonJoiner: 'remove' }, '\u200c'],
  ['Remove word joiners (U+2060)', { wordJoiner: 'remove' }, '\u2060'],
  ['Remove combining grapheme joiners (U+034F)', { combiningGraphemeJoiner: 'remove' }, '\u034f'],
  ['Remove Mongolian vowel separators (U+180E)', { mongolianVowelSeparator: 'remove' }, '\u180e'],
  ['Remove bidi controls', { bidiControls: 'remove' }],
  ['Replace NBSP with space', { noBreakSpace: 'space' }, '\u00a0'],
  ['Remove soft hyphens', { softHyphen: 'remove' }, '\u00ad'],
  ['Remove controls and replace invalid surrogates', { controls: 'remove', unpairedSurrogate: 'replacement-character' }],
  ['Normalize to NFC', { normalization: 'NFC' }],
];

function PreviewText({ label, report }: { label: string; report: TextIntegrityReport }) {
  const text = useMemo(() => visibleText(report), [report]);
  const points = report.codePoints;
  const codes = useMemo(() => points.map(point => point.codePoint).join(' '), [points]);
  const last = points.at(-1);
  return <div>
    <span>{label}</span>
    <pre dir="auto">{text}</pre>
    <details>
      <summary>Unicode code points</summary>
      <pre dir="ltr">{codes || '∅'}</pre>
      {last && last.index + last.length < report.text.length && <p>Showing the first {points.length} code points.</p>}
    </details>
  </div>;
}

/**
 * Optional reference UI for the integrity APIs. Hosts may copy, restyle, or
 * replace this component; the inspection and sanitization logic is headless.
 */
export function FountainIntegrityInspector({
  editor,
  className,
  title = 'Text integrity',
  maximumListedFindings = 50,
}: FountainIntegrityInspectorProps) {
  const state = useFountainState(editor);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<SelectionSanitizationPreview | null>(null);
  const review = useRef<HTMLElement>(null);
  const displayButton = useRef<HTMLButtonElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preview) review.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [preview]);
  const [message, setMessage] = useState('');
  // Identical passages can have different cleanup requirements.
  const target = editor?.editable ? editor : null;
  const [owner, setOwner] = useState({ target, state });
  if (owner.target !== target || owner.state?.doc !== state?.doc
    || (state && !owner.state?.selection.eq(state.selection))) {
    setOwner({ target, state });
    setChoices({});
    setPreview(null);
    setMessage('');
  }
  const report = useMemo(() => editor && state ? inspectSelectionIntegrity(editor) : null, [editor, state]);
  const limit = Math.max(1, Math.floor(maximumListedFindings) || 1);
  const limited = report && report.invisibleCharacters.length > limit;
  const warnings = useMemo(() => limited && report
    ? scanInvisibleCharacters(report.text, { warningsOnly: true, maxFindings: limit }) : [], [limited, report, limit]);
  const display = editor ? getIntegrityDisplayState(editor) : undefined;

  if (!editor || !state || !display) return null;
  const selected = !state.selection.isCollapsed;
  const available = operations.filter(([, , char]) => !char || report?.text.includes(char));
  const updateChoice = (key: string, checked: boolean) => {
    setChoices((current) => ({ ...current, [key]: checked }));
    setPreview(null);
    setMessage('');
  };
  const buildPreview = () => {
    const policy: TextSanitizationPolicy = { mongolianVowelSeparator: 'preserve' };
    for (const [label, action] of available) if (choices[label]) Object.assign(policy, action);
    const next = previewSelectionSanitization(editor, policy);
    setPreview(next);
    setMessage(next ? (next.changed ? `${next.edits.length} explicit change${next.edits.length === 1 ? '' : 's'} ready to review.` : 'No changes for this selection.') : 'Cleanup crosses a formatting boundary. Select a smaller range or change your cleanup choices.');
  };
  const applyPreview = () => {
    if (!preview) return;
    const applied = applySelectionSanitization(editor, preview);
    setOwner({ target, state: editor.state });
    setChoices({});
    setMessage(applied ? 'Reviewed cleanup applied.' : 'Cleanup skipped. The selection or text changed. Preview again.');
    setPreview(null);
    (editor.state.selection.isCollapsed ? displayButton : previewButton).current?.focus();
  };

  const findings = warnings.length ? warnings : report?.invisibleCharacters.slice(0, limit) ?? [];
  return <section className={['fountain-integrity', className].filter(Boolean).join(' ')} aria-label={title}>
    <header className="fountain-integrity__header">
      <div><span>VERBATIM &amp; UNICODE</span><h2>{title}</h2></div>
      <div className="fountain-integrity__display">
        <button ref={displayButton} type="button" aria-pressed={display.showInvisibles} onClick={() => setShowInvisibles(editor, !display.showInvisibles)}>
          {display.showInvisibles ? 'Hide invisibles' : 'Show invisibles'}
        </button>
        {editor.editable && <button type="button" aria-pressed={display.verbatimRequested} onClick={() => setVerbatimMode(editor, !display.verbatimRequested)}>
          Verbatim input: {display.verbatimRequested ? 'on' : 'off'}
        </button>}
      </div>
    </header>

    {editor.editable && <p className="fountain-integrity__verbatim" data-active={display.verbatimActive || undefined}>
      {display.verbatimRequested
        ? display.verbatimActive ? 'Literal input is active in this code/verbatim block.' : 'Move the caret into a code or verbatim block to activate literal input.'
        : 'Verbatim input is off. Extensions may transform typed text.'}
    </p>}

    {!selected || !report
      ? <p className="fountain-integrity__empty">Select continuous text in one paragraph to inspect Unicode and UTF-8.</p>
      : <>
        <div className="fountain-integrity__summary" aria-live="polite">
          <strong>{report.accessibleSummary}</strong>
          <span>UTF-8: <code>{report.utf8Hex || 'empty'}</code></span>
          <span>Normalization: <code>{report.normalization.currentForms.join(', ') || 'none'}</code></span>
          <span>Line endings: LF {report.lineEndings.lf} · CRLF {report.lineEndings.crlf} · CR {report.lineEndings.cr}</span>
        </div>

        <div className="fountain-integrity__findings">
          <h3>Invisible and integrity-sensitive characters</h3>
          {findings.length
            ? <ol>{findings.map((finding, index) => <li key={`${finding.index}-${finding.kind}-${index}`}>
              <code>{finding.marker}</code><span><b>{finding.name}</b><small>{finding.codePoints.join(' + ')} · UTF-16 offset {finding.index}</small></span>
            </li>)}</ol>
            : <p>No invisible characters were found in this selection.</p>}
          {limited && <p>{warnings.length ? 'Warnings only' : 'Findings'} · Showing up to {limit}</p>}
        </div>

        {editor.editable && <fieldset className="fountain-integrity__cleanup">
          <legend>Choose cleanup operations</legend>
          <p>Preview changes before applying. Removing joiners can change words and emoji.</p>
          {available.map(([label]) => <label key={label}>
            <input type="checkbox" checked={!!choices[label]} onChange={event => updateChoice(label, event.currentTarget.checked)} /> {label}
          </label>)}
          <button ref={previewButton} type="button" onClick={buildPreview}>Preview cleanup</button>
        </fieldset>}

        {preview && <section ref={review} className="fountain-integrity__preview" aria-label="Cleanup preview">
          <PreviewText label="Before" report={preview.before} />
          <PreviewText label="After" report={preview.after} />
          <button type="button" disabled={!preview.changed} onClick={applyPreview}>Apply reviewed cleanup</button>
        </section>}
      </>}
    {message && <p className="fountain-integrity__message" aria-live="polite">{message}</p>}
  </section>;
}
