import { getNodeAtPath } from '../../src/core/transaction/path';
import { insertInlineAtom } from '../../src/extensions/inline-atom';
import { outlineCustomEmojiImage } from './emoji';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';
import { createOutlineSuggestionSearch } from './suggestion-search';

export function createOutlineEmojiControls(owner, editor, fragment, focusEditor, search) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Emoji';
  toggle.setAttribute('aria-expanded', 'false');
  const panel = owner.createElement('div');
  panel.className = 'fountain-outline-formatting fountain-outline-emoji-picker';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Insert emoji');
  panel.hidden = true;
  const cancel = owner.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const suggestions = createOutlineSuggestionSearch(owner, search, insert, {
    inputLabel: 'Find an emoji', listLabel: 'Outline emoji', noResults: 'No matching emoji.',
    errorMessage: 'Could not search Outline for emoji.', showOnEmpty: true,
    renderIcon(result) {
      const icon = result.glyph
        ? owner.createTextNode(result.glyph) : outlineCustomEmojiImage(owner, result.id, '');
      if (!icon) return;
      const preview = owner.createElement('span');
      preview.className = 'fountain-outline-emoji';
      preview.setAttribute('aria-hidden', 'true');
      preview.append(icon);
      return preview;
    },
  });
  panel.append(suggestions.element, cancel, status);
  let bookmark;

  const inProse = ({ path }, doc) => path.length > 1
    && ['paragraph', 'heading'].includes(getNodeAtPath(doc, path.slice(0, -1)).type.name);

  function available() {
    const { doc, selection } = editor.state;
    return editor.editable && selection.kind === 'text' && selection.isCollapsed && inProse(selection, doc);
  }

  function open() {
    if (!available()) return;
    const { doc, selection } = editor.state;
    bookmark = captureOutlineCaret(fragment, doc, selection);
    if (!bookmark) return;
    suggestions.reset();
    status.textContent = '';
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    suggestions.input.focus();
    suggestions.requestResults('');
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
    const caret = resolveOutlineCaret(fragment, doc, bookmark);
    if (!caret || !inProse(caret, doc)) {
      status.textContent = 'The insertion point changed. Place the cursor and reopen the picker.';
      return;
    }
    editor.dispatch(editor.createTransaction().setSelection(caret));
    const emoji = schema.node('outline_emoji', { 'data-name': result.id });
    const inserted = editor.runCommandBatch(() => insertInlineAtom(editor, emoji)
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
    if (inserted) close();
    else status.textContent = 'Outline could not insert this emoji here.';
  }

  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', open);
  cancel.addEventListener('click', () => close());
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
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
