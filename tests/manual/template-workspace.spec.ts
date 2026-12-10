import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('an author issues a template and reads a separate respondent’s completed document', async ({
  page,
  browser,
}, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  await page.getByLabel('Template title').fill('Telescope calibration');
  const instructions = page.getByRole('textbox', { name: 'Instructions 1' });
  await instructions.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Include the instrument ID. Study: ');
  const prose = page.locator('section').filter({ has: instructions });
  await prose.getByRole('combobox', { name: 'Field to insert' }).selectOption('study');
  await prose.getByRole('button', { name: 'Insert field', exact: true }).click();
  await expect(instructions.locator('[data-template-field="study"]')).toHaveCount(1);
  await prose.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(instructions.locator('[data-template-field]')).toHaveCount(0);
  await prose.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(instructions.locator('[data-template-field="study"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add field', exact: true }).click();
  await page.getByLabel('Field label', { exact: true }).last().fill('Instrument');
  await page.getByLabel('Field key', { exact: true }).last().fill('instrument');
  await page.getByRole('button', { name: 'Repeat an answer', exact: true }).click();
  await page.getByRole('combobox', { name: 'Repeat field', exact: true }).selectOption('findings');
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.screenshot({ path: info.outputPath('author.png'), fullPage: true });
  await page.getByLabel('Invitation label (optional)').fill('Optics lab');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const address = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(address).toBeTruthy();
  await page.getByLabel('Template title').fill('Template for next week');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  const respondent = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: info.outputPath('respondent-video') },
  });
  const other = await respondent.newPage(),
    errors: string[] = [];
  other.on('pageerror', (error) => errors.push(error.message));
  try {
    await other.goto(address!);
    await expect(other.getByRole('heading', { name: 'Telescope calibration' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Save template' })).toHaveCount(0);
    await expect(other.getByRole('textbox', { name: 'Fixed instructions' })).not.toBeEditable();
    await other.getByRole('button', { name: 'Submit response' }).click();
    await expect(other.getByRole('status')).toContainText('Study title');
    await other.getByLabel('Study title (required)', { exact: true }).fill('Run 17');
    await expect(other.getByRole('textbox', { name: 'Fixed instructions' })).toContainText('Study: Run 17');
    await other.getByLabel('Instrument', { exact: true }).fill('Scope B');
    const findings = other.getByRole('textbox', { name: 'Findings (required)' });
    await findings.click();
    await other.keyboard.type('Stable result');
    for (let i = 0; i < 6; i++) await other.keyboard.press('Shift+ArrowLeft');
    await other.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(findings.locator('strong')).toHaveText('result');
    const repeated = other.getByRole('heading', { name: 'Repeated answer · Findings' }).locator('..');
    await expect(repeated.locator('strong')).toHaveText('result');
    await other.getByRole('button', { name: 'Save draft' }).click();
    await expect(other.getByRole('status')).toHaveText('Draft saved.');
    await other.reload();
    await expect(findings).toHaveText('Stable result');
    await expect(other.getByLabel('Instrument', { exact: true })).toHaveValue('Scope B');
    expect(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await other.screenshot({ path: info.outputPath('respondent.png'), fullPage: true });
    await other.getByRole('button', { name: 'Submit response' }).click();
    const reader = other.getByRole('textbox', { name: 'Completed document' });
    await expect(reader).not.toBeEditable();
    await expect(reader.locator('strong')).toHaveText(['result', 'result']);
    const download = other.waitForEvent('download');
    await other.getByRole('button', { name: 'Download Fountain JSON' }).click();
    const file = await download,
      json = JSON.parse(await readFile((await file.path())!, 'utf8'));
    expect(json.content[1].content.map((run: { text: string }) => run.text).join('')).toContain(
      'Study: Run 17',
    );
    expect(JSON.stringify(json)).not.toContain('template_field');
    expect(json.content[0]).toMatchObject({ type: 'heading', content: [{ text: 'Telescope calibration' }] });
    expect(
      json.content.filter((p: { content?: { text?: string }[] }) =>
        p.content?.some((run) => run.text === 'result'),
      ),
    ).toHaveLength(2);
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' })).toContainText('Scope B');
    await page.screenshot({ path: info.outputPath('completed.png'), fullPage: true });
    await page.getByRole('button', { name: 'Back to template' }).click();
    await expect(page.getByLabel('Template title')).toHaveValue('Template for next week');
    await page.reload();
    await expect(page.getByText('Optics lab · revision 2')).toBeVisible();
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Revoke access' }).click();
    await expect(page.getByRole('button', { name: 'Revoke access' })).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Revoke access' }).click();
    await expect(page.getByRole('status')).toHaveText('Access revoked for Optics lab.');
    await other.reload();
    await expect(other.getByRole('status')).toHaveText('This link cannot open a document.');
    await expect(other.getByRole('textbox', { name: 'Completed document' })).toHaveCount(0);
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' })).toContainText('Scope B');
    await page.getByRole('button', { name: 'Back to template' }).click();
    const templateDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download template JSON' }).click();
    const templateFile = await (await templateDownload).path();
    expect(templateFile).toBeTruthy();
    const priorAddress = page.url();
    await page.goto('http://127.0.0.1:4203/');
    await page.getByLabel('Open template file').setInputFiles(templateFile!);
    await expect(page.getByLabel('Template title')).toHaveValue('Template for next week');
    await expect(
      page.getByRole('textbox', { name: 'Instructions 1' }).locator('[data-template-field="study"]'),
    ).toHaveCount(1);
    expect(page.url()).not.toBe(priorAddress);
    await expect(page.getByText('No submissions yet.')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await respondent.close();
  }
});

test('edits a shared answer at either location and submits it once', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  const repeat = page.getByRole('button', { name: 'Repeat an answer', exact: true });
  const repeated = page.getByRole('heading', { name: 'Repeated answer', exact: true }).locator('..');
  await repeat.click();
  await repeated.nth(0).getByRole('checkbox', { name: 'Allow editing at this location' }).check();
  await repeat.click();
  const richRepeat = repeated.nth(1);
  await richRepeat.getByRole('combobox', { name: 'Repeat field' }).selectOption('findings');
  await richRepeat.getByRole('checkbox', { name: 'Allow editing at this location' }).check();
  await richRepeat.getByRole('button', { name: 'Move up' }).click();
  await repeated.nth(0).getByRole('button', { name: 'Move up' }).click();
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const address = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(address).toBeTruthy();

  const respondent = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const other = await respondent.newPage();
    await other.goto(address!);
    const title = other.getByRole('textbox', { name: 'Study title (required)', exact: true });
    const titlePeer = other.getByRole('textbox', { name: 'Study title (repeated answer)', exact: true });
    const findings = other.getByRole('textbox', { name: 'Findings (required)', exact: true });
    const findingsPeer = other.getByRole('textbox', { name: 'Findings (repeated answer)', exact: true });
    await expect(title).toHaveValue('');
    await expect(titlePeer).toHaveValue('');
    await titlePeer.fill('Run 21');
    await expect(title).toHaveValue('Run 21');
    await title.fill('Run 22');
    await expect(titlePeer).toHaveValue('Run 22');
    await findingsPeer.click();
    await other.keyboard.type('Stable result');
    await expect(findings).toHaveText('Stable result');
    await findings.click();
    await findings.press('End');
    for (let i = 0; i < 6; i++) await findings.press('Shift+ArrowLeft');
    const primary = other.locator('section.card').filter({ has: findings });
    const peer = other.locator('section.card').filter({ has: findingsPeer });
    await primary.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(findingsPeer.locator('strong')).toHaveText('result');
    await peer.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(findings.locator('strong')).toHaveCount(0);
    await expect(findingsPeer.locator('strong')).toHaveCount(0);
    await peer.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(findingsPeer.locator('strong')).toHaveText('result');
    await expect(findings.locator('strong')).toHaveText('result');
    await other.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Draft saved.');
    await other.reload();
    await expect(titlePeer).toHaveValue('Run 22');
    await expect(findingsPeer.locator('strong')).toHaveText('result');
    await expect(findings.locator('strong')).toHaveText('result');
    await other.screenshot({ path: info.outputPath('editable-repeated-answers.png'), fullPage: true });
    await other.getByRole('button', { name: 'Submit response' }).click();
    await expect(other.getByRole('status')).toHaveText('Response submitted.');
    const completed = other.getByRole('textbox', { name: 'Completed document' });
    await expect(completed).not.toBeEditable();
    await expect(completed.locator('strong')).toHaveText(['result', 'result']);
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    const review = page.getByRole('textbox', { name: 'Completed document' });
    await expect(review.getByText('Run 22', { exact: true })).toHaveCount(2);
    await expect(review.locator('strong')).toHaveText(['result', 'result']);
  } finally {
    await respondent.close();
  }
});

test('an application check keeps the draft open until the respondent corrects their answer', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  const check = page.getByRole('combobox', { name: 'Application check', exact: true }).first();
  await check.selectOption({ label: 'Study is registered and active' });
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const response = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(response).toBeTruthy();
  const respondent = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const other = await respondent.newPage();
    await other.goto(response!);
    const study = other.getByRole('textbox', { name: 'Study title (required)', exact: true });
    const findings = other.getByRole('textbox', { name: 'Findings (required)', exact: true });
    await expect(study).toHaveAccessibleDescription('Study is registered and active');
    await study.fill('CLOSED-12');
    await other.getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect(findings).toBeFocused();
    await expect(findings).toHaveAttribute('aria-invalid', 'true');
    await findings.fill('Calibration confirmed.');
    await expect(findings).not.toHaveAttribute('aria-invalid');
    await other.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Draft saved.');
    await other.reload();
    await expect(study).toHaveValue('CLOSED-12');
    await other.getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect(study).toBeFocused();
    await expect(study).toHaveAttribute('aria-invalid', 'true');
    await expect(study).toHaveAccessibleDescription(/Enter an active study code/);
    await expect(findings).toHaveText('Calibration confirmed.');
    await other.screenshot({ path: info.outputPath('study-check-rejected.png'), fullPage: true });
    await study.fill('OPTICS-17');
    await expect(study).not.toHaveAttribute('aria-invalid');
    await other.getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Response submitted.');
    await expect(other.getByRole('textbox', { name: 'Completed document' })).toContainText('OPTICS-17');
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' })).toContainText('Calibration confirmed.');
  } finally {
    await respondent.close();
  }
});

