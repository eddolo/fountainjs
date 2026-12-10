import { Schema } from 'fountainjs-editor/core';

import { templateFieldExtension, validFieldKey, resolveTemplateFields } from './inline-fields.mjs';

export const schemaSpec = {
  nodes: {
    doc: { content: 'block+' },
    heading: {
      group: 'block',
      content: 'text*',
      attrs: { level: { default: 1, validate: (n) => n === 1 || n === 2 } },
      toDOM: (node) => ['h' + node.attrs.level, 0],
    },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    ...templateFieldExtension.nodes,
    text: { group: 'inline' },
  },
  marks: {
    strong: { toDOM: () => ['strong', 0] },
    em: { toDOM: () => ['em', 0] },
  },
};
const schema = new Schema(schemaSpec);
export const paragraph = (text = '') =>
  text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
export const documentOf = (text = '') => ({ type: 'doc', content: [paragraph(text)] });

export const answerKinds = Object.freeze({
  text: 'Single line', rich: 'Rich text', number: 'Number', date: 'Date', boolean: 'Yes or no', choice: 'Dropdown',
});

export function answerText(value) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return undefined;
}

export class InputError extends Error {}
function check(condition, message) {
  if (!condition) throw new InputError(message);
}
export function shape(value, keys) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((key) => keys.includes(key)),
    'Unexpected document property.',
  );
}
function label(value, name) {
  check(
    typeof value === 'string' && value.trim() && value.length <= 160,
    'Enter a ' + name + ' of up to 160 characters.',
  );
}

function rich(doc, acceptField) {
  shape(doc, ['type', 'content']);
  check(
    doc.type === 'doc' && Array.isArray(doc.content) && doc.content.length > 0 && doc.content.length <= 128,
    'Enter 1 to 128 paragraphs.',
  );
  let length = 0;
  for (const block of doc.content) {
    shape(block, ['type', 'content']);
    check(
      block.type === 'paragraph' && (!Object.hasOwn(block, 'content') || Array.isArray(block.content)),
      'Use paragraphs in a rich-text field.',
    );
    for (const run of block.content ?? []) {
      if (acceptField && run?.type === 'template_field') {
        shape(run, ['type', 'attrs', 'marks']);
        shape(run.attrs, ['key']);
        check(validFieldKey(run.attrs.key), 'Invalid inline field key.');
        acceptField(run.attrs.key);
      } else {
        shape(run, ['type', 'text', 'marks']);
        check(run.type === 'text' && typeof run.text === 'string', 'Invalid text.');
        length += run.text.length;
        check(length <= 16000, 'Rich text is limited to 16,000 characters.');
      }
      if (Object.hasOwn(run, 'marks')) {
        check(Array.isArray(run.marks) && run.marks.length <= 2, 'Invalid text formatting.');
        const seen = new Set();
        for (const mark of run.marks) {
          shape(mark, ['type']);
          check(['strong', 'em'].includes(mark.type) && !seen.has(mark.type), 'Use bold or italic text.');
          seen.add(mark.type);
        }
      }
    }
  }
  return schema.nodeFromJSON(doc).toJSON();
}

