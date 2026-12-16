import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', error => messages.push(error.message));
});
test.afterEach(async ({ page }, info) => {
  await info.attach('uncaught-application-errors', {
    body: JSON.stringify(errors.get(page) ?? []), contentType: 'application/json',
  });
  if (info.status === 'passed') expect(errors.get(page)).toEqual([]);
});

async function openStarter(page: Page, port: number) {
  const started = performance.now();
  await page.goto(`http://127.0.0.1:${port}/`);
  const editor = page.getByRole('textbox', { name: 'Starter editor', exact: true });
  await expect(editor).toBeEditable();
  return { editor, loadMs: Math.round(performance.now() - started) };
}

async function downloadAndReopen(page: Page, editor: Locator, info: TestInfo, saved: Locator, text: string) {
  const document = JSON.parse(await page.locator('details pre').innerText());
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download document', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('fountain-document.json');
  const path = info.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const envelope = JSON.parse(await readFile(path, 'utf8'));
  expect(envelope).toEqual({ format: 'fountainjs', version: 1, document });

  await page.reload();
  const opening = page.getByLabel('Open document');
  const status = page.locator('#file-status');
  const paragraph = editor.locator('p').first();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Unsaved draft.');
  await expect(paragraph).toContainText('Unsaved draft.');
  const draft = await paragraph.innerText();
  await opening.setInputFiles(path);
  await expect(status).toHaveText('Opened fountain-document.json.');
  await expect(saved).toHaveText(text);
  await expect(editor).not.toContainText('Unsaved draft.');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph).toHaveText(draft);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(saved).toHaveText(text);
  await opening.setInputFiles({ name: 'future.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...envelope, version: 999 })) });
  await expect(status).toContainText('Could not open the document.');
  await expect(saved).toHaveText(text);
  return envelope;
}

test('uses a custom block in the installed plain DOM starter', async ({ page }, info) => {
  const { editor, loadMs } = await openStarter(page, 4201);
  await editor.getByText('Edit this paragraph, then add a callout.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' My note');
  await expect(editor).toContainText('My note');
  const started = performance.now();
  await page.getByRole('button', { name: 'Insert callout', exact: true }).click();
  const callout = editor.locator('aside[data-callout]');
  await expect(callout).toHaveText('Write your callout here.');
  const insertMs = Math.round(performance.now() - started);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(callout).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await callout.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Evidence.');
  await expect(callout).toHaveText('Write your callout here. Evidence.');
  await page.getByText('Document JSON', { exact: true }).click();
  const json = page.locator('details pre');
  await expect(json).toContainText('Write your callout here. Evidence.');
  expect(JSON.parse(await json.innerText()).content[1]).toMatchObject({ type: 'callout' });
  const envelope = await downloadAndReopen(page, editor, info, callout, 'Write your callout here. Evidence.');
  // Hold just the file read so a real edit can arrive before a valid load.
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'slow.json') {
        await new Promise(resolve => document.addEventListener('finish-test-read', resolve, { once: true }));
      }
      return read.call(this);
    };
  });
  await page.getByLabel('Open document').setInputFiles({ name: 'slow.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)) });
  await expect(page.locator('#file-status')).toHaveText('Opening slow.json…');
  const paragraph = editor.locator('p').first();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Kept my latest edit.');
  await page.evaluate(() => document.dispatchEvent(new Event('finish-test-read')));
  await expect(page.locator('#file-status')).toContainText('The editor changed while reading the file.');
  await expect(paragraph).toContainText('Kept my latest edit.');
  await expect(callout).toHaveText('Write your callout here. Evidence.');
  await info.attach('local-run-times', { body: JSON.stringify({ loadMs, insertMs }), contentType: 'application/json' });
  await page.screenshot({ path: info.outputPath('plain-dom-starter.png'), fullPage: true });
});

test('edits and formats a document in the installed React starter', async ({ page }, info) => {
  const { editor, loadMs } = await openStarter(page, 4202);
  await editor.getByText('Edit this paragraph and try the toolbar.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Review');
  for (let index = 0; index < 6; index += 1) await page.keyboard.press('Shift+ArrowLeft');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(editor.locator('strong')).toHaveText('Review');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('strong')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.locator('strong')).toHaveText('Review');
  await page.getByText('Document JSON', { exact: true }).click();
  const json = page.locator('details pre');
  await expect(json).toContainText('"type": "strong"');
  expect(JSON.parse(await json.innerText()).content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: 'Review', marks: [expect.objectContaining({ type: 'strong' })] }),
  ]));
  await downloadAndReopen(page, editor, info, editor.locator('strong'), 'Review');
  await info.attach('local-run-times', { body: JSON.stringify({ loadMs }), contentType: 'application/json' });
  await page.screenshot({ path: info.outputPath('react-starter.png'), fullPage: true });
});

