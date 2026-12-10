import { createEditor, EditorView, toggleMark, createHistoryPlugin, undo, redo } from 'fountainjs-editor';
import { schemaSpec, initialTemplate, documentOf, validateTemplate, answerKinds, answerText, comparisonLabels,
  supportsComparison, evaluateComputedValues } from './model.mjs';
import { insertTemplateField, resolveTemplateFields, validFieldKey } from './inline-fields.mjs';
import './style.css';

const root = document.querySelector('#workspace'),
  status = document.querySelector('#status');
let views = [],
  dirty = false,
  documentState,
  workspace,
  route,
  invitation,
  review,
  busy = false;
const markDirty = () => {
  dirty = true;
  status.textContent = 'Unsaved changes';
};
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(label, fn, primary = false) {
  const b = el('button', label, primary ? 'primary' : '');
  b.type = 'button';
  b.addEventListener('click', () => {
    if (!busy)
      Promise.resolve()
        .then(fn)
        .catch((e) => (status.textContent = e.message));
  });
  return b;
}
function link(label, href) {
  const a = el('a', label);
  a.href = href;
  return a;
}
function box(parent, title) {
  const card = el('section', undefined, 'card');
  if (title) card.append(el('h2', title));
  parent.append(card);
  return card;
}
function row(parent, cls = 'row') {
  const r = el('div', undefined, cls);
  parent.append(r);
  return r;
}
function input(parent, label, value, set, choices) {
  const l = el('label', label),
    c = el(choices ? 'select' : 'input');
  if (choices)
    for (const [key, text] of choices) {
      const opt = el('option', text);
      opt.value = key;
      c.append(opt);
    }
  c.value = value;
  c.addEventListener(choices ? 'change' : 'input', () => {
    if (set(c.value) === false) return;
    markDirty();
  });
  l.append(c);
  parent.append(l);
  return c;
}
function rich(parent, label, content, onUpdate, { fields, sharedEditor, attributes } = {}) {
  const card = el('div', undefined, onUpdate ? 'rich' : 'reader'),
    mount = el('div');
  parent.append(card);
  const editor = sharedEditor ?? createEditor({
    schema: schemaSpec,
    content,
    editable: !!onUpdate,
    plugins: onUpdate ? [createHistoryPlugin()] : [],
    onUpdate: (_state, tr) => {
      if (onUpdate && tr.docChanged) {
        onUpdate(editor.getJSON());
        markDirty();
      }
    },
  });
  if (onUpdate) {
    const tools = row(card, 'tools');
    for (const [name, act] of [
      ['Bold', () => toggleMark(editor, 'strong')],
      ['Italic', () => toggleMark(editor, 'em')],
      ['Undo', () => undo(editor)],
      ['Redo', () => redo(editor)],
    ]) {
      const b = button(name, () => {
        act();
        view.focus();
      });
      b.addEventListener('mousedown', (e) => e.preventDefault());
      tools.append(b);
    }
    if (fields) {
      const select = el('select');
      select.setAttribute('aria-label', 'Field to insert');
      const populate = () => {
        const previous = select.value;
        const single = fields();
        select.replaceChildren(
          ...single.map((field) => {
            const option = el('option', field.label);
            option.value = field.key;
            return option;
          }),
        );
        if (single.some((field) => field.key === previous)) select.value = previous;
      };
      populate();
      select.addEventListener('focus', populate);
      const insert = button('Insert field', () => {
        populate();
        if (!select.value) throw Error('Add a single-line field or computed value first.');
        if (!insertTemplateField(editor, select.value))
          throw Error('Place the cursor in a paragraph or select text within that paragraph.');
        view.focus();
      });
      insert.addEventListener('mousedown', (e) => e.preventDefault());
      tools.append(select, insert);
    }
  }
  card.append(mount);
  const view = new EditorView(mount, editor, { ariaLabel: label, attributes });
  views.push(() => {
    view.destroy();
    if (!sharedEditor) editor.destroy();
  });
  return editor;
}
async function request(path, method = 'GET', value) {
  const headers = { 'X-Fountain-Workspace': '1' };
  if (route?.key && workspace?.mode === 'links' && path !== 'workspace')
    headers.Authorization = 'Bearer ' + route.key;
  if (value !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api/' + path, {
    method,
    headers,
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.error), { signInUrl: data.signInUrl, field: data.field });
  return data;
}
function path() {
  return route.kind + '/' + route.id;
}
function downloadJSON(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const anchor = link('Download', url);
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function createTemplate(template) {
  const saved = await request('templates', 'POST', template);
  location.assign(makeURL('templates', saved));
}
function makeURL(kind, result) {
  return (
    location.origin +
    location.pathname +
    '#' +
    [kind, result.id, ...(result.key ? [result.key] : [])].join('/')
  );
}
function showError(error) {
  status.textContent = error.message;
  if (validFieldKey(error.field)) {
    const control = document.getElementById('answer-' + error.field);
    if (control) {
      const message = document.getElementById('error-' + error.field);
      message.textContent = error.message;
      control.setAttribute('aria-invalid', 'true');
      queueMicrotask(() => control.focus());
    }
  }
  if (error.signInUrl) status.append(' ', link('Sign in', error.signInUrl));
}
async function action(fn) {
  if (busy) return;
  busy = true;
  root.inert = true;
  try {
    await fn();
  } catch (e) {
    showError(e);
  } finally {
    root.inert = false;
    busy = false;
  }
}
function redraw() {
  for (const dispose of views) dispose();
  views = [];
  root.replaceChildren();
  if (!route) {
    root.append(el('h1', 'Document templates'));
    if (workspace.mode === 'accounts') {
      for (const [heading, kind, entries] of [
        ['Your templates', 'templates', workspace.templates],
        ['Assigned responses', 'responses', workspace.responses],
      ]) {
        if (kind === 'templates' && !workspace.canCreate && !entries.length) continue;
        const section = box(root, heading);
        if (!entries.length) section.append(el('p', 'None yet.'));
        for (const entry of entries) {
          const item = el('p');
          item.append(link(entry.title + (entry.submitted ? ' · Submitted' : ''), makeURL(kind, entry)));
          if (kind === 'responses')
            item.append(
              el(
                'span',
                (entry.label ? entry.label + ' · ' : '') + 'Template revision ' + entry.templateRevision,
                'assignment-detail',
              ),
            );
          section.append(item);
        }
      }
      if (!workspace.canCreate) return;
    }
    root.append(
      el(
        'p',
        'Build a template with fixed instructions and fields. Each respondent gets a separate link to complete their copy.',
      ),
      button('Create template', () => action(() => createTemplate(initialTemplate())), true),
    );
    const importLabel = el('label', 'Open template file');
    const file = el('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.addEventListener('change', () =>
      action(async () => {
        const selected = file.files[0];
        if (!selected) return;
        file.value = '';
        if (selected.size > 524288) throw Error('Choose a template file of at most 512 KiB.');
        let template;
        try {
          template = JSON.parse(await selected.text());
        } catch {
          throw Error('Choose a valid template JSON file.');
        }
        await createTemplate(validateTemplate(template));
      }),
    );
    importLabel.append(file);
    box(root, 'Start from a saved template').append(importLabel);
    return;
  }
  if (workspace.mode === 'accounts') root.append(link('My documents', location.pathname));
  if (route.kind === 'templates') author();
  else respondent();
}
function answerRulesEditor(template, fields) {
  const panel = el('section', undefined, 'card');
  const rows = el('div');
  const partners = (fields, first, operator) => fields.filter((field) =>
    field.key !== first.key && supportsComparison(operator, first.kind, field.kind));
  const choices = () => {
    const candidates = fields();
    return candidates.filter((field) => partners(candidates, field, 'matches').length);
  };
  let refreshers = [];
  function fillSelect(select, candidates, value) {
    select.replaceChildren(...candidates.map((field) => {
      const option = el('option', field.label);
      option.value = field.key;
      return option;
    }));
    select.value = value;
  }
  function renderRows() {
    rows.replaceChildren();
    refreshers = [];
    for (const rule of template.rules ?? []) {
      const controls = row(rows);
      const field = input(controls, 'Answer to check', rule.field, (key) => {
        if (rule.other === key) rule.other = rule.field;
        rule.field = key;
        refresh();
      }, []);
      const comparison = input(controls, 'Comparison', rule.operator, (value) => {
        rule.operator = value;
        refresh();
      }, []);
      const other = input(controls, 'Compare with', rule.other, (key) => { rule.other = key; }, []);
      function refresh() {
        const candidates = choices();
        fillSelect(field, candidates, rule.field);
        const first = candidates.find((candidate) => candidate.key === rule.field);
        const operators = Object.entries(comparisonLabels).filter(([operator]) =>
          first && partners(candidates, first, operator).length);
        if (operators.length && !operators.some(([operator]) => operator === rule.operator)) {
          rule.operator = operators[0][0];
        }
        fillSelect(comparison, operators.map(([key, label]) => ({ key, label })), rule.operator);
        const others = first ? partners(candidates, first, rule.operator) : [];
        if (others.length && !others.some((candidate) => candidate.key === rule.other)) rule.other = others[0].key;
        fillSelect(other, others, rule.other);
      }
      refreshers.push(refresh);
      refresh();
      controls.append(button('Remove rule', () => {
        template.rules.splice(template.rules.indexOf(rule), 1);
        markDirty();
        renderRows();
        add.focus();
      }));
    }
  }
  const add = button('Add answer rule', () => {
    const candidates = choices();
    if (candidates.length < 2) throw Error('Add two fields with comparable answer types.');
    if ((template.rules?.length ?? 0) >= 64) throw Error('Use up to 64 answer rules.');
    const field = candidates[1];
    const other = partners(candidates, field, 'matches')[0];
    (template.rules ??= []).push({ field: field.key, other: other.key, operator: 'matches' });
    markDirty();
    renderRows();
    rows.lastElementChild.querySelector('select').focus();
  });
  panel.append(el('h2', 'Answer rules'), rows, add);
  renderRows();
  return { panel, refreshFields: () => refreshers.forEach((refresh) => refresh()) };
}

function computedParts(card, block, sources) {
  input(card, 'Computed value label', block.label, (value) => { block.label = value; });
  const resolvers = (workspace.resolvers ?? []).map(({ id, label }) => [id, label]);
  if (block.resolver && !resolvers.some(([id]) => id === block.resolver)) {
    resolvers.push([block.resolver, 'Unavailable resolver (' + block.resolver + ')']);
  }
  if (resolvers.length) {
    input(card, 'Application resolver', block.resolver ?? '', (value) => {
      if (value) block.resolver = value;
      else delete block.resolver;
    }, [['', 'Join parts as text'], ...resolvers]);
  }
  const parts = el('div');
  const choices = () => sources().filter((source) => source !== block).map(({ key, label }) => [key, label]);
  function render(focusIndex) {
    parts.replaceChildren();
    block.parts.forEach((part, index) => {
      const controls = row(parts);
      if (part.type === 'text') {
        input(controls, 'Text part ' + (index + 1), part.text, (text) => { part.text = text; }).maxLength = 500;
      } else {
        const select = input(controls, 'Value part ' + (index + 1), part.key,
          (key) => { part.key = key; }, choices());
        select.addEventListener('focus', () => {
          select.replaceChildren(...choices().map(([key, label]) => {
            const option = el('option', label);
            option.value = key;
            return option;
          }));
          select.value = part.key;
        });
      }
      for (const [name, offset] of [['Move part earlier', -1], ['Move part later', 1]]) {
        const target = index + offset;
        const move = button(name, () => {
          block.parts[index] = block.parts[target];
          block.parts[target] = part;
          markDirty();
          render(target);
        });
        move.disabled = target < 0 || target >= block.parts.length;
        controls.append(move);
      }
      const remove = button('Remove part', () => {
        block.parts.splice(index, 1);
        markDirty();
        render(Math.min(index, block.parts.length - 1));
      });
      remove.disabled = block.parts.length === 1;
      controls.append(remove);
      if (index === focusIndex) controls.querySelector('input, select').focus();
    });
  }
  function append(part) {
    if (block.parts.length >= 16) throw Error('Use up to 16 parts per computed value.');
    block.parts.push(part);
    markDirty();
    render(block.parts.length - 1);
  }
  const controls = row(card, 'row actions');
  controls.append(
    button('Add text part', () => append({ type: 'text', text: '' })),
    button('Add value part', () => {
      const source = choices()[0];
      if (!source) throw Error('Add an answer or another computed value first.');
      append({ type: 'value', key: source[0] });
    }),
  );
  card.insertBefore(parts, controls);
  render();
}

function author() {
  const { template, revision, responses } = documentState;
  if (review) {
    root.append(
      el('p', 'Submitted response · revision ' + review.templateRevision, 'small'),
      button('Back to template', () => {
        review = undefined;
        redraw();
      }),
    );
    rich(box(root), 'Completed document', review.document);
    return;
  }
  root.append(
    el('h1', 'Edit template'),
    el(
      'p',
      workspace.mode === 'accounts'
        ? 'Your account owns this template.'
        : 'Bookmark this page to reopen the author workspace. Anyone with its link can edit this template.',
      'small',
    ),
  );
  input(root, 'Template title', template.title, (v) => (template.title = v));
  const validators = workspace.validators ?? [];
  const fields = () => template.blocks.filter((b) => b.type === 'field');
  const sources = () => template.blocks.filter((b) => b.type === 'computed' || (b.type === 'field' && b.kind !== 'rich'));
  const ruleEditor = answerRulesEditor(template, fields);
  const usesRule = (key) => template.rules?.some((rule) => rule.field === key || rule.other === key);
  const usesInline = (key) =>
    template.blocks.some(
      (block) =>
        block.type === 'prose' &&
        block.document.content.some((p) =>
          p.content?.some((run) => run.type === 'template_field' && run.attrs.key === key),
        ),
    );
  const usesComputed = (key) => template.blocks.some((block) =>
    block.type === 'computed' && block.parts.some((part) => part.type === 'value' && part.key === key));
  const add = (block) => {
    template.blocks.push(block);
    markDirty();
    redraw();
  };
  template.blocks.forEach((b, i) => {
    const card = box(
      root,
      { field: 'Response field', prose: 'Fixed instructions', computed: 'Computed value', reference: 'Repeated answer' }[b.type],
    );
    if (b.type === 'prose')
      rich(card, 'Instructions ' + (i + 1), b.document, (v) => (b.document = v), { fields: sources });
    if (b.type === 'computed') computedParts(card, b, sources);
    if (b.type === 'field') {
      const r = row(card);
      input(r, 'Field label', b.label, (v) => (b.label = v)).addEventListener('change', ruleEditor.refreshFields);
      const keyLabel = el('label', 'Field key'),
        keyInput = el('input');
      keyInput.value = b.key;
      keyLabel.append(keyInput);
      r.append(keyLabel);
      keyInput.addEventListener('change', () => {
        const key = keyInput.value;
        if (key !== b.key && (usesInline(b.key) || usesComputed(b.key))) {
          keyInput.value = b.key;
          status.textContent = 'Remove inline and computed uses before changing this field key.';
          return;
        }
        if (!validFieldKey(key) || template.blocks.some((f) => f !== b && f.type !== 'reference' && f.key === key)) {
          keyInput.value = b.key;
          status.textContent = 'Choose a unique lowercase field key.';
          return;
        }
        const old = b.key;
        b.key = key;
        for (const rule of template.rules ?? []) {
          if (rule.field === old) rule.field = key;
          if (rule.other === old) rule.other = key;
        }
        ruleEditor.refreshFields();
        for (const mirror of template.blocks)
          if (mirror.type === 'reference' && mirror.key === old) mirror.key = key;
        for (const select of root.querySelectorAll('select[data-reference]'))
          for (const option of select.options) if (option.value === old) option.value = key;
        markDirty();
      });
      const choiceSettings = el('div');
      const choiceLabel = el('label', 'Choices (one per line)');
      const choiceInput = el('textarea');
      choiceInput.rows = 4;
      choiceInput.value = b.choices?.join('\n') ?? '';
      choiceLabel.append(choiceInput);
      choiceSettings.append(choiceLabel);
      const updateChoices = () => {
        b.choices = choiceInput.value.split('\n').map((choice) => choice.trim()).filter(Boolean);
      };
      choiceInput.addEventListener('input', () => {
        updateChoices();
        markDirty();
      });
      choiceSettings.hidden = b.kind !== 'choice';
      const kind = input(
        r,
        'Answer type',
        b.kind,
        (v) => {
          if (v === 'rich' && (usesInline(b.key) || usesComputed(b.key))) {
            kind.value = b.kind;
            status.textContent = 'Remove inline and computed uses before changing this answer type.';
            return false;
          }
          const kindOf = (key) => key === b.key ? v : fields().find((field) => field.key === key)?.kind;
          if (template.rules?.some((rule) => (rule.field === b.key || rule.other === b.key) &&
              !supportsComparison(rule.operator, kindOf(rule.field), kindOf(rule.other)))) {
            kind.value = b.kind;
            status.textContent = 'Remove its answer rules before changing this answer type.';
            return false;
          }
          b.kind = v;
          choiceSettings.hidden = v !== 'choice';
          if (v === 'choice') updateChoices();
          else delete b.choices;
          ruleEditor.refreshFields();
        },
        Object.entries(answerKinds),
      );
      card.append(choiceSettings);
      const l = el('label', undefined, 'check'),
        c = el('input');
      c.type = 'checkbox';
      c.checked = b.required;
      c.onchange = () => {
        b.required = c.checked;
        markDirty();
      };
      l.append(c, ' Required');
      card.append(l);
      if (validators.length || b.validator) {
        const choices = [['', 'None'], ...validators.map(({ id, label }) => [id, label])];
        if (b.validator && !validators.some(({ id }) => id === b.validator))
          choices.push([b.validator, b.validator + ' (unavailable)']);
        input(card, 'Application check', b.validator ?? '', (id) => {
          if (id) b.validator = id;
          else delete b.validator;
        }, choices);
      }
    }
    if (b.type === 'reference') {
      const select = input(
        card,
        'Repeat field',
        b.key,
        (v) => (b.key = v),
        fields().map((f) => [f.key, f.label]),
      );
      select.dataset.reference = '';
      const label = el('label', undefined, 'check'),
        editable = el('input');
      editable.type = 'checkbox';
      editable.checked = b.editable === true;
      editable.addEventListener('change', () => {
        b.editable = editable.checked;
        markDirty();
      });
      label.append(editable, ' Allow editing at this location');
      card.append(label);
    }
    const controls = row(card, 'row actions');
    for (const [name, delta] of [
      ['Move up', -1],
      ['Move down', 1],
    ]) {
      const j = i + delta,
        move = button(name, () => {
          [template.blocks[i], template.blocks[j]] = [template.blocks[j], b];
          markDirty();
          redraw();
        });
      move.disabled = j < 0 || j >= template.blocks.length;
      controls.append(move);
    }
    controls.append(
      button('Remove block', () => {
        if (b.type === 'field' && usesRule(b.key)) throw Error('Remove its answer rules first.');
        if (b.key && b.type !== 'reference' && (usesInline(b.key) || usesComputed(b.key)))
          throw Error('Remove its inline and computed uses first.');
        if (
          b.type === 'field' &&
          template.blocks.some((ref) => ref.type === 'reference' && ref.key === b.key)
        )
          throw Error('Remove its repeated answers first.');
        template.blocks.splice(i, 1);
        markDirty();
        redraw();
      }),
    );
  });
  const adders = row(root, 'row actions');
  adders.append(
    button('Add instructions', () => add({ type: 'prose', document: documentOf() })),
    button('Add field', () => {
      let n = 1;
      while (template.blocks.some((f) => f.key === 'field_' + n)) n++;
      add({ type: 'field', key: 'field_' + n, label: 'New field', kind: 'text', required: false });
    }),
    button('Add computed value', () => {
      let n = 1;
      while (template.blocks.some((b) => b.key === 'computed_' + n)) n++;
      const source = sources()[0];
      const parts = [source ? { type: 'value', key: source.key } : { type: 'text', text: '' }];
      add({ type: 'computed', key: 'computed_' + n, label: 'New computed value', parts });
    }),
    button('Repeat an answer', () => {
      if (!fields().length) throw Error('Add a field first.');
      add({ type: 'reference', key: fields()[0].key });
    }),
  );
  root.append(ruleEditor.panel);
  const commands = row(root, 'row actions');
  commands.append(
    button(
      'Save template',
      () =>
        action(async () => {
          const data = await request(path(), 'PUT', { revision, template });
          documentState.revision = data.revision;
          dirty = false;
          redraw();
          status.textContent = 'Template saved.';
        }),
      true,
    ),
  );
  commands.append(
    button('Download template JSON', () => {
      validateTemplate(template);
      downloadJSON('document-template.json', template);
    }),
  );
  const links = box(root, 'Respondent invitations');
  const recipient = el('input');
  if (workspace.mode === 'accounts') {
    recipient.maxLength = 256;
    const recipientLabel = el('label', 'Recipient account');
    recipientLabel.append(recipient);
    links.append(recipientLabel);
  }
  const label = el('label', 'Invitation label (optional)');
  const name = el('input');
  name.maxLength = 120;
  label.append(name);
  links.append(
    label,
    button('Create respondent link', () =>
      action(async () => {
        if (dirty) throw Error('Save the template before inviting a respondent.');
        const label = name.value.trim();
        const assignment = workspace.mode === 'accounts' ? { recipient: recipient.value.trim() } : {};
        const result = await request(path() + '/invite', 'POST', { revision, label, ...assignment });
        invitation = { id: result.id, url: makeURL('responses', result) };
        documentState.invitations.unshift({
          id: result.id,
          label: label || assignment.recipient || '',
          templateRevision: revision,
          revoked: false,
        });
        redraw();
        status.textContent = 'Respondent link created.';
      }),
    ),
  );
  if (invitation) {
    const share = box(links, 'Respondent link');
    share.classList.add('share');
    const openLink = link('Open response', invitation.url);
    openLink.target = '_blank';
    openLink.rel = 'noopener';
    share.append(
      el(
        'p',
        workspace.mode === 'accounts'
          ? 'The assigned recipient can open this link after signing in.'
          : 'This link opens one response to the saved template. Give each respondent a separate link.',
      ),
      openLink,
    );
    const field = el('input');
    field.readOnly = true;
    field.value = invitation.url;
    field.setAttribute('aria-label', 'Respondent link');
    field.onclick = () => field.select();
    share.append(field);
  }
  for (const entry of documentState.invitations) {
    const line = row(links, 'row invitation-entry');
    const title = entry.label || 'Invitation ' + entry.id.slice(0, 8);
    line.append(el('span', title + ' · revision ' + entry.templateRevision));
    if (entry.revoked) {
      line.append(el('span', 'Access revoked'));
    } else {
      line.append(
        button('Revoke access', () =>
          action(async () => {
            if (!window.confirm('Revoke access for ' + title + '? This link will stop working.')) return;
            await request('responses/' + entry.id + '/revoke', 'POST');
            entry.revoked = true;
            if (invitation?.id === entry.id) invitation = undefined;
            redraw();
            status.textContent = 'Access revoked for ' + title + '.';
          }),
        ),
      );
    }
  }
  const received = box(root, 'Submitted responses');
  received.append(
    button('Refresh submissions', () =>
      action(async () => {
        const fresh = await request(path());
        documentState.responses = fresh.responses;
        documentState.invitations = fresh.invitations;
        if (fresh.invitations.some((entry) => entry.id === invitation?.id && entry.revoked))
          invitation = undefined;
        redraw();
        status.textContent = dirty
          ? 'Submissions refreshed. Template has unsaved changes.'
          : 'Submissions refreshed.';
      }),
    ),
  );
  if (!responses.length) received.append(el('p', 'No submissions yet.'));
  responses.forEach((r, i) => {
    received.append(
      button('Read submission ' + (responses.length - i) + ' · revision ' + r.templateRevision, () =>
        action(async () => {
          review = await request('responses/' + r.id);
          status.textContent = '';
          redraw();
        }),
      ),
    );
  });
}
function respondent() {
  const { template, answers, submitted, revision } = documentState;
  if (submitted) {
    root.append(el('p', 'Submitted · template revision ' + documentState.templateRevision));
    rich(box(root, 'Completed document'), 'Completed document', documentState.document);
    root.append(
      button('Download Fountain JSON', () => downloadJSON('completed-document.json', documentState.document)),
    );
    return;
  }
  root.append(el('h1', template.title));
  const fields = new Map(template.blocks.filter((b) => b.type === 'field').map((b) => [b.key, b]));
  const mirrors = new Map(),
    inlinePreviews = new Map(),
    scalarControls = new Map(),
    answerEditors = new Map(),
    computedPreviews = new Map();
  let computed = evaluateComputedValues(template, answers);
  const hasResolver = template.blocks.some((block) => block.type === 'computed' && block.resolver);
  function showComputed(key, target) {
    target.textContent = computed.overflow.has(key)
      ? 'Output exceeds 4,000 characters.'
      : computed.values.get(key) ?? (computed.deferred.has(key) ? 'Preview to calculate this value' : 'Awaiting source answers');
  }
  function updateComputed(next, updates = new Set()) {
    const previous = computed;
    computed = next;
    for (const [key, target] of computedPreviews) {
      if (previous.values.get(key) !== computed.values.get(key) ||
          previous.overflow.has(key) !== computed.overflow.has(key) ||
          previous.deferred.has(key) !== computed.deferred.has(key)) {
        showComputed(key, target);
        for (const update of inlinePreviews.get(key) ?? []) updates.add(update);
      }
    }
    for (const update of updates) update();
  }
  function refresh(key, source) {
    for (const invalid of root.querySelectorAll('[aria-invalid="true"]')) {
      const invalidKey = invalid.id.slice('answer-'.length);
      if (invalidKey === key || template.rules?.some((rule) =>
        (rule.field === invalidKey && rule.other === key) || (rule.other === invalidKey && rule.field === key))) {
        invalid.removeAttribute('aria-invalid');
        document.getElementById('error-' + invalidKey).textContent = '';
      }
    }
    const value = answers[key];
    for (const control of scalarControls.get(key) ?? []) {
      if (control !== source) {
        const shown = String(value ?? '');
        if (control.value !== shown || !control.validity.valid) control.value = shown;
      }
    }
    const updates = new Set(inlinePreviews.get(key));
    const next = fields.get(key).kind === 'rich' ? computed : evaluateComputedValues(template, answers);
    updateComputed(next, updates);
    for (const target of mirrors.get(key) ?? []) {
      target.replaceChildren();
      const paragraphs = value?.content ?? documentOf(answerText(value)).content;
      for (const p of paragraphs) {
        const block = el('p');
        for (const run of p.content ?? []) {
          let child = document.createTextNode(run.text);
          for (const mark of run.marks ?? []) {
            const outer = el(mark.type === 'strong' ? 'strong' : 'em');
            outer.append(child);
            child = outer;
          }
          block.append(child);
        }
        target.append(block);
      }
      if (!target.textContent) target.textContent = 'Awaiting answer';
    }
  }
  function answer(card, field, label, attributes = {}) {
    const { key, kind } = field;
    const set = (value, source) => {
      if (value === undefined) delete answers[key];
      else answers[key] = value;
      refresh(key, source);
    };
    if (kind === 'rich') {
      const sharedEditor = answerEditors.get(key);
      const editor = rich(card, label, answers[key] ?? documentOf(), set, { sharedEditor, attributes });
      answerEditors.set(key, editor);
      return;
    }
    let choices;
    if (kind === 'boolean') choices = [['', 'Choose an answer'], ['true', 'Yes'], ['false', 'No']];
    if (kind === 'choice') choices = [['', 'Choose an answer'], ...field.choices.map((choice) => [choice, choice])];
    const control = input(card, label, '', (value) => {
      const typed = kind === 'text' ? value : !value ? undefined
        : kind === 'boolean' ? value === 'true' : kind === 'number' ? control.valueAsNumber : value;
      set(control.validity.valid ? typed : undefined, control);
    }, choices);
    if (kind === 'number') {
      control.type = 'number';
      control.step = 'any';
    } else if (kind === 'date') {
      control.type = 'date';
      control.min = '0001-01-01';
      control.max = '9999-12-31';
    }
    control.value = String(answers[key] ?? '');
    for (const [name, value] of Object.entries(attributes)) control.setAttribute(name, value);
    if (!scalarControls.has(key)) scalarControls.set(key, []);
    scalarControls.get(key).push(control);
  }
  for (const b of template.blocks) {
    if (b.type === 'computed') {
      const target = el('p', undefined, 'reader');
      box(root, b.label).append(target);
      computedPreviews.set(b.key, target);
      showComputed(b.key, target);
      continue;
    }
    if (b.type === 'prose') {
      const keys = new Set();
      const project = () =>
        resolveTemplateFields(b.document, (key) => {
          keys.add(key);
          return computed.values.get(key) ?? (answerText(answers[key]) || '{{' + key + '}}');
        });
      const editor = rich(box(root), 'Fixed instructions', project());
      const update = () => editor.dispatch(
        editor.createTransaction().replaceDocument(editor.state.schema.nodeFromJSON(project())),
      );
      for (const key of keys) {
        if (!inlinePreviews.has(key)) inlinePreviews.set(key, []);
        inlinePreviews.get(key).push(update);
      }
      continue;
    }
    if (b.type === 'reference') {
      const field = fields.get(b.key);
      const target = box(root, 'Repeated answer · ' + field.label);
      if (b.editable) {
        answer(target, field, field.label + ' (repeated answer)');
        continue;
      }
      const output = row(target, 'reader');
      if (!mirrors.has(b.key)) mirrors.set(b.key, []);
      mirrors.get(b.key).push(output);
      refresh(b.key);
      continue;
    }
    const card = box(root),
      label = b.label + (b.required ? ' (required)' : '');
    const notes = el('div');
    notes.id = 'hint-' + b.key;
    const registered = workspace.validators?.find(({ id }) => id === b.validator);
    if (registered) notes.append(el('p', registered.label, 'small'));
    for (const rule of template.rules ?? []) {
      if (rule.field === b.key) {
        const other = fields.get(rule.other);
        const hint = comparisonLabels[rule.operator] + ' “' + other.label + '”.';
        notes.append(el('p', hint, 'small'));
      }
    }
    if (b.kind === 'text' && template.rules?.some((rule) => rule.operator === 'onOrAfter' && (rule.field === b.key || rule.other === b.key)))
      notes.append(el('p', 'Use YYYY-MM-DD.', 'small'));
    const error = el('p', undefined, 'field-error');
    error.id = 'error-' + b.key;
    if (b.kind === 'rich') card.append(el('h2', label));
    answer(card, b, label, {
      id: 'answer-' + b.key,
      'aria-describedby': [notes.childElementCount && notes.id, error.id].filter(Boolean).join(' '),
    });
    card.append(notes, error);
  }
  const commands = row(root, 'row actions');
  const checkControls = () => [...scalarControls.values()].flat().every((control) => control.reportValidity());
  if (hasResolver) {
    const preview = button('Preview computed values', async () => {
      if (!checkControls()) return;
      await action(async () => {
        const result = await request(path() + '/preview', 'POST', { revision, answers });
        updateComputed({ values: new Map(result.values), overflow: new Set(result.overflow), deferred: new Set() });
        status.textContent = 'Computed values previewed.';
      });
      preview.focus();
    });
    commands.append(preview);
  }
  for (const submitting of [false, true]) {
    commands.append(
      button(
        submitting ? 'Submit response' : 'Save draft',
        () => {
          if (!checkControls()) return;
          return action(async () => {
            const data = await request(path() + (submitting ? '/submit' : ''), submitting ? 'POST' : 'PUT', {
              revision,
              answers,
            });
            documentState.revision = data.revision;
            dirty = false;
            if (submitting) documentState = await request(path());
            redraw();
            status.textContent = submitting ? 'Response submitted.' : 'Draft saved.';
          });
        },
        submitting,
      ),
    );
  }
}
async function open() {
  const parts = location.hash.slice(1).split('/');
  route = parts[0] ? { kind: parts[0], id: parts[1], key: parts[2] } : undefined;
  dirty = false;
  invitation = undefined;
  status.textContent = '';
  try {
    workspace = await request('workspace');
    if (!route && workspace.mode === 'accounts') Object.assign(workspace, await request('documents'));
    if (route) {
      if (
        parts.length !== (workspace.mode === 'accounts' ? 2 : 3) ||
        !['templates', 'responses'].includes(route.kind) ||
        !/^[-a-f0-9]{36}$/.test(route.id) ||
        (workspace.mode === 'links' && !/^[-\w]{43}$/.test(route.key))
      )
        throw Error('Invalid workspace link.');
      documentState = await request(path());
    }
    redraw();
  } catch (e) {
    for (const dispose of views) dispose();
    views = [];
    root.replaceChildren();
    showError(e);
  }
}
window.addEventListener('hashchange', () => location.reload());
open();
