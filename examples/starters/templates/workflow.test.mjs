import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from './server.mjs';
import { createEditor, composeExtensions, createHistoryPlugin, undo, redo } from 'fountainjs-editor';
import { NodeSelection, Selection, Schema, textPointToPosition } from 'fountainjs-editor/core';
import { templateFieldExtension, resolveTemplateFields } from './inline-fields.mjs';
import { initialTemplate, documentOf, renderResponse, validateTemplate, validateAnswers, evaluateComputedValues, InputError } from './model.mjs';

test('computed text follows dependencies and is derived from validated answers on submission', () => {
  const template = initialTemplate();
  template.blocks[0].document.content[0].content.push(
    { type: 'template_field', attrs: { key: 'handoff' }, marks: [{ type: 'strong' }] },
  );
  const badge = {
    type: 'computed', key: 'badge', label: 'Study badge',
    parts: [{ type: 'text', text: 'Study ' }, { type: 'value', key: 'study' }],
  };
  const handoff = {
    type: 'computed', key: 'handoff', label: 'Handoff reference',
    parts: [{ type: 'value', key: 'badge' }, { type: 'text', text: ' / Lab' }],
  };
  template.blocks.push(handoff, badge);
  validateTemplate(template);
  assert.equal(evaluateComputedValues(template, {}).values.size, 0);
  const answers = { study: 'OPTICS-17', findings: documentOf('Reproduced') };
  const { values } = evaluateComputedValues(template, answers);
  assert.equal(values.get('handoff'), 'Study OPTICS-17 / Lab');
  const document = renderResponse(template, answers);
  assert.deepEqual(document.content[1].content.at(-1), {
    type: 'text', text: 'Study OPTICS-17 / Lab', marks: [{ type: 'strong' }],
  });
  assert.throws(() => renderResponse(template, { ...answers, handoff: 'Forged' }), /Unexpected document property/);
  assert.deepEqual(evaluateComputedValues(template, { ...answers, study: 'x'.repeat(4000) }).overflow,
    new Set(['badge', 'handoff']));
  assert.throws(() => renderResponse(template, { ...answers, study: 'x'.repeat(4000) }), /exceeds 4,000 characters/);

  badge.parts[1].key = 'findings';
  assert.throws(() => validateTemplate(template), /existing single-line answer or computed value/);
  badge.parts[1].key = 'handoff';
  assert.throws(() => validateTemplate(template), /depend on each other in a cycle/);
});

