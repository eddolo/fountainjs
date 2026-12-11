import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { expect, type Page, type Request, type TestInfo } from '@playwright/test';

export async function runMarkdownSourceReviewJourney(page: Page, info: TestInfo) {
  const handoff = 'Release handoff -- Keep rollback handy.';
  const source = [
    '\uFEFF<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">', '', '# Research draft', '',
    '> Keep the incident summary in the quote.', '2. Review the logs', '3. Post the update', '',
    '- > Release handoff', '  --', 'Keep rollback handy.', '- Deploy the release', '',
    '<script>window.sourceRan = true</script>', '',
    'Note <lab-observation data-reading="18" onclick="window.unknownTagRan = true">The **sensor** drifted.</lab-observation>.', '',
    '<field-observations data-origin="field-notes" style="display:none" onclick="window.unknownTagRan = true">',
    '<p>An editable note.</p>',
    '<ul><li>Check the sensor</li><li>Log the reading</li></ul>',
    '</field-observations>', '',
    '<javascript:alert(1)> https://example.test <https://example.org>', '',
    '![Remote image](https://example.invalid/review-probe.png)', '',
    'Draft body.', '', '<div title="unfinished',
  ].join('\r\n');
  await page.goto('/conversion-lab.html');
  const files = page.getByLabel('Choose documents');
  const upload = (name: string) => files.setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(source) });
  const mode = page.getByRole('checkbox', { name: /^Use CommonMark source review for Markdown/ });
  await mode.check();
  await upload('review.md');
  const review = page.getByRole('region', { name: 'Conversion workspace: review.md' });
  const editor = review.getByRole('textbox', { name: 'Imported document editor' });
  await expect(review).toContainText('This file uses CommonMark source review');
  await expect(editor.locator('blockquote').first()).toHaveText('Keep the incident summary in the quote.');
  await expect(editor.locator('blockquote + ol')).toHaveAttribute('start', '2');
  await expect(editor.locator('blockquote + ol li')).toHaveText(['Review the logs', 'Post the update']);
  await expect(editor.locator('ul > li > blockquote')).toHaveText(handoff);
  await expect(editor.locator('ul').first().locator(':scope > li')).toHaveText([handoff, 'Deploy the release']);
  await expect(editor.locator('[data-fountain-inert-raw-text]')).toContainText('window.sourceRan = true');
  await expect(editor.locator('[data-fountain-source-eof]')).toContainText('<div title="unfinished');
  await expect(editor.locator('[data-fountain-inert-anchor]')).toHaveCount(1);
  const observation = editor.locator('[data-fountain-inert-inline] [data-fountain-inert-content]');
  await expect(observation).toHaveText('The sensor drifted.');
  await expect(observation.locator('strong')).toHaveText('sensor');
  const group = editor.locator('[data-fountain-inert-block]');
  const note = group.locator(':scope > [data-fountain-inert-content] > p');
  await expect(note).toHaveText('An editable note.');
  await expect(group.locator('li')).toHaveText(['Check the sensor', 'Log the reading']);
  await expect(editor.locator('lab-observation, field-observations, [onclick]')).toHaveCount(0);
  await expect(editor.getByRole('link')).toHaveCount(1);

  await mode.uncheck();
  await upload('literal.md');
  const literal = page.getByRole('region', { name: 'Conversion workspace: literal.md' });
  await expect(literal).toContainText('literal HTML inside Markdown');
  await expect(literal.getByRole('textbox', { name: 'Imported document editor' })).toContainText('<script>');
  await page.getByRole('navigation', { name: 'Imported files' }).getByRole('button', { name: 'review.md', exact: true }).click();
  await expect(review).toContainText('This file uses CommonMark source review');
  await observation.locator('strong').click();
  await page.keyboard.insertText('new ');
  await expect(observation).toContainText('new ');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(observation).toHaveText('The sensor drifted.');
  expect(await page.evaluate(() => Reflect.has(window, 'unknownTagRan'))).toBe(false);
  await note.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Verified.');
  await expect(note).toHaveText('An editable note. Verified.');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(note).toHaveText('An editable note.');
  await editor.getByText('Draft body.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Reviewed in Fountain.');
  await expect(editor).toContainText('Draft body. Reviewed in Fountain.');
  await editor.screenshot({ path: info.outputPath('source-review-editor.png') });

  async function download(format: 'markdown' | 'html' | 'json', extension: 'md' | 'html' | 'json') {
    await review.getByRole('combobox', { name: 'Export format' }).selectOption(format);
    const pending = page.waitForEvent('download');
    await review.getByRole('button', { name: 'Download export', exact: true }).click();
    const path = info.outputPath('source-review.' + extension);
    await (await pending).saveAs(path);
    await expect(review.getByRole('textbox', { name: 'Reopened export preview' })).toContainText('Draft body. Reviewed in Fountain.');
    return path;
  }
  expect(await readFile(await download('markdown', 'md'), 'utf8')).toBe(
    source.replace('Draft body.', 'Draft body. Reviewed in Fountain.'),
  );
  const jsonPath = await download('json', 'json');
  const savedModel = JSON.parse(await readFile(jsonPath, 'utf8'));
  const readerPath = await download('html', 'html');
  await expect(review.getByRole('checkbox', { name: 'Omit Markdown’s editor-only caret paragraphs in HTML' })).toBeChecked();
  const reader = await page.context().newPage();
  const remoteRequests: Request[] = [];
  reader.on('request', request => { if (request.url().startsWith('https:')) remoteRequests.push(request); });
  try {
    await reader.goto(pathToFileURL(readerPath).href);
    await expect(reader.locator('script')).toHaveCount(0);
    await expect(reader.locator('[data-fountain-inert-raw-text]')).toContainText('window.sourceRan = true');
    const retained = reader.locator('[data-fountain-inert-inline]');
    await expect(retained.locator('strong')).toHaveText('sensor');
    await expect(retained).toHaveAttribute('data-fountain-inert-data', /"data-reading":"18"/);
    const retainedGroup = reader.locator('[data-fountain-inert-block]');
    await expect(retainedGroup).toHaveAttribute('data-fountain-inert-data', /"data-origin":"field-notes"/);
    await expect(retainedGroup.locator('li')).toHaveText(['Check the sensor', 'Log the reading']);
    await expect(reader.locator('lab-observation, field-observations, [onclick]')).toHaveCount(0);
    await expect(reader.locator('[data-fountain-source-eof]')).toContainText('<div title="unfinished');
    await expect(reader.locator('body')).toHaveAttribute('data-fountain-html-source-envelope', /Transitional/);
    await expect(reader.locator('blockquote + ol')).toHaveAttribute('start', '2');
    await expect(reader.locator('blockquote + ol li')).toHaveText(['Review the logs', 'Post the update']);
    await expect(reader.locator('ul > li > blockquote')).toHaveText(handoff);
    await expect(reader.locator('ul').first().locator(':scope > li')).toHaveText([handoff, 'Deploy the release']);
    await expect(reader.locator('body')).toContainText('Draft body. Reviewed in Fountain.');
    await expect(reader.locator('a')).toHaveCount(1);
    await expect(reader.locator('a')).toHaveAttribute('href', 'https://example.org');
    await expect(reader.locator('img')).toHaveAttribute('src', 'https://example.invalid/review-probe.png');
    expect(await reader.evaluate(() => Reflect.has(window, 'sourceRan'))).toBe(false);
    // Chromium emits request events for resources it blocks before network I/O.
    for (const request of remoteRequests) expect(request.failure()?.errorText).toMatch(/csp/i);
    await reader.screenshot({ path: info.outputPath('source-review-reader.png'), fullPage: true });
  } finally { await reader.close(); }

  await mode.check();
  await files.setInputFiles([jsonPath, readerPath]);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: source-review.json' });
  await expect(reopened).toContainText('This file uses CommonMark source review');
  await expect(reopened.getByRole('textbox', { name: 'Imported document editor' })).toContainText('Draft body. Reviewed in Fountain.');
  const pending = page.waitForEvent('download');
  await reopened.getByRole('button', { name: 'Download export', exact: true }).click();
  const reopenedPath = info.outputPath('reopened-review.json');
  await (await pending).saveAs(reopenedPath);
  expect(JSON.parse(await readFile(reopenedPath, 'utf8'))).toEqual(savedModel);

  await page.getByRole('navigation', { name: 'Imported files' }).getByRole('button', { name: 'source-review.html', exact: true }).click();
  const html = page.getByRole('region', { name: 'Conversion workspace: source-review.html' });
  const htmlEditor = html.getByRole('textbox', { name: 'Imported document editor' });
  await expect(htmlEditor.locator('blockquote + ol')).toHaveAttribute('start', '2');
  await expect(htmlEditor.locator('ul > li > blockquote')).toHaveText(handoff);
  await expect(htmlEditor.locator('[data-fountain-inert-raw-text]')).toContainText('window.sourceRan = true');
  await expect(htmlEditor.locator('[data-fountain-inert-anchor]')).toHaveCount(1);
  await expect(htmlEditor.locator('[data-fountain-inert-inline] strong')).toHaveText('sensor');
  await expect(htmlEditor.locator('[data-fountain-inert-block] li')).toHaveText(['Check the sensor', 'Log the reading']);
  await expect(htmlEditor.locator('[data-fountain-source-eof]')).toContainText('<div title="unfinished');
  expect(await page.evaluate(() => Reflect.has(window, 'sourceRan'))).toBe(false);
  await htmlEditor.screenshot({ path: info.outputPath('source-review-reopened-html.png') });

  const appendSource = [
    '\uFEFF<!DOCTYPE HTML>', '', '<script>window.sourceRan = true</script>', '', 'Original _emphasis_.', '',
  ].join('\r\n');
  await files.setInputFiles({ name: 'append-source.md', mimeType: 'text/markdown', buffer: Buffer.from(appendSource) });
  const appendWorkspace = page.getByRole('region', { name: 'Conversion workspace: append-source.md' });
  const appendEditor = appendWorkspace.getByRole('textbox', { name: 'Imported document editor' });
  await appendEditor.locator('p').filter({ hasText: 'Original emphasis.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('New paragraph.');
  await expect(appendEditor.locator('p').last()).toHaveText('New paragraph.');
  await appendWorkspace.getByRole('combobox', { name: 'Export format' }).selectOption('markdown');
  const appendDownload = page.waitForEvent('download');
  await appendWorkspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const appendedPath = info.outputPath('appended-source.md');
  await (await appendDownload).saveAs(appendedPath);
  expect(await readFile(appendedPath, 'utf8')).toBe(appendSource + '\r\nNew paragraph.');
  await files.setInputFiles(appendedPath);
  const reopenedAppend = page.getByRole('region', { name: 'Conversion workspace: appended-source.md' })
    .getByRole('textbox', { name: 'Imported document editor' });
  await expect(reopenedAppend.locator('p').last()).toHaveText('New paragraph.');
  await expect(reopenedAppend.locator('[data-fountain-inert-raw-text]')).toContainText('window.sourceRan = true');
  expect(await page.evaluate(() => Reflect.has(window, 'sourceRan'))).toBe(false);
  await reopenedAppend.screenshot({ path: info.outputPath('appended-source-editor.png') });

  const multilineLink = 'Before\r\n<a href="./guide">\r\nRelease notes</a>.\r\n\r\nDraft body.\r\n';
  await files.setInputFiles({ name: 'multiline-link.md', mimeType: 'text/markdown', buffer: Buffer.from(multilineLink) });
  const linkWorkspace = page.getByRole('region', { name: 'Conversion workspace: multiline-link.md' });
  const linkEditor = linkWorkspace.getByRole('textbox', { name: 'Imported document editor' });
  await expect(linkEditor.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', './guide');
  await linkEditor.getByText('Draft body.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Ready for review.');
  await linkWorkspace.getByRole('combobox', { name: 'Export format' }).selectOption('markdown');
  const savedMarkdown = page.waitForEvent('download');
  await linkWorkspace.getByRole('button', { name: 'Download export', exact: true }).click();
  expect(await readFile(await (await savedMarkdown).path(), 'utf8')).toBe(multilineLink.replace('Draft body.', 'Draft body. Ready for review.'));

  await linkWorkspace.getByRole('combobox', { name: 'Export format' }).selectOption('html');
  const savedHTML = page.waitForEvent('download');
  await linkWorkspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const linkOutput = info.outputPath('multiline-link.html');
  await (await savedHTML).saveAs(linkOutput);
  await expect(linkWorkspace).toContainText('Exact Fountain document equality after reopening.');
  await files.setInputFiles(linkOutput);
  const linkReopen = page.getByRole('region', { name: 'Conversion workspace: multiline-link.html' }).getByRole('textbox', { name: 'Imported document editor' });
  await expect(linkReopen.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', './guide');
  await expect(linkReopen).toContainText('Draft body. Ready for review.');
  await linkReopen.screenshot({ path: info.outputPath('multiline-link-reopened.png') });
}
