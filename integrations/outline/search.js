import { Decoration, Plugin, PluginKey, findText, replaceAllText, textPointToPosition } from '../../src/core';
import { revealOutlineToggleAncestors } from './toggle-view';

const key = new PluginKey('outline-search');
const matchClass = 'fountain-outline-search-match';
const activeClass = 'fountain-outline-search-current';
const initial = { query: '', active: null, caseSensitive: false, wholeWord: false, matches: [], decorations: [] };

export const outlineSearch = new Plugin({
  key,
  state: {
    init: () => initial,
    apply(transaction, previous) {
      const settings = transaction.getMeta(key.id);
      if (!settings && (!transaction.docChanged || !previous.query)) return previous;
      const search = { ...previous, ...settings };
      const matches = !transaction.docChanged && search.query === previous.query
        && search.caseSensitive === previous.caseSensitive && search.wholeWord === previous.wholeWord
        ? previous.matches : findText(transaction.doc, search.query, search);
      const active = search.active === null ? null : Math.min(Math.max(search.active, 0), matches.length - 1);
      const decorations = matches.map((match, index) => Decoration.inline(
        textPointToPosition(transaction.doc, match.path, match.from),
        textPointToPosition(transaction.doc, match.endPath, match.to),
        { class: index === active ? matchClass + ' ' + activeClass : matchClass },
      ));
      return { ...search, active, matches, decorations };
    },
  },
  props: { decorations: state => key.get(state)?.decorations },
});

export function createOutlineSearch(host, editor, focusEditor) {
  const owner = host.ownerDocument;
  const panel = owner.createElement('form');
  panel.hidden = true;
  panel.className = 'fountain-outline-find';
  panel.setAttribute('role', 'search');
  panel.setAttribute('aria-label', 'Find and replace');
  function button(label, click, parent = panel) {
    const element = owner.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', click);
    parent?.append(element);
    return element;
  }
  function input(label, type) {
    const wrapper = owner.createElement('label');
    const element = owner.createElement('input');
    element.type = type;
    wrapper.append(label, element);
    panel.append(wrapper);
    return element;
  }
  const query = input('Find text', 'search');
  const replacement = input('Replace with', 'text');
  const caseSensitive = input('Match case', 'checkbox');
  const wholeWord = input('Whole word', 'checkbox');
  const previous = button('Previous match', () => navigate(-1));
  const next = button('Next match', () => navigate(1));
  const replace = button('Replace', replaceCurrent);
  const replaceAll = button('Replace all', () => {
    const search = key.get(editor.state);
    replaceAllText(editor, search.query, replacement.value, search);
  });
  button('Close', close);
  const count = owner.createElement('output');
  count.setAttribute('aria-live', 'polite');
  panel.append(count);
  const toggle = button('Find and replace', open, null);
  toggle.className = 'fountain-outline-find-toggle';
  toggle.setAttribute('aria-keyshortcuts', 'Control+f Meta+f Control+Alt+f Meta+Alt+f');
  toggle.setAttribute('aria-expanded', 'false');
  const unsubscribe = editor.subscribe(refresh);
  let urlQuery = '';

  function refresh() {
    if (panel.hidden) return;
    const { matches, active } = key.get(editor.state);
    const summary = matches.length ? `${active + 1} of ${matches.length} matches` : 'No matches';
    if (count.value !== summary) count.value = summary;
    previous.disabled = next.disabled = !matches.length;
    replacement.disabled = !editor.editable;
    replace.disabled = !editor.editable || !matches[active] || matches[active].text === replacement.value;
    replaceAll.disabled = !editor.editable || !matches.some(match => match.text !== replacement.value);
  }
  function set(settings) {
    const search = key.get(editor.state);
    if (Object.entries(settings).every(([name, value]) => search[name] === value)) return;
    editor.dispatch(editor.createTransaction().setMeta(key.id, settings).setMeta('force', true).setMeta('addToHistory', false));
  }
  function scroll(className, block = 'nearest') {
    const target = host.querySelector('.' + className);
    if (!target) return;
    revealOutlineToggleAncestors(target);
    target.scrollIntoView({ block, inline: 'nearest' });
  }
  function updateQuery() {
    set({ query: query.value, active: 0, caseSensitive: caseSensitive.checked, wholeWord: wholeWord.checked });
    scroll(activeClass);
  }
  function navigate(direction) {
    const { active, matches } = key.get(editor.state);
    if (!matches.length) return;
    set({ active: (active + matches.length + direction) % matches.length });
    scroll(activeClass);
  }
  function replaceCurrent() {
    const search = key.get(editor.state);
    const match = search.matches[search.active];
    if (!editor.editable || !match || match.text === replacement.value) return;
    editor.dispatch(editor.createTransaction().replaceTextRange(match.path, match.from, match.endPath, match.to, replacement.value));
    scroll(activeClass);
  }
  function open() {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    updateQuery();
    refresh();
    query.focus();
    query.select();
  }
  function close() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    set({ query: urlQuery, active: null, caseSensitive: false, wholeWord: false });
    focusEditor();
  }
  function onKeyDown(event) {
    if (event.defaultPrevented || event.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      open();
    } else if (!panel.hidden && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }
  panel.addEventListener('submit', event => event.preventDefault());
  query.addEventListener('input', updateQuery);
  query.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    navigate(event.shiftKey ? -1 : 1);
  });
  replacement.addEventListener('input', refresh);
  replacement.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    replaceCurrent();
  });
  caseSensitive.addEventListener('change', updateQuery);
  wholeWord.addEventListener('change', updateQuery);
  host.addEventListener('keydown', onKeyDown);
  return {
    toggle, panel, open, refresh,
    setUrlQuery(value) {
      urlQuery = value;
      if (!panel.hidden) return;
      set({ query: value });
      if (value) scroll(matchClass, 'center');
    },
    destroy() {
      host.removeEventListener('keydown', onKeyDown);
      unsubscribe();
    },
  };
}
