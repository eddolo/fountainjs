import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { chartAlt, crossChapterNotes, firstChapter, imagePath, makeEPUB, nativeMath } from '../fixtures/epub-fixture';

async function serveBook(page: Page, prefix: string, parts: Record<string, Uint8Array>) {
  await page.route(`**${prefix}**`, async route => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(prefix.length));
    const bytes = parts[name];
    if (!bytes) return route.abort();
    const contentType = name.endsWith('.png') ? 'image/png' : name.endsWith('.css') ? 'text/css' : 'application/xhtml+xml';
    await route.fulfill({ body: Buffer.from(bytes), contentType });
  });
}

test('edits an EPUB footnote stored in another chapter and reopens its return links', async ({ page }, info) => {
  const source = Buffer.from(makeEPUB(crossChapterNotes));
  const sourcePrefix = '/epub-cross-note-source/';
  await serveBook(page, sourcePrefix, unzipSync(source));
  await page.goto(sourcePrefix + firstChapter);
  await page.getByRole('link', { name: '9', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname.endsWith('/method.xhtml') && decodeURIComponent(url.hash) === '#cross-note');
  await expect(page.getByText('The reference gauge was checked before recording.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('01-original-note.png') });

  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'cross-chapter-note.epub', mimeType: 'application/epub+zip', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: cross-chapter-note.epub', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const references = editor.locator('[data-fountain-footnote-reference]');
  const note = editor.locator('[data-fountain-footnote-definition]');
  await expect(references).toHaveCount(2);
  const id = (await references.first().getAttribute('data-fountain-footnote-reference'))!;
  await expect(references.last()).toHaveAttribute('data-fountain-footnote-reference', id);
  await expect(note).toHaveAttribute('data-fountain-footnote-definition', id);
  await expect(note.getByRole('link', { name: 'original reading' })).toBeVisible();
  const paragraph = note.getByText('The reference gauge was checked before recording.', { exact: true });
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Verified in the field.');
  await expect(note).toContainText('Verified in the field.');

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const output = info.outputPath('cross-chapter-note-converted.epub');
  await (await download).saveAs(output);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('[data-fountain-footnote-reference]')).toHaveCount(2);
  await expect(preview.locator('[data-fountain-footnote-definition]')).toContainText('Verified in the field.');

  const exportPrefix = '/epub-cross-note-export/';
  await serveBook(page, exportPrefix, unzipSync(await readFile(output)));
  await page.goto(exportPrefix + 'EPUB/chapter-1.xhtml');
  const readerReferences = page.locator('[role="doc-noteref"]');
  await expect(readerReferences).toHaveCount(2);
  await readerReferences.first().click();
  await expect(page).toHaveURL(new RegExp('chapter-2\\.xhtml#fountain-footnote-' + id + '$'));
  const readerNote = page.locator('[role="doc-footnote"]');
  await expect(readerNote).toContainText('Verified in the field.');
  const returnLinks = readerNote.locator('[role="doc-backlink"]');
  await expect(returnLinks).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('02-exported-note.png') });
  await returnLinks.last().click();
  await expect(page).toHaveURL(/chapter-1\.xhtml#footnote-reference-2$/);
});

test('reads, edits and exports the chapters and embedded chart of a real EPUB file', async ({ page }, info) => {
  const source = Buffer.from(makeEPUB({ layout: '<meta name="cover" content="chart"/>', contents: `<nav epub:type="toc"><h1>Field guide</h1>
    <ol><li><span>Field report</span><ol><li><a href="Text/observations.xhtml">Observations</a></li>
    <li><a href="Text/method.xhtml#procedure">Reading the gauges</a></li></ol></li></ol></nav>` }));
  const parts = unzipSync(source);
  const prefix = '/epub-source-reference/';
  await serveBook(page, prefix, parts);
  await page.goto(prefix + firstChapter);
  await expect(page.getByRole('heading', { name: 'Creek discharge observations' })).toBeVisible();
  await expect(page.getByRole('img', { name: chartAlt })).toHaveJSProperty('naturalWidth', 320);
  await page.screenshot({ path: info.outputPath('01-source-xhtml.png') });

  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'creek-discharge.epub', mimeType: 'application/epub+zip', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: creek-discharge.epub', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(workspace.getByText('epub-package-link-omitted', { exact: true })).toHaveCount(0);
  await expect(editor.locator('section[data-fountain-epub-chapter]')).toHaveCount(2);
  await expect(editor.getByRole('region', { name: 'Method', exact: true })).toContainText('The readings are ready for review.');
  await expect(editor.locator('h1,h2')).toHaveText(['Creek discharge observations', 'Sampling method']);
  const internal = editor.getByRole('link', { name: 'sampling method', exact: true });
  await expect(internal).toHaveAttribute('href', /^#epub-bookmark-\d+$/);
  const destination = (await internal.getAttribute('href'))!;
  await expect(editor.locator('p').filter({ hasText: 'Read the sampling method' }))
    .toHaveJSProperty('textContent', 'Read the sampling method or see the USGS reference.');
  const importedImage = editor.getByRole('img', { name: chartAlt });
  await importedImage.scrollIntoViewIfNeeded();
  await expect(importedImage).toHaveJSProperty('naturalWidth', 320);
  await expect(editor.locator('figcaption')).toHaveText('Creek discharge across five readings.');
  await editor.screenshot({ path: info.outputPath('02-imported-editor.png') });

  const paragraph = editor.locator('p').filter({ hasText: 'The readings are ready for review.' });
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Checked by Mina.');
  await expect(paragraph).toHaveText('The readings are ready for review. Checked by Mina.');
  const original = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download untouched original' }).click();
  expect(await readFile((await (await original).path())!)).toEqual(source);
  await writeFile(info.outputPath('creek-discharge.epub'), source);

  const selector = workspace.getByRole('combobox', { name: 'Export format', exact: true });
  await expect(selector).toHaveValue('epub');
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const exportPath = info.outputPath('creek-discharge.converted.epub');
  await (await download).saveAs(exportPath);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('section[data-fountain-epub-chapter]')).toHaveCount(2);
  await expect(preview.locator('h1,h2')).toHaveText(['Creek discharge observations', 'Sampling method']);
  const reopenedImage = preview.getByRole('img', { name: chartAlt });
  await reopenedImage.scrollIntoViewIfNeeded();
  await expect(reopenedImage).toHaveJSProperty('naturalWidth', 320);
  await expect(preview).toContainText('Checked by Mina.');
  const reopenedLink = preview.getByRole('link', { name: 'sampling method', exact: true });
  await expect(reopenedLink).toHaveAttribute('href', destination);
  await reopenedLink.press('Enter');
  await expect(preview.getByRole('heading', { name: 'Sampling method', exact: true })).toBeInViewport();
  expect(new URL(page.url()).hash).toBe('');
  await preview.screenshot({ path: info.outputPath('03-reopened-export.png') });
  const toc = workspace.locator('details.lab-epub-contents');
  await toc.getByText('Field guide', { exact: true }).click();
  await expect(toc.locator('ol ol').getByRole('button', { name: 'Reading the gauges' })).toBeVisible();
  await toc.getByRole('button', { name: 'Reading the gauges' }).press('Enter');
  await expect(preview.getByRole('heading', { name: 'Sampling method', exact: true })).toBeInViewport();

  const output = unzipSync(await readFile(exportPath));
  const opf = strFromU8(output['EPUB/package.opf']!);
  const coverPath = /href="([^"]+)"[^>]+properties="cover-image"/u.exec(opf)?.[1];
  expect(coverPath).toBeTruthy();
  expect(output['EPUB/' + coverPath]).toEqual(parts[imagePath]);
  expect(Object.keys(output).filter(path => path.startsWith('EPUB/images/'))).toHaveLength(1);
  const exportedPrefix = '/epub-export-reference/';
  await serveBook(page, exportedPrefix, output);
  await page.goto(exportedPrefix + 'EPUB/nav.xhtml');
  await expect(page.getByRole('heading', { name: 'Field guide' })).toBeVisible();
  await expect(page.locator('ol ol').getByRole('link', { name: 'Reading the gauges' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('06-authored-contents.png'), fullPage: true });
  await page.getByRole('link', { name: 'Observations', exact: true }).click();
  await expect(page).toHaveURL(/\/chapter-1\.xhtml#epub-bookmark-\d+$/);
  await expect(page.getByRole('img', { name: chartAlt })).toHaveJSProperty('naturalWidth', 320);
  await page.screenshot({ path: info.outputPath('04-downloaded-chapter-one.png'), fullPage: true });
  await page.getByRole('link', { name: 'sampling method', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname.endsWith('/chapter-2.xhtml') && url.hash === destination);
  await expect(page.locator('h2:has(:target)')).toHaveText('Sampling method');
  await expect(page.getByText('The readings are ready for review. Checked by Mina.')).toBeVisible();
  await expect(page.getByRole('img', { name: chartAlt })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('05-downloaded-chapter-two.png'), fullPage: true });
  await page.goto(exportedPrefix + 'EPUB/nav.xhtml');
  await page.getByRole('link', { name: 'Reading the gauges', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname.endsWith('/chapter-2.xhtml') && url.hash === destination);
  await expect(page.locator('h2:has(:target)')).toHaveText('Sampling method');
});

test('edits source MathML and renders native MathML in the downloaded EPUB', async ({ page }, info) => {
  const input = Buffer.from(makeEPUB({ extraMarkup: nativeMath }));
  await serveBook(page, '/math-before/', unzipSync(input));
  await page.goto('/math-before/' + firstChapter);
  const sourceMath = page.locator('math[display="block"]');
  await expect(sourceMath.locator('mfrac > mn')).toHaveText('2');
  await sourceMath.screenshot({ path: info.outputPath('01-source-math.png') });
  await writeFile(info.outputPath('math-input.epub'), input);

  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({ name: 'depth-formulas.epub', mimeType: 'application/epub+zip', buffer: input });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: depth-formulas.epub', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const block = editor.locator('[data-fountain-math="block"]');
  await expect(editor.locator('[data-fountain-math="inline"]')).toHaveAttribute('data-latex', String.raw`\sqrt{n}`);
  await expect(block).toHaveAttribute('data-latex', String.raw`\frac{{d}^{2}}{2}`);
  await block.locator('.fountain-math__output').click();
  const edited = String.raw`\frac{{d}^{2}+1}{5}`;
  const tex = block.getByLabel('Edit math source', { exact: true });
  await tex.fill(edited);
  await tex.press('Control+Enter');
  await expect(block).toHaveAttribute('data-latex', edited);
  await expect(block.locator('.katex')).toBeVisible();
  await page.screenshot({ path: info.outputPath('02-edited-math.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('math-export.epub');
  await (await download).saveAs(path);
  const reopened = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(reopened.locator('[data-fountain-math="block"]')).toHaveAttribute('data-latex', edited);
  await serveBook(page, '/math-after/', unzipSync(await readFile(path)));
  await page.goto('/math-after/EPUB/chapter-1.xhtml');
  const exportedMath = page.locator('math[display="block"]');
  await expect(exportedMath.locator('mfrac > :last-child')).toHaveText('5');
  await expect(exportedMath.locator('annotation[encoding="application/x-tex"]')).toHaveText(edited);
  await exportedMath.screenshot({ path: info.outputPath('03-exported-math.png') });
});
