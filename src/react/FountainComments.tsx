import { createElement, Fragment, FormEvent, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import type { Editor, NodeJSON } from '../core';
import {
  addComment,
  canComment,
  createCommentThread,
  getCommentsState,
  hoverCommentThreads,
  reattachCommentThread,
  removeComment,
  removeCommentThread,
  selectCommentThread,
  setCommentThreadArchived,
  setCommentThreadResolved,
  toggleCommentReaction,
  updateComment,
  type CommentAction,
  type CommentContent,
  type CommentMessage,
  type CommentThread,
  type CommentThreadType,
} from '../comments';
import { groupCommentRuns, nativeCommentHref } from '../comments/native-review';
import { fontFamilyCSS, normalizeFontFamily, normalizeFontSize, normalizeTextStyleColor } from '../text-style/values';
import { createRichCommentDraft, dismissCommentOnEscape, editableComment, RichCommentEditor, RichCommentFields, type RichCommentDraft } from './RichCommentEditor';
import { useFountainState } from './useFountain';
import { reviewMessages, type FountainReviewLocalization } from './review-messages';
import type { ReviewMessage } from '../locales/he/review';

export interface FountainCommentsProps extends FountainReviewLocalization {
  editor: Editor | null;
  className?: string;
  title?: string;
  showArchived?: boolean;
  showTimestamp?: (comment: CommentMessage) => boolean;
  reactions?: readonly string[];
  onError?: (error: unknown) => void;
}

function contentText(content: CommentContent): string {
  if (typeof content === 'string') return content;
  const collect = (node: NodeJSON): string => node.type === 'hard_break' ? '\n' : node.text ?? (node.content ?? []).map(collect).join('');
  return (content.content ?? [content]).map(collect).join('\n') || JSON.stringify(content);
}

const commentTags = new Map([
  ['strong', 'strong'], ['em', 'em'], ['underline', 'u'], ['strike', 's'],
  ['subscript', 'sub'], ['superscript', 'sup'],
]);

/** Render regular review text or supported inline marks without mounting an editor. */
export function FountainCommentContent({ content }: { content: CommentContent }) {
  function inline(node: NodeJSON): ReactNode {
    if (node.type === 'hard_break') return <br />;
    let result: ReactNode = node.text ?? '';
    const style: CSSProperties = {};
    for (const mark of node.marks ?? []) {
      const tag = commentTags.get(mark.type);
      if (tag) result = createElement(tag, null, result);
      if (mark.type === 'font_family' && normalizeFontFamily(mark.attrs?.family)) style.fontFamily = fontFamilyCSS(mark.attrs?.family);
      if (mark.type === 'font_size') style.fontSize = normalizeFontSize(mark.attrs?.size) ?? style.fontSize;
      if (mark.type === 'text_color') style.color = normalizeTextStyleColor(mark.attrs?.color) ?? style.color;
      if (mark.type === 'highlight') {
        const color = normalizeTextStyleColor(mark.attrs?.color);
        if (color) result = <mark style={{ backgroundColor: color, color: 'inherit' }}>{result}</mark>;
      }
    }
    return Object.values(style).some(Boolean) ? <span style={style}>{result}</span> : result;
  }
  const paragraphs = typeof content !== 'string' ? content.content : undefined;
  if (paragraphs?.length && paragraphs.every(block => block.type === 'paragraph'
    && (block.content ?? []).every(node => node.type === 'text' || node.type === 'hard_break'))) {
    return <>{paragraphs.map((block, index) => <p key={index} dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
      {groupCommentRuns(block.content ?? [], node => node.type === 'text'
        ? nativeCommentHref(node.marks?.find(mark => mark.type === 'link')?.attrs?.href) : undefined).map(({ href, runs }, offset) => {
        const markup = runs.map((node, position) => <Fragment key={position}>{inline(node)}</Fragment>);
        return href ? <a key={offset} href={href} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>{markup}</a>
          : <Fragment key={offset}>{markup}</Fragment>;
      })}
    </p>)}</>;
  }
  return <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{contentText(content)}</p>;
}

function anchorLabel(thread: CommentThread, t: ReturnType<typeof reviewMessages>): string {
  if (thread.anchor.status === 'orphaned') return t('Anchor removed — select content to reattach');
  if (thread.anchor.type === 'document') return t('Whole document');
  if (thread.anchor.type === 'block') return thread.anchor.quote || thread.anchor.nodeType || t('Block');
  return thread.anchor.quote || t('Cursor position');
}

function commentRunner(onError?: FountainCommentsProps['onError']) {
  return async (operation: () => Promise<unknown>) => {
    try { await operation(); }
    catch (error) { onError?.(error); }
  };
}

function actionButton(label: string, onClick: () => void) {
  return <button type="button" onClick={onClick}>{label}</button>;
}

type CommentDraft = string | RichCommentDraft;

function captureDraft(draft: CommentDraft | undefined) {
  if (typeof draft === 'string') {
    const content = draft.trim();
    return content ? { content, matches: (current: CommentDraft | undefined) => current === draft } : undefined;
  }
  const document = draft?.state.doc;
  if (!draft || !document?.textContent.trim()) return;
  return { content: document.toJSON(), matches: (current: CommentDraft | undefined) => current === draft && draft.state.doc === document };
}

function CommentComposer({ draft, fieldLabel, placeholder, submitLabel, pending, inputRef, id, className, change, submit, cancel, children, onError, t }: {
  draft: CommentDraft;
  fieldLabel: string;
  placeholder: string;
  submitLabel: string;
  pending: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  id?: string;
  className: string;
  change: (value: CommentDraft) => void;
  submit: (form: HTMLFormElement) => void;
  cancel?: () => void;
  children?: ReactNode;
  onError?: (error: unknown) => void;
  t: ReturnType<typeof reviewMessages>;
}) {
  const actions = (nonEmpty: boolean) => <div className="fountain-comments__actions">
    <button type="submit" disabled={pending || !nonEmpty}>{submitLabel}</button>
    {typeof draft === 'string' && actionButton(t('Format text'), () => change(createRichCommentDraft(draft)))}
    {cancel && actionButton(t('Cancel'), cancel)}
  </div>;
  return <form id={id} className={className} aria-label={fieldLabel} aria-live="off"
    onSubmit={event => { event.preventDefault(); submit(event.currentTarget); }} onKeyDown={event => dismissCommentOnEscape(event, cancel)}>
    {children}
    {typeof draft === 'string' ? <>
      <label>
        <span>{fieldLabel}</span>
        <textarea dir="auto" ref={inputRef} value={draft} onChange={event => change(event.currentTarget.value)} placeholder={placeholder} />
      </label>
      {actions(Boolean(draft.trim()))}
    </> : <RichCommentFields draft={draft} label={fieldLabel} placeholder={placeholder} onError={onError} t={t} actions={actions} />}
  </form>;
}

function CommentBody({
  editor,
  thread,
  comment,
  reactions,
  onError,
  draft,
  changeDraft,
  pending,
  showTimestamp,
  t,
  lang,
}: {
  editor: Editor;
  thread: CommentThread;
  comment: CommentMessage;
  reactions: readonly string[];
  onError?: (error: unknown) => void;
  draft?: CommentDraft;
  changeDraft: (value?: CommentDraft, previous?: CommentDraft) => void;
  pending: boolean;
  showTimestamp: boolean;
  t: ReturnType<typeof reviewMessages>;
  lang?: string;
}) {
  const content = contentText(comment.content);
  const timestamp = comment.updatedAt ?? comment.createdAt;
  const rich = typeof comment.content !== 'string';
  const canEdit = canComment(editor, 'edit-comment', thread.id, comment.id);
  const editable = useMemo(() => canEdit ? editableComment(comment.content) : undefined, [canEdit, comment.content]);
  const richDraft = typeof draft === 'object' ? draft : undefined;
  const plainDraft = typeof draft === 'string' ? draft : undefined;
  const editing = draft !== undefined;
  const editButton = useRef<HTMLButtonElement>(null);
  const editInput = useRef<HTMLTextAreaElement>(null);
  const wasEditing = useRef(false);
  const editingPlain = plainDraft !== undefined;
  const closeDraft = () => changeDraft();
  useEffect(() => {
    if (editingPlain) editInput.current?.focus();
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing, editingPlain]);
  const message = plainDraft?.trim();
  const run = commentRunner(onError);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || !message) return;
    await run(async () => {
      if (!rich || plainDraft !== content) await updateComment(editor, thread.id, comment.id, message);
      changeDraft(undefined, plainDraft);
    });
  };
  return <article className="fountain-comment" data-comment-id={comment.id}>
    <header>
      <strong dir="auto">{comment.author.name}</strong>
      {showTimestamp && <time dateTime={timestamp}>{new Date(timestamp).toLocaleString(lang || undefined)}</time>}
    </header>
    {richDraft
      ? <RichCommentEditor draft={richDraft} pending={pending} canSave={canEdit} t={t} onError={onError}
        save={document => updateComment(editor, thread.id, comment.id, document.toJSON())}
        close={() => changeDraft(undefined, richDraft)} />
      : plainDraft !== undefined
      ? <form aria-label={t(rich ? 'Edit comment as plain text' : 'Edit comment')} aria-live="off"
        onSubmit={save} onKeyDown={event => dismissCommentOnEscape(event, closeDraft)}>
        <label>
          <span>{t(rich ? 'Edit comment as plain text' : 'Edit comment')}</span>
          <textarea ref={editInput} dir="auto" value={plainDraft} onChange={(event) => changeDraft(event.currentTarget.value)} />
        </label>
        <div className="fountain-comments__actions">
          <button type="submit" disabled={pending || !message}>{t('Save')}</button>
          {actionButton(t('Cancel'), closeDraft)}
        </div>
      </form>
      : <FountainCommentContent content={comment.content} />}
    <div className="fountain-comments__actions">
      {reactions.map((emoji) => {
        const count = comment.reactions.find((value) => value.emoji === emoji)?.userIds.length;
        return <button
          key={emoji}
          type="button"
          className={count ? 'has-reactions' : undefined}
          disabled={!canComment(editor, 'react', thread.id, comment.id)}
          aria-label={t('React {emoji} to comment by {author}', { emoji, author: comment.author.name })}
          onClick={() => void run(() => toggleCommentReaction(editor, thread.id, comment.id, emoji))}
        >{emoji}{count ? ` ${count}` : ''}</button>;
      })}
      {!editing && canEdit
        ? <button type="button" ref={editButton} onClick={() => {
          changeDraft(editable ? createRichCommentDraft(editable) : content);
        }}>{t(rich && !editable ? 'Edit as plain text' : 'Edit')}</button>
        : null}
      {canComment(editor, 'delete-comment', thread.id, comment.id)
        ? actionButton(t('Delete'), () => void run(async () => {
          await removeComment(editor, thread.id, comment.id);
          changeDraft();
        }))
        : null}
    </div>
  </article>;
}