test('publishes computed text from a chained answer and reuses it inline', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add computed value', exact: true });
  const definitions = page.getByRole('heading', { name: 'Computed value', exact: true }).locator('..');
  await add.click();
  await definitions.first().getByRole('textbox', { name: 'Computed value label' }).fill('Study badge');
  await definitions.first().getByRole('button', { name: 'Add text part' }).click();
  await definitions.first().getByRole('textbox', { name: 'Text part 2' }).fill('Study ');
  await definitions.first().getByRole('button', { name: 'Move part earlier' }).last().click();
  await add.click();
  await definitions.last().getByRole('textbox', { name: 'Computed value label' }).fill('Lab reference');
  await definitions.last().getByRole('combobox', { name: 'Value part 1' }).selectOption({ label: 'Study badge' });
  await definitions.last().getByRole('button', { name: 'Add text part' }).click();
  await definitions.last().getByRole('textbox', { name: 'Text part 2' }).fill(' / Lab');
  const instructions = page.getByRole('textbox', { name: 'Instructions 1' });
  const prose = page.locator('section.card').filter({ has: instructions });
  await instructions.click();
  await instructions.press('End');
  await page.keyboard.type(' Reference: ');
  const inline = prose.getByRole('combobox', { name: 'Field to insert' });
  await inline.focus();
  await inline.selectOption({ label: 'Lab reference' });
  await prose.getByRole('button', { name: 'Insert field', exact: true }).click();
  await expect(instructions.locator('[data-template-field="computed_2"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const address = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(address).toBeTruthy();

  const respondent = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const other = await respondent.newPage();
    await other.goto(address!);
    const study = other.getByRole('textbox', { name: 'Study title (required)', exact: true });
    const preview = other.getByRole('heading', { name: 'Lab reference', exact: true }).locator('..');
    const fixed = other.getByRole('textbox', { name: 'Fixed instructions' });
    await expect(preview).toContainText('Awaiting source answers');
    await study.fill('OPTICS-17');
    await expect(preview).toContainText('Study OPTICS-17 / Lab');
    await expect(fixed).toContainText('Reference: Study OPTICS-17 / Lab');
    await study.fill('');
    await expect(preview).toContainText('Awaiting source answers');
    await study.fill('OPTICS-18');
    await other.getByRole('textbox', { name: 'Findings (required)', exact: true }).fill('Reproduced the result.');
    await other.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Draft saved.');
    await other.reload();
    await expect(preview).toContainText('Study OPTICS-18 / Lab');
    await expect(fixed).not.toBeEditable();
    await other.screenshot({ path: info.outputPath('computed-reference.png'), fullPage: true });
    await other.getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Response submitted.');
    const completed = other.getByRole('textbox', { name: 'Completed document' });
    await expect(completed).toContainText('Reference: Study OPTICS-18 / Lab');
    const download = other.waitForEvent('download');
    await other.getByRole('button', { name: 'Download Fountain JSON' }).click();
    const file = await download;
    const json = await readFile((await file.path())!, 'utf8');
    expect(json).toContain('Study OPTICS-18 / Lab');
    expect(json).not.toContain('computed_2');
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' })).toContainText('Study OPTICS-18 / Lab');
  } finally {
    await respondent.close();
  }
});