async function checkNotesHistory(page: Page, notes: Locator, phrase: string) {
  const group = page.getByRole('group', { name: 'Notes formatting' });
  const undo = group.getByRole('button', { name: 'Undo' });
  const redo = group.getByRole('button', { name: 'Redo' });
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(notes.locator('strong')).toHaveCount(0);
  await expect(notes).toContainText(phrase);
  await expect(group.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'false');
  await redo.press('Space');
  await expect(notes.locator('strong')).toHaveText(phrase);
  await expect(notes).toBeFocused();
  await expect(redo).toBeDisabled();
}

test('saves and reopens a release review in the installed Vue form starter', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:4205/');
  const title = page.getByRole('textbox', { name: 'Release', exact: true });
  const notes = page.getByRole('textbox', { name: 'Review notes' });
  await title.fill('November release');
  await notes.fill('Verify rollback');
  await notes.press('End');
  for (let index = 0; index < 8; index++) await notes.press('Shift+ArrowLeft');
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(notes.locator('strong')).toHaveText('rollback');
  await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await checkNotesHistory(page, notes, 'rollback');
  await notes.press('ControlOrMeta+z');
  await expect(notes.locator('strong')).toHaveCount(0);
  await notes.press('ControlOrMeta+Shift+z');
  await expect(notes.locator('strong')).toHaveText('rollback');
  await expect(notes).toBeFocused();
  await notes.press('ArrowRight');
  await notes.press('Enter');
  await page.keyboard.type('Second reviewer confirmed.');
  await page.getByText('Document JSON', { exact: true }).click();
  const live = JSON.parse(await page.locator('details pre').innerText());
  expect(live.content).toHaveLength(2);
  expect(live.content[0].content).toContainEqual(expect.objectContaining({
    text: 'rollback', marks: [expect.objectContaining({ type: 'strong' })],
  }));
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(page.getByRole('status')).toHaveText('Review saved in this browser.');
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Opened your saved review.');
  await expect(title).toHaveValue('November release');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(notes.locator('strong').first()).toHaveText('rollback');
  await expect(notes.locator('p').last()).toHaveText('Second reviewer confirmed.');
  await page.getByText('Document JSON', { exact: true }).click();
  expect(JSON.parse(await page.locator('details pre').innerText())).toEqual(live);
  await page.getByText('Document JSON', { exact: true }).click();
  await page.screenshot({ path: info.outputPath('vue-saved-review.png'), fullPage: true });
});

test('submits and reopens a rich handoff in the installed Svelte starter', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:4206/');
  const shift = page.getByRole('textbox', { name: 'Shift', exact: true });
  const notes = page.getByRole('textbox', { name: 'Handoff notes' });
  await expect(notes).toBeEditable();
  await shift.fill('Evening shift');
  await notes.click();
  await page.keyboard.type('Check the dashboard');
  for (let index = 0; index < 9; index += 1) await page.keyboard.press('Shift+ArrowLeft');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(notes.locator('strong')).toHaveText('dashboard');
  await checkNotesHistory(page, notes, 'dashboard');
  await notes.press('ControlOrMeta+z');
  await expect(notes.locator('strong')).toHaveCount(0);
  await notes.press('ControlOrMeta+Shift+z');
  await expect(notes.locator('strong')).toHaveText('dashboard');
  await expect(notes).toBeFocused();
  await notes.press('ArrowRight');
  await notes.press('Enter');
  await page.keyboard.type('Mina will take over at 18:00.');
  await expect(notes.locator('p').last()).toHaveText('Mina will take over at 18:00.');

  const submitted = await page.locator('form').evaluate(form => Object.fromEntries(new FormData(form as HTMLFormElement)));
  expect(submitted.shift).toBe('Evening shift');
  const document = JSON.parse(String(submitted.notes));
  expect(document.content).toHaveLength(2);
  expect(document.content[0].content).toContainEqual(expect.objectContaining({
    text: 'dashboard', marks: [expect.objectContaining({ type: 'strong' })],
  }));
  await page.getByRole('button', { name: 'Save handoff' }).click();
  await expect(page.getByRole('status')).toHaveText('Handoff saved in this browser.');
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Opened your saved handoff.');
  await expect(shift).toHaveValue('Evening shift');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(notes.locator('strong').first()).toHaveText('dashboard');
  await expect(notes.locator('p').last()).toHaveText('Mina will take over at 18:00.');
  await page.getByText('Document JSON', { exact: true }).click();
  expect(JSON.parse(await page.locator('details pre').innerText())).toEqual(document);
  await page.getByText('Document JSON', { exact: true }).click();
  await page.screenshot({ path: info.outputPath('svelte-saved-handoff.png'), fullPage: true });
});

