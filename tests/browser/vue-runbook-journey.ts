import { checkResetControls, formatFieldSuffix, resetAfterUndo } from './form-formatting';
import { expect, type Page, type TestInfo } from '@playwright/test';

export async function vueDocumentFieldJourney(page: Page, info: TestInfo) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/developers.html');
  await page.getByRole('link', { name: 'Vue runbook', exact: true }).click();
  await expect(page).toHaveURL(/\/demos\/vue-runbook\.html$/u);
  const form = page.getByRole('region', { name: 'Release review form' });
  const controls = form.getByRole('group', { name: 'Notes formatting' });
  const notes = form.getByRole('textbox', { name: 'Review notes' });
  const release = form.getByRole('textbox', { name: 'Release', exact: true });
  const preview = form.getByRole('button', { name: 'Preview submission' });
  const payload = form.getByLabel('Review submission payload');
  const initial = 'Confirm the rollback plan.';
  await expect(notes).toHaveText(initial);
  await release.fill('Winter release');
  await notes.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Owner confirmed.');
  await expect(notes).toHaveText(initial + ' Owner confirmed.');
  await expect(release).toHaveValue('Winter release');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes).toHaveText(initial);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(notes).toHaveText(initial + ' Owner confirmed.');
  await formatFieldSuffix(notes, controls, 'Owner confirmed.');
  await preview.click();
  const submission = JSON.parse(await payload.innerText());
  expect(submission).toMatchObject({
    release: 'Winter release',
    notes: { type: 'doc', attrs: { workflow: 'release-review' }, content: [
      { type: 'paragraph', content: [
        { type: 'text', text: initial + ' ' },
        { type: 'text', text: 'Owner confirmed.', marks: [{ type: 'strong' }] },
      ] },
    ] },
  });
  await form.screenshot({ path: info.outputPath('vue-review-form-submitted.png') });

  const mounted = await notes.elementHandle();
  const readOnly = form.getByRole('checkbox', { name: 'Read-only review notes' });
  await readOnly.check();
  await expect(form.getByRole('button', { name: 'Clear notes' })).toBeDisabled();
  await expect(controls.locator('button:disabled')).toHaveCount(3);
  await expect(notes).toHaveAttribute('aria-readonly', 'true');
  await notes.focus();
  await expect(notes).toBeFocused();
  await page.keyboard.insertText(' Cannot edit.');
  await expect(notes).toHaveText(initial + ' Owner confirmed.');
  await preview.click();
  expect(JSON.parse(await payload.innerText())).toEqual(submission);
  await form.screenshot({ path: info.outputPath('vue-review-form-read-only.png') });

  const disabled = form.getByRole('checkbox', { name: 'Disable review notes' });
  await disabled.check();
  await expect(controls.locator('button:disabled')).toHaveCount(3);
  await expect(form.locator('.bare-editor')).toHaveAttribute('inert', '');
  await expect(form.locator('.bare-editor [role="textbox"]')).toHaveAttribute('contenteditable', 'false');
  await preview.click();
  expect(JSON.parse(await payload.innerText())).toEqual({ release: 'Winter release' });
  await disabled.uncheck();
  await expect(notes).toHaveText(initial + ' Owner confirmed.');
  await expect(notes).toHaveAttribute('aria-readonly', 'true');
  await readOnly.uncheck();
  expect(await notes.evaluate((element, original) => element === original, mounted)).toBe(true);
  await notes.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes.locator('strong')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes).toHaveText(initial);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(notes).toHaveText(initial + ' Owner confirmed.');

  await form.getByRole('button', { name: 'Clear notes' }).click();
  await expect(notes).toHaveText('');
  await notes.click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes).toHaveText('');
  await page.keyboard.type('New review notes.');
  await expect(notes).toHaveText('New review notes.');
  await disabled.check();
  await form.getByRole('button', { name: 'Reset review' }).click();
  await checkResetControls(controls);
  await expect(notes).toHaveText(initial);
  await expect(release).toHaveValue('November update');
  await expect(disabled).not.toBeChecked();
  await expect(readOnly).not.toBeChecked();
  await expect(payload).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Vue runbook editor' })).toContainText('Inspect the packed npm artifact');
  await resetAfterUndo(notes, controls, form.getByRole('button', { name: 'Reset review' }));
  await form.screenshot({ path: info.outputPath('vue-review-form-reset.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  const narrow = await form.boundingBox();
  expect(narrow?.x).toBeGreaterThanOrEqual(0);
  expect(narrow!.x + narrow!.width).toBeLessThanOrEqual(390);
  await form.screenshot({ path: info.outputPath('vue-review-form-narrow.png') });
  expect(errors).toEqual([]);
}

/** Public controls and native keyboard input, not calls to a hidden test editor. */
export async function vueRunbookJourney(page: Page, info: TestInfo) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demos/vue-runbook.html');
  const workspace = page.locator('[data-vue-runbook]');
  const editor = page.getByRole('textbox', { name: 'Vue runbook editor' });
  await expect(editor).toBeVisible();
  const inspector = workspace.locator('.demo-output pre');
  const initial = await inspector.textContent();
  const text = 'Release notes verified by the team.';
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(text);
  await expect(editor).toContainText(text);
  await expect(inspector).toContainText(text);
  // Backward selection must remain attached when a Vue toolbar command runs.
  for (let character = 0; character < text.length; character++) await page.keyboard.press('Shift+ArrowLeft');
  await workspace.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([text]);
  const edited = await inspector.textContent();
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(workspace.getByRole('status')).toContainText('undo history retained');
  await expect(inspector).toHaveText(edited!);
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([text]);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('strong')).toHaveCount(0);
  await expect(editor).toContainText(text);
  await workspace.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([text]);
  const task = editor.getByRole('checkbox').nth(1);
  await expect(task).not.toBeChecked();
  await task.check();
  await expect(task).toBeChecked();
  const updated = await inspector.textContent();
  expect(updated).not.toBe(initial);
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).click();
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).click();
  await expect(task).toBeChecked();
  await expect(inspector).toHaveText(updated!);
  expect((await workspace.locator('.demo-output').boundingBox())!.height).toBeLessThanOrEqual(760);
  await workspace.locator('.demo-surface').scrollIntoViewIfNeeded();
  const screenshot = info.outputPath('vue-edited-runbook.png');
  await page.screenshot({ path: screenshot });
  await info.attach('Vue runbook after editing and view remount', { path: screenshot, contentType: 'image/png' });
  await workspace.getByRole('button', { name: 'markdown', exact: true }).click();
  await expect(inspector).toContainText(`**${text}**`);
  await expect(inspector).toContainText('- [x] Inspect the packed npm artifact');
  // Size a table, edit it, and recover deletion through the Vue controls.
  await editor.locator('p').last().click();
  await page.keyboard.press('End');
  await workspace.getByRole('button', { name: 'Quote', exact: true }).click();
  await expect(editor.locator('blockquote')).toContainText(text);
  await workspace.getByRole('button', { name: 'Remove quote', exact: true }).click();
  await expect(editor.locator('blockquote')).toHaveCount(0);
  await workspace.getByLabel('Table rows', { exact: true }).fill('3');
  await workspace.getByLabel('Table columns', { exact: true }).fill('4');
  await workspace.getByRole('button', { name: '+ Table', exact: true }).click();
  await expect(editor.locator('table tr')).toHaveCount(3);
  await expect(editor.locator('table th, table td')).toHaveCount(12);
  await editor.locator('table th').first().click();
  await page.keyboard.type('Release owner');
  await workspace.locator('summary').filter({ hasText: 'Table options' }).click();
  await workspace.getByRole('button', { name: 'Add row below', exact: true }).click();
  await expect(editor.locator('table tr')).toHaveCount(4);
  await workspace.getByRole('button', { name: 'Add column right', exact: true }).click();
  await expect(editor.locator('table th, table td')).toHaveCount(20);
  await workspace.getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(editor.locator('table')).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('table th, table td')).toHaveCount(20);
  await expect(editor.locator('table')).toContainText('Release owner');
  await editor.locator('table').scrollIntoViewIfNeeded();
  const tableShot = info.outputPath('vue-table-controls.png');
  await page.screenshot({ path: tableShot });
  await info.attach('Vue table recovery', { path: tableShot, contentType: 'image/png' });
  // Real page navigation destroys the app and a new visit gets a new editor.
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Demos' }).click();
  await expect(page).toHaveURL(/demos\.html$/);
  await page.goto('/demos/vue-runbook.html');
  await expect(editor).toBeVisible();
  await expect(editor).not.toContainText(text);
  expect(errors).toEqual([]);
}
