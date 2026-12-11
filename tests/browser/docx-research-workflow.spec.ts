import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { docxResearchWorkflowJourney } from './docx-research-workflow-journey';
import { makeCharacterStyledWordComment, makeHighlightedWordComment, makeThemeColoredWordComment, wordCommentThemeSamples } from '../fixtures/docx-comment-style';
import { makeThemeColorDOCX, makeThemeShadingDOCX, wordThemeCellFills, wordThemeParagraphFills, wordThemeSamples } from '../fixtures/docx-theme-colors';

// The original manual audit uses a 90-second budget. Preserve its interactions
// and assertions; record each attempt separately, including CI retries.
test.use({ video: 'on', trace: 'on' });
test.setTimeout(90_000);

test('a researcher edits the actual Word paper and retains spacing through HTML and native export/reopen', async ({ page }, info) => {
  await docxResearchWorkflowJourney(page, info);
});

test('edits and reopens Word theme colors from the Conversion Lab', async ({ page }, info) => {
  const source = 'word-theme-colors.docx';
  const bytes = Buffer.from(makeThemeColorDOCX());
  await writeFile(info.outputPath(source), bytes);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: source, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
  });
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${source}`, exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const verify = async (scope: typeof editor, edited = false) => {
    for (const [label, color] of wordThemeSamples) {
      const rgb = color.slice(1).match(/../g)!.map(channel => Number.parseInt(channel, 16));
      const text = edited && label === 'Direct accent color' ? label + ' verified' : label;
      await expect(scope.getByText(text, { exact: true })).toHaveCSS('color', `rgb(${rgb.join(', ')})`);
    }
  };
  await verify(editor);
  await editor.getByText('Direct accent color', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' verified');
  await verify(editor, true);
  await editor.screenshot({ path: info.outputPath('theme-colors-editor.png') });

  await workspace.getByLabel('Export format').selectOption('docx');
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const exported = info.outputPath('theme-colors-exported.docx');
  await (await pending).saveAs(exported);
  await page.getByLabel('Choose documents').setInputFiles(exported);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: theme-colors-exported.docx', exact: true })
    .getByRole('textbox', { name: 'Imported document editor', exact: true });
  await verify(reopened, true);
});

test('edits and reopens Word theme backgrounds from the Conversion Lab', async ({ page }, info) => {
  const source = 'word-theme-shading.docx';
  const bytes = Buffer.from(makeThemeShadingDOCX());
  await writeFile(info.outputPath(source), bytes);
  await writeFile(info.outputPath('word-theme-shading-with-caches.docx'), makeThemeShadingDOCX({ cached: true }));
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: source, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
  });
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${source}`, exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const paint = (color: string | null) => color
    ? `rgb(${color.slice(1).match(/../g)!.map(channel => Number.parseInt(channel, 16)).join(', ')})`
    : 'rgba(0, 0, 0, 0)';
  const verify = async (scope: typeof editor, edited = false) => {
    for (const [label, color] of wordThemeParagraphFills) {
      const text = edited && label === 'Direct paragraph fill' ? label + ' verified' : label;
      await expect(scope.locator('p').filter({ hasText: new RegExp(`^${text}$`, 'u') })).toHaveCSS('background-color', paint(color));
    }
    for (const [label, color] of wordThemeCellFills) {
      await expect(scope.locator('td').filter({ hasText: label })).toHaveCSS('background-color', paint(color));
    }
  };
  await verify(editor);
  await editor.getByText('Direct paragraph fill', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' verified');
  await verify(editor, true);
  await editor.screenshot({ path: info.outputPath('theme-shading-editor.png') });

  await workspace.getByLabel('Export format').selectOption('docx');
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const exported = info.outputPath('theme-shading-exported.docx');
  await (await pending).saveAs(exported);
  await page.getByLabel('Choose documents').setInputFiles(exported);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: theme-shading-exported.docx', exact: true })
    .getByRole('textbox', { name: 'Imported document editor', exact: true });
  await verify(reopened, true);
});

