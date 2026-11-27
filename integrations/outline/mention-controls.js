import { Selection } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { COLLABORATION_REMOTE_META } from '../../src/extensions/collaboration-core';
import { insertInlineAtom } from '../../src/extensions/inline-atom';
import { findSuggestionMatch } from '../../src/extensions/suggestion';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';
import { createOutlineSuggestionSearch } from './suggestion-search';

const triggers = ['@', '＠'].map(char => ({ char, allowSpaces: true, allowedPrefixes: null }));
const queryCharacters = /^[\p{L}/\p{M}\d.\-–_][\p{L}/\p{M}\d.\-–_\s]*$/u;
const triggerPrefix = /[\s(+\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u;

function typedMention(state) {
  const match = findSuggestionMatch(state, triggers);
  if (!match || match.query.length > 200 || (match.query && !queryCharacters.test(match.query))) return;
  const { path, from } = match.range;
  const parent = getNodeAtPath(state.doc, path.slice(0, -1));
  if (!['paragraph', 'heading'].includes(parent.type.name)) return;
  const index = path.at(-1);
  const previous = from ? parent.child(index).text.slice(0, from) : parent.content[index - 1];
  if (!previous || previous.type?.name === 'hard_break'
    || triggerPrefix.test(typeof previous === 'string' ? previous : previous.text ?? '')) return match;
}

export function createOutlineMentionControls(owner, editor, fragment, focusEditor, { actorId, createId, search }) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Mention';
  toggle.setAttribute('aria-expanded', 'false');
  const panel = owner.createElement('div');
  panel.className = 'fountain-outline-formatting fountain-outline-mentions';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Insert mention');
  panel.hidden = true;
  const cancel = owner.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const message = owner.createElement('output');
  message.setAttribute('aria-live', 'polite');
  const window = owner.defaultView;
  let bookmark, typed, textbox, frame, inserting = false;
  const suggestions = createOutlineSuggestionSearch(owner, search, insert, {
    inputLabel: 'Find a mention', listLabel: 'Outline mentions', noResults: 'No matching mentions.',
    errorMessage: 'Could not search Outline for mentions.', onUpdate: positionPopup,
  });
  panel.append(suggestions.element, cancel, message);

  function available() {
    const { doc, selection } = editor.state;
    return editor.editable && selection.kind === 'text' && selection.isCollapsed && selection.path.length > 1
      && ['paragraph', 'heading'].includes(getNodeAtPath(doc, selection.path.slice(0, -1)).type.name);
  }

  function open() {
    const { doc, selection } = editor.state;
    if (!available()) return;
    close(false);
    bookmark = captureOutlineCaret(fragment, doc, selection);
    if (!bookmark) return;
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    suggestions.input.focus();
  }

  function close(restoreFocus = true) {
    bookmark = undefined;
    typed = undefined;
    window?.cancelAnimationFrame(frame);
    suggestions.reset();
    suggestions.useTextbox();
    panel.hidden = true;
    delete panel.dataset.typedMention;
    panel.removeAttribute('style');
    cancel.hidden = false;
    message.textContent = '';
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusEditor();
  }

  function insert(result) {
    if ((!bookmark && !typed) || !editor.editable) return;
    const { doc, schema } = editor.state;
    const match = typed && typedMention(editor.state);
    if (typed && match?.text !== typed.text) return close(false);
    const range = match?.range;
    const position = range ? Selection.range(range.path, range.from, range.endPath ?? range.path, range.to)
      : resolveOutlineCaret(fragment, doc, bookmark);
    if (!position || !['paragraph', 'heading'].includes(getNodeAtPath(doc, position.path.slice(0, -1)).type.name)) {
      message.textContent = 'The insertion point changed. Place the cursor and reopen the picker.';
      return;
    }
    const mention = schema.node('outline_mention', {
      type: result.type, label: result.title, modelId: result.id, actorId, id: createId(),
    });
    const caret = editor.state.selection;
    inserting = true;
    let inserted;
    try {
      // The native room writer retains the leading block and edits precisely this selection.
      editor.dispatch(editor.createTransaction().setSelection(position));
      inserted = editor.runCommandBatch(() => insertInlineAtom(editor, mention, range, ' ')
        && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
      if (!inserted && range) editor.dispatch(editor.createTransaction().setSelection(caret));
    } finally { inserting = false; }
    if (inserted) close();
    else message.textContent = 'Outline could not insert this mention here.';
  }

  function positionPopup() {
    if (!typed) return;
    window?.cancelAnimationFrame(frame);
    frame = window?.requestAnimationFrame(() => {
      const selection = owner.getSelection();
      if (!selection?.rangeCount || !textbox.contains(selection.focusNode)) return;
      const caret = selection.getRangeAt(0).getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = panel;
      const edge = 8;
      panel.style.left = Math.max(edge, Math.min(caret.left, window.innerWidth - width - edge)) + 'px';
      panel.style.top = (caret.bottom + height + edge <= window.innerHeight
        ? caret.bottom + 4 : Math.max(edge, caret.top - height - 4)) + 'px';
      panel.style.visibility = '';
    });
  }

  function refresh(transaction) {
    toggle.disabled = !available();
    if (!editor.editable) {
      if (bookmark || typed) close(false);
      return;
    }
    if (!transaction || !textbox || bookmark || inserting) return;
    const match = owner.activeElement === textbox && typedMention(editor.state);
    if (!match) {
      if (typed) close(false);
      return;
    }
    if (!typed) {
      // Navigating into old text, a peer edit and undo must not open the picker.
      if (!transaction.docChanged || transaction.getMeta(COLLABORATION_REMOTE_META)
        || transaction.getMeta(OUTLINE_PASTE) || transaction.getMeta('uiEvent') === 'paste'
        || typedMention({ doc: transaction.originalDoc, selection: transaction.originalSelection })) return;
      panel.dataset.typedMention = '';
      panel.style.visibility = 'hidden';
      panel.hidden = false;
      cancel.hidden = true;
      suggestions.useTextbox(textbox);
    }
    const queryChanged = match.text !== typed?.text;
    typed = match;
    if (queryChanged) suggestions.requestResults(match.query);
    positionPopup();
  }

  function onBlur() {
    if (typed) close(false);
  }

  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', open);
  cancel.addEventListener('click', () => close());
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  return {
    toggle, panel, refresh,
    attach(element) {
      textbox = element;
      textbox.addEventListener('blur', onBlur);
      window?.addEventListener('scroll', positionPopup, true);
      window?.addEventListener('resize', positionPopup);
    },
    handleKeyDown(event) {
      if (!typed || event.target !== textbox) return false;
      if (event.key === 'Escape') {
        close(false);
        return true;
      }
      return suggestions.handleResultsKey(event);
    },
    destroy() {
      close(false);
      textbox?.removeEventListener('blur', onBlur);
      window?.removeEventListener('scroll', positionPopup, true);
      window?.removeEventListener('resize', positionPopup);
    },
  };
}