test('validates, saves and reopens a handoff in the installed Angular starter', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:4207/');
  const incident = page.getByRole('textbox', { name: 'Incident', exact: true });
  const notes = page.getByRole('textbox', { name: 'Handoff notes', exact: true });
  const includeNotes = page.getByRole('checkbox', { name: 'Include notes in the handoff' });
  const save = page.getByRole('button', { name: 'Save handoff' });
  const status = page.getByRole('status');
  const formValue = page.locator('details pre');
  await expect(notes).toBeEditable();
  await save.click();
  await expect(incident).toHaveAttribute('aria-invalid', 'true');
  await expect(status).toHaveText('Check the required fields before saving.');
  await incident.fill('Queue delay');
  await expect(page.getByText('Add handoff notes or clear the checkbox to omit them.')).toBeVisible();
  await notes.click();
  await page.keyboard.type('Retry the ingest job');
  for (let offset = 0; offset < 10; offset++) await notes.press('Shift+ArrowLeft');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(notes.locator('strong')).toHaveText('ingest job');
  await checkNotesHistory(page, notes, 'ingest job');
  await notes.press('ControlOrMeta+z');
  await expect(notes.locator('strong')).toHaveCount(0);
  await notes.press('ControlOrMeta+Shift+z');
  await expect(notes.locator('strong')).toHaveText('ingest job');
  await page.getByText('Angular form value', { exact: true }).click();
  const submitted = JSON.parse(await formValue.innerText());
  expect(submitted.incident).toBe('Queue delay');
  expect(submitted.notes.content[0].content).toContainEqual(expect.objectContaining({
    text: 'ingest job', marks: [expect.objectContaining({ type: 'strong' })],
  }));
  await save.click();
  await expect(status).toHaveText('Handoff saved in this browser.');
  await notes.press('End');
  await page.keyboard.type(' Unsaved.');
  await expect(status).toBeEmpty();
  await expect(notes).toContainText('Unsaved.');
  await page.reload();
  await expect(notes).not.toContainText('Unsaved.');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(status).toHaveText('Opened your saved handoff.');
  await expect(incident).toHaveValue('Queue delay');
  await expect(notes.locator('strong')).toHaveText('ingest job');
  await page.screenshot({ path: info.outputPath('angular-saved-handoff.png'), fullPage: true });

  await includeNotes.uncheck();
  await expect(status).toBeEmpty();
  await expect(page.getByRole('group', { name: 'Notes formatting' }).locator('button:disabled')).toHaveCount(3);
  await expect(notes).not.toBeEditable();
  await page.getByText('Angular form value', { exact: true }).click();
  expect(JSON.parse(await formValue.innerText())).toEqual({ incident: 'Queue delay' });
  await save.click();
  await expect(status).toHaveText('Handoff saved in this browser.');
  await page.reload();
  await expect(status).toHaveText('Opened your saved handoff.');
  await expect(includeNotes).not.toBeChecked();
  await expect(notes).not.toContainText('ingest job');
  await page.getByRole('button', { name: 'Reset form' }).click();
  await expect(incident).toHaveValue('');
  await expect(notes).toBeEditable();
  await expect(includeNotes).toBeChecked();
});