test('previews a host-computed value and reopens it as submitted text', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  await page.getByRole('button', { name: 'Add computed value', exact: true }).click();
  await page.getByRole('textbox', { name: 'Computed value label' }).fill('Study registry code');
  await page.getByRole('combobox', { name: 'Application resolver' }).selectOption({ label: 'Normalize study code' });
  const instructions = page.getByRole('textbox', { name: 'Instructions 1' });
  const prose = page.locator('section.card').filter({ has: instructions });
  await instructions.click();
  await instructions.press('End');
  await page.keyboard.type(' Registry: ');
  const picker = prose.getByRole('combobox', { name: 'Field to insert' });
  await picker.focus();
  await picker.selectOption({ label: 'Study registry code' });
  await prose.getByRole('button', { name: 'Insert field', exact: true }).click();
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Application resolver' })).toHaveValue('normalize_study_v1');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const address = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(address).toBeTruthy();

  const respondent = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: info.outputPath('respondent-video') } });
  try {
    const other = await respondent.newPage();
    await other.goto(address!);
    const study = other.getByRole('textbox', { name: 'Study title (required)', exact: true });
    const preview = other.getByRole('button', { name: 'Preview computed values' });
    const code = other.getByRole('heading', { name: 'Study registry code', exact: true }).locator('..');
    const fixed = other.getByRole('textbox', { name: 'Fixed instructions' });
    await study.fill(' optics-17 ');
    await expect(code).toContainText('Preview to calculate this value');
    await preview.click();
    await expect(preview).toBeFocused();
    await expect(fixed).toContainText('Registry: OPTICS-17');
    await study.fill('optics-18');
    await expect(fixed).not.toContainText('OPTICS-17');
    await preview.click();
    await expect(code).toContainText('OPTICS-18');
    await other.screenshot({ path: info.outputPath('application-preview.png'), fullPage: true });
    await other.getByRole('textbox', { name: 'Findings (required)', exact: true }).fill('Calibration confirmed.');
    await other.getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect(other.getByRole('status')).toHaveText('Response submitted.');
    await other.reload();
    await expect(other.getByRole('textbox', { name: 'Completed document' })).toContainText('Registry: OPTICS-18');
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' })).toContainText('Registry: OPTICS-18');
  } finally {
    await respondent.close();
  }
});