export function validateTemplate(template) {
  shape(template, ['version', 'title', 'blocks', 'rules']);
  check(template.version === 1, 'Unsupported template version.');
  label(template.title, 'title');
  check(
    Array.isArray(template.blocks) && template.blocks.length > 0 && template.blocks.length <= 64,
    'Use 1 to 64 blocks.',
  );
  const keys = new Set(),
    inline = [];
  const kinds = new Map();
  const computed = new Map();
  for (const block of template.blocks) {
    if (block?.type === 'prose') {
      shape(block, ['type', 'document']);
      rich(block.document, (key) => {
        check(inline.length < 128, 'Use up to 128 inline fields per template.');
        inline.push(key);
      });
      continue;
    }
    check(['field', 'reference', 'computed'].includes(block?.type), 'Unknown template block.');
    check(validFieldKey(block.key), 'Use a lowercase field key with letters, numbers or underscores.');
    if (block.type === 'reference') {
      shape(block, ['type', 'key', 'editable']);
      check(!Object.hasOwn(block, 'editable') || typeof block.editable === 'boolean', 'Choose whether the repeated answer is editable.');
      continue;
    }
    if (block.type === 'computed') {
      shape(block, ['type', 'key', 'label', 'parts', 'resolver']);
      label(block.label, 'computed value label');
      check(!Object.hasOwn(block, 'resolver') || validFieldKey(block.resolver), 'Choose a named computed value resolver.');
      check(!computed.has(block.key), 'Each computed value needs a unique key.');
      check(Array.isArray(block.parts) && block.parts.length > 0 && block.parts.length <= 16,
        'Use 1 to 16 parts per computed value.');
      for (const part of block.parts) {
        if (part?.type === 'text') {
          shape(part, ['type', 'text']);
          check(typeof part.text === 'string' && part.text.length <= 500 && !/[\r\n]/.test(part.text),
            'Use a single line of up to 500 characters per text part.');
        } else {
          shape(part, ['type', 'key']);
          check(part.type === 'value' && validFieldKey(part.key), 'Choose a value for this computed part.');
        }
      }
      computed.set(block.key, block);
      continue;
    }
    shape(block, ['type', 'key', 'label', 'kind', 'required', 'validator', ...(block.kind === 'choice' ? ['choices'] : [])]);
    label(block.label, 'field label');
    check(
      typeof block.kind === 'string' && Object.hasOwn(answerKinds, block.kind) && typeof block.required === 'boolean',
      'Invalid field settings.',
    );
    check(!keys.has(block.key), 'Each field needs a unique key.');
    check(!Object.hasOwn(block, 'validator') || validFieldKey(block.validator), 'Choose a named application check.');
    if (block.kind === 'choice') {
      const choices = block.choices;
      check(Array.isArray(choices) && choices.length >= 2 && choices.length <= 30,
        'Enter 2 to 30 choices for “' + block.label + '”.');
      check(choices.every((choice) => typeof choice === 'string' && choice.length > 0 && choice.length <= 160
        && choice === choice.trim() && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(choice)),
      'Use a single line of up to 160 characters for each choice in “' + block.label + '”.');
      check(new Set(choices).size === choices.length, 'Enter distinct choices for “' + block.label + '”.');
    }
    keys.add(block.key);
    kinds.set(block.key, block.kind);
  }
  const inlineSource = (key) => computed.has(key) || (kinds.has(key) && kinds.get(key) !== 'rich');
  check(
    inline.every(inlineSource),
    'Inline fields require an existing single-line answer or computed value.',
  );
  for (const [key, block] of computed) {
    check(!keys.has(key), 'Computed values and answer fields need different keys.');
    for (const part of block.parts) {
      check(part.type === 'text' || inlineSource(part.key),
        'Computed value “' + block.label + '” needs an existing single-line answer or computed value.');
    }
  }
  computationOrder(computed);
  check(keys.size > 0, 'Add at least one field.');
  check(
    template.blocks.every((b) => b.type !== 'reference' || keys.has(b.key)),
    'Choose an existing field for every reference.',
  );
  if (Object.hasOwn(template, 'rules')) {
    check(Array.isArray(template.rules) && template.rules.length <= 64, 'Use up to 64 answer rules.');
    for (const rule of template.rules) {
      shape(rule, ['field', 'other', 'operator']);
      check(typeof rule.operator === 'string' && Object.hasOwn(comparisonLabels, rule.operator),
        'Choose a supported answer comparison.');
      check(rule.field !== rule.other && supportsComparison(rule.operator, kinds.get(rule.field), kinds.get(rule.other)),
        'Choose two different answer fields with types that support this comparison.');
    }
  }
  return template;
}

function computationOrder(computed) {
  const active = new Set(), done = new Set(), order = [];
  function visit(block) {
    if (done.has(block.key)) return;
    check(!active.has(block.key), 'Computed values cannot depend on each other in a cycle.');
    active.add(block.key);
    for (const part of block.parts) {
      if (part.type === 'value' && computed.has(part.key)) visit(computed.get(part.key));
    }
    active.delete(block.key);
    done.add(block.key);
    order.push(block);
  }
  for (const block of computed.values()) visit(block);
  return order;
}

function* computation(template, answers) {
  const computed = new Map(template.blocks.filter((b) => b.type === 'computed').map((b) => [b.key, b]));
  const values = new Map(), overflow = new Set(), deferred = new Set();
  for (const block of computationOrder(computed)) {
    let text = '', pending = false, tooLong = false, dependsOnDeferred = false;
    for (const part of block.parts) {
      const value = part.type === 'text' ? part.text
        : computed.has(part.key) ? values.get(part.key) : answerText(answers[part.key]);
      if (part.type === 'value' && overflow.has(part.key)) {
        tooLong = true;
        continue;
      }
      if (part.type === 'value' && (value === undefined || (!computed.has(part.key) && value === ''))) pending = true;
      if (part.type === 'value' && deferred.has(part.key)) dependsOnDeferred = true;
      if (!tooLong) text += value ?? '';
      if (text.length > 4000) tooLong = true;
    }
    if (pending) {
      if (dependsOnDeferred) deferred.add(block.key);
      continue;
    }
    if (tooLong) overflow.add(block.key);
    else {
      const value = block.resolver ? yield { block, text } : text;
      if (value === undefined) deferred.add(block.key);
      else values.set(block.key, value);
    }
  }
  return { values, overflow, deferred };
}

