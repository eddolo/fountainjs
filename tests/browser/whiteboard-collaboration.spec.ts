import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

async function replaceNote(page: Page, note: Locator, text: string) {
  await note.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  await expect(note).toHaveText(text);
}

test('moves a shared card and merges two offline edits with separate undo histories', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  await page.getByRole('link', { name: 'Try the shared board' }).click();
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const card = (peer: typeof ada) => peer.locator('button[data-board-id="launch-note"]');
  const note = (peer: typeof ada) => peer.getByRole('textbox', { name: 'Launch note' });
  const save = (peer: typeof ada) => peer.getByRole('button', { name: 'Save note' });
  for (const peer of [ada, grace]) {
    const fullyVisible = await peer.locator('.board-peer-stage').evaluate(stage => {
      const viewport = stage.getBoundingClientRect();
      return [...stage.querySelectorAll('button[data-board-id]')].every(button => {
        const box = button.getBoundingClientRect();
        return box.left >= viewport.left && box.right <= viewport.right
          && box.top >= viewport.top && box.bottom <= viewport.bottom;
      });
    });
    expect(fullyVisible).toBe(true);
  }

  await expect(card(ada)).toHaveCSS('left', '18px');
  await card(ada).press('Enter');
  await card(ada).press('ArrowRight');
  await expect(card(grace)).toHaveCSS('left', '26px');
  await page.getByRole('button', { name: 'Pause sync' }).click();
  await card(ada).press('F2');
  await expect(note(ada)).toBeFocused();
  await note(ada).press('Home');
  await note(ada).press('Shift+ArrowRight');
  await page.keyboard.insertText('Please c');
  await save(ada).click();
  await note(grace).press('Home');
  for (let letter = 0; letter < 10; letter++) await note(grace).press('ArrowRight');
  await page.keyboard.insertText('launch ');
  await save(grace).click();
  await expect(card(ada)).toHaveText('Please check the dates.');
  await expect(card(grace)).toHaveText('Check the launch dates.');
  await page.screenshot({ path: info.outputPath('offline-drafts.png'), fullPage: true });

  await page.getByRole('button', { name: 'Resume sync' }).click();
  for (const peer of [ada, grace]) {
    await expect(card(peer)).toHaveText('Please check the launch dates.');
    await expect(note(peer)).toHaveText('Please check the launch dates.');
  }
  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(card(grace)).toHaveText('Check the launch dates.');
  await expect(card(grace)).toHaveCSS('left', '26px');
  await grace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(card(ada)).toHaveText('Check the dates.');
  await grace.getByRole('button', { name: 'Redo', exact: true }).click();
  await ada.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(card(ada)).toHaveText('Please check the launch dates.');
  await expect(card(grace)).toHaveText('Please check the launch dates.');
  await page.screenshot({ path: info.outputPath('merged-board.png'), fullPage: true });
});

test('retains a pending note draft after a peer changes the board', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/whiteboard-collaboration.html');
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const localDraft = ada.getByRole('textbox', { name: 'Launch note' });
  await replaceNote(page, localDraft, 'Please check the dates.');
  await replaceNote(page, grace.getByRole('textbox', { name: 'Launch note' }), 'Check the launch dates.');
  await grace.getByRole('button', { name: 'Save note' }).click();
  await ada.getByRole('button', { name: 'Save note' }).click();
  await expect(ada.getByRole('status')).toHaveText(/Your draft is still here/);
  await expect(localDraft).toHaveText('Please check the dates.');
  for (const peer of [ada, grace]) {
    await expect(peer.locator('button[data-board-id="launch-note"]')).toHaveText('Check the launch dates.');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath('retained-draft-narrow.png'), fullPage: true });
  await ada.getByRole('button', { name: 'Load shared text' }).click();
  await expect(localDraft).toHaveText('Check the launch dates.');
  await expect(localDraft).toBeFocused();
});

