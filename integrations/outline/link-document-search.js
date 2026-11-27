let nextListId = 0;

export function createOutlineDocumentLinkSearch(owner, search, choose) {
  const element = owner.createElement('div');
  element.className = 'fountain-outline-link-search';
  const input = owner.createElement('input');
  input.type = 'search';
  input.maxLength = 200;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  const label = owner.createElement('label');
  label.append('Find an Outline document ', input);
  const list = owner.createElement('ul');
  list.id = 'fountain-outline-link-results-' + ++nextListId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Outline documents');
  input.setAttribute('aria-controls', list.id);
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  element.append(label, status, list);
  let timer, request = 0, active = -1, results = [];

  function showResults(values) {
    active = -1;
    results = values;
    list.replaceChildren(...results.map((result, index) => {
      const option = owner.createElement('li');
      option.id = list.id + '-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = result.title;
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => choose(result));
      return option;
    }));
    input.removeAttribute('aria-activedescendant');
    list.hidden = !results.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
  }

  function reset(clearQuery = true) {
    request++;
    clearTimeout(timer);
    if (clearQuery) input.value = '';
    showResults([]);
    status.textContent = '';
  }

  function requestResults() {
    reset(false);
    const query = input.value.trim();
    if (!query) return;
    status.textContent = 'Searching Outline…';
    const version = request;
    timer = setTimeout(async () => {
      try {
        const values = await search(query);
        if (version !== request) return;
        showResults(values);
        status.textContent = values.length ? '' : 'No matching documents.';
      } catch {
        if (version === request) status.textContent = 'Could not search Outline. You can still enter a link address.';
      }
    }, 150);
  }

  input.addEventListener('input', event => {
    if (!event.isComposing) requestResults();
    else reset(false);
  });
  input.addEventListener('compositionend', requestResults);
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0) choose(results[active]);
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      event.stopPropagation();
      reset(false);
    } else if (results.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const next = active === -1 ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
        : (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      list.children[active]?.setAttribute('aria-selected', 'false');
      const option = list.children[next];
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
      active = next;
    }
  });
  reset();
  return { element, reset };
}