export function FountainComments({
  editor,
  className,
  title,
  translate,
  lang,
  dir,
  showArchived = false,
  showTimestamp,
  reactions = ['👍', '✅'],
  onError,
}: FountainCommentsProps) {
  useFountainState(editor);
  const [composer, setComposer] = useState<{ open: boolean; target: CommentThreadType; draft: CommentDraft; restoreFocus?: boolean }>({
    open: false, target: 'inline', draft: '',
  });
  const { open: creating, target, draft, restoreFocus } = composer;
  const [posting, setPosting] = useState(false);
  const postingRequest = useRef(false);
  const postingReplies = useRef(new Set<string>());
  const updateComposer = (change: Partial<typeof composer>) => setComposer(current => ({ ...current, ...change }));
  const draftInput = useRef<HTMLTextAreaElement>(null);
  const composerButton = useRef<HTMLButtonElement>(null);
  const composerId = useId();
  useEffect(() => {
    if (creating) draftInput.current?.focus();
    else if (restoreFocus) composerButton.current?.focus();
  }, [creating, restoreFocus]);
  const [drafts, setDrafts] = useState(() => new Map<string, CommentDraft>());
  const state = editor ? getCommentsState(editor) : undefined;
  const threads = useMemo(
    () => (state?.threads ?? []).filter((thread) => showArchived || !thread.archived),
    [showArchived, state?.threads],
  );
  if (!editor || !state) return null;

  const t = reviewMessages(translate);
  const label = title ?? t('Comments');
  const run = commentRunner(onError);
  const dismissComposer = () => {
    updateComposer({ open: false });
    composerButton.current?.focus();
  };
  const changeDraft = (key: string, value?: CommentDraft, previous?: CommentDraft) => {
    setDrafts(current => {
      if (previous !== undefined && current.get(key) !== previous) return current;
      const next = new Map(current);
      if (value === undefined) next.delete(key);
      else next.set(key, value);
      return next;
    });
  };
  const submitThread = async (form: HTMLFormElement) => {
    if (postingRequest.current) return;
    const submission = captureDraft(draft);
    if (!submission) return;
    const active = form.ownerDocument.activeElement;
    // Disabling the focused submit button would drop focus while the provider responds.
    if (form.contains(active) && active?.matches('button[type="submit"]'))
      form.querySelector<HTMLElement>('textarea, [contenteditable="true"]')?.focus();
    postingRequest.current = true;
    setPosting(true);
    try {
      await run(async () => {
        const thread = await createCommentThread(editor, { content: submission.content, type: target });
        selectCommentThread(editor, thread.id, false);
        const restoreFocus = form.contains(form.ownerDocument.activeElement);
        setComposer(current => current === composer && submission.matches(current.draft)
          ? { open: false, target, draft: '', restoreFocus } : current);
      });
    } finally {
      postingRequest.current = false;
      setPosting(false);
    }
  };
  const submitReply = async (thread: CommentThread) => {
    const id = thread.id;
    if (postingReplies.current.has(id)) return;
    const submission = captureDraft(drafts.get(id));
    if (!submission) return;
    postingReplies.current.add(id);
    try {
      await run(async () => {
        await addComment(editor, id, { content: submission.content });
        setDrafts(current => {
          if (!submission.matches(current.get(id))) return current;
          const next = new Map(current);
          next.delete(id);
          return next;
        });
      });
    } finally { postingReplies.current.delete(id); }
  };

  return <aside
    className={className ? `fountain-comments ${className}` : 'fountain-comments'}
    aria-label={label}
    lang={lang}
    dir={dir}
  >
    <header className="fountain-comments__header">
      <div>
        <h2>{label}</h2>
        <span>{t(threads.length === 1 ? '{count} thread · {status}' : '{count} threads · {status}',
          { count: threads.length, status: t(state.status) })}</span>
      </div>
      <button
        ref={composerButton}
        type="button"
        disabled={!canComment(editor, 'create-thread')}
        aria-expanded={creating}
        aria-controls={creating ? composerId : undefined}
        onClick={() => creating ? dismissComposer() : updateComposer({ open: true })}
      >{t('New comment')}</button>
    </header>
    {state.error ? <p className="fountain-comments__error" role="alert">{state.error.message}</p> : null}
    {creating ? <CommentComposer id={composerId} className="fountain-comments__composer" draft={draft} inputRef={draftInput}
      fieldLabel={t('New comment')} placeholder={t('Add context or feedback…')} submitLabel={t(posting ? 'Posting…' : 'Create thread')}
      pending={posting} change={value => updateComposer({ draft: value })} submit={submitThread}
      cancel={dismissComposer} onError={onError} t={t}>
      <label>
        <span>{t('Comment target')}</span>
        <select value={target} onChange={(event) => updateComposer({ target: event.currentTarget.value as CommentThreadType })}>
          <option value="inline">{t('Current text or cursor')}</option>
          <option value="block">{t('Current block')}</option>
          <option value="document">{t('Whole document')}</option>
        </select>
      </label>
    </CommentComposer> : null}
    <div className="fountain-comments__list" aria-live="polite">
      {!threads.length ? <p className="fountain-comments__empty">{t('Select text, a block, or the whole document to start a discussion.')}</p> : null}
      {threads.map((thread) => {
        const selected = state.selectedThreadId === thread.id;
        const pending = state.pendingThreadIds.includes(thread.id);
        const anchor = anchorLabel(thread, t);
        const action = <Args extends unknown[]>(
          permission: CommentAction,
          label: ReviewMessage,
          operation: (editor: Editor, threadId: string, ...args: Args) => Promise<unknown>,
          ...args: Args
        ) => canComment(editor, permission, thread.id)
          ? actionButton(t(label), () => void run(() => operation(editor, thread.id, ...args)))
          : null;
        return <section
          key={thread.id}
          className={`fountain-comment-thread-card${selected ? ' is-selected' : ''}${thread.resolved ? ' is-resolved' : ''}${thread.anchor.status === 'orphaned' ? ' is-orphaned' : ''}`}
          aria-label={t('Thread by {author}', { author: thread.author.name })}
          data-thread-id={thread.id}
          onPointerEnter={() => hoverCommentThreads(editor, [thread.id])}
          onPointerLeave={() => hoverCommentThreads(editor, [])}
        >
          <button className="fountain-comment-thread-card__anchor" type="button" aria-pressed={selected} title={anchor} onClick={() => selectCommentThread(editor, thread.id)}>
            <span>{t(thread.anchor.type)}</span>
            <b dir="auto">{anchor}</b>
          </button>
          <div className="fountain-comment-thread-card__meta">
            <span>{t(thread.resolved ? 'Resolved' : thread.archived ? 'Archived' : 'Open')}</span>
            {pending ? <span role="status">{t('Saving…')}</span> : null}
          </div>
          {thread.comments.map((comment) => {
            // IDs exclude spaces, so a reply key cannot overlap a comment edit.
            const key = `${thread.id} ${comment.id}`;
            return <CommentBody
              key={comment.id}
              editor={editor}
              thread={thread}
              comment={comment}
              reactions={reactions}
              onError={onError}
              draft={drafts.get(key)}
              changeDraft={(value, previous) => changeDraft(key, value, previous)}
              pending={pending}
              showTimestamp={showTimestamp?.(comment) ?? true}
              t={t}
              lang={lang}
            />;
          })}
          {selected && canComment(editor, 'reply', thread.id) ? <CommentComposer className="fountain-comments__reply" draft={drafts.get(thread.id) ?? ''}
            fieldLabel={t('Reply to thread by {author}', { author: thread.author.name })} placeholder={t('Reply…')} submitLabel={t('Reply')}
            pending={pending} change={value => changeDraft(thread.id, value)} submit={() => void submitReply(thread)} onError={onError} t={t} /> : null}
          <footer className="fountain-comments__actions">
            {thread.anchor.status === 'orphaned' && action('reattach-thread', 'Reattach to selection', reattachCommentThread)}
            {action('resolve-thread', thread.resolved ? 'Reopen' : 'Resolve', setCommentThreadResolved, !thread.resolved)}
            {action('archive-thread', thread.archived ? 'Restore' : 'Archive', setCommentThreadArchived, !thread.archived)}
            {action('delete-thread', 'Delete thread', removeCommentThread)}
          </footer>
        </section>;
      })}
    </div>
  </aside>;
}