test('revoking an open draft blocks further writes while a separate invitation still works', async ({
  page,
  browser,
}, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  async function invite(label: string) {
    await page.getByLabel('Invitation label (optional)').fill(label);
    await page.getByRole('button', { name: 'Create respondent link' }).click();
    await expect(page.getByText(label + ' · revision 1', { exact: true })).toBeVisible();
    return (await page.getByRole('link', { name: 'Open response' }).getAttribute('href'))!;
  }
  const first = await invite('Morning shift');
  const second = await invite('Evening shift');
  const respondent = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const draft = await respondent.newPage();
    await draft.goto(first);
    await draft.getByLabel('Study title (required)', { exact: true }).fill('Original notes');
    await draft.getByRole('button', { name: 'Save draft' }).click();
    await expect(draft.getByRole('status')).toHaveText('Draft saved.');
    await page.reload();
    const morning = page
      .locator('.row')
      .filter({ has: page.getByText('Morning shift · revision 1', { exact: true }) });
    page.once('dialog', (dialog) => dialog.accept());
    await morning.getByRole('button', { name: 'Revoke access' }).click();
    await expect(morning.getByText('Access revoked')).toBeVisible();
    await morning.locator('..').screenshot({ path: info.outputPath('invitation-access.png') });
    await draft.getByLabel('Study title (required)', { exact: true }).fill('Edited after revocation');
    await draft.getByRole('button', { name: 'Save draft' }).click();
    await expect(draft.getByRole('status')).toHaveText('This link cannot open a document.');
    await draft.reload();
    await expect(draft.getByRole('status')).toHaveText('This link cannot open a document.');
    await draft.goto(second);
    await draft.getByLabel('Study title (required)', { exact: true }).fill('Evening shift notes');
    await draft.getByRole('button', { name: 'Save draft' }).click();
    await expect(draft.getByRole('status')).toHaveText('Draft saved.');
    await draft.reload();
    await expect(draft.getByLabel('Study title (required)', { exact: true })).toHaveValue(
      'Evening shift notes',
    );
  } finally {
    await respondent.close();
  }
});

