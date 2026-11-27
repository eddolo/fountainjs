let nextListId = 0;

export function createOutlineSuggestionSearch(owner, search, choose, {
  inputLabel = 'Find an Outline document', listLabel = 'Outline documents', noResults = 'No matching documents.',
  errorMessage = 'Could not search Outline. You can still enter a link address.',
  onUpdate, showOnEmpty = false, renderIcon,
} = {}) {
  const element = owner.createElement('div');
  element.className = 'fountain-outline-suggestion-search';
  const input = owner.createElement('input');
  input.type = 'search';
  input.maxLength = 200;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  const label = owner.createElement('label');
  label.append(inputLabel + ' ', input);
  const list = owner.createElement('ul');
  list.id = 'fountain-outline-suggestions-' + ++nextListId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', listLabel);
  input.setAttribute('aria-controls', list.id);
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  element.append(label, status, list);
  let timer, request = 0, active = -1, results = [], textbox = input;

  function select(index) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    const option = list.children[index];
    option.setAttribute('aria-selected', 'true');
    textbox.setAttribute('aria-activedescendant', option.id);
    active = index;
    return option;
  }

  function showResults(values) {
    active = -1;
    results = values;
    list.replaceChildren(...results.map((result, index) => {
      const option = owner.createElement('li');
      option.id = list.id + '-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      const icon = renderIcon?.(result);
      if (icon) option.append(icon, ' ');
      option.append(result.title);
      if (result.kindLabel) {
        const kind = owner.createElement('small');
        kind.textContent = result.kindLabel;
        option.append(' ', kind);
      }
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => choose(result));
      return option;
    }));
    textbox.removeAttribute('aria-activedescendant');
    list.hidden = !results.length;
    if (textbox === input) input.setAttribute('aria-expanded', String(!list.hidden));
    else if (results.length) select(0);
  }

  function reset(clearQuery = true) {
    request++;
    clearTimeout(timer);
    if (clearQuery) input.value = '';
    showResults([]);
    status.textContent = '';
  }

  function requestResults(raw = input.value) {
    reset(false);
    const query = raw.trim();
    if (!query && textbox === input && !showOnEmpty) return;
    status.textContent = 'Searching Outline…';
    const version = request;
    timer = setTimeout(async () => {
      try {
        const values = await search(query);
        if (version !== request) return;
        showResults(values);
        status.textContent = values.length ? '' : noResults;
      } catch {
        if (version === request) status.textContent = errorMessage;
      } finally {
        if (version === request) onUpdate?.();
      }
    }, 150);
  }

  input.addEventListener('input', event => {
    if (!event.isComposing) requestResults();
    else reset(false);
  });
  input.addEventListener('compositionend', () => requestResults());
  function handleResultsKey(event) {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return false;
    if (event.key === 'Enter' && active >= 0) {
      choose(results[active]);
      return true;
    }
    if (!results.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return false;
    const next = active === -1 ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
      : (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    select(next).scrollIntoView({ block: 'nearest' });
    return true;
  }
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (handleResultsKey(event) || event.key === 'Enter') event.preventDefault();
    else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      event.stopPropagation();
      reset(false);
    }
  });
  function useTextbox(next = input) {
    if (next === textbox) return;
    if (textbox !== input) {
      textbox.removeAttribute('aria-controls');
      textbox.removeAttribute('aria-activedescendant');
      textbox.removeAttribute('aria-autocomplete');
    }
    textbox = next;
    label.hidden = textbox !== input;
    if (textbox !== input) {
      textbox.setAttribute('aria-controls', list.id);
      textbox.setAttribute('aria-autocomplete', 'list');
    }
  }
  reset();
  return { element, input, reset, useTextbox, requestResults, handleResultsKey };
}