test('merges a formatted range with another author’s typing on the same card', async ({ page }, info) => {
  await page.goto('/whiteboard-collaboration.html');
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const adaDraft = ada.getByRole('textbox', { name: 'Launch note' });
  const graceDraft = grace.getByRole('textbox', { name: 'Launch note' });
  const adaCard = ada.locator('button[data-board-id="launch-note"]');
  const graceCard = grace.locator('button[data-board-id="launch-note"]');
  await page.getByRole('button', { name: 'Pause sync' }).click();
  await adaDraft.press('End');
  await adaDraft.press('ArrowLeft');
  for (let letter = 0; letter < 5; letter++) await adaDraft.press('Shift+ArrowLeft');
  await ada.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(adaDraft.locator('strong')).toHaveText('dates');
  await ada.getByRole('button', { name: 'Save note' }).click();
  await graceDraft.press('Home');
  for (let letter = 0; letter < 6; letter++) await graceDraft.press('ArrowRight');
  await page.keyboard.insertText('all ');
  await grace.getByRole('button', { name: 'Save note' }).click();
  await expect(adaCard).toHaveText('Check the dates.');
  await expect(graceCard).toHaveText('Check all the dates.');

  await page.getByRole('button', { name: 'Resume sync' }).click();
  for (const card of [adaCard, graceCard]) {
    await expect(card).toHaveText('Check all the dates.');
    await expect(card.locator('strong')).toHaveText('dates');
  }
  await page.screenshot({ path: info.outputPath('merged-formatting.png'), fullPage: true });
  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(graceCard.locator('strong')).toHaveCount(0);
  await expect(graceCard).toHaveText('Check all the dates.');
  await ada.getByRole('button', { name: 'Redo', exact: true }).click();
  await grace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(adaCard.locator('strong')).toHaveText('dates');
  await expect(adaCard).toHaveText('Check the dates.');
});

test('keeps an offline paragraph break and another author’s text on the same card', async ({ page }, info) => {
  await page.goto('/whiteboard-collaboration.html');
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const paragraphs = (peer: Locator) => peer.locator('[data-board-id="launch-note"] [data-board-text="paragraph"]');
  const adaDraft = ada.getByRole('textbox', { name: 'Launch note' });
  const graceDraft = grace.getByRole('textbox', { name: 'Launch note' });

  await page.getByRole('button', { name: 'Pause sync' }).click();
  await adaDraft.press('Home');
  for (let letter = 0; letter < 5; letter++) await adaDraft.press('ArrowRight');
  await adaDraft.press('Enter');
  await expect(adaDraft.locator('p')).toHaveCount(2);
  await ada.getByRole('button', { name: 'Save note' }).click();
  await expect(paragraphs(ada)).toHaveCount(2);
  await expect(paragraphs(grace)).toHaveCount(1);

  await graceDraft.press('Home');
  for (let letter = 0; letter < 10; letter++) await graceDraft.press('ArrowRight');
  await page.keyboard.insertText('launch ');
  await grace.getByRole('button', { name: 'Save note' }).click();
  await expect(paragraphs(grace)).toHaveText('Check the launch dates.');

  await page.getByRole('button', { name: 'Resume sync' }).click();
  for (const peer of [ada, grace]) {
    await expect(paragraphs(peer)).toHaveText(['Check', 'the launch dates.']);
  }
  await page.screenshot({ path: info.outputPath('merged-paragraph-break.png'), fullPage: true });

  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs(grace)).toHaveText(['Check the launch dates.']);
  await ada.getByRole('button', { name: 'Redo', exact: true }).click();
  await grace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs(ada)).toHaveText(['Check', 'the dates.']);
});

