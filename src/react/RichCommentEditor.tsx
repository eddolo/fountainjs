import { useCallback, useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { CommentContent } from '../comments';
import { EditorState, Schema, isMarkActive, selectionAtPosition, toggleMark, type Node } from '../core';
import { em } from '../extensions/marks/em';
import { fontFamily } from '../extensions/marks/font-family';
import { fontSize } from '../extensions/marks/font-size';
import { highlight } from '../extensions/marks/highlight';
import { link } from '../extensions/marks/link';
import { strike } from '../extensions/marks/strike';
import { strong } from '../extensions/marks/strong';
import { subscript } from '../extensions/marks/subscript';
import { superscript } from '../extensions/marks/superscript';
import { textColor } from '../extensions/marks/text-color';
import { underline } from '../extensions/marks/underline';
import { doc } from '../extensions/nodes/doc';
import { hardBreak } from '../extensions/nodes/hard-break';
import { paragraph } from '../extensions/nodes/paragraph';
import { text } from '../extensions/nodes/text';
import { canRedo, canUndo, historyPlugin, redo, undo } from '../extensions/plugins/history';
import { FountainEditor, type FountainEditorHandle } from './FountainEditor';
import type { reviewMessages } from './review-messages';
import { useFountain, useFountainState } from './useFountain';

const schema = new Schema({
  nodes: { doc, paragraph, text, hard_break: hardBreak },
  marks: { strong, em, underline, strike, subscript, superscript, link, font_family: fontFamily, font_size: fontSize, text_color: textColor, highlight },
});

export function editableComment(content: CommentContent): Node | undefined {
  if (typeof content === 'string' || content.type !== 'doc') return;
  try { return schema.nodeFromJSON(content); }
  catch { return; }
}

export interface RichCommentDraft {
  state: EditorState;
  acknowledged: Node;
  saving: boolean;
}

export function createRichCommentDraft(content: Node | string): RichCommentDraft {
  const document = typeof content === 'string' ? schema.node('doc', {}, content.split(/\r\n?|\n/u)
    .map(line => schema.node('paragraph', {}, line ? [schema.text(line)] : []))) : content;
  // Place the caret inside an empty opening paragraph so formatting can apply before the first keystroke.
  const selection = document.child(0).childCount ? undefined : selectionAtPosition(document, 1);
  return { state: EditorState.create({ schema, doc: document, selection, plugins: [historyPlugin] }), acknowledged: document, saving: false };
}

const formatting = [['Bold', 'strong'], ['Italic', 'em'], ['Underline', 'underline']] as const;

export function dismissCommentOnEscape(event: KeyboardEvent, dismiss?: () => void) {
  if (!dismiss || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  dismiss();
}

export function RichCommentFields({ draft, label, placeholder, onError, t, actions }: {
  draft: RichCommentDraft;
  label: string;
  placeholder?: string;
  onError?: (error: unknown) => void;
  t: ReturnType<typeof reviewMessages>;
  actions: (nonEmpty: boolean) => ReactNode;
}) {
  const editor = useFountain({ schema: schema.spec, state: draft.state, onUpdate: state => { draft.state = state; } });
  const document = useFountainState(editor)!.doc;
  const view = useRef<FountainEditorHandle>(null);
  const errorHandler = useRef(onError);
  const reportError = useCallback((error: unknown) => errorHandler.current?.(error), []);
  useEffect(() => { errorHandler.current = onError; }, [onError]);
  useEffect(() => { view.current?.focus(); }, []);

  const withFocus = (command: () => unknown) => {
    command();
    view.current?.focus();
  };
  return <>
    <div className="fountain-comments__actions fountain-comments__formatting" role="group" aria-label={t('Comment formatting')} onMouseDown={event => event.preventDefault()}>
      {formatting.map(([label, mark]) => <button key={mark} type="button" aria-pressed={isMarkActive(editor, mark)}
        onClick={() => withFocus(() => toggleMark(editor, mark))}>{t(label)}</button>)}
      <button type="button" disabled={!canUndo(editor)} onClick={() => withFocus(() => undo(editor))}>{t('Undo')}</button>
      <button type="button" disabled={!canRedo(editor)} onClick={() => withFocus(() => redo(editor))}>{t('Redo')}</button>
    </div>
    <FountainEditor editor={editor} ref={view} ariaLabel={label} placeholder={placeholder} className="fountain-comments__rich-input" onError={reportError} />
    {actions(Boolean(document.textContent.trim()))}
  </>;
}

export function RichCommentEditor({ draft, pending, canSave, save, close, onError, t }: {
  draft: RichCommentDraft;
  pending: boolean;
  canSave: boolean;
  save: (document: Node) => Promise<unknown>;
  close: () => void;
  onError?: (error: unknown) => void;
  t: ReturnType<typeof reviewMessages>;
}) {
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || pending || draft.saving) return;
    const submitted = draft.state.doc;
    if (!submitted.textContent.trim()) return;
    if (submitted.eq(draft.acknowledged)) { close(); return; }
    draft.saving = true;
    try {
      await save(submitted);
      draft.acknowledged = submitted;
      if (draft.state.doc === submitted) close();
    } catch (error) { onError?.(error); }
    finally { draft.saving = false; }
  }

  return <form className="fountain-comments__rich-form" aria-label={t('Edit comment')} aria-live="off"
    onSubmit={submit} onKeyDown={event => dismissCommentOnEscape(event, close)}>
    <RichCommentFields draft={draft} label={t('Edit comment')} onError={onError} t={t} actions={nonEmpty =>
      <div className="fountain-comments__actions">
        <button type="submit" disabled={pending || !canSave || !nonEmpty}>{t('Save')}</button>
        <button type="button" onClick={close}>{t('Cancel')}</button>
      </div>} />
  </form>;
}
