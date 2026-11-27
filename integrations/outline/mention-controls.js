import { getNodeAtPath } from '../../src/core/transaction/path';
import { insertInlineAtom } from '../../src/extensions/inline-atom';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';
import { createOutlineSuggestionSearch } from './suggestion-search';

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
  let bookmark;
  const suggestions = createOutlineSuggestionSearch(owner, search, insert, {
    inputLabel: 'Find a mention', listLabel: 'Outline mentions', noResults: 'No matching mentions.',
    errorMessage: 'Could not search Outline for mentions.',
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
    bookmark = captureOutlineCaret(fragment, doc, selection);
    if (!bookmark) return;
    suggestions.reset();
    message.textContent = '';
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    suggestions.input.focus();
  }

  function close(restoreFocus = true) {
    bookmark = undefined;
    suggestions.reset();
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusEditor();
  }

  function insert(result) {
    if (!bookmark || !editor.editable) return;
    const { doc, schema } = editor.state;
    const position = resolveOutlineCaret(fragment, doc, bookmark);
    if (!position || !['paragraph', 'heading'].includes(getNodeAtPath(doc, position.path.slice(0, -1)).type.name)) {
      message.textContent = 'The insertion point changed. Place the cursor and reopen the picker.';
      return;
    }
    editor.dispatch(editor.createTransaction().setSelection(position));
    const mention = schema.node('outline_mention', {
      type: result.type, label: result.title, modelId: result.id, actorId, id: createId(),
    });
    const inserted = editor.runCommandBatch(() => insertInlineAtom(editor, mention, undefined, ' ')
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
    if (inserted) close();
    else message.textContent = 'Outline could not insert this mention here.';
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
    toggle, panel,
    refresh() {
      toggle.disabled = !available();
      if (bookmark && !editor.editable) close(false);
    },
    destroy: () => close(false),
  };
}
