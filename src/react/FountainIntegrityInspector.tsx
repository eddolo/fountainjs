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
import { formatMessages, type FountainTranslate } from './messages';
import { visibleText } from './integrity-preview';
import { useFountainState } from './useFountain';

export interface FountainIntegrityInspectorProps {
  readonly editor: Editor | null;
  readonly className?: string;
  readonly lang?: string;
  readonly dir?: 'ltr' | 'rtl';
  readonly translate?: FountainTranslate;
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

function PreviewText({ label, report, t }: { label: string; report: TextIntegrityReport; t: ReturnType<typeof formatMessages> }) {
  const text = useMemo(() => visibleText(report), [report]);
  const points = report.codePoints;
  const codes = useMemo(() => points.map(point => point.codePoint).join(' '), [points]);
  const last = points.at(-1);
  return <div>
    <span>{label}</span>
    <pre dir="auto">{text}</pre>
    <details>
      <summary>{t('Unicode code points')}</summary>
      <pre dir="ltr">{codes || '∅'}</pre>
      {last && last.index + last.length < report.text.length && <p>{t('Showing the first {count} code points.', { count: points.length })}</p>}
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
  title: customTitle, lang, dir, translate,
  maximumListedFindings = 50,
}: FountainIntegrityInspectorProps) {
  const t = formatMessages(translate);
  const title = customTitle ?? t('Text integrity');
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
    if (!next) setMessage('Cleanup crosses a formatting boundary. Select a smaller range or change your cleanup choices.');
    else if (!next.changed) setMessage('No changes for this selection.');
    else setMessage(next.edits.length === 1 ? '{count} explicit change ready to review.' : '{count} explicit changes ready to review.');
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
  return <section className={['fountain-integrity', className].filter(Boolean).join(' ')} aria-label={title} lang={lang} dir={dir}>
    <header className="fountain-integrity__header">
      <div><span>{t('VERBATIM & UNICODE')}</span><h2>{title}</h2></div>
      <div className="fountain-integrity__display">
        <button ref={displayButton} type="button" aria-pressed={display.showInvisibles} onClick={() => setShowInvisibles(editor, !display.showInvisibles)}>
          {t(display.showInvisibles ? 'Hide invisibles' : 'Show invisibles')}
        </button>
        {editor.editable && <button type="button" aria-pressed={display.verbatimRequested} onClick={() => setVerbatimMode(editor, !display.verbatimRequested)}>
          {t(display.verbatimRequested ? 'Verbatim input: on' : 'Verbatim input: off')}
        </button>}
      </div>
    </header>

    {editor.editable && <p className="fountain-integrity__verbatim" data-active={display.verbatimActive || undefined}>
      {t(display.verbatimRequested
        ? display.verbatimActive ? 'Literal input is active in this code/verbatim block.' : 'Move the caret into a code or verbatim block to activate literal input.'
        : 'Verbatim input is off. Extensions may transform typed text.')}
    </p>}

    {!selected || !report
      ? <p className="fountain-integrity__empty">{t('Select continuous text in one paragraph to inspect Unicode and UTF-8.')}</p>
      : <>
        <div className="fountain-integrity__summary" aria-live="polite">
          <strong>{translate ? [
            t(report.invisibleCount === 1 ? '{count} invisible character found' : '{count} invisible characters found', { count: report.invisibleCount }),
            t(report.warningCount === 1 ? '{count} warning' : '{count} warnings', { count: report.warningCount }),
            ...(report.lineEndings.mixed ? [t('mixed line endings')] : []),
            ...(report.normalization.supported && !report.normalization.currentForms.includes('NFC') ? [t('text is not NFC-normalized')] : []),
          ].join('; ') + '.' : report.accessibleSummary}</strong>
          <span>UTF-8: <code dir="ltr">{report.utf8Hex || t('empty')}</code></span>
          <span>{t('Normalization')}: <code dir="ltr">{report.normalization.currentForms.join(', ') || t('none')}</code></span>
          <span>{t('Line endings')}: <bdi dir="ltr">LF {report.lineEndings.lf} · CRLF {report.lineEndings.crlf} · CR {report.lineEndings.cr}</bdi></span>
        </div>

        <div className="fountain-integrity__findings">
          <h3>{t('Invisible and integrity-sensitive characters')}</h3>
          {findings.length
            ? <ol>{findings.map((finding, index) => <li key={`${finding.index}-${finding.kind}-${index}`}>
              <code dir="ltr">{finding.marker}</code><span><b>{t(finding.name)}</b><small><bdi dir="ltr">{finding.codePoints.join(' + ')}</bdi> · {t('UTF-16 offset {offset}', { offset: finding.index })}</small></span>
            </li>)}</ol>
            : <p>{t('No invisible characters were found in this selection.')}</p>}
          {limited && <p>{t(warnings.length ? 'Warnings only' : 'Findings')} · {t('Showing up to {count}', { count: limit })}</p>}
        </div>

        {editor.editable && <fieldset className="fountain-integrity__cleanup">
          <legend>{t('Choose cleanup operations')}</legend>
          <p>{t('Preview changes before applying. Removing joiners can change words and emoji.')}</p>
          {available.map(([label]) => <label key={label}>
            <input type="checkbox" checked={!!choices[label]} onChange={event => updateChoice(label, event.currentTarget.checked)} /> {t(label)}
          </label>)}
          <button ref={previewButton} type="button" onClick={buildPreview}>{t('Preview cleanup')}</button>
        </fieldset>}

        {preview && <section ref={review} className="fountain-integrity__preview" aria-label={t('Cleanup preview')}>
          <PreviewText t={t} label={t('Before')} report={preview.before} />
          <PreviewText t={t} label={t('After')} report={preview.after} />
          <button type="button" disabled={!preview.changed} onClick={applyPreview}>{t('Apply reviewed cleanup')}</button>
        </section>}
      </>}
    {message && <p className="fountain-integrity__message" aria-live="polite">{t(message, { count: preview?.edits.length ?? 0 })}</p>}
  </section>;
}
