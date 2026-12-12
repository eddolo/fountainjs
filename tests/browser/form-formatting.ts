import { expect, type Locator } from '@playwright/test';

export async function formatFieldSuffix(editor: Locator, controls: Locator, suffix: string) {
  const keyboard = editor.page().keyboard;
  const bold = controls.getByRole('button', { name: 'Bold' });
  const formatted = editor.locator('strong').filter({ hasText: suffix });
  for (const _ of suffix) await keyboard.press('Shift+ArrowLeft');
  await bold.click();
  await expect(formatted).toHaveText(suffix);
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await controls.getByRole('button', { name: 'Undo' }).click();
  await expect(formatted).toHaveCount(0);
  await expect(editor).toContainText(suffix);
  const redo = controls.getByRole('button', { name: 'Redo' });
  await redo.focus();
  await keyboard.press('Space');
  await expect(formatted).toHaveText(suffix);
  await expect(controls.getByRole('button', { name: 'Redo' })).toBeDisabled();
}

export async function checkResetControls(controls: Locator) {
  await expect(controls.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(controls.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(controls.getByRole('button', { name: 'Bold' })).toBeEnabled();
}

// The visible value already equals the initial value, but Redo still contains private input.
export async function resetAfterUndo(editor: Locator, controls: Locator, reset: Locator) {
  const keyboard = editor.page().keyboard;
  const initial = await editor.innerText();
  await editor.click();
  await keyboard.press('End');
  await keyboard.insertText(' Discard this draft.');
  await expect(editor).toContainText('Discard this draft.');
  await controls.getByRole('button', { name: 'Undo' }).click();
  await expect(editor).toHaveText(initial);
  await expect(controls.getByRole('button', { name: 'Redo' })).toBeEnabled();
  await reset.click();
  await checkResetControls(controls);
  await editor.click();
  await keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor).toHaveText(initial);
}
