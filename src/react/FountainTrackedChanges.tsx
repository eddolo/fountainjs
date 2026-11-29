import { useMemo, useState } from 'react';
import type { Editor } from '../core';
import {
  acceptAllTrackedSuggestions,
  acceptTrackedSuggestion,
  getTrackedChangesState,
  hoverTrackedSuggestions,
  rejectAllTrackedSuggestions,
  rejectTrackedSuggestion,
  selectTrackedSuggestion,
  toggleTrackedChanges,
  type TrackedSuggestion,
  type TrackedSuggestionType,
} from '../tracked-changes';
import { useFountainState } from './useFountain';
import { nativeRevisionDateMissing } from '../tracked-changes/native-text';
import { reviewMessages, type FountainReviewLocalization } from './review-messages';
import type { ReviewMessage } from '../locales/he/review';

export interface FountainTrackedChangesProps extends FountainReviewLocalization {
  editor: Editor | null;
  className?: string;
  title?: string;
  onCreateComment?: (suggestion: TrackedSuggestion) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

const typeLabels: Readonly<Record<TrackedSuggestionType, ReviewMessage>> = Object.freeze({
  insert: 'Insertion',
  delete: 'Deletion',
  replace: 'Replacement',
  markChange: 'Formatting',
  attributeChange: 'Attributes',
  structure: 'Structure',
});

function nodeSummary(value: unknown, t: ReturnType<typeof reviewMessages>): string {
  if (!value || typeof value !== 'object') return '';
  const node = value as Record<string, unknown>;
  if (node.type === 'hard_break') return t('Line break');
  const text = typeof node.text === 'string' ? node.text : '';
  const children = Array.isArray(node.content) ? node.content.map(child => nodeSummary(child, t)).filter(Boolean).join('\n') : '';
  if (text || children) return [text, children].filter(Boolean).join('\n');
  const attrs = node.attrs && typeof node.attrs === 'object' ? node.attrs as Record<string, unknown> : undefined;
  if (node.type === 'image') {
    const description = [attrs?.alt, attrs?.title, attrs?.src].find((item): item is string => typeof item === 'string' && item.length > 0);
    return description ? t('[image: {description}]', { description }) : t('[image]');
  }
  return typeof node.type === 'string' ? `[${node.type}]` : '';
}

function nodeSetSummary(label: string, nodes: readonly unknown[] | undefined, t: ReturnType<typeof reviewMessages>): string {
  if (!nodes?.length) return '';
  const content = nodes.map(node => nodeSummary(node, t)).filter(Boolean).join('\n')
    || t(nodes.length === 1 ? '{count} document block' : '{count} document blocks', { count: nodes.length });
  return t('{label}: {content}', { label, content });
}

function fullSummary(suggestion: TrackedSuggestion, t: ReturnType<typeof reviewMessages>): string {
  if (suggestion.paragraphBoundary) {
    const split = suggestion.paragraphBoundary === 'split';
    const boundaries = suggestion.paragraphBoundaryCount
      ? t(split ? '{count} paragraph splits' : '{count} paragraph joins', { count: suggestion.paragraphBoundaryCount })
      : t(split ? 'Paragraph split' : 'Paragraph join');
    const text = split ? suggestion.fullText : suggestion.replacedText;
    return [boundaries, text && t('{label}: {content}', { label: t(split ? 'Added' : 'Removed'), content: text })]
      .filter(Boolean).join('\n');
  }
  if (suggestion.type === 'insert') return suggestion.fullText || t('Inserted content');
  if (suggestion.type === 'delete') return suggestion.replacedText || t('Deleted content');
  if (suggestion.type === 'replace') return t('{before} → {after}', {
    before: suggestion.replacedText || t('Previous content'), after: suggestion.fullText || t('Replacement content'),
  });
  if (suggestion.type === 'markChange') return suggestion.fullText || t('Text formatting changed');
  if (suggestion.type === 'attributeChange') {
    const change = suggestion.attributeChanges?.at(-1);
    return change ? t('{before} → {after}', {
      before: JSON.stringify(change.before), after: JSON.stringify(change.after),
    }) : t('Node attributes changed');
  }
  return [
    suggestion.text && t('{label}: {content}', { label: t('Added'), content: suggestion.text }),
    suggestion.replacedText && t('{label}: {content}', { label: t('Removed'), content: suggestion.replacedText }),
    nodeSetSummary(t('Added'), suggestion.insertedNodes, t),
    nodeSetSummary(t('Removed'), suggestion.deletedNodes, t),
  ].filter(Boolean).join('\n') || t('Document structure changed');
}

export function FountainTrackedChanges({
  editor,
  className,
  title,
  translate,
  lang,
  dir,
  onCreateComment,
  onError,
}: FountainTrackedChangesProps) {
  useFountainState(editor);
  const [type, setType] = useState<TrackedSuggestionType | 'all'>('all');
  const [author, setAuthor] = useState('all');
  const [pending, setPending] = useState<string>();
  const state = editor ? getTrackedChangesState(editor) : undefined;
  const authors = useMemo(() => {
    const unique = new Map((state?.suggestions ?? []).map((suggestion) => [suggestion.user.id, suggestion.user]));
    return [...unique.values()].sort((left, right) => left.name.localeCompare(right.name, lang || undefined));
  }, [state, lang]);
  const suggestions = useMemo(() => (state?.suggestions ?? []).filter((suggestion) => (
    (type === 'all' || suggestion.type === type) && (author === 'all' || suggestion.user.id === author)
  )), [state, type, author]);

  if (!editor || !state) return null;
  const t = reviewMessages(translate);
  const label = title ?? t('Review changes');
  const run = async (id: string, operation: () => boolean | void | Promise<boolean | void>) => {
    setPending(id);
    try { await operation(); }
    catch (error) { onError?.(error); }
    finally { setPending(undefined); }
  };
  const batchFilter = {
    ...(type === 'all' ? {} : { type }),
    ...(author === 'all' ? {} : { userId: author }),
  };

  return <section className={['fountain-tracked-changes-panel', className].filter(Boolean).join(' ')} aria-label={label} lang={lang} dir={dir}>
    <header className="fountain-tracked-changes-panel__header">
      <div>
        <h2>{label}</h2>
        <p aria-live="polite">{t(state.suggestions.length === 1 ? '{count} open suggestion' : '{count} open suggestions', { count: state.suggestions.length })}</p>
      </div>
      <label className="fountain-tracked-changes-panel__toggle">
        <input type="checkbox" checked={state.enabled} onChange={(event) => toggleTrackedChanges(editor, event.currentTarget.checked)} />
        {t('Track my edits')}
      </label>
    </header>

    <div className="fountain-tracked-changes-panel__filters">
      <label>{t('Change type')}
        <select value={type} onChange={(event) => setType(event.currentTarget.value as TrackedSuggestionType | 'all')}>
          <option value="all">{t('All types')}</option>
          {Object.entries(typeLabels).map(([value, source]) => <option key={value} value={value}>{t(source)}</option>)}
        </select>
      </label>
      <label>{t('Author')}
        <select value={author} onChange={(event) => setAuthor(event.currentTarget.value)}>
          <option value="all">{t('All authors')}</option>
          {authors.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
        </select>
      </label>
    </div>

    {suggestions.length > 0
      ? <div className="fountain-tracked-changes-panel__batch">
        <button type="button" disabled={Boolean(pending)} onClick={() => void run('all-accept', () => acceptAllTrackedSuggestions(editor, batchFilter))}>{t('Accept shown')}</button>
        <button type="button" disabled={Boolean(pending)} onClick={() => void run('all-reject', () => rejectAllTrackedSuggestions(editor, batchFilter))}>{t('Reject shown')}</button>
      </div>
      : null}

    <div className="fountain-tracked-changes-panel__list" role={suggestions.length ? 'list' : undefined}>
      {!suggestions.length && <p className="fountain-tracked-changes-panel__empty">{t(state.suggestions.length ? 'No suggestions match these filters.' : 'No changes to review.')}</p>}
      {suggestions.map((suggestion) => {
        const selected = state.selectedSuggestionId === suggestion.id;
        const summary = fullSummary(suggestion, t);
        const changeType = t(typeLabels[suggestion.type]);
        return <div
          key={suggestion.id}
          role="listitem"
          className={['fountain-tracked-change-card', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
          data-suggestion-id={suggestion.id}
          onMouseEnter={() => hoverTrackedSuggestions(editor, [suggestion.id])}
          onMouseLeave={() => hoverTrackedSuggestions(editor, [])}
        >
          <button
            type="button"
            className="fountain-tracked-change-card__focus"
            aria-pressed={selected}
            title={t('Show {type} by {author} in the document', { type: changeType.toLocaleLowerCase(lang || undefined), author: suggestion.user.name })}
            onClick={() => selectTrackedSuggestion(editor, selected ? undefined : suggestion.id)}
          >
            <span className={`fountain-tracked-change-card__type is-${suggestion.type}`}>{changeType}</span>
            <span className="fountain-tracked-change-card__author" title={suggestion.user.name} dir="auto">{suggestion.user.name}</span>
            {(!nativeRevisionDateMissing(suggestion.user) || suggestion.updatedAt !== suggestion.createdAt)
              && <time dateTime={suggestion.updatedAt}>{new Date(suggestion.updatedAt).toLocaleString(lang || undefined)}</time>}
          </button>
          <p className="fountain-tracked-change-card__summary" dir="auto" title={summary}>{summary}</p>
          {suggestion.reason && <p className="fountain-tracked-change-card__reason"><strong>{t('Reason:')}</strong> <bdi>{suggestion.reason}</bdi></p>}
          {suggestion.commentThreadId && <p className="fountain-tracked-change-card__linked">{t('Linked discussion: {id}', { id: suggestion.commentThreadId })}</p>}
          <footer>
            <button type="button" disabled={Boolean(pending)} onClick={() => void run(suggestion.id, () => acceptTrackedSuggestion(editor, suggestion.id))}>{t('Accept')}</button>
            <button type="button" disabled={Boolean(pending)} onClick={() => void run(suggestion.id, () => rejectTrackedSuggestion(editor, suggestion.id))}>{t('Reject')}</button>
            {onCreateComment && <button type="button" disabled={Boolean(pending)} onClick={() => void run(suggestion.id, () => onCreateComment(suggestion))}>{t('Discuss')}</button>}
          </footer>
        </div>;
      })}
    </div>
  </section>;
}