test('preserves inherited and direct Word comment typography from named character styles through both exports', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  const source = 'comment-character-style.docx';
  const bytes = Buffer.from(makeCharacterStyledWordComment());
  await writeFile(info.outputPath(source), bytes);
  await page.getByLabel('Choose documents').setInputFiles({
    name: source, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
  });
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${source}`, exact: true });
  const thread = workspace.getByRole('region', { name: 'Thread by Mina Park' });
  const verify = async (scope: typeof thread) => {
    const inherited = scope.locator('span').filter({ hasText: /^Can we cite\s*$/u });
    const direct = scope.getByText('the temperature log', { exact: true });
    await expect(inherited).toHaveCSS('font-family', /^"?Liberation Mono"?$/u);
    await expect(inherited).toHaveCSS('font-size', '18px');
    await expect(inherited).toHaveCSS('color', 'rgb(57, 90, 66)');
    await expect(direct).toHaveCSS('font-family', /^"?Liberation Serif"?$/u);
    await expect(direct).toHaveCSS('font-size', '22px');
    await expect(direct).toHaveCSS('color', 'rgb(50, 83, 106)');
  };
  await verify(thread);
  await thread.screenshot({ path: info.outputPath('comment-character-style.png') });
  for (const [format, name] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const pending = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await pending).saveAs(info.outputPath(`comment-character-style.round-trip.${format}`));
    const reopened = workspace.getByRole('list', { name: `Reopened ${name} comments` });
    await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
    await verify(reopened);
  }
});

test('keeps Word comment theme colors in the review panel and both office exports', async ({ page }, info) => {
  const source = 'comment-theme-colors.docx';
  const bytes = Buffer.from(makeThemeColoredWordComment());
  await writeFile(info.outputPath(source), bytes);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: source, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
  });
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${source}`, exact: true });
  const thread = workspace.getByRole('region', { name: 'Thread by Mina Park' });
  const verify = async (scope: typeof thread) => {
    for (const [text, color] of wordCommentThemeSamples) {
      const rgb = color.slice(1).match(/../gu)!.map(channel => Number.parseInt(channel, 16));
      await expect(scope.getByText(text, { exact: true })).toHaveCSS('color', `rgb(${rgb.join(', ')})`);
    }
    await expect(scope.getByText('the temperature log', { exact: true })).toHaveCSS('font-size', '22px');
  };
  await verify(thread);
  await thread.screenshot({ path: info.outputPath('comment-theme-colors.png') });
  for (const [format, name] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const pending = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await pending).saveAs(info.outputPath(`comment-theme-colors.round-trip.${format}`));
    const reopened = workspace.getByRole('list', { name: `Reopened ${name} comments` });
    await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
    await verify(reopened);
  }
});