test('a researcher saves an inconsistent draft, corrects its dates and submits under the issued rules', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  await page.getByLabel('Field label', { exact: true }).first().fill('Study start');
  await page.getByRole('button', { name: 'Add field', exact: true }).click();
  const endField = page.locator('section.card').filter({ has: page.locator('input') })
    .filter({ has: page.getByRole('combobox', { name: 'Answer type' }) }).last();
  await endField.getByLabel('Field label', { exact: true }).fill('Study end');
  await page.getByRole('button', { name: 'Add answer rule' }).click();
  const rules = page.getByRole('heading', { name: 'Answer rules' }).locator('..');
  await rules.getByRole('combobox', { name: 'Comparison', exact: true }).selectOption('onOrAfter');
  await endField.getByLabel('Field key').fill('end_date');
  await endField.getByLabel('Field key').press('Tab');
  await expect(rules.getByRole('combobox', { name: 'Answer to check' })).toHaveValue('end_date');
  await endField.getByRole('button', { name: 'Remove block' }).click();
  await expect(page.getByRole('status')).toHaveText('Remove its answer rules first.');
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const link = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download template JSON' }).click();
  const file = await (await download).path();
  expect(file).toBeTruthy();
  expect(JSON.parse(await readFile(file!, 'utf8')).rules).toEqual([
    { field: 'end_date', other: 'study', operator: 'onOrAfter' },
  ]);
  await rules.getByRole('button', { name: 'Remove rule' }).click();
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: info.outputPath('date-rule-video') } });
  try {
    const draft = await context.newPage();
    await draft.goto(link!);
    const start = draft.getByRole('textbox', { name: 'Study start (required)', exact: true });
    const end = draft.getByRole('textbox', { name: 'Study end', exact: true });
    await start.fill('2024-02-29');
    await draft.getByRole('textbox', { name: 'Findings (required)' }).fill('Samples collected.');
    await end.fill('2024-02-28');
    await draft.getByRole('button', { name: 'Save draft' }).click();
    await expect(draft.getByRole('status')).toHaveText('Draft saved.');
    await draft.reload();
    await expect(end).toHaveValue('2024-02-28');
    const rejected = draft.waitForResponse(res => res.url().endsWith('/submit'));
    await draft.getByRole('button', { name: 'Submit response' }).click();
    expect((await rejected).status()).toBe(422);
    await expect(end).toBeFocused();
    await expect(end).toHaveAttribute('aria-invalid', 'true');
    await expect(end).toHaveAccessibleDescription(/must be on or after.*Study start/);
    await end.locator('xpath=../..').screenshot({ path: info.outputPath('date-rule-error.png') });
    await end.fill('2024-03-01');
    await expect(end).not.toHaveAttribute('aria-invalid');
    await draft.getByRole('button', { name: 'Submit response' }).click();
    const completed = draft.getByRole('textbox', { name: 'Completed document' });
    await expect(completed).toContainText('2024-03-01');
    await draft.reload();
    await expect(completed).toContainText('Samples collected.');
    const original = page.url();
    await page.goto('http://127.0.0.1:4203/');
    await page.getByLabel('Open template file').setInputFiles(file!);
    await expect(rules.getByRole('combobox', { name: 'Comparison', exact: true })).toHaveValue('onOrAfter');
    await expect(rules.getByRole('combobox', { name: 'Answer to check' })).toHaveValue('end_date');
    await expect(rules.getByRole('combobox', { name: 'Compare with' })).toHaveValue('study');
    expect(page.url()).not.toBe(original);
  } finally {
    await context.close();
  }
});