test('a custom nested schema can insert, undo, redo and resolve inline fields without a DOM', () => {
  const kit = composeExtensions([
    {
      name: 'laboratory',
      nodes: {
        doc: { content: 'section+' },
        section: { content: 'caption+', attrs: { ref: { default: '' } } },
        caption: { content: 'inline*' },
        text: { group: 'inline' },
      },
      marks: { em: {} },
    },
    templateFieldExtension,
  ]);
  const spec = kit.schema;
  const document = {
    type: 'doc',
    content: [
      {
        type: 'section',
        attrs: { ref: 'figure-3' },
        content: [
          {
            type: 'caption',
            content: [{ type: 'text', text: 'Before SAMPLE after', marks: [{ type: 'em' }] }],
          },
          { type: 'caption' },
        ],
      },
    ],
  };
  let mapping;
  const editor = createEditor({
    schema: spec,
    content: document,
    plugins: [createHistoryPlugin()],
    onUpdate: (_state, tr) => {
      if (tr.docChanged) mapping = tr.mapping;
    },
  });
  try {
    const select = (s) => editor.dispatch(editor.createTransaction().setSelection(s));
    select(new Selection([0, 0, 0], 7, 13));
    const earlier = textPointToPosition(editor.state.doc, [0, 0, 0], 3),
      later = textPointToPosition(editor.state.doc, [0, 0, 0], 17);
    assert.equal(kit.commands.insertTemplateField(editor, 'instrument'), true);
    assert.equal(mapping.map(earlier), earlier);
    assert.equal(mapping.map(later), textPointToPosition(editor.state.doc, [0, 0, 2], 4));
    const authored = editor.getJSON();
    assert.equal(authored.content[0].content[0].content[1].type, 'template_field');
    assert.equal(undo(editor), true);
    assert.deepEqual(editor.getJSON(), document);
    assert.equal(redo(editor), true);
    assert.deepEqual(editor.getJSON(), authored);
    const result = resolveTemplateFields(authored, () => '<scope & 2>');
    new Schema(spec).nodeFromJSON(result);
    assert.deepEqual(result.content[0].content[0].content[1], {
      type: 'text',
      text: '<scope & 2>',
      marks: [{ type: 'em' }],
    });
    assert.deepEqual(result.content[0].attrs, { ref: 'figure-3' });
    assert.equal(resolveTemplateFields(authored, () => '').content[0].content[0].content.length, 2);
    assert.throws(() => resolveTemplateFields(authored, () => undefined), /text answer/);
    assert.equal(kit.commands.insertTemplateField(editor, 'bad key'), false);
    select(new NodeSelection(editor.state.doc, [0, 1]));
    assert.equal(kit.commands.insertTemplateField(editor, 'empty_caption'), true);
    assert.equal(editor.getJSON().content[0].content[1].content[0].attrs.key, 'empty_caption');
    const mixed = {
      type: 'caption',
      content: [
        { type: 'text', text: 'AA x', marks: [{ type: 'em' }] },
        { type: 'text', text: 'y BB' },
      ],
    };
    editor.dispatch(
      editor.createTransaction().replaceNode([0, 0], [editor.state.schema.nodeFromJSON(mixed)]),
    );
    select(Selection.range([0, 0, 0], 3, [0, 0, 1], 1));
    assert.equal(kit.commands.insertTemplateField(editor, 'instrument'), true);
    const formatted = resolveTemplateFields(editor.getJSON(), () => 'Ω').content[0].content[0];
    assert.deepEqual(
      formatted.content.map((run) => run.text),
      ['AA ', 'Ω', ' BB'],
    );
    assert.deepEqual(formatted.content[1].marks, [{ type: 'em' }]);
  } finally {
    editor.destroy();
  }
});

test('inline substitutions use declared single-line answers and enforce the completed output limit', () => {
  const template = initialTemplate(),
    slot = { type: 'template_field', attrs: { key: 'study' } };
  const paragraph = template.blocks[0].document.content[0];
  paragraph.content = [{ type: 'text', text: 'Study ' }, slot, { type: 'text', text: ' completed.' }];
  const answers = { study: 'α', findings: documentOf('Reviewed') };
  const result = renderResponse(template, answers);
  assert.equal(result.content[1].content.map((n) => n.text).join(''), 'Study α completed.');
  assert.equal(JSON.stringify(result).includes('template_field'), false);
  assert.throws(
    () =>
      renderResponse(template, {
        ...answers,
        findings: { type: 'doc', content: [{ type: 'paragraph', content: [slot] }] },
      }),
    /Unexpected document property|Invalid text/,
  );
  slot.attrs.key = 'findings';
  assert.throws(() => validateTemplate(template), /single-line/);
  slot.attrs.key = 'missing';
  assert.throws(() => validateTemplate(template), /single-line/);
  slot.attrs.key = 'study';
  paragraph.content = Array(129).fill(slot);
  assert.throws(() => validateTemplate(template), /128 inline/);
  paragraph.content = Array(128).fill(slot);
  assert.throws(() => renderResponse(template, { ...answers, study: '"'.repeat(4000) }), /output limit/);
});