// Use the same evaluation order in the browser, including the preview of
// ordinary values that do not depend on a server result.
export function evaluateComputedValues(template, answers) {
  const steps = computation(template, answers);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export async function resolveComputedValues(template, answers, resolve) {
  const steps = computation(template, answers);
  let step = steps.next();
  while (!step.done) {
    const { block, text } = step.value;
    step = steps.next(await resolve(block, text));
  }
  return step.value;
}

export const comparisonLabels = Object.freeze({
  matches: 'Must match',
  differs: 'Must differ from',
  onOrAfter: 'Date on or after',
  atLeast: 'Number greater than or equal to',
});

export function supportsComparison(operator, left, right) {
  const dateCompatible = (kind) => kind === 'text' || kind === 'date';
  if (operator === 'onOrAfter') return dateCompatible(left) && dateCompatible(right);
  if (operator === 'atLeast') return left === 'number' && right === 'number';
  const exactText = (kind) => dateCompatible(kind) || kind === 'choice';
  return (exactText(left) && exactText(right)) || (left === right && (left === 'number' || left === 'boolean'));
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function answerError(field, message) {
  throw Object.assign(new InputError(message), { field });
}

function compareAnswers(template, answers, fields) {
  const labels = new Map(fields.map((field) => [field.key, field.label]));
  for (const { field, other, operator } of template.rules ?? []) {
    const value = answers[field], reference = answers[other];
    if (value === undefined || value === '') continue;
    const name = labels.get(field), otherName = labels.get(other);
    if (reference === undefined || reference === '') {
      answerError(other, 'Complete “' + otherName + '” to check “' + name + '”.');
    }
    if (operator === 'onOrAfter') {
      for (const key of [other, field]) {
        if (!validDate(answers[key])) answerError(key, 'Enter a valid date in YYYY-MM-DD format for “' + labels.get(key) + '”.');
      }
      if (value < reference) answerError(field, '“' + name + '” must be on or after “' + otherName + '”.');
    } else if (operator === 'atLeast' && value < reference) {
      answerError(field, '“' + name + '” must be greater than or equal to “' + otherName + '”.');
    } else if (operator === 'matches' && value !== reference) {
      answerError(field, '“' + name + '” must exactly match “' + otherName + '”.');
    } else if (operator === 'differs' && value === reference) {
      answerError(field, '“' + name + '” must differ from “' + otherName + '”.');
    }
  }
}

export function validateAnswers(template, answers, submitting) {
  const fields = template.blocks.filter((b) => b.type === 'field');
  shape(
    answers,
    fields.map((b) => b.key),
  );
  for (const field of fields) {
    let text = '';
    if (Object.hasOwn(answers, field.key)) {
      const value = answers[field.key];
      if (field.kind === 'text') {
        check(
          typeof value === 'string' && value.length <= 4000 && !/[\r\n]/.test(value),
          field.label + ' needs a single line of up to 4,000 characters.',
        );
        text = value;
      } else if (field.kind === 'rich') {
        const doc = rich(value);
        text = doc.content.flatMap((p) => (p.content ?? []).map((t) => t.text)).join('');
      } else if (field.kind === 'choice') {
        if (!field.choices.includes(value)) answerError(field.key, 'Choose a listed answer for “' + field.label + '”.');
        text = value;
      } else {
        const valid = field.kind === 'number' ? Number.isFinite(value)
          : field.kind === 'date' ? validDate(value) : typeof value === 'boolean';
        if (!valid) {
          const hint = field.kind === 'number' ? 'a finite number'
            : field.kind === 'date' ? 'a valid date from year 0001 through 9999' : 'Yes or No';
          answerError(field.key, 'Enter ' + hint + ' for “' + field.label + '”.');
        }
        text = answerText(value);
      }
    }
    if (submitting && field.required && !text.trim()) {
      answerError(field.key, 'Complete the required field “' + field.label + '”.');
    }
  }
  if (submitting && template.rules?.length) compareAnswers(template, answers, fields);
}

export function renderResponse(template, answers, computed) {
  validateTemplate(template);
  validateAnswers(template, answers, true);
  const { values, overflow, deferred } = computed ?? evaluateComputedValues(template, answers);
  check(!deferred.size, 'Application-computed values require an authorized server evaluation.');
  if (overflow.size) {
    const block = template.blocks.find(({ key }) => overflow.has(key));
    throw new InputError('Computed value “' + block.label + '” exceeds 4,000 characters.');
  }
  const heading = (text, level) => ({ ...paragraph(text), type: 'heading', attrs: { level } });
  const content = [heading(template.title, 1)];
  let size = 0;
  for (const block of template.blocks) {
    if (block.type === 'prose') {
      const resolved = resolveTemplateFields(block.document, (key) => values.get(key) ?? answerText(answers[key]) ?? '');
      size += JSON.stringify(resolved.content).length;
      check(size <= 1_000_000, 'Completed document exceeds the output limit.');
      content.push(...resolved.content);
      continue;
    }
    if (block.type !== 'reference') content.push(heading(block.label, 2));
    const value = values.get(block.key) ?? answers[block.key];
    const paragraphs = value?.content ?? documentOf(answerText(value)).content;
    size += JSON.stringify(paragraphs).length;
    check(size <= 1_000_000, 'Repeated answers exceed the completed document limit.');
    content.push(...paragraphs);
  }
  return schema.nodeFromJSON({ type: 'doc', content }).toJSON();
}

export const initialTemplate = () => ({
  version: 1,
  title: 'Research handoff',
  blocks: [
    {
      type: 'prose',
      document: documentOf('Record the findings another researcher needs to reproduce your work.'),
    },
    { type: 'field', key: 'study', label: 'Study title', kind: 'text', required: true },
    { type: 'field', key: 'findings', label: 'Findings', kind: 'rich', required: true },
  ],
});
