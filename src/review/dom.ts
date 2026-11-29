import type { EditorView } from '../view';
import { getCommentsState } from '../comments';
import { getTrackedChangesState } from '../tracked-changes';
import { reviewMessages, type FountainReviewLocalization } from '../react/review-messages';

const commentSelector = '.fountain-comment-thread[data-fountain-comment-thread]';
const suggestionSelector = '.fountain-tracked-suggestion[data-fountain-suggestion-id]';
const markSelector = '.fountain-tracked-change[data-fountain-suggestion]';
const markerSelector = [commentSelector, suggestionSelector, markSelector].join(',');
const bindings = new WeakMap<EditorView, () => void>();

/** Localize the mounted view's review markers. Dispose to restore their original labels. */
export function localizeReviewMarkers(view: EditorView, locale: FountainReviewLocalization): () => void {
  bindings.get(view)?.();
  const t = reviewMessages(locale.translate);
  const attributes = new WeakMap<HTMLElement, Map<string, string | null>>();
  const textValues = new WeakMap<Text, string>();
  const set = (element: HTMLElement, name: string, value: string) => {
    const original = element.getAttribute(name);
    if (original === value) return;
    let saved = attributes.get(element);
    if (!saved) attributes.set(element, saved = new Map());
    if (!saved.has(name)) saved.set(name, original);
    element.setAttribute(name, value);
  };
  const unsubscribe = view.addDOMProjection(() => {
    const commentMarkers = view.dom.querySelectorAll<HTMLElement>(commentSelector);
    if (commentMarkers.length) {
      const threads = new Map(getCommentsState(view.editor)?.threads.map(thread => [thread.id, thread]));
      commentMarkers.forEach(element => {
        const thread = threads.get(element.dataset.fountainCommentThread ?? '');
        if (!thread) return;
        const point = element.matches('button.fountain-comment-thread--point');
        const text = point && element.firstChild?.nodeType === 3 ? element.firstChild as Text : undefined;
        const values = { author: thread.author.name };
        set(element, 'aria-label', t(point ? 'Open comment thread by {author}' : 'Comment thread by {author}', values));
        set(element, 'title', t('Comment by {author}', values));
        if (point && locale.lang) set(element, 'lang', locale.lang);
        if (point && locale.dir) set(element, 'dir', locale.dir);
        if (text) {
          if (!textValues.has(text)) textValues.set(text, text.data);
          text.data = t('Comment');
        }
      });
    }
    const suggestionMarkers = view.dom.querySelectorAll<HTMLElement>(suggestionSelector);
    const markMarkers = view.dom.querySelectorAll<HTMLElement>(markSelector);
    if (!suggestionMarkers.length && !markMarkers.length) return;
    const suggestions = new Map(getTrackedChangesState(view.editor)?.suggestions.map(suggestion => [suggestion.id, suggestion]));
    suggestionMarkers.forEach(element => {
      const suggestion = suggestions.get(element.dataset.fountainSuggestionId ?? '');
      if (!suggestion) return;
      set(element, 'aria-label', t(`${suggestion.type} suggestion by {author}`, { author: suggestion.user.name }));
    });
    markMarkers.forEach(element => {
      const present = (element.dataset.fountainSuggestion ?? '').split(' ').map(id => suggestions.get(id)).filter(value => value !== undefined);
      if (!present.length) return;
      const authors = [...new Set(present.map(suggestion => suggestion.user.name))].join(', ');
      const reason = [...new Set(present.flatMap(suggestion => suggestion.reason ? [suggestion.reason] : []))].join(' · ');
      const label = t(element.classList.contains('fountain-tracked-change--delete') ? 'Suggested deletion by {authors}'
        : element.classList.contains('fountain-tracked-change--insert') ? 'Suggested insertion by {authors}'
          : 'Suggested formatting change by {authors}', { authors });
      set(element, 'title', reason ? t('{label} — {reason}', { label, reason }) : label);
    });
  });
  const dispose = () => {
    if (bindings.get(view) !== dispose) return;
    bindings.delete(view);
    unsubscribe();
    // Restore only marker chrome, and let the view own observation of editable content.
    view.addDOMProjection(() => {
      view.dom.querySelectorAll<HTMLElement>(markerSelector).forEach(element => {
        attributes.get(element)?.forEach((value, name) => {
          if (value == null) element.removeAttribute(name);
          else element.setAttribute(name, value);
        });
        const text = element.firstChild;
        if (text?.nodeType === 3) {
          const original = textValues.get(text as Text);
          if (original !== undefined) (text as Text).data = original;
        }
      });
    })();
  };
  bindings.set(view, dispose);
  return dispose;
}