test('joins paragraphs without losing another author’s edits on either side', async ({ page }, info) => {
  await page.goto('/whiteboard-collaboration.html');
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const paragraphs = (peer: Locator) => peer.locator('[data-board-id="launch-note"] [data-board-text="paragraph"]');
  const adaDraft = ada.getByRole('textbox', { name: 'Launch note' });
  const graceDraft = grace.getByRole('textbox', { name: 'Launch note' });
  const save = (peer: Locator) => peer.getByRole('button', { name: 'Save note' });

  await adaDraft.press('Home');
  for (let letter = 0; letter < 10; letter++) await adaDraft.press('ArrowRight');
  await adaDraft.press('Enter');
  await save(ada).click();
  await expect(paragraphs(grace)).toHaveText(['Check the', 'dates.']);
  await page.getByRole('button', { name: 'Pause sync' }).click();

  await adaDraft.locator('p').last().click();
  await adaDraft.press('Home');
  await adaDraft.press('Backspace');
  await expect(adaDraft.locator('p')).toHaveCount(1);
  await save(ada).click();
  await expect(paragraphs(ada)).toHaveText(['Check the dates.']);

  await graceDraft.locator('p').first().click();
  await graceDraft.press('Home');
  for (let letter = 0; letter < 6; letter++) await graceDraft.press('ArrowRight');
  await page.keyboard.insertText('all ');
  await graceDraft.locator('p').last().click();
  await graceDraft.press('Home');
  await page.keyboard.insertText('launch ');
  await save(grace).click();
  await expect(paragraphs(grace)).toHaveText(['Check all the', 'launch dates.']);

  await page.getByRole('button', { name: 'Resume sync' }).click();
  for (const peer of [ada, grace]) {
    await expect(paragraphs(peer)).toHaveText(['Check all the launch dates.']);
  }
  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs(grace)).toHaveText(['Check all the', 'launch dates.']);
  await page.screenshot({ path: info.outputPath('join-undone-peer-typing-kept.png'), fullPage: true });
  await ada.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(paragraphs(grace)).toHaveText(['Check all the launch dates.']);
  await grace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs(ada)).toHaveText(['Check the dates.']);
});

test('merges a split, typing, and formatting saved as one card draft', async ({ page }, info) => {
  await page.goto('/whiteboard-collaboration.html');
  const ada = page.getByRole('region', { name: 'Ada', exact: true });
  const grace = page.getByRole('region', { name: 'Grace', exact: true });
  const adaDraft = ada.getByRole('textbox', { name: 'Launch note' });
  const graceDraft = grace.getByRole('textbox', { name: 'Launch note' });
  const card = (peer: Locator) => peer.locator('[data-board-id="launch-note"]');
  const paragraphs = (peer: Locator) => card(peer).locator('[data-board-text="paragraph"]');

  await page.getByRole('button', { name: 'Pause sync' }).click();
  await adaDraft.press('Home');
  for (let letter = 0; letter < 5; letter++) await adaDraft.press('ArrowRight');
  await adaDraft.press('Enter');
  await adaDraft.locator('p').first().click();
  await adaDraft.press('Home');
  await page.keyboard.insertText('Please ');
  await adaDraft.locator('p').last().click();
  await adaDraft.press('End');
  await adaDraft.press('ArrowLeft');
  for (let letter = 0; letter < 5; letter++) await adaDraft.press('Shift+ArrowLeft');
  await ada.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(adaDraft.locator('strong')).toHaveText('dates');
  await expect(paragraphs(ada)).toHaveText(['Check the dates.']);
  await ada.getByRole('button', { name: 'Save note' }).click();
  await expect(paragraphs(ada)).toHaveText(['Please Check', 'the dates.']);

  await graceDraft.press('Home');
  for (let letter = 0; letter < 6; letter++) await graceDraft.press('ArrowRight');
  await page.keyboard.insertText('all ');
  await grace.getByRole('button', { name: 'Save note' }).click();
  await page.getByRole('button', { name: 'Resume sync' }).click();
  for (const peer of [ada, grace]) {
    await expect(paragraphs(peer)).toHaveText(['Please Check', 'all the dates.']);
    await expect(card(peer).locator('strong')).toHaveText('dates');
  }
  await page.screenshot({ path: info.outputPath('merged-card-draft.png'), fullPage: true });

  await ada.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs(grace)).toHaveText(['Check all the dates.']);
  await expect(card(grace).locator('strong')).toHaveCount(0);
  await ada.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(paragraphs(grace)).toHaveText(['Please Check', 'all the dates.']);
  await expect(card(grace).locator('strong')).toHaveText('dates');
});
