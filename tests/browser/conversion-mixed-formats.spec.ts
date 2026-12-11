import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { chartAlt, makeEPUB } from '../fixtures/epub-fixture';

test('exports rich table structure and ordinary pipe tables in the same Markdown download', async ({ page }, info) => {
  const source = '<p>Release review</p>'
    + '<table><tr><th scope="row">Reviewers</th><td>Ada and Grace</td></tr>'
    + '<tr><td colspan="2"><p>Verify access.</p><p>Check permissions.</p></td></tr></table>'
    + '<p>Totals</p><table><tr><th>Status</th><th>Count</th></tr><tr><td>Open</td><td>3</td></tr></table>';
  await page.goto('/conversion-lab.html');
  const files = page.getByLabel('Choose documents');
  await page.getByRole('checkbox', { name: 'Preserve supported HTML structure', exact: true }).check();
  await files.setInputFiles({ name: 'release-tables.html', mimeType: 'text/html', buffer: Buffer.from(source) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: release-tables.html', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const verifyComplexTable = async (view: typeof editor) => {
    const table = view.locator('table').first();
    await expect(view.locator('table')).toHaveCount(2);
    await expect(table.locator('th')).toHaveAttribute('scope', 'row');
    const merged = table.locator('td[colspan="2"]');
    await expect(merged.locator('p')).toHaveText(['Verify access.', 'Check permissions.']);
  };
  await verifyComplexTable(editor);
  await workspace.getByLabel('Export format').selectOption('markdown');
  const tableFormat = workspace.getByLabel('Markdown table export');
  await expect(tableFormat).toHaveValue('pipe');
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  const result = workspace.getByLabel('Round-trip result');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(result).toContainText('The reopened Fountain document differs.');
  await expect(preview.locator('td[colspan="2"]')).toHaveCount(0);
  await tableFormat.selectOption('auto');
  await expect(result).toContainText('Outdated check');

  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const output = info.outputPath('release-tables.md');
  await (await pending).saveAs(output);
  const markdown = await readFile(output, 'utf8');
  expect(markdown.match(/<table\b/gu)).toHaveLength(1);
  expect(markdown).toContain('| Status | Count |');
  await verifyComplexTable(preview);
  await expect(result).not.toContainText('Outdated check');
  if (info.project.name === 'chromium') await preview.screenshot({ path: info.outputPath('automatic-markdown-preview.png') });

  await files.setInputFiles(output);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: release-tables.md', exact: true })
    .getByRole('textbox', { name: 'Imported document editor', exact: true });
  await verifyComplexTable(reopened);
});

test('keeps GFM table rows separate from adjacent lists and code', async ({ page }, info) => {
  const source = ['Status | Count', '--- | ---', 'Open | 3', '--', '[guide]: /manual', '2. Review the totals', '',
    '| Setup |', '| --- |', '    run | verify', '', 'Wrap up.'].join('\r\n') + '\r\n';
  await page.goto('/conversion-lab.html');
  const files = page.getByLabel('Choose documents');
  await files.setInputFiles({ name: 'release-notes.md', mimeType: 'text/markdown', buffer: Buffer.from(source) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: release-notes.md', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(editor.locator('table').first().locator('tr')).toHaveCount(4);
  await expect(editor.locator('table').first()).toContainText('[guide]: /manual');
  await expect(editor.locator('ol')).toHaveAttribute('start', '2');
  await expect(editor.locator('ol li')).toHaveText('Review the totals');
  await expect(editor.locator('table').last().locator('tr')).toHaveCount(1);
  await expect(editor.locator('pre')).toContainText('run | verify');
  await editor.getByText('Wrap up.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Confirmed.');

  await workspace.getByLabel('Export format').selectOption('markdown');
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const output = info.outputPath('reopened-release-notes.md');
  await (await pending).saveAs(output);
  expect(await readFile(output, 'utf8')).toBe(source.replace('Wrap up.', 'Wrap up. Confirmed.'));

  await files.setInputFiles(output);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: reopened-release-notes.md', exact: true })
    .getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(reopened.locator('table').first().locator('tr')).toHaveCount(4);
  await expect(reopened.locator('ol')).toHaveAttribute('start', '2');
  await expect(reopened.locator('pre')).toContainText('run | verify');
  await expect(reopened).toContainText('Wrap up. Confirmed.');
  await reopened.screenshot({ path: info.outputPath('gfm-boundaries-reopened.png') });
});

test('edits checklist items with literal Markdown prefixes and keeps the downloaded structure', async ({ page }, info) => {
  const source = '# Release checklist\r\n\r\n- [ ] # Check the access rules\r\n  - [ ] Verify guest access\r\n- [X] > Record the approval\r\n';
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({ name: 'release-checklist.md', mimeType: 'text/markdown', buffer: Buffer.from(source) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: release-checklist.md', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const task = editor.getByRole('checkbox', { name: '# Check the access rules', exact: true });
  await expect(task).not.toBeChecked();
  await expect(editor.getByRole('checkbox', { name: '> Record the approval', exact: true })).toBeChecked();
  await expect(task.locator('..').locator('li').getByRole('checkbox', { name: 'Verify guest access', exact: true })).not.toBeChecked();
  await expect(editor.locator('li :is(h1, h2, blockquote)')).toHaveCount(0);
  await task.click();
  await expect(task).toBeChecked();
  await workspace.getByLabel('Export format').selectOption('markdown');
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const output = info.outputPath('release-checklist.md');
  await (await pending).saveAs(output);
  const authored = source.replace('- [ ] # Check', '- [x] # Check');
  expect(await readFile(output, 'utf8')).toBe(authored + '\r\n<p data-fountain-empty="text"></p>');
  await expect(workspace.getByLabel('Round-trip result')).toContainText('Exact Fountain document equality after reopening.');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.getByRole('checkbox', { name: '# Check the access rules', exact: true })).toBeChecked();
  await expect(preview.getByRole('checkbox', { name: 'Verify guest access', exact: true })).not.toBeChecked();
  await expect(preview.getByRole('checkbox', { name: '> Record the approval', exact: true })).toBeChecked();
  if (info.project.name === 'chromium') await preview.screenshot({ path: info.outputPath('reopened-checklist.png') });
});

test('retains Markdown contact links when editing, downloading and reopening a draft', async ({ page }, info) => {
  const email = 'mailto:reviewer+docs@team.example';
  const chat = 'xmpp:reviewer@chat.example/room@org.example';
  const source = `# Review contacts\r\n\r\nEmail ${email}.\r\n\r\nChat ${chat}/notes.\r\n\r\nSchedule pending.\r\n`;
  const workspace = (name: string) => page.getByRole('region', { name: `Conversion workspace: ${name}`, exact: true });
  const editor = (name: string) => workspace(name).getByRole('textbox', { name: 'Imported document editor', exact: true });
  await page.goto('/conversion-lab.html');
  const chooser = page.getByLabel('Choose documents');
  const upload = (name: string) => chooser.setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(source) });

  await upload('review-contacts.md');
  const draft = editor('review-contacts.md');
  await expect(draft.getByRole('link', { name: email, exact: true })).toHaveAttribute('href', email);
  await expect(draft.getByRole('link', { name: chat, exact: true })).toHaveAttribute('href', chat);
  await expect(draft.getByRole('link')).toHaveCount(2);
  await draft.getByText('Schedule pending.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Thursday confirmed.');
  const active = workspace('review-contacts.md');
  await active.getByLabel('Export format').selectOption('markdown');
  const pending = page.waitForEvent('download');
  await active.getByRole('button', { name: 'Download export', exact: true }).click();
  const output = info.outputPath('review-contacts.md');
  await (await pending).saveAs(output);
  expect(await readFile(output, 'utf8')).toBe(source.replace('Schedule pending.', 'Schedule pending. Thursday confirmed.'));
  const preview = active.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(active.getByLabel('Round-trip result')).toContainText('Exact Fountain document equality after reopening.');
  await expect(preview.getByRole('link', { name: chat, exact: true })).toHaveAttribute('href', chat);
  await expect(preview.getByRole('link', { name: email, exact: true })).toHaveAttribute('href', email);
  await expect(preview).toContainText('Thursday confirmed.');
  if (info.project.name === 'chromium') await preview.screenshot({ path: info.outputPath('reopened-contacts.png') });

  await page.getByRole('checkbox', { name: 'Use CommonMark rules for delimiters and bare addresses', exact: true }).check();
  await upload('literal-contacts.md');
  const literal = editor('literal-contacts.md');
  await expect(literal).toContainText(chat + '/notes.');
  await expect(literal.getByRole('link')).toHaveCount(0);
});

test('Word, Writer and EPUB drafts stay independent in one Conversion Lab session', async ({ page }, info) => {
  test.setTimeout(90_000);
  const docs = [
    { format: 'docx', name: 'comment-paragraph-style.docx', body: /stayed cold/, edit: 'Word review checked.',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await readFile('tests/fixtures/native-docx/comment-paragraph-style.docx') },
    { format: 'odt', name: 'mixed-paragraph-deletion.odt', body: /^Closing note\.$/, edit: 'Writer edits checked.',
      mimeType: 'application/vnd.oasis.opendocument.text',
      buffer: await readFile('tests/fixtures/native-odt/mixed-paragraph-deletion.odt') },
    { format: 'epub', name: 'creek-discharge.epub', body: /^The readings are ready for review\.$/, edit: 'EPUB chart checked.',
      mimeType: 'application/epub+zip', buffer: Buffer.from(makeEPUB({})) },
  ];
  const workspace = (name: string) => page.getByRole('region', { name: `Conversion workspace: ${name}`, exact: true });
  const editor = (name: string) => workspace(name).getByRole('textbox', { name: 'Imported document editor', exact: true });
  const selectFile = (name: string) => page.getByRole('navigation', { name: 'Imported files' }).getByRole('button', { name, exact: true });

  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(docs.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })));

  for (const doc of docs) {
    await selectFile(doc.name).click();
    await expect(selectFile(doc.name)).toHaveAttribute('aria-pressed', 'true');
    await editor(doc.name).locator('p').filter({ hasText: doc.body }).first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(` ${doc.edit}`);
    await expect(editor(doc.name)).toContainText(doc.edit);
  }

  for (const doc of [...docs].reverse()) {
    await selectFile(doc.name).click();
    const surface = workspace(doc.name);
    const draft = editor(doc.name);
    await expect(draft).toContainText(doc.edit);
    for (const other of docs.filter(other => other !== doc)) {
      await expect(draft).not.toContainText(other.edit);
    }
    await surface.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(draft).not.toContainText(doc.edit);
    await surface.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(draft).toContainText(doc.edit);

    await surface.getByLabel('Export format').selectOption(doc.format);
    const download = page.waitForEvent('download');
    await surface.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(`mixed-session.${doc.format}`));
    const preview = surface.getByRole('textbox', { name: 'Reopened export preview', exact: true });
    await expect(preview).toContainText(doc.edit);
    if (doc.format === 'docx') {
      await expect(surface.getByRole('list', { name: 'Reopened Word comments' }).getByText(/Mina Park · “stayed cold”/)).toBeVisible();
    } else if (doc.format === 'odt') {
      await expect(preview.locator('del')).toHaveCount(3);
    } else {
      await expect(preview.locator('section[data-fountain-epub-chapter]')).toHaveCount(2);
      const chart = preview.getByRole('img', { name: chartAlt });
      await chart.scrollIntoViewIfNeeded();
      await expect(chart).toHaveJSProperty('naturalWidth', 320);
    }
    await preview.screenshot({ path: info.outputPath(`reopened-${doc.format}.png`) });
  }
});