test('authors a dropdown and keeps the issued choices through draft and submission', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  await page.getByRole('button', { name: 'Add field', exact: true }).click();
  const field = page.getByRole('heading', { name: 'Response field', exact: true }).locator('..').last();
  await field.getByLabel('Field label').fill('Release decision');
  await field.getByLabel('Field key').fill('decision');
  const choices = field.getByLabel('Choices (one per line)', { exact: true });
  await expect(choices).toBeHidden();
  await field.getByRole('combobox', { name: 'Answer type' }).selectOption({ label: 'Dropdown' });
  await field.getByRole('checkbox', { name: 'Required' }).check();
  const saveTemplate = page.getByRole('button', { name: 'Save template', exact: true });
  await choices.fill('Ship\nShip');
  await saveTemplate.click();
  await expect(page.getByRole('status')).toContainText('Enter distinct choices');
  await choices.fill('Ship\nWait & review');
  await page.getByRole('button', { name: 'Repeat an answer', exact: true }).click();
  await page.getByRole('combobox', { name: 'Repeat field' }).selectOption('decision');
  await page.getByRole('checkbox', { name: 'Allow editing at this location' }).check();
  await saveTemplate.click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  const generate = page.getByRole('button', { name: 'Create respondent link', exact: true });
  const responseURL = page.getByLabel('Respondent link', { exact: true });
  await generate.click();
  await expect(responseURL).toBeVisible();
  const original = await responseURL.inputValue();
  await expect(choices).toHaveValue('Ship\nWait & review');
  await choices.fill('Ship\nWait for sign-off');
  await saveTemplate.click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await generate.click();
  await expect(responseURL).not.toHaveValue(original);
  const revised = await responseURL.inputValue();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const respondent = await context.newPage();
    const decision = respondent.getByRole('combobox', { name: 'Release decision (required)', exact: true });
    const repeated = respondent.getByRole('combobox', { name: 'Release decision (repeated answer)', exact: true });
    await respondent.goto(revised);
    await expect(decision.locator('option')).toHaveText(['Choose an answer', 'Ship', 'Wait for sign-off']);
    await respondent.goto(original);
    await expect(decision.locator('option')).toHaveText(['Choose an answer', 'Ship', 'Wait & review']);
    await respondent.getByRole('textbox', { name: 'Study title (required)' }).fill('Release readiness');
    await respondent.getByRole('textbox', { name: 'Findings (required)' }).fill('One item needs a second look.');
    await respondent.getByRole('button', { name: 'Submit response' }).click();
    await expect(decision).toBeFocused();
    await expect(decision).toHaveAccessibleDescription(/Complete the required field/);
    await repeated.selectOption('Wait & review');
    await expect(decision).toHaveValue('Wait & review');
    await respondent.getByRole('button', { name: 'Save draft' }).click();
    await expect(respondent.getByRole('status')).toHaveText('Draft saved.');
    await respondent.reload();
    await expect(repeated).toHaveValue('Wait & review');
    await expect(decision).toHaveValue('Wait & review');
    await decision.locator('..').screenshot({ path: info.outputPath('respondent-dropdown.png') });
    await respondent.getByRole('button', { name: 'Submit response' }).click();
    const completed = respondent.getByRole('textbox', { name: 'Completed document' });
    await expect(completed.getByText('Wait & review', { exact: true })).toHaveCount(2);
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' }).getByText('Wait & review', { exact: true })).toHaveCount(2);
  } finally { await context.close(); }
});