test('existing invitation links survive a SQLite upgrade and can be revoked', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fountain-template-upgrade-'));
  const file = join(directory, 'workspace.sqlite');
  const db = new DatabaseSync(file);
  const authorKey = 'a'.repeat(43),
    key = 'b'.repeat(43);
  const templateId = '11111111-1111-1111-1111-111111111111',
    id = '22222222-2222-2222-2222-222222222222';
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const source = JSON.stringify(initialTemplate());
  db.exec(
    'CREATE TABLE templates(id TEXT PRIMARY KEY, owner TEXT NOT NULL, revision INTEGER NOT NULL, document TEXT NOT NULL); CREATE TABLE responses(id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES templates(id), respondent TEXT NOT NULL, template_revision INTEGER NOT NULL, template TEXT NOT NULL, revision INTEGER NOT NULL, answers TEXT NOT NULL, submitted INTEGER NOT NULL DEFAULT 0)',
  );
  db.prepare('INSERT INTO templates VALUES(?,?,1,?)').run(templateId, digest(authorKey), source);
  db.prepare('INSERT INTO responses VALUES(?,?,?,1,?,1,?,0)').run(
    id,
    templateId,
    digest(key),
    source,
    JSON.stringify({ study: 'Saved before upgrade' }),
  );
  db.close();
  const server = createWorkspace(file, directory);
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port + '/api/responses/' + id;
    const headers = { Authorization: 'Bearer ' + key };
    const draft = await fetch(url, { headers });
    assert.equal(draft.status, 200);
    assert.equal((await draft.json()).answers.study, 'Saved before upgrade');
    assert.equal(
      (await fetch(url + '/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + authorKey } }))
        .status,
      200,
    );
    assert.equal((await fetch(url, { headers })).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test('published revisions, protected prose, private rich drafts, bindings and durable submissions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fountain-template-')),
    database = join(directory, 'records.sqlite');
  let server, base;
  const start = async () => {
    server = createWorkspace(database, directory);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  };
  const stop = () => new Promise((resolve) => server.close(resolve));
  async function send(path, method = 'GET', key, data, expected = 200) {
    const response = await fetch(base + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, expected, result.error);
    return result;
  }
  try {
    await start();
    const template = initialTemplate();
    template.blocks.push({ type: 'reference', key: 'findings', editable: true });
    const invalid = structuredClone(template);
    invalid.blocks.at(-1).editable = 'yes';
    await send('templates', 'POST', null, invalid, 422);
    const author = await send('templates', 'POST', null, template),
      path = 'templates/' + author.id;
    const invite = () => send(path + '/invite', 'POST', author.key, { revision: 1 });
    const first = await invite(),
      second = await invite(),
      response = 'responses/' + first.id;
    const other = await send('templates', 'POST', null, initialTemplate());
    await send(path, 'GET', first.key, undefined, 404);
    await send(response, 'GET', other.key, undefined, 404);
    await send(response, 'GET', second.key, undefined, 404);
    await send(response, 'GET', author.key, undefined, 404);
    const revised = structuredClone(template);
    revised.title = 'Revised protocol';
    revised.blocks.at(-1).editable = false;
    await send(path, 'PUT', author.key, { revision: 1, template: revised });
    await send(path, 'PUT', author.key, { revision: 1, template }, 409);
    await send(path + '/invite', 'POST', author.key, { revision: 1 }, 409);
    await send(path + '/invite', 'POST', author.key, { revision: 2, label: 'x'.repeat(121) }, 422);
    const newer = await send(path + '/invite', 'POST', author.key, { revision: 2, label: 'North lab' });
    assert.deepEqual((await send('responses/' + newer.id, 'GET', newer.key)).template, revised);
    const invitation = 'responses/' + newer.id;
    await send(invitation, 'PUT', newer.key, { revision: 1, answers: { study: 'Private draft' } });
    const issued = await send(path, 'GET', author.key);
    assert.deepEqual(
      issued.invitations.find((item) => item.id === newer.id),
      { id: newer.id, label: 'North lab', templateRevision: 2, revoked: 0 },
    );
    await send(invitation + '/revoke', 'POST', newer.key, undefined, 404);
    await send(invitation + '/revoke', 'POST', other.key, undefined, 404);
    await send(invitation + '/revoke', 'POST', author.key);
    await send(invitation + '/revoke', 'POST', author.key);
    await send(invitation, 'GET', author.key, undefined, 404);
    await send(invitation, 'GET', newer.key, undefined, 404);
    await send(invitation, 'PUT', newer.key, { revision: 2, answers: {} }, 404);
    await send(invitation + '/submit', 'POST', newer.key, { revision: 2, answers: {} }, 404);
    const draft = { study: 'Cohort study', findings: documentOf('Reproduced') };
    draft.findings.content[0].content[0].marks = [{ type: 'strong' }];
    await send(response, 'PUT', first.key, { revision: 1, answers: draft, template: revised }, 422);
    await send(response + '/submit', 'POST', first.key, { revision: 1, answers: {} }, 422);
    await send(response, 'PUT', first.key, { revision: 1, answers: { unknown: 'value' } }, 422);
    await send(
      response,
      'PUT',
      first.key,
      { revision: 1, answers: { findings: { type: 'doc', content: [{ type: 'image' }] } } },
      422,
    );
    assert.equal((await send(response, 'GET', first.key)).revision, 1);
    const competing = await Promise.all(
      [1, 2].map(() =>
        fetch(base + '/api/' + response, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + first.key },
          body: JSON.stringify({ revision: 1, answers: draft }),
        }),
      ),
    );
    assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409]);
    await stop();
    await start();
    let saved = await send(response, 'GET', first.key);
    assert.deepEqual(saved.answers, draft);
    assert.deepEqual(saved.template, template);
    await send(response + '/submit', 'POST', first.key, { revision: 2, answers: draft });
    await send(response, 'PUT', first.key, { revision: 3, answers: {} }, 409);
    await stop();
    await start();
    await send(invitation, 'GET', newer.key, undefined, 404);
    await send(response + '/revoke', 'POST', author.key);
    await send(response, 'GET', first.key, undefined, 404);
    saved = await send(response, 'GET', author.key);
    assert.equal(saved.submitted, true);
    assert.equal(saved.templateRevision, 1);
    assert.equal(saved.document.content[0].content[0].text, template.title);
    assert.deepEqual(
      saved.document.content.filter((p) => p.content?.[0]?.text === 'Reproduced'),
      [...draft.findings.content, ...draft.findings.content],
    );
    assert.equal((await send(path, 'GET', author.key)).responses.length, 1);
    assert.deepEqual((await send('responses/' + second.id, 'GET', second.key)).answers, {});
  } finally {
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test('named application checks guard submissions without blocking drafts or saved readers', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fountain-template-check-'));
  const database = join(directory, 'records.sqlite');
  const validationStarted = Promise.withResolvers();
  const finishValidation = Promise.withResolvers();
  const validators = {
    active_study_v1: {
      label: 'Active study',
      async validate({ value, answers }) {
        if (value === 'IN-FLIGHT') {
          validationStarted.resolve();
          await finishValidation.promise;
          return;
        }
        if (value !== 'OPTICS-17') return 'Choose an active study.';
        // Host code receives a disposable snapshot, rather than the object persisted by the workspace.
        answers.study = 'Changed by validator';
      },
    },
  };
  let server, base;
  async function start(options) {
    server = createWorkspace(database, directory, options);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api/';
  }
  const stop = () => new Promise((resolve) => server.close(resolve));
  async function send(path, method = 'GET', key, body, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, expected, result.error);
    return result;
  }
  try {
    await start({ validators });
    assert.deepEqual((await send('workspace')).validators, [{ id: 'active_study_v1', label: 'Active study' }]);
    const template = initialTemplate();
    template.blocks[1].validator = 'unknown_v1';
    await send('templates', 'POST', undefined, template, 422);
    template.blocks[1].validator = 'active_study_v1';
    const author = await send('templates', 'POST', undefined, template);
    const authorPath = 'templates/' + author.id;
    const invite = () => send(authorPath + '/invite', 'POST', author.key, { revision: 1 });
    const draft = await invite(), pending = await invite(), racing = await invite();
    const draftPath = 'responses/' + draft.id;
    const answers = { study: 'CLOSED-12', findings: documentOf('Calibration confirmed') };
    await send(draftPath, 'PUT', draft.key, { revision: 1, answers });
    assert.deepEqual(await send(draftPath + '/submit', 'POST', draft.key, { revision: 2, answers }, 422), {
      error: 'Choose an active study.', field: 'study',
    });
    assert.equal((await send(draftPath, 'GET', draft.key)).revision, 2);
    answers.study = 'OPTICS-17';
    await send(draftPath + '/submit', 'POST', draft.key, { revision: 2, answers });
    assert.deepEqual((await send(draftPath, 'GET', author.key)).answers, answers);

    const racePath = 'responses/' + racing.id;
    const inFlight = send(racePath + '/submit', 'POST', racing.key, {
      revision: 1, answers: { ...answers, study: 'IN-FLIGHT' },
    }, 409);
    try {
      assert.equal(await Promise.race([validationStarted.promise.then(() => true), inFlight.then(() => false)]), true);
      await send(racePath + '/revoke', 'POST', author.key);
    } finally {
      finishValidation.resolve();
      await inFlight;
    }
    await send(racePath, 'GET', author.key, undefined, 404);
    await stop();
    await start();
    const pendingPath = 'responses/' + pending.id;
    await send(pendingPath, 'PUT', pending.key, { revision: 1, answers });
    await send(pendingPath + '/submit', 'POST', pending.key, { revision: 2, answers }, 503);
    await send(authorPath + '/invite', 'POST', author.key, { revision: 1 }, 503);
    assert.equal((await send(pendingPath, 'GET', pending.key)).submitted, false);
    const read = await send(draftPath, 'GET', author.key);
    assert.deepEqual(read.document, renderResponse(template, answers));
  } finally {
    finishValidation.resolve();
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test('application computations preview authorized drafts and freeze the submitted document', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fountain-template-resolver-'));
  const database = join(directory, 'records.sqlite');
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  let calls = 0, server, base;
  const resolvers = {
    study_v1: { label: 'Study registry', async resolve({ text }) {
      calls++;
      if (text === 'waiting') { started.resolve(); await resume.promise; }
      return text === 'invalid' ? { value: text } : text.trim().toUpperCase();
    } },
  };
  async function start(options) {
    server = createWorkspace(database, directory, options);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api/';
  }
  const stop = () => new Promise((resolve) => server.close(resolve));
  async function send(path, method = 'GET', key, data, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, expected, result.error);
    return result;
  }
  try {
    await start({ resolvers });
    assert.deepEqual((await send('workspace')).resolvers, [{ id: 'study_v1', label: 'Study registry' }]);
    const template = initialTemplate();
    template.blocks.push(
      { type: 'computed', key: 'code', label: 'Study code', resolver: 'unknown_v1', parts: [{ type: 'value', key: 'study' }] },
      { type: 'computed', key: 'ref', label: 'Reference', parts: [{ type: 'text', text: 'Lab ' }, { type: 'value', key: 'code' }] },
    );
    template.blocks[0].document.content[0].content.push({ type: 'template_field', attrs: { key: 'ref' } });
    await send('templates', 'POST', undefined, template, 422);
    template.blocks[3].resolver = 'study_v1';
    const owner = await send('templates', 'POST', undefined, template);
    const invite = () => send('templates/' + owner.id + '/invite', 'POST', owner.key, { revision: 1 });
    const draft = await invite(), revoked = await invite(), pending = await invite();
    const path = 'responses/' + draft.id;
    const answers = { study: ' optics-17 ', findings: documentOf('Calibration confirmed') };
    const data = { revision: 1, answers };
    await send(path + '/preview', 'POST', owner.key, data, 404);
    await send(path + '/preview', 'POST', draft.key, { ...data, answers: { ...answers, code: 'forged' } }, 422);
    assert.equal(calls, 0);
    assert.deepEqual(await send(path + '/preview', 'POST', draft.key, data), {
      values: [['code', 'OPTICS-17'], ['ref', 'Lab OPTICS-17']], overflow: [],
    });
    assert.deepEqual((await send(path, 'GET', draft.key)).answers, {});
    await send(path + '/submit', 'POST', draft.key, { ...data, answers: { ...answers, study: 'invalid' } }, 503);
    assert.equal((await send(path, 'GET', draft.key)).revision, 1);
    await send(path + '/submit', 'POST', draft.key, data);
    const saved = await send(path, 'GET', owner.key);
    assert.match(JSON.stringify(saved.document), /Lab OPTICS-17/);
    assert.deepEqual(saved.answers, answers);
    await send(path + '/preview', 'POST', draft.key, data, 409);

    const racePath = 'responses/' + revoked.id;
    const preview = send(racePath + '/preview', 'POST', revoked.key, { ...data, answers: { ...answers, study: 'waiting' } }, 409);
    try {
      assert.equal(await Promise.race([started.promise.then(() => true), preview.then(() => false)]), true);
      await send(racePath + '/revoke', 'POST', owner.key);
    } finally {
      resume.resolve();
      await preview;
    }
    await stop();
    await start();
    assert.deepEqual(await send(path, 'GET', owner.key), saved);
    const pendingPath = 'responses/' + pending.id;
    await send(pendingPath + '/submit', 'POST', pending.key, data, 503);
    await send(pendingPath, 'PUT', pending.key, data);
    assert.equal((await send(pendingPath, 'GET', pending.key)).submitted, false);
  } finally {
    resume.resolve();
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test('host accounts control ownership, assignments, forwarding and account changes across restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fountain-account-')),
    db = join(dir, 'records.sqlite');
  const sessions = new Map([
    ['owner-session', { id: 'tenant-A:owner', canCreateTemplates: true }],
    ['worker-session', { id: 'tenant-A:worker' }],
    ['other-session', { id: 'tenant-B:worker', canCreateTemplates: true }],
  ]);
  const accounts = {
    authenticate: (req) => sessions.get(req.headers.cookie?.split('sid=')[1]),
    resolveRecipient: (author, handle) =>
      author === 'tenant-A:owner' && handle === 'worker' ? 'tenant-A:worker' : null,
  };
  let server, base;
  const start = async (options) => {
    server = createWorkspace(db, dir, options);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = 'http://127.0.0.1:' + server.address().port;
  };
  const stop = () => new Promise((r) => server.close(r));
  async function call(path, method, session, data, expected = 200, extra = {}) {
    const res = await fetch(base + '/api/' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Fountain-Workspace': '1',
        ...(session ? { Cookie: 'sid=' + session } : {}),
        ...extra,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const result = await res.json();
    assert.equal(res.status, expected, result.error);
    return result;
  }
  const owner = 'owner-session',
    worker = 'worker-session',
    other = 'other-session';
  try {
    await start();
    const legacy = await call('templates', 'POST', null, initialTemplate());
    await stop();
    await start({ accounts });
    await call('workspace', 'GET', null, undefined, 401);
    await call('templates/' + legacy.id, 'GET', owner, undefined, 404, {
      Authorization: 'Bearer ' + legacy.key,
    });
    await call('templates', 'POST', worker, initialTemplate(), 403);
    await call('templates', 'POST', owner, initialTemplate(), 403, { 'X-Fountain-Workspace': '' });
    await call('templates', 'POST', owner, initialTemplate(), 403, { Origin: 'https://other.example' });
    const doc = await call('templates', 'POST', owner, initialTemplate());
    assert.deepEqual(Object.keys(doc), ['id']);
    const path = 'templates/' + doc.id;
    await call(path + '/invite', 'POST', owner, { revision: 1, recipient: 'unavailable' }, 422);
    const assignment = await call(path + '/invite', 'POST', owner, { revision: 1, recipient: 'worker' });
    assert.equal(assignment.key, undefined);
    const response = 'responses/' + assignment.id;
    const mine = await call('documents', 'GET', worker);
    assert.deepEqual(mine.templates, []);
    assert.equal(mine.responses[0].id, assignment.id);
    assert.deepEqual(await call('documents', 'GET', other), { templates: [], responses: [] });
    await call(path, 'GET', worker, undefined, 404);
    await call(response, 'GET', other, undefined, 404);
    await call(response, 'GET', owner, undefined, 404);
    const answers = { study: 'Signed in', findings: documentOf('Reviewed') };
    await call(response, 'PUT', worker, { revision: 1, answers });
    sessions.delete(worker);
    await call(response, 'GET', worker, undefined, 401);
    sessions.set('new-session', { id: 'tenant-A:worker' });
    await stop();
    await start({ accounts });
    assert.deepEqual((await call(response, 'GET', 'new-session')).answers, answers);
    await call(response + '/submit', 'POST', 'new-session', { revision: 2, answers });
    assert.equal((await call(response, 'GET', owner)).document.type, 'doc');
    await call(response + '/revoke', 'POST', other, undefined, 404);
    await call(response + '/revoke', 'POST', owner);
    await call(response, 'GET', 'new-session', undefined, 404);
    assert.deepEqual((await call('documents', 'GET', 'new-session')).responses, []);
    assert.equal((await call(response, 'GET', owner)).submitted, true);
    await stop();
    await start();
    await call(path, 'GET', null, undefined, 404, { Authorization: 'Bearer ' + legacy.key });
    assert.equal(
      (
        await call('templates/' + legacy.id, 'GET', null, undefined, 200, {
          Authorization: 'Bearer ' + legacy.key,
        })
      ).revision,
      1,
    );
  } finally {
    if (server?.listening) await stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('answer rules retain incomplete drafts and validate exact text and calendar dates on submission', () => {
  const template = initialTemplate();
  const first = template.blocks[1];
  first.required = false;
  template.blocks[2].required = false;
  const second = { ...first, key: 'second', label: 'Confirmation' };
  template.blocks.unshift(second); // A rule can refer to a later field.
  const rule = { field: 'second', other: 'study', operator: 'matches' };
  template.rules = [rule];
  validateTemplate(template);
  const answers = (value, other) => ({ second: value, study: other });
  const reject = (values, field) => assert.throws(() => renderResponse(template, values),
    (error) => error instanceof InputError && error.field === field);
  validateAnswers(template, answers('A', 'a'), false);
  renderResponse(template, {});
  for (const other of ['study', '  Study', 'e\u0301']) {
    const value = other === 'e\u0301' ? 'é' : 'Study';
    reject(answers(value, other), 'second');
  }
  reject({ second: 'present' }, 'study');
  renderResponse(template, answers(' A ', ' A '));
  rule.operator = 'differs';
  reject(answers('A', 'A'), 'second');
  renderResponse(template, answers('A', 'B'));
  rule.operator = 'onOrAfter';
  renderResponse(template, answers('2024-02-29', '2024-02-29'));
  renderResponse(template, answers('2024-03-01', '2024-02-29'));
  reject(answers('2024-02-28', '2024-02-29'), 'second');
  reject(answers('2024-02-29', '2023-02-29'), 'study');
  for (const invalid of ['2023-02-29', '2024-02-30', '2024-2-29', '0000-01-01', '2024-02-29 '])
    reject(answers(invalid, '2024-01-01'), 'second');
  for (const bad of [null, { ...rule, field: 'findings' }, { ...rule, other: 'gone' },
    { ...rule, other: 'second' }, { ...rule, operator: {} }, { ...rule, operator: 'unknown' },
    { ...rule, expression: 'unused' }]) {
    assert.throws(() => validateTemplate({ ...template, rules: [bad] }), InputError);
  }
  for (const bad of [null, {}, Array(65).fill(rule)])
    assert.throws(() => validateTemplate({ ...template, rules: bad }), InputError);
});

test('typed answers persist as JSON values and project consistently into repeated and computed text', async () => {
  const server = createWorkspace(':memory:', '.');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port + '/api/';
  async function send(path, method, key, data, status = 200) {
    const res = await fetch(origin + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    assert.equal(res.status, status, result.error);
    return result;
  }
  try {
    const template = initialTemplate();
    template.blocks[0].document.content[0].content.push({ type: 'text', text: ' Reading confirmed: ' },
      { type: 'template_field', attrs: { key: 'confirmed' } });
    template.blocks.push(
      { type: 'field', key: 'minimum', label: 'Minimum', kind: 'number', required: true },
      { type: 'field', key: 'observed', label: 'Observed', kind: 'number', required: true },
      { type: 'field', key: 'confirmed', label: 'Confirmed', kind: 'boolean', required: true },
      { type: 'field', key: 'recorded', label: 'Recorded', kind: 'date', required: true },
      { type: 'field', key: 'instrument', label: 'Instrument', kind: 'choice', choices: ['Gauge A', 'Gauge B & C'], required: true },
      { type: 'computed', key: 'summary', label: 'Summary', parts: [
        { type: 'value', key: 'observed' }, { type: 'text', text: ' / ' }, { type: 'value', key: 'confirmed' },
        { type: 'text', text: ' / ' }, { type: 'value', key: 'instrument' },
      ] },
      { type: 'reference', key: 'observed', editable: true },
    );
    template.rules = [{ field: 'observed', other: 'minimum', operator: 'atLeast' }];
    const wrongTypes = { ...template, rules: [{ ...template.rules[0], other: 'recorded' }] };
    await send('templates', 'POST', undefined, wrongTypes, 422);
    const invalid = structuredClone(template);
    const invalidField = invalid.blocks.find(({ key }) => key === 'instrument');
    for (const choices of [['Gauge A'], ['Gauge A', 'Gauge A'], ['Gauge A', 'Gauge\nB'], ['Gauge A', ' Gauge B']]) {
      invalidField.choices = choices;
      await send('templates', 'POST', undefined, invalid, 422);
    }
    const owner = await send('templates', 'POST', undefined, template);
    const invitation = await send('templates/' + owner.id + '/invite', 'POST', owner.key, { revision: 1 });
    const path = 'responses/' + invitation.id;
    const answers = { study: 'Sensor calibration', findings: documentOf('Reading held.'),
      minimum: -1.25, observed: 0, confirmed: false, recorded: '2024-02-29', instrument: 'Gauge B & C' };
    for (const [key, value] of [['observed', '0'], ['confirmed', 'false'], ['recorded', '2023-02-29'], ['observed', null]]) {
      const result = await send(path, 'PUT', invitation.key, { revision: 1, answers: { ...answers, [key]: value } }, 422);
      assert.equal(result.field, key);
    }
    for (const method of ['PUT', 'POST']) {
      const endpoint = method === 'PUT' ? path : path + '/submit';
      const rejected = await send(endpoint, method, invitation.key, { revision: 1, answers: { ...answers, instrument: 'Unoffered gauge' } }, 422);
      assert.equal(rejected.field, 'instrument');
      assert.match(rejected.error, /Choose a listed answer/);
    }
    assert.throws(() => validateAnswers(template, { ...answers, observed: Infinity }, false), /finite number/);
    assert.equal((await send(path, 'GET', invitation.key)).revision, 1);
    await send(path, 'PUT', invitation.key, { revision: 1, answers: { ...answers, observed: -2 } });
    const result = await send(path + '/submit', 'POST', invitation.key, { revision: 2, answers: { ...answers, observed: -2 } }, 422);
    assert.equal(result.field, 'observed');
    await send(path + '/submit', 'POST', invitation.key, { revision: 2, answers });
    const saved = await send(path, 'GET', owner.key);
    assert.deepEqual(saved.answers, answers);
    assert.match(JSON.stringify(saved.document), /Reading confirmed: .*No/);
    assert.ok(saved.document.content.some((block) => block.content?.[0]?.text === '0 / No / Gauge B & C'));
    assert.deepEqual(saved.document.content.at(-1).content, [{ type: 'text', text: '0' }]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