test('retains comment highlights after editing and both office exports', async ({ page }, info) => {
  const source = 'highlighted-review.docx';
  const bytes = Buffer.from(makeHighlightedWordComment());
  await writeFile(info.outputPath(source), bytes);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: source, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
  });
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${source}`, exact: true });
  const thread = workspace.getByRole('region', { name: 'Thread by Mina Park' });
  const verifyHighlights = async (scope: typeof thread) => {
    for (const [text, color] of [
      ['Can we cite', 'rgb(255, 255, 0)'],
      ['Use the field copy.', 'rgb(184, 227, 212)'],
      ['trip date', 'rgb(0, 255, 255)'],
    ]) {
      const highlight = scope.locator('mark').filter({ hasText: text });
      await expect(highlight).toHaveCSS('background-color', color!);
    }
    await expect(scope.locator('mark').filter({ hasText: 'the temperature log' })).toHaveCount(0);
  };
  await verifyHighlights(thread);
  await thread.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = thread.getByRole('textbox', { name: 'Edit comment' });
  await verifyHighlights(editor);
  await editor.press('Control+End');
  await editor.press('Enter');
  await page.keyboard.insertText('Attachment checked.');
  await thread.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(thread.getByText('Attachment checked.', { exact: true })).toBeVisible();
  await verifyHighlights(thread);
  await thread.screenshot({ path: info.outputPath('highlighted-review.png') });
  for (const [format, name] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const pending = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await pending).saveAs(info.outputPath(`highlighted-review.round-trip.${format}`));
    const reopened = workspace.getByRole('list', { name: `Reopened ${name} comments` });
    await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
    await expect(reopened.getByText('Attachment checked.', { exact: true })).toBeVisible();
    await verifyHighlights(reopened);
  }
});

test('exports a newly formatted range comment and reply to Word and Writer', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-docx/typography-review.docx'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: typography-review.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const panel = workspace.getByRole('complementary', { name: 'Word comments' });
  await editor.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const newComment = panel.getByRole('button', { name: 'New comment', exact: true });
  await newComment.press('Enter');
  const comment = panel.getByRole('textbox', { name: 'New comment', exact: true });
  await comment.fill('Check the report title.');
  await panel.getByRole('button', { name: 'Format text', exact: true }).click();
  await comment.press('Control+a');
  await panel.getByRole('button', { name: 'Bold', exact: true }).click();
  await panel.getByRole('button', { name: 'Create thread', exact: true }).press('Enter');

  const thread = panel.getByRole('region', { name: 'Thread by Local reviewer' });
  await expect(thread.getByRole('button', { name: /inline Field review/ })).toBeVisible();
  await expect(thread.locator('article p strong')).toHaveText('Check the report title.');
  await expect(newComment).toBeFocused();
  const reply = thread.getByRole('textbox', { name: 'Reply to thread by Local reviewer' });
  await reply.fill('Verified with the lab.');
  await thread.getByRole('button', { name: 'Format text', exact: true }).click();
  await reply.press('Control+a');
  await thread.getByRole('button', { name: 'Italic', exact: true }).click();
  await thread.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(thread.locator('article p em')).toHaveText('Verified with the lab.');
  await thread.screenshot({ path: info.outputPath('formatted-comment-and-reply.png') });

  for (const [format, application] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(`formatted-comment-and-reply.${format}`));
    const reopened = workspace.getByRole('list', { name: `Reopened ${application} comments` });
    const conversation = reopened.getByRole('listitem').filter({ hasText: /Local reviewer · “Field review”/ });
    await expect(conversation.locator('strong').filter({ hasText: 'Check the report title.' })).toHaveText('Check the report title.');
    await expect(conversation.locator('em')).toHaveText('Verified with the lab.');
  }
});

test('edits a formatted comment and retains it in Word and Writer downloads', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  const input = 'typography-review.docx';
  await page.getByLabel('Choose documents').setInputFiles(resolve(`tests/fixtures/native-docx/${input}`));
  const workspace = page.getByRole('region', { name: `Conversion workspace: ${input}`, exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const thread = workspace.getByRole('region', { name: 'Thread by Mina Park' });
  const verifyTypography = async (scope: typeof thread) => {
    await expect(scope.locator('strong u, u strong').filter({ hasText: 'the temperature log' })).toHaveText('the temperature log');
    const styled = scope.getByText('the temperature log', { exact: true });
    await expect(styled).toHaveCSS('font-family', /^"?Liberation Serif"?$/u);
    await expect(styled).toHaveCSS('font-size', '22px');
    await expect(styled).toHaveCSS('color', 'rgb(50, 83, 106)');
    await expect(scope.getByText(/Can we cite/)).not.toHaveCSS('font-size', '22px');
  };
  await verifyTypography(thread);
  await editor.locator('h1').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor.locator('h1')).toHaveText('Draft: Field review');
  await expect(editor.locator('[data-fountain-comment-thread="docx-comment-1"]')).toHaveText('stayed cold');
  const edit = thread.getByRole('button', { name: 'Edit', exact: true });
  const draft = thread.getByRole('textbox', { name: 'Edit comment', exact: true });
  await edit.click();
  await expect(draft).toBeFocused();
  expect((await draft.boundingBox())!.height).toBeLessThan(170);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Discard this draft.');
  await expect(draft).toContainText('Discard this draft.');
  await thread.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(edit).toBeFocused();
  await expect(thread).not.toContainText('Discard this draft.');

  await edit.click();
  await expect(draft).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Verified in the field.');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const formatActions = thread.getByRole('group', { name: 'Comment formatting' });
  const bold = formatActions.getByRole('button', { name: 'Bold', exact: true });
  await bold.click();
  const newBold = draft.locator('strong').filter({ hasText: 'Verified in the field.' });
  await expect(newBold).toHaveText('Verified in the field.');
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await formatActions.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(newBold).toHaveCount(0);
  await formatActions.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(newBold).toHaveText('Verified in the field.');
  await verifyTypography(draft);
  await thread.screenshot({ path: info.outputPath('formatted-comment-edit.png') });
  await thread.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(draft).toHaveCount(0);
  await expect(thread.locator('strong').filter({ hasText: 'Verified in the field.' })).toBeVisible();
  await expect(editor).not.toContainText('Verified in the field.');
  for (const [format, application] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(`typography-review.edited.${format}`));
    const reopened = workspace.getByRole('list', { name: `Reopened ${application} comments` });
    await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
    await verifyTypography(reopened);
    await expect(reopened.locator('strong').filter({ hasText: 'Verified in the field.' })).toBeVisible();
  }
});

for (const [input, editorName] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
  test(`reads a formatted ${editorName} comment and keeps it intact while editing and converting the paper`, async ({ page }, info) => {
    const citationURL = 'https://example.com/field-log?day=12&view=review#temperature';
    const citation = { name: 'field temperature log', exact: true };
    let requests = 0;
    await page.context().route(/^https:\/\/example\.com\/field-log\?/u, route => {
      requests++;
      return route.fulfill({ body: 'Field log', contentType: 'text/plain' });
    });
    await page.goto('/conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles(resolve(`tests/fixtures/native-${input}/linked-review.${input}`));
    const workspace = page.getByRole('region', { name: `Conversion workspace: linked-review.${input}`, exact: true });
    const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
    const thread = workspace.getByRole('region', { name: 'Thread by Mina Park' });
    await expect(thread.locator('strong u, u strong').filter({ hasText: 'the temperature log' })).toHaveText('the temperature log');
    await expect(thread.locator('em')).toHaveText('trip date');
    await expect(thread.getByRole('link', citation)).toHaveAttribute('href', citationURL);
    const lineBreaks = input === 'docx' ? 1 : 0;
    await expect(thread.locator('p').filter({ hasText: 'Use the field copy.' }).locator('br')).toHaveCount(lineBreaks);
    await editor.locator('h1').first().click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText('Draft: ');
    await expect(editor.locator('h1')).toHaveText('Draft: Field review');
    await expect(editor.locator(`[data-fountain-comment-thread="${input}-comment-1"]`)).toHaveText('stayed cold');
    await thread.screenshot({ path: info.outputPath('rich-comment-editor.png') });

    for (const [format, application] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
      await workspace.getByLabel('Export format').selectOption(format);
      const download = page.waitForEvent('download');
      await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
      await (await download).saveAs(info.outputPath(`linked-review.edited.${format}`));
      const reopened = workspace.getByRole('list', { name: `Reopened ${application} comments` });
      await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
      await expect(reopened.locator('strong u, u strong')).toHaveText('the temperature log');
      await expect(reopened.locator('em')).toHaveText('trip date');
      await expect(reopened.getByRole('link', citation)).toHaveAttribute('href', citationURL);
      await expect(reopened.locator('p').filter({ hasText: 'Use the field copy.' }).locator('br')).toHaveCount(lineBreaks);
      await reopened.screenshot({ path: info.outputPath(`rich-comment-reopened-${format}.png`) });
    }
    expect(requests).toBe(0);
    const activate = page.waitForEvent('popup');
    await thread.getByRole('link', citation).focus();
    await page.keyboard.press('Enter');
    const destination = await activate;
    await destination.waitForURL(citationURL);
    await expect(destination.locator('body')).toHaveText('Field log');
    expect(requests).toBe(1);
    await destination.close();
  });
}

for (const [input, editorName] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
  test(`replies to a native ${editorName} comment and exports the moved range to Word and Writer`, async ({ page }, info) => {
    await page.goto('/conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles(resolve(`tests/fixtures/native-${input}/thread-review.${input}`));
    const workspace = page.getByRole('region', { name: `Conversion workspace: thread-review.${input}`, exact: true });
    const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
    const panel = workspace.getByRole('complementary', { name: `${editorName} comments`, exact: true });
    const mina = panel.getByRole('region', { name: 'Thread by Mina Park' });
    const ada = panel.getByRole('region', { name: 'Thread by Ada Rivera' });
    await expect(mina.getByText(/cite the temperature log/)).toBeVisible();
    await expect(mina.getByText('Nora Chen', { exact: true })).toBeVisible();
    await expect(mina.getByText('Resolved', { exact: true })).toBeVisible();
    await expect(ada.getByText('Confirm the count.')).toBeVisible();
    await expect(ada.locator('time')).toHaveCount(0);
    await editor.locator('p').first().click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText('Draft: ');
    await expect(editor).toContainText('Draft: Field review');
    await expect(editor.locator(`[data-fountain-comment-thread="${input}-comment-1"]`)).toHaveText('stayed cold');
    await mina.getByRole('button', { name: 'Reopen', exact: true }).click();
    await mina.getByRole('button', { name: /inline stayed cold/i }).click();
    const reply = mina.getByRole('form', { name: 'Reply to thread by Mina Park', exact: true });
    await reply.getByRole('textbox', { name: 'Reply to thread by Mina Park', exact: true }).fill('Temperature confirmed in Fountain.');
    await mina.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(mina.getByText('Temperature confirmed in Fountain.')).toBeVisible();
    await mina.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(mina.getByText('Resolved', { exact: true })).toBeVisible();
    await panel.screenshot({ path: info.outputPath('comment-panel.png') });

    for (const [format, application] of [['docx', 'Word'], ['odt', 'Writer']] as const) {
      await workspace.getByLabel('Export format').selectOption(format);
      const download = page.waitForEvent('download');
      await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
      const path = info.outputPath(`thread-review.edited.${format}`);
      await (await download).saveAs(path);
      const files = unzipSync(await readFile(path));
      const body = strFromU8(files[format === 'docx' ? 'word/document.xml' : 'content.xml']!);
      expect(body).toContain(format === 'docx' ? '<w:commentRangeStart ' : '<office:annotation-end ');
      if (format === 'docx') {
        expect(strFromU8(files['word/comments.xml']!)).toContain('w:author="Local reviewer"');
        expect(strFromU8(files['word/commentsExtended.xml']!)).toContain('w15:done="1"');
      } else {
        const parent = /<office:annotation office:name="([^"]+)" loext:resolved="true">/u.exec(body)?.[1];
        expect(parent).toBeTruthy();
        expect(body.split(`loext:parent-name="${parent}"`)).toHaveLength(3);
      }
      const reopened = workspace.getByRole('list', { name: `Reopened ${application} comments` });
      await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
      const thread = reopened.getByRole('listitem').filter({ hasText: 'Mina Park' });
      await expect(thread.locator('p').filter({ hasText: /Temperature confirmed in Fountain/ }).locator('strong')).toHaveText('Local reviewer ·');
      await expect(thread.locator('p').filter({ hasText: /Temperature log attached/ }).locator('strong')).toHaveText('Nora Chen ·');
      await expect(thread.getByText('· Resolved', { exact: true })).toBeVisible();
      await expect(reopened.getByText(/Confirm the count/)).toBeVisible();
      await reopened.screenshot({ path: info.outputPath(`${format}-thread-reopened.png`) });
    }
  });
}

test('reviews pending Word text edits and exports both decisions to DOCX and ODT', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-docx/sample-revisions.docx'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: sample-revisions.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  const deletion = review.getByRole('listitem').filter({ hasText: 'Deletion' });
  await expect(deletion.getByText('Mina Park')).toBeVisible();
  await expect(editor.locator('ins')).toHaveText('sealed,');
  await expect(editor.locator('del')).toHaveText('old');
  await deletion.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(editor.locator('del')).toHaveCount(0);
  await expect(editor).toContainText('the old labels');
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  await expect(editor.locator('del')).toHaveText('old');
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor).toContainText('Draft: Sample review');
  await editor.screenshot({ path: info.outputPath('word-edits-in-editor.png') });
  await review.screenshot({ path: info.outputPath('word-edits-panel.png') });

  for (const format of ['docx', 'odt'] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    const path = info.outputPath(`sample-revisions.edited.${format}`);
    await (await download).saveAs(path);
    const files = unzipSync(await readFile(path));
    const body = strFromU8(files[format === 'docx' ? 'word/document.xml' : 'content.xml']!);
    expect(body).toContain(format === 'docx' ? '<w:delText xml:space="preserve">old </w:delText>' : '<text:deletion>');
    if (format === 'docx') expect(body).toMatch(/<w:ins w:id="\d+" w:author="Mina Park"/u);
    const reopened = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
    await expect(reopened.locator('ins')).toHaveText('sealed,');
    await expect(reopened.locator('del')).toHaveText('old');
  }
});

test('reviews native Word formatting, restores earlier marks and downloads the pending decision', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-docx/format-review.docx'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: format-review.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const italic = editor.locator('em').filter({ hasText: 'sterile vials' });
  const bold = editor.locator('strong').filter({ hasText: 'sterile vials' });
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(review.getByRole('listitem').getByText('Mina Park')).toBeVisible();
  await expect(italic).toBeVisible();
  await expect(bold).toBeVisible();

  await review.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(review.getByText('No changes to review.')).toBeVisible();
  await expect(italic).toBeVisible();
  await expect(bold).toHaveCount(0);
  await editor.screenshot({ path: info.outputPath('rejected-format-editor.png') });
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(bold).toBeVisible();

  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor).toContainText('Draft: Field protocol');
  await editor.screenshot({ path: info.outputPath('pending-format-editor.png') });
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('format-review.edited.docx');
  await (await download).saveAs(path);
  const xml = strFromU8(unzipSync(await readFile(path))['word/document.xml']!);
  expect(xml).toMatch(/<w:rPrChange w:id="\d+" w:author="Mina Park"[^>]*><w:rPr>[^]*?<w:b w:val="0"\/>[^]*?<w:i\/>[^]*?<\/w:rPr><\/w:rPrChange>/u);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('[data-fountain-suggestion]')).toHaveText('sterile vials');
});

test('reviews native Word table rows and downloads the pending table after undo', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-docx/row-review.docx'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: row-review.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const grid = editor.getByRole('table');
  await expect(review.getByText('6 open suggestions')).toBeVisible();
  await expect(grid.locator('tr.fountain-tracked-suggestion--structure')).toHaveCount(2);
  const removed = review.getByRole('listitem').filter({ hasText: 'Structure' }).filter({ hasText: 'Retired inlet' });
  await removed.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(grid.getByRole('row')).toHaveCount(3);
  await expect(grid.getByRole('cell', { name: 'Retired inlet' })).toHaveCount(0);
  await expect(review.getByText('3 open suggestions')).toBeVisible();
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(review.getByText('6 open suggestions')).toBeVisible();
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor).toContainText('Draft: Sampling schedule');
  await grid.screenshot({ path: info.outputPath('pending-row-review.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('row-review.edited.docx');
  await (await download).saveAs(path);
  const body = strFromU8(unzipSync(await readFile(path))['word/document.xml']!);
  expect(body).toMatch(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:del w:id="\d+" w:author="Mina Park"[^>]*\/><\/w:trPr>/u);
  expect(body).toMatch(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:ins w:id="\d+" w:author="Mina Park"[^>]*\/><\/w:trPr>/u);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.getByRole('row')).toHaveCount(4);
  await expect(preview).toContainText('Retired inlet');
  await expect(preview).toContainText('Overflow inlet');
});

test('keeps native Word paragraph direction and alignment through editing and download', async ({ page }, info) => {
  const parts = [
    '<w:bidi/><w:ind w:left="600" w:right="200"/><w:jc w:val="start"/>',
    '<w:bidi/><w:ind w:left="600" w:right="200"/><w:jc w:val="right"/>',
    '<w:bidi w:val="0"/><w:ind w:left="600" w:right="200"/><w:jc w:val="end"/>',
    '<w:pStyle w:val="Heading2"/><w:bidi/><w:ind w:left="600" w:right="200"/><w:jc w:val="end"/>',
  ];
  const labels = ['NativeRtl', 'NativeLeft', 'NativeLtr', 'NativeHeading'];
  const paragraphs = parts.map((properties, index) =>
    `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t>שלום ${labels[index]} 17.</w:t></w:r></w:p>`).join('');
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const fonts = '<w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans" w:cs="Liberation Sans"/>';
  const headingProperties = '<w:spacing w:before="240" w:after="0" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="1"/>';
  const styles = `<w:styles xmlns:w="${word}"><w:docDefaults><w:rPrDefault><w:rPr>${fonts}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="Heading 2"/><w:pPr>${headingProperties}</w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style></w:styles>`;
  const source = Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/_rels/document.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'word/styles.xml': strToU8(styles),
    'word/document.xml': strToU8(`<w:document xmlns:w="${word}"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  }));
  await writeFile(info.outputPath('direction-source.docx'), source);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({ name: 'direction-source.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: source });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: direction-source.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const expected = [['rtl', 'start'], ['rtl', 'left'], ['ltr', 'end'], ['rtl', 'end']];
  const check = async (surface: typeof editor) => {
    for (const [index, label] of labels.entries()) {
      const line = surface.locator('p,h2').filter({ hasText: label });
      await expect(line).toHaveCSS('direction', expected[index]![0]!);
      await expect(line).toHaveCSS('text-align', expected[index]![1]!);
    }
    await expect(surface.locator('h2')).toContainText('NativeHeading');
    await expect(surface.locator('h2')).toHaveCSS('margin-block-start', '16px');
  };
  await check(editor);
  const edited = editor.locator('p').filter({ hasText: 'NativeLtr' });
  await edited.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Reviewed.');
  await expect(edited).toHaveText('שלום NativeLtr 17. Reviewed.');
  await editor.screenshot({ path: info.outputPath('direction-edited.png') });
  await workspace.getByRole('combobox', { name: 'Export format', exact: true }).selectOption('docx');
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  await (await download).saveAs(info.outputPath('direction-exported.docx'));
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  const reader = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await check(reader);
  await expect(reader).toContainText('NativeLtr 17. Reviewed.');
});
