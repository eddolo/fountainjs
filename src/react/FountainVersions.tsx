import { FormEvent, useState, useSyncExternalStore } from 'react';
import type { NodeJSON } from '../core';
import {
  type DocumentVersionSummary,
  type VersionChange,
  type VersionComparisonEndpoint,
  type VersionController,
  type VersionControllerSnapshot,
} from '../versions';
import { reviewMessages, type FountainReviewLocalization } from './review-messages';
import type { ReviewMessage } from '../locales/he/review';

const EMPTY_SNAPSHOT: VersionControllerSnapshot = Object.freeze({
  status: 'idle',
  versions: Object.freeze([]),
  dirty: false,
  autoSaveEnabled: false,
});
const noopSubscribe = () => () => {};

export interface FountainVersionsProps extends FountainReviewLocalization {
  controller: VersionController | null;
  className?: string;
  title?: string;
  formatDate?: (date: Date, version: DocumentVersionSummary) => string;
  onError?: (error: unknown) => void;
}

function fullNodeText(node: NodeJSON | undefined): string {
  if (!node) return '';
  return [node.text ?? '', ...(node.content ?? []).map(fullNodeText)].join('');
}

function fullValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function changeValues(change: VersionChange): { before: string; after: string } {
  if (change.kind === 'node-inserted' || change.kind === 'node-deleted' || change.kind === 'node-replaced') {
    return {
      before: fullNodeText(change.beforeNode) || fullValue(change.beforeNode),
      after: fullNodeText(change.afterNode) || fullValue(change.afterNode),
    };
  }
  if (change.kind === 'marks-changed') {
    return { before: fullValue(change.beforeMarks), after: fullValue(change.afterMarks) };
  }
  if (change.kind === 'attributes-changed') {
    return { before: fullValue(change.beforeAttributes), after: fullValue(change.afterAttributes) };
  }
  return { before: change.beforeText ?? '', after: change.afterText ?? '' };
}

const changeLabels: Readonly<Record<VersionChange['kind'], ReviewMessage>> = Object.freeze({
  'node-inserted': 'Block inserted',
  'node-deleted': 'Block deleted',
  'node-replaced': 'Block replaced',
  'text-inserted': 'Text inserted',
  'text-deleted': 'Text deleted',
  'text-replaced': 'Text replaced',
  'marks-changed': 'Formatting changed',
  'attributes-changed': 'Attributes changed',
});