test('authors typed fields and saves, corrects and submits a lab reading', async ({ page, browser }, info) => {
  await page.goto('http://127.0.0.1:4203/');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  const cards = page.getByRole('heading', { name: 'Response field', exact: true }).locator('..');
  for (const [key, label, kind] of [
    ['minimum', 'Minimum reading', 'number'], ['reading', 'Measured reading', 'number'],
    ['verified', 'Verified externally', 'boolean'], ['recorded', 'Date recorded', 'date'],
  ]) {
    await page.getByRole('button', { name: 'Add field', exact: true }).click();
    const card = cards.last();
    await card.getByLabel('Field label').fill(label);
    await card.getByLabel('Field key').fill(key);
    await card.getByRole('combobox', { name: 'Answer type' }).selectOption(kind);
    await card.getByRole('checkbox', { name: 'Required' }).check();
  }
  await page.getByRole('button', { name: 'Add answer rule' }).click();
  const rules = page.getByRole('heading', { name: 'Answer rules' }).locator('..');
  await rules.getByRole('combobox', { name: 'Answer to check' }).selectOption('reading');
  await rules.getByRole('combobox', { name: 'Comparison' }).selectOption('atLeast');
  await expect(rules.getByRole('combobox', { name: 'Compare with' })).toHaveValue('minimum');
  await page.getByRole('button', { name: 'Repeat an answer', exact: true }).click();
  await page.getByRole('combobox', { name: 'Repeat field' }).selectOption('reading');
  await page.getByRole('checkbox', { name: 'Allow editing at this location' }).check();
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Template saved.');
  await page.getByRole('button', { name: 'Create respondent link' }).click();
  const address = await page.getByRole('link', { name: 'Open response' }).getAttribute('href');
  expect(address).toBeTruthy();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: info.outputPath('respondent-video') } });
  try {
    const respondent = await context.newPage();
    await respondent.goto(address!);
    const reading = respondent.getByRole('spinbutton', { name: 'Measured reading (required)', exact: true });
    const repeated = respondent.getByRole('spinbutton', { name: 'Measured reading (repeated answer)', exact: true });
    const verified = respondent.getByRole('combobox', { name: 'Verified externally (required)' });
    const date = respondent.getByLabel('Date recorded (required)');
    await respondent.getByRole('textbox', { name: 'Study title (required)' }).fill('Sensor calibration');
    await respondent.getByRole('textbox', { name: 'Findings (required)' }).fill('Reading held.');
    await respondent.getByRole('spinbutton', { name: 'Minimum reading (required)' }).fill('-1.25');
    await reading.fill('-2');
    await expect(repeated).toHaveValue('-2');
    await verified.selectOption('false');
    await date.fill('2024-02-29');
    await respondent.getByRole('button', { name: 'Save draft' }).click();
    await expect(respondent.getByRole('status')).toHaveText('Draft saved.');
    await respondent.reload();
    await expect(verified).toHaveValue('false');
    await expect(date).toHaveValue('2024-02-29');
    await respondent.getByRole('button', { name: 'Submit response' }).click();
    await expect(reading).toBeFocused();
    await expect(reading).toHaveAccessibleDescription(/must be greater than or equal to.*Minimum reading/);
    await repeated.fill('0');
    await expect(reading).toHaveValue('0');
    await expect(reading).not.toHaveAttribute('aria-invalid');
    await verified.locator('xpath=../..').screenshot({ path: info.outputPath('boolean-field.png') });
    await respondent.getByRole('button', { name: 'Submit response' }).click();
    const completed = respondent.getByRole('textbox', { name: 'Completed document' });
    await expect(completed.locator('p').filter({ hasText: /^0$/ })).toHaveCount(2);
    await expect(completed.getByText('No', { exact: true })).toBeVisible();
    await expect(completed.getByText('2024-02-29', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh submissions' }).click();
    await page.getByRole('button', { name: /Read submission 1/ }).click();
    await expect(page.getByRole('textbox', { name: 'Completed document' }).getByText('No', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});