for (const [name, port, key, title, prop, submit] of [
  ['Vue', 4205, 'fountainjs-vue-review-v1', 'Release', 'title', 'Save review'],
  ['Svelte', 4206, 'fountainjs-svelte-handoff-v1', 'Shift', 'shift', 'Save handoff'],
  ['Angular', 4207, 'fountainjs-angular-handoff-v1', 'Incident', 'incident', 'Save handoff'],
] as const) {
  test(`protects additional record fields in the installed ${name} starter`, async ({ page }) => {
    const url = `http://127.0.0.1:${port}/`;
    const newer = JSON.stringify({ [prop]: 'Existing record', notes: {
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Known text' }] }],
    }, reviewers: ['Keep me'] });
    await page.goto(url);
    await page.evaluate(([k, value]) => localStorage.setItem(k, value), [key, newer]);
    await page.reload();
    const field = page.getByRole('textbox', { name: title, exact: true });
    const notes = page.getByRole('textbox', { name: /notes/i });
    await field.fill('Working copy');
    await notes.fill('New notes');
    await field.press('Enter');
    expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(newer);
    await expect(page.getByRole('button', { name: submit })).toBeDisabled();
    await page.getByLabel('Open draft JSON').setInputFiles({
      name: 'future.json', mimeType: 'application/json', buffer: Buffer.from(newer),
    });
    await expect(page.getByRole('status')).toContainText('Could not open this draft');
    await expect(field).toHaveValue('Working copy');
    await expect(notes).toHaveText('New notes');
  });

  test(`protects unreadable and newer records in the installed ${name} starter`, async ({ page }, info) => {
    const url = `http://127.0.0.1:${port}/`;
    const raw = JSON.stringify({ [prop]: 'Future record', notes: { type: 'doc', content: [{ type: 'unknown', attrs: { value: 'Keep' } }] } });
    const stored = () => page.evaluate(k => localStorage.getItem(k), key);
    const save = page.getByRole('button', { name: submit });
    const field = page.getByRole('textbox', { name: title, exact: true });
    const notes = page.getByRole('textbox', { name: /notes/i });
    await page.goto(url);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, raw]);
    await page.reload();
    await field.fill('Working copy');
    await notes.fill('New notes');
    await expect(save).toBeDisabled();
    await expect(page.getByRole('alert')).toContainText('could not be opened');
    await field.press('Enter');
    expect(await stored()).toBe(raw);

    await page.evaluate(k => localStorage.removeItem(k), key);
    await page.reload();
    await field.fill('Working copy');
    await notes.fill('New notes');
    await save.click();
    await expect(page.getByRole('status')).toContainText('saved in this browser');
    await field.fill('Updated copy');
    await save.click();
    expect(JSON.parse((await stored())!)[prop]).toBe('Updated copy');

    const peer = await page.context().newPage();
    await peer.goto(url);
    await peer.getByRole('textbox', { name: title, exact: true }).fill('Newer copy');
    await peer.getByRole('button', { name: submit }).click();
    await expect(peer.getByRole('status')).toContainText('saved in this browser');
    const latest = await stored();
    expect(JSON.parse(latest!)[prop]).toBe('Newer copy');
    await field.fill('My unsaved copy');
    await save.click();
    expect(await stored()).toBe(latest);
    await expect(page.getByRole('alert')).toContainText('changed');
    await expect(save).toBeDisabled();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download draft JSON' }).click();
    const download = await pending;
    const file = info.outputPath(download.suggestedFilename());
    await download.saveAs(file);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ ...JSON.parse(latest!), [prop]: 'My unsaved copy' });
    expect(await stored()).toBe(latest);
    await peer.close();

    const open = page.getByLabel('Open draft JSON');
    const status = page.getByRole('status');
    await field.fill('Keep this working copy');
    await notes.fill('Current notes');
    await open.setInputFiles({ name: 'unsupported.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
    await expect(status).toContainText('Could not open this draft');
    await expect(field).toHaveValue('Keep this working copy');
    await expect(notes).toHaveText('Current notes');
    const choose = async (accept: boolean) => {
      const dialog = page.waitForEvent('dialog');
      const upload = open.setInputFiles(file);
      const prompt = await dialog;
      if (accept) await prompt.accept();
      else await prompt.dismiss();
      await upload;
      await expect(open).toBeEnabled();
    };
    await choose(false);
    await expect(field).toHaveValue('Keep this working copy');
    await expect(notes).toHaveText('Current notes');
    await choose(true);
    await expect(status).toContainText('Draft opened');
    await expect(field).toHaveValue('My unsaved copy');
    await expect(notes).toHaveText('New notes');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
    await expect(save).toBeDisabled();
    expect(await stored()).toBe(latest);

    // Resolve the conflict deliberately, then verify the recovered form can be saved.
    await page.reload();
    await expect(field).toHaveValue('Newer copy');
    await choose(true);
    await expect(field).toHaveValue('My unsaved copy');
    expect(await stored()).toBe(latest);
    await save.click();
    await expect(status).toContainText('saved in this browser');
    expect(JSON.parse((await stored())!)).toEqual(JSON.parse(await readFile(file, 'utf8')));
    await page.reload();
    await expect(field).toHaveValue('My unsaved copy');
    await expect(notes).toHaveText('New notes');
  });
}
