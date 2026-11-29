import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Editor } from '../core';
import {
  clearClipboardHistory,
  closeClipboardHistory,
  getClipboardHistoryState,
  pasteClipboardHistoryEntry,
  removeClipboardHistoryEntry,
} from '../extensions/clipboard-history';
import { useFountainState } from './useFountain';
import { toolbarMessages, type FountainToolbarTranslate } from './toolbar-messages';

export interface ClipboardHistoryMenuProps {
  editor: Editor | null;
  className?: string;
  translate?: FountainToolbarTranslate;
  lang?: string;
}

function preview(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 160 ? `${oneLine.slice(0, 159)}…` : oneLine;
}

/** Searchable React picker for the optional ClipboardHistoryExtension. */
export function ClipboardHistoryMenu({ editor, className, translate, lang }: ClipboardHistoryMenuProps) {
  useFountainState(editor);
  const search = useRef<HTMLInputElement>(null);
  const returnTarget = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');
  const history = editor ? getClipboardHistoryState(editor) : null;
  useEffect(() => {
    const input = search.current;
    if (!history?.open || !input) return;
    const active = input.ownerDocument.activeElement as HTMLElement | null;
    if (active !== input) returnTarget.current = active;
    setQuery('');
    input.focus();
  }, [history?.open]);

  if (!editor || !history?.open) return null;
  const t = toolbarMessages(translate);
  const normalized = query.trim().toLocaleLowerCase();
  const entries = normalized ? history.entries.filter((entry) => entry.text.toLocaleLowerCase().includes(normalized)) : history.entries;
  const status = entries.length
    ? t(normalized
      ? entries.length === 1 ? '{count} matching copy' : '{count} matching copies'
      : entries.length === 1 ? '{count} saved copy' : '{count} saved copies', { count: entries.length })
    : t(history.entries.length ? 'No matching copied text.' : 'Copy text in this editor to start a history.');
  const returnFocus = () => {
    const target = returnTarget.current;
    returnTarget.current = null;
    if (target?.isConnected) target.focus?.({ preventScroll: true });
  };
  const close = () => {
    closeClipboardHistory(editor);
    returnFocus();
  };
  const paste = (id: string) => {
    if (pasteClipboardHistoryEntry(editor, id)) returnFocus();
  };
  const refocusSearch = (changed: boolean) => {
    if (changed) search.current?.focus();
  };
  const keepFocus = (event: MouseEvent) => event.preventDefault();
  return (
    <section
      className={['fountain-clipboard-history', className].filter(Boolean).join(' ')}
      role="dialog"
      aria-modal="false"
      lang={lang}
      aria-label={t('Clipboard history')}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        } else if (event.key === 'Enter' && event.target === search.current && entries.length === 1) {
          event.preventDefault();
          paste(entries[0]!.id);
        }
      }}
    >
      <header>
        <div>
          <strong>{t('Clipboard history')}</strong>
          <small>{t('Copied in this editor · stored in memory')}</small>
        </div>
        <button type="button" aria-label={t('Close clipboard history')} onClick={close}>×</button>
      </header>
      <input
        ref={search}
        type="search"
        aria-label={t('Search clipboard history')}
        placeholder={t('Search copied text')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="fountain-clipboard-history__entries" role={entries.length ? 'list' : undefined}>
        {entries.map((entry) => <article key={entry.id} role="listitem" className="fountain-clipboard-history__entry">
          <details>
            <summary title={entry.text}>{preview(entry.text)}</summary>
            <pre>{entry.text}</pre>
          </details>
          <div className="fountain-clipboard-history__actions">
            <time dateTime={new Date(entry.copiedAt).toISOString()}>{new Date(entry.copiedAt).toLocaleTimeString(lang || undefined, { hour: '2-digit', minute: '2-digit' })}</time>
            <button type="button" aria-label={t('Paste {preview}', { preview: preview(entry.text) })} onMouseDown={keepFocus} onClick={() => paste(entry.id)}>{t('Paste')}</button>
            <button type="button" onMouseDown={keepFocus} onClick={() => refocusSearch(removeClipboardHistoryEntry(editor, entry.id))} aria-label={t('Remove {preview}', { preview: preview(entry.text) })}>{t('Remove')}</button>
          </div>
        </article>)}
      </div>
      <div className="fountain-clipboard-history__status">
        <span role="status">{status}</span>
        {history.entries.length > 0 && <button type="button" onClick={() => refocusSearch(clearClipboardHistory(editor))}>{t('Clear all')}</button>}
      </div>
    </section>
  );
}