export function FountainVersions({
  controller,
  className,
  title,
  formatDate,
  translate,
  lang,
  dir,
  onError,
}: FountainVersionsProps) {
  const snapshot = useSyncExternalStore(
    controller?.subscribe ?? noopSubscribe,
    controller?.getSnapshot ?? (() => EMPTY_SNAPSHOT),
    controller?.getSnapshot ?? (() => EMPTY_SNAPSHOT),
  );
  const [name, setName] = useState('');
  const [pending, setPending] = useState<string>();
  const [restoreCandidate, setRestoreCandidate] = useState<string>();
  const [removeCandidate, setRemoveCandidate] = useState<string>();
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  if (!controller) return null;

  const t = reviewMessages(translate);
  const panelLabel = title ?? t('Version history');
  const revisionLabel = (revision: number) => t('Version {revision}', { revision });
  const versionName = (version: DocumentVersionSummary) => version.name ?? revisionLabel(version.revision);
  const endpointLabel = ({ label, generatedLabel }: VersionComparisonEndpoint) => generatedLabel === 'current'
    ? t('Current document') : generatedLabel === undefined ? label : revisionLabel(generatedLabel);
  const effectiveFromId = snapshot.versions.some((version) => version.id === fromId)
    ? fromId
    : snapshot.versions[0]?.id ?? '';
  const effectiveToId = snapshot.versions.some((version) => version.id === toId) ? toId : '';
  const busy = snapshot.status !== 'idle' && snapshot.status !== 'error';
  const run = async (key: string, operation: () => Promise<unknown>) => {
    setPending(key);
    try { await operation(); }
    catch (error) { onError?.(error); }
    finally { setPending(undefined); }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    await run('save', async () => {
      await controller.save({ ...(name.trim() ? { name: name.trim() } : {}) });
      setName('');
    });
  };
  const compare = (from = effectiveFromId, to = effectiveToId) =>
    run('compare', () => controller.compare(from, to || undefined));
  const compareToCurrent = (versionId: string) => {
    setFromId(versionId);
    setToId('');
    return compare(versionId, '');
  };

  return <section
    className={['fountain-versions', className].filter(Boolean).join(' ')}
    aria-label={panelLabel}
    lang={lang}
    dir={dir}
    aria-busy={busy}
  >
    <header className="fountain-versions__header">
      <div>
        <h2>{panelLabel}</h2>
        <p aria-live="polite">{t('{count} loaded · {dirty} · {status}', {
          count: snapshot.versions.length, dirty: t(snapshot.dirty ? 'Unsaved changes' : 'Current version saved'),
          status: t(snapshot.status),
        })}</p>
      </div>
      {controller.autoSaveAvailable ? <label className="fountain-versions__autosave">
        <input
          type="checkbox"
          checked={snapshot.autoSaveEnabled}
          onChange={(event) => controller.setAutoSave(event.currentTarget.checked)}
        />
        {t('Automatic versions')}
      </label> : null}
    </header>

    {snapshot.error ? <p className="fountain-versions__error" role="alert">{snapshot.error.message}</p> : null}

    <form className="fountain-versions__save" onSubmit={(event) => void save(event)}>
      <label>
        <span>{t('Version name (optional)')}</span>
        <input dir="auto" value={name} maxLength={300} onChange={(event) => setName(event.currentTarget.value)} placeholder={t('For example, Client review draft')} />
      </label>
      <button type="submit" disabled={Boolean(pending) || !controller.can('save')}>{t('Save current version')}</button>
    </form>

    {snapshot.versions.length ? <fieldset className="fountain-versions__compare">
      <legend>{t('Compare any two states')}</legend>
      <label>{t('From')}
        <select value={effectiveFromId} onChange={(event) => setFromId(event.currentTarget.value)}>
          {snapshot.versions.map((version) => <option key={version.id} value={version.id}>{versionName(version)}</option>)}
        </select>
      </label>
      <label>{t('To')}
        <select value={effectiveToId} onChange={(event) => setToId(event.currentTarget.value)}>
          <option value="">{t('Current document')}</option>
          <optgroup label={t('Saved versions')}>
            {snapshot.versions.map((version) => <option key={version.id} value={version.id}>{versionName(version)}</option>)}
          </optgroup>
        </select>
      </label>
      <button type="button" disabled={Boolean(pending)} onClick={() => void compare()}>{t('Compare')}</button>
    </fieldset> : null}

    <div className="fountain-versions__list" aria-live="polite">
      {!snapshot.versions.length && snapshot.status !== 'loading'
        ? <p className="fountain-versions__empty">{t('No saved versions yet. Name the current document state and save it here.')}</p>
        : null}
      {snapshot.versions.map((version) => {
        const label = versionName(version);
        const confirmingRestore = restoreCandidate === version.id;
        const confirmingRemove = removeCandidate === version.id;
        return <article className="fountain-version-card" key={version.id} data-version-id={version.id}>
          <header>
            <div>
              <h3 dir="auto" title={label}>{label}</h3>
              <p>{t('{kind} · Revision {revision}', { kind: t(version.kind), revision: version.revision })}</p>
            </div>
            <time dateTime={version.createdAt}>{formatDate
              ? formatDate(new Date(version.createdAt), version)
              : new Date(version.createdAt).toLocaleString(lang || undefined)}</time>
          </header>
          {version.createdBy ? <p className="fountain-version-card__author">{t('Saved by {author}', { author: version.createdBy.name })}</p> : null}
          {version.restoredFromVersionId ? <p>{t('Restored from {id}', { id: version.restoredFromVersionId })}</p> : null}
          <footer>
            <button type="button" disabled={Boolean(pending)} onClick={() => void run(`preview-${version.id}`, () => controller.preview(version.id))}>{t('Preview')}</button>
            <button type="button" disabled={Boolean(pending)} onClick={() => void compareToCurrent(version.id)}>{t('Compare to current')}</button>
            {controller.can('restore', version) ? <button
              type="button"
              className={confirmingRestore ? 'is-warning' : undefined}
              disabled={Boolean(pending)}
              onClick={() => {
                if (!confirmingRestore) { setRestoreCandidate(version.id); setRemoveCandidate(undefined); return; }
                setRestoreCandidate(undefined);
                void run(`restore-${version.id}`, () => controller.restore(version.id));
              }}
            >{t(confirmingRestore ? 'Confirm restore' : 'Restore')}</button> : null}
            {controller.can('remove', version) ? <button
              type="button"
              className={confirmingRemove ? 'is-danger' : undefined}
              disabled={Boolean(pending)}
              onClick={() => {
                if (!confirmingRemove) { setRemoveCandidate(version.id); setRestoreCandidate(undefined); return; }
                setRemoveCandidate(undefined);
                void run(`remove-${version.id}`, () => controller.remove(version.id));
              }}
            >{t(confirmingRemove ? 'Confirm delete' : 'Delete')}</button> : null}
          </footer>
        </article>;
      })}
    </div>

    {snapshot.nextCursor ? <button className="fountain-versions__more" type="button" disabled={Boolean(pending)} onClick={() => void run('more', () => controller.loadMore())}>{t('Load older versions')}</button> : null}

    {snapshot.preview ? <section className="fountain-version-preview" aria-label={t('Preview of {version}', { version: versionName(snapshot.preview) })}>
      <header>
        <h3>{t('Preview: {version}', { version: versionName(snapshot.preview) })}</h3>
        <button type="button" onClick={() => controller.closePreview()}>{t('Close preview')}</button>
      </header>
      <pre dir="ltr">{JSON.stringify(snapshot.preview.content, null, 2)}</pre>
    </section> : null}

    {snapshot.comparison ? <section className="fountain-version-comparison" aria-label={t('Version comparison')}>
      <header>
        <div>
          <h3>{t('{from} → {to}', {
            from: endpointLabel(snapshot.comparison.from), to: endpointLabel(snapshot.comparison.to),
          })}</h3>
          <p>{snapshot.comparison.identical ? t('These states are identical.') : t('{count} exact changes', { count: snapshot.comparison.changes.length })}</p>
        </div>
        <button type="button" onClick={() => controller.clearComparison()}>{t('Close comparison')}</button>
      </header>
      <div className="fountain-version-comparison__counts">
        <span>{t('{count} inserted', { count: snapshot.comparison.counts.inserted })}</span>
        <span>{t('{count} deleted', { count: snapshot.comparison.counts.deleted })}</span>
        <span>{t('{count} replaced', { count: snapshot.comparison.counts.replaced })}</span>
        <span>{t('{count} formatting', { count: snapshot.comparison.counts.formatting })}</span>
        <span>{t('{count} attributes', { count: snapshot.comparison.counts.attributes })}</span>
      </div>
      <ol>
        {snapshot.comparison.changes.map((change) => {
          const values = changeValues(change);
          return <li key={change.id}>
            <strong>{t(changeLabels[change.kind])}</strong>
            <span>{change.nodeType}</span>
            {values.before ? <div><b>{t('Before')}</b><pre dir="auto">{values.before}</pre></div> : null}
            {values.after ? <div><b>{t('After')}</b><pre dir="auto">{values.after}</pre></div> : null}
          </li>;
        })}
      </ol>
    </section> : null}
  </section>;
}
