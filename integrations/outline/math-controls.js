import { Selection } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { MAX_MATH_SOURCE_LENGTH, insertInlineMath, insertMathBlock } from '../../src/extensions/math';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';

export function createOutlineMathControls(owner, editor, fragment, focusEditor) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Equation';
  toggle.setAttribute('aria-expanded', 'false');
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting fountain-outline-equation';
  panel.setAttribute('aria-label', 'Insert equation');
  panel.hidden = true;
  const source = owner.createElement('textarea');
  source.rows = 2;
  source.maxLength = MAX_MATH_SOURCE_LENGTH;
  source.spellcheck = false;
  const label = owner.createElement('label');
  label.append('LaTeX source ', source);
  const message = owner.createElement('output');
  message.setAttribute('aria-live', 'polite');
  let pending;

  function available() {
    const { selection, doc } = editor.state;
    return editor.editable && selection.kind === 'text' && selection.isSingleText && selection.path.length > 1
      && ['paragraph', 'heading'].includes(getNodeAtPath(doc, selection.path.slice(0, -1)).type.name);
  }

  function open() {
    if (!available()) return;
    const { selection, doc } = editor.state;
    const start = captureOutlineCaret(fragment, doc, Selection.cursor(selection.path, selection.from));
    const end = captureOutlineCaret(fragment, doc, Selection.cursor(selection.path, selection.to));
    if (!start || !end) return;
    const selectedText = getNodeAtPath(doc, selection.path).text.slice(selection.from, selection.to);
    pending = { start, end, selectedText };
    source.value = selectedText;
    message.textContent = '';
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    source.focus();
    source.select();
  }

  function close(restoreFocus = true) {
    pending = undefined;
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusEditor();
  }

  function insert(command) {
    if (!pending || !editor.editable) return;
    if (!source.value.trim()) {
      message.textContent = 'Enter LaTeX source.';
      return;
    }
    const { doc } = editor.state;
    const start = resolveOutlineCaret(fragment, doc, pending.start);
    const end = resolveOutlineCaret(fragment, doc, pending.end);
    if (!start || !end || start.path.join('.') !== end.path.join('.') || start.from > end.from
      || getNodeAtPath(doc, start.path).text.slice(start.from, end.from) !== pending.selectedText) {
      message.textContent = 'The insertion point changed. Close this panel and reselect the text.';
      return;
    }
    editor.dispatch(editor.createTransaction().setSelection(new Selection(start.path, start.from, end.from)));
    const inserted = editor.runCommandBatch(() => command(editor, source.value)
      && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
    if (inserted) close();
    else message.textContent = 'Outline could not insert the equation here.';
  }

  panel.append(label);
  for (const [text, action] of [['Inline equation', () => insert(insertInlineMath)],
    ['Display equation', () => insert(insertMathBlock)], ['Cancel', () => close()]]) {
    const button = owner.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', action);
    panel.append(button);
  }
  panel.append(message);
  panel.addEventListener('submit', event => event.preventDefault());
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', open);
  return {
    toggle, panel,
    refresh() {
      toggle.disabled = !available();
      if (pending && !editor.editable) close(false);
    },
  };
}
