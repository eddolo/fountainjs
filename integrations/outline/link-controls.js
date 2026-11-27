import { Selection, setLink, unsetLink } from '../../src/core';
import { comparePaths, getNodeAtPath, getTextRangeSegments } from '../../src/core/transaction/path';
import { editLink, getActiveLink, normalizeLinkURL } from '../../src/extensions/link-behavior';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';
import { createOutlineDocumentLinkSearch } from './link-document-search';

function describeRange(document, selection) {
  if (selection?.kind !== 'text') return;
  const segments = getTextRangeSegments(document, selection.path, selection.from, selection.endPath, selection.to);
  const runs = [];
  for (const { node, path, from, to } of segments) {
    const parent = getNodeAtPath(document, path.slice(0, -1));
    if (!['paragraph', 'heading'].includes(parent.type.name)) return;
    if (from === to) continue;
    const mark = node.marks.find(mark => mark.type.name === 'link');
    const destination = mark ? [mark.attrs.href, mark.attrs.title] : null;
    const key = JSON.stringify(destination);
    const text = node.text.slice(from, to);
    if (runs.at(-1)?.key === key) runs.at(-1).text += text;
    else runs.push({ key, text, destination });
  }
  return {
    destination: runs.length === 1 ? runs[0].destination : null,
    hasLink: runs.some(run => run.destination),
    signature: JSON.stringify(runs.map(({ key, text }) => [key, text])),
  };
}

export function createOutlineLinkControls(owner, editor, fragment, focusEditor, searchDocuments) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Link';
  toggle.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  toggle.setAttribute('aria-expanded', 'false');
  const panel = owner.createElement('form');
  panel.className = 'fountain-outline-formatting fountain-outline-links';
  panel.setAttribute('aria-label', 'Link details');
  panel.hidden = true;
  const url = owner.createElement('input');
  url.inputMode = 'url';
  url.spellcheck = false;
  url.maxLength = 2048;
  const urlLabel = owner.createElement('label');
  urlLabel.append('Link address ', url);
  const text = owner.createElement('input');
  const textLabel = owner.createElement('label');
  textLabel.append('Display text ', text);
  const apply = owner.createElement('button');
  apply.type = 'submit';
  apply.textContent = 'Apply link';
  const remove = owner.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove link';
  const cancel = owner.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const message = owner.createElement('output');
  message.setAttribute('aria-live', 'polite');
  panel.append(urlLabel, textLabel, apply, remove, cancel, message);
  let pending;
  const documentSearch = searchDocuments && createOutlineDocumentLinkSearch(owner, searchDocuments, ({ path, title }) => {
    url.value = path;
    if (pending?.insertion && !text.value.trim()) text.value = title;
    submit();
  });
  if (documentSearch) panel.append(documentSearch.element);

  function selectedRange() {
    const { doc, selection } = editor.state;
    const textSelection = selection.kind === 'range' ? selection.textSelection : selection;
    const active = textSelection?.isCollapsed && getActiveLink(editor);
    if (!active) return textSelection;
    const endPath = [...active.path.slice(0, -1), active.to];
    return new Selection(active.path, 0, getNodeAtPath(doc, endPath).text.length, endPath);
  }

  function open() {
    if (!editor.editable) return false;
    const selection = selectedRange();
    const { doc } = editor.state;
    const range = describeRange(doc, selection);
    if (!range) return false;
    const start = captureOutlineCaret(fragment, doc, Selection.cursor(selection.path, selection.from));
    const end = captureOutlineCaret(fragment, doc, Selection.cursor(selection.endPath, selection.to));
    if (!start || !end) return false;
    pending = { start, end, ...range, insertion: selection.isCollapsed };
    documentSearch?.reset();
    message.textContent = '';
    url.value = range.destination?.[0] ?? '';
    text.value = '';
    textLabel.hidden = !pending.insertion;
    remove.hidden = !range.hasLink;
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    url.focus();
    url.select();
    return true;
  }

  function close(restoreFocus = true) {
    pending = undefined;
    documentSearch?.reset();
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusEditor();
  }

  function submit(removeLink = false) {
    if (!pending || !editor.editable) return;
    const href = removeLink ? null : normalizeLinkURL(url.value);
    if (!removeLink && !href) {
      message.textContent = 'Enter a valid link address.';
      return;
    }
    const { doc } = editor.state;
    const start = resolveOutlineCaret(fragment, doc, pending.start);
    const end = resolveOutlineCaret(fragment, doc, pending.end);
    const order = start && end && comparePaths(start.path, end.path);
    const selection = start && end && (order < 0 || order === 0 && start.from <= end.from)
      ? new Selection(start.path, start.from, end.from, end.path) : undefined;
    if (describeRange(doc, selection)?.signature !== pending.signature) {
      message.textContent = 'The selected text or link changed. Close this panel and reselect it.';
      return;
    }
    let committed;
    if (pending.insertion) {
      committed = editor.runCommandBatch(() => editor.dispatch(editor.createTransaction().setSelection(selection))
        && editLink(editor, href, { text: text.value })
        && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
    } else {
      editor.dispatch(editor.createTransaction().setSelection(selection));
      committed = removeLink ? unsetLink(editor) : setLink(editor, href, { title: pending.destination?.[1] ?? null });
    }
    if (committed) close();
    else message.textContent = 'Outline could not apply this link change.';
  }

  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', open);
  cancel.addEventListener('click', () => close());
  remove.addEventListener('click', () => submit(true));
  panel.addEventListener('submit', event => { event.preventDefault(); submit(); });
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  return {
    toggle, panel, open,
    destroy: () => close(false),
    refresh() {
      toggle.disabled = !editor.editable || !describeRange(editor.state.doc, selectedRange());
      if (pending && !editor.editable) close(false);
    },
  };
}
