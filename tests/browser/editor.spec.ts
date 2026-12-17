import { readFile, writeFile } from 'node:fs/promises';
import { inlineAtomEndJourney } from './inline-atom-end-journey';
import { expect, test, type Locator } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { wordBodyWithFields, wordBodyWithNestedField } from '../fixtures/docx-body-fields';
import { imagePath, makeEPUB } from '../fixtures/epub-fixture';
import { suggestionScrollJourney, suggestionTabJourney, formattedSuggestionJourney, nestedCaretJourney } from './suggestion-navigation-journey';
import { runSiteFontJourney } from './site-font-journey';
import { runNestedSiblingRangeJourney } from './nested-sibling-range-journey';
import { runCrossContainerAttributesJourney, runCrossContainerRangeJourney } from './cross-container-range-journey';
import '../manual/bar-chart-workbench.spec';
import '../manual/mermaid-workbench.spec';
import '../manual/bpmn-workbench.spec';
import '../manual/document-boundary-range-real.spec';
import '../manual/document-range-formatting-real.spec';
import '../manual/structural-wrapping-real.spec';
import '../manual/history-retention-real.spec';
import { runVirtualSelectionJourney } from './virtual-selection-journey';
import { virtualHostControlJourney, type VirtualHostControlMode } from './virtual-host-control-journey';

test.describe('Virtual host controls', () => {
  for (const mode of ['control', 'release', 'cancel', 'blur', 'shadow'] satisfies VirtualHostControlMode[]) {
    test(`keeps a host control stable through a virtual measurement frame: ${mode}`, async ({ page }, info) => {
      await virtualHostControlJourney(page, info, mode);
    });
  }
});
import { readDocumentDOMText } from './document-dom-text';
import { listMarkerVisibilityJourney } from './list-marker-visibility-journey';

test('an empty numbered item visibly paints its marker; independent controls detect missing paint', async ({ page }, info) => {
  await listMarkerVisibilityJourney(page, info);
});
// Reuse the unchanged public import/toolbar/history/export/native-input audit
// now that all twelve desktop cases pass. No copied or softened assertions.
import '../manual/nested-direction-real.spec';
// Bounded 100k-model integration with native visible typing and host offscreen
// updates; not a claim of complete production import/large-document coverage.
import '../manual/shared-direction-virtual-real.spec';
import '../manual/shared-direction-weak-real.spec';
// Event-authored native clipboard journeys run serially on CI's display.
import '../manual/shared-direction-copy-real.spec';
import '../manual/inherited-clipboard-real.spec';
import '../manual/html-anchors-real.spec';
import { codeDirectionJourney } from './code-direction-journey';
import { nativeRichPasteJourney } from './native-rich-paste-journey';
import { htmlAnchorLossJourney } from './html-anchor-loss-journey';
import { conversionHTMLPolicyJourney } from './conversion-html-policy-journey';
import { listAutoScopeJourney } from './list-auto-scope-journey';
import { blockDirectionKeyboardJourney, blockDirectionPointerJourney } from './block-direction-reorder-journey';
import { listDirectionCases, listDirectionTransformJourney } from './list-direction-transform-journey';
import { tableColumnSideCases, tableColumnSideJourney } from './table-column-side-journey';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfPageText } from './pdf-page-text';
import { embedFocusJourney } from './embed-focus-journey';

test('protects prose from embedded provider focus requests while allowing explicit interaction', async ({ page }, info) => {
  await embedFocusJourney(page, info);
});

for (const format of ['html', 'markdown'] as const) test(`keeps per-file HTML conversion settings through ${format} editing and export`, async ({ page }, info) => {
  await conversionHTMLPolicyJourney(page, info, format);
});
import { withDOCXExportDefaults } from '../fixtures/docx-page-defaults';
import { runMarkdownSourceBoundariesJourney } from './markdown-source-boundaries-journey';
import { runMarkdownNestedSourceJourney } from './markdown-nested-source-journey';
import { runMarkdownReferenceBoundariesJourney } from './markdown-reference-boundaries-journey';
import { runMarkdownFrontmatterJourney } from './markdown-frontmatter-journey';
import { runMarkdownCaretHTMLJourney } from './markdown-caret-html-journey';
import { runMarkdownInactiveAutolinksJourney } from './markdown-inactive-autolinks-journey';
import { runMarkdownSourceReviewJourney } from './markdown-source-review-journey';
import { runIssueHTMLSourceJourney } from './issue-html-source-journey';
import { runMarkdownNestedReferenceJourney } from './markdown-nested-reference-journey';
import { runMarkdownContainerReferenceJourney } from './markdown-container-reference-journey';
import { runMarkdownBoundaryRepairJourney } from './markdown-boundary-repair-journey';
import { runIssueInputJourney } from './issue-input-journey';
import { mathReferenceSamples } from '../../examples/react-app/src/math-reference-samples';
import { academicTableValues } from '../../examples/react-app/src/academic-table-sample';
import { mathReorderJourney } from './math-reorder-journey';
import { mathReferencesJourney } from './math-references-journey';
import { textlessReplacementJourney } from './textless-replacement-journey';
import { mathFilesJourney } from './math-files-journey';
import { mathPagesJourney } from './math-pages-journey';
import { vueDocumentFieldJourney, vueRunbookJourney } from './vue-runbook-journey';
import { svelteReportFormJourney, svelteReportJourney } from './svelte-report-journey';
import { angularBriefFormJourney, angularCampaignJourney } from './angular-campaign-journey';
import { listNumberingJourney } from './list-numbering-journey';
import { docxNumberingJourney } from './docx-numbering-journey';
import { docxControlsJourney } from './docx-controls-journey';
import { docxGlossaryJourney } from './docx-glossary-journey';
import { htmlContainerJourney, htmlContainerAuthoringJourney } from './html-container-journey';
import { markdownDocumentJourney } from './markdown-document-journey';
import { htmlCommentJourney } from './html-comment-journey';
import { htmlFlowJourney, htmlFlowRetentionJourney, htmlFlowClipboardJourney, htmlBlockAtomsJourney, htmlTableFlowJourney } from './html-flow-journey';
import { markdownFlowNewlineJourney } from './markdown-flow-newline-journey';
import { markdownEmphasisRunsJourney, markdownPartialSchemaJourney } from './markdown-emphasis-runs-journey';
import { webComponentFormJourney } from './web-component-form-journey';
import { webComponentValidationJourney } from './web-component-validation-journey';
import { explicitFocusJourney } from './explicit-focus-journey';
import { emptyHeadingHTMLJourney } from './empty-heading-html-journey';
import { preformattedBreaksJourney } from './preformatted-breaks-journey';
test('preserves physical preformatted breaks through real import editing and HTML download', async ({ page }, info) => {
  await preformattedBreaksJourney(page, info);
});
test('retains an empty heading through actual HTML download reopen and native editing', async ({ page }, info) => {
  await emptyHeadingHTMLJourney(page, info);
});
for (const edge of ['start', 'end'] as const) test(`focuses the ${edge} empty text source before native typing`, async ({ page }, info) => {
  await explicitFocusJourney(page, info, edge);
});
import { nativeFormPolicyContracts, nativeFormLabelContracts, childlessBlockClickJourney } from './web-component-validation-contracts';

test('fills replaced childless blocks by native click without adding another block', async ({ page }, info) => {
  await childlessBlockClickJourney(page, info);
});

test('keeps native form labels names and validation anchors consistent through reconnect', async ({ page }) => {
  await nativeFormLabelContracts(page);
});

test('keeps native form emptiness custom policy failures and canceled invalid events consistent', async ({ page }) => {
  await nativeFormPolicyContracts(page);
});

test('validates required documents custom errors and labels through the native form workshop', async ({ page }, info) => {
  await webComponentValidationJourney(page, info);
});
import { conversionCellAlignmentJourney, conversionComplexPageFieldsJourney, conversionLabJourney, conversionLargeImageExportJourney, conversionPagePreviewJourney, conversionRowHeightJourney, conversionRowSplittingJourney, conversionScientificPreviewJourney, conversionSlowImagePreviewJourney, conversionTableIndentJourney, conversionWordHyperlinksJourney, conversionWordHyphensJourney } from './conversion-lab-journey';
import { modelIntegrityJourney } from './model-integrity-journey';
import { childOffsetJourney } from './child-offset-journey';

test('keeps distant native edits backward selections and history correct across shared prefixes', async ({ page }, info) => {
  await childOffsetJourney(page, info);
});
import { htmlInertJourney, htmlIncompleteSourceJourney } from './html-inert-journey';
import { htmlRawTextJourney, htmlRawCarriageReturnJourney } from './html-raw-text-journey';
import { htmlSourceJourney } from './html-source-journey';
import { htmlEnvelopeJourney } from './html-envelope-journey';
import { htmlSourceEOFJourney } from './html-source-eof-journey';
import { htmlEmphasisDepthJourney } from './html-emphasis-depth-journey';

test('retains explicit nested emphasis through native editing history and HTML reopening', async ({ page }, info) => {
  await htmlEmphasisDepthJourney(page, info);
});
test('retains unfinished EOF source through native literal edits and refuses following content', async ({ page }, info) => {
  await htmlSourceEOFJourney(page, info);
});
import { htmlSourceEmptyJourney } from './html-source-empty-journey';
test('edits source-empty documents with visible native Enter Backspace history and reopening', async ({ page }, info) => {
  await htmlSourceEmptyJourney(page, info);
});
test('retains leading Markdown declarations through native edits and complete source reopening', async ({ page }, info) => {
  await htmlEnvelopeJourney(page, info, true);
});
test('retains source document envelopes through native edits history and HTML reopening', async ({ page }, info) => {
  await htmlEnvelopeJourney(page, info);
});
import { htmlInertAnchorJourney } from './html-inert-anchor-journey';
test('preserves unsupported anchors through native editing history and safe reopening', async ({ page }, info) => {
  await htmlInertAnchorJourney(page, info);
});
test('inspects and downloads retained HTML source without activating it', async ({ page }, info) => {
  await htmlSourceJourney(page, info);
});
test('retains authored carriage returns through raw source editing and reopening', async ({ page }, info) => {
  await htmlRawCarriageReturnJourney(page, info);
});
import { htmlLinkControlsJourney } from './html-link-controls-journey';
import { markdownRejectedLinkJourney } from './markdown-rejected-link-journey';
import { htmlEmptyParagraphJourney, htmlInertBlockJourney } from './html-inert-block-journey';
import { htmlBlankLineJourney } from './html-blank-line-journey';
import { textDirectionJourney } from './text-direction-journey';
import { explicitTextAlignmentJourney } from './explicit-text-alignment-journey';
import { autoContainerDirectionJourney } from './auto-container-direction-journey';
import { codeNativeFocusJourney, nativeCodeClickBaseline } from './code-native-focus-journey';
import { htmlInheritedAlignmentJourney } from './html-inherited-alignment-journey';
import { htmlInlineDirectionCopyJourney, htmlInlineDirectionJourney, htmlStructuralDirectionJourney } from './html-structural-direction-journey';

test('pastes native rich research notes with structure, marks, source and undo', async ({ page }, info) => {
  await nativeRichPasteJourney(page, info);
});

test('reports rejected cross-block HTML links while retaining source and real Markdown editing', async ({ page }, info) => {
  await markdownRejectedLinkJourney(page, info);
});

test('reports dropped named anchors in the conversion lab while retaining safe empty hyperlinks', async ({ page }, info) => {
  await htmlAnchorLossJourney(page, info);
});

for (const dir of ['ltr', 'rtl', 'auto'] as const) {
  test(`retains technical code reading direction through real settings, editing and downloaded HTML: ${dir}`, async ({ page }, info) => {
    await codeDirectionJourney(page, info, dir);
  });
}

test('retains technical code reading direction and disabled line numbers through native copy and HTML fallback', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Independent native controls reproduce Windows WebKit event-authored clipboard payload loss; actual Safari verification remains open.');
  await codeDirectionJourney(page, info, 'ltr', true);
});

for (const action of ['convert', 'lift'] as const) {
  test(`retains shared automatic list scope through real ${action}, typing and downloaded HTML`, async ({ page }, info) => {
    await listAutoScopeJourney(page, info, action);
  });
  test(`copies shared automatic list scope through real internal and external clipboard: ${action}`, async ({ page, browserName }, info) => {
    test.skip(browserName === 'webkit' && process.platform === 'win32', 'Independent native textarea diagnostics show Windows Playwright WebKit drops event-authored clipboard payloads. Actual Safari clipboard verification remains open. See scripts/check-browser-clipboard-capability.mjs.');
    await listAutoScopeJourney(page, info, action, true);
  });
}

for (const direction of ['ltr', 'rtl'] as const) {
  test(`reorders real runbook blocks with native pointer feedback in ${direction}`, async ({ page }, info) => {
    await blockDirectionPointerJourney(page, info, direction);
  });
}
test('reorders real runbook blocks with keyboard structural feedback', async ({ page }, info) => {
  await blockDirectionKeyboardJourney(page, info);
});

for (const sample of listDirectionCases) {
  test(`preserves list direction through real transforms and downloaded HTML: ${sample}`, async ({ page }, info) => {
    await listDirectionTransformJourney(page, info, sample);
  });
}

test('centers a whole table without resizing it or aligning cell text', async ({ page }) => {
  await page.goto('/conversion-lab.html');
  const source = '<table style="width:60%;margin:0 auto;margin-left:0"><tr><td><p>Term</p></td><td><p>Meaning</p></td></tr></table><p>After</p>';
  await page.getByLabel('Choose documents').setInputFiles({ name: 'terms.html', mimeType: 'text/html', buffer: Buffer.from(source) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: terms.html' });
  const table = workspace.getByRole('textbox', { name: 'Imported document editor' }).locator('table');
  const button = (name: string) => workspace.getByRole('button', { name, exact: true });
  const term = table.locator('td p').first();
  await expect(table).toHaveAttribute('data-fountain-table-placement', 'left');
  await term.click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(button('Table options')).toHaveCount(0);
  await term.click();
  await expect(button('Table options')).toBeVisible();
  const width = (await table.boundingBox())!.width;
  const textAlign = await term.evaluate(p => getComputedStyle(p).textAlign);
  await button('Table options').click();
  await button('Select whole table').press('Enter');
  await expect(table).toHaveAttribute('data-fountain-selected-node', 'true');
  await button('Align center').click();
  await expect(table).toHaveAttribute('data-fountain-table-placement', 'center');
  const height = (await table.boundingBox())!.height;
  await button('Table options').click();
  await expect(workspace.getByRole('spinbutton', { name: 'Table column width' })).toBeDisabled();
  await expect(button('Delete current row')).toBeDisabled();
  await expect(button('Delete current column')).toBeDisabled();
  await expect(workspace.getByLabel('Table reading direction')).toBeEnabled();
  await expect(workspace.getByText(/Left\/right insertion needs a mounted editor table/)).toHaveCount(0);
  await button('Compact table rows').press('Enter');
  expect((await table.boundingBox())!.height).toBeLessThan(height - 8);
  await expect(table).toHaveAttribute('data-fountain-table-placement', 'center');
  await page.keyboard.press('Escape');
  await button('Undo').click();
  expect((await table.boundingBox())!.height).toBeCloseTo(height, 0);
  const margins = await table.evaluate(t => [getComputedStyle(t).marginLeft, getComputedStyle(t).marginRight].map(parseFloat));
  expect(margins[0]).toBeGreaterThan(5);
  expect(Math.abs(margins[0] - margins[1])).toBeLessThan(1);
  expect((await table.boundingBox())!.width).toBeCloseTo(width, 0);
  await expect(term).toHaveCSS('text-align', textAlign);
  await button('Undo').click();
  await expect(table).toHaveAttribute('data-fountain-table-placement', 'left');
});

test('copies a whole merged table from toolbar to native text and Fountain editors', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Windows Playwright WebKit drops event-authored clipboard payloads.');
  await page.goto('/conversion-lab.html');
  const source = '<table style="width:60%;margin:auto"><tr><td rowspan="2">Term</td><td>Stock</td></tr><tr><td>Tare</td></tr></table>';
  await page.getByLabel('Choose documents').setInputFiles([
    { name: 'terms.html', mimeType: 'text/html', buffer: Buffer.from(source) },
    { name: 'copy.html', mimeType: 'text/html', buffer: Buffer.from('<p>Replace me</p>') },
  ]);
  const files = page.getByRole('navigation', { name: 'Imported files' });
  await files.getByRole('button', { name: 'terms.html', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await editor.locator('td').first().click();
  await page.getByRole('button', { name: 'Table options', exact: true }).click();
  await page.getByRole('button', { name: 'Select whole table', exact: true }).press('Enter');
  await expect(editor).toBeFocused();
  await expect(editor.locator('table')).toHaveAttribute('data-fountain-selected-node', 'true');
  await page.keyboard.press('ControlOrMeta+c');
  const external = await page.context().newPage();
  try {
    await external.setContent('<textarea></textarea>');
    await external.locator('textarea').focus();
    await external.keyboard.press('ControlOrMeta+v');
    await expect(external.locator('textarea')).toHaveValue('Term\tStock\n\tTare');
  } finally { await external.close(); }
  await page.bringToFront();
  await files.getByRole('button', { name: 'copy.html', exact: true }).click();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('table')).toHaveAttribute('data-fountain-table-placement', 'center');
  await expect(editor.locator('table')).toHaveAttribute('style', /width:\s*60%/);
  await expect(editor.locator('td[rowspan="2"]')).toHaveText('Term');
  await expect(editor.locator('td')).toHaveText(['Term', 'Stock', 'Tare']);
});

for (const sample of tableColumnSideCases) {
  test(`inserts table columns on the physical left and right: ${sample.name}`, async ({ page }, info) => {
    await tableColumnSideJourney(page, info, sample);
  });
}

test('retains structural RTL against native source through author controls, physical table editing and downloaded HTML', async ({ page }, info) => {
  await htmlStructuralDirectionJourney(page, info);
});

test('retains inline direction isolation through real editing and downloaded HTML', async ({ page }, info) => {
  await htmlInlineDirectionJourney(page, info);
});

test('copies and cuts the visible phrase before selectionchange and restores it on undo', async ({ page }) => {
  const host = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const { editor, inspectMarkdown } = (globalThis as any).fountainBrowserTest;
    const doc = editor.state.doc.constructor.fromJSON(editor.state.schema, inspectMarkdown('Before **stock seasoning** after').document);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, doc.content));
  });
  await host.focus();
  const strong = host.locator('strong');
  await strong.evaluate(el => document.getSelection()!.setBaseAndExtent(el.firstChild!, 0, el.firstChild!, 5));
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.to)).toBe(5);
  const result = await host.evaluate(el => {
    const text = el.querySelector('strong')!.firstChild!;
    const transfer = new DataTransfer();
    function send(type: string) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: transfer });
      el.dispatchEvent(event);
      return transfer.getData('text/plain');
    }
    // A host command can run synchronously before the queued selectionchange.
    document.getSelection()!.setBaseAndExtent(text, 15, text, 6);
    const copied = send('copy');
    transfer.clearData();
    document.getSelection()!.setBaseAndExtent(text, 6, text, 11);
    return [copied, send('cut')];
  });
  expect(result).toEqual(['seasoning', 'seaso']);
  await expect(strong).toHaveText('stock ning');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(strong).toHaveText('stock seasoning');
});

test('copies a clipped isolate to Fountain and external editors through the native clipboard', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Independent controls reproduce Windows Playwright WebKit loss of event-authored clipboard payloads.');
  await htmlInlineDirectionCopyJourney(page, info);
});

test('imports inherited inline alignment against a native surface and keeps it through real editing and downloaded HTML', async ({ page }, info) => {
  await htmlInheritedAlignmentJourney(page, info);
});

test('compares list-first code text-click focus and editing to a plain native surface', async ({ page }, info) => {
  await codeNativeFocusJourney(page, info);
});

test('retains a shared automatic section direction through first-strong-text editing, history and reader preview', async ({ page }, info) => {
  await autoContainerDirectionJourney(page, info);
});

test('authors physical-left alignment under an RTL host and inherited-auto reader with history', async ({ page }, info) => {
  await explicitTextAlignmentJourney(page, info);
});

test('edits RTL blocks with native keyboard selection, direction controls, Enter history and HTML reader export', async ({ page }, info) => {
  await textDirectionJourney(page, info);
});

test('separates the homepage framework descenders from the italic extend line', async ({ page }, info) => {
  for (const width of [1162, 1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const heading = page.locator('.hero h1');
    await expect(heading).toBeVisible();
    await expect(heading.locator('span').nth(1)).toHaveText('Use any framework.');
    await expect(heading.locator('em')).toHaveText('Extend every layer.');
    const geometry = await heading.evaluate(element => {
      const framework = element.querySelectorAll('span')[1].getBoundingClientRect();
      const extend = element.querySelector('em')!.getBoundingClientRect();
      return { gap: extend.top - framework.bottom, fontSize: parseFloat(getComputedStyle(element).fontSize) };
    });
    expect(geometry.gap).toBeGreaterThanOrEqual(geometry.fontSize * .15);
    await page.screenshot({ path: info.outputPath(`hero-spacing-${width}.png`) });
  }
});

test('keeps consecutive marked quoted and table blank lines visible in reader and saved HTML', async ({ page }, info) => {
  await htmlBlankLineJourney(page, info);
});

test('fills and reopens a retained childless paragraph using real pointer typing Enter Backspace and undo', async ({ page }, info) => {
  await htmlEmptyParagraphJourney(page, info);
});

test('edits structured inert block wrappers with actual table navigation Enter Backspace history and safe reopening', async ({ page }, info) => {
  await htmlInertBlockJourney(page, info);
});

test('retains HTML link navigation and literal Markdown data through real editing and reopening', async ({ page }, info) => {
  await htmlLinkControlsJourney(page, info);
});

test('edits inert script style textarea source with real Enter Backspace history and safe reader reopening', async ({ page }, info) => {
  await htmlRawTextJourney(page, info);
});

test('retains unfinished raw HTML as editable Markdown source and discloses direct HTML omissions', async ({ page }, info) => {
  await htmlIncompleteSourceJourney(page, info);
});

test('preserves registered inert inline source through real typing history and Markdown HTML JSON reopening', async ({ page }, info) => {
  await htmlInertJourney(page, info);
});

test('preserves immutable snapshots and owned attributes through real typing Enter history and JSON reopening', async ({ page }, info) => {
  await modelIntegrityJourney(page, info);
});

test('previews and prints only the current local draft in the conversion lab', async ({ page }, info) => {
  const pdf = await conversionPagePreviewJourney(page, info);
  if (pdf) {
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatch(/^Lead first.*Lead third$/su);
    expect(pages[1]).toMatch(/^Section heading.*Body second Added in the lab\.$/su);
  }
});

test('keeps Word table cell alignment through editor, page preview and DOCX reopen', async ({ page }, info) => {
  await conversionCellAlignmentJourney(page, info);
});

test('conversion lab previews and prints a draft while a linked image stalls', async ({ page }, info) => {
  const pdf = await conversionSlowImagePreviewJourney(page, info);
  if (pdf) {
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(1);
    for (const text of ['Before the figures', 'Image unavailable: Weather chart', 'Local figure caption', 'After the figures']) {
      expect(pages[0]).toContain(text);
    }
    expect(pages[0]).not.toContain('Add a caption');
  }
});

test('conversion lab retains Word row splitting policy through preview and DOCX reopen', async ({ page }, info) => {
  await conversionRowSplittingJourney(page, info);
});

test('conversion lab preserves Word hyphens through editing, preview and DOCX reopen', async ({ page }, info) => {
  await conversionWordHyphensJourney(page, info);
});

test('conversion lab preserves Word links on line breaks and linked images', async ({ page }, info) => {
  await conversionWordHyperlinksJourney(page, info);
});

test('conversion lab exports a responsive figure that fits a narrow Word page', async ({ page }, info) => {
  const raster = unzipSync(makeEPUB())[imagePath]!;
  const src = 'data:image/png;base64,' + Buffer.from(raster).toString('base64');
  const document = { type: 'doc', attrs: { pageSettings: {
    unit: 'pt', width: 432, height: 648, marginTop: 72, marginRight: 72, marginBottom: 72, marginLeft: 72,
  } }, content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Creek discharge' }] },
    { type: 'image_super', attrs: { src, alt: 'Five discharge readings', align: 'center' } },
    { type: 'paragraph', content: [{ type: 'text', text: 'All five readings belong in the figure.' }] },
  ] };
  await page.goto('/conversion-lab.html');
  const files = page.getByLabel('Choose documents');
  await files.setInputFiles({ name: 'readings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: readings.json', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor' });
  await expect(editor.locator('img[alt="Five discharge readings"]')).toHaveJSProperty('naturalWidth', 320);
  await editor.getByText('All five readings belong in the figure.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Verified in the lab.');
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  const result = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('readings-export.docx');
  await (await result).saveAs(path);
  const zip = unzipSync(await readFile(path));
  expect(strFromU8(zip['word/document.xml']!)).toContain('<wp:extent cx="3657600" cy="1371600"/>');
  expect(zip['word/media/image1.png']).toEqual(raster);
  await files.setInputFiles(path);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: readings-export.docx', exact: true });
  const reopenedEditor = reopened.getByRole('textbox', { name: 'Imported document editor' });
  await expect(reopenedEditor).toContainText('Verified in the lab.');
  await expect(reopenedEditor.locator('img[alt="Five discharge readings"]')).toHaveJSProperty('naturalWidth', 320);
  await reopenedEditor.screenshot({ path: info.outputPath('readings-reopened.png') });
});

test('conversion lab recalculates complex Word page fields after editing and DOCX reopen', async ({ page }, info) => {
  const pdf = await conversionComplexPageFieldsJourney(page, info);
  if (pdf) {
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('Draft summary Page 1 of 3');
    expect(pages[1]).toContain('Review findings Page 2 of 3');
    expect(pages[2]).toContain('Closing notes Page 3 of 3');
  }
});

test('conversion lab preserves Word table indentation in the editor, preview, and reopened DOCX', async ({ page }, info) => {
  await conversionTableIndentJourney(page, info);
});

test('retains explicit Word row heights through preview and DOCX reopen', async ({ page }, info) => {
  await conversionRowHeightJourney(page, info);
});

test('prints the edited scientific DOCX in the conversion lab', async ({ page }, info) => {
  const { pdf, sheetCount } = await conversionScientificPreviewJourney(page, info);
  if (pdf) {
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(sheetCount);
    expect(pages[0]).toContain('Cooling experiment report');
    expect(pages.at(-1)).toContain('END OF REPORT Checked in the lab.');
    const text = pages.join(' ');
    expect(text).toContain('Recorded temperatures');
    expect(text).toContain('they are not measured experimental data.');
    expect(text.match(/they are not measured experimental data\./gu)).toHaveLength(1);
  }
});

test('imports private files in the conversion lab with reports and export reopen', async ({ page }, info) => {
  await conversionLabJourney(page, info);
});

test('downloads embedded images when the converted file exceeds the reopen limit', async ({ page }, info) => {
  await conversionLargeImageExportJourney(page, info);
});

test('edits cached Word field results without exposing instructions in the conversion lab', async ({ page }, info) => {
  const part = 'word/document.xml';
  const source = Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    [part]: strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${wordBodyWithFields}${wordBodyWithNestedField}</w:body></w:document>`),
  }));
  await writeFile(info.outputPath('source.docx'), source);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'cached-fields.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: cached-fields.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor' });
  const paragraphs = editor.locator(':scope > p');
  await expect(paragraphs.nth(0)).toHaveText('Figure 4');
  await expect(paragraphs.nth(1)).toHaveText('May 1');
  await expect(paragraphs.nth(2)).toHaveText('Condition: Equal 7');
  await expect(editor).not.toContainText('REF figure1');
  const complexFieldWarnings = workspace.getByRole('listitem').filter({ hasText: 'Word field instructions were omitted' });
  await expect(complexFieldWarnings).toHaveCount(2);
  await expect(complexFieldWarnings.filter({ hasText: 'Document path: 2' })).toBeVisible();
  await expect(workspace.getByText(/Only the cached result of the Word field/)).toBeVisible();
  await editor.getByText('Figure 4', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' reviewed');
  await expect(paragraphs.nth(0)).toHaveText('Figure 4 reviewed');
  await expect(paragraphs.nth(1)).toHaveText('May 1');
  await editor.screenshot({ path: info.outputPath('cached-field-editor.png') });
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  const pending = page.waitForEvent('download', { timeout: 10_000 });
  await workspace.getByRole('button', { name: 'Download export' }).click();
  const download = await pending;
  const exportedPath = info.outputPath('reviewed.docx');
  await download.saveAs(exportedPath);
  const exported = strFromU8(unzipSync(await readFile(exportedPath))[part]!);
  expect(exported).toContain('Figure 4 reviewed');
  expect(exported).toContain('Condition: Equal 7');
  expect(exported).not.toMatch(/instrText|fldChar|fldSimple|figure1/);
});

test('reconnects an imported orphan footnote and exports its native reference', async ({ page, browserName }, info) => {
  const parts = unzipSync(await readFile('tests/fixtures/native-docx/cooling-report.docx'));
  const main = 'word/document.xml';
  const original = strFromU8(parts[main]!);
  const source = original.replace('<w:footnoteReference w:id="1"/>', '');
  expect(source).not.toBe(original);
  parts[main] = strToU8(source);
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'unreferenced-note.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync(parts)),
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: unreferenced-note.docx', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor' });
  const controls = workspace.getByRole('region', { name: 'Footnote controls' });
  const reconnect = controls.getByRole('button', { name: 'Reconnect footnote 1 at cursor' });
  await expect(workspace.getByText(/A note without a body reference was retained/)).toBeVisible();
  const definition = editor.locator('[data-fountain-footnote-definition="1"]');
  await expect(definition).toContainText('they are not measured experimental data.');
  await workspace.getByRole('button', { name: 'Check round trip' }).click();
  await expect(workspace.getByRole('alert')).toContainText('has no reference');
  await controls.getByRole('button', { name: 'Edit unreferenced footnote 1' }).click();
  await reconnect.click();
  await expect(workspace.getByRole('alert')).toHaveText('Place a text cursor in the document body, then reconnect the footnote.');
  const ending = editor.locator('p').filter({ hasText: /^END OF REPORT/ });
  await ending.click();
  await page.keyboard.press('End');
  if (browserName === 'firefox') await reconnect.press('Enter');
  else await reconnect.click();
  const reference = ending.locator('[data-fountain-footnote-reference="1"]');
  await expect(reference).toHaveAttribute('data-fountain-footnote-number', '1');
  await expect(reconnect).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(reference).toHaveCount(0);
  await expect(definition).toContainText('they are not measured experimental data.');
  await expect(reconnect).toBeVisible();
  await workspace.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(reference).toBeVisible();
  await ending.click();
  await expect(reference).toBeInViewport();
  await page.screenshot({ path: info.outputPath('reconnected-reference.png') });
  await definition.locator('p').first().click();
  await expect(definition).toBeInViewport();
  await page.screenshot({ path: info.outputPath('reconnected-definition.png') });
  const pending = page.waitForEvent('download', { timeout: 10_000 });
  await workspace.getByRole('button', { name: 'Download export' }).click();
  const download = await pending;
  const exportedPath = info.outputPath('reconnected.docx');
  await download.saveAs(exportedPath);
  const exported = unzipSync(await readFile(exportedPath));
  expect(strFromU8(exported[main]!)).toContain('<w:footnoteReference w:id="1"/>');
  expect(strFromU8(exported['word/footnotes.xml']!)).toContain('they are not measured experimental data.');
  const reopened = workspace.getByRole('textbox', { name: 'Reopened export preview' });
  await expect(reopened.locator('[data-fountain-footnote-reference="1"]')).toBeVisible();
  await controls.getByRole('button', { name: 'Remove footnote 1', exact: true }).press('Enter');
  await expect(definition).toHaveCount(0);
  await expect(reference).toHaveCount(0);
  await expect(controls.getByRole('button', { name: 'Insert footnote at cursor' })).toBeFocused();
  await workspace.getByRole('button', { name: 'Undo', exact: true }).press('Enter');
  await expect(reference).toBeVisible();
  await expect(definition).toContainText('they are not measured experimental data.');
});

test('keeps keyboard focus and surviving drafts when removing files from the conversion lab', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  const chooser = page.getByLabel('Choose documents');
  await chooser.setInputFiles([
    { name: 'first.md', mimeType: 'text/markdown', buffer: Buffer.from('First draft.') },
    { name: 'broken.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('Incomplete archive') },
    { name: 'third.md', mimeType: 'text/markdown', buffer: Buffer.from('Third draft.') },
  ]);
  const files = page.getByRole('navigation', { name: 'Imported files' });
  const first = files.getByRole('button', { name: 'first.md', exact: true });
  const third = files.getByRole('button', { name: 'third.md', exact: true });
  const broken = files.getByRole('button', { name: 'broken.docx — not imported', exact: true });
  const remove = page.getByRole('button', { name: 'Remove selected file', exact: true });
  await third.press('Enter');
  const thirdEditor = page.getByRole('region', { name: 'Conversion workspace: third.md' })
    .getByRole('textbox', { name: 'Imported document editor' });
  await thirdEditor.getByText('Third draft.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Reviewed.');
  await broken.press('Enter');
  await expect(broken).toHaveAttribute('aria-pressed', 'true');
  page.once('dialog', dialog => dialog.dismiss());
  await remove.press('Enter');
  await expect(broken).toHaveAttribute('aria-pressed', 'true');
  await expect(remove).toBeFocused();

  page.once('dialog', dialog => dialog.accept());
  await remove.press('Enter');
  await expect(broken).toHaveCount(0);
  await expect(third).toBeFocused();
  await expect(third).toHaveAttribute('aria-pressed', 'true');
  await expect(thirdEditor).toContainText('Third draft. Reviewed.');
  await page.screenshot({ path: info.outputPath('neighboring-file-focused.png'), scale: 'css' });

  page.once('dialog', dialog => dialog.accept());
  await remove.press('Enter');
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-pressed', 'true');

  page.once('dialog', dialog => dialog.accept());
  await remove.press('Enter');
  await expect(files).toHaveCount(0);
  await expect(chooser).toBeFocused();

  await page.getByRole('button', { name: 'Try a sample', exact: true }).press('Enter');
  await expect(files.getByRole('button', { name: 'sample.md', exact: true })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Clear session', exact: true }).press('Enter');
  await expect(files).toHaveCount(0);
  await expect(chooser).toBeFocused();
});

test('keeps valid and malformed Markdown links distinct through an edit and download', async ({ page }, info) => {
  const source = '# Linking drafts\r\n\r\nRead the [guide](/guide "Draft ) copy").\r\n\r\n[Invalid](/guide(draft copy))\r\n\r\nEdit here.\r\n';
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({ name: 'links.md', mimeType: 'text/markdown', buffer: Buffer.from(source) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: links.md', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor' });
  const link = editor.getByRole('link', { name: 'guide' });
  await expect(link).toHaveAttribute('href', '/guide');
  await expect(link).toHaveAttribute('title', 'Draft ) copy');
  await expect(editor.getByRole('link')).toHaveCount(1);
  await expect(editor.getByText('[Invalid](/guide(draft copy))', { exact: true })).toBeVisible();
  await editor.getByText('Edit here.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Reviewed.');
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('markdown');
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export' }).click();
  expect(await readFile((await (await pending).path())!, 'utf8')).toBe(source.replace('Edit here.', 'Edit here. Reviewed.'));
  const reopened = workspace.getByRole('textbox', { name: 'Reopened export preview' });
  await expect(reopened.getByRole('link', { name: 'guide' })).toHaveAttribute('title', 'Draft ) copy');
  await expect(reopened.getByRole('link')).toHaveCount(1);
  await expect(reopened.getByText('[Invalid](/guide(draft copy))', { exact: true })).toBeVisible();
  await reopened.screenshot({ path: info.outputPath('reopened-markdown-links.png') });
});

test('resolves unequal Markdown runs through actual selection editing history download and reader reopen', async ({ page }, info) => {
  await markdownEmphasisRunsJourney(page, info);
});

for (const mark of ['em', 'strong'] as const) {
  test(`retains partial Markdown ${mark} scope through real typing history and canonical reopening`, async ({ page }, info) => {
    await markdownPartialSchemaJourney(page, info, mark);
  });
}

test('submits resets and disables a native form-associated Web Component', async ({ page }, info) => {
  await webComponentFormJourney(page, info);
});

test('converts document-wide HTML scopes with source edit undo and explicit layout differences', async ({ page }, info) => {
  await markdownDocumentJourney(page, info);
});

test('preserves inert HTML comments through human editing source and reader output', async ({ page }, info) => {
  await htmlCommentJourney(page, info);
});

test('copies anonymous flow internally and into an external plain-text editor through real clipboard', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Windows Playwright WebKit drops event-authored clipboard payloads even in an independent textarea. See scripts/check-browser-clipboard-capability.mjs; real Safari clipboard verification remains open.');
  await htmlFlowClipboardJourney(page, info);
});

test('retains cleared anonymous flow through real cut save reopen and continued editing', async ({ page }, info) => {
  await htmlFlowRetentionJourney(page, info);
});

test('retains anonymous HTML flow without extra spacing through real typing Enter deletion and reader output', async ({ page }, info) => {
  await htmlFlowJourney(page, info);
});

test('retains literal flow newlines through actual Markdown export and source reimport', async ({ page }, info) => {
  await markdownFlowNewlineJourney(page, info);
});

test('edits protected Markdown images and dividers inside HTML sections through history and reopening', async ({ page }, info) => {
  await htmlBlockAtomsJourney(page, info);
});

test('edits protected Markdown tables inside HTML sections through cell navigation history and reopening', async ({ page }, info) => {
  await htmlTableFlowJourney(page, info);
});

test('authors sections with properties, empty content, undo and reader preview', async ({ page }, info) => {
  await htmlContainerAuthoringJourney(page, info);
});

test('preserves optional section containers through real editing and reader output', async ({ page }, info) => {
  await htmlContainerJourney(page, info);
});

test('edits and reopens a Word glossary with term and description roles', async ({ page }, info) => {
  await docxGlossaryJourney(page, info);
});

test('imports and edits Word content controls without losing visible content', async ({ page }, info) => {
  await docxControlsJourney(page, info);
});
import { textAlignmentJourney } from './text-alignment-journey';
import { fullReportHTML, htmlDocumentJourney } from './html-document-journey';
import { issueEditorJourney } from './issue-editor-journey';
import { markdownAutolinkJourney } from './markdown-autolink-journey';
import { markdownLiteralJourney } from './markdown-literal-journey';
import { markdownNewlineJourney } from './markdown-newline-journey';
import { markdownEscapeJourney } from './markdown-escape-journey';
import { productWorkflowJourney } from './product-workflow-journey';
import { workflowTaskRemovalJourney } from './workflow-task-removal-journey';
import { htmlBlockFormatJourney } from './html-block-format-journey';
import { issueTableHandoffJourney } from './issue-table-handoff-journey';
import { markdownScopeJourney } from './markdown-scope-journey';
import { markdownParagraphRecoveryJourney } from './markdown-paragraph-recovery-journey';
import { markdownCodeLabelsJourney } from './markdown-code-labels-journey';
import { markdownStructuralRecoveryJourney } from './markdown-structural-recovery-journey';
import { markdownCustomWrapperJourney } from './markdown-custom-wrapper-journey';
import { outputFormatJourney } from './output-format-journey';
import { definitionListJourney } from './definition-list-journey';
import { markdownCodeEndingsJourney } from './markdown-code-endings-journey';

test('preserves code endings through source recovery and reader handoff', async ({ page }, info) => {
  await markdownCodeEndingsJourney(page, info);
});

test('edits definition lists and reopens a glossary in a reader', async ({ page }, info) => {
  await definitionListJourney(page, info);
});

test('edits registered HTML wrappers after Markdown source recovery', async ({ page }, info) => {
  await markdownCustomWrapperJourney(page, info);
});

test('retains the complete document through pointer and keyboard output-format changes', async ({ page }, info) => {
  await outputFormatJourney(page, info);
});

test('recovers nested Markdown lists and quotes through an editor and reader', async ({ page }, info) => {
  await markdownStructuralRecoveryJourney(page, info);
});

test('edits opaque code labels and reopens them safely in a reader', async ({ page }, info) => {
  await markdownCodeLabelsJourney(page, info);
});
import { inStableDocument } from './stable-document';

test('guards editor actions against page reloads without suppressing failures', async ({ page }) => {
  await expect(inStableDocument(page, 'Stable action', async () => 'kept')).resolves.toBe('kept');
  const failure = new Error('Real editor failure');
  await expect(inStableDocument(page, 'Failed action', async () => { throw failure; })).rejects.toBe(failure);
  await expect(inStableDocument(page, 'Reloaded action', async () => { await page.reload(); })).rejects.toThrow(/page navigated during the interaction/);
  const crossed = await inStableDocument(page, 'Reload and fail', async () => { await page.reload(); throw failure; }).catch(error => error);
  expect(crossed.message).toMatch(/page navigated during the interaction/);
  expect(crossed.cause).toBe(failure);
});

test('recovers paragraph HTML into editable blocks and a reopened reader', async ({ page }, info) => {
  await markdownParagraphRecoveryJourney(page, info);
});

test('reads separate retired paragraphs after Markdown HTML scope conversion and handoff', async ({ page }, info) => {
  await markdownScopeJourney(page, info);
});

test('preserves headerless and mixed tables through source and file handoff', async ({ page }, info) => {
  await issueTableHandoffJourney(page, info);
});

test('retains HTML block formatting through server import, paste and draft handoff', async ({ page }, info) => {
  await htmlBlockFormatJourney(page, info);
});

test('navigates workflow parents and restores deleted task drafts and histories', async ({ page }, info) => {
  await workflowTaskRemovalJourney(page, info);
});

test('discovers product workflows and preserves separate task drafts and histories', async ({ page }, info) => {
  await productWorkflowJourney(page, info);
});

test('retains escaped pipes and strikethrough through table edits and Markdown handoff', async ({ page }, info) => {
  await markdownEscapeJourney(page, info);
});

test('retains literal text lines through editing and Markdown handoff', async ({ page }, info) => {
  await markdownNewlineJourney(page, info);
});

test('keeps literal syntax unformatted through visual edits and Markdown reopen', async ({ page }, info) => {
  await markdownLiteralJourney(page, info);
});

test('chooses literal address import and retains links through DOCX handoff', async ({ page }, info) => {
  await markdownAutolinkJourney(page, info);
});

test('writes and reopens an issue with visual Markdown source fidelity and reader preview', async ({ page }, info) => {
  await issueEditorJourney(page, info);
});

for (const mode of ['events', 'native', 'native-cancel'] as const) {
  test(`keeps a virtual draft visible while composing and scrolling (${mode})`, async ({ page, browserName }, info) => {
    test.skip(mode !== 'events' && browserName !== 'chromium', 'Native composition injection uses Chromium DevTools.');
    await page.goto('/issue-editor.html');
    await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
    const source = page.getByRole('textbox', { name: 'Markdown description', exact: true });
    const original = Array.from({ length: 400 }, (_, index) => `Draft paragraph ${index}.`).join('\n\n');
    await source.fill(original);
    await page.getByRole('button', { name: 'Visual editor', exact: true }).click();
    const editor = page.getByRole('textbox', { name: 'Issue description editor', exact: true });
    await expect(editor).toHaveAttribute('data-fountain-virtualized', 'true');
    const first = editor.locator('p[data-fountain-path="0"]');
    await first.click();
    await page.keyboard.press('End');
    const session = mode === 'events' ? undefined : await page.context().newCDPSession(page);
    if (session) {
      await session.send('Input.imeSetComposition', { text: 'とう', selectionStart: 2, selectionEnd: 2 });
      await expect(first).toHaveText('Draft paragraph 0.とう');
    } else {
      await editor.dispatchEvent('compositionstart', { bubbles: true });
    }
    const visibleTextFartherDown = () => editor.locator(':scope > p').evaluateAll(blocks => blocks.some(block => {
      const bounds = block.getBoundingClientRect();
      return Number(block.getAttribute('data-fountain-path')) > 50 && bounds.bottom > 0 && bounds.top < window.innerHeight;
    }));
    expect(await visibleTextFartherDown()).toBe(false);
    const retained = await first.elementHandle();
    const scrollAway = () => editor.evaluate(async element => {
      const top = window.scrollY + element.getBoundingClientRect().top + 4_500;
      window.scrollTo({ top, behavior: 'instant' });
      await new Promise<void>(finish => requestAnimationFrame(() => requestAnimationFrame(() => finish())));
    });
    await scrollAway();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(4_000);
    await expect.poll(visibleTextFartherDown).toBe(true);
    expect(await first.evaluate((element, prior) => element === prior, retained)).toBe(true);
    if (session) await expect(first).toHaveText('Draft paragraph 0.とう');
    if (mode === 'native') await page.screenshot({ path: info.outputPath('scrolled-during-composition.png') });

    if (mode === 'native-cancel') {
      await session!.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
      await expect(first).toHaveText('Draft paragraph 0.');
      // Chromium can scroll back to the caret when it cancels natively.
      await scrollAway();
      await expect.poll(visibleTextFartherDown).toBe(true);
    } else {
      if (session) {
        await session.send('Input.imeSetComposition', { text: '東京', selectionStart: 2, selectionEnd: 2 });
        await expect(first).toHaveText('Draft paragraph 0.東京');
        await session.send('Input.insertText', { text: '東京' });
      } else {
        await editor.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' })));
      }
      await expect(first).toHaveText('Draft paragraph 0.東京');
      await expect(first).toBeInViewport();
      if (session) await first.screenshot({ path: info.outputPath('committed-candidate.png') });
      await page.keyboard.press('ControlOrMeta+z');
      await expect(first).toHaveText('Draft paragraph 0.');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect(first).toHaveText('Draft paragraph 0.東京');
    }
    await session?.detach();
    await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
    const expected = mode === 'native-cancel' ? original : original.replace('Draft paragraph 0.', 'Draft paragraph 0.東京');
    await expect(source).toHaveValue(expected);
  });
}

for (const mode of ['events', 'native', 'native-cancel'] as const) {
  test(`scrolls a shared draft while a peer removes an earlier paragraph (${mode})`, async ({ page, browserName }, info) => {
    test.skip(mode !== 'events' && browserName !== 'chromium', 'Native composition injection uses Chromium DevTools.');
    await page.goto('/browser-tests.html?fixture=virtual-peer-composition');
    const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
    const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
    const paragraph = left.locator('p[data-fountain-path="1"]');
    const prefix = 'Shared draft paragraph 1.';
    await paragraph.click();
    await page.keyboard.press('End');
    const session = mode === 'events' ? undefined : await page.context().newCDPSession(page);
    if (session) {
      await session.send('Input.imeSetComposition', { text: 'とう', selectionStart: 2, selectionEnd: 2 });
      await expect(paragraph).toHaveText(prefix + 'とう');
    } else {
      await left.dispatchEvent('compositionstart', { bubbles: true });
    }
    const retained = await paragraph.elementHandle();
    await page.getByRole('button', { name: 'Remove the first paragraph on the right', exact: true }).dispatchEvent('click');
    await expect(right.locator('p[data-fountain-path="0"]')).toHaveText(prefix);
    await expect(left).toBeFocused();
    const host = page.locator('#collaboration-left');
    await host.evaluate(element => { element.scrollTop = 4_500; });
    // Virtualization may recycle paragraphs between locator resolution and
    // evaluation. Read the mounted children and viewport in the same DOM turn.
    await expect.poll(() => left.evaluate(editor => {
      const frame = editor.closest('#collaboration-left')!.getBoundingClientRect();
      return Array.from(editor.querySelectorAll(':scope > p')).some(block => {
        const bounds = block.getBoundingClientRect();
        return Number(block.getAttribute('data-fountain-path')) > 50 && bounds.bottom > frame.top && bounds.top < frame.bottom;
      });
    })).toBe(true);
    expect(await paragraph.evaluate((element, original) => element === original, retained)).toBe(true);
    if (mode === 'native') await host.screenshot({ path: info.outputPath('shared-draft-scrolled-before-commit.png') });

    if (mode === 'native-cancel') {
      await session!.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
    } else if (session) {
      await session.send('Input.imeSetComposition', { text: '東京', selectionStart: 2, selectionEnd: 2 });
      await expect(paragraph).toHaveText(prefix + '東京');
      await session.send('Input.insertText', { text: '東京' });
    } else {
      await left.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' })));
    }
    await session?.detach();
    const first = left.locator('p[data-fountain-path="0"]');
    const expected = mode === 'native-cancel' ? prefix : prefix + '東京';
    await expect(first).toHaveText(expected);
    await expect(right.locator('p[data-fountain-path="0"]')).toHaveText(expected);
    if (mode !== 'native-cancel') {
      await expect(first).toBeInViewport();
      await page.keyboard.press('ControlOrMeta+z');
      await expect(first).toHaveText(prefix);
      await expect(right.locator('p[data-fountain-path="0"]')).toHaveText(prefix);
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect(first).toHaveText(expected);
      await expect(right.locator('p[data-fountain-path="0"]')).toHaveText(expected);
    }
  });
}

test('issue workflow preserves root references and validates local image files', async ({ page }) => {
  await page.goto('/issue-editor.html');
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown description', exact: true });
  const reference = 'Editable paragraph.\n\nA [reference][doc].\n\n[doc]: https://example.com/docs\n';
  await source.fill(reference);
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  await expect(source).toHaveValue(reference);
  await page.getByRole('button', { name: 'Visual editor', exact: true }).click();
  const diagnostics = page.getByLabel('Fountain diagnostics');
  const preservation = diagnostics.locator('dt:has-text("Source preservation") + dd');
  await expect(preservation).toHaveText('Not checked for this draft');
  await diagnostics.getByRole('button', { name: 'Check Markdown export', exact: true }).click();
  await expect(preservation).toHaveText('exact');
  const editor = page.getByRole('textbox', { name: 'Issue description editor', exact: true });
  await editor.getByText('Editable paragraph.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Changed.');
  await expect(preservation).toHaveText('Not checked for this draft');
  await diagnostics.getByRole('button', { name: 'Check Markdown export', exact: true }).click();
  await expect(preservation).toHaveText('blocks');
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  await expect(source).toHaveValue(reference.replace('Editable paragraph.', 'Editable paragraph. Changed.'));
  await page.getByRole('button', { name: 'Visual editor', exact: true }).click();
  const input = page.locator('input[type="file"][accept="image/*"]');
  await input.setInputFiles({ name: 'not-image.txt', mimeType: 'text/plain', buffer: Buffer.from('Not an image') });
  await expect(page.getByRole('alert')).toContainText('Choose a PNG');
  await expect(editor.locator('img')).toHaveCount(0);
  await input.setInputFiles({ name: 'status.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64') });
  const image = editor.getByRole('img', { name: 'status.gif', exact: true });
  await expect(image).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(1);
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  await expect(source).toHaveValue(/data:image\/gif;base64,/);
  await expect(source).toHaveValue(/\[doc\]: https:\/\/example.com\/docs/);
});

test('issue workflow preserves reference prefixes and reports container fallback', async ({ page }) => {
  await page.goto('/issue-editor.html');
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown description', exact: true });
  const original = 'Editable paragraph.\n\n[doc]: https://example.com/docs\nA [reference][doc].\n\nAnother [doc].';
  await source.fill(original);
  await page.getByRole('button', { name: 'Visual editor', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Issue description editor', exact: true });
  await editor.getByText('Editable paragraph.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Changed.');
  await expect(page.getByLabel('Fountain diagnostics')).toContainText('blocks');
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  await expect(source).toHaveValue(original.replace('Editable paragraph.', 'Editable paragraph. Changed.'));
  await source.fill('Editable paragraph.\n\n> [doc]: https://example.com/docs\n\nA [reference][doc].');
  await page.getByRole('button', { name: 'Visual editor', exact: true }).click();
  await editor.getByText('Editable paragraph.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Changed.');
  await expect(page.getByLabel('Fountain diagnostics')).toContainText('canonical');
  await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
  await expect(source).toHaveValue(/\[reference\]\(https:\/\/example.com\/docs\)/);
});

test('reopens a full HTML report without promoting page metadata into editor content', async ({ page }, info) => {
  await htmlDocumentJourney(page, info);
});

test('matches native document parsing for HTML envelopes, recovery, and noscript', async ({ page }) => {
  await page.goto('/browser-tests.html');
  for (const source of [fullReportHTML,
    '<title>Head only</title>',
    '<head><title>Hidden</title></head><body><p>Visible</p></body>',
    '<!-- </head><body> --><TITLE>Hidden &lt;body&gt;</TITLE><p>Visible</p>',
    '<body><noscript><p>Offline <strong>fallback</strong></p></noscript></body>',
    '<table><tr><td>Recovered</td></tr></table><title>Title after body content</title>',
  ]) {
    const result = await page.evaluate(source => (globalThis as any).fountainBrowserTest.inspectHTMLDocument(source), source);
    expect(result.server, source).toEqual(result.browser);
  }
});

test('aligns selected paragraphs using backward selection, toolbar, history and HTML export', async ({ page }, info) => {
  await textAlignmentJourney(page, info);
});

test('exports independent DOCX list starts and renders the same procedure beside the editor', async ({ page }, info) => {
  await docxNumberingJourney(page, info);
});

test('retains zero-based list numbers through keyboard outdent history and export', async ({ page }, info) => {
  await listNumberingJourney(page, info);
});

test('imports ordered-list starts like the native browser integer parser', async ({ page }) => {
  const values = ['  +0tail', '3e2', '0x10', '7.9', '\u00a02', '2147483648', '9'.repeat(400)];
  await page.setContent(values.map(value => `<ol start="${value}"><li>Item</li></ol>`).join('\n'));
  const expected = await page.locator('ol').evaluateAll(lists => lists.map(list => (list as HTMLOListElement).start));
  const html = await page.locator('body').innerHTML();
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill(html);
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(async () => {
    const nodes = JSON.parse(await page.locator('.demo-output pre').innerText()).content;
    expect(nodes.map((node: { attrs: { start: number } }) => node.attrs.start)).toEqual(expected);
  }).toPass();
});

test('uses first-party Angular signals and directive for campaign editing and owner cleanup', async ({ page }, info) => {
  await angularCampaignJourney(page, info);
});

test('disposes Svelte custom block views before their owned engine', async ({ page }) => {
  await page.goto('/browser-tests.html');
  const result = await page.evaluate(() => (globalThis as any).auditSvelteLifecycle());
  expect(result.destroyed).toEqual(Array(5).fill(true));
  expect(result.events).toEqual(Array(5).fill([
    'engine:create', 'view:create', 'view:destroy:engine-alive', 'engine:destroy',
  ]).flat());
});

test('uses first-party Svelte bindings for table editing, history, stores and owner disposal', async ({ page }, info) => {
  await svelteReportJourney(page, info);
});

test('binds rich text to a native Svelte form through typing, submission, disable and reset', async ({ page }, info) => {
  await svelteReportFormJourney(page, info);
});

test('uses first-party Vue bindings for editing, reactive state, history and view remounts', async ({ page }, info) => {
  await vueRunbookJourney(page, info);
});

test('binds rich text to a Vue form through typing, submission, disable and reset', async ({ page }, info) => {
  await vueDocumentFieldJourney(page, info);
});

test('keeps real SVG equation links inside paged snapshots across editing and rebuilding', async ({ page, browserName }, info) => {
  await mathPagesJourney(page, info, browserName === 'chromium');
});

test('saves and reopens equation files with source, references and history intact', async ({ page }, info) => {
  await mathFilesJourney(page, info);
});

test('recovers from textless replacement for native typing, lines and history', async ({ page }, info) => {
  await textlessReplacementJourney(page, info);
});

test('renders labelled equations and reader links through real editing and recovery', async ({ page }, info) => {
  await mathReferencesJourney(page, info);
});

test('keeps moved math source attached to its formula through native editing, undo, and export', async ({ page }, info) => {
  await mathReorderJourney(page, info);
});

test('imports the published TeX table with visible losses and editable numeric values', async ({ page }) => {
  await page.goto('/math-renderer.html');
  await page.getByLabel('Reference sample').selectOption('3');
  await page.getByRole('button', { name: 'Load sample (replaces editor)' }).click();
  await expect(page.getByRole('complementary', { name: 'TeX import diagnostics' }).getByRole('listitem')).toHaveCount(3);
  const table = page.getByRole('textbox', { name: 'Math renderer editor' }).locator('table');
  await expect(table.locator('td')).toHaveCount(21);
  await expect(table.locator('annotation')).toHaveText('N');
  for (let row = 1; row < 7; row++) {
    await expect(table.locator('tr').nth(row).locator('td')).toHaveText([...academicTableValues[row]]);
  }
  const cell = table.locator('tr').nth(1).locator('td').nth(1);
  await cell.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.type('8.7e-6');
  await expect(cell).toHaveText('8.7e-6');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cell).toHaveText('8.6e-6');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(cell).toHaveText('8.7e-6');
});

// This file deliberately combines browser layout, PDF parsing, 100k-block
// virtualization, and collaboration tests. Parallel Firefox on Windows can
// exceed Playwright's 30-second default despite the same case passing serially.
test.setTimeout(60_000);

async function selectBlockEnd(block: Locator): Promise<void> {
  await block.evaluate((element) => {
    const editor = element.closest<HTMLElement>('[contenteditable="true"]');
    const wrappers = element.querySelectorAll<HTMLElement>('[data-fountain-text-path]');
    const wrapper = wrappers.item(wrappers.length - 1);
    const text = wrapper?.lastChild;
    if (!editor || !text || text.nodeType !== Node.TEXT_NODE) {
      throw new Error('Expected an editable terminal text node in the selected page block.');
    }
    editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
}

async function extractPDFPageText(pdf: Buffer): Promise<readonly string[]> {
  const task = getDocument({ data: new Uint8Array(pdf) });
  const document = await task.promise;
  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const content = await (await document.getPage(pageNumber)).getTextContent();
      pages.push(pdfPageText(content.items));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

test.beforeEach(async ({ page, browserName }, testInfo) => {
  if (
    browserName !== 'chromium'
    && (
      testInfo.title.includes('PDF pages for every projected sheet in Chromium')
      || testInfo.title.includes('through Chromium clipboard')
      || testInfo.title.includes('into an external browser editor')
      || testInfo.title.includes('into a plain-text external editor')
      || testInfo.title.includes('copies math to external rich and plain-text editors')
    )
  ) {
    test.skip(true, 'This browser-specific bridge is exercised in Chromium.');
  }
  await page.goto('/browser-tests.html');
  // Document load is not the application's readiness boundary: a cold Vite
  // dependency discovery can restart the page before the module exposes its API.
  // Assert readiness explicitly, without sleeping or retrying failed editing.
  await page.waitForFunction(() => Boolean((globalThis as any).fountainBrowserTest?.editor));
  await expect(page.getByRole('textbox', { name: 'Browser contract editor', exact: true })).toBeVisible();
});

test('keeps comparison names separate from their copy in a mobile desktop-site viewport', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 800 });
  await page.goto('/#compare');
  const rows = page.getByRole('table', { name: 'Rich text editor comparison' }).getByRole('row');
  await expect(rows).toHaveCount(4);
  const layout = await rows.evaluateAll((items) => items.map((item) => {
    const label = item.querySelector<HTMLElement>('strong');
    const details = [...item.querySelectorAll<HTMLElement>('span')];
    if (!label || details.length !== 3) throw new Error('Expected one comparison label and three detail cells.');
    const labelBox = label.getBoundingClientRect();
    const rowBox = item.getBoundingClientRect();
    const detailBoxes = details.map((detail) => detail.getBoundingClientRect());
    return {
      labelRight: labelBox.right,
      firstDetailLeft: detailBoxes[0].left,
      detailTops: detailBoxes.map((box) => box.top),
      contained: [labelBox, ...detailBoxes].every((box) => box.left >= rowBox.left && box.right <= rowBox.right),
    };
  }));
  for (const row of layout) {
    expect(row.firstDetailLeft - row.labelRight).toBeGreaterThanOrEqual(20);
    expect(row.detailTops[1]).toBeGreaterThan(row.detailTops[0]);
    expect(row.detailTops[2]).toBeGreaterThan(row.detailTops[1]);
    expect(row.contained).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps End and typing in the paragraph after a trailing inline atom', async ({ page }, info) => {
  await inlineAtomEndJourney(page, info);
});

test('renders, edits, and measures portable page intent in a real browser', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Page intent contract editor' });
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.insertBreak())).toBe(true);
  await expect(editor.locator('hr[data-fountain-page-break="true"]')).toHaveCount(1);
  await expect(editor.locator('[role="separator"]')).toHaveAttribute('aria-label', 'Page break');

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.insertFootnote())).toBe(true);
  const reference = editor.locator('sup[data-fountain-footnote-reference="browser-note"]');
  const definition = editor.locator('aside[data-fountain-footnote-definition="browser-note"]');
  await expect(reference).toHaveCount(1);
  await expect(reference.locator('a')).toHaveAttribute('role', 'doc-noteref');
  await expect(reference).toHaveAttribute('data-fountain-footnote-number', '1');
  await expect(reference.locator('a')).toHaveAttribute('aria-label', 'Footnote 1');
  await expect(reference).toHaveText('1');
  await expect(definition).toHaveAttribute('role', 'doc-footnote');
  await expect(definition).toHaveAttribute('data-fountain-footnote-number', '1');
  await expect(definition).toHaveAttribute('aria-label', 'Footnote 1');
  await expect(definition).toContainText('Browser footnote definition');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.inspect().valid)).toBe(true);

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.selectDefinition())).toBe(true);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editor.state.selection.path)).toEqual([3, 0, 0]);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.removeFootnote())).toBe(true);
  await expect(reference).toHaveCount(0);
  await expect(definition).toHaveCount(0);

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.setHeader())).toBe(true);
  const header = editor.locator('header[data-fountain-page-header="default"]');
  await expect(header).toHaveCount(1);
  await expect(header).toHaveAttribute('aria-label', 'Header template (default)');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.insertPageNumber())).toBe(true);
  const field = header.locator('[data-fountain-page-field="page-number"]');
  await expect(field).toHaveCount(1);
  await expect(field).toHaveAttribute('contenteditable', 'false');
  await expect(field).toHaveText('{page}');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.inspectTemplates().valid)).toBe(true);

  const measured = await page.evaluate(() => {
    const snapshot = (globalThis as any).fountainBrowserTest.pages.measure();
    return {
      itemCount: snapshot.measurement.items.length,
      templates: snapshot.measurement.templates,
      warnings: snapshot.measurement.warnings,
      measurementCount: snapshot.measurement.measurementCount,
      pages: snapshot.layout.pages.length,
      presentationPages: snapshot.presentation.pages.map((projected: any) => ({
        number: projected.number,
        header: projected.header && {
          variant: projected.header.variant,
          fields: projected.header.fields.map((field: any) => field.value),
        },
      })),
      presentationWarnings: snapshot.presentation.warnings,
      hasManualBreak: snapshot.measurement.items.some((item: any) => item.breakAfter === true),
    };
  });
  expect(measured.itemCount).toBeGreaterThanOrEqual(3);
  expect(measured.templates).toMatchObject([{ kind: 'header', variant: 'default' }]);
  expect(measured.warnings).toEqual([]);
  expect(measured.measurementCount).toBeGreaterThan(0);
  expect(measured.pages).toBeGreaterThanOrEqual(2);
  expect(measured.presentationWarnings).toEqual([]);
  expect(measured.presentationPages.slice(0, 2)).toMatchObject([
    { number: 1, header: { variant: 'default', fields: ['1'] } },
    { number: 2, header: { variant: 'default', fields: ['2'] } },
  ]);
  expect(measured.hasManualBreak).toBe(true);
});

test('measures browser line boxes, list items, rowspan groups, and footnotes as legal page fragments', async ({ page }) => {
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.loadMeasurementFixture())).toBe(true);
  const result = await page.evaluate(() => {
    const snapshot = (globalThis as any).fountainBrowserTest.pages.measure();
    const summarize = (id: string) => {
      const item = snapshot.measurement.items.find((candidate: any) => candidate.id === id);
      return {
        fragments: item?.fragments?.length ?? (item ? 1 : 0),
        continuationHeight: item?.continuationHeight ?? 0,
        footnotes: item?.fragments?.flatMap((fragment: any) => fragment.footnotes ?? []).map((note: any) => note.id) ?? [],
      };
    };
    return {
      paragraph: summarize('block:1:paragraph'),
      list: summarize('block:2:bullet_list'),
      table: summarize('block:3:table'),
      sources: snapshot.measurement.fragmentSources,
      content: snapshot.content,
      warnings: snapshot.measurement.warnings,
      layoutWarnings: snapshot.layout.warnings,
      pages: snapshot.layout.pages.length,
    };
  });

  expect(result.warnings).toEqual([]);
  expect(result.paragraph.fragments).toBeGreaterThan(2);
  expect(result.paragraph.footnotes).toContain('measure-note');
  expect(result.list.fragments).toBe(3);
  expect(result.table.fragments).toBe(2);
  expect(result.table.continuationHeight).toBeGreaterThan(0);
  const paragraphSources = result.sources.filter((source: any) => source.itemId === 'block:1:paragraph');
  expect(paragraphSources).toHaveLength(result.paragraph.fragments);
  expect(paragraphSources[0]).toMatchObject({
    kind: 'text-line', sourcePath: [1], fragmentIndex: 0, clipOffset: 0,
  });
  expect(paragraphSources.every((source: any, index: number) => (
    index === 0 || source.clipOffset > paragraphSources[index - 1].clipOffset
  ))).toBe(true);
  expect(result.sources.filter((source: any) => source.itemId === 'block:2:bullet_list'))
    .toMatchObject([
      { kind: 'list-item', sourcePath: [2], partPaths: [[2, 0]] },
      { kind: 'list-item', sourcePath: [2], partPaths: [[2, 1]] },
      { kind: 'list-item', sourcePath: [2], partPaths: [[2, 2]] },
    ]);
  expect(result.sources.filter((source: any) => source.itemId === 'block:3:table'))
    .toMatchObject([
      { kind: 'table-row-group', sourcePath: [3], partPaths: [[3, 0]] },
      { kind: 'table-row-group', sourcePath: [3], partPaths: [[3, 1], [3, 2]] },
    ]);
  expect(result.content.pages.flatMap((page: any) => page.placements)
    .flatMap((placement: any) => placement.sources)).toHaveLength(result.sources.length);
  expect(result.content.pages.flatMap((page: any) => page.placements)
    .every((placement: any) => placement.sources.length === placement.fragmentTo - placement.fragmentFrom)).toBe(true);
  expect(result.pages).toBeGreaterThan(1);

  const preview = await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.preview(true));
  expect(preview).toMatchObject({
    pageCount: result.pages,
    printPageName: 'fountain-preview-w260-h120',
    visualPagesHidden: true,
    accessibleDocuments: 1,
    manualBreaks: 0,
    sourceUnchanged: true,
  });
  expect(preview.printStyle).toContain('@page { size: 260px 120px; margin: 0; }');
  expect(preview.pageNumbers).toEqual(Array.from({ length: result.pages }, (_value, index) => String(index + 1)));
  expect(preview.clippedPlacements).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  const printStyles = await page.locator('#browser-page-preview').evaluate((target) => {
    const sheet = target.querySelector<HTMLElement>('[data-fountain-page]');
    if (!sheet) throw new Error('Expected one rendered preview sheet.');
    return {
      display: getComputedStyle(target).display,
      background: getComputedStyle(target).backgroundColor,
      accessibleDisplay: getComputedStyle(target.querySelector<HTMLElement>('.fountain-page-preview__accessible')!).display,
      boxShadow: getComputedStyle(sheet).boxShadow,
      breakAfter: getComputedStyle(sheet).breakAfter,
    };
  });
  expect(printStyles.display).toBe('block');
  expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(printStyles.background);
  expect(printStyles.accessibleDisplay).toBe('none');
  expect(printStyles.boxShadow).toBe('none');
  expect(['page', 'always']).toContain(printStyles.breakAfter);
  await page.emulateMedia({ media: 'screen' });
  await page.locator('#browser-page-preview').evaluate((target) => target.remove());

  const controller = await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.controllerProbe());
  const sortedDurations = [...controller.cycles].sort((left: number, right: number) => left - right);
  const p95 = sortedDurations[Math.min(sortedDurations.length - 1, Math.floor(sortedDurations.length * .95))];
  expect(controller).toMatchObject({ lastRevision: 12, lastReason: 'manual', destroyed: true });
  expect(p95).toBeLessThan(75);
});

test('continues measured long footnotes through editable and print page projections', async ({ page, browserName }) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.loadLongFootnoteFixture())).toBe(true);
  const measured = await page.evaluate(() => {
    const snapshot = (globalThis as any).fountainBrowserTest.pages.measureLongFootnote();
    const measurement = snapshot.measurement.items
      .flatMap((item: any) => item.fragments ?? [])
      .flatMap((fragment: any) => fragment.footnotes ?? [])
      .find((footnote: any) => footnote.id === 'long-note');
    const placements = snapshot.layout.pages.flatMap((layoutPage: any) => (
      layoutPage.footnotes
        .filter((footnote: any) => footnote.id === 'long-note')
        .map((footnote: any) => ({ page: layoutPage.number, ...footnote }))
    ));
    return {
      measurement,
      placements,
      warnings: snapshot.layout.warnings,
      footnoteText: document.querySelector<HTMLElement>(
        '#pages-editor [data-fountain-footnote-definition="long-note"]',
      )?.textContent ?? '',
      footnoteSources: snapshot.measurement.footnoteSources,
      presentationPaths: snapshot.presentation.pages.flatMap((presentationPage: any) => (
        presentationPage.footnotes
          .filter((footnote: any) => footnote.id === 'long-note')
          .map((footnote: any) => footnote.sourcePath)
      )),
    };
  });

  expect(measured.measurement).toBeDefined();
  expect(measured.measurement.fragments.length).toBeGreaterThan(4);
  expect(measured.footnoteSources).toHaveLength(measured.measurement.fragments.length);
  expect(measured.footnoteSources[0]?.textFrom).toBe(0);
  expect(measured.footnoteSources.at(-1)?.textTo).toBe(measured.footnoteText.length);
  measured.footnoteSources.forEach((source: any, index: number) => {
    if (index > 0) expect(source.textFrom).toBe(measured.footnoteSources[index - 1].textTo);
    expect(measured.footnoteText.slice(source.textFrom, source.textTo)).toMatch(/\S/u);
  });
  expect(measured.footnoteSources.map((source: any) => (
    measured.footnoteText.slice(source.textFrom, source.textTo)
  )).join('')).toBe(measured.footnoteText);
  expect(measured.placements.length).toBeGreaterThan(1);
  expect(measured.placements[0]).toMatchObject({
    fragmentFrom: 0, clipOffset: 0, continuedBefore: false, continuedAfter: true,
  });
  expect(measured.placements.at(-1)).toMatchObject({
    fragmentTo: measured.measurement.fragments.length, continuedBefore: true, continuedAfter: false,
  });
  for (let index = 1; index < measured.placements.length; index += 1) {
    expect(measured.placements[index].fragmentFrom).toBe(measured.placements[index - 1].fragmentTo);
    expect(measured.placements[index].clipOffset).toBeCloseTo(
      measured.placements[index - 1].clipOffset + measured.placements[index - 1].height,
      5,
    );
  }
  expect(measured.placements.reduce((total: number, placement: any) => total + placement.height, 0))
    .toBeCloseTo(measured.measurement.height, 5);
  expect(measured.presentationPaths).toEqual(measured.placements.map(() => [2]));
  expect(measured.warnings).toEqual([]);

  const preview = await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.previewLongFootnote());
  expect(preview.sourceUnchanged).toBe(true);
  expect(preview.footnoteClips).toHaveLength(measured.placements.length);
  expect(preview.footnoteClips[0]).toMatchObject({ before: 'false', after: 'true', transform: 'translateY(0px)' });
  expect(preview.footnoteClips.at(-1)).toMatchObject({ before: 'true', after: 'false' });
  expect(preview.footnoteClips.every((clip: any) => clip.height > 0)).toBe(true);
  expect(preview.footnoteClips.every((clip: any) => clip.exact === 'true')).toBe(true);
  preview.footnoteClips.forEach((clip: any, index: number) => {
    expect(clip.height).toBeCloseTo(measured.placements[index].height, 1);
    expect(Number.parseFloat(clip.transform.match(/-?[\d.]+/u)?.[0] ?? 'NaN'))
      .toBeCloseTo(-measured.placements[index].clipOffset, 2);
  });
  await expect(page.locator('#pages-editor [data-fountain-footnote-definition="long-note"]')).toHaveCount(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#browser-page-preview .fountain-page-preview__footnote-clip')).toHaveCount(
    measured.placements.length,
  );
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    const pageText = await extractPDFPageText(pdf);
    const tokens = pageText.flatMap((text) => text.match(/FN\d{3}/gu) ?? []);
    expect(pageText).toHaveLength(preview.pageCount);
    expect(tokens).toHaveLength(120);
    expect(new Set(tokens).size).toBe(120);
    expect(tokens[0]).toBe('FN001');
    expect(tokens.at(-1)).toBe('FN120');
  }
  await page.emulateMedia({ media: 'screen' });

  await page.goto('/browser-tests.html?fixture=editable-long-footnote-pages');
  const editor = page.getByRole('textbox', { name: 'Long footnote page editor' });
  await expect(editor.locator(':scope > [data-fountain-footnote-definition="long-note"]')).toHaveCount(1);
  await expect.poll(async () => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().pages
  ))).toBeGreaterThan(1);
  const editableSummary = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary()
  ));
  expect(editableSummary).toMatchObject({ mode: 'paged', issues: [], errors: [] });
  const editableClips = page.locator('.fountain-editable-pages__footnote-clip');
  expect(await editableClips.count()).toBeGreaterThan(1);
  await expect(editableClips.first()).toHaveAttribute('data-fountain-footnote-continued-before', 'false');
  await expect(editableClips.first()).toHaveAttribute('data-fountain-footnote-continued-after', 'true');
  await expect(editableClips.last()).toHaveAttribute('data-fountain-footnote-continued-before', 'true');
  await expect(editableClips.last()).toHaveAttribute('data-fountain-footnote-continued-after', 'false');
});

test('prints a mixed repeated-footnote, merged-table, and manual-break document without loss', async ({ page, browserName }) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.loadAdversarialPrintFixture()
  ))).toBe(true);
  const measured = await page.evaluate(() => {
    const snapshot = (globalThis as any).fountainBrowserTest.pages.measureAdversarialPrint();
    const notes = snapshot.layout.pages.flatMap((layoutPage: any) => (
      layoutPage.footnotes.map((footnote: any) => ({ page: layoutPage.number, ...footnote }))
    ));
    return {
      pages: snapshot.layout.pages.length,
      measurementWarnings: snapshot.measurement.warnings,
      layoutWarnings: snapshot.layout.warnings,
      presentationWarnings: snapshot.presentation.warnings,
      alpha: notes.filter((note: any) => note.id === 'alpha-proof'),
      beta: notes.filter((note: any) => note.id === 'beta-proof'),
      tablePlacements: snapshot.content.pages.flatMap((contentPage: any) => (
        contentPage.placements.filter((placement: any) => placement.itemId === 'block:3:table')
      )),
    };
  });
  expect(measured.measurementWarnings).toEqual([]);
  expect(measured.layoutWarnings).toEqual([]);
  expect(measured.presentationWarnings).toEqual([]);
  expect(measured.pages).toBeGreaterThan(3);
  expect(measured.alpha.length).toBeGreaterThan(1);
  expect(measured.beta).toHaveLength(1);
  expect(measured.tablePlacements.length).toBeGreaterThan(1);
  await expect(page.locator('#pages-editor [data-fountain-footnote-reference]')).toHaveCount(4);

  const preview = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.previewAdversarialPrint()
  ));
  expect(preview).toMatchObject({
    pageCount: measured.pages,
    visualPagesHidden: true,
    accessibleDocuments: 1,
    sourceUnchanged: true,
  });
  const contract = await page.locator('#browser-page-preview').evaluate((target) => {
    const sheets = [...target.querySelectorAll<HTMLElement>('.fountain-page-preview__sheet')];
    const references = [...target.querySelectorAll<HTMLElement>(
      '.fountain-page-preview__sheet [data-fountain-footnote-reference]',
    )].map((reference) => ({
      id: reference.dataset.fountainFootnoteReference,
      number: reference.dataset.fountainFootnoteNumber,
      href: reference.querySelector('a')?.getAttribute('href'),
      page: reference.closest<HTMLElement>('[data-fountain-page]')?.dataset.fountainPage,
    }));
    const definitions = [...target.querySelectorAll<HTMLElement>(
      '.fountain-page-preview__sheet [data-fountain-footnote-definition]',
    )].map((definition) => ({
      id: definition.dataset.fountainFootnoteDefinition,
      number: definition.dataset.fountainFootnoteNumber,
      domId: definition.id,
      page: definition.closest<HTMLElement>('[data-fountain-page]')?.dataset.fountainPage,
    }));
    return {
      references,
      definitions,
      linksResolve: references.every((reference) => (
        typeof reference.href === 'string' && target.querySelector(reference.href) !== null
      )),
      uniqueDefinitionIds: new Set(definitions.map((definition) => definition.domId)).size,
      exactAlphaClips: [...target.querySelectorAll<HTMLElement>(
        '[data-fountain-page-footnote="alpha-proof"]',
      )].every((clip) => clip.dataset.fountainFootnoteExactTextSlice === 'true'),
      overflowPages: sheets.filter((sheet) => sheet.dataset.fountainPageOverflow === 'true').length,
      headerText: sheets.map((sheet) => (
        sheet.querySelector('.fountain-page-preview__header')?.textContent?.replace(/\s+/gu, ' ').trim()
      )),
    };
  });
  const betaReferences = contract.references.filter((reference) => reference.id === 'beta-proof');
  const alphaReferences = contract.references.filter((reference) => reference.id === 'alpha-proof');
  expect(betaReferences.length).toBeGreaterThanOrEqual(2);
  expect(betaReferences.every((reference) => reference.number === '1')).toBe(true);
  expect(alphaReferences.length).toBeGreaterThanOrEqual(2);
  expect(alphaReferences.every((reference) => reference.number === '2')).toBe(true);
  expect(contract.definitions.filter((definition) => definition.id === 'beta-proof').map((definition) => definition.number))
    .toEqual(['1']);
  expect(contract.definitions.filter((definition) => definition.id === 'alpha-proof').every((definition) => (
    definition.number === '2'
  ))).toBe(true);
  expect(contract.linksResolve).toBe(true);
  expect(contract.uniqueDefinitionIds).toBe(contract.definitions.length);
  expect(contract.exactAlphaClips).toBe(true);
  expect(contract.overflowPages).toBe(0);
  expect(contract.headerText).toEqual(Array.from(
    { length: preview.pageCount },
    (_value, index) => `Adversarial report · ${index + 1} / ${preview.pageCount}`,
  ));

  await page.emulateMedia({ media: 'print' });
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    const pageText = await extractPDFPageText(pdf);
    const alphaTokens = pageText.flatMap((text) => text.match(/ALPHA\d{3}/gu) ?? []);
    expect(pageText).toHaveLength(preview.pageCount);
    expect(alphaTokens).toHaveLength(80);
    expect(new Set(alphaTokens).size).toBe(80);
    expect(pageText.join(' ').match(/BETAONLY/gu)).toHaveLength(1);
    expect(pageText.join(' ').match(/AFTERBREAK/gu)).toHaveLength(1);
  }
  await page.emulateMedia({ media: 'screen' });
});

test('starts a new preview sheet at a DOCX paragraph break', async ({ page, browserName }, info) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  const { bytes, preview } = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.previewDOCXParagraphFlow('break')
  ));
  const docxPath = info.outputPath('paragraph-break.docx');
  await writeFile(docxPath, Buffer.from(bytes));
  await info.attach('paragraph-break.docx', {
    path: docxPath,
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const sheets = page.locator('#browser-page-preview .fountain-page-preview__sheet');
  await page.locator('#browser-page-preview').screenshot({ path: info.outputPath('paragraph-break-preview.png') });
  expect(preview).toMatchObject({ pageCount: 2, sourceUnchanged: true });
  await expect(sheets).toHaveCount(2);
  await expect(sheets.first()).toContainText('First page introduction');
  await expect(sheets.first()).not.toContainText('Second page opening');
  await expect(sheets.nth(1)).toContainText('Second page opening');
  await expect(sheets.nth(1)).toContainText('Second page continuation');
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ path: info.outputPath('paragraph-break-print.pdf'), preferCSSPageSize: true });
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('First page introduction');
    expect(pages[0]).not.toContain('Second page opening');
    expect(pages[1]).toContain('Second page opening');
    expect(pages[1]).toContain('Second page continuation');
  }
});

test('keeps all lines of a DOCX paragraph together when it fits on the next sheet', async ({ page, browserName }, info) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  const runPreview = (keepLinesTogether: boolean) => page.evaluate(enabled => (
    (globalThis as any).fountainBrowserTest.pages.previewDOCXParagraphFlow('keepLinesTogether', enabled)
  ), keepLinesTogether);
  const control = await runPreview(false);
  const preview = page.locator('#browser-page-preview');
  const sheets = preview.locator('.fountain-page-preview__sheet');
  const fragments = (sheet: Locator) => sheet.locator('[data-fountain-page-item="block:1:paragraph"]');
  await expect(fragments(sheets.first()).first()).toBeVisible();
  await expect(fragments(sheets.nth(1)).first()).toBeVisible();
  await writeFile(info.outputPath('split-control.docx'), Buffer.from(control.bytes));

  const enabled = await runPreview(true);
  await writeFile(info.outputPath('keep-lines.docx'), Buffer.from(enabled.bytes));
  await preview.screenshot({ path: info.outputPath('keep-lines-preview.png') });
  expect(enabled.preview).toMatchObject({ pageCount: 2, sourceUnchanged: true });
  await expect(fragments(sheets.first())).toHaveCount(0);
  await expect(fragments(sheets.nth(1))).toHaveText(/Body first.*Body second.*Body third.*Body fourth/su);
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ path: info.outputPath('keep-lines-print.pdf'), preferCSSPageSize: true });
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain('Body first');
    expect(pages[1]).toMatch(/Body first.*Body second.*Body third.*Body fourth/su);
  }
});

test('keeps a multiline DOCX caption with the following paragraph', async ({ page, browserName }, info) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  const runPreview = (keepWithNext: boolean) => page.evaluate(enabled => (
    (globalThis as any).fountainBrowserTest.pages.previewDOCXParagraphFlow('keepWithNext', enabled)
  ), keepWithNext);
  const preview = page.locator('#browser-page-preview');
  const sheets = preview.locator('.fountain-page-preview__sheet');
  const caption = /Caption first.*Caption second/su;
  const body = /Body first.*Body second/su;
  const control = await runPreview(false);
  await writeFile(info.outputPath('split-control.docx'), Buffer.from(control.bytes));
  await expect(sheets.first()).toContainText(caption);
  await expect(sheets.nth(1)).toContainText(body);

  const enabled = await runPreview(true);
  await writeFile(info.outputPath('keep-next.docx'), Buffer.from(enabled.bytes));
  await preview.screenshot({ path: info.outputPath('keep-next-preview.png') });
  expect(enabled.preview).toMatchObject({ pageCount: 2, sourceUnchanged: true });
  await expect(sheets.first()).not.toContainText('Caption first');
  await expect(sheets.nth(1)).toContainText(caption);
  await expect(sheets.nth(1)).toContainText(body);
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ path: info.outputPath('keep-next-print.pdf'), preferCSSPageSize: true });
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain('Caption first');
    expect(pages[1]).toMatch(caption);
    expect(pages[1]).toMatch(body);
  }
});

test('keeps a DOCX heading and caption chain with its body', async ({ page, browserName }, info) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  const runPreview = (keepChain: boolean) => page.evaluate(enabled => (
    (globalThis as any).fountainBrowserTest.pages.previewDOCXParagraphFlow('keepChain', enabled)
  ), keepChain);
  const preview = page.locator('#browser-page-preview');
  const sheets = preview.locator('.fountain-page-preview__sheet');
  const group = /Section heading.*Caption first.*Caption second.*Body first.*Body second/su;
  const control = await runPreview(false);
  await writeFile(info.outputPath('broken-chain.docx'), Buffer.from(control.bytes));
  await expect(sheets.first()).toContainText('Section heading');
  await expect(sheets.nth(1)).toContainText(/Caption first.*Body second/su);

  const enabled = await runPreview(true);
  await writeFile(info.outputPath('keep-chain.docx'), Buffer.from(enabled.bytes));
  await preview.screenshot({ path: info.outputPath('keep-chain-preview.png') });
  expect(enabled.preview).toMatchObject({ pageCount: 2, sourceUnchanged: true });
  await expect(sheets.first()).not.toContainText('Section heading');
  await expect(sheets.nth(1)).toContainText(group);
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ path: info.outputPath('keep-chain-print.pdf'), preferCSSPageSize: true });
    const pages = await extractPDFPageText(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain('Section heading');
    expect(pages[1]).toMatch(group);
  }
});

test('paginates imported styled semantic HTML without structural or PDF text loss', async ({ page, browserName }) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  const imported = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.loadImportedStyledFixture()
  ));
  expect(imported).toMatchObject({
    types: ['heading', 'paragraph', 'blockquote', 'table', 'math_block', 'page_break', 'paragraph'],
    headingAlign: 'right',
    headingMarks: {
      text_color: { color: '#123456' },
      font_family: { family: 'Georgia, serif' },
      font_size: { size: '22px' },
    },
    paragraphAlign: 'justify',
    paragraphMarks: {
      text_color: { color: '#6547ff' },
      highlight: { color: '#e1dafe' },
      font_family: { family: 'Arial, sans-serif' },
      font_size: { size: '18px' },
      line_height: { lineHeight: '1.8' },
    },
    ruby: {
      type: 'ruby', attrs: { rt: 'とうきょう' },
      content: [{ type: 'text', marks: [{ type: 'strong' }], text: '東京' }],
    },
    nestedListStart: 4,
    secondItemBlocks: 2,
    tableHeader: { colspan: 2, rowspan: 1, colwidth: null, scope: 'col' },
    tableRowspan: 2,
    tableColspan: 2,
    math: { latex: 'x^2+y^2=z^2', ariaLabel: 'Pythagorean theorem' },
  });

  const measured = await page.evaluate(() => {
    const snapshot = (globalThis as any).fountainBrowserTest.pages.measureImportedStyled();
    return {
      pages: snapshot.layout.pages.length,
      measurementWarnings: snapshot.measurement.warnings,
      layoutWarnings: snapshot.layout.warnings,
      presentationWarnings: snapshot.presentation.warnings,
      paragraphPlacements: snapshot.content.pages.flatMap((contentPage: any) => (
        contentPage.placements
          .filter((placement: any) => placement.itemId === 'block:1:paragraph')
          .map(() => contentPage.number)
      )),
      blockquotePlacements: snapshot.content.pages.flatMap((contentPage: any) => (
        contentPage.placements
          .filter((placement: any) => placement.itemId === 'block:2:blockquote')
          .map(() => contentPage.number)
      )),
      tablePlacements: snapshot.content.pages.flatMap((contentPage: any) => (
        contentPage.placements
          .filter((placement: any) => placement.itemId === 'block:3:table')
          .map(() => contentPage.number)
      )),
    };
  });
  expect(measured.measurementWarnings).toEqual([]);
  expect(measured.layoutWarnings).toEqual([]);
  expect(measured.presentationWarnings).toEqual([]);
  expect(measured.pages).toBeGreaterThan(3);
  expect(measured.paragraphPlacements.length).toBeGreaterThan(1);
  expect(measured.blockquotePlacements.length).toBeGreaterThan(1);
  expect(measured.tablePlacements.length).toBeGreaterThan(1);

  const preview = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.previewImportedStyled()
  ));
  expect(preview).toMatchObject({
    pageCount: measured.pages,
    visualPagesHidden: true,
    accessibleDocuments: 1,
    sourceUnchanged: true,
  });
  const contract = await page.locator('#browser-page-preview').evaluate((target) => {
    const heading = target.querySelector<HTMLElement>(
      '.fountain-page-preview__sheet [data-fountain-page-item="block:0:heading"]',
    )!;
    const styledRoot = target.querySelector<HTMLElement>(
      '.fountain-page-preview__sheet [data-fountain-page-item="block:1:paragraph"]',
    )!;
    const colored = styledRoot.querySelector<HTMLElement>('span[style^="color:"]')!;
    const highlighted = styledRoot.querySelector<HTMLElement>('mark[style^="background-color:"]')!;
    const family = styledRoot.querySelector<HTMLElement>('[style*="font-family"]')!;
    const sized = styledRoot.querySelector<HTMLElement>('[style*="font-size"]')!;
    const blockquotes = [...target.querySelectorAll<HTMLElement>(
      '.fountain-page-preview__sheet blockquote[data-fountain-page-item="block:2:blockquote"]',
    )];
    const pageOf = (selector: string) => target.querySelector<HTMLElement>(selector)
      ?.closest<HTMLElement>('[data-fountain-page]')?.dataset.fountainPage;
    return {
      headingPage: pageOf('[data-fountain-page-item="block:0:heading"]'),
      paragraphPage: pageOf('[data-fountain-page-item="block:1:paragraph"]'),
      afterBreakPage: pageOf('[data-fountain-page-item="block:6:paragraph"]'),
      headingAlign: getComputedStyle(heading).textAlign,
      color: getComputedStyle(colored).color,
      background: getComputedStyle(highlighted).backgroundColor,
      family: getComputedStyle(family).fontFamily,
      size: getComputedStyle(sized).fontSize,
      lineHeight: getComputedStyle(sized).lineHeight,
      blockquoteChildCounts: blockquotes.map((blockquote) => blockquote.children.length),
      ruby: target.querySelectorAll('.fountain-page-preview__sheet ruby').length,
      math: target.querySelectorAll('.fountain-page-preview__sheet [data-fountain-math="block"]').length,
      pageBreaks: target.querySelectorAll('.fountain-page-preview__sheet [data-fountain-page-break]').length,
      tableHeaderColspan: target.querySelector('th')?.getAttribute('colspan'),
      tableBodyRowspan: target.querySelector('td[rowspan]')?.getAttribute('rowspan'),
    };
  });
  expect(contract).toMatchObject({
    headingPage: contract.paragraphPage,
    headingAlign: 'right',
    color: 'rgb(101, 71, 255)',
    background: 'rgb(225, 218, 254)',
    family: 'Arial, sans-serif',
    size: '18px',
    ruby: 1,
    math: 1,
    pageBreaks: 0,
    tableHeaderColspan: '2',
    tableBodyRowspan: '2',
  });
  expect(Number.parseFloat(contract.lineHeight)).toBeCloseTo(32.4, 1);
  expect(contract.blockquoteChildCounts).toHaveLength(measured.blockquotePlacements.length);
  expect(contract.blockquoteChildCounts.every((count) => count === 1)).toBe(true);
  expect(Number(contract.afterBreakPage)).toBeGreaterThan(Math.max(...measured.tablePlacements));

  await page.emulateMedia({ media: 'print' });
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    const pageText = await extractPDFPageText(pdf);
    const importedTokens = pageText.flatMap((text) => text.match(/IMPORT\d{3}/gu) ?? []);
    expect(pageText).toHaveLength(preview.pageCount);
    expect(importedTokens).toHaveLength(72);
    expect(new Set(importedTokens).size).toBe(72);
    expect(importedTokens[0]).toBe('IMPORT001');
    expect(importedTokens.at(-1)).toBe('IMPORT072');
    const completeText = pageText.join(' ');
    expect(completeText.match(/Semantic quotation/gu)).toHaveLength(1);
    expect(completeText.match(/Nested imported item four/gu)).toHaveLength(1);
    expect(completeText.match(/A second paragraph remains/gu)).toHaveLength(1);
    expect(completeText.match(/AFTERIMPORTEDBREAK/gu)).toHaveLength(1);
  }
  await page.emulateMedia({ media: 'screen' });
});

test('uses a host print renderer without moving or exposing live custom DOM', async ({ page }) => {
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.loadMeasurementFixture())).toBe(true);
  const preview = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.previewWithHostRenderer()
  ));
  expect(preview.sourceUnchanged).toBe(true);
  const projection = page.locator(
    '#browser-page-preview .fountain-page-preview__sheet [data-host-print-projection="heading"]',
  );
  await expect(projection).toHaveCount(1);
  await expect(projection).toContainText('Host-rendered heading');
  await expect(projection).toHaveAttribute('contenteditable', 'false');
  await expect(projection).toHaveAttribute('id', /^fountain-preview-\d+-\d+$/u);
  await expect(projection).not.toHaveAttribute('id', 'host-print-heading');
  await expect(projection).not.toHaveAttribute('data-fountain-path', /.+/u);
  await expect(projection.locator('button')).toBeDisabled();
  await expect(page.locator('#pages-editor h2')).toHaveText('Measured layout');
  await expect(page.locator('#pages-editor [data-host-print-projection]')).toHaveCount(0);
  const frame = projection.locator('iframe');
  await expect(projection.frameLocator('iframe').getByRole('button', { name: 'Embedded action' })).toBeVisible();
  await expect(frame).toHaveAttribute('tabindex', '-1');
  const after = page.getByRole('button', { name: 'After host preview' });
  await projection.evaluate(element => {
    const button = document.createElement('button');
    button.textContent = 'After host preview';
    element.closest('#browser-page-preview')!.after(button);
  });
  await after.focus();
  await page.keyboard.press('Shift+Tab');
  expect(await frame.evaluate(element => element === document.activeElement)).toBe(false);
  await page.emulateMedia({ media: 'print' });
  await expect(projection).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
});

test('keeps native disclosure and media controls out of the visual sheets keyboard order', async ({ page, browserName }, info) => {
  const sampleRate = 8_000;
  const wav = Buffer.alloc(44 + sampleRate, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate, 28); // bytes per second
  wav.writeUInt16LE(1, 32); // bytes per sample frame
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(sampleRate, 40);
  await page.route('**/paged-audio.mp3', route => route.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto('/browser-tests.html?fixture=editable-atomic-pages');
  const preview = page.locator('#browser-custom-continuation-preview');
  const render = (includeAccessibleDocument: boolean) => page.evaluate(include => {
    const result = (globalThis as any).fountainBrowserTest.pages.editable.previewCustomContinuation(include);
    const target = document.querySelector('#browser-custom-continuation-preview')!;
    if (!document.querySelector('#before-preview')) {
      const before = document.createElement('button');
      before.id = 'before-preview';
      before.textContent = 'Before preview';
      target.before(before);
    }
    const after = document.createElement('button');
    after.id = 'after-preview';
    after.textContent = 'After preview';
    document.querySelector('#after-preview')?.remove();
    target.after(after);
    return result.mounted;
  }, includeAccessibleDocument);
  const before = page.locator('#before-preview');
  const after = page.locator('#after-preview');
  expect(await render(false)).toBe(true);
  const sheets = preview.locator('.fountain-page-preview__sheet');
  const sheetAudio = sheets.locator('audio[controls]');
  await expect(sheetAudio).toBeVisible();
  // The headless WebKit media backend here does not decode the WAV fixture.
  if (browserName !== 'webkit') {
    await expect.poll(() => sheetAudio.evaluate((audio: HTMLAudioElement) => audio.duration)).toBe(1);
  }
  await expect(sheets.locator('details > summary')).toBeVisible();
  await before.focus();
  await page.keyboard.press('Tab');
  await expect(after).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(before).toBeFocused();
  await sheets.locator('details > summary').click();
  await expect(sheets.locator('details')).toHaveAttribute('open', '');

  expect(await render(true)).toBe(true);
  const reading = preview.locator('.fountain-page-preview__accessible');
  const summary = reading.locator('details > summary');
  const liveDisclosure = page.getByRole('textbox', { name: 'Atomic and structural page editor' }).locator('details');
  await before.focus();
  for (let step = 0; step < 20; step++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('.fountain-page-preview__sheet') == null)).toBe(true);
    if (await summary.evaluate(element => document.activeElement === element)) break;
  }
  await expect(summary).toBeFocused();
  await expect(summary).toBeInViewport();
  await expect(sheets.first()).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(reading.locator('details')).toHaveAttribute('open', '');
  const disclosureText = reading.getByText('Disclosure paragraph 1 remains inside one model node.');
  await expect(disclosureText).toBeVisible();
  await disclosureText.scrollIntoViewIfNeeded();
  await expect(liveDisclosure).not.toHaveAttribute('open');
  await page.screenshot({ path: info.outputPath('keyboard-disclosure.png') });
});

test('projects exact A4 and Letter print sheets in every browser engine', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=pages-preview');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.setHeader())).toBe(true);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.insertPageNumber())).toBe(true);

  for (const format of [
    {
      name: 'a4', width: 210 * 96 / 25.4, height: 297 * 96 / 25.4,
      cssWidth: '793.700787', cssHeight: '1122.519685',
      pageName: 'fountain-preview-w793p700787-h1122p519685',
    },
    {
      name: 'letter', width: 8.5 * 96, height: 11 * 96,
      cssWidth: '816', cssHeight: '1056',
      pageName: 'fountain-preview-w816-h1056',
    },
  ] as const) {
    const preview = await page.evaluate((name) => (
      (globalThis as any).fountainBrowserTest.pages.previewPhysical(name)
    ), format.name);
    expect(preview).toMatchObject({
      visualPagesHidden: true,
      accessibleDocuments: 1,
      manualBreaks: 0,
      sourceUnchanged: true,
    });
    expect(preview.pageWidth).toBeCloseTo(format.width, 8);
    expect(preview.pageHeight).toBeCloseTo(format.height, 8);
    expect(preview.pageCount).toBeGreaterThan(1);
    expect(preview.printPageName).toBe(format.pageName);
    expect(preview.pageNumbers).toEqual(
      Array.from({ length: preview.pageCount }, (_value, index) => String(index + 1)),
    );
    expect(preview.printStyle).toContain(
      `@page { size: ${format.cssWidth}px ${format.cssHeight}px; margin: 0; }`,
    );

    await page.emulateMedia({ media: 'print' });
    const contract = await page.locator('#browser-page-preview').evaluate((target) => {
      const sheets = [...target.querySelectorAll<HTMLElement>('.fountain-page-preview__sheet')];
      const transientSelector = [
        '[contenteditable="true"]',
        '[data-fountain-path]',
        '[data-fountain-text-path]',
        '[data-fountain-selected-node]',
        '[data-fountain-selected-cell]',
        '[data-fountain-gap]',
        '[data-fountain-dragging]',
        '[data-fountain-resizing]',
        '[draggable]',
      ].join(',');
      return {
        root: {
          display: getComputedStyle(target).display,
          background: getComputedStyle(target).backgroundColor,
          accessibleDisplay: getComputedStyle(
            target.querySelector<HTMLElement>('.fountain-page-preview__accessible')!,
          ).display,
        },
        sheets: sheets.map((sheet) => {
          const rect = sheet.getBoundingClientRect();
          const header = sheet.querySelector<HTMLElement>('.fountain-page-preview__header')!;
          const body = sheet.querySelector<HTMLElement>('.fountain-page-preview__body')!;
          const footer = sheet.querySelector<HTMLElement>('.fountain-page-preview__footer')!;
          return {
            number: sheet.dataset.fountainPage,
            ariaHidden: sheet.getAttribute('aria-hidden'),
            width: rect.width,
            height: rect.height,
            headerHeight: header.getBoundingClientRect().height,
            bodyHeight: body.getBoundingClientRect().height,
            footerHeight: footer.getBoundingClientRect().height,
            headerText: header.textContent?.replace(/\s+/gu, ' ').trim(),
            footnotes: sheet.querySelectorAll('.fountain-page-preview__footnotes').length,
            shadow: getComputedStyle(sheet).boxShadow,
            breakAfter: getComputedStyle(sheet).breakAfter,
            pageBreakAfter: getComputedStyle(sheet).pageBreakAfter,
            namedPage: sheet.style.getPropertyValue('page'),
            transientNodes: sheet.querySelectorAll(transientSelector).length,
            interactiveControls: sheet.querySelectorAll(
              'input:not(:disabled), button:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
            ).length,
          };
        }),
      };
    });

    expect(contract.root.display).toBe('block');
    expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(contract.root.background);
    expect(contract.root.accessibleDisplay).toBe('none');
    expect(contract.sheets).toHaveLength(preview.pageCount);
    contract.sheets.forEach((sheet, index) => {
      expect(sheet.number).toBe(String(index + 1));
      expect(sheet.ariaHidden).toBe('true');
      expect(Math.abs(sheet.width - format.width)).toBeLessThanOrEqual(.05);
      expect(Math.abs(sheet.height - format.height)).toBeLessThanOrEqual(.05);
      expect(Math.abs(sheet.headerHeight - 48)).toBeLessThanOrEqual(.05);
      expect(Math.abs(sheet.bodyHeight - (format.height - 144))).toBeLessThanOrEqual(.05);
      expect(sheet.footerHeight).toBe(0);
      expect(sheet.headerText).toBe(`Browser report · ${index + 1}`);
      expect(sheet.footnotes).toBe(index === 0 ? 1 : 0);
      expect(sheet.shadow).toBe('none');
      expect(sheet.namedPage).toBe(preview.printPageName);
      expect(sheet.transientNodes).toBe(0);
      expect(sheet.interactiveControls).toBe(0);
      if (index === contract.sheets.length - 1) {
        expect(sheet.breakAfter).toBe('auto');
        expect(sheet.pageBreakAfter).toBe('auto');
      } else {
        expect(['page', 'always']).toContain(sheet.breakAfter);
        expect(sheet.pageBreakAfter).toBe('always');
      }
    });
    await page.emulateMedia({ media: 'screen' });
  }
});

test('emits exact A4 and Letter PDF pages for every projected sheet in Chromium', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright exposes PDF generation only for Chromium.');
  await page.goto('/browser-tests.html?fixture=pages-preview');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.setHeader())).toBe(true);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.insertPageNumber())).toBe(true);
  for (const format of [
    { name: 'a4', widthPoints: 210 * 72 / 25.4, heightPoints: 297 * 72 / 25.4 },
    { name: 'letter', widthPoints: 8.5 * 72, heightPoints: 11 * 72 },
  ] as const) {
    const preview = await page.evaluate((name) => (
      (globalThis as any).fountainBrowserTest.pages.previewPhysical(name)
    ), format.name);
    expect(preview.pageCount).toBeGreaterThan(1);
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    const source = pdf.toString('latin1');
    expect(source.match(/\/Type\s*\/Page\b/g)).toHaveLength(preview.pageCount);
    const mediaBoxes = [...source.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((match) => (
      match[1]?.trim().split(/\s+/u).map(Number) ?? []
    ));
    expect(mediaBoxes).toHaveLength(preview.pageCount);
    mediaBoxes.forEach(([left, bottom, right, top]) => {
      expect(left).toBe(0);
      expect(bottom).toBe(0);
      expect(Math.abs((right ?? 0) - format.widthPoints)).toBeLessThanOrEqual(.5);
      expect(Math.abs((top ?? 0) - format.heightPoints)).toBeLessThanOrEqual(.5);
    });

    const pageText = await extractPDFPageText(pdf);
    expect(pageText).toHaveLength(preview.pageCount);
    expect(pageText[0]).toMatch(/^Browser report · 1 /u);
    expect(pageText[0]).toContain('Measured layout');
    expect(pageText[0]).toContain('First list item');
    expect(pageText[0]).toContain('A measured footnote body.');
    expect(pageText.at(-1)).toMatch(/^Browser report · 2 /u);
    expect(pageText.at(-1)).toContain('After the manual break');
    expect(pageText.at(-1)).not.toContain('Measured layout');
    expect(pageText.join(' ').match(/Measured layout/gu)).toHaveLength(1);
  }
});

test('keeps 1,000-block pagination reflow local to the changed block', async ({ page }) => {
  const result = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.incrementalProbe()
  ));
  const durations = [...result.incrementalDurations].sort((left: number, right: number) => left - right);
  const p95 = durations[Math.max(0, Math.ceil(durations.length * .95) - 1)];
  expect(result).toMatchObject({ initialReads: 1001, retainedBlocks: 999, blockCount: 1000 });
  expect(result.incrementalReads).toHaveLength(20);
  expect(Math.max(...result.incrementalReads)).toBeLessThanOrEqual(2);
  expect(p95).toBeLessThan(75);
});

test('bounds alternating edge reflow across 5,000 rendered page blocks', async ({ page }) => {
  const mutationIndexes = Array.from({ length: 20 }, (_, iteration) => (
    iteration % 2 === 0 ? iteration / 2 : 4_999 - Math.floor(iteration / 2)
  ));
  const result = await page.evaluate((indexes) => (
    (globalThis as any).fountainBrowserTest.pages.incrementalProbe({
      blockCount: 5_000,
      mutationIndexes: indexes,
    })
  ), mutationIndexes);
  const durations = [...result.incrementalDurations].sort((left: number, right: number) => left - right);
  const p95 = durations[Math.max(0, Math.ceil(durations.length * .95) - 1)];
  expect(result).toMatchObject({
    initialReads: 5_001,
    retainedBlocks: 4_980,
    blockCount: 5_000,
    mutationIndexes,
  });
  expect(result.incrementalReads).toHaveLength(20);
  expect(Math.max(...result.incrementalReads)).toBeLessThanOrEqual(2);
  expect(p95).toBeLessThan(250);
});

test('keeps 5,000 unchanged page blocks cached through leading insertion and removal', async ({ page }) => {
  const result = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.structuralProbe()
  ));
  const durations = [...result.insertionDurations, ...result.removalDurations]
    .sort((left: number, right: number) => left - right);
  const p95 = durations[Math.max(0, Math.ceil(durations.length * .95) - 1)];
  expect(result).toMatchObject({
    blockCount: 5_000,
    iterations: 6,
    initialReads: 5_001,
    insertedRetainedBlocks: 5_000,
    restoredRetainedBlocks: 5_000,
    insertedLastPath: '5000',
    insertedLastTextPath: '5000.0',
    insertedLastItem: 'block:5000:paragraph',
    insertedLastSourcePath: [5_000],
    restoredLastPath: '4999',
    restoredLastTextPath: '4999.0',
    warnings: 0,
  });
  expect(result.insertionReads).toEqual(Array(6).fill(2));
  expect(result.removalReads).toEqual(Array(6).fill(1));
  expect(p95).toBeLessThan(500);
});

test('edits, selects, and composes across guarded page shells in one contenteditable', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-pages');
  const editor = page.getByRole('textbox', { name: 'Editable page canvas editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(host.locator('.fountain-editable-pages__sheet')).toHaveCount(2);
  await expect(editor.locator(':scope > [data-fountain-path]')).toHaveCount(4);
  await expect(editor.locator(':scope > [data-fountain-editable-page="1"]')).toHaveCount(2);
  await expect(editor.locator(':scope > [data-fountain-editable-page="2"]')).toHaveCount(2);
  expect(await editor.evaluate((element) => (
    [...element.children].every((child) => child.hasAttribute('data-fountain-path'))
  ))).toBe(true);
  expect(await editor.locator(':scope > [data-fountain-path="2"]').evaluate((element) => (
    getComputedStyle(element).translate !== 'none'
  ))).toBe(true);

  const firstIdentity = await editor.locator(':scope > [data-fountain-path="0"]').evaluate((element) => {
    (element as HTMLElement).dataset.browserIdentity = 'retained';
    return element.getAttribute('data-browser-identity');
  });
  expect(firstIdentity).toBe('retained');
  const secondText = editor.locator('[data-fountain-text-path="2.0"]');
  await secondText.evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text) throw new Error('Expected editable second-page text.');
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await editor.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '漢字' }));
  });
  await expect(editor).toContainText('Second editable page漢字');
  await expect(editor.locator(':scope > [data-fountain-path="0"]')).toHaveAttribute('data-browser-identity', 'retained');
  await expect(editor.locator(':scope > [data-fountain-path="2"]')).toHaveAttribute('data-fountain-editable-page', '2');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(editor).not.toContainText('漢字');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(editor).toContainText('Second editable page漢字');

  await editor.evaluate((element) => {
    const start = element.querySelector('[data-fountain-text-path="0.0"]')?.firstChild;
    const end = element.querySelector('[data-fountain-text-path="2.0"]')?.firstChild;
    if (!start || !end) throw new Error('Expected text on both editable pages.');
    const range = document.createRange();
    range.setStart(start, 6);
    range.setEnd(end, 6);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ))).toMatchObject({ type: 'text', path: [0, 0], from: 6, endPath: [2, 0], to: 6 });
  expect(await editor.evaluate((element) => element.querySelectorAll('[data-fountain-text-path="0.0"]').length)).toBe(1);
  expect(await editor.evaluate((element) => element.querySelectorAll('[data-fountain-text-path="2.0"]').length)).toBe(1);

  const region = page.getByLabel('Editable pages browser contract');
  await region.evaluate((element) => { (element as HTMLElement).style.width = '360px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(host.locator('.fountain-editable-pages__sheet')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ))).toMatchObject({ type: 'text', path: [0, 0], from: 6, endPath: [2, 0], to: 6 });
  await region.evaluate((element) => { (element as HTMLElement).style.width = '900px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(host.locator('.fountain-editable-pages__sheet')).toHaveCount(2);
  await expect(editor.locator(':scope > [data-fountain-path="0"]')).toHaveAttribute('data-browser-identity', 'retained');
});

test('keeps one paragraph editable when its measured lines span page shells', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-split-pages');
  const editor = page.getByRole('textbox', { name: 'Split paragraph page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const pageCount = await host.locator('.fountain-editable-pages__sheet').count();
  expect(pageCount).toBeGreaterThan(1);
  await expect(editor.locator(':scope > [data-fountain-path]')).toHaveCount(1);
  await expect(editor.locator('[data-fountain-editable-page-break]')).toHaveCount(pageCount - 1);
  expect(await editor.locator('[data-fountain-editable-page-break]').evaluateAll((breaks) => breaks.every((element) => (
    element.getAttribute('aria-hidden') === 'true'
    && (element as HTMLElement).contentEditable === 'false'
    && element.getAttribute('data-fountain-widget') === 'editable-page-break'
  )))).toBe(true);
  const initial = await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      nodeCount: summary.document.content.length,
      nodeType: summary.document.content[0]?.type,
      pageIntents: summary.document.content.filter((node: any) => node.type === 'page_break').length,
      text: summary.document.content[0]?.content[0]?.text,
    };
  });
  expect(initial).toMatchObject({ nodeCount: 1, nodeType: 'paragraph', pageIntents: 0 });
  await expect(editor).toHaveText(initial.text);

  const alignment = await page.evaluate(() => {
    const breaks = [...document.querySelectorAll<HTMLElement>('[data-fountain-editable-page-break]')];
    const bodies = [...document.querySelectorAll<HTMLElement>('.fountain-editable-pages__body')];
    return breaks.map((element, index) => ({
      page: element.dataset.fountainEditablePageBreak,
      delta: element.getBoundingClientRect().bottom - (bodies[index + 1]?.getBoundingClientRect().top ?? 0),
    }));
  });
  alignment.forEach((entry, index) => {
    expect(entry.page).toBe(String(index + 2));
    expect(Math.abs(entry.delta)).toBeLessThan(3);
  });
  const textNodeCount = await editor.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let count = 0;
    while (walker.nextNode()) count += 1;
    return count;
  });
  expect(await page.evaluate(() => {
    for (let iteration = 0; iteration < 6; iteration += 1) {
      (globalThis as any).fountainBrowserTest.pages.editable.refresh();
    }
    const editor = document.querySelector<HTMLElement>('[aria-label="Split paragraph page editor"]');
    if (!editor) return -1;
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let count = 0;
    while (walker.nextNode()) count += 1;
    return count;
  })).toBe(textNodeCount);

  await editor.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    const nodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      nodes.push(current as Text);
      current = walker.nextNode();
    }
    const first = nodes[0];
    const last = nodes.at(-1);
    if (!first || !last) throw new Error('Expected split paragraph text nodes.');
    const range = document.createRange();
    range.setStart(first, 5);
    range.setEnd(last, Math.max(5, last.data.length - 5));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ))).toMatchObject({
    type: 'text', path: [0, 0], from: 5, endPath: [0, 0], to: initial.text.length - 5,
  });

  await editor.evaluate((element) => {
    const wrapper = element.querySelector<HTMLElement>('[data-fountain-text-path="0.0"]');
    const walker = wrapper && document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    let last: Text | null = null;
    let current = walker?.nextNode() ?? null;
    while (current) {
      last = current as Text;
      current = walker?.nextNode() ?? null;
    }
    if (!last) throw new Error('Expected a final paragraph text node.');
    const range = document.createRange();
    range.setStart(last, last.data.length);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '終' }));
  });
  await expect(editor).toContainText('終');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(editor).not.toContainText('終');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(editor).toContainText('終');

  const region = page.getByLabel('Editable pages browser contract');
  await region.evaluate((element) => { (element as HTMLElement).style.width = '360px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(editor.locator('[data-fountain-editable-page-break]')).toHaveCount(0);
  await region.evaluate((element) => { (element as HTMLElement).style.width = '900px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect.poll(async () => (
    await host.locator('.fountain-editable-pages__sheet').count()
      - await editor.locator('[data-fountain-editable-page-break]').count()
  )).toBe(1);
});

test('maps carets, ranges, and composition around injected paragraph page gaps', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-split-pages');
  const editor = page.getByRole('textbox', { name: 'Split paragraph page editor' });
  const gap = editor.locator('[data-fountain-editable-page-break]').first();
  await expect(gap).toBeAttached();
  const initialText = await page.evaluate(() => {
    const document = (globalThis as any).fountainBrowserTest.pages.editable.summary().document;
    return document.content[0]?.content?.map((node: any) => node.text ?? '').join('') ?? '';
  });
  const boundary = await gap.evaluate((element) => {
    const wrapper = element.closest<HTMLElement>('[data-fountain-text-path]');
    if (!wrapper) throw new Error('Expected the page gap inside a text-path wrapper.');
    const range = document.createRange();
    range.selectNodeContents(wrapper);
    range.setEndBefore(element);
    const fragment = range.cloneContents();
    fragment.querySelectorAll('[data-fountain-widget]').forEach((widget) => widget.remove());
    return {
      path: wrapper.dataset.fountainTextPath,
      offset: fragment.textContent?.length ?? 0,
    };
  });
  expect(boundary.path).toBe('0.0');
  expect(boundary.offset).toBeGreaterThan(1);
  expect(boundary.offset).toBeLessThan(initialText.length - 1);

  const placeAtGap = async (side: 'before' | 'after') => editor.evaluate((element, position) => {
    const pageGap = element.querySelector<HTMLElement>('[data-fountain-editable-page-break]');
    const parent = pageGap?.parentNode;
    if (!pageGap || !parent) throw new Error('Expected a mounted paragraph page gap.');
    const index = Array.prototype.indexOf.call(parent.childNodes, pageGap) as number;
    const range = document.createRange();
    range.setStart(parent, index + (position === 'after' ? 1 : 0));
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, side);
  const selection = () => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ));

  for (const side of ['before', 'after'] as const) {
    await placeAtGap(side);
    await expect.poll(selection).toMatchObject({
      type: 'text', path: [0, 0], from: boundary.offset, endPath: [0, 0], to: boundary.offset,
    });
  }

  await editor.evaluate((element) => {
    const pageGap = element.querySelector<HTMLElement>('[data-fountain-editable-page-break]');
    const wrapper = pageGap?.closest<HTMLElement>('[data-fountain-text-path]');
    if (!pageGap || !wrapper) throw new Error('Expected a page gap inside a text-path wrapper.');
    const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      if (current.textContent) textNodes.push(current as Text);
      current = walker.nextNode();
    }
    const before = textNodes.filter((node) => (
      Boolean(node.compareDocumentPosition(pageGap) & Node.DOCUMENT_POSITION_FOLLOWING)
    )).at(-1);
    const after = textNodes.find((node) => (
      Boolean(pageGap.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    ));
    if (!before || !after) throw new Error('Expected non-widget text on both sides of the page gap.');
    const range = document.createRange();
    range.setStart(before, Math.max(0, before.data.length - 1));
    range.setEnd(after, Math.min(1, after.data.length));
    const domSelection = document.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(selection).toMatchObject({
    type: 'text', path: [0, 0], from: boundary.offset - 1,
    endPath: [0, 0], to: boundary.offset + 1,
  });

  for (const [side, text] of [['before', '前'], ['after', '後']] as const) {
    await placeAtGap(side);
    await expect.poll(selection).toMatchObject({ from: boundary.offset, to: boundary.offset });
    await editor.evaluate((element, data) => {
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }));
    }, text);
    const expected = `${initialText.slice(0, boundary.offset)}${text}${initialText.slice(boundary.offset)}`;
    await expect(editor).toHaveText(expected);
    expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
    await expect(editor).toHaveText(initialText);
    await expect(gap).toBeAttached();
  }
  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().document.content
      .filter((node: any) => node.type === 'page_break').length
  ))).toBe(0);
});

test('keeps one canonical ordered list editable and numbered across page shells', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-list-pages');
  const editor = page.getByRole('textbox', { name: 'Split list page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const pageCount = await host.locator('.fountain-editable-pages__sheet').count();
  expect(pageCount).toBeGreaterThan(1);
  const list = editor.locator(':scope > ol[data-fountain-node="ordered_list"]');
  await expect(list).toHaveCount(1);
  await expect(list).toHaveAttribute('start', '4');
  await expect(list.locator(':scope > li[data-fountain-node="list_item"]')).toHaveCount(16);
  const breaks = list.locator(':scope > li[data-fountain-editable-list-break]');
  await expect(breaks).toHaveCount(pageCount - 1);
  expect(await breaks.evaluateAll((items) => items.map((element) => ({
    page: element.getAttribute('data-fountain-editable-list-break'),
    path: element.getAttribute('data-fountain-path'),
    role: element.getAttribute('role'),
  })))).toEqual(Array.from({ length: pageCount - 1 }, (_, index) => expect.objectContaining({
    page: String(index + 2), path: expect.stringMatching(/^0\.\d+$/), role: null,
  })));

  const alignment = await page.evaluate(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[data-fountain-editable-list-break]')];
    const bodies = [...document.querySelectorAll<HTMLElement>('.fountain-editable-pages__body')];
    return items.map((element) => {
      const pageNumber = Number(element.dataset.fountainEditableListBreak);
      return {
        page: pageNumber,
        delta: element.getBoundingClientRect().top - (bodies[pageNumber - 1]?.getBoundingClientRect().top ?? 0),
      };
    });
  });
  alignment.forEach((entry, index) => {
    expect(entry.page).toBe(index + 2);
    expect(Math.abs(entry.delta)).toBeLessThan(3);
  });

  const initial = await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      nodeCount: summary.document.content.length,
      type: summary.document.content[0]?.type,
      start: summary.document.content[0]?.attrs?.start,
      itemCount: summary.document.content[0]?.content.length,
      pageIntents: summary.document.content.filter((node: any) => node.type === 'page_break').length,
      text: summary.document.content[0]?.content.map((item: any) => item.content[0].content[0].text),
    };
  });
  expect(initial).toMatchObject({ nodeCount: 1, type: 'ordered_list', start: 4, itemCount: 16, pageIntents: 0 });
  expect(initial.text).toEqual(Array.from({ length: 16 }, (_, index) => (
    `Canonical list item ${index + 4} remains editable and correctly numbered.`
  )));

  const initialSpacing = await breaks.evaluateAll((items) => items.map((element) => (
    (element as HTMLElement).style.marginBlockStart
  )));
  expect(await page.evaluate(() => {
    for (let iteration = 0; iteration < 6; iteration += 1) {
      (globalThis as any).fountainBrowserTest.pages.editable.refresh();
    }
    return [...document.querySelectorAll<HTMLElement>('[data-fountain-editable-list-break]')]
      .map((element) => element.style.marginBlockStart);
  })).toEqual(initialSpacing);

  await editor.evaluate((element) => {
    const wrappers = [...element.querySelectorAll<HTMLElement>('[data-fountain-text-path]')];
    const first = wrappers[0]?.firstChild;
    const lastWrapper = wrappers.at(-1);
    const last = lastWrapper?.lastChild;
    if (!(first instanceof Text) || !(last instanceof Text)) throw new Error('Expected list text nodes.');
    const range = document.createRange();
    range.setStart(first, 5);
    range.setEnd(last, Math.max(5, last.data.length - 5));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ))).toMatchObject({
    type: 'text', path: [0, 0, 0, 0], from: 5, endPath: [0, 15, 0, 0],
    to: initial.text[15].length - 5,
  });

  await breaks.first().evaluate((element) => {
    const wrapper = element.querySelector<HTMLElement>('[data-fountain-text-path]');
    const text = wrapper?.firstChild;
    if (!(text instanceof Text)) throw new Error('Expected continuation item text.');
    const range = document.createRange();
    range.setStart(text, text.data.length);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    element.closest('[contenteditable="true"]')?.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    element.closest('[contenteditable="true"]')?.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '続' }));
  });
  await expect(editor).toContainText('続');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(editor).not.toContainText('続');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(editor).toContainText('続');
  await expect(list).toHaveAttribute('start', '4');

  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.moveContainerAfterParagraph()
  ))).toBe(true);
  await expect(editor.locator(':scope > [data-fountain-path="0"]')).toContainText('Paragraph moved before the paginated container.');
  await expect(list).toHaveAttribute('data-fountain-path', '1');
  await expect(list.locator(':scope > li[data-fountain-node="list_item"]')).toHaveCount(16);
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  expect(await list.locator('[data-fountain-editable-list-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      types: summary.document.content.map((node: any) => node.type),
      itemCount: summary.document.content[1]?.content.length,
      start: summary.document.content[1]?.attrs?.start,
    };
  })).toEqual({ types: ['paragraph', 'ordered_list'], itemCount: 16, start: 4 });

  const region = page.getByLabel('Editable pages browser contract');
  await region.evaluate((element) => { (element as HTMLElement).style.width = '360px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(editor.locator('[data-fountain-editable-list-break]')).toHaveCount(0);
  await region.evaluate((element) => { (element as HTMLElement).style.width = '900px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect.poll(async () => (
    await host.locator('.fountain-editable-pages__sheet').count()
      - await editor.locator('[data-fountain-editable-list-break]').count()
  )).toBe(2);
});

for (const intent of ['ordinary', 'off'] as const) test(`honours explicit table repetition independently of cell roles (${intent})`, async ({ page }, info) => {
  await page.goto(`/browser-tests.html?fixture=editable-table-pages&repeat=${intent}`);
  const editor = page.getByRole('textbox', { name: 'Split table page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const table = editor.locator(':scope > table[data-fountain-node="table"]');
  const row = table.locator('tr[data-fountain-node="table_row"]').first();
  const headers = host.locator('.fountain-editable-pages__shells [data-fountain-editable-table-header]');
  const sheets = host.locator('.fountain-editable-pages__sheet');
  expect(await sheets.count()).toBeGreaterThan(1);
  await expect(row).toHaveAttribute('data-fountain-repeat-header', String(intent === 'ordinary'));
  await expect(row.locator(intent === 'ordinary' ? 'th' : 'td')).toHaveCount(0);
  await expect.poll(async () => await headers.count() - (intent === 'ordinary' ? await sheets.count() - 1 : 0)).toBe(0);
  if (intent === 'ordinary') {
    await expect(headers.locator('th')).toHaveCount(0);
    expect(await headers.evaluateAll(items => items.every(item =>
      item.getAttribute('contenteditable') === 'false' && !item.querySelector('[data-fountain-path]')))).toBe(true);
  }
  await host.screenshot({ path: info.outputPath(`repeat-${intent}-before.png`) });
  await selectBlockEnd(row);
  await page.keyboard.type(' LIVE');
  await expect(row).toContainText('Status LIVE');
  if (intent === 'ordinary') await expect.poll(() => headers.allTextContents()).toEqual(Array(await sheets.count() - 1).fill('RecordStatus LIVE'));
  else await expect(headers).toHaveCount(0);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(row).not.toContainText('LIVE');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(row).toContainText('LIVE');
  await expect(row).toHaveAttribute('data-fountain-repeat-header', String(intent === 'ordinary'));
  await expect(table.locator('tr[data-fountain-node="table_row"]')).toHaveCount(13);
  await host.screenshot({ path: info.outputPath(`repeat-${intent}-edited.png`) });
});

test('keeps one canonical table editable with repeated headers across page shells', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-table-pages');
  const editor = page.getByRole('textbox', { name: 'Split table page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const pageCount = await host.locator('.fountain-editable-pages__sheet').count();
  expect(pageCount).toBeGreaterThan(1);
  const table = editor.locator(':scope > table[data-fountain-node="table"]');
  await expect(table).toHaveCount(1);
  await expect(table).toHaveAttribute('data-fountain-editable-table-split', 'true');
  const rows = table.locator('tr[data-fountain-node="table_row"]');
  await expect(rows).toHaveCount(13);
  const breaks = table.locator('tr[data-fountain-editable-table-break]');
  const headers = host.locator('.fountain-editable-pages__shells [data-fountain-editable-table-header]');
  await expect(breaks).toHaveCount(pageCount - 1);
  await expect(headers).toHaveCount(pageCount - 1);
  expect(await breaks.evaluateAll((items) => items.map((element) => ({
    page: element.getAttribute('data-fountain-editable-table-break'),
    widget: element.getAttribute('data-fountain-widget'),
    hidden: element.getAttribute('aria-hidden'),
    editable: (element as HTMLElement).contentEditable,
    path: element.getAttribute('data-fountain-path'),
  })))).toEqual(Array.from({ length: pageCount - 1 }, (_, index) => ({
    page: String(index + 2), widget: 'editable-table-break', hidden: 'true', editable: 'false', path: null,
  })));
  expect(await headers.evaluateAll((items) => items.map((element) => ({
    page: element.getAttribute('data-fountain-editable-table-header'),
    text: element.textContent,
    paths: element.querySelectorAll('[data-fountain-path]').length,
    editable: (element as HTMLElement).contentEditable,
  })))).toEqual(Array.from({ length: pageCount - 1 }, (_, index) => ({
    page: String(index + 2), text: 'RecordStatus', paths: 0, editable: 'false',
  })));

  const alignment = await page.evaluate(() => {
    const pageBreaks = [...document.querySelectorAll<HTMLTableRowElement>('[data-fountain-editable-table-break]')];
    const bodies = [...document.querySelectorAll<HTMLElement>('.fountain-editable-pages__body')];
    return pageBreaks.map((spacer) => {
      const pageNumber = Number(spacer.dataset.fountainEditableTableBreak);
      const row = spacer.nextElementSibling as HTMLElement | null;
      const header = document.querySelector<HTMLElement>(`[data-fountain-editable-table-header="${pageNumber}"]`);
      return {
        page: pageNumber,
        headerStart: (header?.getBoundingClientRect().top ?? 0) - (bodies[pageNumber - 1]?.getBoundingClientRect().top ?? 0),
        rowAfterHeader: (row?.getBoundingClientRect().top ?? 0) - (header?.getBoundingClientRect().bottom ?? 0),
      };
    });
  });
  alignment.forEach((entry, index) => {
    expect(entry.page).toBe(index + 2);
    expect(Math.abs(entry.headerStart)).toBeLessThan(3);
    expect(Math.abs(entry.rowAfterHeader)).toBeLessThan(5);
  });

  const initial = await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      nodeCount: summary.document.content.length,
      type: summary.document.content[0]?.type,
      rowCount: summary.document.content[0]?.content.length,
      header: summary.document.content[0]?.content[0]?.content.map((cell: any) => cell.content[0].content[0].text),
      pageIntents: summary.document.content.filter((node: any) => node.type === 'page_break').length,
    };
  });
  expect(initial).toEqual({ nodeCount: 1, type: 'table', rowCount: 13, header: ['Record', 'Status'], pageIntents: 0 });

  const initialSpacing = await breaks.locator(':scope > td').evaluateAll((cells) => cells.map((cell) => (
    (cell as HTMLElement).style.getPropertyValue('--fountain-editable-table-break-size')
  )));
  expect(await page.evaluate(() => {
    for (let iteration = 0; iteration < 6; iteration += 1) {
      (globalThis as any).fountainBrowserTest.pages.editable.refresh();
    }
    return [...document.querySelectorAll<HTMLElement>('[data-fountain-editable-table-break] > td')]
      .map((cell) => cell.style.getPropertyValue('--fountain-editable-table-break-size'));
  })).toEqual(initialSpacing);

  await selectBlockEnd(rows.first());
  await page.keyboard.type(' LIVE');
  await expect.poll(() => headers.allTextContents()).toEqual(Array(pageCount - 1).fill('RecordStatus LIVE'));
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect.poll(() => headers.allTextContents()).toEqual(Array(pageCount - 1).fill('RecordStatus'));
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect.poll(() => headers.allTextContents()).toEqual(Array(pageCount - 1).fill('RecordStatus LIVE'));

  await editor.evaluate((element) => {
    const first = element.querySelector<HTMLElement>('[data-fountain-text-path="0.1.0.0.0"]')?.firstChild;
    const last = element.querySelector<HTMLElement>('[data-fountain-text-path="0.12.1.0.0"]')?.lastChild;
    if (!(first instanceof Text) || !(last instanceof Text)) throw new Error('Expected canonical table text nodes.');
    const range = document.createRange();
    range.setStart(first, 4);
    range.setEnd(last, last.data.length - 2);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ))).toMatchObject({
    type: 'text', path: [0, 1, 0, 0, 0], from: 4, endPath: [0, 12, 1, 0, 0], to: 'Editable value 12'.length - 2,
  });

  await selectBlockEnd(table.locator('[data-fountain-editable-table-break] + tr').first());
  await editor.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '表' }));
  });
  await expect(editor).toContainText('表');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(editor).not.toContainText('表');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(editor).toContainText('表');
  await expect(rows).toHaveCount(13);

  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.moveContainerAfterParagraph()
  ))).toBe(true);
  await expect(editor.locator(':scope > [data-fountain-path="0"]')).toContainText('Paragraph moved before the paginated container.');
  await expect(table).toHaveAttribute('data-fountain-path', '1');
  await expect(table.locator('tr[data-fountain-node="table_row"]')).toHaveCount(13);
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  expect(await table.locator('[data-fountain-editable-table-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      types: summary.document.content.map((node: any) => node.type),
      rowCount: summary.document.content[1]?.content.length,
      pageIntents: summary.document.content.filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({ types: ['paragraph', 'table'], rowCount: 13, pageIntents: 0 });

  const region = page.getByLabel('Editable pages browser contract');
  await region.evaluate((element) => { (element as HTMLElement).style.width = '360px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(editor.locator('[data-fountain-editable-table-break]')).toHaveCount(0);
  await expect(host.locator('[data-fountain-editable-table-header]')).toHaveCount(0);
  await expect(table).not.toHaveAttribute('data-fountain-editable-table-split', 'true');
  await region.evaluate((element) => { (element as HTMLElement).style.width = '900px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect.poll(async () => (
    await host.locator('.fountain-editable-pages__sheet').count()
      - await editor.locator('[data-fountain-editable-table-break]').count()
  )).toBe(1);
  await expect.poll(async () => (
    await host.locator('.fountain-editable-pages__sheet').count()
      - await host.locator('[data-fountain-editable-table-header]').count()
  )).toBe(1);
});

test('keeps merged header and body rowspans intact across editable table pages', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-complex-table-pages');
  const editor = page.getByRole('textbox', { name: 'Complex table page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const table = editor.locator(':scope > table[data-fountain-node="table"]');
  const rows = table.locator('tr[data-fountain-node="table_row"]');
  const breaks = table.locator('tr[data-fountain-editable-table-break]');
  const repeatedHeaders = host.locator('.fountain-editable-pages__shells [data-fountain-editable-table-header]');
  await expect(table).toHaveCount(1);
  await expect(rows).toHaveCount(10);
  expect(await breaks.count()).toBeGreaterThan(0);
  await expect(repeatedHeaders).toHaveCount(await breaks.count());

  expect(await page.evaluate(() => {
    const result = (globalThis as any).fountainBrowserTest.pages.editable.refresh();
    return result.snapshot.measurement.fragmentSources
      .filter((source: any) => source.kind === 'table-row-group')
      .map((source: any) => source.partPaths);
  })).toEqual([
    [[0, 0], [0, 1]],
    [[0, 2], [0, 3]],
    [[0, 4], [0, 5]],
    [[0, 6], [0, 7]],
    [[0, 8], [0, 9]],
  ]);

  const continuationStarts = await breaks.evaluateAll((items) => items.map((item) => (
    (item.nextElementSibling as HTMLElement | null)?.dataset.fountainPath
  )));
  expect(continuationStarts.length).toBeGreaterThan(0);
  expect(continuationStarts.every((path) => ['0.2', '0.4', '0.6', '0.8'].includes(path ?? ''))).toBe(true);
  expect(new Set(continuationStarts).size).toBe(continuationStarts.length);

  const headerContracts = await repeatedHeaders.evaluateAll((headers) => headers.map((header) => {
    const cells = [...header.querySelectorAll<HTMLTableCellElement>('th')];
    const report = cells.find((cell) => cell.textContent?.includes('Merged report'));
    const owner = cells.find((cell) => cell.textContent?.includes('Owner'));
    return {
      rows: header.querySelectorAll('tr').length,
      reportColspan: report?.colSpan,
      ownerRowspan: owner?.rowSpan,
      paths: header.querySelectorAll('[data-fountain-path]').length,
      editable: (header as HTMLElement).contentEditable,
      hidden: header.closest('[aria-hidden="true"]') !== null,
    };
  }));
  expect(headerContracts.every((contract) => (
    contract.rows === 2
      && contract.reportColspan === 2
      && contract.ownerRowspan === 2
      && contract.paths === 0
      && contract.editable === 'false'
      && contract.hidden
  ))).toBe(true);

  await selectBlockEnd(table.locator('[data-fountain-editable-table-break] + tr').first());
  await page.keyboard.type(' MERGED');
  await expect(table).toContainText('MERGED');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(table).not.toContainText('MERGED');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(table).toContainText('MERGED');
  await expect(rows).toHaveCount(10);
});

test('reports an oversized table row without clipping or splitting its editable model', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-oversized-table-pages');
  const editor = page.getByRole('textbox', { name: 'Oversized table page editor' });
  const host = page.getByLabel('Editable pages browser contract').locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const table = editor.locator(':scope > table[data-fountain-node="table"]');
  const rows = table.locator('tr[data-fountain-node="table_row"]');
  await expect(table).toHaveCount(1);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator('[data-fountain-node="paragraph"]')).toHaveCount(16);
  expect(await host.locator('[data-fountain-editable-page-overflow="true"]').count()).toBeGreaterThan(0);
  expect(await table.locator('[data-fountain-editable-table-break]').count()).toBeGreaterThan(0);
  const geometry = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('[aria-label="Oversized table page editor"] tr[data-fountain-path="0.1"]');
    const body = document.querySelector<HTMLElement>('.fountain-editable-pages__body');
    return { rowHeight: row?.getBoundingClientRect().height ?? 0, bodyHeight: body?.getBoundingClientRect().height ?? 0 };
  });
  expect(geometry.rowHeight).toBeGreaterThan(geometry.bodyHeight);

  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      issues: summary.issues,
      nodeCount: summary.document.content.length,
      type: summary.document.content[0]?.type,
      rowCount: summary.document.content[0]?.content.length,
      paragraphCount: summary.document.content[0]?.content[1]?.content[0]?.content.length,
      pageIntents: summary.document.content.filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({ issues: [], nodeCount: 1, type: 'table', rowCount: 2, paragraphCount: 16, pageIntents: 0 });

  await selectBlockEnd(rows.nth(1));
  await page.keyboard.type(' OVERSIZED ROW EDIT');
  await expect(rows.nth(1)).toContainText('OVERSIZED ROW EDIT');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(rows.nth(1)).not.toContainText('OVERSIZED ROW EDIT');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(rows.nth(1)).toContainText('OVERSIZED ROW EDIT');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(rows).toHaveCount(2);
});

test('keeps canonical page furniture and footnotes editable while projecting every page copy', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-page-intent');
  const editor = page.getByRole('textbox', { name: 'Page furniture and footnote editor' });
  const region = page.getByLabel('Editable pages browser contract');
  const host = region.locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const pageCount = await host.locator('.fountain-editable-pages__sheet').count();
  expect(pageCount).toBeGreaterThan(1);

  const header = editor.locator(':scope > [data-fountain-node="page_header"]');
  const footer = editor.locator(':scope > [data-fountain-node="page_footer"]');
  const definition = editor.locator(':scope > [data-fountain-node="footnote_definition"]');
  await expect(header).toHaveAttribute('data-fountain-editable-page-intent', 'header');
  await expect(footer).toHaveAttribute('data-fountain-editable-page-intent', 'footer');
  await expect(definition).toHaveAttribute('data-fountain-editable-page-intent', 'footnote');
  await expect(header).toHaveCount(1);
  await expect(footer).toHaveCount(1);
  await expect(definition).toHaveCount(1);

  const projectedHeaders = host.locator('[data-fountain-editable-page-template^="header:default"]');
  const projectedFooters = host.locator('[data-fountain-editable-page-template^="footer:default"]');
  const projectedFootnotes = host.locator('[data-fountain-editable-page-footnote="intent-note"]');
  await expect(projectedHeaders).toHaveCount(pageCount);
  await expect(projectedFooters).toHaveCount(pageCount);
  await expect(projectedFootnotes).toHaveCount(1);
  expect(await projectedHeaders.allTextContents()).toEqual(
    Array.from({ length: pageCount }, (_, index) => `Canonical report · ${index + 1}`),
  );
  expect(await projectedFooters.allTextContents()).toEqual(Array(pageCount).fill(`Total pages · ${pageCount}`));
  expect(await host.locator(
    '.fountain-editable-pages__shells [data-fountain-path], '
    + '.fountain-editable-pages__shells [data-fountain-text-path], '
    + '.fountain-editable-pages__shells [id], '
    + '.fountain-editable-pages__shells [contenteditable="true"]',
  ).count()).toBe(0);

  const alignment = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('[data-fountain-editable-page-intent="header"]');
    const footer = document.querySelector<HTMLElement>('[data-fountain-editable-page-intent="footer"]');
    const sheets = [...document.querySelectorAll<HTMLElement>('.fountain-editable-pages__sheet')];
    return {
      headerGap: (sheets[0]?.getBoundingClientRect().top ?? 0) - (header?.getBoundingClientRect().bottom ?? 0),
      footerGap: (footer?.getBoundingClientRect().top ?? 0) - (sheets.at(-1)?.getBoundingClientRect().bottom ?? 0),
    };
  });
  expect(alignment.headerGap).toBeGreaterThanOrEqual(20);
  expect(alignment.footerGap).toBeGreaterThanOrEqual(20);

  await selectBlockEnd(header);
  await page.keyboard.type(' LIVE');
  await expect.poll(() => projectedHeaders.allTextContents()).toEqual(
    Array.from({ length: pageCount }, (_, index) => `Canonical report ·  LIVE${index + 1}`),
  );
  await selectBlockEnd(footer);
  await page.keyboard.type(' VERIFIED');
  await expect.poll(() => projectedFooters.allTextContents()).toEqual(
    Array(pageCount).fill(`Total pages ·  VERIFIED${pageCount}`),
  );
  await selectBlockEnd(definition);
  await page.keyboard.type(' UPDATED');
  await expect.poll(() => projectedFootnotes.allTextContents()).toEqual([
    'Canonical editable footnote evidence. UPDATED',
  ]);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.editable.summary();
    return {
      mode: summary.mode,
      headerCount: summary.document.content.filter((node: any) => node.type === 'page_header').length,
      footerCount: summary.document.content.filter((node: any) => node.type === 'page_footer').length,
      definitionCount: summary.document.content.filter((node: any) => node.type === 'footnote_definition').length,
      automaticBreaks: summary.document.content.filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({ mode: 'paged', headerCount: 1, footerCount: 1, definitionCount: 1, automaticBreaks: 0 });

  await region.evaluate((element) => { (element as HTMLElement).style.width = '360px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(host.locator('[data-fountain-editable-page-template], [data-fountain-editable-page-footnote]')).toHaveCount(0);
  await expect(editor.locator('[data-fountain-editable-page-intent]')).toHaveCount(0);
  await region.evaluate((element) => { (element as HTMLElement).style.width = '900px'; });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(host.locator('[data-fountain-editable-page-template^="header:default"]')).toHaveCount(pageCount);
  await expect(host.locator('[data-fountain-editable-page-template^="footer:default"]')).toHaveCount(pageCount);
  await expect(host.locator('[data-fountain-editable-page-footnote="intent-note"]')).toHaveCount(1);
});

test('keeps code, media, disclosures, and custom atoms canonical across editable pages', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-atomic-pages');
  const editor = page.getByRole('textbox', { name: 'Atomic and structural page editor' });
  const region = page.getByLabel('Editable pages browser contract');
  const host = region.locator('.fountain-editable-pages');
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().errors
  ))).toEqual([]);

  const image = editor.locator(':scope > [data-fountain-node="image_super"]');
  const audio = editor.locator(':scope > [data-fountain-node="audio"]');
  const details = editor.locator(':scope > [data-fountain-node="details"]');
  const code = editor.locator(':scope > [data-fountain-node="code_block"]');
  const counter = editor.locator(':scope > [data-fountain-node="browser_counter"]');
  await expect(image).toHaveCount(1);
  await expect(audio).toHaveCount(1);
  await expect(details).toHaveCount(1);
  await expect(code).toHaveCount(1);
  await expect(counter).toHaveCount(1);
  await expect(image).toHaveAttribute('data-fountain-editable-page', /\d+/);
  await expect(audio).toHaveAttribute('data-fountain-editable-page', /\d+/);
  await expect(details).toHaveAttribute('data-fountain-editable-page', /\d+/);
  await expect(code).toHaveAttribute('data-fountain-editable-page', /\d+/);
  await expect(counter).toHaveAttribute('data-fountain-editable-page', /\d+/);
  await expect(host.locator(
    '.fountain-editable-pages__shells .fountain-image, '
    + '.fountain-editable-pages__shells .fountain-media, '
    + '.fountain-editable-pages__shells .fountain-details, '
    + '.fountain-editable-pages__shells [data-browser-counter], '
    + '.fountain-editable-pages__shells [data-fountain-node="code_block"]',
  )).toHaveCount(0);

  const contract = await page.evaluate(() => {
    const editable = (globalThis as any).fountainBrowserTest.pages.editable;
    const result = editable.refresh();
    return {
      mode: result.mode,
      issues: result.issues,
      warnings: result.snapshot.layout.warnings.map((warning: any) => ({
        code: warning.code,
        itemId: warning.itemId,
      })),
      sources: result.snapshot.measurement.fragmentSources.map((source: any) => ({
        kind: source.kind,
        path: source.sourcePath,
      })),
    };
  });
  expect(contract.mode).toBe('paged');
  expect(contract.issues).toEqual([]);
  expect(contract.sources.filter((source: any) => [1, 2, 3, 4, 5].includes(source.path[0])))
    .toEqual([
      { kind: 'whole', path: [1] },
      { kind: 'whole', path: [2] },
      { kind: 'whole', path: [3] },
      { kind: 'whole', path: [4] },
      { kind: 'whole', path: [5] },
    ]);
  expect(contract.warnings).toEqual(expect.arrayContaining([
    { code: 'oversized-item', itemId: 'block:4:code_block' },
    { code: 'oversized-item', itemId: 'block:5:browser_counter' },
  ]));
  expect(contract.warnings.every((warning: any) => (
    warning.code === 'oversized-item'
      && ['block:1:image_super', 'block:2:audio', 'block:4:code_block', 'block:5:browser_counter'].includes(warning.itemId)
  ))).toBe(true);

  const oversizedNodeNames: string[] = contract.warnings
    .map((warning: any) => String(warning.itemId).split(':').at(-1) ?? '');
  const overflow = await page.evaluate((nodeNames: string[]) => {
    const editor = document.querySelector<HTMLElement>('[aria-label="Atomic and structural page editor"]');
    const atom = editor?.querySelector<HTMLElement>(':scope > [data-fountain-node="browser_counter"]');
    const body = document.querySelector<HTMLElement>('.fountain-editable-pages__body');
    const marked = nodeNames.map((nodeName: string) => {
      const node = editor?.querySelector<HTMLElement>(`:scope > [data-fountain-node="${nodeName}"]`);
      const pageNumber = node?.dataset.fountainEditablePage;
      const sheet = pageNumber
        ? document.querySelector<HTMLElement>(`.fountain-editable-pages__sheet[data-fountain-editable-page="${pageNumber}"]`)
        : null;
      const style = node ? getComputedStyle(node) : null;
      const measuredHeight = (node?.getBoundingClientRect().height ?? 0)
        + Number.parseFloat(style?.marginBlockStart || '0') + Number.parseFloat(style?.marginBlockEnd || '0');
      return { nodeName, pageNumber, measuredHeight, marked: sheet?.dataset.fountainEditablePageOverflow };
    });
    return {
      atomHeight: atom?.getBoundingClientRect().height ?? 0,
      bodyHeight: body?.getBoundingClientRect().height ?? 0,
      marked,
    };
  }, oversizedNodeNames);
  expect(overflow.atomHeight).toBeGreaterThan(overflow.bodyHeight);
  expect(overflow.marked.map((entry: { nodeName: string }) => entry.nodeName)).toEqual(oversizedNodeNames);
  expect(overflow.marked.every((entry: { measuredHeight: number }) => entry.measuredHeight > overflow.bodyHeight)).toBe(true);
  expect(overflow.marked.every((entry: { pageNumber?: string; marked?: string }) => (
    /^\d+$/u.test(entry.pageNumber ?? '') && entry.marked === 'true'
  ))).toBe(true);

  const customPreview = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.previewCustomContinuation()
  ));
  expect(customPreview).toMatchObject({ mounted: true, sourceUnchanged: true });
  expect(customPreview.pages).toBeGreaterThan(1);
  expect(customPreview.sources).toMatchObject([
    { kind: 'custom', fragmentIndex: 0 },
    { kind: 'custom', fragmentIndex: 1 },
    { kind: 'custom', fragmentIndex: 2 },
  ]);
  expect(customPreview.warnings.some((warning: any) => warning.itemId === 'block:5:browser_counter')).toBe(false);
  const projectedBands = page.locator('[data-browser-counter-print-band]');
  await expect(projectedBands).toHaveCount(3);
  await expect(projectedBands).toHaveText([
    'Counter print band 1',
    'Counter print band 2',
    'Counter print band 3',
  ]);
  await expect(editor.locator(':scope > [data-browser-counter]')).toHaveCount(1);
  await expect(editor.locator('[data-browser-counter-print-projection]')).toHaveCount(0);

  await counter.click();
  await expect(counter).toHaveText('Count 1');
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open', '');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().document.content[3].attrs.open
  ))).toBe(true);
  await selectBlockEnd(code);
  await page.keyboard.type(' // verified');
  await expect(code).toContainText('// verified');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(code).not.toContainText('// verified');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.redo())).toBe(true);
  await expect(code).toContainText('// verified');
});

test('keeps tracked review and Yjs live between list items split across pages', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=split-list-page-integrations');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  const review = page.getByRole('textbox', { name: 'Tracked changes contract editor' });
  for (const editor of [left, right, review]) {
    await expect(editor.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
    await expect(editor.locator(':scope > ol[data-fountain-node="ordered_list"]')).toHaveCount(1);
    await expect(editor.locator(':scope > ol')).toHaveAttribute('start', '4');
    expect(await editor.locator('[data-fountain-editable-list-break]').count()).toBeGreaterThan(0);
  }

  await selectBlockEnd(left.locator('[data-fountain-editable-list-break]').first());
  await page.keyboard.type(' LEFT LIST REVIEW');
  await expect(right).toContainText('LEFT LIST REVIEW');
  await expect.poll(() => right.locator('[data-fountain-editable-list-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      leftAuthor: summary.left.suggestions[0]?.user.id,
      rightAuthor: summary.right.suggestions[0]?.user.id,
      converged: JSON.stringify(summary.left.document) === JSON.stringify(summary.right.document),
      nodeCounts: [summary.left.document.content.length, summary.right.document.content.length],
      itemCounts: [summary.left.document.content[0]?.content.length, summary.right.document.content[0]?.content.length],
      listStarts: [summary.left.document.content[0]?.attrs?.start, summary.right.document.content[0]?.attrs?.start],
      pageIntents: [...summary.left.document.content, ...summary.right.document.content]
        .filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({
    leftAuthor: 'browser-left',
    rightAuthor: 'browser-left',
    converged: true,
    nodeCounts: [1, 1],
    itemCounts: [16, 16],
    listStarts: [4, 4],
    pageIntents: 0,
  });

  await selectBlockEnd(review.locator('[data-fountain-editable-list-break]').first());
  await page.keyboard.type(' LOCAL LIST DECISION');
  await expect(review.locator('ins')).toContainText('LOCAL LIST DECISION');
  const suggestionId = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.integrations.summary().review.suggestions[0].id
  ));
  expect(await page.evaluate((id) => (
    (globalThis as any).fountainBrowserTest.tracked.accept(id)
  ), suggestionId)).toBe(true);
  await expect(review).toContainText('LOCAL LIST DECISION');
  await expect(review.locator('ins, del')).toHaveCount(0);
  await expect.poll(() => review.locator('[data-fountain-editable-list-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      modes: [summary.left.mode, summary.right.mode, summary.review.mode],
      leftItems: summary.left.document.content[0]?.content.length,
      reviewItems: summary.review.document.content[0]?.content.length,
      reviewSuggestions: summary.review.suggestions.length,
    };
  })).toEqual({
    modes: ['paged', 'paged', 'paged'],
    leftItems: 16,
    reviewItems: 16,
    reviewSuggestions: 0,
  });
});

test('keeps tracked review and Yjs live between table rows split across pages', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=split-table-page-integrations');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  const review = page.getByRole('textbox', { name: 'Tracked changes contract editor' });
  for (const editor of [left, right, review]) {
    const host = editor.locator('..');
    await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
    await expect(editor.locator(':scope > table[data-fountain-node="table"]')).toHaveCount(1);
    await expect(editor.locator('tr[data-fountain-node="table_row"]')).toHaveCount(13);
    expect(await editor.locator('[data-fountain-editable-table-break]').count()).toBeGreaterThan(0);
    expect(await host.locator('[data-fountain-editable-table-header]').count()).toBeGreaterThan(0);
  }

  await selectBlockEnd(left.locator('[data-fountain-editable-table-break] + tr').first());
  await page.keyboard.type(' LEFT TABLE REVIEW');
  await expect(right).toContainText('LEFT TABLE REVIEW');
  await expect.poll(() => right.locator('[data-fountain-editable-table-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      leftAuthor: summary.left.suggestions[0]?.user.id,
      rightAuthor: summary.right.suggestions[0]?.user.id,
      converged: JSON.stringify(summary.left.document) === JSON.stringify(summary.right.document),
      nodeCounts: [summary.left.document.content.length, summary.right.document.content.length],
      rowCounts: [summary.left.document.content[0]?.content.length, summary.right.document.content[0]?.content.length],
      types: [summary.left.document.content[0]?.type, summary.right.document.content[0]?.type],
      pageIntents: [...summary.left.document.content, ...summary.right.document.content]
        .filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({
    leftAuthor: 'browser-left',
    rightAuthor: 'browser-left',
    converged: true,
    nodeCounts: [1, 1],
    rowCounts: [13, 13],
    types: ['table', 'table'],
    pageIntents: 0,
  });

  await selectBlockEnd(review.locator('[data-fountain-editable-table-break] + tr').first());
  await page.keyboard.type(' LOCAL TABLE DECISION');
  await expect(review.locator('ins')).toContainText('LOCAL TABLE DECISION');
  const suggestionId = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.integrations.summary().review.suggestions[0].id
  ));
  expect(await page.evaluate((id) => (
    (globalThis as any).fountainBrowserTest.tracked.accept(id)
  ), suggestionId)).toBe(true);
  await expect(review).toContainText('LOCAL TABLE DECISION');
  await expect(review.locator('ins, del')).toHaveCount(0);
  await expect.poll(() => review.locator('[data-fountain-editable-table-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      modes: [summary.left.mode, summary.right.mode, summary.review.mode],
      leftRows: summary.left.document.content[0]?.content.length,
      reviewRows: summary.review.document.content[0]?.content.length,
      reviewSuggestions: summary.review.suggestions.length,
    };
  })).toEqual({
    modes: ['paged', 'paged', 'paged'],
    leftRows: 13,
    reviewRows: 13,
    reviewSuggestions: 0,
  });
});

for (const continuation of [
  {
    label: 'list', fixture: 'split-list-page-integrations',
    breakSelector: '[data-fountain-editable-list-break]', expectedText: 'Before Canonical list item 9',
  },
  {
    label: 'table', fixture: 'split-table-page-integrations',
    breakSelector: '[data-fountain-editable-table-break]', expectedText: 'Before Canonical row 3',
  },
] as const) test(`keeps comments attached and synchronized inside a continued ${continuation.label}`, async ({ page }) => {
  await page.goto(`/browser-tests.html?fixture=${continuation.fixture}`);
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  for (const editor of [left, right]) {
    await expect(editor.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
    await expect.poll(() => editor.locator(continuation.breakSelector).count()).toBeGreaterThan(0);
  }

  const threadId = await page.evaluate(async () => (
    await (globalThis as any).fountainBrowserTest.pages.integrations.createComment()
  ).id);
  await expect(left.locator(`[data-fountain-comment-thread="${threadId}"]`).first()).toBeVisible();
  await expect(right.locator(`[data-fountain-comment-thread="${threadId}"]`).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return [summary.left.comments.length, summary.right.comments.length];
  })).toEqual([1, 1]);
  const initialAnchors = await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return [summary.left.comments[0].anchor, summary.right.comments[0].anchor];
  });
  expect(initialAnchors[0]).toMatchObject({ status: 'attached', quote: 'Canonical' });
  expect(initialAnchors[1]).toEqual(initialAnchors[0]);

  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.integrations.insertBeforeComment()
  ))).toBe(true);
  await expect(right).toContainText(continuation.expectedText);
  await expect.poll(() => page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return [summary.left.comments[0]?.anchor, summary.right.comments[0]?.anchor];
  })).toEqual([
    expect.objectContaining({
      status: 'attached',
      from: initialAnchors[0].from + 7,
      to: initialAnchors[0].to + 7,
      quote: 'Canonical',
    }),
    expect.objectContaining({
      status: 'attached',
      from: initialAnchors[0].from + 7,
      to: initialAnchors[0].to + 7,
      quote: 'Canonical',
    }),
  ]);
  await expect(left.locator(`[data-fountain-comment-thread="${threadId}"]`).first()).toBeVisible();
  await expect(right.locator(`[data-fountain-comment-thread="${threadId}"]`).first()).toBeVisible();
  for (const editor of [left, right]) {
    await expect(editor.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
    await expect.poll(() => editor.locator(continuation.breakSelector).count()).toBeGreaterThan(0);
  }
});

test('keeps tracked review and Yjs live inside a paragraph split across pages', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=split-page-integrations');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  const review = page.getByRole('textbox', { name: 'Tracked changes contract editor' });
  for (const editor of [left, right, review]) {
    await expect(editor.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
    await expect(editor.locator(':scope > [data-fountain-path]')).toHaveCount(1);
    expect(await editor.locator('[data-fountain-editable-page-break]').count()).toBeGreaterThan(0);
  }

  await selectBlockEnd(left.locator(':scope > [data-fountain-path="0"]'));
  await page.keyboard.type(' LEFT SPLIT REVIEW');
  await expect(right).toContainText('LEFT SPLIT REVIEW');
  await expect.poll(() => right.locator('[data-fountain-editable-page-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      leftAuthor: summary.left.suggestions[0]?.user.id,
      rightAuthor: summary.right.suggestions[0]?.user.id,
      converged: JSON.stringify(summary.left.document) === JSON.stringify(summary.right.document),
      nodeCounts: [summary.left.document.content.length, summary.right.document.content.length],
      pageIntents: [...summary.left.document.content, ...summary.right.document.content]
        .filter((node: any) => node.type === 'page_break').length,
    };
  })).toEqual({
    leftAuthor: 'browser-left',
    rightAuthor: 'browser-left',
    converged: true,
    nodeCounts: [1, 1],
    pageIntents: 0,
  });

  await selectBlockEnd(review.locator(':scope > [data-fountain-path="0"]'));
  await page.keyboard.type(' LOCAL SPLIT DECISION');
  await expect(review.locator('ins')).toContainText('LOCAL SPLIT DECISION');
  const suggestionId = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.integrations.summary().review.suggestions[0].id
  ));
  expect(await page.evaluate((id) => (
    (globalThis as any).fountainBrowserTest.tracked.accept(id)
  ), suggestionId)).toBe(true);
  await expect(review).toContainText('LOCAL SPLIT DECISION');
  await expect(review.locator('ins, del')).toHaveCount(0);
  await expect.poll(() => review.locator('[data-fountain-editable-page-break]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      modes: [summary.left.mode, summary.right.mode, summary.review.mode],
      leftNodes: summary.left.document.content.length,
      reviewNodes: summary.review.document.content.length,
      reviewSuggestions: summary.review.suggestions.length,
    };
  })).toEqual({
    modes: ['paged', 'paged', 'paged'],
    leftNodes: 1,
    reviewNodes: 1,
    reviewSuggestions: 0,
  });
});

test('keeps tracked review and Yjs collaboration live across automatic page boundaries', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=page-integrations');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  const review = page.getByRole('textbox', { name: 'Tracked changes contract editor' });

  await expect(left.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(right.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect(review.locator('..')).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  const initial = await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      leftPages: summary.left.pages,
      rightPages: summary.right.pages,
      reviewPages: summary.review.pages,
      hasManualBreak: [summary.left, summary.right, summary.review].some((entry: any) => (
        entry.document.content.some((node: any) => node.type === 'page_break')
      )),
    };
  });
  expect(initial.hasManualBreak).toBe(false);
  expect(initial.leftPages).toBeGreaterThan(1);
  expect(initial.rightPages).toBe(initial.leftPages);
  expect(initial.reviewPages).toBe(initial.leftPages);

  const leftSecondPage = left.locator(':scope > [data-fountain-editable-page="2"]').first();
  await selectBlockEnd(leftSecondPage);
  await page.keyboard.type(' LEFT REVIEW');
  await expect(right).toContainText('LEFT REVIEW');
  await expect(right.locator(':scope > [data-fountain-editable-page="2"]')).toContainText('LEFT REVIEW');
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      leftAuthor: summary.left.suggestions[0]?.user.id,
      rightAuthor: summary.right.suggestions[0]?.user.id,
      converged: JSON.stringify(summary.left.document) === JSON.stringify(summary.right.document),
    };
  })).toEqual({ leftAuthor: 'browser-left', rightAuthor: 'browser-left', converged: true });

  const rightFirstPage = right.locator(':scope > [data-fountain-editable-page="1"]').first();
  await selectBlockEnd(rightFirstPage);
  await page.keyboard.type(' RIGHT REVIEW');
  await expect(left).toContainText('RIGHT REVIEW');
  expect(await page.evaluate(() => {
    const suggestions = (globalThis as any).fountainBrowserTest.pages.integrations.summary().left.suggestions;
    return suggestions.map((suggestion: any) => suggestion.user.id).sort();
  })).toEqual(['browser-left', 'browser-right']);

  const reviewSecondPage = review.locator(':scope > [data-fountain-editable-page="2"]').first();
  await selectBlockEnd(reviewSecondPage);
  await page.keyboard.type(' LOCAL DECISION');
  await expect(reviewSecondPage.locator('ins')).toContainText('LOCAL DECISION');
  const reviewSuggestionId = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.integrations.summary().review.suggestions[0].id
  ));
  expect(await page.evaluate((id) => (globalThis as any).fountainBrowserTest.tracked.accept(id), reviewSuggestionId)).toBe(true);
  await expect(review).toContainText('LOCAL DECISION');
  await expect(review.locator('ins, del')).toHaveCount(0);
  await expect(review.locator(':scope > [data-fountain-editable-page="2"]')).toContainText('LOCAL DECISION');
  expect(await page.evaluate(() => {
    const summary = (globalThis as any).fountainBrowserTest.pages.integrations.summary();
    return {
      modes: [summary.left.mode, summary.right.mode, summary.review.mode],
      collaborativeDocumentsMatch: JSON.stringify(summary.left.document) === JSON.stringify(summary.right.document),
      collaborationStillPaged: summary.left.pages > 1 && summary.right.pages > 1,
      reviewStillPaged: summary.review.pages > 1,
    };
  })).toEqual({
    modes: ['paged', 'paged', 'paged'],
    collaborativeDocumentsMatch: true,
    collaborationStillPaged: true,
    reviewStillPaged: true,
  });
});

test('tracks real browser insertion and replacement with reversible review decisions', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Tracked changes contract editor' });
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(editor.locator('ins')).toHaveText('!');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.tracked.state().suggestions[0])).toMatchObject({
    type: 'insert', text: '!', user: { id: 'browser-author', name: 'Browser author with a complete name' },
  });

  const insertionId = await page.evaluate(() => (globalThis as any).fountainBrowserTest.tracked.state().suggestions[0].id);
  expect(await page.evaluate((id) => (globalThis as any).fountainBrowserTest.tracked.reject(id), insertionId)).toBe(true);
  await expect(editor).toHaveText('Alpha review');

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest.tracked;
    contract.commands.commands.selectText([0, 0], 0, 5);
    contract.view.focus();
  });
  await page.keyboard.type('Beta');
  await expect(editor.locator('del')).toHaveText('Alpha');
  await expect(editor.locator('ins')).toHaveText('Beta');
  const replacement = await page.evaluate(() => (globalThis as any).fountainBrowserTest.tracked.state().suggestions[0]);
  expect(replacement).toMatchObject({ type: 'replace', text: 'Beta', replacedText: 'Alpha' });
  expect(await page.evaluate((id) => (globalThis as any).fountainBrowserTest.tracked.accept(id), replacement.id)).toBe(true);
  await expect(editor).toHaveText('Beta review');
  await expect(editor.locator('ins, del')).toHaveCount(0);
});

test('runs the package-backed full-text tracked review panel', async ({ page }) => {
  await page.goto('/');
  const workspace = page.locator('.tracked-demo__workspace');
  await expect(workspace.getByRole('textbox', { name: 'Tracked changes demo editor' })).toBeVisible();
  await expect(workspace.getByRole('heading', { name: 'Review suggestions' })).toBeVisible();
  await expect(workspace.locator('.fountain-tracked-change-card')).toHaveCount(3);
  await expect(workspace.locator('.fountain-tracked-change-card__author')).toContainText(['Ada Lovelace', 'Ada Lovelace', 'Grace Hopper']);
  const summaries = workspace.locator('.fountain-tracked-change-card__summary');
  await expect(summaries.filter({ hasText: 'product → team' })).toBeVisible();
  await expect(summaries.filter({ hasText: 'Portable suggestions travel with the document' })).toBeVisible();

  const replacement = workspace.locator('.fountain-tracked-change-card').filter({ hasText: 'Replacement' });
  await replacement.locator('.fountain-tracked-change-card__focus').click();
  await expect(replacement).toHaveClass(/is-selected/);
  await replacement.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(workspace.getByRole('textbox', { name: 'Tracked changes demo editor' })).toContainText('Every team deserves');
});

test('edits and persists package-backed collapsible details in the public playground', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const disclosure = editor.locator('details').first();
  const summary = disclosure.locator('summary');
  await expect(summary).toHaveText('Open this collapsible section');
  await expect(disclosure).not.toHaveAttribute('open', '');

  await summary.click();
  await expect(disclosure).toHaveAttribute('open', '');
  await expect(disclosure).toContainText('editable document content');
  const jsonTab = page.locator('.format-tabs').getByRole('button', { name: 'json' });
  await jsonTab.click();
  await expect(jsonTab).toHaveClass(/\bactive\b/, { timeout: 15_000 });
  await expect(page.locator('.studio__export pre')).toContainText('"type": "details"');
  await expect(page.locator('.studio__export pre')).toContainText('"open": true');

  await page.getByRole('button', { name: '▸ Details' }).click();
  await expect(editor.locator('details')).toHaveCount(2);
  const inserted = editor.locator('details').last();
  await expect(inserted).toHaveAttribute('open', '');
  await expect(inserted.locator('summary')).toHaveText('Click to edit this summary');
  await inserted.locator('summary').click();
  await expect(inserted).not.toHaveAttribute('open', '');
});

test('edits semantic ruby annotations through the package-backed public playground', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const ruby = editor.locator('ruby').first();
  await expect(ruby.locator('rb')).toHaveText('東京');
  const annotation = ruby.getByRole('button', { name: /Edit pronunciation/ });
  await expect(annotation).toHaveText('とうきょう');
  await annotation.click();

  const dialog = page.getByRole('dialog', { name: 'Edit ruby annotation' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Ruby annotation' }).fill('トウキョウ');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(ruby.locator('rt')).toHaveText('トウキョウ');
  await expect(dialog).toBeHidden();

  await page.locator('.format-tabs').getByRole('button', { name: 'json' }).click();
  await expect(page.locator('.studio__export pre')).toContainText('"type": "ruby"');
  await expect(page.locator('.studio__export pre')).toContainText('"rt": "トウキョウ"');
  await page.locator('.format-tabs').getByRole('button', { name: 'html' }).click();
  await expect(page.locator('.studio__export pre')).toContainText('<ruby');
  await expect(page.locator('.studio__export pre')).toContainText('<rt');

  await ruby.locator('rt').focus();
  await page.keyboard.press('Space');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('converges live and offline Yjs edits and keeps collaborative undo author-local', async ({ page }) => {
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });

  await left.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(right).toContainText('Shared collaboration!');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.collaboration.closeLeftHistory())).toBe(true);

  await page.evaluate(() => (globalThis as any).fountainBrowserTest.collaboration.pause());
  await left.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' LEFT');
  await right.click();
  await page.keyboard.press('Home');
  await page.keyboard.type('RIGHT ');
  await expect(left).not.toContainText('RIGHT');
  await expect(right).not.toContainText('LEFT');

  await page.evaluate(() => (globalThis as any).fountainBrowserTest.collaboration.resume());
  await expect(left).toContainText('RIGHT Shared collaboration! LEFT');
  await expect(right).toContainText('RIGHT Shared collaboration! LEFT');

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.collaboration.undoLeft())).toBe(true);
  await expect(left).toContainText('RIGHT Shared collaboration!');
  await expect(right).toContainText('RIGHT Shared collaboration!');
});

test('runs reference links, recursive blocks, rich tables, and loss reports in a real browser', async ({ page }) => {
  const result = await page.evaluate(() => (globalThis as any).fountainBrowserTest.inspectMarkdown([
    '> First paragraph.',
    '>',
    '> - Nested item',
    '',
    '| Path \\| label | State |',
    '| --- | :---: |',
    '| C:\\\\tmp | [Ready][status] |',
    '',
    '[status]: https://example.com/status "Status page"',
  ].join('\n')));

  expect(result.document).toEqual(result.roundTrip);
  expect(result.document.content.map((node: any) => node.type)).toEqual(['blockquote', 'table']);
  expect(result.markdown).toContain('[Ready][ref-1]');
  expect(result.markdown).toContain('[ref-1]: https://example.com/status "Status page"');
  expect(result.losses).toEqual([]);

  const losses = await page.evaluate(() => (globalThis as any).fountainBrowserTest.markdownLosses());
  expect(losses).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'node', type: 'browser_counter', path: [2] }),
  ]));
});

test('round-trips variable-delimiter Markdown code spans in the browser package', async ({ page }) => {
  const result = await page.evaluate(() => ({
    code: (globalThis as any).fountainBrowserTest.inspectMarkdown('Use ``a ` tick`` and ` padded `.'),
    entities: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[Safe](https://example.com/?a=1&amp;b=2) \\&copy; &NotEqualTilde;',
    ),
    destinations: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[Angle](<docs/guide)v1>) and [Relative](guide.md "Guide") plus [Reference] and [Labelled][Multi line].\n\n[reference]:\n  docs/reference.md\n  "Reference title"\n[multi\n  line]: docs/multiline-label.md',
    ),
    precedence: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[foo](not a link) / [foo]() / [outer [inner](docs/inner.md)](docs/outer.md)\n\n[foo]: docs/reference.md',
    ),
    unicodeReferences: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[ẞ] [µ] [ς] [ﬃ]\n\n[SS]: docs/sharp-s.md\n[Μ]: docs/micro.md\n[Σ]: docs/sigma.md\n[FFI]: docs/ligature.md',
    ),
    opaquePrecedence: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[foo <bar attr="][ref]">\n\n[foo`][ref]`\n\n[foo<https://example.com/?search=][ref]>\n\n[ref]: docs/reference.md',
    ),
    sourceLabels: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[no][foo\\!] and [yes][foo\\[]\n\n[foo!]: docs/plain.md\n[foo\\[]: docs/escaped.md',
    ),
    adjacentReferences: [
      '[foo][bar][baz]\n\n[baz]: /url',
      '[foo][bar][baz]\n\n[baz]: /url1\n[bar]: /url2',
      '[foo][bar][baz]\n\n[baz]: /url1\n[foo]: /url2',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    formattedReference: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[link *foo **bar** `#`*](/uri)',
    ),
    emptyReference: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[foo]: <>\n\n[foo]',
    ),
    lazySetext: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '> foo\nbar\n===',
    ),
    imageDescription: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      'Before ![photo *with emphasis*, [a link](https://example.com), and ![an icon](icon.png)](hero.png "Hero") after',
    ),
    linkedImages: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '[![moon](moon.jpg "Moon")](/uri "Outer") and *![star](star.png)*',
    ),
    emphasis: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      'snake_case / ***important*** / __strong__ / a*b*c',
    ),
    whitespaceDelimiters: [
      '*foo bar *',
      '_foo bar _',
      '**foo bar **',
      '__foo bar __',
      '*foo bar\n*',
      '*\u00a0a\u00a0*',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    thematicBreaks: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '* Foo\n* * *\n* Bar\n\n**  * ** * ** * **',
    ),
    atxWhitespace: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '#                  foo                     \n## \n#\n### ###',
    ),
    listDelimiters: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '+ foo\n+ bar\n* baz\n\n1. one\n2. two\n3) three',
    ),
    orderedInterruption: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      'Existing paragraph\n14. stays in it\n\nExisting paragraph\n1. starts a list',
    ),
    orderedMarkerLimits: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '0. Zero\n1. One\n\n123456789) Valid\n\n1234567890. Literal',
    ),
    emptyListItems: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '-\n- Filled\n\n1.\n2. Filled',
    ),
    lazyBlockquotes: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '   > # Foo\n   > bar\n > baz\n\n> > > nested\ncontinuation',
    ),
    opaqueCodeLanguage: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '````;\ncode\n````',
    ),
    indentedListMarkers: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '  - foo\n\n    bar',
    ),
    tabIndentedCode: (globalThis as any).fountainBrowserTest.inspectMarkdown('  \tfoo\tbar'),
    tabbedListContainer: (globalThis as any).fountainBrowserTest.inspectMarkdown('  - foo\n\n\tbar'),
    multilineSetext: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      'Foo *bar\nbaz*\n====\n\nFoo\nBar\n---',
    ),
    nestedEmphasis: (globalThis as any).fountainBrowserTest.inspectMarkdown(
      '*outer **inner** outer* / **strong *inside* strong** / *[linked](https://example.com)* / *[literal *](https://example.com)',
    ),
    delimiterArithmetic: [
      '*foo**bar**baz*',
      '*foo**bar*',
      '***foo** bar*',
      '*foo **bar***',
      '*foo**bar***',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    surplusDelimiters: [
      '**foo*',
      '*foo**',
      '***foo**',
      '****foo*',
      '**foo***',
      '*foo****',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    sharedDelimiterRuns: [
      '__foo_ bar_',
      '*foo *bar**',
      '***foo* bar**',
      '**foo *bar***',
      'foo******bar*********baz',
      '*foo **bar *baz* bim** bop*',
      '*foo [*bar*](/url)*',
      '**foo *bar **baz** bim* bop**',
      '**foo [*bar*](/url)**',
      '*foo __bar *baz bim__ bam*',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    strikethroughRuns: [
      '~~Removed~~ and ~also removed~.',
      'Three ~~~stays literal~~~ here.',
      'This ~~does not\n\ncross paragraphs~~.',
      '~~before `~~` and [label~~](docs.md) after~~',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    extendedWebAutolinks: [
      'Visit www.docs.example/help.',
      '(https://docs.example/find?q=(work)).',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    extendedEmailAutolinks: [
      'Write to author+docs@mail.example.',
      "hello@mail+team.example is invalid, but hello+team@mail.example works.",
      'Keep author@mail.example_ literal.',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    protocolAutolinks: [
      '<MAILTO:FOO@BAR.BAZ>',
      '<xmpp:writer@chat.example/mobile>',
      '<javascript:alert(1)> / <made-up-scheme://host>',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
    linkWhitespace: [
      '[link](foo\nbar)',
      '[link](<foo\nbar>)',
      '[link](/url\u00a0"title")',
    ].map((source) => (globalThis as any).fountainBrowserTest.inspectMarkdown(source)),
  }));

  expect(result.code.document).toEqual(result.code.roundTrip);
  expect(result.code.markdown).toBe('Use ``a ` tick`` and `padded`.');
  expect(result.code.document.content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: 'a ` tick', marks: [expect.objectContaining({ type: 'code' })] }),
    expect.objectContaining({ text: 'padded', marks: [expect.objectContaining({ type: 'code' })] }),
  ]));
  expect(result.code.losses).toEqual([]);
  expect(result.entities.document).toEqual(result.entities.roundTrip);
  expect(result.entities.document.content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: 'Safe', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'https://example.com/?a=1&b=2' }),
    })] }),
    expect.objectContaining({ text: ' &copy; ≂̸' }),
  ]));
  expect(result.entities.losses).toEqual([]);
  expect(result.destinations.document).toEqual(result.destinations.roundTrip);
  expect(result.destinations.document.content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: 'Angle', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'docs/guide)v1' }),
    })] }),
    expect.objectContaining({ text: 'Relative', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'guide.md', title: 'Guide' }),
    })] }),
    expect.objectContaining({ text: 'Reference', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'docs/reference.md', title: 'Reference title' }),
    })] }),
    expect.objectContaining({ text: 'Labelled', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'docs/multiline-label.md' }),
    })] }),
  ]));
  expect(result.destinations.losses).toEqual([]);
  expect(result.precedence.document).toEqual(result.precedence.roundTrip);
  expect(result.precedence.document.content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: 'foo', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'docs/reference.md' }),
    })] }),
    expect.objectContaining({ text: 'foo', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: '' }),
    })] }),
    expect.objectContaining({ text: 'inner', marks: [expect.objectContaining({
      type: 'link', attrs: expect.objectContaining({ href: 'docs/inner.md' }),
    })] }),
  ]));
  expect(result.precedence.losses).toEqual([]);
  expect(result.unicodeReferences.document).toEqual(result.unicodeReferences.roundTrip);
  expect(result.unicodeReferences.document.content[0].content
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => node.marks.find((mark: any) => mark.type === 'link').attrs.href))
    .toEqual(['docs/sharp-s.md', 'docs/micro.md', 'docs/sigma.md', 'docs/ligature.md']);
  expect(result.unicodeReferences.losses).toEqual([]);
  expect(result.opaquePrecedence.document).toEqual(result.opaquePrecedence.roundTrip);
  expect(result.opaquePrecedence.document.content
    .flatMap((block: any) => block.content ?? [])
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    })))
    .toEqual([{
      text: 'https://example.com/?search=][ref]',
      href: 'https://example.com/?search=][ref]',
    }]);
  expect(result.opaquePrecedence.losses).toEqual([]);
  expect(result.sourceLabels.document).toEqual(result.sourceLabels.roundTrip);
  expect(result.sourceLabels.document.content[0].content
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    })))
    .toEqual([{ text: 'yes', href: 'docs/escaped.md' }]);
  expect(result.sourceLabels.losses).toEqual([]);
  expect(result.adjacentReferences.map((entry: any) => entry.document.content[0].content
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    }))))
    .toEqual([
      [{ text: 'bar', href: '/url' }],
      [{ text: 'foo', href: '/url2' }, { text: 'baz', href: '/url1' }],
      [{ text: 'bar', href: '/url1' }],
    ]);
  expect(result.adjacentReferences.every((entry: any) => entry.losses.length === 0)).toBe(true);
  expect(result.formattedReference.document).toEqual(result.formattedReference.roundTrip);
  expect(result.formattedReference.html).toBe(
    '<p><a href="/uri" target="_blank" rel="noopener noreferrer nofollow">link <em>foo <strong>bar</strong> <code>#</code></em></a></p>',
  );
  expect(result.formattedReference.losses).toEqual([]);
  expect(result.emptyReference.document).toEqual(result.emptyReference.roundTrip);
  expect(result.emptyReference.document.content[0].content[0].marks[0].attrs.href).toBe('');
  expect(result.emptyReference.losses).toEqual([]);
  expect(result.lazySetext.document).toEqual(result.lazySetext.roundTrip);
  expect(result.lazySetext.document.content).toHaveLength(1);
  expect(result.lazySetext.document.content[0].content[0].content[0].text).toBe('foo bar ===');
  expect(result.lazySetext.losses).toEqual([]);
  expect(result.imageDescription.document).toEqual(result.imageDescription.roundTrip);
  expect(result.imageDescription.document.content[0].content).toEqual(expect.arrayContaining([
    expect.objectContaining({
      type: 'inline_image',
      attrs: expect.objectContaining({
        src: 'hero.png',
        alt: 'photo with emphasis, a link, and an icon',
        title: 'Hero',
      }),
    }),
  ]));
  expect(result.imageDescription.losses).toEqual([]);
  expect(result.linkedImages.document).toEqual(result.linkedImages.roundTrip);
  expect(result.linkedImages.document.content[0].content
    .filter((node: any) => node.type === 'inline_image')
    .map((node: any) => ({
      alt: node.attrs.alt,
      marks: node.marks?.map((mark: any) => mark.type) ?? [],
    })))
    .toEqual([
      { alt: 'moon', marks: ['link'] },
      { alt: 'star', marks: ['em'] },
    ]);
  expect(result.linkedImages.markdown).toBe([
    '[![moon][ref-1]][ref-2] and *![star][ref-3]*',
    '',
    '[ref-1]: moon.jpg "Moon"',
    '[ref-2]: /uri "Outer"',
    '[ref-3]: star.png',
  ].join('\n'));
  expect(result.linkedImages.losses).toEqual([]);
  expect(result.emphasis.document).toEqual(result.emphasis.roundTrip);
  expect(result.emphasis.document.content[0].content.map((node: any) => ({
    text: node.text,
    marks: node.marks?.map((mark: any) => mark.type) ?? [],
  }))).toEqual([
    { text: 'snake_case / ', marks: [] },
    { text: 'important', marks: ['em', 'strong'] },
    { text: ' / ', marks: [] },
    { text: 'strong', marks: ['strong'] },
    { text: ' / a', marks: [] },
    { text: 'b', marks: ['em'] },
    { text: 'c', marks: [] },
  ]);
  expect(result.emphasis.losses).toEqual([]);
  expect(result.whitespaceDelimiters.every((entry: any) => (
    entry.document.content.length === 1
      && entry.document.content[0].type === 'paragraph'
      && entry.document.content[0].content.every((node: any) => !(node.marks?.length))
      && JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.thematicBreaks.document).toEqual(result.thematicBreaks.roundTrip);
  expect(result.thematicBreaks.document.content.map((node: any) => node.type)).toEqual([
    'bullet_list',
    'horizontal_rule',
    'bullet_list',
    'horizontal_rule',
  ]);
  expect(result.thematicBreaks.losses).toEqual([]);
  expect(result.atxWhitespace.document).toEqual(result.atxWhitespace.roundTrip);
  expect(result.atxWhitespace.document.content.map((node: any) => ({
    type: node.type,
    level: node.attrs.level,
    text: node.content.map((child: any) => child.text ?? '').join(''),
  }))).toEqual([
    { type: 'heading', level: 1, text: 'foo' },
    { type: 'heading', level: 2, text: '' },
    { type: 'heading', level: 1, text: '' },
    { type: 'heading', level: 3, text: '' },
  ]);
  expect(result.atxWhitespace.losses).toEqual([]);
  expect(result.listDelimiters.document).toEqual(result.listDelimiters.roundTrip);
  expect(result.listDelimiters.document.content.map((node: any) => ({
    type: node.type,
    start: node.attrs?.start,
    items: node.content.length,
  }))).toEqual([
    { type: 'bullet_list', start: undefined, items: 2 },
    { type: 'bullet_list', start: undefined, items: 1 },
    { type: 'ordered_list', start: 1, items: 2 },
    { type: 'ordered_list', start: 3, items: 1 },
  ]);
  expect(result.listDelimiters.losses).toEqual([]);
  expect(result.orderedInterruption.document).toEqual(result.orderedInterruption.roundTrip);
  expect(result.orderedInterruption.document.content.map((node: any) => node.type)).toEqual([
    'paragraph',
    'paragraph',
    'ordered_list',
  ]);
  expect(result.orderedInterruption.document.content[0].content[0].text)
    .toBe('Existing paragraph 14. stays in it');
  expect(result.orderedInterruption.losses).toEqual([]);
  expect(result.orderedMarkerLimits.document).toEqual(result.orderedMarkerLimits.roundTrip);
  expect(result.orderedMarkerLimits.document.content.map((node: any) => ({
    type: node.type,
    start: node.attrs?.start,
    text: node.content?.[0]?.text,
  }))).toEqual([
    { type: 'ordered_list', start: 0, text: undefined },
    { type: 'ordered_list', start: 123456789, text: undefined },
    { type: 'paragraph', start: undefined, text: '1234567890. Literal' },
  ]);
  expect(result.orderedMarkerLimits.markdown).toContain('0. Zero');
  expect(result.orderedMarkerLimits.losses).toEqual([]);
  expect(result.emptyListItems.document).toEqual(result.emptyListItems.roundTrip);
  expect(result.emptyListItems.document.content.map((node: any) => (
    node.content.map((item: any) => item.content[0].content?.[0]?.text ?? '')
  ))).toEqual([['', 'Filled'], ['', 'Filled']]);
  expect(result.emptyListItems.losses).toEqual([]);
  expect(result.lazyBlockquotes.document).toEqual(result.lazyBlockquotes.roundTrip);
  expect(result.lazyBlockquotes.document.content.map((node: any) => node.type)).toEqual([
    'blockquote',
    'blockquote',
  ]);
  expect(result.lazyBlockquotes.document.content[0].content[1].content[0].text).toBe('bar baz');
  expect(result.lazyBlockquotes.document.content[1].content[0].content[0].content[0].content[0].text)
    .toBe('nested continuation');
  expect(result.lazyBlockquotes.losses).toEqual([]);
  expect(result.opaqueCodeLanguage.document).toEqual(result.opaqueCodeLanguage.roundTrip);
  expect(result.opaqueCodeLanguage.document.content[0].attrs.language).toBe(';');
  expect(result.opaqueCodeLanguage.losses).toEqual([]);
  expect(result.indentedListMarkers.document).toEqual(result.indentedListMarkers.roundTrip);
  expect(result.indentedListMarkers.document.content.map((node: any) => node.type)).toEqual(['bullet_list']);
  expect(result.indentedListMarkers.losses).toEqual([]);
  expect(result.tabIndentedCode.document).toEqual(result.tabIndentedCode.roundTrip);
  expect(result.tabIndentedCode.document.content[0]).toMatchObject({
    type: 'code_block',
    content: [{ type: 'text', text: 'foo\tbar' }],
  });
  expect(result.tabIndentedCode.losses).toEqual([]);
  expect(result.tabbedListContainer.document).toEqual(result.tabbedListContainer.roundTrip);
  expect(result.tabbedListContainer.document.content[0].content[0].content.map((node: any) => node.type))
    .toEqual(['paragraph', 'paragraph']);
  expect(result.tabbedListContainer.losses).toEqual([]);
  expect(result.multilineSetext.document).toEqual(result.multilineSetext.roundTrip);
  expect(result.multilineSetext.document.content.map((node: any) => ({
    type: node.type,
    level: node.attrs.level,
    text: node.content.map((child: any) => child.text ?? '').join(''),
  }))).toEqual([
    { type: 'heading', level: 1, text: 'Foo bar baz' },
    { type: 'heading', level: 2, text: 'Foo Bar' },
  ]);
  expect(result.multilineSetext.losses).toEqual([]);
  expect(result.nestedEmphasis.document).toEqual(result.nestedEmphasis.roundTrip);
  expect(result.nestedEmphasis.document.content[0].content
    .filter((node: any) => node.marks?.length)
    .map((node: any) => ({
      text: node.text,
      marks: node.marks.map((mark: any) => mark.type),
    }))).toEqual([
      { text: 'outer ', marks: ['em'] },
      { text: 'inner', marks: ['em', 'strong'] },
      { text: ' outer', marks: ['em'] },
      { text: 'strong ', marks: ['strong'] },
      { text: 'inside', marks: ['strong', 'em'] },
      { text: ' strong', marks: ['strong'] },
      { text: 'linked', marks: ['em', 'link'] },
      { text: 'literal *', marks: ['link'] },
    ]);
  expect(result.nestedEmphasis.losses).toEqual([]);
  expect(result.delimiterArithmetic.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.delimiterArithmetic.map((entry: any) => entry.document.content[0].content
    .map((node: any) => ({
      text: node.text,
      marks: node.marks?.map((mark: any) => mark.type) ?? [],
    })))).toEqual([
      [
        { text: 'foo', marks: ['em'] },
        { text: 'bar', marks: ['em', 'strong'] },
        { text: 'baz', marks: ['em'] },
      ],
      [{ text: 'foo**bar', marks: ['em'] }],
      [
        { text: 'foo', marks: ['em', 'strong'] },
        { text: ' bar', marks: ['em'] },
      ],
      [
        { text: 'foo ', marks: ['em'] },
        { text: 'bar', marks: ['em', 'strong'] },
      ],
      [
        { text: 'foo', marks: ['em'] },
        { text: 'bar', marks: ['em', 'strong'] },
      ],
    ]);
  expect(result.surplusDelimiters.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.surplusDelimiters.map((entry: any) => entry.document.content[0].content
    .map((node: any) => ({
      text: node.text,
      marks: node.marks?.map((mark: any) => mark.type) ?? [],
    })))).toEqual([
      [{ text: '*', marks: [] }, { text: 'foo', marks: ['em'] }],
      [{ text: 'foo', marks: ['em'] }, { text: '*', marks: [] }],
      [{ text: '*', marks: [] }, { text: 'foo', marks: ['strong'] }],
      [{ text: '***', marks: [] }, { text: 'foo', marks: ['em'] }],
      [{ text: 'foo', marks: ['strong'] }, { text: '*', marks: [] }],
      [{ text: 'foo', marks: ['em'] }, { text: '***', marks: [] }],
    ]);
  expect(result.sharedDelimiterRuns.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.sharedDelimiterRuns.map((entry: any) => entry.document.content[0].content
    .map((node: any) => ({
      text: node.text,
      marks: node.marks?.map((mark: any) => mark.type) ?? [],
    })))).toEqual([
      [{ text: 'foo', marks: ['em', 'em'] }, { text: ' bar', marks: ['em'] }],
      [{ text: 'foo ', marks: ['em'] }, { text: 'bar', marks: ['em', 'em'] }],
      [{ text: 'foo', marks: ['strong', 'em'] }, { text: ' bar', marks: ['strong'] }],
      [{ text: 'foo ', marks: ['strong'] }, { text: 'bar', marks: ['strong', 'em'] }],
      [{ text: 'foo', marks: [] }, { text: 'bar', marks: ['strong', 'strong', 'strong'] }, { text: '***baz', marks: [] }],
      [
        { text: 'foo ', marks: ['em'] },
        { text: 'bar ', marks: ['em', 'strong'] },
        { text: 'baz', marks: ['em', 'strong', 'em'] },
        { text: ' bim', marks: ['em', 'strong'] },
        { text: ' bop', marks: ['em'] },
      ],
      [{ text: 'foo ', marks: ['em'] }, { text: 'bar', marks: ['em', 'link', 'em'] }],
      [
        { text: 'foo ', marks: ['strong'] },
        { text: 'bar ', marks: ['strong', 'em'] },
        { text: 'baz', marks: ['strong', 'em', 'strong'] },
        { text: ' bim', marks: ['strong', 'em'] },
        { text: ' bop', marks: ['strong'] },
      ],
      [{ text: 'foo ', marks: ['strong'] }, { text: 'bar', marks: ['strong', 'link', 'em'] }],
      [
        { text: 'foo ', marks: ['em'] },
        { text: 'bar *baz bim', marks: ['em', 'strong'] },
        { text: ' bam', marks: ['em'] },
      ],
    ]);
  expect(result.strikethroughRuns.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.strikethroughRuns.map((entry: any) => entry.document.content
    .map((block: any) => block.content.map((node: any) => ({
      text: node.text,
      marks: node.marks?.map((mark: any) => mark.type) ?? [],
    }))))).toEqual([
      [[
        { text: 'Removed', marks: ['strike'] },
        { text: ' and ', marks: [] },
        { text: 'also removed', marks: ['strike'] },
        { text: '.', marks: [] },
      ]],
      [[{ text: 'Three ~~~stays literal~~~ here.', marks: [] }]],
      [
        [{ text: 'This ~~does not', marks: [] }],
        [{ text: 'cross paragraphs~~.', marks: [] }],
      ],
      [[
        { text: 'before ', marks: ['strike'] },
        { text: '~~', marks: ['strike', 'code'] },
        { text: ' and ', marks: ['strike'] },
        { text: 'label~~', marks: ['strike', 'link'] },
        { text: ' after', marks: ['strike'] },
      ]],
    ]);
  expect(result.extendedWebAutolinks.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.extendedWebAutolinks.map((entry: any) => entry.document.content
    .flatMap((block: any) => block.content)
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    })))).toEqual([
      [{ text: 'www.docs.example/help', href: 'http://www.docs.example/help' }],
      [{ text: 'https://docs.example/find?q=(work)', href: 'https://docs.example/find?q=(work)' }],
    ]);
  expect(result.extendedEmailAutolinks.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.extendedEmailAutolinks.map((entry: any) => entry.document.content
    .flatMap((block: any) => block.content)
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    })))).toEqual([
      [{ text: 'author+docs@mail.example', href: 'mailto:author+docs@mail.example' }],
      [{ text: 'hello+team@mail.example', href: 'mailto:hello+team@mail.example' }],
      [],
    ]);
  expect(result.protocolAutolinks.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.protocolAutolinks.map((entry: any) => entry.document.content
    .flatMap((block: any) => block.content)
    .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
    .map((node: any) => ({
      text: node.text,
      href: node.marks.find((mark: any) => mark.type === 'link').attrs.href,
    })))).toEqual([
      [{ text: 'MAILTO:FOO@BAR.BAZ', href: 'MAILTO:FOO@BAR.BAZ' }],
      [{ text: 'xmpp:writer@chat.example/mobile', href: 'xmpp:writer@chat.example/mobile' }],
      [],
    ]);
  expect(result.linkWhitespace.every((entry: any) => (
    JSON.stringify(entry.document) === JSON.stringify(entry.roundTrip)
      && entry.losses.length === 0
  ))).toBe(true);
  expect(result.linkWhitespace.map((entry: any) => ({
    text: entry.document.content.flatMap((block: any) => block.content)
      .map((node: any) => node.text ?? '').join(''),
    links: entry.document.content.flatMap((block: any) => block.content)
      .filter((node: any) => node.marks?.some((mark: any) => mark.type === 'link'))
      .map((node: any) => node.marks.find((mark: any) => mark.type === 'link').attrs.href),
  }))).toEqual([
    { text: '[link](foo bar)', links: [] },
    { text: '[link](<foo bar>)', links: [] },
    { text: 'link', links: ['/url\u00a0"title"'] },
  ]);
});

test('types, deletes, and undoes inside imported empty documents, quotes, and list items', async ({ page }) => {
  const sources = [
    '[foo]: /url\n', '[foo]\n\n> [foo]: /url\n', '-\n\n  foo\n',
    '- foo\n-\n- bar\n', '- foo\n-   \n- bar\n', '1. foo\n2.\n3. bar\n', '*\n', '* a\n*\n\n* c\n',
    '>\n', '>\n>  \n> \n',
    '<p data-fountain-empty="text"></p>\n\nBody\n\n<p data-fountain-empty="text"></p>',
    '- <p data-fountain-empty="text"></p>\n  \n  ```text\n  literal\n  ```',
    '> <p data-fountain-empty="block"></p>\n>\n> After',
  ];
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  for (const source of sources) {
    await page.evaluate(source => {
      const contract = (globalThis as any).fountainBrowserTest;
      const editor = contract.editor;
      const fixture = editor.state.doc.constructor.fromJSON(editor.state.schema, contract.inspectMarkdown(source).document);
      editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, fixture.content));
    }, source);
    const empty = editor.locator('p').filter({ hasText: /^$/ }).first();
    const paragraphPath = await empty.getAttribute('data-fountain-path');
    await empty.click();
    await page.keyboard.type('Editable');
    await expect(editor.locator(`p[data-fountain-path="${paragraphPath}"]`), source).toHaveText('Editable');
    await expect(editor.getByText('Editable', { exact: true })).toBeVisible();
    for (let index = 0; index < 'Editable'.length; index++) await page.keyboard.press('Backspace');
    await expect(editor).not.toContainText('Editable');
    const beforeEnter = await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON());
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+z');
    expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON())).toEqual(beforeEnter);
  }
});

test('round-trips marker-relative list containers and exact code whitespace', async ({ page }) => {
  const sources = [
    '10. Prepare\n\n    Confirm window.\n\n        npm test\n\n\n        npm run build\n\n    > Keep rollback.\n\n11. Deploy\n    - Check health',
    '- Parent\n\n  3. Nested\n  4. Next\n     - [x] Done',
    '- one\n+ two\n\n1. three\n2) four',
    '```\nkeep\n\n\nblank\n',
    '> 1. > Blockquote\ncontinued here.',
    'before [](./target.md "Details") after []()',
    'before <a href="&ouml;.html" title="\\*"> after',
    '<script>\n\n[hidden]: /wrong\n# literal\n\n</script>\n\n[hidden]',
    '- <script>\n  [hidden]: /wrong\n  </script>\n\n[hidden]',
    '> - ```text\n>   [hidden]: /wrong\n>   ```\n\n[hidden]',
    '[real]\n\n12. [real]: /right\n    "A title"\n\n    Content',
    '<p data-fountain-empty="text"></p>\n\nBody\n\n<p data-fountain-empty="text"></p>',
    '- <p data-fountain-empty="text"></p>\n  \n  ```text\n  literal\n  ```',
    '> <p data-fountain-empty="block"></p>\n>\n> After',
  ];
  const results = await page.evaluate(sources => sources.map(source => (
    (globalThis as any).fountainBrowserTest.inspectMarkdown(source)
  )), sources);
  for (const result of results) {
    expect(result.roundTrip).toEqual(result.document);
    expect(result.losses).toEqual([]);
  }
  expect(results[0].html).toContain('<ol start="10">');
  expect(results[0].html).toContain('npm test\n\n\nnpm run build');
  expect(results[0].markdown).toContain('    Confirm window.');
  expect(results[1].markdown).toContain('\n  \n  3. Nested');
  expect(results[2].document.content).toHaveLength(4);
  expect(results[3].document.content[0].content[0].text).toBe('keep\n\n\nblank');
  expect(results[6].document.content[0].content[0].text).toBe(sources[6]);
  expect(results[6].html).not.toContain('<a ');
  expect(results[7].document.content[0].type).toBe('paragraph');
  expect(results[7].html).not.toContain('<script>');
  expect(results[7].html).not.toContain('<h1>');
  expect(results[7].html).not.toContain('<a ');
  for (const result of results.slice(8, 10)) {
    expect(result.html).toContain('[hidden]: /wrong');
    expect(result.html).not.toContain('<a ');
  }
  expect(results[10].html).toContain('href="/right"');
  expect(results[10].html).not.toContain('[real]:');
});

test('preserves raw Markdown and inert frontmatter through the browser package', async ({ page }) => {
  const source = '\uFEFF---\r\ntitle: Browser source\r\n---\r\n# Original ###\r\n\r\nKeep  this spacing.\r\n';
  const result = await page.evaluate((value) => (
    (globalThis as any).fountainBrowserTest.inspectMarkdownSource(value)
  ), source);

  expect(result.exact).toEqual({ markdown: source, losses: [], preservation: 'exact' });
  expect(result.edited).toEqual({
    markdown: '\uFEFF---\r\ntitle: Browser source\r\n---\r\n# Original ###\r\n\r\nChanged visually\r\n',
    losses: [],
    preservation: 'blocks',
  });
  expect(result.structural).toEqual({
    markdown: '\uFEFF---\r\ntitle: Browser source\r\n---\r\nInserted first\r\n\r\n# Original ###\r\n\r\nKeep  this spacing.',
    losses: [],
    preservation: 'mapped-blocks',
  });
  expect(result.body).toBe('# Original ###\r\n\r\nKeep  this spacing.\r\n');
  expect(result.lineEnding).toBe('\r\n');
  expect(result.frontmatter.content).toBe('title: Browser source\r\n');
  expect(result.sourceBlocks).toEqual([
    { source: '# Original ###', separatorAfter: '\r\n\r\n' },
    { source: 'Keep  this spacing.', separatorAfter: '\r\n' },
  ]);
});

test('edits through real beforeinput events and undoes a Markdown input rule', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await expect(editor).toContainText('Second paragraph');
  await page.locator('[data-fountain-path="1"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# ');
  await expect(editor.locator('[data-fountain-node="heading"]')).toHaveCount(1);

  await page.keyboard.press('Backspace');
  await expect(editor.locator('[data-fountain-node="heading"]')).toHaveCount(0);
  await expect(editor.locator('[data-fountain-path="2"]')).toHaveText('# ');
});

test('groups adjacent browser typing and respects explicit undo boundaries', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const first = editor.locator('[data-fountain-path="0"]');
  await first.click();
  await page.keyboard.press('Home');
  await page.keyboard.type('abc');
  const firstText = () => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent);
  await expect.poll(firstText).toBe('abcAlpha Beta');
  await page.keyboard.press('Control+z');
  await expect.poll(firstText).toBe('Alpha Beta');

  await page.keyboard.type('x');
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.closeHistory());
  await page.keyboard.type('y');
  await page.keyboard.press('Control+z');
  await expect.poll(firstText).toBe('xAlpha Beta');
  await page.keyboard.press('Control+z');
  await expect.poll(firstText).toBe('Alpha Beta');
});

for (const mode of ['typing', 'composition'] as const) {
  test(`preserves replacement formatting across subsequent ${mode} input`, async ({ page }) => {
    await page.evaluate(() => {
      const contract = (globalThis as any).fountainBrowserTest;
      const editor = contract.editor;
      const doc = editor.state.doc.constructor.fromJSON(editor.state.schema, contract.inspectMarkdown('Before *important* after').document);
      editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, doc.content));
    });
    const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
    await editor.getByText('important', { exact: true }).dblclick();
    // Windows Chromium/Firefox include the following space in a native word
    // selection; WebKit selects only the word. Exercise the actual selection,
    // including a cross-mark boundary, without silently trimming the result.
    await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toMatch(/^important ?$/);
    const selectedSpace = await page.evaluate(() => document.getSelection()?.toString().endsWith(' '));
    if (mode === 'typing') await page.keyboard.type('critical');
    else {
      await editor.evaluate(target => {
        target.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '東', isComposing: true }));
        target.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' }));
        target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '東京' }));
      });
      await page.keyboard.type('X');
    }
    const replacement = mode === 'typing' ? 'critical' : '東京X';
    await expect(editor.locator('em')).toHaveText(replacement);
    await expect(editor.locator(':scope > p')).toHaveText(`Before ${replacement}${selectedSpace ? '' : ' '}after`);
    await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.storedMarks.map((mark: any) => mark.type.name))).toEqual(['em']);
  });
}

for (const transfer of [false, true]) test('applies spelling replacements away from the caret via ' + (transfer ? 'dataTransfer' : 'data'), async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const paragraphs = () => page.evaluate(() => {
    const { doc } = (globalThis as any).fountainBrowserTest.editor.state;
    return [doc.child(0).textContent, doc.child(1).textContent];
  });
  await editor.locator('[data-fountain-path="1"]').click();
  await page.keyboard.press('End');
  const result = await editor.evaluate((dom, transfer) => {
    const [first, last] = dom.querySelectorAll('.tested-range');
    const target = new StaticRange({ startContainer: first.firstChild!, startOffset: 0,
      endContainer: last.firstChild!, endOffset: 2 });
    const data = new DataTransfer();
    data.setData('text/plain', 'First');
    const event = new InputEvent('beforeinput', { cancelable: true, bubbles: true, inputType: 'insertReplacementText',
      ...(transfer ? { dataTransfer: data } : { data: 'First' }), targetRanges: [target] });
    // WebKit drops dataTransfer on constructed InputEvents. Supply the
    // same payload explicitly on engines that omit constructor fields.
    if (transfer && !event.dataTransfer) Object.defineProperty(event, 'dataTransfer', { value: data });
    if (!event.getTargetRanges().length) Object.defineProperty(event, 'getTargetRanges', { value: () => [target] });
    dom.dispatchEvent(event);
    return event.defaultPrevented;
  }, transfer);
  expect(result).toBe(true);
  expect(await paragraphs()).toEqual(['First Beta', 'Second paragraph']);
  await page.keyboard.press('Control+z');
  expect(await paragraphs()).toEqual(['Alpha Beta', 'Second paragraph']);
});

test('commits cross-browser composition sequences once and supports replacement input', async ({ page }) => {
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectText([0, 0], 0, 5));
  await page.waitForTimeout(0);
  const result = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    editor.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '東', isComposing: true,
    }));
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '東京' }));
    const commit = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '東京',
    });
    editor.dispatchEvent(commit);
    return { commitPrevented: commit.defaultPrevented };
  });
  expect(result).toEqual({ commitPrevented: true });
  const firstText = () => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent);
  await expect.poll(firstText).toBe('東京 Beta');

  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectText([0, 0], 0, 2));
  await page.waitForTimeout(0);
  const replacementPrevented = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const replacement = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertReplacementText', data: '京都',
    });
    editor.dispatchEvent(replacement);
    return replacement.defaultPrevented;
  });
  expect(replacementPrevented).toBe(true);
  await expect.poll(firstText).toBe('京都 Beta');
});

test('maps decorations through typing without persisting widget content', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  expect(await editor.locator('.tested-range').allTextContents()).toEqual(['Alp', 'ha']);
  expect(await editor.locator('.tested-overlap').allTextContents()).toEqual(['ha', ' Bet']);
  await expect(editor.locator('[data-fountain-widget="remote"]')).toHaveText('Remote');

  await editor.locator('[data-fountain-path="0"]').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('!');
  expect(await editor.locator('.tested-range').allTextContents()).toEqual(['Alp', 'ha']);
  expect(await editor.locator('.tested-overlap').allTextContents()).toEqual(['ha', ' Bet']);
  await expect(editor).toContainText('!AlphaRemote Beta');
  await expect(page.getByLabel('Document JSON')).not.toContainText('Remote');
});

test('distinguishes rendered widget labels from authored document text', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const paragraph = editor.locator(':scope > p').first();
  await expect(paragraph.locator('[data-fountain-widget="remote"]')).toHaveText('Remote');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta');
  await page.evaluate(() => {
    const { commands } = (globalThis as any).fountainBrowserTest;
    commands.commands.selectText([0, 0], 5);
    if (!commands.commands.insertText('Remote')) throw new Error('Could not insert authored control text.');
  });
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('AlphaRemote Beta');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent
  ))).toBe('AlphaRemote Beta');
  await expect(paragraph.locator('[data-fountain-widget="remote"]')).toHaveText('Remote');
});

test('highlights editable code and updates language metadata through public commands', async ({ page }) => {
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { editor, commands } = contract;
    const source = 'const answer = 42;\n// editable';
    const block = editor.state.schema.node('code_block', { language: 'ts', lineNumbers: true }, [editor.state.schema.text(source)]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [block]));
    commands.commands.selectText([0, 0], source.length);
    contract.view.focus();
  });

  const block = page.locator('pre.fjs-code-block');
  await expect(block).toBeVisible();
  await expect(block).toHaveAttribute('data-language', 'typescript');
  await expect(block.locator('.fjs-token--keyword')).toHaveText('const');
  await expect(block.locator('.fjs-token--number')).toHaveText('42');
  await expect(block.locator('.fjs-token--comment')).toHaveText('// editable');
  await expect(block).toHaveAttribute('data-fountain-code-lines', '1\n2');
  await expect(block.locator('[data-fountain-widget]')).toHaveCount(0);

  await page.keyboard.press('Enter');
  await page.keyboard.type('return answer;');
  await expect(block.locator('.fjs-token--keyword')).toHaveText(['const', 'return']);
  await expect(block).toHaveAttribute('data-fountain-code-lines', '1\n2\n3');

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.setCodeBlockLanguage('PY'))).toBe(true);
  await expect(block).toHaveAttribute('data-language', 'python');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.toggleCodeBlockLineNumbers(false))).toBe(true);
  await expect(block).not.toHaveAttribute('data-fountain-code-lines');
});

test('runs a view-focused chain and checks it without preview side effects', async ({ page }) => {
  const output = page.getByLabel('Document JSON');
  const before = await output.textContent();
  const canRun = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.can().chain().focus('end').insertText(' chained').run();
  });
  expect(canRun).toBe(true);
  await expect(output).toHaveText(before ?? '');

  const ran = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.chain().focus('end').insertText(' chained').run();
  });
  expect(ran).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Browser contract editor' })).toBeFocused();
  await expect(page.locator('[data-fountain-path="1"]')).toHaveText('Second paragraph');
  await expect(page.getByRole('textbox', { name: 'Browser contract editor' }).locator(':scope > p').last())
    .toHaveText(' chained');
});

test('applies every configured paste-rule match through a browser paste event', async ({ page }) => {
  await page.locator('[data-fountain-path="1"]').click();
  await page.keyboard.press('End');
  const prevented = await page.locator('[data-fountain-path="1"]').evaluate((target) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => type === 'text/plain' ? ' one -- two --' : '',
      },
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(page.locator('[data-fountain-path="1"]')).toContainText('Second paragraph one — two —');
});

test('autolinks, safely activates, edits, and removes links in a real browser', async ({ page }) => {
  await page.locator('[data-fountain-path="1"]').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Visit https://example.com. ');
  const link = page.getByRole('textbox', { name: 'Browser contract editor' }).getByRole('link', { name: 'https://example.com' });
  await expect(link).toHaveAttribute('href', 'https://example.com');
  await expect(page.locator('[data-fountain-path="1"]')).toContainText('https://example.com.');

  const activation = await link.evaluate((anchor) => {
    let detail: unknown;
    anchor.closest('[role="textbox"]')?.addEventListener('fountain-link-activate', (event) => {
      detail = (event as CustomEvent).detail;
    }, { once: true });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    anchor.dispatchEvent(click);
    return { prevented: click.defaultPrevented, detail };
  });
  expect(activation).toEqual({ prevented: true, detail: expect.objectContaining({ href: 'https://example.com' }) });

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([1, 1], 3);
    contract.commands.commands.editLink('/docs', { title: 'Documentation', target: '_self' });
  });
  await expect(link).toHaveAttribute('href', '/docs');
  await expect(link).toHaveAttribute('title', 'Documentation');
  await expect(link).toHaveAttribute('target', '_self');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.removeLink())).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Browser contract editor' }).getByRole('link')).toHaveCount(0);
});

test('preserves structured rich HTML from a real browser clipboard event', async ({ page }) => {
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectText([1, 0], 16));
  await page.waitForTimeout(0);
  const prevented = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => type === 'text/html'
          ? '<h2>Imported heading</h2><p>A <strong>rich</strong> fragment</p>'
          : 'Imported heading\nA rich fragment',
      },
    });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Browser contract editor' }).locator('h2')).toHaveText('Imported heading');
  await expect(page.getByRole('textbox', { name: 'Browser contract editor' }).locator('strong')).toHaveText('rich');
});

test('pastes unwrapped inline HTML without dropping surrounding text or formatting', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
  await editor.evaluate(target => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html'
        ? 'Before <strong>bold</strong> and <a href="/target">link</a>.<p>Middle</p>After'
        : type === 'text/plain' ? 'Before bold and link.\nMiddle\nAfter' : '',
    } });
    target.dispatchEvent(event);
  });
  await expect(editor.locator(':scope > p')).toHaveText(['Before bold and link.', 'Middle', 'After']);
  await expect(editor.locator('strong')).toHaveText('bold');
  await expect(editor.locator('a[href="/target"]')).toHaveText('link');
  await expect(editor.locator('a[href="/target"]')).toHaveCSS('text-decoration-line', 'underline');
  await page.keyboard.press('Control+z');
  await expect(editor).not.toContainText('Before bold and link.');
});

test('honors strict raw HTML token boundaries in the public Markdown pipeline', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('Malformed <a x=="*important*">.\n\nValid <a x="*literal*"> and *outside*.\n\nShort <!--> *visible*.\n\nClose </a x="*editable*">.');
  const output = page.locator('.demo-output');
  await output.getByRole('button', { name: 'html', exact: true }).click();
  const html = output.locator('pre');
  await expect(html).toContainText('<em>important</em>');
  await expect(html).toContainText('<em>outside</em>');
  await expect(html).toContainText('<em>visible</em>');
  await expect(html).toContainText('<em>editable</em>');
  await expect(html).not.toContainText('<em>literal</em>');
  await expect(html).not.toContainText('<a ');
  const original = await html.innerText();
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(html).toHaveText(original);
});

test('pastes unfamiliar HTML wrappers without flattening headings, paragraphs, or lists', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
  await editor.evaluate(target => {
    const html = '<unknown-panel><inner-panel><h2>Incident handover</h2><p>First paragraph</p><p>Second paragraph</p><ul><li>Check health</li></ul><table><tr><td>Evidence</td></tr></table><p>Handover complete.</p></inner-panel></unknown-panel>';
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: (type: string) => type === 'text/html' ? html : '' } });
    target.dispatchEvent(event);
  });
  await expect(editor.locator(':scope > h2')).toHaveText('Incident handover');
  await expect(editor.locator(':scope > p')).toHaveText(['First paragraph', 'Second paragraph', 'Handover complete.']);
  await expect(editor.locator(':scope > ul')).toHaveText('Check health');
  await expect(editor.locator('table td')).toHaveText('Evidence');
  await editor.getByText('First paragraph', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Follow-up');
  await expect(editor.locator(':scope > p')).toHaveText(['First paragraph', 'Follow-up', 'Second paragraph', 'Handover complete.']);
});

test('pastes structured table cells and edits separate paragraphs without flattening nested blocks', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
  await editor.evaluate(target => {
    const html = '<table><tbody><tr><td><p>First paragraph</p><p>Second paragraph</p><blockquote><p>Quote</p></blockquote><ul><li>Task</li></ul><table><tr><td>Nested</td></tr></table></td></tr></tbody><tfoot><tr><td>Footer</td></tr></tfoot></table>';
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: (type: string) => type === 'text/html' ? html : '' } });
    target.dispatchEvent(event);
  });
  await expect(editor.locator('table')).toHaveCount(2);
  const cell = editor.locator('td > .fountain-table-cell__content').first();
  await expect(cell.locator(':scope > p')).toHaveText(['First paragraph', 'Second paragraph']);
  await expect(cell.locator(':scope > blockquote')).toHaveText('Quote');
  await expect(cell.locator(':scope > ul')).toHaveText('Task');
  await expect(editor).toContainText('Footer');
  await cell.getByText('First paragraph', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('New paragraph');
  await expect(cell.locator(':scope > p')).toHaveText(['First paragraph', 'New paragraph', 'Second paragraph']);
  await expect(cell.locator('table td')).toHaveText('Nested');
});

test('retains standalone non-collapsible Unicode text during rich paste', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  for (const spacing of ['\u00a0', '\u202f', '\ufeff']) {
    await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
    await editor.evaluate((target, spacing) => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: {
        files: [], getData: (type: string) => type === 'text/html' ? `<p>Before</p>${spacing}<p>After</p>` : '',
      } });
      target.dispatchEvent(event);
    }, spacing);
    await expect(editor.locator(':scope > p')).toHaveCount(3);
    expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.textContent)))
      .toEqual(['Before', spacing, 'After']);
  }
});

test('pastes empty formatting and applies it to subsequently typed text', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
  await editor.evaluate(target => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html'
        ? '<p><strong></strong></p><p>After</p>'
        : type === 'text/plain' ? '\nAfter' : '',
    } });
    target.dispatchEvent(event);
  });
  const first = editor.locator(':scope > p').first();
  await expect(first).toHaveText('');
  await first.click();
  await page.keyboard.type('Still bold');
  await expect(first.locator('strong')).toHaveText('Still bold');
  await page.keyboard.press('Control+z');
  await expect(first).toHaveText('');
  const marks = await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).child(0).marks.map((mark: any) => mark.type.name));
  expect(marks).toEqual(['strong']);
});

for (const clickTarget of ['centre', 'label'] as const) test(`pastes and edits list-first code without inventing a blank paragraph${clickTarget === 'label' ? ' from its label area' : ''}`, async ({ page }, info) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectAll());
  await editor.evaluate(target => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html'
        ? '<ul><li><pre><code>literal</code></pre></li></ul><p>After</p>'
        : type === 'text/plain' ? 'literal\nAfter' : '',
    } });
    target.dispatchEvent(event);
  });
  await expect(editor.locator('li > p')).toHaveCount(0);
  await expect(editor.locator('li > pre')).toHaveText('literal');
  const native = clickTarget === 'centre' ? await nativeCodeClickBaseline(page, editor, info) : undefined;
  await editor.locator('pre').click(clickTarget === 'label' ? { position: { x: 40, y: 24 } } : {});
  // Match the independent editing-capable native control: ordinary region
  // focus where typing works, host focus where a raw tabbable PRE cannot type.
  // Label clicks still require the plugin's explicit host-focus handoff.
  await expect(native?.role === 'code' ? editor.locator('pre') : editor).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' edited');
  await expect(editor.locator('li > pre')).toHaveText('literal edited');
  await page.keyboard.press('Control+z');
  await expect(editor.locator('li > pre')).toHaveText('literal');
});

test('normalizes representative Word, Docs, and Excel clipboard payloads in every browser engine', async ({ page }) => {
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const payloads = [
    {
      html: '<p class="MsoListParagraph" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">4. </span>Fourth</p><p class="MsoListParagraph" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">5. </span>Fifth</p>',
      text: '4. Fourth\n5. Fifth',
      source: 'microsoft-word',
    },
    {
      html: '<div id="docs-internal-guid-browser" data-docs-foo="opaque"><h2>Docs heading</h2><ul><li><strong>Docs item</strong></li></ul></div>',
      text: 'Docs heading\nDocs item',
      source: 'google-docs',
    },
    {
      html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table style="mso-number-format:General"><tr><th colspan="2">Quarter</th></tr><tr><td>North</td><td style="background-color:#ffeeaa">10</td></tr></table></body></html>',
      text: 'Quarter\nNorth\t10',
      source: 'microsoft-excel',
    },
  ];

  for (const payload of payloads) {
    await page.evaluate(() => {
      const contract = (globalThis as any).fountainBrowserTest;
      contract.clearPasteReports();
      contract.commands.commands.selectAll();
    });
    const prevented = await editor.evaluate((target, value) => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: {
        files: [],
        getData: (type: string) => type === 'text/html' ? value.html : type === 'text/plain' ? value.text : '',
      } });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }, payload);
    expect(prevented).toBe(true);
    const report = await page.evaluate(() => (globalThis as any).fountainBrowserTest.pasteReports().at(-1));
    expect(report).toMatchObject({ source: payload.source, outcome: 'inserted-rich-html' });
    if (payload.source === 'microsoft-word') {
      await expect(editor.locator('ol')).toHaveAttribute('start', '4');
      await expect(editor.locator('ol > li')).toHaveCount(2);
    } else if (payload.source === 'google-docs') {
      await expect(editor.locator('h2')).toHaveText('Docs heading');
      await expect(editor.locator('strong')).toHaveText('Docs item');
    } else {
      await expect(editor.locator('table')).toHaveCount(1);
      await expect(editor.locator('th[colspan="2"]')).toHaveText('Quarter');
      await expect(editor.locator('td').last()).toContainText('10');
    }
  }
});

test('imports an extension-defined HTML node through the schema contract', async ({ page }) => {
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectNode([2]));
  await page.waitForTimeout(0);
  const prevented = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => type === 'text/html'
          ? '<section data-browser-counter-html data-count="7"></section>'
          : 'Counter 7',
      },
    });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(page.getByRole('button', { name: 'Count 7' })).toBeVisible();
  expect(await page.evaluate(() => {
    const document = (globalThis as any).fountainBrowserTest.editor.state.doc;
    const counter = document.content.find((node: any) => node.type.name === 'browser_counter');
    return counter?.attrs.count;
  })).toBe(7);
});

test('pastes mixed nested HTML lists without flattening their hierarchy', async ({ page }) => {
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectText([1, 0], 16));
  const prevented = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => type === 'text/html'
          ? '<ul><li>Parent <strong>bold</strong><ol start="3"><li>Nested</li></ol></li><li>Sibling</li></ul>'
          : 'Parent bold\nNested\nSibling',
      },
    });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await expect(editor.locator('ul > li')).toHaveCount(2);
  await expect(editor.locator('ul > li').first().locator('strong')).toHaveText('bold');
  await expect(editor.locator('ul > li').first().locator('ol')).toHaveAttribute('start', '3');
  await expect(editor.locator('ul > li').first().locator('ol > li')).toHaveText('Nested');
});

test('wraps, indents, lifts, and exits lists through browser-visible commands and keys', async ({ page }) => {
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectTextRange([0, 0], 0, [1, 0], 6);
    return contract.commands.commands.toggleList('ordered');
  })).toBe(true);
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await expect(editor.locator('ol').first().locator(':scope > li')).toHaveCount(2);

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 1, 0, 0], 0);
    contract.view.focus();
  });
  await page.keyboard.press('Tab');
  await expect(editor.locator('ol ol')).toHaveCount(1);
  await expect(editor.locator('ol ol > li')).toContainText('Second paragraph');
  await page.keyboard.press('Shift+Tab');
  await expect(editor.locator('ol ol')).toHaveCount(0);

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 0, 0, 0], 0);
    contract.view.focus();
  });
  await page.keyboard.press('Backspace');
  await expect.poll(() => readDocumentDOMText(editor.locator(':scope > p').first())).toBe('Alpha Beta');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent
  ))).toBe('Alpha Beta');
  await expect(editor.locator(':scope > ol > li')).toHaveCount(1);
});

test('edits bidirectional and deeply nested text by logical document positions', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const bidi = schema.node('paragraph', {}, [schema.text('שלום world مرحبا')]);
    const quote = schema.node('blockquote', {}, [schema.node('paragraph', {}, [schema.text('Nested text')])]);
    const insertionIndex = editor.state.doc.childCount - 1;
    editor.dispatch(editor.state.createTransaction().replace(insertionIndex, insertionIndex, [bidi, quote]));
  });

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([3, 0], 0, 4);
    contract.view.focus();
  });
  await page.keyboard.type('Hello');
  await expect(page.locator('[data-fountain-path="3"]')).toHaveText('Hello world مرحبا');

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([4, 0, 0], 11);
    contract.view.focus();
  });
  await page.keyboard.type('!');
  await expect(page.locator('[data-fountain-path="4.0"]')).toHaveText('Nested text!');
});

test('moves a selected top-level block through native drag data', async ({ page }) => {
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectNode([0]));
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const first = editor.locator('[data-fountain-path="0"]');
  const second = editor.locator('[data-fountain-path="1"]');
  await expect(first).toHaveAttribute('draggable', 'true');
  const targetBox = await second.boundingBox();
  await first.dragTo(second, { targetPosition: { x: 8, y: Math.max(1, (targetBox?.height ?? 2) - 1) } });

  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.textContent)
  ))).toEqual(['Second paragraph', 'Alpha Beta', '', '']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.textContent)
  ))).toEqual(['Alpha Beta', 'Second paragraph', '', '']);
});

test('keeps a custom block’s native drag after the editor selects another block', async ({ page }, info) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const counter = editor.locator('[data-browser-counter]');
  await counter.evaluate(element => {
    const host = element as HTMLElement;
    host.draggable = true;
    host.addEventListener('dragstart', event => event.dataTransfer?.setData('text/plain', 'Counter from host'));
    const target = document.createElement('div');
    target.setAttribute('role', 'status');
    target.setAttribute('aria-label', 'External drop target');
    target.style.cssText = 'position:fixed;right:24px;top:100px;z-index:1000;padding:24px;border:2px dashed #4160c0;background:white;color:black';
    target.textContent = 'Drop the custom block here';
    target.addEventListener('dragover', event => event.preventDefault());
    target.addEventListener('drop', event => {
      event.preventDefault();
      target.textContent = event.dataTransfer?.getData('text/plain') ?? '';
    });
    document.body.append(target);
  });
  const original = await page.evaluate(() => {
    const { editor, commands, view } = (globalThis as any).fountainBrowserTest;
    view.focus();
    commands.commands.selectNode([0]);
    return editor.getJSON();
  });
  const first = editor.locator('[data-fountain-path="0"]');
  await expect(first).toHaveAttribute('draggable', 'true');
  await expect(counter).toHaveAttribute('draggable', 'true');
  const target = page.getByRole('status', { name: 'External drop target' });
  await counter.dragTo(target);
  await expect(target).toHaveText('Counter from host');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
  await page.screenshot({ path: info.outputPath('custom-native-drop.png') });
});

test('shows a host-replaceable drop cursor for inline text and atomic block targets', async ({ page }) => {
  const result = await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('[aria-label="Browser contract editor"]');
    const text = editor?.querySelector<HTMLElement>('[data-fountain-text-path="0.0"]');
    if (!editor || !text) throw new Error('Missing general drop-cursor text fixture.');
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'portable text');
    const bounds = text.getBoundingClientRect();
    text.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + Math.min(12, bounds.width / 2),
      clientY: bounds.top + bounds.height / 2,
      dataTransfer: transfer,
    }));
    const cursor = document.querySelector<HTMLElement>('[data-fountain-drop-cursor]');
    const inline = {
      orientation: cursor?.dataset.fountainDropCursor,
      path: cursor?.dataset.fountainDropPath,
      hidden: cursor?.hidden,
      ariaHidden: cursor?.getAttribute('aria-hidden'),
    };
    editor.dispatchEvent(new DragEvent('dragleave', { bubbles: true, relatedTarget: document.body }));
    return { inline, cleared: cursor?.hidden };
  });
  expect(result).toEqual({
    inline: { orientation: 'inline', path: '0', hidden: false, ariaHidden: 'true' },
    cleared: true,
  });

  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const index = editor.state.doc.childCount - 1;
    editor.dispatch(editor.state.createTransaction().replace(index, index, [editor.state.schema.node('horizontal_rule')]));
  });
  const block = await page.evaluate(() => {
    const editorDom = document.querySelector<HTMLElement>('[aria-label="Browser contract editor"]');
    const atom = editorDom?.querySelector<HTMLElement>('hr[data-fountain-path]');
    if (!editorDom || !atom) throw new Error('Missing general drop-cursor atom fixture.');
    const transfer = new DataTransfer();
    transfer.setData('text/html', '<p>portable</p>');
    const bounds = atom.getBoundingClientRect();
    const over = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.bottom - 1,
      dataTransfer: transfer,
    });
    atom.dispatchEvent(over);
    const cursor = editorDom.parentElement?.querySelector<HTMLElement>('[data-fountain-drop-cursor]');
    return {
      orientation: cursor?.dataset.fountainDropCursor,
      position: cursor?.dataset.fountainDropPosition,
      path: cursor?.dataset.fountainDropPath,
      hidden: cursor?.hidden,
    };
  });
  expect(block).toEqual({ orientation: 'block', position: 'before', path: expect.any(String), hidden: false });
});

test('reorders nested blocks with accessible controls, drop indicators, drag, and undo', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const quote = schema.node('blockquote', {}, [paragraph('Nested one'), paragraph('Nested two')]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [
      paragraph('Outside'), quote, paragraph('Tail'),
    ]));
  });

  const nestedTwo = page.locator('[data-fountain-path="1.1"]');
  await nestedTwo.hover();
  const controls = page.getByRole('toolbar', { name: 'Paragraph block controls' });
  await expect(controls).toBeVisible();
  await expect(controls).toHaveAttribute('data-fountain-block-path', '1.1');
  await expect(controls.getByRole('button', { name: 'Move Paragraph block before' })).toBeEnabled();
  await controls.getByRole('button', { name: 'Move Paragraph block before' }).click();
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(1).content.map((node: any) => node.textContent)
  ))).toEqual(['Nested two', 'Nested one']);
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.undo());

  await page.locator('[data-fountain-path="1.1"]').hover();
  const dragResult = await page.evaluate(() => {
    const drag = document.querySelector<HTMLElement>('[data-fountain-block-action="drag"]');
    const target = document.querySelector<HTMLElement>('[data-fountain-path="2"]');
    if (!drag || !target) throw new Error('Missing block drag fixture.');
    const transfer = new DataTransfer();
    drag.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    const bounds = target.getBoundingClientRect();
    const over = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + 4,
      clientY: bounds.top + 1,
      dataTransfer: transfer,
    });
    target.dispatchEvent(over);
    const indicator = target.dataset.fountainDropPosition;
    const drop = new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + 4,
      clientY: bounds.top + 1,
      dataTransfer: transfer,
    });
    target.dispatchEvent(drop);
    return { indicator, overPrevented: over.defaultPrevented, dropPrevented: drop.defaultPrevented };
  });
  expect(dragResult).toEqual({ indicator: 'before', overPrevented: true, dropPrevented: true });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.textContent)
  ))).toEqual(['Outside', 'Nested one', 'Nested two', 'Tail']);
  await expect(page.locator('[data-fountain-drop-position]')).toHaveCount(0);
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.undo());
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(1).content.map((node: any) => node.textContent)
  ))).toEqual(['Nested one', 'Nested two']);

  const external = await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('[data-fountain-path="0"]');
    if (!target) throw new Error('Missing untrusted-drop target.');
    const transfer = new DataTransfer();
    transfer.setData('application/x-fountain-node-path', JSON.stringify([2]));
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer });
    target.dispatchEvent(drop);
    return {
      prevented: drop.defaultPrevented,
      content: (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.textContent),
    };
  });
  expect(external).toEqual({ prevented: true, content: ['Outside', 'Nested oneNested two', 'Tail'] });
});

test('shows one structural block target across paragraphs, headings, lists, tables, media, and custom nodes', async ({ page }) => {
  test.slow();
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const instance = (globalThis as any).fountainBrowserTest.editor;
    const { schema } = instance.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const cell = (text: string) => schema.node('table_cell', {}, [paragraph(text)]);
    instance.dispatch(instance.state.createTransaction().replace(0, instance.state.doc.childCount, [
      paragraph('A deliberately long multi-line paragraph identifies the entire structural block even when browser layout wraps its words across several visible lines in the editing surface.'),
      schema.node('heading', { level: 2 }, [schema.text('Structural heading')]),
      schema.node('bullet_list', {}, [
        schema.node('list_item', {}, [paragraph('First list item')]),
        schema.node('list_item', {}, [paragraph('Second list item')]),
      ]),
      schema.node('table', {}, [
        schema.node('table_row', {}, [cell('A'), cell('B')]),
        schema.node('table_row', {}, [cell('C'), cell('D')]),
      ]),
      schema.node('image_super', {
        src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        alt: 'Reorder image', caption: 'Media block', width: '160px', height: '72px',
      }),
      schema.node('audio', { src: '/reorder-audio.mp3', title: 'Reorder audio', caption: 'Audio media block' }),
      schema.node('browser_counter', { count: 4 }),
      paragraph('Trailing target'),
    ]));
  });
  await editor.evaluate((element) => { element.style.width = '460px'; });

  const types = ['paragraph', 'heading', 'bullet_list', 'table', 'image_super', 'audio', 'browser_counter'];
  for (let index = 0; index < types.length; index += 1) {
    const block = editor.locator(`:scope > [data-fountain-path="${index}"]`);
    await block.hover();
    await expect(block).toHaveAttribute('data-fountain-node', types[index] as string);
    await expect(block).toHaveAttribute('data-fountain-block-active', 'true');
    await expect(block).not.toHaveCSS('box-shadow', 'none');
    const label = `${types[index]?.replace(/_/g, ' ')} block controls`;
    await expect(page.getByRole('toolbar', { name: new RegExp(label, 'i') })).toBeVisible();
  }
  expect((await editor.locator(':scope > [data-fountain-path="0"]').boundingBox())?.height ?? 0).toBeGreaterThan(45);

  const custom = editor.locator(':scope > [data-fountain-path="6"]');
  await custom.hover();
  const controls = page.getByRole('toolbar', { name: 'Browser Counter block controls' });
  const drag = controls.getByRole('button', { name: 'Drag Browser Counter block' });
  await drag.focus();
  await expect(custom).toHaveAttribute('data-fountain-block-handle-active', 'true');
  await drag.press('Space');
  await expect(drag).toHaveAttribute('aria-pressed', 'true');
  await expect(custom).toHaveAttribute('data-fountain-block-grabbed', 'true');
  await expect(controls).toHaveAttribute('data-fountain-block-grabbed', 'keyboard');
  await drag.press('ArrowUp');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.type.name)
  ))).toEqual(['paragraph', 'heading', 'bullet_list', 'table', 'image_super', 'browser_counter', 'audio', 'paragraph']);
  await expect(editor.locator(':scope > [data-fountain-path="5"]')).toHaveAttribute('data-fountain-block-grabbed', 'true');
  await drag.press('Escape');
  await expect(editor.locator('[data-fountain-block-grabbed]')).toHaveCount(0);

  const pointerState = await page.evaluate(() => {
    const source = document.querySelector<HTMLElement>('[data-fountain-path="5"]');
    source?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    const dragControl = document.querySelector<HTMLElement>('[data-fountain-block-action="drag"]');
    const target = document.querySelector<HTMLElement>('[data-fountain-path="1"]');
    if (!source || !dragControl || !target) throw new Error('Missing visual reorder fixture.');
    const transfer = new DataTransfer();
    dragControl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    const bounds = target.getBoundingClientRect();
    target.dispatchEvent(new DragEvent('dragover', {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: bounds.left + 20, clientY: bounds.top + 1,
    }));
    const indicator = document.querySelector<HTMLElement>('[data-fountain-block-drop-indicator]');
    return {
      sourceGrabbed: source.dataset.fountainBlockGrabbed,
      sourceDragging: source.dataset.fountainDragging,
      targetPosition: target.dataset.fountainDropPosition,
      indicatorHidden: indicator?.hidden,
      indicatorPath: indicator?.dataset.fountainDropPath,
      indicatorPosition: indicator?.dataset.fountainDropPosition,
      indicatorOutsideEditor: indicator ? !document.querySelector('[role="textbox"]')?.contains(indicator) : false,
    };
  });
  expect(pointerState).toEqual({
    sourceGrabbed: 'true',
    sourceDragging: 'true',
    targetPosition: 'before',
    indicatorHidden: false,
    indicatorPath: '1',
    indicatorPosition: 'before',
    indicatorOutsideEditor: true,
  });
});

test('replaces a DOM selection that crosses block boundaries', async ({ page }) => {
  await page.evaluate(() => {
    const wrappers = document.querySelectorAll<HTMLElement>('[data-fountain-text-path]');
    const textNode = (wrapper: HTMLElement, offset: number): { node: Node; offset: number } => {
      const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
      });
      let remaining = offset;
      let node = walker.nextNode();
      while (node) {
        const length = node.textContent?.length ?? 0;
        if (remaining <= length) return { node, offset: remaining };
        remaining -= length;
        node = walker.nextNode();
      }
      throw new Error('Unable to locate text offset.');
    };
    const start = textNode(wrappers[0] as HTMLElement, 6);
    const end = textNode(wrappers[1] as HTMLElement, 7);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  await page.keyboard.type('joined ');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await expect(editor.locator('[data-fountain-node="paragraph"]')).toHaveCount(2);
  const documentJSON = JSON.parse(await page.getByLabel('Document JSON').textContent() ?? '{}');
  expect(documentJSON.content[0].content.map((node: { text?: string }) => node.text ?? '').join('')).toBe('Alpha joined paragraph');
  expect(documentJSON.content.at(-1)).toMatchObject({ type: 'paragraph', content: [{ type: 'text', text: '' }] });
  await expect(editor.locator('[data-fountain-widget="remote"]')).toHaveCount(1);
});

test('keeps a visible editable paragraph after a terminal non-text block', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const instance = contract.editor;
    const paragraph = instance.state.schema.node('paragraph', {}, [instance.state.schema.text('Before divider')]);
    const divider = instance.state.schema.node('horizontal_rule');
    instance.dispatch(instance.state.createTransaction().replace(0, instance.state.doc.childCount, [paragraph, divider]));
  });

  expect(await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => node.type.name)
  ))).toEqual(['paragraph', 'horizontal_rule', 'paragraph']);
  const tail = editor.locator(':scope > p').last();
  await expect(tail.locator('[data-fountain-caret-placeholder]')).toHaveCount(1);
  expect((await tail.boundingBox())?.height ?? 0).toBeGreaterThan(0);

  await tail.click();
  await page.keyboard.type('Continue after divider');
  await expect(tail).toHaveText('Continue after divider');
});

test('uses Ctrl+A as an explicit all-document selection and replaces the document', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('all');
  expect(await page.evaluate(() => document.getSelection()?.toString())).toContain('Alpha');

  await page.keyboard.type('Replacement');
  await expect(editor).toHaveText('Replacement');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('text');
});

test('selects and deletes a block image through real pointer and keyboard input', async ({ page }) => {
  const inserted = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.commands.insertImage({ src: 'https://example.com/selected.png', alt: 'Selected image' });
  });
  expect(inserted).toBe(true);
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const image = editor.locator('[data-fountain-node="image_super"]');
  await editor.locator('[data-fountain-path="0"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await expect(image).toHaveAttribute('data-fountain-selected-node', 'true');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('node');

  await editor.locator('[data-fountain-path="0"]').click();
  await image.locator('img').click();
  await expect(image).toHaveAttribute('data-fountain-selected-node', 'true');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('node');

  await page.keyboard.press('Backspace');
  await expect(image).toHaveCount(0);
});

test('announces fitted image width and resizes from the visible edge without losing the original on undo', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 760 });
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.insertImage({
    src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    alt: 'Wide diagram', width: '1200px', height: '100px',
  }))).toBe(true);
  const figure = page.locator('.fountain-image');
  const image = figure.locator('img');
  const grips = figure.getByRole('slider', { name: /Resize image from/ });
  await expect(grips).toHaveCount(2);
  const width = Math.round((await image.boundingBox())!.width);
  expect(width).toBeLessThan(760);
  const checkFit = async () => {
    for (const grip of await grips.all()) {
      await expect(grip).toHaveAttribute('aria-valuenow', String(width));
      await expect(grip).toHaveAttribute('aria-valuetext', width + 'px displayed, 1200px set');
    }
  };
  await checkFit();
  await page.waitForTimeout(600); // Separate insertion from resize in history.
  await grips.last().press('ArrowLeft');
  await expect(grips.first()).toHaveAttribute('aria-valuetext', (width - 10) + 'px');
  expect(Math.round((await image.boundingBox())!.width)).toBe(width - 10);
  await grips.last().press('ControlOrMeta+z');
  await checkFit();
  await page.setViewportSize({ width: 620, height: 760 });
  const narrow = Math.round((await image.boundingBox())!.width);
  expect(narrow).toBeLessThan(width);
  await expect(grips.last()).toHaveAttribute('aria-valuetext', narrow + 'px displayed, 1200px set');
});

test('preserves relative image units through keyboard resizing, undo and drag cancellation', async ({ page }) => {
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.insertImage({
    src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    alt: 'Quarter width', width: '25%', height: '2rem',
  }))).toBe(true);
  const figure = page.locator('.fountain-image');
  const image = figure.locator('img');
  const right = figure.getByRole('slider', { name: 'Resize image from right' });
  const left = figure.getByRole('slider', { name: 'Resize image from left' });
  const bottom = figure.getByRole('slider', { name: 'Resize image height' });
  await expect(bottom).toHaveAttribute('aria-valuetext', '2rem');
  await bottom.focus();
  const initial = (await image.boundingBox())!;
  await expect(bottom).toHaveAttribute('aria-valuenow', String(Math.round(initial.height)));
  const width = Math.round(initial.width);
  expect(width).toBeGreaterThan(50);
  await right.focus();
  await expect(right).toHaveAttribute('aria-valuenow', String(width));
  await expect(right).toHaveAttribute('aria-valuetext', '25%');
  // Keep the image insertion outside the 500 ms history grouping window.
  await page.waitForTimeout(600);
  await right.press('ArrowRight');
  for (const grip of [left, right]) await expect(grip).toHaveAttribute('aria-valuetext', (width + 10) + 'px');
  await right.press('ControlOrMeta+z');
  await expect(right).toHaveAttribute('aria-valuetext', '25%');
  await expect(right).toHaveAttribute('aria-valuenow', String(width));
  await right.hover();
  const box = (await right.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + 48, box.y + 15, { steps: 3 });
  await expect(left).toHaveAttribute('aria-valuetext', /^\d+px$/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  for (const grip of [left, right]) await expect(grip).toHaveAttribute('aria-valuetext', '25%');
  await expect(bottom).toHaveAttribute('aria-valuetext', '2rem');
  expect((await image.boundingBox())!.width).toBeCloseTo(initial.width, 1);
  await page.setViewportSize({ width: 760, height: 760 });
  const narrow = Math.round((await image.boundingBox())!.width);
  expect(narrow).toBeLessThan(width);
  for (const grip of [left, right]) {
    await expect(grip).toHaveAttribute('aria-valuenow', String(narrow));
    await expect(grip).toHaveAttribute('aria-valuetext', '25%');
  }
});

test('edits, aligns, resizes, and undoes a production image through accessible controls', async ({ page }) => {
  const dataURL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  expect(await page.evaluate((src) => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.commands.insertImage({
      src,
      alt: 'Resizable image',
      caption: 'Initial caption',
      width: '360px',
      align: 'center',
    });
  }, dataURL)).toBe(true);

  const figure = page.locator('.fountain-image');
  await expect(figure).toHaveAttribute('role', 'figure');
  await figure.click();
  await expect(figure).toHaveAttribute('data-fountain-image-selected', 'true');
  const caption = figure.getByRole('textbox', { name: 'Image caption' });
  await caption.fill('A caption edited in the node view');
  await caption.press('ControlOrMeta+Enter');
  await expect.poll(() => page.evaluate(() => {
    const image = (globalThis as any).fountainBrowserTest.editor.state.doc.content.find((node: any) => node.type.name === 'image_super');
    return image?.content.map((node: any) => node.textContent).join('');
  }))
    .toBe('A caption edited in the node view');
  const richCaption = figure.locator('[data-fountain-image-caption-content]');
  await richCaption.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect.poll(() => page.evaluate(() => {
    const image = (globalThis as any).fountainBrowserTest.editor.state.doc.content.find((node: any) => node.type.name === 'image_super');
    return image?.content.map((node: any) => node.textContent).join('');
  })).toBe('A caption edited in the node view!');

  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.setImageAlignment('right'))).toBe(true);
  await expect(figure).toHaveAttribute('data-align', 'right');

  const keyboardHandle = figure.getByRole('slider', { name: 'Resize image from right' });
  await keyboardHandle.focus();
  await keyboardHandle.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.content.find((node: any) => node.type.name === 'image_super')?.attrs.width)).toBe('370px');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.content.find((node: any) => node.type.name === 'image_super')?.attrs.width)).toBe('360px');

  await figure.hover();
  const dragHandle = figure.getByRole('slider', { name: 'Resize image from left' });
  const box = await dragHandle.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await page.mouse.down();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2 - 55, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  // The square image grows on both axes while the width grip is held.
  const vertical = figure.getByRole('slider', { name: 'Resize image height' });
  const draggedHeight = Math.round((await figure.locator('img').boundingBox())!.height);
  expect(draggedHeight).toBeGreaterThan(360);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 901 })));
  await expect(figure).toHaveAttribute('data-fountain-image-resizing', 'true');
  await expect(vertical).toHaveAttribute('aria-valuenow', String(draggedHeight));
  await page.mouse.up();
  const resized = await page.evaluate(() => String((globalThis as any).fountainBrowserTest.editor.state.doc.content.find((node: any) => node.type.name === 'image_super')?.attrs.width));
  expect(Number.parseInt(resized, 10)).toBeGreaterThanOrEqual(410);
  await expect(vertical).toHaveAttribute('aria-valuenow', String(draggedHeight));
  const media = figure.locator('img');
  await expect(vertical).toHaveAttribute('aria-orientation', 'vertical');
  const original = (await media.boundingBox())!;
  await vertical.press('Shift+ArrowUp');
  expect((await media.boundingBox())!.height).toBeCloseTo(original.height - 10, 0);
  expect((await media.boundingBox())!.width).toBe(original.width);
  await vertical.press('Enter');
  await expect.poll(() => media.evaluate(image => (image as HTMLImageElement).style.height)).toBe('auto');
  await vertical.hover();
  const grip = (await vertical.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - 80, { steps: 4 });
  expect((await media.boundingBox())!.height).toBeCloseTo(original.height - 80, -1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect((await media.boundingBox())!.height).toBeCloseTo(original.height, 0);
  await vertical.press('ArrowDown');
  await vertical.dblclick();
  await expect.poll(() => media.evaluate(image => (image as HTMLImageElement).style.height)).toBe('auto');
  await page.screenshot({ path: test.info().outputPath('image-height-reset.png') });
  await expect(richCaption).toHaveText('A caption edited in the node view!');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.content
    .find((node: any) => node.type.name === 'image_super')?.attrs)).toMatchObject({ height: 'auto', width: resized });
});

test('inserts and removes a true inline image without breaking surrounding text', async ({ page }) => {
  const dataURL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  expect(await page.evaluate((src) => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 0], 5);
    return contract.commands.commands.insertInlineImage({ src, alt: 'Inline status', width: '1em', height: '1em' });
  }, dataURL)).toBe(true);
  const inline = page.locator('[data-fountain-node="inline_image"]');
  await expect(inline).toHaveAttribute('data-fountain-inline-image', 'true');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).content.map((node: any) => node.type.name)))
    .toEqual(['text', 'inline_image', 'text']);
  await inline.click();
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('node');
  await page.keyboard.press('Delete');
  await expect(inline).toHaveCount(0);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent)).toBe('Alpha Beta');
});

test('tracks and cancels browser-native image upload tasks', async ({ page }) => {
  const started = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const task = contract.startImageUpload(
      contract.editor,
      new File(['image'], 'browser.png', { type: 'image/png' }),
      {
        upload: async (_file: File, context: any) => {
          context.reportProgress(.4);
          await new Promise((resolve) => setTimeout(resolve, 40));
          return { src: 'https://cdn.example.com/browser.png', alt: 'Browser upload' };
        },
      },
    );
    (globalThis as any).browserImageUpload = task;
    return { status: task.snapshot.status, progress: task.snapshot.progress };
  });
  expect(started).toEqual({ status: 'uploading', progress: .4 });
  await expect.poll(() => page.evaluate(() => (globalThis as any).browserImageUpload.snapshot.status)).toBe('succeeded');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.content.some((node: any) => node.attrs.src === 'https://cdn.example.com/browser.png'))).toBe(true);

  const cancelled = await page.evaluate(async () => {
    const contract = (globalThis as any).fountainBrowserTest;
    const task = contract.startImageUpload(
      contract.editor,
      new File(['image'], 'cancel.png', { type: 'image/png' }),
      {
        upload: (_file: File, context: any) => new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
        }),
      },
    );
    task.completion.catch(() => undefined);
    task.cancel();
    await Promise.resolve();
    return task.snapshot.status;
  });
  expect(cancelled).toBe('cancelled');
});

import {cellRangePaintJourney} from './cell-range-paint-journey';

test('paints only rectangular cells and restores ordinary text selection',async({page},info)=>{await cellRangePaintJourney(page,info);});

test('extends and replaces a rectangular cell selection through real pointer input', async ({ page }) => {
  const inserted = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const didInsert = contract.commands.commands.insertTable({ rows: 2, columns: 2, headerRow: true });
    contract.commands.commands.selectText([1, 0, 0, 0, 0], 0);
    return didInsert;
  });
  expect(inserted).toBe(true);
  await page.locator('[data-fountain-path="1.1.1"]').click({ modifiers: ['Shift'] });
  await expect(page.locator('[data-fountain-selected-cell="true"]')).toHaveCount(4);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('cell');

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([1, 0, 0, 0, 0], 0);
    contract.view.focus();
  });
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(page.locator('[data-fountain-selected-cell="true"]')).toHaveCount(4);

  await page.keyboard.type('First cell only');
  await expect(page.locator('[data-fountain-path="1.0.0"]')).toHaveText('First cell only');
  await expect(page.locator('[data-fountain-path="1.0.1"]')).toHaveText('');
  await expect(page.locator('[data-fountain-path="1.1.0"]')).toHaveText('');
  await expect(page.locator('[data-fountain-path="1.1.1"]')).toHaveText('');
});

test('keeps mixed-format links intact through backward selection typing and history', async ({ page }, info) => {
  const original = await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const link = schema.mark('link', { href: '/guide' });
    const paragraph = schema.node('paragraph', {}, [
      schema.text('Second ', [link]), schema.text('paragraph', [schema.mark('strong'), link]), schema.text('.', [link]),
    ]);
    editor.dispatch(editor.createTransaction().replace(0, editor.state.doc.childCount, [paragraph,
      schema.node('paragraph', {}, [schema.text('\n', [link])])]));
    return editor.getJSON();
  });
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await expect(editor.locator('a[href]')).toHaveCount(1);
  await expect(paragraph.getByRole('link')).toHaveText('Second paragraph.');
  await expect(paragraph.locator('strong')).toHaveText('paragraph');
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe('Second paragraph.');
  await page.keyboard.type('Reviewed');
  await expect(paragraph).toHaveText('Reviewed');
  const changed = await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON());
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
  await expect(editor.locator('a[href]')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('mixed-link-backward-selection-and-undo.png') });
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(changed);
});

test('reaches overflowing code by keyboard and leaves it without modifying the document', async ({ page }, info) => {
  const original = await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    editor.dispatch(editor.createTransaction().replace(0, editor.state.doc.childCount, [
      schema.node('paragraph', {}, [schema.text('Before code')]),
      schema.node('code_block', { language: 'typescript' }, [schema.text('const value = "' + 'x'.repeat(220) + '";')]),
      schema.node('paragraph', {}, [schema.text('After code')]),
    ]));
    const root = document.querySelector<HTMLElement>('[aria-label="Browser contract editor"]')!;
    for (const [label, position] of [['Before editor', 'beforebegin'], ['After editor', 'afterend']] as const) {
      const button = document.createElement('button'); button.textContent = label;
      root.insertAdjacentElement(position, button);
    }
    return editor.getJSON();
  });
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Before editor', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Tab');
  const code = editor.getByRole('region', { name: 'typescript code', exact: true });
  await expect(code).toBeFocused();
  await expect.poll(() => code.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'After editor', exact: true })).toBeFocused();
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
  await page.keyboard.press('Shift+Tab');
  await expect(code).toBeFocused();
  const background = await code.evaluate(element => getComputedStyle(element).backgroundColor);
  for (let index = 0; index < 15; index += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(() => code.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(code).toBeFocused();
  await expect(code).toHaveCSS('background-color', background);
  expect(background).toBe('rgb(21, 24, 35)');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
  await page.screenshot({ path: info.outputPath('code-keyboard-focus-and-overflow.png') });
  await page.keyboard.press('Enter');
  await page.keyboard.type('// reviewed ');
  await expect(code).toContainText('// reviewed const value');
  await expect(editor.locator('[data-fountain-node="paragraph"]').first()).toHaveText('Before code');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
});

test('pastes into tab-focused code through Chromium clipboard without changing the previous paragraph', async ({ page }, info) => {
  const original = await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    editor.dispatch(editor.createTransaction().replace(0, editor.state.doc.childCount, [
      schema.node('paragraph', {}, [schema.text('Leave this paragraph alone')]),
      schema.node('code_block', { language: 'python' }, [schema.text('print(1)')]),
    ]));
    const source = document.createElement('textarea'); source.setAttribute('aria-label', 'Code clipboard source');
    source.value = '# copied\n'; document.body.prepend(source);
    return editor.getJSON();
  });
  const source = page.getByRole('textbox', { name: 'Code clipboard source', exact: true });
  await source.focus(); await source.selectText(); await page.keyboard.press('Control+c');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const code = editor.getByRole('region', { name: 'python code', exact: true });
  await code.focus(); await page.keyboard.press('Control+v');
  await expect(code).toContainText('# copied\nprint(1)');
  await expect(editor.locator('[data-fountain-node="paragraph"]')).toHaveText('Leave this paragraph alone');
  await page.screenshot({ path: info.outputPath('keyboard-code-paste-target.png') });
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(original);
});

test('fitted tables pinned at the reading end resize from their free edge', async ({ page }) => {
  for (const [dir, placement] of [['ltr', 'right'], ['rtl', 'left'], ['rtl', undefined], ['ltr', undefined]] as const) {
    const rtl = dir === 'rtl';
    await page.evaluate(({ dir, placement }) => {
      const { editor } = (globalThis as any).fountainBrowserTest;
      // With no explicit placement, the containing block pins the table.
      document.documentElement.dir = !placement && dir === 'ltr' ? 'rtl' : 'ltr';
      const { schema } = editor.state;
      const row = schema.node('table_row', {}, ['Term', 'Meaning'].map(text =>
        schema.node('table_cell', { colwidth: [180] }, [schema.node('paragraph', {}, [schema.text(text)])])));
      const table = schema.node('table', { dir, placement,
        layout: 'fixed', preferredWidth: { unit: 'percent', value: 65 } }, [row]);
      editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
    }, { dir, placement });
    const table = page.locator('table[data-fountain-path="0"]');
    const box = async () => (await table.boundingBox())!;
    const pinned = async () => { const rect = await box(); return rect.x + (rtl ? 0 : rect.width); };
    const outer = table.getByRole('separator', { name: 'Resize table width' });
    const inner = table.getByRole('separator', { name: 'Resize table column' });
    const initial = await box();
    const anchor = await pinned();
    const start = (await outer.boundingBox())!;
    expect(Math.abs(start.x + start.width / 2 - initial.x - (rtl ? initial.width : 0))).toBeLessThan(3);
    await outer.hover();
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2 + (rtl ? 40 : -40), start.y + 10, { steps: 4 });
    await page.mouse.up();
    expect(Math.abs((await box()).width - initial.width - 40)).toBeLessThan(2);
    expect(await pinned()).toBeCloseTo(anchor, 0);
    await outer.press(rtl ? 'Shift+ArrowLeft' : 'Shift+ArrowRight');
    const resized = (await box()).width;
    expect(Math.abs(resized - initial.width - 15)).toBeLessThan(2);
    const divider = (await inner.boundingBox())!.x;
    await inner.press('Shift+ArrowLeft');
    expect(Math.abs((await inner.boundingBox())!.x - divider + 25)).toBeLessThan(2);
    expect((await box()).width).toBeCloseTo(resized, 0);
    expect(await pinned()).toBeCloseTo(anchor, 0);
  }
});

test('a fitted physical table stays within the editor when a resize handle is grabbed or cancelled', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const row = schema.node('table_row', {}, [180, 540].map(width =>
      schema.node('table_cell', { colwidth: [width] }, [schema.node('paragraph', {}, [schema.text('Text')])])));
    const table = schema.node('table', { layout: 'fixed', preferredWidth: { unit: 'pt', value: 540 } }, [row]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
  });
  const table = page.locator('table[data-fountain-path="0"]');
  const container = table.locator('..');
  await container.evaluate(el => {
    el.setAttribute('data-fountain-fit-tables', '');
    Object.assign(el.style, { width: '360px', padding: '0', border: '0' });
  });
  const width = async () => (await table.boundingBox())!.width;
  expect(await width()).toBeCloseTo(360, 0);
  const handles = table.getByRole('separator');
  for (const handle of [handles.first(), handles.last()]) {
    await handle.hover();
    const start = (await handle.boundingBox())!;
    await page.mouse.down();
    await expect(table.locator('[data-fountain-resizing]')).toHaveCount(1);
    expect(await width()).toBeCloseTo(360, 0);
    await page.mouse.move(start.x - 30, start.y + start.height / 2);
    expect(await width()).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await width()).toBeCloseTo(360, 0);
  }
  await container.evaluate(el => { el.style.width = '800px'; });
  expect(await width()).toBeCloseTo(720, 0);
  await expect(table.locator('td').first()).toHaveAttribute('data-colwidth', '180');
});

test('a narrow fitted column never jumps or moves opposite the requested resize', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const row = schema.node('table_row', {}, [60, 600, 60].map(width =>
      schema.node('table_cell', { colwidth: [width] }, [schema.node('paragraph', {}, [schema.text('X')])])));
    const table = schema.node('table', { layout: 'fixed' }, [row]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
  });
  const table = page.locator('table[data-fountain-path="0"]');
  await table.locator('..').evaluate(el => {
    el.setAttribute('data-fountain-fit-tables', '');
    // Keep the block controls' gutter outside the 360px writing area.
    Object.assign(el.style, { width: '360px', boxSizing: 'content-box' });
  });
  const first = table.getByRole('separator').first();
  const second = table.getByRole('separator').nth(1);
  const width = async () => (await table.locator('td').first().boundingBox())!.width;
  const initial = await width();
  expect(initial).toBeLessThan(40);
  await first.hover();
  await page.mouse.down();
  expect(await width()).toBeCloseTo(initial, 1);
  await page.mouse.up();
  await first.press('ArrowLeft');
  await expect(table.locator('td').first()).toHaveAttribute('data-colwidth', '60');
  await second.press('ArrowRight');
  await expect(table.locator('td').last()).toHaveAttribute('data-colwidth', '60');
  await first.focus();
  const value = Number(await first.getAttribute('aria-valuenow'));
  expect(value).toBe(Math.round(initial));
  expect(Number(await first.getAttribute('aria-valuemin'))).toBeLessThanOrEqual(value);
  await first.press('ArrowRight');
  expect(Math.abs(await width() - initial - 5)).toBeLessThan(1);
  await first.press('ControlOrMeta+z');
  expect(await width()).toBeCloseTo(initial, 1);
});

test('an internal divider preserves a fitted print width and untouched columns on a wider page', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const row = schema.node('table_row', {}, [180, 360, 180].map(col =>
      schema.node('table_cell', { colwidth: [col] }, [schema.node('paragraph', {}, [schema.text('Text')])])));
    const table = schema.node('table', { layout: 'fixed', preferredWidth: { unit: 'pt', value: 540 } }, [row]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
  });
  const table = page.locator('table[data-fountain-path="0"]');
  const style = await page.addStyleTag({ content: 'table[data-fountain-path="0"] { max-width: 360px }' });
  const first = table.locator('td').first();
  const before = (await first.boundingBox())!.width;
  await table.getByRole('separator').first().press('Shift+ArrowRight');
  expect(Math.abs((await first.boundingBox())!.width - before - 25)).toBeLessThan(1);
  expect(await table.locator('td').last().getAttribute('data-colwidth')).toBe('180');
  await style.evaluate(el => (el as HTMLStyleElement).remove());
  await expect(table).toHaveAttribute('data-fountain-table-preferred-width', JSON.stringify({ unit: 'pt', value: 540 }));
  expect((await table.boundingBox())!.width).toBeCloseTo(720, 0);
});

test('fixed table edges resize the whole grid independently of internal dividers', async ({ page }) => {
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const row = schema.node('table_row', {}, ['Term', 'Meaning'].map((text, i) =>
      schema.node('table_cell', { colwidth: [i ? 260 : 180] }, [schema.node('paragraph', {}, [schema.text(text)])])));
    const table = schema.node('table', { layout: 'fixed', preferredWidth: { unit: 'percent', value: 65 } }, [row]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
  });
  const table = page.locator('table[data-fountain-path="0"]');
  const handles = table.locator('.fountain-table-cell__resize-handle');
  const width = async () => (await table.boundingBox())!.width;
  const term = async () => (await table.locator('td').first().boundingBox())!.width;
  const initial = await width();
  const original = await term();
  const checkSizes = async () => {
    await expect(handles.first()).toHaveAttribute('title', 'Resize table column');
    await expect(handles.last()).toHaveAttribute('title', 'Resize table width');
    await expect(handles.first()).toHaveCSS('cursor', 'col-resize');
    await expect(handles.last()).toHaveCSS('cursor', 'ew-resize');
    await expect(handles.first()).toHaveAttribute('aria-valuenow', String(Math.round(await term())));
    await expect(handles.last()).toHaveAttribute('aria-label', 'Resize table width');
    await expect(handles.last()).toHaveAttribute('aria-valuetext', Math.round(await width()) + ' pixels');
  };
  await handles.first().focus();
  await checkSizes();
  const grid = () => table.locator('td').evaluateAll(cells => cells.map(cell => cell.getAttribute('data-colwidth')));
  await handles.last().press('Shift+ArrowLeft');
  expect(await width()).toBeLessThan(initial - 20);
  expect(await grid()).toEqual(['180', '260']);
  await handles.last().press('ControlOrMeta+z');
  expect(await width()).toBeCloseTo(initial, 0);
  for (const [edge, target] of [[handles.first(), term], [handles.last(), width]] as const) {
    await edge.hover();
    const start = (await edge.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(start.x + 44, start.y + 10, { steps: 4 });
    await expect(edge).toBeFocused();
    expect(await term()).toBeGreaterThan(original + 5);
    await expect(edge).toHaveAttribute('aria-valuenow', String(Math.round(await target())));
    const preview = await target();
    await page.evaluate(() => {
      for (const type of ['pointermove', 'pointerup', 'pointercancel']) {
        window.dispatchEvent(new PointerEvent(type, { pointerId: 901, clientX: 12 }));
      }
    });
    expect(await target()).toBeCloseTo(preview, 0);
    if (target === term) await page.keyboard.press('Escape');
    else await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    expect(await term()).toBeCloseTo(original, 0);
    await page.mouse.up();
    expect(await width()).toBeCloseTo(initial, 0);
    expect(await term()).toBeCloseTo(original, 0);
  }
  await handles.first().press('Shift+ArrowLeft');
  expect(await term()).toBeLessThan(original - 20);
  expect(await width()).toBeCloseTo(initial, 0);
  const narrow = await term();
  await checkSizes();
  await handles.first().press('ControlOrMeta+z');
  expect(await term()).toBeCloseTo(original, 0);
  await handles.first().press('ControlOrMeta+Shift+z');
  expect(await term()).toBeCloseTo(narrow, 0);
  const authored = await grid();
  await handles.last().hover();
  const box = (await handles.last().boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + 54, box.y + 10, { steps: 4 });
  await page.mouse.up();
  expect(await width()).toBeGreaterThan(initial + 45);
  expect(await term()).toBeGreaterThan(narrow);
  expect((await term()) / await width()).toBeCloseTo(narrow / initial, 2);
  expect(await grid()).toEqual(authored);
  const current = await width();
  await checkSizes();
  const editable = (value: boolean) => page.evaluate(flag =>
    (globalThis as any).fountainBrowserTest.editor.setEditable(flag), value);
  await editable(false);
  await expect(handles).toHaveCount(0);
  expect(await width()).toBeCloseTo(current, 0);
  await editable(true);
  await expect(handles).toHaveCount(2);
  expect(await width()).toBeCloseTo(current, 0);
});

test('announces table resize values through real keyboard, pointer and history workflows', async ({ page }, info) => {
  const original = await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const cell = (text: string, colwidth: number[], colspan = 1) => schema.node('table_cell', { colwidth, colspan },
      [schema.node('paragraph', {}, [schema.text(text)])]);
    const table = schema.node('table', {}, [
      schema.node('table_row', {}, [cell('Merged columns', [150, 250], 2), cell('Neighbor', [90])]),
      schema.node('table_row', {}, [cell('Left', [150]), cell('Right', [250]), cell('Neighbor row', [90])]),
    ]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
    return editor.state.doc.toJSON();
  });
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const handle = page.locator('[data-fountain-path="0.0.0"] .fountain-table-cell__resize-handle');
  await expect(handle).toHaveAttribute('aria-valuemin', '40');
  await expect(handle).toHaveAttribute('aria-valuemax', '2000');
  await expect(handle).toHaveAttribute('aria-valuenow', '250');
  await expect(handle).toHaveAttribute('aria-valuetext', '250 pixels');
  await handle.focus();
  await expect(handle).toBeFocused();
  await handle.press('Shift+ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '275');
  await expect(handle).toBeFocused();
  await expect(page.locator('[data-fountain-path="0.1.1"] .fountain-table-cell__resize-handle')).toHaveAttribute('aria-valuenow', '275');
  await expect(page.locator('[data-fountain-path="0.1.2"] .fountain-table-cell__resize-handle')).toHaveAttribute('aria-valuenow', '90');
  await editor.press('Control+z');
  await expect(handle).toHaveAttribute('aria-valuenow', '250');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON())).toEqual(original);
  await editor.press('Control+Shift+z');
  await expect(handle).toHaveAttribute('aria-valuenow', '275');
  const resized = await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON());
  // Deliberately close the existing 500ms typing/history grouping interval.
  await page.waitForTimeout(600);
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 35, box!.y + box!.height / 2, { steps: 5 });
  await expect(handle).toHaveAttribute('aria-valuenow', '310');
  await expect(handle).toHaveAttribute('aria-valuetext', '310 pixels');
  await page.mouse.up();
  await expect(handle).toBeFocused();
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('cell');
  await expect(page.locator('[data-fountain-path="0.1.1"] .fountain-table-cell__resize-handle')).toHaveAttribute('aria-valuenow', '310');
  await editor.screenshot({ path: info.outputPath('table-resize-announced-and-committed.png') });
  await editor.press('Control+z');
  await expect(handle).toHaveAttribute('aria-valuenow', '275');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON())).toEqual(resized);
  await editor.screenshot({ path: info.outputPath('table-resize-undo-exact-document.png') });
});

test('edits merged tables, resizes columns, toggles headers, and exchanges spreadsheet grids', async ({ page }) => {
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { editor, commands } = contract;
    const { schema } = editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const cell = (text: string) => schema.node('table_cell', {}, [paragraph(text)]);
    const table = schema.node('table', {}, [
      schema.node('table_row', {}, [cell('A'), cell('B')]),
      schema.node('table_row', {}, [cell('C'), cell('D')]),
    ]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
    commands.commands.selectCells([0, 0, 0], [0, 1, 1]);
    return commands.commands.mergeTableCells();
  })).toBe(true);
  const merged = page.locator('[data-fountain-path="0.0.0"]');
  await expect(merged).toHaveAttribute('colspan', '2');
  await expect(merged).toHaveAttribute('rowspan', '2');
  await expect(merged).toContainText('ABCD');

  const resize = merged.locator('.fountain-table-cell__resize-handle');
  await expect(resize).toHaveAttribute('role', 'separator');
  await resize.press('ArrowRight');
  const width = await page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).child(0).child(0).attrs.colwidth
  ));
  expect(width).toHaveLength(2);
  expect(width[1]).toBeGreaterThanOrEqual(40);

  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.commands.splitTableCell();
  })).toBe(true);
  await expect(page.locator('[data-fountain-node="table_cell"]')).toHaveCount(4);
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 0, 0, 0, 0], 0);
    return contract.commands.commands.toggleTableHeaderRow();
  })).toBe(true);
  await expect(page.locator('th')).toHaveCount(2);

  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.commands.selectCells([0, 0, 0], [0, 1, 1]);
  })).toBe(true);
  const copied = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const values: Record<string, string> = {};
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => values[type] ?? '',
      setData: (type: string, value: string) => { values[type] = value; },
    } });
    editor.dispatchEvent(event);
    return { prevented: event.defaultPrevented, values };
  });
  expect(copied.prevented).toBe(true);
  expect(copied.values['text/plain']).toContain('\t');
  expect(copied.values['text/html']).toContain('<table>');

  const pasted = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/plain' ? '1\t2\n3\t4' : '',
    } });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(pasted).toBe(true);
  await expect(page.locator('[data-fountain-node="table_cell"], [data-fountain-node="table_header"]')).toHaveText(['1', '2', '3', '4']);
});

test('keeps normal paste while offering bounded editor-local clipboard slots', async ({ page }) => {
  const textbox = page.getByRole('textbox', { name: 'Browser contract editor' });
  await textbox.focus();
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 0], 0, 5);
  });
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Alpha');
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.clipboardHistory()?.entries[0]?.text
  ))).toBe('Alpha');

  await textbox.press('ControlOrMeta+Alt+v');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.clipboardHistory()?.open)).toBe(true);
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([1, 0], 16);
    const id = contract.clipboardHistory().entries[0].id;
    return contract.commands.commands.pasteClipboardHistoryEntry(id);
  })).toBe(true);
  await expect(page.locator('[data-fountain-path="1"]')).toHaveText('Second paragraphAlpha');

  const normalPaste = await textbox.evaluate((editor) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/plain' ? '!' : '',
    } });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(normalPaste).toBe(true);
  await expect(page.locator('[data-fountain-path="1"]')).toHaveText('Second paragraphAlpha!');
});

test('renders and types into a structural gap as a new block', async ({ page }) => {
  const selected = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.commands.commands.selectGap(12);
  });
  expect(selected).toBe(true);
  await expect(page.locator('[data-fountain-path="1"]')).toHaveAttribute('data-fountain-gap', 'before');
  await page.keyboard.type('Between');
  await expect(page.locator('[data-fountain-path="1"]')).toHaveText('Between');
  await expect(page.locator('[data-fountain-path="2"]')).toContainText('Second paragraph');
});

test('edits Lean without a mandatory server and renders transient provider diagnostics', async ({ page }) => {
  const inserted = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const result = contract.commands.commands.insertLeanBlock('example : \\forall');
    contract.view.focus();
    return result;
  });
  expect(inserted).toBe(true);
  const lean = page.locator('pre[data-language="lean"]');
  await expect(lean).toContainText('example : \\forall');
  await page.keyboard.press('Tab');
  await expect(lean).toContainText('example : ∀');
  await page.evaluate(async () => {
    await (globalThis as any).fountainBrowserTest.leanController.check();
  });
  await expect(page.locator('[data-fountain-lean-diagnostic="error"]')).toHaveText('example');
  await expect(page.locator('#document-json')).not.toContainText('Browser fixture diagnostic');
  await page.keyboard.type(' ');
  await expect(page.locator('[data-fountain-lean-diagnostic]')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return contract.editor.state.doc.content.some((node: any) => (
      node.attrs.language === 'lean' && node.textContent === 'example : ∀ '
    ));
  })).toBe(true);
});

test('keeps custom NodeViews live across updates and mapped moves while containing their DOM', async ({ page }) => {
  const counter = page.locator('[data-browser-counter]');
  await expect(counter).toHaveText('Count 0');
  await counter.click();
  await expect(counter).toHaveText('Count 1');
  expect(await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    return { ...contract.nodeViewMetrics, selection: contract.editor.state.selection.kind };
  })).toEqual({ created: 1, destroyed: 0, updates: 1, selection: 'text' });

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectNode([2]);
  });
  await expect(counter).toHaveAttribute('data-selection-hook', 'selected');

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const paragraph = contract.editor.state.schema.node('paragraph', {}, [contract.editor.state.schema.text('Leading')]);
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, 0, [paragraph]));
  });
  expect(await page.evaluate(() => {
    const selection = (globalThis as any).fountainBrowserTest.editor.state.selection;
    return { kind: selection.kind, path: selection.nodePath };
  })).toEqual({ kind: 'node', path: [3] });
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.nodeViewMetrics.created)).toBe(1);
  await counter.click();
  await expect(counter).toHaveText('Count 2');

  await counter.evaluate((element) => { (element as HTMLElement).dataset.localState = 'kept'; });
  await expect(counter).toHaveAttribute('data-local-state', 'kept');
  await counter.evaluate((element) => { element.textContent = 'Tampered'; });
  await expect(counter).toHaveText('Count 2');
  expect(await page.evaluate(() => ({ ...(globalThis as any).fountainBrowserTest.nodeViewMetrics })))
    .toEqual({ created: 2, destroyed: 1, updates: 2 });
});

test('loads the public React playground without console or page errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const heading = page.getByRole('heading', { name: 'Build a rich-text editor. Use any framework. Extend every layer.' });
  await expect(heading).toBeVisible();
  const heroLines = await heading.locator(':scope > *').evaluateAll((lines) =>
    lines.map((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      return {
        top: line.getBoundingClientRect().top,
        visualLines: range.getClientRects().length,
      };
    }),
  );
  expect(heroLines).toHaveLength(3);
  expect(heroLines.every(({ visualLines }) => visualLines === 1)).toBe(true);
  expect(heroLines[1].top).toBeGreaterThan(heroLines[0].top);
  expect(heroLines[2].top).toBeGreaterThan(heroLines[1].top);
  await expect(page.getByRole('textbox', { name: 'Rich text editor' })).toContainText('Try FountainJS in this document');
  expect(errors).toEqual([]);
});

test('publishes actionable extension authoring, conformance, and doctor guidance', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/developers.html#extensions');

  await expect(page.getByRole('heading', { name: 'Generate it, test it, diagnose the complete installation' })).toBeVisible();
  await expect(page.locator('pre').filter({ hasText: 'fountainjs-editor create-extension' })).toContainText('fountainjs-editor doctor');
  await expect(page.locator('pre').filter({ hasText: 'assertExtensionConformance' })).toContainText('expectDocumentChange: true');
  await expect(page.getByRole('link', { name: /complete authoring, compatibility, migration, and publishing contract/ }))
    .toHaveAttribute('href', 'https://github.com/eddolo/fountainjs/blob/master/docs/EXTENSIONS.md');
  await expect(page.getByRole('link', { name: /docs\/ROADMAP\.md/ })).toHaveAttribute(
    'href',
    'https://github.com/eddolo/fountainjs/blob/master/docs/ROADMAP.md',
  );
  expect(errors).toEqual([]);
});

test('pairs the optional AI demo with developer recipes for every public workflow', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/developers.html#ai-mcp');

  await expect(page.getByRole('heading', { name: 'AI proposes. The transaction system decides.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conversation history belongs to the host' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Generated media returns through ordinary uploads' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'conversation guide' })).toHaveAttribute(
    'href',
    'https://github.com/eddolo/fountainjs/blob/master/docs/AI_CONVERSATIONS.md',
  );
  await expect(page.getByRole('link', { name: 'generated-media guide' })).toHaveAttribute(
    'href',
    'https://github.com/eddolo/fountainjs/blob/master/docs/AI_GENERATED_MEDIA.md',
  );
  await expect(page.getByText('Generated-media requests exclude document content and reference assets by default.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('shows the browser-tested shared paragraph setup in the developer guide', async ({ page }, info) => {
  await page.goto('/developers.html#shared-paragraphs');
  const example = page.locator('#shared-paragraphs');
  await example.locator('summary').click();
  const source = await readFile('examples/react-app/src/shared-paragraphs.ts', 'utf8');
  expect(await example.locator('pre code').first().textContent()).toBe(source);
  await expect(example.locator('pre').last()).toContainText('sharedParagraphs({ document: ydoc, user })');
  await expect(example).toContainText('unreleased');
  await page.setViewportSize({ width: 390, height: 850 });
  await expect.poll(() => example.evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect.poll(() => example.locator('pre').evaluateAll(blocks => blocks.every(block => block.scrollWidth <= block.clientWidth))).toBe(true);
  await example.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - 190, behavior: 'instant' }));
  await page.screenshot({ path: info.outputPath('paragraphs.png') });
});

test('checks an edited large room against both V1 loaders without replacing the writer', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.goto('/developers.html#collaboration');
  await page.getByText('Compare two ways to open a trusted snapshot', { exact: false }).click();
  const example = page.getByRole('region', { name: 'Try a large shared document' });
  const writer = example.getByRole('textbox', { name: 'Local shared document' });
  await expect(writer).toHaveCount(0);
  // Capture ordering instead of relying on a machine-specific time budget.
  await example.evaluate(region => {
    let frame = false;
    const watch = () => {
      if (region.querySelector('.dev-snapshot__editor p')) frame = true;
      else requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message) {
      if (message?.bytes instanceof Uint8Array && typeof message.expected === 'string') {
        region.setAttribute('data-frame-before-check', String(frame));
        Worker.prototype.postMessage = post;
      }
      return Reflect.apply(post, this, arguments);
    };
  });
  await example.getByRole('button', { name: 'Open 5,000 paragraphs' }).click();
  const status = example.getByRole('status');
  await expect(status).toContainText('Both readers matched', { timeout: 15000 });
  await expect(example).toHaveAttribute('data-frame-before-check', 'true');
  await expect(example.locator('dd')).toHaveCount(2);
  for (const value of await example.locator('dd').allTextContents()) {
    const match = /^(\d+\.\d) msReplay (\d+\.\d) ms \+ setup (\d+\.\d) ms$/.exec(value);
    expect(match).toBeTruthy();
    const [total, replay, setup] = match!.slice(1).map(Number);
    expect(Math.abs(total - replay - setup)).toBeLessThan(0.16);
  }
  const comparison = page.getByRole('region', { name: 'Opening a fully mounted document' });
  const report = JSON.parse(await readFile('docs/yjs-matched-d7176dab.json', 'utf8'));
  expect(report.fountainCommit).toBe('d7176dab14f1fc77cd85b47929a496cefb1baa11');
  await expect(comparison).toContainText('a second editor received the edit');
  for (const key of ['retained', 'trusted', 'tiptap']) expect(report.results[key].firstEditPeerBytes).toBeGreaterThan(0);
  for (const digest of [report.fountainRuntime, report.harness]) expect(digest).toMatch(/^[a-f0-9]{64}$/);
  const { results } = report;
  await expect(comparison).toContainText(report.fountainCommit.slice(0, 8));
  const downloaded = page.waitForEvent('download');
  await comparison.getByRole('link', { name: 'Download benchmark data (JSON)' }).click();
  expect(JSON.parse(await readFile(await (await downloaded).path(), 'utf8'))).toEqual(report);
  await comparison.getByText('Compare opening stages and snapshot sizes').click();
  const measure = comparison.getByRole('combobox', { name: 'Measure' });
  for (const metric of ['apply', 'modelAndMount', 'openLayout', 'bytes']) {
    await measure.selectOption(metric);
    const expected = ['retained', 'trusted', 'tiptap'].map(key => results[key]);
    await expect(comparison.locator('dd')).toHaveText(expected.map(row => {
      if (metric === 'bytes') return row.bytes.toLocaleString('en-US') + ' bytes';
      const timings = row.runs.slice(2).map((sample: Record<string, number>) => sample[metric]).sort((a: number, b: number) => a - b);
      expect(timings).toHaveLength(10);
      return ((timings[4] + timings[5]) / 2).toFixed(2) + ' ms';
    }));
  }
  for (const [key, name] of [['retained', 'stock Yjs'], ['trusted', 'trusted V1'], ['tiptap', 'Tiptap 2.27.3']]) {
    const cells = comparison.getByRole('row').filter({ hasText: name }).getByRole('cell');
    for (const [index, metric] of ['openThroughLayout', 'editThroughLayout'].entries()) {
      const sorted = results[key].runs.slice(2).map((run: Record<string, number>) => run[metric]).sort((a: number, b: number) => a - b);
      expect(sorted).toHaveLength(10);
      await expect(cells.nth(index).locator('strong')).toHaveText(((sorted[4] + sorted[5]) / 2).toFixed(2));
      await expect(cells.nth(index).locator('small')).toHaveText(sorted[0].toFixed(2) + ' to ' + sorted[9].toFixed(2));
    }
  }
  await comparison.locator('table').screenshot({ path: info.outputPath('opening-ranges.png') });
  await expect(status).toContainText('5,000 blocks');
  await expect(writer.locator('p').first()).toHaveText('Paragraph 1');
  await expect.poll(() => writer.locator('p').count()).toBeLessThan(100);
  const host = example.locator('.dev-snapshot__editor');
  await host.evaluate(element => element.scrollTop = element.scrollHeight);
  const tail = writer.locator('p[data-fountain-path="4999"]');
  await expect(tail).toHaveText('Paragraph 5000');
  await tail.click();
  await page.keyboard.press('End');
  // Start a real comparison without moving the caret. The newer edit must
  // invalidate its reply, even if the previous snapshot matched exactly.
  const check = example.getByRole('button', { name: 'Check current snapshot' });
  await check.evaluate(button => (button as HTMLButtonElement).click());
  await expect(status).toContainText('You can keep editing');
  await page.keyboard.insertText(' revised');
  await expect(tail).toHaveText('Paragraph 5000 revised');
  await expect(status).toContainText('Document changed', { timeout: 15000 });
  await expect(example.locator('dd')).toHaveText(['Pending', 'Pending']);
  await example.getByRole('button', { name: 'Check current snapshot' }).click();
  await expect(status).toContainText('Both readers matched', { timeout: 15000 });
  await expect(tail).toHaveText('Paragraph 5000 revised');
  await example.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await example.screenshot({ path: info.outputPath('readers.png') });
  await tail.click();
  await page.keyboard.press('Control+z');
  await expect(tail).toHaveText('Paragraph 5000');
  // The undone insertion is still available for redo in the writer.
  await check.click();
  await expect(status).toContainText('Both readers matched', { timeout: 15000 });
  await tail.click();
  await page.keyboard.press('Control+Shift+z');
  await expect(tail).toHaveText('Paragraph 5000 revised');
  await page.setViewportSize({ width: 390, height: 1050 });
  await expect.poll(() => example.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await example.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await example.screenshot({ path: info.outputPath('narrow.png') });
  await expect(status).toContainText('Document changed');
  await expect.poll(() => comparison.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const breakdown = comparison.locator('.dev-room-breakdown');
  await breakdown.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await breakdown.screenshot({ path: info.outputPath('breakdown.png') });
  await comparison.getByText('Reproduce the comparison', { exact: true }).click();
  await expect(comparison.getByText(report.fountainCommit, { exact: true })).toBeVisible();
  await expect(comparison.locator('pre').last()).toContainText('--trusted-v1 --layout');
  await expect.poll(() => comparison.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await comparison.screenshot({ path: info.outputPath('comparison.png') });
});

for (const sample of ['Bold text', 'Mixed formatting']) {
  test(`reopens a formatted large room after typing in a bold run (${sample})`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 1050 });
    await page.goto('/developers.html#collaboration');
    await page.getByText('Compare two ways to open a trusted snapshot', { exact: false }).click();
    const panel = page.getByRole('region', { name: 'Try a large shared document' });
    await panel.getByRole('combobox', { name: 'Sample' }).selectOption({ label: sample });
    await expect.poll(() => panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Open 5,000 paragraphs' }).click();
    const status = panel.getByRole('status');
    await expect(status).toContainText('Both readers matched', { timeout: 30000 });
    await expect(status).toContainText('5,000 blocks');
    const first = panel.getByRole('textbox').locator('p').first();
    const bold = first.locator('strong');
    await expect(bold).toHaveText('Paragraph 1');
    await bold.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.insertText('X');
    await expect(bold).toHaveText('PXaragraph 1');
    await expect(status).toContainText('Document changed');
    await panel.getByRole('button', { name: 'Check current snapshot' }).click();
    await expect(status).toContainText('Both readers matched', { timeout: 30000 });
    await expect(bold).toHaveText('PXaragraph 1');
    if (sample === 'Mixed formatting') await expect(first.locator('em')).toHaveText('revised draft');
    await expect.poll(() => panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await panel.screenshot({ path: info.outputPath('formatted-room.png') });
    await bold.click();
    await page.keyboard.press('Control+z');
    await expect(bold).toHaveText('Paragraph 1');
    if (sample === 'Mixed formatting') {
      await page.setViewportSize({ width: 1280, height: 1050 });
      const italic = first.locator('em');
      await italic.click();
      await page.keyboard.type('xyz');
      const changed = await italic.innerText();
      expect(changed).toMatch(/^.+xyz.+$/);
      expect(changed.replace('xyz', '')).toBe('revised draft');
      await expect(first).toHaveText('Paragraph 1 — Review the ' + changed + ' before sharing.');
      // Walk from inside the italic run to its final character, then
      // continue typing where the regular text begins.
      for (let i = changed.indexOf('xyz') + 3; i < changed.length; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.type('!!');
      await expect(italic).toHaveText(changed + '!!');
      await expect(first).toHaveText('Paragraph 1 — Review the ' + changed + '!! before sharing.');
      await panel.getByRole('button', { name: 'Check current snapshot' }).click();
      await expect(status).toContainText('Both readers matched', { timeout: 30000 });
      await expect(italic).toHaveText(changed + '!!');
      await expect(bold).toHaveText('Paragraph 1');
    }
  });
}

test('shows verified room setup before the legacy collaboration recipe', async ({ page }, info) => {
  await page.goto('/developers.html#collaboration');
  await expect(page.getByRole('heading', { name: 'New rooms in 0.5.0-beta.1' })).toBeVisible();
  await expect(page.getByText('Version 0.4.0-beta.2 uses XML.', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: '0.5 beta release notes' })).toHaveAttribute(
    'href', 'https://github.com/eddolo/fountainjs/releases/tag/v0.5.0-beta.1',
  );
  const setup = page.locator('pre').filter({ hasText: 'const bound = await openYjsRoom' });
  await expect(setup).toBeVisible();
  await expect(setup).toContainText('createProvider(bound.document, bound.lease)');
  await setup.screenshot({ path: info.outputPath('verified-room-recipe.png') });
  const cached = page.locator('details').filter({ hasText: 'Compare two ways to open a trusted snapshot' });
  await expect(cached.locator('pre.dev-code')).toBeHidden();
  await cached.locator(':scope > summary').click();
  await expect(cached.locator('pre.dev-code')).toContainText('openTrustedYjsSnapshotV1(bytes)');
  await expect(cached).toContainText('Never pass uploads, live deltas or V2 data');
  await cached.screenshot({ path: info.outputPath('cached-room.png') });
  await cached.locator(':scope > summary').click();
  await page.getByRole('link', { name: 'room rollout checklist' }).click();
  await expect(page).toHaveURL(/#retained-room-rollout$/);
  const rollout = page.getByRole('region', { name: 'Roll out retained collaboration' });
  await expect(rollout.getByRole('heading')).toBeInViewport();
  await expect(rollout.getByRole('listitem')).toHaveCount(3);
  await rollout.screenshot({ path: info.outputPath('retained-room-rollout.png') });
  const legacy = page.locator('details').filter({ hasText: 'Show the explicit XML compatibility example' });
  await expect(legacy.locator('summary')).toBeVisible();
  await expect(legacy.locator('pre')).toBeHidden();
  await legacy.locator('summary').click();
  await expect(legacy.locator('pre')).toContainText('createYjsCollaborationExtension');
  await expect(legacy.locator('pre')).toContainText('fountainjs-editor/yjs/legacy');
  await expect(legacy.locator('pre')).toBeVisible();
});

test('keeps headline phrases together and makes full-page navigation explicit', async ({ page }) => {
  await page.goto('/');
  const primary = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(primary.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(primary.getByRole('link', { name: 'Demos', exact: true }).locator('.site-page-link__arrow')).toBeVisible();
  await expect(primary.getByRole('link', { name: 'Developers', exact: true }).locator('.site-page-link__arrow')).toBeVisible();

  const collaborationPhrase = page.getByRole('heading', { name: 'Two editors. One convergent document.' }).locator('.keep-together');
  const modularityPhrase = page.getByRole('heading', { name: 'Start with a working editor. Change only what you need.' }).locator('.keep-together');
  expect(await collaborationPhrase.evaluate((element) => element.getClientRects().length)).toBe(1);
  expect(await modularityPhrase.evaluate((element) => element.getClientRects().length)).toBe(1);

  await page.goto('/demos.html');
  const demosNavigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(demosNavigation.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expect(demosNavigation.getByRole('link', { name: 'Demos', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(demosNavigation.getByRole('link', { name: 'Developers', exact: true })).toBeVisible();

  await page.goto('/developers.html');
  const developerNavigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(developerNavigation.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expect(developerNavigation.getByRole('link', { name: 'Demos', exact: true })).toBeVisible();
  await expect(developerNavigation.getByRole('link', { name: 'Developers', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('uses package-backed mentions, emoji, typography, and live counting in the public React playground', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const count = page.locator('.fountain-character-count');
  await expect(count).toBeVisible();
  await expect(count).toHaveAttribute('aria-live', 'polite');
  const before = Number((await count.textContent())?.match(/\d+/)?.[0] ?? 0);

  const firstParagraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await firstParagraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('@a');

  const mentionMenu = page.locator('.fountain-suggestion-menu[aria-label="Mention a person or topic"]');
  await expect(mentionMenu).toBeVisible();
  await expect(editor.locator('[data-fountain-suggestion-query="@"]')).toHaveText('@a');
  await expect(mentionMenu.getByRole('option')).toHaveCount(3);
  const mentionListboxId = await mentionMenu.getByRole('listbox').getAttribute('id') ?? '';
  await expect(editor).not.toHaveAttribute('aria-expanded');
  await expect(editor).toHaveAttribute('aria-autocomplete', 'list');
  await expect(editor).toHaveAttribute('aria-controls', mentionListboxId);
  await expect(mentionMenu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await expect(editor).toHaveAttribute('aria-activedescendant', await mentionMenu.getByRole('option').first().getAttribute('id') ?? '');
  await page.keyboard.press('ArrowDown');
  await expect(mentionMenu.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(editor).toHaveAttribute('aria-activedescendant', await mentionMenu.getByRole('option').nth(1).getAttribute('id') ?? '');
  await page.keyboard.press('Enter');
  await expect(mentionMenu).toHaveCount(0);
  await expect(editor).not.toHaveAttribute('aria-autocomplete');
  await expect(editor).not.toHaveAttribute('aria-controls');
  const mention = editor.locator('[data-fountain-mention="true"]').last();
  await expect(mention).toHaveText('@Grace Hopper');
  await expect(mention).toHaveAttribute('data-id', 'grace');
  await expect(mention).toHaveAttribute('data-kind', 'person');

  await page.keyboard.type(':rock');
  const emojiMenu = page.locator('.fountain-suggestion-menu[aria-label="Choose an emoji"]');
  await expect(emojiMenu).toBeVisible();
  await expect(editor.locator('[data-fountain-suggestion-query=":"]')).toHaveText(':rock');
  await expect(emojiMenu.getByRole('option')).toHaveCount(1);
  await expect(emojiMenu.getByRole('option')).toContainText('rocket');
  const menuBounds = await emojiMenu.boundingBox();
  const viewport = page.viewportSize();
  expect(menuBounds).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect((menuBounds?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((menuBounds?.x ?? 0) + (menuBounds?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect((menuBounds?.y ?? -1)).toBeGreaterThanOrEqual(0);
  expect((menuBounds?.y ?? 0) + (menuBounds?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  await page.keyboard.press('Enter');
  const emoji = editor.locator('[data-fountain-emoji="true"]').last();
  await expect(emoji).toContainText('🚀');
  await expect(emoji).toHaveAttribute('data-name', 'rocket');

  await page.keyboard.type('--');
  const createdParagraph = editor.locator('[data-fountain-node="paragraph"]').nth(1);
  await expect(createdParagraph).toContainText('@Grace Hopper 🚀 —');
  await expect.poll(async () => Number((await count.textContent())?.match(/\d+/)?.[0] ?? 0)).toBeGreaterThan(before);
});

test('runs grouped default and product slash commands in the public React playground', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstParagraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await firstParagraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/heading 2');

  const menu = page.locator('.fountain-slash-command-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option')).toHaveCount(1);
  await expect(menu.getByRole('option')).toContainText('Heading 2');
  await expect(editor).toHaveAttribute('aria-controls', await menu.getByRole('listbox').getAttribute('id') ?? 'missing');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(editor.locator('h2').last()).toBeAttached();

  await page.reload();
  const freshEditor = page.getByRole('textbox', { name: 'Rich text editor' });
  const freshParagraph = freshEditor.locator('[data-fountain-node="paragraph"]').first();
  await freshParagraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/callout');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await expect(menu.getByText('Product', { exact: true })).toBeVisible();
  await menu.getByRole('option').click();
  await expect(freshEditor.locator('.demo-callout').last()).toContainText('A custom node supplied by the demo extension.');
});

test('keeps the active option visible while wrapping through public slash suggestions', async ({ page }, info) => {
  await suggestionScrollJourney(page, info);
});

test('lets Tab leave the editor when public emoji suggestions close', async ({ page }, info) => {
  await suggestionTabJourney(page, info);
});

test('dismisses suggestions when the public playground gives an outside field focus', async ({ page }, info) => {
  await page.goto('/');
  await page.getByText('Optional AI review examples', { exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Message', exact: true });
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const menu = page.getByRole('listbox', { name: 'Insert a block or run a command' });
  await editor.locator('[data-fountain-node="paragraph"]').last().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  await expect(menu.getByRole('option', { name: /Heading 2/ })).toBeVisible();
  const paragraph = editor.locator('[data-fountain-node="paragraph"]').last();
  await expect(paragraph).toHaveText('/head');
  await expect(editor).toHaveAttribute('aria-activedescendant');

  await field.click();
  await expect(field).toBeFocused();
  await expect(menu).toHaveCount(0);
  for (const name of ['aria-controls', 'aria-autocomplete', 'aria-activedescendant']) {
    await expect(editor).not.toHaveAttribute(name);
  }
  await page.keyboard.type('Keep this outside the manuscript.');
  await expect(field).toHaveValue('Keep this outside the manuscript.');
  await expect(paragraph).toHaveText('/head');
  await page.screenshot({ path: info.outputPath('suggestions-dismissed-outside-editor.png') });

  await paragraph.click();
  await page.keyboard.press('End');
  await expect(menu).toHaveCount(0);
  await page.keyboard.type('ing 2');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(editor).toBeFocused();
  await page.keyboard.type('Methods');
  await expect(editor.getByRole('heading', { level: 2, name: 'Methods', exact: true })).toBeVisible();
});

test('accepts formatted mention and slash queries with native selection and undo', async ({ page }, info) => {
  await formattedSuggestionJourney(page, info);
});

for (const horizontal of [false, true]) test(`reveals the typing caret inside nested scrollers without stealing host focus: ${horizontal ? 'horizontal' : 'wrapped'}`, async ({ page }, info) => {
  await nestedCaretJourney(page, info, horizontal);
});

test('leaves IME candidate keys alone while the public slash menu is open', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await editor.locator('[data-fountain-node="paragraph"]').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/heading');
  const menu = page.locator('.fountain-slash-command-menu');
  const options = menu.getByRole('option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(1)).toContainText('Heading 2');
  const before = await editor.innerText();
  const headingsBefore = await editor.locator('h2').count();
  const selected = await editor.getAttribute('aria-activedescendant');
  expect(selected).toBeTruthy();

  const prevented = await editor.evaluate(element => {
    const key = (name: string, isComposing = false, legacy = false) => {
      const event = new KeyboardEvent('keydown', { key: name, isComposing, bubbles: true, cancelable: true });
      if (legacy) Object.defineProperty(event, 'keyCode', { value: 229 });
      return !element.dispatchEvent(event);
    };
    const composingArrow = key('ArrowDown', true);
    const legacyEnter = key('Enter', false, true);
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const duringSession = ['ArrowDown', 'Enter', 'Escape', 'Backspace'].map(name => key(name));
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));
    return { composingArrow, legacyEnter, duringSession };
  });
  expect(prevented).toEqual({ composingArrow: false, legacyEnter: false, duringSession: [false, false, false, false] });
  await expect(menu).toBeVisible();
  expect(await editor.innerText()).toBe(before);
  await expect(editor).toHaveAttribute('aria-activedescendant', selected!);
  await menu.screenshot({ path: info.outputPath('slash-menu-after-ime-keys.png') });

  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(editor.locator('h2')).toHaveCount(headingsBefore + 1);
});

test('runs accessible bubble and floating menus in the public React playground', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstText = editor.locator('[data-fountain-text-path]').first();
  await firstText.click();
  await firstText.evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text) throw new Error('Expected editor text.');
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, Math.min(10, text.textContent?.length ?? 0));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  const bubble = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(bubble).toBeVisible();
  await expect(bubble.getByRole('button')).toHaveCount(4);
  // Exercise a host-supplied control inside the real contextual toolbar.
  await bubble.evaluate(element => {
    const input = element.ownerDocument.createElement('input');
    input.setAttribute('aria-label', 'Selection label');
    input.value = 'Annotation';
    input.tabIndex = 0;
    element.prepend(input);
  });
  const field = bubble.getByRole('textbox', { name: 'Selection label' });
  await field.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(1);
  await page.keyboard.press('End');
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe('Annotation'.length);
  const actions = bubble.getByRole('button');
  await bubble.evaluate(element => element.setAttribute('dir', 'rtl'));
  await actions.first().focus();
  await field.evaluate(element => element.remove());
  await page.keyboard.press('ArrowLeft');
  await expect(actions.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(actions.first()).toBeFocused();
  await bubble.screenshot({ path: info.outputPath('contextual-toolbar-rtl-focus.png') });
  await bubble.evaluate(element => element.removeAttribute('dir'));
  await bubble.getByRole('button', { name: 'Bold selection' }).click();
  await expect(editor.locator('strong').first()).toContainText('Try Founta');

  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await paragraph.click();
  await paragraph.locator('[data-fountain-text-path]').last().evaluate((wrapper) => {
    const range = document.createRange();
    range.selectNodeContents(wrapper);
    range.collapse(false);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Enter');
  const floating = page.getByRole('toolbar', { name: 'Empty block actions' });
  await expect(floating).toBeVisible();
  await expect(floating.getByRole('button')).toHaveCount(3);
  await floating.getByRole('button', { name: 'Use heading 2' }).click();
  await expect(editor.locator('h2').last()).toBeAttached();
});

test('enters contextual toolbars directly with the keyboard and returns to the selection', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  const firstText = editor.locator('[data-fountain-text-path]').first();
  await firstText.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const before = await page.evaluate(() => document.getSelection()?.toString());
  expect(before).toContain('Try FountainJS');
  const bubble = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  await expect(bubble).toBeVisible();
  await page.keyboard.press('Alt+F10');
  const bold = bubble.getByRole('button', { name: 'Bold selection' });
  await expect(bold).toBeFocused();
  await expect(bubble).toHaveAttribute('aria-keyshortcuts', 'Alt+F10');

  await bold.evaluate(element => {
    const hidden = document.createElement('button');
    hidden.textContent = 'Unavailable action';
    hidden.style.display = 'none';
    element.after(hidden);
  });
  await page.keyboard.press('ArrowRight');
  const italic = bubble.getByRole('button', { name: 'Italic selection' });
  await expect(italic).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor.locator('em').first()).toHaveText(before!);
  await page.screenshot({ path: info.outputPath('keyboard-contextual-selection.png') });
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(editor).toBeFocused();
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe(before);

  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  const floating = page.getByRole('toolbar', { name: 'Empty block actions', exact: true });
  await expect(floating).toBeVisible();
  await page.keyboard.press('Alt+F10');
  await expect(floating.getByRole('button', { name: 'Use paragraph' })).toBeFocused();
  // Isolate the browser's IME flag without depending on an installed keyboard.
  const composingEscape = await floating.evaluate(element => element.querySelector('button')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true })));
  expect(composingEscape).toBe(true);
  await expect(floating).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(floating).toHaveCount(0);
  await expect(editor).toBeFocused();
});

for (const mode of ['shadow', 'frame'] as const) {
  test(`keeps contextual menu focus and placement inside its embedded host: ${mode}`, async ({ page }, info) => {
    await page.goto(`/contextual-menu-host.html?${mode}`);
    const host = mode === 'frame' ? page.frameLocator('iframe') : page.locator('#host');
    const editor = host.getByRole('textbox', { name: 'Embedded document' });
    const first = editor.getByText('Review this plan', { exact: true });
    const selection = host.getByRole('toolbar', { name: 'Selection actions' });
    // The narrow iframe wraps on some system fonts. Exercise that layout
    // deliberately and select the document, independent of line boundaries.
    if (mode === 'frame') await editor.evaluate(element => {
      element.style.fontSize = '21px';
      // Force the toolbar up against its max-width even with narrow system fonts.
      const style = element.ownerDocument.createElement('style');
      style.textContent = '.fountain-context-menu { width: 280px }';
      element.ownerDocument.head.append(style);
    });
    await first.click();
    await page.keyboard.press(mode === 'shadow' ? 'Control+End' : 'Control+Home');
    await page.keyboard.press(mode === 'shadow' ? 'Control+Shift+Home' : 'Control+Shift+End');
    await expect(selection).toBeVisible();
    const placement = await selection.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const viewport = element.ownerDocument.documentElement;
      return { right: rect.right, bottom: rect.bottom, width: viewport.clientWidth, height: viewport.clientHeight };
    });
    expect(placement.right).toBeLessThanOrEqual(placement.width - 7);
    expect(placement.bottom).toBeLessThanOrEqual(placement.height - 7);

    await page.keyboard.press('Alt+F10');
    await expect(selection.getByRole('button', { name: 'Bold selection' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(selection.getByRole('button', { name: 'Italic selection' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(editor.locator('em')).toHaveText('Review this plan');
    await expect(editor).toHaveText('Review this plan');
    await selection.screenshot({ path: info.outputPath('embedded-selection-toolbar.png') });
    await page.keyboard.press('Escape');
    await expect(selection).toHaveCount(0);
    await expect(editor).toBeFocused();

    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    const floating = host.getByRole('toolbar', { name: 'Empty block actions' });
    await expect(floating).toBeVisible();
    await page.keyboard.press('Alt+F10');
    await expect(floating.getByRole('button', { name: 'Use heading' })).toBeFocused();
    const other = host.getByRole('button', { name: 'Other work' });
    await other.focus();
    await expect(other).toBeFocused();
    await expect(floating).toHaveCount(0);
    await editor.focus();
    await expect(floating).toBeVisible();
    const outside = page.getByRole('button', { name: 'Outside the editor host' });
    await outside.focus();
    await expect(floating).toHaveCount(0);
    await expect(outside).toBeFocused();
    await editor.focus();
    await expect(floating).toBeVisible();
    await page.keyboard.press('Alt+F10');
    await page.keyboard.press('Enter');
    await expect(editor.getByRole('heading', { level: 2 })).toHaveText('');
    await expect(editor.locator('p em')).toHaveText('Review this plan');
  });
}

test('skips unavailable host controls during public toolbar keyboard navigation', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Use compact toolbar' }).click();
  const toolbar = page.getByRole('toolbar', { name: 'Compact writing toolbar' });
  const first = toolbar.getByRole('button', { name: 'Highlight' });
  const next = toolbar.getByRole('button', { name: 'Strong emphasis' });
  await first.evaluate(control => {
    const slot = control.ownerDocument.createElement('div');
    slot.innerHTML = `<div hidden><button>Hidden action</button></div>
      <div style="display:none"><button>Collapsed action</button></div>
      <div inert><button>Inactive action</button></div>
      <div aria-hidden="true"><button>Hidden from accessibility tree</button></div>
      <fieldset disabled><button tabindex="0">Disabled action</button></fieldset>
      <div role="toolbar" aria-label="Host-owned toolbar"><button>Nested action</button></div>`;
    control.after(slot);
  });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(next).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  const nested = toolbar.getByRole('button', { name: 'Nested action' });
  await nested.focus();
  await page.keyboard.press('Home');
  await expect(nested).toBeFocused();
  await next.focus();
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await toolbar.evaluate(element => { element.style.direction = 'rtl'; });
  await page.keyboard.press('ArrowLeft');
  await expect(next).toBeFocused();
  await toolbar.screenshot({ path: info.outputPath('toolbar-keyboard-focus.png') });
});

test('composes and keyboard-navigates the public toolbar by stable group and action IDs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Use compact toolbar' }).click();

  const toolbar = page.getByRole('toolbar', { name: 'Compact writing toolbar' });
  await expect(toolbar).toBeVisible();
  expect(await toolbar.locator('[data-fountain-toolbar-group]').evaluateAll((groups) => groups.map((group) => group.getAttribute('data-fountain-toolbar-group')))).toEqual([
    'marks', 'block-types', 'history',
  ]);
  await expect(toolbar.locator('[data-fountain-toolbar-group="marks"]')).toHaveAttribute('aria-label', 'Essential formatting');
  expect((await toolbar.locator('[data-fountain-toolbar-group="marks"] [data-fountain-toolbar-action]').evaluateAll((actions) => actions.map((action) => action.getAttribute('data-fountain-toolbar-action')))).slice(0, 4)).toEqual([
    'highlight', 'bold', 'italic', 'underline',
  ]);
  await expect(toolbar.locator('[data-fountain-toolbar-action="strike"]')).toHaveCount(0);

  const highlight = toolbar.getByRole('button', { name: 'Highlight' });
  const strong = toolbar.getByRole('button', { name: 'Strong emphasis' });
  await highlight.focus();
  await page.keyboard.press('ArrowRight');
  await expect(strong).toBeFocused();

  const firstText = page.getByRole('textbox', { name: 'Rich text editor' }).locator('[data-fountain-text-path]').first();
  await firstText.evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text) throw new Error('Expected editor text.');
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, Math.min(5, text.textContent?.length ?? 0));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await strong.click();
  await expect(page.getByRole('textbox', { name: 'Rich text editor' }).locator('strong').first()).toContainText('Try F');
});

test('applies the complete text-style suite through the public React toolbar', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstText = editor.locator('[data-fountain-text-path]').first();
  await firstText.evaluate((wrapper) => {
    const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    if (!first) throw new Error('Expected editor text.');
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(first, Math.min(6, first.textContent?.length ?? 0));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  await page.getByRole('button', { name: 'Text styles' }).click();
  await page.getByLabel('Font family').fill('Atkinson Hyperlegible, sans-serif');
  await page.getByRole('button', { name: 'Apply font' }).click();
  await page.getByLabel('Font size').fill('20px');
  await page.getByRole('button', { name: 'Apply size' }).click();
  await page.getByLabel('Character spacing').fill('-0.5pt');
  await page.getByRole('button', { name: 'Apply spacing' }).click();
  await page.getByLabel('Line height').fill('1.8');
  await page.getByRole('button', { name: 'Apply line height' }).click();
  await page.getByLabel('Text colour').fill('#123456');
  await page.getByRole('button', { name: 'Apply colour' }).click();
  await page.getByLabel('Background colour').fill('#fedcba');
  await page.getByRole('button', { name: 'Apply background' }).click();

  await expect(editor.locator('[style*="font-family"]').first()).toBeVisible();
  await expect(editor.locator('[style*="font-size: 20px"], [style*="font-size:20px"]').first()).toBeVisible();
  await expect(editor.locator('[style*="line-height: 1.8"], [style*="line-height:1.8"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Apply font' })).toBeHidden();
  const jsonTab = page.locator('.format-tabs').getByRole('button', { name: 'json' });
  const exportCode = page.locator('.studio__export pre code');
  await jsonTab.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await jsonTab.click();
  await expect(jsonTab).toHaveClass(/active/);
  await expect(exportCode).toContainText('"type": "doc"');
  const json = JSON.parse(await exportCode.textContent() ?? '{}');
  const leaves: Array<{ text?: string; marks?: Array<{ type: string; attrs?: Record<string, unknown> }> }> = [];
  const visit = (node: { content?: unknown[]; text?: string; marks?: Array<{ type: string; attrs?: Record<string, unknown> }> }) => {
    if (node.text !== undefined) leaves.push(node);
    (node.content ?? []).forEach((child) => visit(child as typeof node));
  };
  visit(json);
  const styled = leaves.find((leaf) => leaf.marks?.some((mark) => mark.type === 'font_family'));
  expect(styled?.text).toBe('Try Fo');
  expect(Object.fromEntries((styled?.marks ?? []).map((mark) => [mark.type, mark.attrs]))).toMatchObject({
    text_color: { color: '#123456' },
    highlight: { color: '#fedcba' },
    font_family: { family: 'Atkinson Hyperlegible, sans-serif' },
    font_size: { size: '20px' },
    line_height: { lineHeight: '1.8' },
    letter_spacing: { spacing: '-0.5pt' },
  });
});

test('uses the public React image workflow for metadata, alignment, and replacement', async ({ page }) => {
  await page.goto('/');
  const dataURL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  // Keep both responsive candidates available so the renderer does not fall back to src.
  await page.route('https://cdn.example.com/*.png', route => route.fulfill({
    contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  }));
  const insertButton = page.getByRole('button', { name: 'Insert image from URL' });
  await insertButton.focus();
  await insertButton.press('Enter');
  await page.getByLabel('Image URL').fill(dataURL);
  await page.getByLabel('Alternative text').fill('Public workflow image');
  await page.getByLabel('Image title').fill('Portable image metadata');
  await page.getByLabel('Image caption').fill('Caption from the toolbar');
  await page.getByLabel('Image width').fill('420px');
  await page.getByText('Responsive sources', { exact: true }).click();
  await page.getByLabel('Image source set').fill('https://cdn.example.com/small.png 480w, https://cdn.example.com/large.png 1200w');
  await page.getByLabel('Image sizes').fill('(max-width: 600px) 100vw, 420px');
  for (const [field, text] of [['Image URL', 'Image URL'], ['Alternative text', 'Alternative text'],
    ['Image title', 'Title (optional)'], ['Image caption', 'Caption (optional)'],
    ['Image source set', 'Source set'], ['Image sizes', 'Responsive sizes']]) {
    const label = page.locator('form.is-image label').filter({ has: page.getByLabel(field, { exact: true }) });
    await expect(label).toBeVisible();
    await expect(label).toContainText(text);
  }
  await page.getByRole('button', { name: 'Insert URL' }).click();

  const figure = page.locator('.fountain-image').last();
  await expect(figure).toHaveAttribute('aria-label', '[Image: Public workflow image]');
  await expect(figure).toHaveCSS('width', '420px');
  await figure.locator('img').click();
  await page.getByRole('button', { name: 'Edit selected image' }).click();
  const imageForm = page.locator('form.is-image');
  await imageForm.getByLabel('Image caption').fill('Edited from the public React controls');
  await imageForm.getByLabel('Image alignment').selectOption('right');
  await imageForm.getByRole('button', { name: 'Save image' }).click();
  await expect(figure).toHaveAttribute('data-align', 'right');
  await expect(figure.locator('img')).toHaveAttribute('src', dataURL);
  await expect(figure.locator('img')).toHaveAttribute('srcset', /small.png/);
  await expect(figure.getByRole('textbox', { name: 'Image caption' })).toHaveValue('Edited from the public React controls');

  await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: 'replacement.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  });
  await expect(page.locator('form.is-image').getByRole('status')).toContainText('replacement.gif inserted');
  await expect(figure.locator('img')).toHaveAttribute('src', /^data:image\/gif;base64,/);
  await expect(figure.locator('img')).not.toHaveAttribute('srcset', /.+/);
  await expect(figure).toHaveAttribute('data-align', 'right');
  await expect(figure).toHaveCSS('width', '420px');
  await expect(figure.getByRole('textbox', { name: 'Image caption' })).toHaveValue('Edited from the public React controls');
  await imageForm.getByLabel('Replacement URL (optional)').fill('/print-fixtures/field-illustration.png');
  await imageForm.getByRole('button', { name: 'Save image' }).click();
  await expect(figure.locator('img')).toHaveAttribute('src', '/print-fixtures/field-illustration.png');
});

test('opens and cancels public configuration panels with keyboard focus and exact document retention', async ({ page }, info) => {
  await page.goto('/demos/react-article.html');
  // Observe the Linux native-control failure without changing event defaults.
  // A JS focus call can be distinguished from the browser's native focus move.
  await page.evaluate(() => {
    const events: unknown[] = [];
    (window as any).__nativeControlEvents = events;
    const describe = (node: EventTarget | null) => node instanceof Element
      ? { tag: node.tagName, role: node.getAttribute('role'), action: node.closest('[data-fountain-toolbar-action]')?.getAttribute('data-fountain-toolbar-action') } : null;
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...args) {
      if (events.length < 200) events.push({ kind: 'script-focus', target: describe(this), stack: new Error().stack });
      return focus.apply(this, args);
    };
    for (const name of ['keydown', 'keyup', 'focusin', 'focusout', 'selectionchange']) document.addEventListener(name, event => {
      if (events.length < 200) events.push({ kind: event.type, key: (event as KeyboardEvent).key,
        target: describe(event.target), active: describe(document.activeElement), prevented: event.defaultPrevented });
    }, true);
  });
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  const json = page.locator('.demo-output pre');
  await expect(json).toContainText('"type": "doc"');
  const original = JSON.parse(await json.textContent() ?? '');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 720 });
    for (const [action, formClass, label] of [
      ['link', 'link', 'Link URL'], ['search', 'search', 'Find text'],
      ['highlight', 'highlight', 'Highlight colour'], ['text-style', 'text-style', 'Font family'],
      ['image', 'image', 'Image placement'], ['insert-table', 'table', 'Table rows'],
      ['media', 'media', 'Media type'],
    ]) {
      await editor.locator('[data-fountain-node="paragraph"]').first().click();
      await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
      const trigger = page.locator(`button[data-fountain-toolbar-action="${action}"]`);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await trigger.focus(); await trigger.press('Enter');
      const form = page.locator(`form.is-${formClass}`);
      const field = form.getByLabel(label, { exact: true });
      await expect(field).toBeFocused();
      await expect(form).toHaveAttribute('aria-label', /\S/);
      await expect(trigger).toHaveAttribute('aria-controls', await form.getAttribute('id') ?? '');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const clipped = await form.evaluate(form => {
        const bounds = form.getBoundingClientRect();
        return [...form.querySelectorAll('input, select, textarea, button')]
          .filter(element => element.checkVisibility())
          .filter(element => {
            const box = element.getBoundingClientRect();
            return box.left < Math.max(0, bounds.left) - 1 || box.right > Math.min(innerWidth, bounds.right) + 1;
          }).map(element => element.getAttribute('aria-label') ?? element.textContent);
      });
      expect(clipped).toEqual([]);
      if (action === 'link') {
        await field.fill('https://example.com/incident');
        await field.press('Home'); await field.press('ArrowRight'); await field.press('ArrowRight');
        await expect(field).toBeFocused();
        expect(await field.evaluate(element => (element as HTMLInputElement).selectionStart)).toBe(2);
      }
      expect(JSON.parse(await json.textContent() ?? '')).toEqual(original);
      // Host/capture style mutations must not steal focus from a native panel
      // field while the original contenteditable selection still exists.
      await editor.evaluate(element => { (element as HTMLElement).style.caretColor = 'transparent'; });
      await form.screenshot({ path: info.outputPath(`keyboard-panel-${action}-${width}.png`) });
      await expect(field).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0); await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(JSON.parse(await json.textContent() ?? '')).toEqual(original);
    }
    // This native field is inside the toolbar itself: arrows must not transfer
    // focus to a command button or start toolbar traversal.
    const color = page.locator('[data-fountain-toolbar-action="text-color"] input');
    await page.evaluate(() => { (window as any).__nativeControlEvents.length = 0; });
    await color.focus();
    const colorFocus = async (phase: string) => {
      const state = await color.evaluate(element => {
        const input = element as HTMLInputElement;
        const active = document.activeElement;
        const rect = input.getBoundingClientRect();
        return { focused: active === input, activeTag: active?.tagName,
          activeAction: active?.closest('[data-fountain-toolbar-action]')?.getAttribute('data-fountain-toolbar-action'),
          type: input.type, value: input.value, tabIndex: input.tabIndex, explicitTabIndex: input.getAttribute('tabindex'),
          visible: input.checkVisibility(), width: rect.width, height: rect.height };
      });
      await info.attach(`native-color-focus-${phase}-${width}`, {
        body: JSON.stringify(state, null, 2), contentType: 'application/json',
      });
    };
    await colorFocus('before-arrow');
    await expect(color).toBeFocused();
    await color.press('ArrowRight');
    await colorFocus('after-arrow');
    await info.attach(`native-color-event-history-${width}`, {
      body: JSON.stringify(await page.evaluate(() => (window as any).__nativeControlEvents), null, 2), contentType: 'application/json',
    });
    // Independent native baseline, not a skipped or weakened editor assertion.
    const baseline = await page.context().newPage();
    try {
      await baseline.setContent('<div contenteditable="true">Native retained selection</div><label>Colour<input type="color" value="#171923" style="width:20px;height:4px"></label>');
      await baseline.locator('[contenteditable]').click();
      await baseline.keyboard.press('Home'); await baseline.keyboard.press('Shift+End');
      const native = baseline.locator('input');
      await native.focus(); await expect(native).toBeFocused();
      await native.press('ArrowRight');
      await info.attach(`native-color-without-fountain-${width}`, {
        body: JSON.stringify(await native.evaluate(input => ({ focused: document.activeElement === input,
          activeTag: document.activeElement?.tagName, value: (input as HTMLInputElement).value })), null, 2), contentType: 'application/json',
      });
    } finally { await baseline.close(); }
    await expect(color).toBeFocused();
    for (const key of ['ArrowLeft', 'Home', 'End']) {
      await color.press(key);
      await expect(color).toBeFocused();
    }
    expect(JSON.parse(await json.textContent() ?? '')).toEqual(original);
  }
});

test('keeps the public native colour field focused while formatting selected text and allows undo in the editor', async ({ page }, info) => {
  await page.goto('/demos/react-article.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  const json = page.locator('.demo-output pre');
  await expect(json).toContainText('"type": "doc"');
  const original = JSON.parse(await json.textContent() ?? '');
  await editor.locator('[data-fountain-node="paragraph"]').first().click();
  await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
  const selected = await page.evaluate(() => document.getSelection()?.toString());
  expect(selected?.length).toBeGreaterThan(0);
  const color = page.locator('[data-fountain-toolbar-action="text-color"] input');
  await color.focus();
  await color.fill('#234567');
  await expect(color).toBeFocused();
  await expect.poll(async () => JSON.parse(await json.textContent() ?? '').content
    .some((node: any) => node.type === 'paragraph' && node.content?.some((leaf: any) =>
      leaf.marks?.some((mark: any) => mark.type === 'text_color' && mark.attrs.color === '#234567')))).toBe(true);
  await page.locator('.demo-surface').screenshot({ path: info.outputPath('native-colour-mapped-selection.png') });
  await expect(color).toBeFocused();
  // A user returns by clicking the document. Raw HTMLElement.focus() is not
  // the public EditorView.focus() API, which restores the model selection.
  await editor.locator('[data-fountain-node="paragraph"]').first().click();
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => JSON.parse(await json.textContent() ?? '')).toEqual(original);
});

test('keeps table configuration labels legible on pointer hover', async ({ page }, info) => {
  await page.goto('/demos/react-article.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  await expect(page.locator('.demo-output pre')).toContainText('"type": "doc"');
  await editor.locator('[data-fountain-node="paragraph"]').first().click();
  await page.locator('button[data-fountain-toolbar-action="insert-table"]').click();
  await page.locator('form.is-table').getByRole('button', { name: 'Insert', exact: true }).click();
  await editor.locator('th,td').first().click();
  await page.locator('button[data-fountain-toolbar-action="table-menu"]').click();
  const form = page.locator('form.is-table-tools');
  const original = JSON.parse(await page.locator('.demo-output pre').textContent() ?? '');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 720 });
    const button = form.getByRole('button', { name: 'Make/unmake header row', exact: true });
    await button.hover();
    await button.evaluate(async element => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {})));
    });
    const appearance = await button.evaluate(element => {
      const style = getComputedStyle(element);
      const luminance = (color: string) => {
        const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(value => {
          const channel = Number(value) / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
      };
      const foreground = luminance(style.color); const background = luminance(style.backgroundColor);
      return { color: style.color, background: style.backgroundColor, opacity: style.opacity,
        contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) };
    });
    await form.screenshot({ path: info.outputPath(`table-hover-${width}.png`) });
    expect(appearance.opacity).toBe('1');
    expect(appearance.contrast, JSON.stringify(appearance)).toBeGreaterThanOrEqual(4.5);
    expect(JSON.parse(await page.locator('.demo-output pre').textContent() ?? '')).toEqual(original);
  }
});

test('creates and edits a link through the public React toolbar', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstParagraph = editor.locator('[data-fountain-node="paragraph"]').first();
  const linkButton = page.getByRole('button', { name: 'Add or edit link' });
  await firstParagraph.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await linkButton.click();
  await page.getByLabel('Link URL').fill('www.example.com');
  await page.getByLabel('Link title').fill('Example website');
  await page.getByLabel('Link destination').selectOption('_self');
  await page.getByRole('button', { name: 'Apply link' }).click();

  const link = editor.getByRole('link').first();
  await expect(link).toHaveAttribute('href', 'https://www.example.com');
  await expect(link).toHaveAttribute('title', 'Example website');
  await expect(link).toHaveAttribute('target', '_self');

  await link.click();
  await linkButton.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await linkButton.click();
  await expect(page.getByLabel('Link URL')).toHaveValue('https://www.example.com');
  await expect(page.getByRole('link', { name: 'Open current link' })).toHaveAttribute('href', 'https://www.example.com');
  await page.getByLabel('Link URL').fill('/internal');
  await page.getByRole('button', { name: 'Save link' }).click();
  await expect(link).toHaveAttribute('href', '/internal');
  await page.getByRole('button', { name: 'Remove link' }).click();
  await expect(editor.getByRole('link')).toHaveCount(0);
});

test('toggles a selected block through the public React list controls', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  const text = await paragraph.textContent();
  await paragraph.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click();
  await expect(editor.locator('ul > li').first()).toHaveText(text ?? '');
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click();
  await expect(editor.locator('ul > li').filter({ hasText: text ?? '' })).toHaveCount(0);
  await expect(editor.locator('[data-fountain-node="paragraph"]').filter({ hasText: text ?? '' })).toHaveCount(1);
});

test('edits code language and line numbers through the public React toolbar', async ({ page }) => {
  await page.goto('/');
  const block = page.locator('pre.fjs-code-block');
  await expect(block).toBeVisible();
  await expect(block).toHaveAttribute('data-language', 'typescript');
  await expect(block.locator('.fjs-token--keyword').first()).toHaveText('const');
  await block.click();
  await page.getByRole('button', { name: 'Code block and language' }).click();

  const language = page.getByLabel('Code language');
  await expect(language).toHaveValue('typescript');
  await language.fill('js');
  await page.getByLabel('Show code line numbers').uncheck();
  await page.getByRole('button', { name: 'Apply' }).click();

  await expect(block).toHaveAttribute('data-language', 'javascript');
  await expect(block).not.toHaveAttribute('data-fountain-code-lines');
});

test('opens the searchable clipboard-history picker in the public React toolbar', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await paragraph.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const leaves: Text[] = [];
    for (let current = walker.nextNode(); current; current = walker.nextNode()) leaves.push(current as Text);
    const range = document.createRange();
    range.setStart(leaves[0], 0);
    range.setEnd(leaves.at(-1)!, leaves.at(-1)!.data.length);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('ControlOrMeta+c');
  const trigger = page.getByRole('button', { name: /Clipboard history/ });
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await trigger.press('Enter');

  const picker = page.getByRole('dialog', { name: 'Clipboard history' });
  const search = picker.getByLabel('Search clipboard history');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await editor.focus();
  await paragraph.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const original = await paragraph.textContent();
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(search).toBeFocused();
  await expect(picker.getByText('Copied in this editor · stored in memory')).toBeVisible();
  await expect(picker.locator('summary')).toContainText('the FountainJS engine. Your edits');
  await expect(picker.locator('summary')).toHaveAttribute('title', /the FountainJS engine. Your edits/);
  await search.fill('no match for this query');
  await search.press('Enter');
  await expect(search).toBeFocused();
  await search.fill('FountainJS engine');
  await expect(picker.locator('[role="listitem"]')).toHaveCount(1);
  await search.press('Enter');
  await expect(picker).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(paragraph).toHaveText(`${original}${original}`);

  const heading = editor.getByRole('heading', { name: 'Try FountainJS in this document.' });
  await heading.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('ControlOrMeta+c');
  await trigger.press('Enter');
  await expect(picker.getByRole('listitem')).toHaveCount(2);
  await search.fill('Try FountainJS in this document');
  const status = picker.getByRole('status');
  await expect(status).toHaveText('1 matching copy');
  await expect(status.locator('..')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await picker.getByRole('button', { name: /Remove Try FountainJS/ }).press('Enter');
  await expect(status).toHaveText('No matching copied text.');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Try FountainJS in this document');
  await search.fill('');
  await expect(picker.getByRole('listitem')).toHaveCount(1);
  await expect(status).toHaveText('1 saved copy');
  await picker.getByRole('button', { name: 'Clear all' }).press('Enter');
  await expect(status).toHaveText('Copy text in this editor to start a history.');
  await expect(search).toBeFocused();
  await picker.screenshot({ path: info.outputPath('clipboard-history-cleared.png') });
  await search.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(paragraph).toHaveText(`${original}${original}`);
});

test('preserves copied line breaks in the public clipboard-history picker', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await paragraph.click();
  await paragraph.evaluate((element) => {
    const selection = getSelection()!;
    selection.selectAllChildren(element);
    selection.collapseToEnd();
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.type(' First copied line');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Second copied line');
  await expect(paragraph.locator('br')).toHaveCount(1);
  await paragraph.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const leaves: Text[] = [];
    for (let current = walker.nextNode(); current; current = walker.nextNode()) leaves.push(current as Text);
    const first = leaves.find((leaf) => leaf.data.includes('First copied line'))!;
    const last = leaves.find((leaf) => leaf.data.includes('Second copied line'))!;
    getSelection()!.setBaseAndExtent(last, last.data.length, first, first.data.indexOf('First copied line'));
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('ControlOrMeta+c');
  const trigger = page.getByRole('button', { name: /Clipboard history/ });
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Clipboard history' });
  await picker.locator('summary').click();
  await expect(picker.locator('pre')).toHaveJSProperty('textContent', 'First copied line\nSecond copied line');
  await picker.screenshot({ path: info.outputPath('clipboard-history-line-break.png') });
});

test('navigates repeated headings in the paired React editor without plugins', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=navigator-fallback');
  const first = page.getByRole('region', { name: 'First draft' });
  const second = page.getByRole('region', { name: 'Second draft' });
  const links = second.getByRole('button', { name: 'Notes', exact: true });
  const destination = second.getByRole('heading', { name: 'Notes' }).last();
  await expect(links.first()).toHaveAttribute('aria-current', 'location');
  await expect(destination).toBeAttached();
  await expect(destination).not.toBeInViewport();
  await links.last().press('Enter');
  await expect(links.last()).toHaveAttribute('aria-current', 'location');
  await expect(destination).toBeInViewport();
  await expect(first.getByRole('heading', { name: 'Notes' }).last()).not.toBeInViewport();
  await expect(first.getByRole('button', { name: 'Notes' }).first()).toHaveAttribute('aria-current', 'location');
  await second.getByRole('button', { name: 'Resume writing' }).click();
  await page.keyboard.insertText('Field ');
  const edited = second.getByRole('heading', { name: 'Field Notes' });
  await expect(edited).toBeVisible();
  await expect(edited.locator('a[id="Second"]')).toHaveCount(1);
  await expect(first.getByRole('heading', { name: 'Notes' })).toHaveCount(2);
});

test('keeps the public outline stable, hierarchical, active, and navigable', async ({ page }) => {
  await page.goto('/');
  const outline = page.getByRole('navigation', { name: 'Document outline' });
  const first = outline.getByRole('button', { name: 'Try FountainJS in this document.' });
  const second = outline.getByRole('button', { name: 'What you can test here' });
  await expect(first).toHaveAttribute('data-depth', '0');
  await expect(second).toHaveAttribute('data-depth', '1');
  await expect(first).toHaveAttribute('aria-current', 'location');

  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstHeading = editor.locator(':scope > h1');
  const originalAnchor = await firstHeading.getAttribute('id');
  expect(originalAnchor).toMatch(/^fountain-heading-fjs-/);
  await expect(firstHeading).toHaveAttribute('data-fountain-toc-id', /fjs-/);

  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'location');
  await expect(editor.locator(':scope > h2').first()).toHaveAttribute('id', /^fountain-heading-fjs-/);

  await selectBlockEnd(firstHeading);
  await page.keyboard.type(' Updated');
  await expect(outline.getByRole('button', { name: 'Try FountainJS in this document. Updated' })).toBeVisible();
  await expect(firstHeading).toHaveAttribute('id', originalAnchor ?? '');
});

test('exposes and explicitly cleans invisible text in the public playground', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const sample = editor.locator('p', { hasText: 'Integrity sample:' });
  await sample.scrollIntoViewIfNeeded();
  await sample.locator('[data-fountain-text-path]').evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE || !text.textContent) throw new Error('Expected integrity sample text.');
    const start = text.textContent.indexOf('ABC123');
    const end = text.textContent.indexOf('xyz') + 3;
    const selection = document.getSelection();
    wrapper.closest<HTMLElement>('[contenteditable="true"]')?.focus();
    selection?.removeAllRanges();
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  const inspector = page.getByRole('region', { name: 'Text integrity' });
  await expect(inspector).toContainText('ZERO WIDTH SPACE');
  await expect(inspector).toContainText('U+200B');
  await inspector.getByRole('button', { name: 'Show invisibles' }).click();
  await expect(sample.locator('[data-fountain-invisible="zero-width-space"]')).toHaveCount(1);

  await inspector.getByLabel('Remove zero-width spaces (U+200B)').check();
  await inspector.getByRole('button', { name: 'Preview cleanup' }).click();
  const preview = inspector.getByRole('region', { name: 'Cleanup preview' });
  await expect(preview.locator(':scope > div > pre')).toHaveText(['ABC123⟦U+200B ZWSP⟧xyz', 'ABC123xyz']);
  await expect(sample).toContainText('ABC123\u200Bxyz');
  for (const summary of await preview.locator('summary').all()) await summary.click();
  const codes = preview.locator('details pre');
  await expect(codes.first()).toBeVisible();
  await expect(codes.first()).toContainText('U+0033 U+200B U+0078');
  await expect(codes.last()).toContainText('U+0033 U+0078');
  await inspector.getByRole('button', { name: 'Apply reviewed cleanup' }).click();
  await expect(sample).toContainText('ABC123xyz');
  await expect(sample.locator('[data-fountain-invisible="zero-width-space"]')).toHaveCount(0);

  await inspector.getByRole('button', { name: 'Verbatim input: off' }).click();
  const code = editor.locator(':scope > pre').first();
  await selectBlockEnd(code);
  await page.keyboard.type('--');
  await expect(code).toContainText(');--');
  await expect(inspector).toContainText('Literal input is active');
});

test('runs the public plain-DOM first-class widget demo', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/demos/plain-dom-notes.html');
  await expect(page.getByRole('heading', { name: 'Knowledge-base notes' })).toBeVisible();
  await expect(page.getByText('First-class portable widget', { exact: true })).toBeVisible();
  const roles = page.getByLabel('How this demo maps to a product');
  await expect(roles).toContainText('Content author');
  await expect(roles).toContainText('Portable document');
  await expect(roles).toContainText('Reader or product user');
  await expect(page.getByText('Developer inspection · not the reader UI')).toBeVisible();

  const block = page.getByRole('group', { name: 'Incident status block' });
  await expect(block).toContainText('Investigating · SEV-2 · Mina');
  await block.getByRole('button', { name: 'Edit attributes' }).click();
  const attributes = block;
  const status = attributes.getByRole('combobox', { name: 'Incident state' });
  const severity = attributes.getByRole('combobox', { name: 'Incident severity' });
  const owner = attributes.getByRole('textbox', { name: 'Incident owner' });
  const label = attributes.getByRole('textbox', { name: 'Status block label' });
  await expect(label).toHaveValue('Incident status');
  await expect(status).toHaveValue('Investigating');
  await expect(severity).toHaveValue('SEV-2');
  await expect(owner).toHaveValue('Mina');
  await status.selectOption('Resolved');
  await severity.selectOption('SEV-1');
  await label.fill('Customer impact');
  await label.press('Tab');
  await owner.fill('Ada');
  await expect(owner).toBeFocused();
  await attributes.getByRole('button', { name: 'Done' }).click();
  await expect(block).toContainText('Resolved · SEV-1 · Ada');
  await expect(attributes.getByRole('textbox', { name: 'Status block label' })).toBeHidden();
  await expect(page.locator('.demo-output pre')).toContainText('"status": "Resolved"');
  await expect(page.locator('.demo-output pre')).toContainText('"label": "Customer impact"');
  await expect(page.locator('.demo-output pre')).toContainText('"severity": "SEV-1"');
  await expect(page.locator('.demo-output pre')).toContainText('"owner": "Ada"');
  await expect(page.locator('.demo-output pre')).toContainText('"type": "template_field"');
  await page.getByRole('button', { name: 'Reader preview', exact: true }).click();
  const reader = page.getByRole('textbox', { name: 'Incident handoff preview' });
  await expect(reader).toContainText('Incident handoff contact: Ada');
  await expect(reader).toHaveAttribute('aria-readonly', 'true');
  await expect(reader.getByRole('button', { name: 'Edit attributes' })).toHaveCount(0);
  await reader.screenshot({ path: info.outputPath('incident-handoff-reader.png') });
  await page.getByRole('button', { name: 'Edit handoff', exact: true }).click();
  await expect(page.locator('.bare-editor [data-template-field]')).toHaveText('{{incident_owner}}');
  await page.locator('.demo-controls').getByRole('button', { name: 'Undo' }).click();
  await expect(block).toContainText('Investigating · SEV-2 · Mina');
  await expect(block).toContainText('Incident status');
  await page.locator('.demo-controls').getByRole('button', { name: 'Incident status' }).click();
  await expect(page.getByRole('group', { name: 'Incident status block' })).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'Status block label' })).toBeVisible();
  const firstParagraph = page.locator('.bare-editor .fountain-editor > p').first();
  await firstParagraph.click();
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Insert owner field' }).click();
  await expect(firstParagraph.locator('[data-template-field]')).toHaveText('{{incident_owner}}');
  expect(errors).toEqual([]);
});

test('fills a protected incident handoff without changing the issued template', async ({ page }, info) => {
  await page.goto('/demos/plain-dom-notes.html');
  const authorNotes = page.locator('.bare-editor [data-template-slot="handoff_notes"]');
  await expect(authorNotes).toContainText('Summarize the latest checks.');
  await page.getByRole('button', { name: 'Fill handoff', exact: true }).click();
  const response = page.getByRole('textbox', { name: 'Fill incident handoff' });
  const notes = response.locator('[data-template-slot="handoff_notes"]');
  const repeat = response.locator('[data-template-slot="shift_summary"]');
  await expect(response.getByRole('button', { name: 'Edit attributes' })).toHaveCount(0);
  const fixed = response.getByText('The incoming shift checks', { exact: false });
  const instruction = await fixed.textContent();
  await fixed.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Unapproved change.');
  await expect(page.getByRole('region', { name: 'Document output' })).not.toContainText('Unapproved change.');
  await expect(fixed).toHaveText(instruction!);
  await notes.getByText('Summarize the latest checks.').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Alerts cleared after the rollback.');
  await expect(notes.locator('p')).toHaveText(['Summarize the latest checks.', 'Alerts cleared after the rollback.']);
  await expect(repeat.locator('p')).toHaveText(['Summarize the latest checks.', 'Alerts cleared after the rollback.']);
  await repeat.getByText('Alerts cleared after the rollback.').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Verified.');
  await expect(notes).toContainText('Alerts cleared after the rollback. Verified.');
  await expect(repeat).toContainText('Alerts cleared after the rollback. Verified.');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes).not.toContainText('Verified.');
  await expect(repeat).not.toContainText('Verified.');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(notes).toContainText('Alerts cleared after the rollback. Verified.');
  await expect(repeat).toContainText('Alerts cleared after the rollback. Verified.');
  await expect(page.getByRole('region', { name: 'Document output' })).toContainText('Alerts cleared after the rollback.');
  await notes.screenshot({ path: info.outputPath('response-slot.png') });
  await page.getByRole('button', { name: 'Edit handoff', exact: true }).click();
  await expect(authorNotes.filter({ visible: true })).not.toContainText('Alerts cleared after the rollback.');
  await page.getByRole('button', { name: 'Reader preview', exact: true }).click();
  const reader = page.getByRole('textbox', { name: 'Incident handoff preview' });
  const publishedNotes = reader.locator('[data-template-slot="handoff_notes"]');
  const publishedSummary = reader.locator('[data-template-slot="shift_summary"]');
  await expect(publishedNotes).toContainText('Alerts cleared after the rollback. Verified.');
  await expect(publishedSummary).toContainText('Alerts cleared after the rollback. Verified.');
  await expect(reader).toHaveAttribute('aria-readonly', 'true');
  await reader.screenshot({ path: info.outputPath('completed-handoff.png') });
  await publishedSummary.screenshot({ path: info.outputPath('published-shift-summary.png') });
  await page.getByRole('button', { name: 'Fill handoff', exact: true }).click();
  await expect(notes).toContainText('Alerts cleared after the rollback.');
});

test('runs the public React first-class widget demo without losing control focus', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/demos/react-article.html');
  await expect(page.getByText('React portable widget', { exact: true })).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Formatting and rich content' })).toHaveCount(1);
  await expect(page.locator('.demo-controls')).toHaveCount(0);

  const priority = page.getByRole('combobox', { name: 'Review priority' });
  await expect(priority).toHaveValue('Normal');
  await priority.focus();
  await priority.selectOption('High');
  await expect(priority).toBeFocused();
  await expect(page.locator('.demo-output pre')).toContainText('"priority": "High"');
  await page.getByRole('toolbar', { name: 'Formatting and rich content' }).getByRole('button', { name: 'Undo' }).click();
  await expect(priority).toHaveValue('Normal');

  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstHeading = editor.locator(':scope > h1 [data-fountain-text-path]').first();
  const firstParagraph = editor.locator(':scope > p [data-fountain-text-path]').first();
  await firstHeading.evaluate((start, end) => {
    const startText = start.firstChild;
    const endText = (end as HTMLElement).firstChild;
    if (!startText || !endText) throw new Error('Expected two text leaves.');
    const range = document.createRange();
    range.setStart(startText, 0);
    range.setEnd(endText, endText.textContent?.length ?? 0);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, await firstParagraph.elementHandle());
  await page.getByRole('toolbar', { name: 'Formatting and rich content' }).getByRole('button', { name: 'Heading 2' }).click();
  await expect(editor.locator(':scope > h2')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('makes the quote control discoverable and toggles an existing quote in the Java workflow demo', async ({ page }) => {
  await page.goto('/demos/java-approval-workflow.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const quote = editor.locator(':scope > blockquote');
  await expect(quote).toContainText('Portable content can travel');
  await quote.locator('p').click();
  await page.getByRole('button', { name: 'Remove quote', exact: true }).click();
  await expect(editor.locator(':scope > blockquote')).toHaveCount(0);
  const unwrapped = editor.locator(':scope > p').filter({ hasText: 'Portable content can travel' });
  await unwrapped.click();
  await page.getByRole('button', { name: 'Quote', exact: true }).click();
  await expect(editor.locator(':scope > blockquote')).toContainText('Portable content can travel');
});

test('retains table captions and reports their projected association in the conversion demo', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('<table><caption>Trial <strong>results</strong></caption><tr><th>Sample</th><th>Result</th></tr><tr><td>A</td><td>42</td></tr></table>');
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('caption association');
  const output = page.locator('.demo-output');
  const original = JSON.parse(await output.locator('pre').innerText());
  expect(original.content.map((node: { type: string }) => node.type)).toEqual(['paragraph', 'table']);
  await output.getByRole('button', { name: 'html', exact: true }).click();
  await expect(output.locator('pre')).toContainText('<p>Trial <strong>results</strong></p>');
  await output.getByRole('button', { name: 'markdown', exact: true }).click();
  const markdown = await output.locator('pre').innerText();
  await page.getByLabel('Markdown input', { exact: true }).fill(markdown);
  await output.getByRole('button', { name: 'json', exact: true }).click();
  await expect.poll(async () => JSON.parse(await output.locator('pre').innerText())).toEqual(original);
});

test('preserves complex figure content in the public Markdown conversion demo', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  const source = '<figure><p>Before</p><img src="/demo-media.svg" alt="Diagram"><p>After</p><figcaption><strong>Evidence</strong></figcaption></figure>';
  await page.getByLabel('Markdown input', { exact: true }).fill(source);
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('figure grouping');
  const output = page.locator('.demo-output');
  const original = JSON.parse(await output.locator('pre').innerText());
  expect(original.content.map((node: { type: string }) => node.type)).toEqual(['paragraph', 'image_super', 'paragraph', 'paragraph']);
  await output.getByRole('button', { name: 'html', exact: true }).click();
  await expect(output.locator('pre')).toContainText('<strong>Evidence</strong>');
  await output.getByRole('button', { name: 'markdown', exact: true }).click();
  const markdown = await output.locator('pre').innerText();
  await page.getByLabel('Markdown input', { exact: true }).fill(markdown);
  await output.getByRole('button', { name: 'json', exact: true }).click();
  await expect.poll(async () => JSON.parse(await output.locator('pre').innerText())).toEqual(original);
});

test('runs the public headless Markdown, LaTeX, and server HTML pipeline', async ({ page }, info) => {
  await page.goto('/demos/node-markdown.html');
  const source = page.getByLabel('Markdown input');
  await expect(source).toContainText('$E=mc^2$');
  await expect(source).toContainText('[reference links][formats]');
  await expect(page.getByText('Valid document · 7 top-level blocks · no reported Markdown import issues')).toBeVisible();
  const output = page.locator('.demo-output pre');
  await expect(output).toContainText('inline_math');
  await expect(output).toContainText('math_block');
  await expect(output).toContainText('"language": "lean"');
  await expect(output).toContainText('table');
  await expect(output).toContainText('Format boundary guide');
  await source.fill('# Formula\n\n$\\alpha+\\beta$');
  await expect(page.getByText('Valid document · 2 top-level blocks')).toBeVisible();
  await page.locator('.demo-output nav').getByRole('button', { name: 'markdown', exact: true }).click();
  await expect(output).toContainText('$\\alpha+\\beta$');
  await page.locator('.headless-surface').screenshot({ path: info.outputPath('headless-markdown-source.png') });

  await page.getByRole('button', { name: 'Server HTML' }).click();
  await expect(page.getByLabel('Server HTML input')).toContainText('<h1>Server-native document</h1>');
  await expect(page.getByText('Valid document · 5 top-level blocks · no reported HTML conversion details')).toBeVisible();
  await expect(page.getByText('HTML is converted into the supported document schema.', { exact: false })).toContainText('not a guarantee of lossless conversion');
  await page.locator('.demo-output nav').getByRole('button', { name: 'json', exact: true }).click();
  await expect(output).toContainText('inline_math');
  await expect(output).toContainText('ordered_list');
  await expect(output).toContainText('table');
  await expect(output).toContainText('no jsdom');
  await page.locator('.headless-surface').screenshot({ path: info.outputPath('headless-server-html-source.png') });

  await page.locator('.headless-input-tabs').getByRole('button', { name: 'Markdown', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as Word DOCX' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('fountainjs-document.docx');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const generatedDOCX = Buffer.concat(chunks);
  expect(generatedDOCX.subarray(0, 2)).toEqual(Buffer.from([0x50, 0x4b]));

  await page.getByRole('button', { name: 'Word DOCX', exact: true }).click();
  await page.getByLabel('Import Word DOCX').setInputFiles({
    name: 'browser-round-trip.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: generatedDOCX,
  });
  await expect(page.getByText(/Valid document · \d+ top-level blocks · (?:\d+ reported DOCX conversion|bounded DOCX import)/)).toBeVisible();
  await expect(page.getByText('browser-round-trip.docx')).toBeVisible();
  await expect(output).toContainText('Formula');
  await expect(output).toContainText('alpha+\\\\beta');

  const imageDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download embedded-image sample' }).click();
  const imageDownload = await imageDownloadPromise;
  expect(imageDownload.suggestedFilename()).toBe('fountainjs-embedded-image.docx');
  const imageStream = await imageDownload.createReadStream();
  const imageChunks: Buffer[] = [];
  for await (const chunk of imageStream) imageChunks.push(Buffer.from(chunk));
  await page.getByLabel('Import Word DOCX').setInputFiles({
    name: 'embedded-image.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.concat(imageChunks),
  });
  await expect(page.getByText('Valid document · 3 top-level blocks · bounded DOCX import')).toBeVisible();
  await expect(output).toContainText('image_super');
  await expect(output).toContainText('FountainJS violet sample');
  await expect(output).toContainText('A verified raster image packaged inside the Word document.');
  await expect(page.getByRole('img', { name: 'FountainJS violet sample' })).toBeVisible();
  await expect(page.locator('.headless-image-previews figcaption')).toHaveText('A verified raster image packaged inside the Word document.');
  await page.locator('.headless-surface').screenshot({ path: info.outputPath('headless-docx-image-preview.png') });
});

test('preserves parser-owned Markdown source through native editing, type changes and downloads', async ({ page }, info) => {
  await runMarkdownSourceBoundariesJourney(page, info);
});

test('preserves nested Markdown source through real list and quote editing', async ({ page }, info) => {
  await runMarkdownNestedSourceJourney(page, info);
});

test('keeps reference definitions outside a terminal fence after real structural editing', async ({ page }, info) => {
  await runMarkdownReferenceBoundariesJourney(page, info);
});

test('imports leading Markdown delimiters and literal addresses through edit, download and reopen', async ({ page }, info) => {
  await runMarkdownFrontmatterJourney(page, info);
});

test('exports untouched empty Markdown containers without dropping authored blank or edited content', async ({ page }, info) => {
  await runMarkdownCaretHTMLJourney(page, info);
});

test('retains blocked Markdown destinations through edits and safe reader downloads', async ({ page }, info) => {
  await runMarkdownInactiveAutolinksJourney(page, info);
});

test('reviews CommonMark source and downloads an offline HTML reader', async ({ page }, info) => {
  await runMarkdownSourceReviewJourney(page, info);
});

test('reopens source-preserved issue drafts with the real HTML table adapter enabled', async ({ page }, info) => {
  await runIssueHTMLSourceJourney(page, info);
});

test('preserves nested reference Markdown through real list quote and task editing', async ({ page }, info) => {
  await runMarkdownNestedReferenceJourney(page, info);
});

test('preserves container definitions while editing and unwrapping a referenced quote', async ({ page }, info) => {
  await runMarkdownContainerReferenceJourney(page, info);
});

test('records native DOCX viewer disagreements without certifying math fidelity', async ({ page }, info) => {
  const { docxMathJourney } = await import('./docx-math-journey');
  await docxMathJourney(page, info);
});

test('checks actual DOCX retention and visible table headings beside an independent viewer', async ({ page }, info) => {
  await page.goto('/browser-tests.html');
  const summary = await page.evaluate(() => (globalThis as any).fountainBrowserTest.docxVisual.render());
  expect(summary).toMatchObject({ fidelity: 'bounded', fountainImages: 1, docxImages: 1, docxPages: 1 });
  expect(summary.issues.map((issue: { code: string; severity: string; path?: number[] }) =>
    ({ code: issue.code, severity: issue.severity, path: issue.path }))).toEqual([
    { code: 'table-header-role-extension', severity: 'info', path: [4, 0, 0] },
    { code: 'table-header-role-extension', severity: 'info', path: [4, 0, 1] },
    { code: 'table-row-repeat-defaulted', severity: 'info', path: [4, 0] },
    { code: 'table-row-repeat-defaulted', severity: 'info', path: [4, 1] },
    { code: 'table-width-defaulted', severity: 'info', path: [4] },
    { code: 'page-settings-defaulted', severity: 'info', path: undefined },
  ]);
  const defaults = withDOCXExportDefaults(summary.source, 'letter');
  // This fixture's neutral Word Caption inherits Normal, and its legacy string
  // becomes editable marked content. Declare that projection independently;
  // never erase caption content/attributes from the actual reopened document.
  const expectedImage = defaults.content![2]!;
  const projectedImage = {
    ...expectedImage,
    // The generated image paragraph declares 120/80 twentieths of a point.
    // Its newly retained layout must remain visible in the complete comparison.
    attrs: { ...expectedImage.attrs, imageLayout: {
      unit: 'pt', fontFamily: 'Arial', fontSize: 11, spacingBefore: 6, spacingAfter: 4,
      lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto',
      keepWithNext: false, keepLinesTogether: false, pageBreakBefore: false,
    }, caption: '', captionAlign: 'center', captionLayout: {
      unit: 'pt', fontFamily: 'Arial', fontSize: 11, spacingBefore: 0, spacingAfter: 8,
      lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto',
      keepWithNext: false, keepLinesTogether: false, pageBreakBefore: false,
    } },
    content: [{ type: 'text', text: 'Embedded image with a portable caption.', marks: [
      { type: 'font_family', attrs: { family: 'Arial' } },
      { type: 'font_size', attrs: { size: '11pt' } },
    ] }],
  };
  const expected = { ...defaults, content: defaults.content!.map((node, index) => index === 2 ? projectedImage : node) };
  expect(summary.reopened).toEqual(expected);
  const archive = unzipSync(Uint8Array.from(summary.bytes));
  const xml = strFromU8(archive['word/document.xml']);
  const imageParagraph = xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)!.find(paragraph => paragraph.includes('<w:drawing>'))!;
  expect(imageParagraph).toContain('<w:spacing w:before="120" w:after="80"/>');
  expect(xml).toContain('Feature'); expect(xml).toContain('Result');
  expect(xml.match(/fh:scope="col"/g)).toHaveLength(2);
  // Uncolored headers retain their column role without acquiring an editor theme fill.
  const table = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/)![0];
  expect(table).not.toContain('<w:shd');
  expect(xml).toContain('<w:pStyle w:val="Caption"/>');
  expect(summary.viewerIssues).toEqual([]);
  expect(summary.viewerCells).toEqual(['Feature', 'Result', 'Embedded media', 'Visible']);
  for (const text of [
    'Visual export parity',
    'The same structured document is rendered on both sides.',
    'Embedded image with a portable caption.',
    'Readable structure must survive the file boundary.',
    'Embedded media', 'Visible',
  ]) {
    expect(summary.fountainText).toContain(text);
    expect(summary.docxText).toContain(text);
  }
  const comparison = page.locator('#browser-docx-visual-comparison');
  for (const text of ['Feature', 'Result']) {
    expect(summary.fountainText).toContain(text);
    expect(summary.docxText).toContain(text);
  }
  await expect(comparison.locator('[data-viewer-issues]')).toContainText('No checked table-cell omission detected');
  await expect(comparison.locator('img')).toHaveCount(2);
  await expect(comparison.locator('[data-visual-fountain]').getByRole('img', { name: 'Purple FountainJS export card' })).toBeVisible();
  const imageWidths = await comparison.locator('img').evaluateAll((images) => images.map((image) => Math.round(image.getBoundingClientRect().width)));
  expect(imageWidths.every((width) => width >= 300 && width <= 340)).toBe(true);
  const pageGeometry = await comparison.evaluate(section => {
    const box = (selector: string) => { const value = section.querySelector(selector)!.getBoundingClientRect();
      return { width: value.width, left: value.left, right: value.right }; };
    return { source: box('[data-visual-fountain]>.fountain-editor'), preview: box('section.docx'), host: box('[data-visual-docx]') };
  });
  expect(pageGeometry.source.width).toBeCloseTo(816, 0);
  expect(pageGeometry.preview.width).toBeCloseTo(816, 0);
  expect(pageGeometry.preview.left).toBeGreaterThanOrEqual(pageGeometry.host.left);
  expect(pageGeometry.preview.right).toBeLessThanOrEqual(pageGeometry.host.right);
  await comparison.scrollIntoViewIfNeeded();
  await comparison.screenshot({ path: info.outputPath('actual-docx-and-editor.png') });
  await info.attach('untouched-export.docx', { body: Buffer.from(summary.bytes),
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

  // StarterKit deliberately supplies a history-neutral caret host after a
  // terminal table. Import alone does not add it; editor mounting does. Account
  // for exactly that documented policy, without dropping authored empty blocks.
  const editorExpected = { ...expected, content: [...expected.content,
    { type: 'paragraph', attrs: { align: 'left' }, content: [{ type: 'text', text: '' }] },
  ] };
  expect(await page.evaluate(bytes => (globalThis as any).fountainBrowserTest.docxVisual.reopen(bytes), summary.bytes)).toEqual(editorExpected);
  const quote = comparison.locator('[data-visual-fountain] blockquote');
  await expect(quote).toHaveAttribute('data-fountain-quote-appearance', 'explicit');
  await expect(quote).toHaveCSS('border-left-width', '0px');
  await expect(quote).toHaveCSS('padding-left', '0px');
  await expect(quote).toHaveCSS('margin-left', '0px');
  await expect(quote.locator('p')).toHaveCSS('border-left-width', '3px');
  await expect(quote.locator('p')).toHaveCSS('border-left-color', 'rgb(112, 71, 255)');
  await expect(quote.locator('p')).toHaveCSS('margin-inline-start', '24px');
  await quote.screenshot({ path: info.outputPath('reopened-quote-single-source-border.png') });
  const caption = comparison.locator('[data-visual-fountain] [data-fountain-image-caption-content]');
  await expect(caption).toHaveText('Embedded image with a portable caption.');
  await caption.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Verified in the editor.');
  await expect(caption).toHaveText('Embedded image with a portable caption. Verified in the editor.');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(caption).toHaveText('Embedded image with a portable caption.');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(caption).toHaveText('Embedded image with a portable caption. Verified in the editor.');
  const edited = await page.evaluate(() => (globalThis as any).fountainBrowserTest.docxVisual.exportCurrent());
  expect(edited.reopened).toEqual(withDOCXExportDefaults(edited.source, 'letter'));
  expect(edited.source.content[2].content[0].text).toBe('Embedded image with a portable caption. Verified in the editor.');
  const editedXML = strFromU8(unzipSync(Uint8Array.from(edited.bytes))['word/document.xml']);
  expect(editedXML).toContain('Verified in the editor.');
  expect(editedXML).toContain('<w:pStyle w:val="FountainExplicitQuote"/>');
  expect(editedXML.match(/<w:pBdr>/g)).toHaveLength(1);
  await comparison.screenshot({ path: info.outputPath('reopened-caption-edited-and-reexported.png') });
  await info.attach('caption-edited-export.docx', { body: Buffer.from(edited.bytes),
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
});

test('renders real KaTeX while reporting published-equation and trust failures without source loss', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', request => { if (!new URL(request.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/)) externalRequests.push(request.url()); });
  await page.goto('/math-renderer.html');
  await page.evaluate(() => document.fonts.ready);
  const math = page.locator('[data-fountain-math="block"]');
  const direct = page.getByLabel('Edit math source', { exact: true });
  await expect(math.locator('.katex')).toBeVisible();
  await expect(math).toHaveCSS('padding-top', '4px');
  expect(await math.locator('.katex-display').evaluate(element => parseFloat(getComputedStyle(element).marginTop))).toBeGreaterThan(0);
  await expect(math.locator('annotation')).toHaveText(mathReferenceSamples[0].source);
  await expect(page.getByRole('status')).toContainText('Typeset view ready');
  const renderedWidth = await math.locator('.katex-html').evaluate(element => element.getBoundingClientRect().width);
  expect(renderedWidth).toBeGreaterThan(40);
  for (const index of [1, 2]) {
    await page.getByLabel('Reference sample').selectOption(String(index));
    await page.getByRole('button', { name: 'Load sample (replaces editor)' }).click();
    await expect(page.getByRole('status')).toContainText('Source fallback');
    await expect(page.getByRole('status')).toContainText('Undefined control sequence');
    await expect(math).toHaveAttribute('data-latex', mathReferenceSamples[index].source);
    await expect(direct).toHaveValue(mathReferenceSamples[index].source);
    await expect(math.locator('.katex, .katex-error')).toHaveCount(0);
  }
  await direct.fill('\\frac{1}{2}');
  await expect(math.locator('.katex')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Typeset view ready');
  await direct.fill('\\href{javascript:alert(1)}{unsafe}');
  await expect(page.getByRole('status')).toContainText('command requiring trust');
  await expect(math.locator('a, img, iframe, .katex')).toHaveCount(0);
  await expect(math).toHaveAttribute('data-latex', '\\href{javascript:alert(1)}{unsafe}');
  expect(externalRequests).toEqual([]);
});

test('edits multiline math without losing line breaks, descriptions, or undo history', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  const latex = '\\begin{aligned}\nx &= y \\\\\n\\end{aligned}';
  const toolbarSource = page.getByLabel('Math source', { exact: true });
  await toolbarSource.fill(latex);
  await page.getByRole('button', { name: '+ New Math', exact: true }).click();
  const math = editor.locator('[data-fountain-math="block"]').first();
  await expect(math).toHaveAttribute('data-latex', latex);
  await expect(math.locator('[data-fountain-math-source]')).toHaveCSS('white-space', 'pre-wrap');
  const direct = page.locator('[aria-label="Edit math source"]:visible');
  await expect(direct).toHaveValue(latex);
  await direct.focus();
  await direct.press('Control+Enter');
  await expect(math).toHaveAttribute('aria-label', 'Editable math expression');
  await expect(math).toHaveAttribute('data-latex', latex);
  await direct.focus();
  await direct.press('Control+Home');
  await direct.press('ArrowDown');
  await direct.press('End');
  await direct.press('Enter');
  await page.keyboard.type('z &= w');
  const edited = '\\begin{aligned}\nx &= y \\\\\nz &= w\n\\end{aligned}';
  await expect(direct).toHaveValue(edited);
  await expect(math).toHaveAttribute('data-latex', edited);
  await expect(toolbarSource).toHaveValue(edited);
  await direct.press('Control+Enter');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(math).toHaveAttribute('data-latex', latex);
  await expect(math).toHaveAttribute('aria-label', 'Editable math expression');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(math).toHaveAttribute('data-latex', edited);
  const output = page.locator('.demo-output');
  await output.getByRole('button', { name: 'markdown', exact: true }).click();
  await expect(output.locator('pre')).toContainText(`$$\n${edited}\n$$`);
});

test('renders and inserts native math in the public DOM integration', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const math = page.locator('[data-fountain-math]');
  await expect(math).toHaveCount(2);
  await expect(math.first()).toHaveAttribute('data-fountain-math-appearance', 'plain');
  await expect(math.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(math.filter({ hasText: 'T(n)=O(n \\log n)' })).toHaveAttribute('role', 'math');
  await expect(math.filter({ hasText: '\\sum_{i=1}^{n} i' })).toHaveAttribute('aria-label', 'Sum of the first n integers');
  await expect(page.locator('pre[data-language="lean"]')).toContainText('example : 1 = 1 := rfl');
  await expect(page.getByText('Source-only mode. No checker is configured and no source leaves this editor.')).toBeVisible();
  const output = page.locator('.demo-output pre');
  const identitySnapshot = async () => output.evaluate((element) => {
    const root = JSON.parse(element.textContent ?? '{}') as {
      type: string;
      content?: Array<{ type: string; attrs?: { nodeId?: unknown }; content?: any[] }>;
    };
    const entries: Array<{ type: string; id: unknown }> = [];
    const visit = (node: { type: string; attrs?: { nodeId?: unknown }; content?: any[] }, rootNode = false) => {
      if (!rootNode && node.type !== 'text' && node.type !== 'inline_math') {
        entries.push({ type: node.type, id: node.attrs?.nodeId });
      }
      node.content?.forEach((child) => visit(child));
    };
    visit(root, true);
    return entries;
  });
  const before = await identitySnapshot();
  expect(before.length).toBeGreaterThan(10);
  expect(before.every((entry) => typeof entry.id === 'string' && entry.id.startsWith('fjs-'))).toBe(true);
  expect(new Set(before.map((entry) => entry.id)).size).toBe(before.length);
  const existingBlock = math.filter({ hasText: '\\sum_{i=1}^{n} i' });
  await existingBlock.click();
  await expect(page.getByLabel('Math source', { exact: true })).toHaveValue('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
  const directSource = page.locator('[aria-label="Edit math source"]:visible');
  await expect(directSource).toHaveValue('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
  await directSource.fill('\\int_0^1 x^2 dx');
  await directSource.press('Control+Enter');
  const editedBlock = math.filter({ hasText: '\\int_0^1 x^2 dx' });
  await expect(editedBlock).toHaveCount(1);
  await expect(editedBlock).toHaveAttribute('aria-label', 'Math expression: \\int_0^1 x^2 dx');
  await expect(output).toContainText('\\int_0^1 x^2 dx');

  await page.getByLabel('Math source', { exact: true }).fill('a^2 + b^2 = c^2');
  await page.getByRole('button', { name: '+ New Math' }).click();
  await expect(math).toHaveCount(3);
  await expect(output).toContainText('a^2 + b^2 = c^2');
  await page.getByLabel('Math source', { exact: true }).fill('x^3 + y^3 = z^3');
  await page.getByRole('button', { name: 'Update selected' }).click();
  await expect(math.filter({ hasText: 'x^3 + y^3 = z^3' })).toHaveCount(1);
  await expect(output).toContainText('x^3 + y^3 = z^3');
  const after = await identitySnapshot();
  const afterIds = new Set(after.map((entry) => entry.id));
  expect(before.every((entry) => afterIds.has(entry.id))).toBe(true);
  expect(after.length).toBeGreaterThan(before.length);
  expect(new Set(after.map((entry) => entry.id)).size).toBe(after.length);
});

test('makes table sizing, complete deletion, insertion gaps, and highlight colours explicit in the public demo', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const tables = editor.locator('table');
  await expect(tables).toHaveCount(1);

  await page.getByLabel('Table rows').fill('3');
  await page.getByLabel('Table columns').fill('4');
  await page.getByRole('button', { name: '+ Table', exact: true }).click();
  await expect(tables).toHaveCount(2);
  const inserted = tables.first();
  await expect(inserted.locator('tr')).toHaveCount(3);
  expect(await inserted.locator('tr').first().locator('th, td').count()).toBe(4);

  await page.getByRole('button', { name: 'Table options', exact: true }).click();
  await page.getByRole('button', { name: 'Add row below', exact: true }).click();
  await expect(inserted.locator('tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Delete column', exact: true }).click();
  expect(await inserted.locator('tr').first().locator('th, td').count()).toBe(3);
  await page.getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(tables).toHaveCount(1);

  const gap = page.getByRole('button', { name: 'Place cursor after title' });
  await gap.click();
  await expect(gap).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Insertion point ready')).toContainText('not a page break');
  await page.getByRole('button', { name: '+ Task', exact: true }).click();
  await expect(editor.locator(':scope > [data-fountain-node="task_list"]')).toHaveAttribute('data-fountain-path', '1');

  const titleText = editor.locator(':scope > h1 [data-fountain-text-path]').first();
  await titleText.evaluate((element) => {
    const text = element.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error('Expected title text.');
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 6);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByLabel('Highlight colour').fill('#ff00aa');
  await page.getByRole('button', { name: 'Apply highlight', exact: true }).click();
  await expect(editor.locator('h1 mark')).toHaveCSS('background-color', 'rgb(255, 0, 170)');
  await page.getByRole('button', { name: 'Remove highlight', exact: true }).click();
  await expect(editor.locator('h1 mark')).toHaveCount(0);
});

test('keeps rich and multiline paste structurally predictable in the public editor', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const technical = editor.locator('p').filter({ hasText: 'Technical prose' }).first();
  await technical.locator('[data-fountain-text-path]').last().evaluate((element) => {
    const text = element.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error('Expected editable text.');
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const richPrevented = await editor.evaluate((target) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html'
        ? '<p><strong> Rich $x$</strong> <a href="/guide" title="Guide">linked</a></p>'
        : type === 'text/plain' ? ' Rich $x$ linked' : '',
    } });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(richPrevented).toBe(true);
  await expect(technical.locator('strong')).toContainText('Rich $x$');
  await expect(technical.locator('a[href="/guide"]')).toHaveAttribute('title', 'Guide');
  await expect(editor.locator('[data-fountain-math]')).toHaveCount(2);

  const cell = editor.locator('table').first().locator('th, td').first();
  await cell.locator('[data-fountain-text-path]').first().evaluate((element) => {
    const text = element.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error('Expected cell text.');
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await editor.evaluate((target) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/html'
        ? '<p>Nested <em>one</em></p><p>Nested two</p>'
        : type === 'text/plain' ? 'Nested one\nNested two' : '',
    } });
    target.dispatchEvent(event);
  });
  await expect(cell).toContainText('Nested one');
  await expect(cell).toContainText('Nested two');
  await expect(cell.locator('em')).toHaveText('one');
  await expect(editor.locator(':scope > p', { hasText: 'Nested one' })).toHaveCount(0);

  const displayMath = editor.locator('[data-fountain-math="block"]').first();
  await displayMath.click();
  await editor.evaluate((target) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [],
      getData: (type: string) => type === 'text/plain' ? 'First pasted line\n\nThird pasted line' : '',
    } });
    target.dispatchEvent(event);
  });
  await expect(editor.locator('[data-fountain-math="block"]')).toHaveCount(0);
  await expect(editor.locator(':scope > p', { hasText: 'First pasted line' })).toBeVisible();
  await expect(editor.locator(':scope > p', { hasText: 'Third pasted line' })).toBeVisible();
});

test('round-trips a Fountain multi-block selection through Chromium clipboard HTML', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const instance = (globalThis as any).fountainBrowserTest.editor;
    const { schema } = instance.state;
    instance.dispatch(instance.state.createTransaction().replace(0, instance.state.doc.childCount, [
      schema.node('heading', { level: 1 }, [schema.text('Alpha title', [schema.mark('strong')])]),
      schema.node('paragraph', {}, [schema.text('Middle paragraph')]),
      schema.node('browser_counter', { count: 5, pageHeight: 0 }),
      schema.node('heading', { level: 2 }, [schema.text('Omega title')]),
      schema.node('paragraph', {}, [schema.text('Destination')]),
    ]));
  });
  await page.evaluate(() => {
    const textNode = (selector: string) => {
      const container = document.querySelector<HTMLElement>(selector);
      return container ? document.createTreeWalker(container, NodeFilter.SHOW_TEXT).nextNode() : null;
    };
    const start = textNode('[data-fountain-path="0"] [data-fountain-text-path]');
    const end = textNode('[data-fountain-path="3"] [data-fountain-text-path]');
    if (!start || !end) throw new Error('Missing internal clipboard fixture text.');
    const range = document.createRange();
    range.setStart(start, 6);
    range.setEnd(end, 5);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Control+c');
  await editor.locator('[data-fountain-path="4"] [data-fountain-text-path]').evaluate((element) => {
    const text = element.firstChild;
    if (!text) throw new Error('Missing clipboard destination text.');
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Control+v');

  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => ({
      type: node.type.name,
      text: node.textContent,
    }))
  ))).toEqual([
    { type: 'heading', text: 'Alpha title' },
    { type: 'paragraph', text: 'Middle paragraph' },
    { type: 'browser_counter', text: '' },
    { type: 'heading', text: 'Omega title' },
    { type: 'paragraph', text: 'Destination' },
    { type: 'heading', text: 'title' },
    { type: 'paragraph', text: 'Middle paragraph' },
    { type: 'browser_counter', text: '' },
    { type: 'heading', text: 'Omega' },
    { type: 'paragraph', text: '' },
  ]);
  await expect(editor.locator('[data-fountain-path="5"] strong')).toHaveText('title');
  await expect(editor.locator('[data-fountain-path="7"]')).toContainText('Count 5');
});

test('round-trips an extension-owned Fountain atom through the Chromium clipboard', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('browser_counter', { count: 17, pageHeight: 0 }),
      schema.node('paragraph', {}, [schema.text('Destination')]),
    ]));
    contract.view.focus();
    contract.commands.commands.selectNode([0]);
  });
  await expect(editor.locator('[data-fountain-path="0"]')).toHaveAttribute('data-fountain-selected-node', 'true');
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Count 17');
  await editor.locator('[data-fountain-path="1"] [data-fountain-text-path]').evaluate((element) => {
    const text = element.firstChild;
    if (!text) throw new Error('Missing atom clipboard destination text.');
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => {
    const selection = (globalThis as any).fountainBrowserTest.editor.state.selection;
    return { kind: selection.kind, path: selection.path, from: selection.from };
  })).toEqual({ kind: 'text', path: [1, 0], from: 'Destination'.length });
  await page.keyboard.press('Control+v');

  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content.map((node: any) => ({
      type: node.type.name,
      attrs: node.attrs,
      text: node.textContent,
    }))
  ))).toEqual([
    { type: 'browser_counter', attrs: { count: 17, pageHeight: 0 }, text: '' },
    { type: 'paragraph', attrs: { align: 'left' }, text: 'Destination' },
    { type: 'browser_counter', attrs: { count: 17, pageHeight: 0 }, text: '' },
    { type: 'paragraph', attrs: { align: 'left' }, text: '' },
  ]);
});

test('round-trips a complex whole Fountain document through the Chromium clipboard exactly', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const source = await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    const paragraph = (content: any[]) => schema.node('paragraph', { align: 'left' }, content);
    const textParagraph = (text: string) => paragraph([schema.text(text)]);
    const cell = (type: 'table_header' | 'table_cell', text: string, attrs: Record<string, unknown> = {}) => (
      schema.node(type, attrs, [textParagraph(text)])
    );
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('heading', { level: 1, align: 'center' }, [
        schema.text('Portable ', [schema.mark('strong')]),
        schema.text('release', [schema.mark('em'), schema.mark('link', {
          href: '/release', title: 'Release details', target: '_self',
        })]),
      ]),
      schema.node('ordered_list', { start: 3 }, [
        schema.node('list_item', {}, [textParagraph('First ordered item')]),
        schema.node('list_item', {}, [
          textParagraph('Parent item'),
          schema.node('bullet_list', {}, [
            schema.node('list_item', {}, [textParagraph('Nested child')]),
          ]),
        ]),
      ]),
      schema.node('table', {}, [
        schema.node('table_row', {}, [
          cell('table_header', 'Quarter', { colspan: 2, rowspan: 1, colwidth: [120, 180], scope: 'colgroup' }),
        ]),
        schema.node('table_row', {}, [
          cell('table_cell', 'North', { colspan: 1, rowspan: 2, colwidth: [120] }),
          cell('table_cell', '10', { colspan: 1, rowspan: 1, colwidth: [180] }),
        ]),
        schema.node('table_row', {}, [
          cell('table_cell', '20', { colspan: 1, rowspan: 1, colwidth: [180] }),
        ]),
      ]),
      schema.node('image_super', {
        src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        alt: 'Portable diagram', title: 'Architecture', caption: 'The whole image node survives.',
        width: '320px', height: '180px', align: 'right', srcset: '', sizes: '', loading: 'eager', decoding: 'sync',
      }),
      schema.node('audio', {
        src: '/briefing.mp3', title: 'Release briefing', caption: 'Timestamped briefing',
        controls: true, autoplay: false, loop: true, muted: false, preload: 'none',
        controlsList: 'nodownload', crossOrigin: 'anonymous', disableRemotePlayback: true,
        tracks: [{ src: '/briefing-en.vtt', kind: 'captions', srclang: 'en', label: 'English', default: true }],
      }),
      schema.node('browser_counter', { count: 29, pageHeight: 0 }),
      paragraph([
        schema.text('Inline image: '),
        schema.node('inline_image', {
          src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
          alt: 'badge', title: 'Inline badge', width: '1em', height: '1em', align: 'center',
          srcset: '', sizes: '', loading: 'lazy', decoding: 'async',
        }),
        schema.text(' complete.'),
      ]),
    ]));
    contract.view.focus();
    contract.commands.commands.selectAll();
    return contract.editor.getJSON();
  });
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('all');
  await page.keyboard.press('Control+c');

  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('paragraph', {}, [schema.text('Replace this destination')]),
    ]));
    contract.view.focus();
    contract.commands.commands.selectAll();
  });
  await page.keyboard.press('Control+v');

  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.getJSON())).toEqual(source);
  await expect(editor.locator('[data-fountain-node="browser_counter"]')).toContainText('Count 29');
  await expect(editor.locator('audio track[kind="captions"][srclang="en"]')).toHaveCount(1);
  await expect(editor.locator('td[rowspan="2"]')).toContainText('North');
});

test('copies clean semantic Fountain HTML into an external browser editor', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/browser-tests.html');
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    const paragraph = (content: any[]) => schema.node('paragraph', {}, content);
    const cell = (text: string) => schema.node('table_cell', {}, [paragraph([schema.text(text)])]);
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('heading', { level: 2 }, [schema.text('Release notes')]),
      paragraph([
        schema.text('Portable ', [schema.mark('strong')]),
        schema.text('documentation', [schema.mark('link', { href: '/docs', title: 'Docs', target: '_self' })]),
      ]),
      schema.node('ordered_list', { start: 4 }, [
        schema.node('list_item', {}, [paragraph([schema.text('Preserve structure')])]),
        schema.node('list_item', {}, [paragraph([schema.text('Use standard HTML')])]),
      ]),
      schema.node('table', {}, [schema.node('table_row', {}, [cell('Feature'), cell('Ready')])]),
      schema.node('image_super', {
        src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        alt: 'Portable diagram', caption: 'Architecture preview', width: '120px', height: '80px',
      }),
      paragraph([schema.text('')]),
    ]));
    contract.view.focus();
  });
  await editor.press('Control+a');
  await expect.poll(() => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.selection.kind)).toBe('all');
  await page.keyboard.press('Control+c');

  const external = await page.evaluateHandle(() => {
    const target = document.createElement('div');
    target.contentEditable = 'true';
    target.setAttribute('role', 'textbox');
    target.setAttribute('aria-label', 'External browser editor');
    document.body.appendChild(target);
    target.focus();
    return target;
  });
  await page.keyboard.press('Control+v');
  const target = page.getByRole('textbox', { name: 'External browser editor' });
  await expect(target.getByRole('heading', { name: 'Release notes', level: 2 })).toBeVisible();
  await expect(target.locator('strong')).toHaveText('Portable ');
  await expect(target.locator('a[href="/docs"]')).toHaveText('documentation');
  await expect(target.locator('ol[start="4"] li')).toHaveText(['Preserve structure', 'Use standard HTML']);
  await expect(target.locator('td')).toHaveText(['Feature', 'Ready']);
  await expect(target.locator('figure img[alt="Portable diagram"]')).toHaveCount(1);
  await expect(target.locator('figcaption')).toHaveText('Architecture preview');
  await expect(target.locator('[data-fountain-path], [data-fountain-widget], [data-fountain-selected-node], [data-fountain-clipboard]')).toHaveCount(0);
  await external.dispose();
});

test('copies readable Fountain text into a plain-text external editor', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/browser-tests.html');
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const item = (text: string) => schema.node('list_item', {}, [paragraph(text)]);
    const cell = (text: string) => schema.node('table_cell', {}, [paragraph(text)]);
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('heading', { level: 2 }, [schema.text('Clipboard checklist')]),
      schema.node('bullet_list', {}, [item('Copy structure'), item('Keep it readable')]),
      schema.node('table', {}, [
        schema.node('table_row', {}, [cell('Format'), cell('Result')]),
        schema.node('table_row', {}, [cell('Text'), cell('Ready')]),
      ]),
      schema.node('image_super', {
        src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        alt: 'Clipboard diagram', caption: '',
      }),
    ]));
    contract.view.focus();
    contract.commands.commands.selectAll();
  });
  await page.keyboard.press('Control+c');
  await page.evaluate(() => {
    const textarea = document.createElement('textarea');
    textarea.setAttribute('aria-label', 'External plain-text editor');
    document.body.appendChild(textarea);
    textarea.focus();
  });
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('textbox', { name: 'External plain-text editor' })).toHaveValue([
    'Clipboard checklist',
    '- Copy structure',
    '- Keep it readable',
    'Format\tResult',
    'Text\tReady',
    '[Image: Clipboard diagram]',
  ].join('\n'));
  // A terminal image does not imply an authored blank paragraph. Conversely,
  // actual empty paragraphs and trailing spaces must not be trimmed on copy.
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { schema } = contract.editor.state;
    contract.editor.dispatch(contract.editor.state.createTransaction().replace(0, contract.editor.state.doc.childCount, [
      schema.node('paragraph', {}, [schema.text('Verbatim tail  ')]),
      schema.node('paragraph', {}, [schema.text('')]),
      schema.node('paragraph', {}, [schema.text('')]),
    ]));
    contract.view.focus(); contract.commands.commands.selectAll();
  });
  await page.keyboard.press('Control+c');
  const destination = page.getByRole('textbox', { name: 'External plain-text editor' });
  await destination.fill(''); await destination.focus(); await page.keyboard.press('Control+v');
  await expect(destination).toHaveValue('Verbatim tail  \n\n');
});

test('copies math to external rich and plain-text editors without renderer controls', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This exercises Chromium\'s operating-system clipboard bridge.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const source = editor.locator('[data-fountain-math="block"]').filter({ hasText: '\\sum_{i=1}^{n} i' });
  const renderedFormula = source.locator('.fountain-math__output');
  // Click the rendered formula rather than the whole NodeView. Once selected,
  // the same NodeView also contains its source input and cross-platform layout
  // can otherwise make a later parent click target that editor instead.
  await renderedFormula.click();
  await expect(page.locator('[aria-label="Edit math source"]:visible')).toBeVisible();
  await page.keyboard.press('Control+c');

  await page.evaluate(() => {
    const target = document.createElement('div');
    target.contentEditable = 'true';
    target.setAttribute('role', 'textbox');
    target.setAttribute('aria-label', 'External math rich editor');
    document.body.appendChild(target);
    target.focus();
  });
  await page.keyboard.press('Control+v');
  const richTarget = page.getByRole('textbox', { name: 'External math rich editor' });
  await expect(richTarget.locator('[data-fountain-math="block"]')).toHaveAttribute(
    'data-latex',
    '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}',
  );
  await expect(richTarget.locator('code')).toHaveText('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
  await expect(richTarget.locator('input, button, [data-fountain-path], [data-fountain-selected-node]')).toHaveCount(0);

  await renderedFormula.click();
  await expect(source).toHaveAttribute('data-fountain-math-selected', 'true');
  await page.keyboard.press('Control+c');
  await page.evaluate(() => {
    const target = document.createElement('textarea');
    target.setAttribute('aria-label', 'External math plain-text editor');
    document.body.appendChild(target);
    target.focus();
  });
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('textbox', { name: 'External math plain-text editor' }))
    .toHaveValue('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
});

test('renders repeated empty paragraphs and removes each visible line', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const blocks = editor.locator(':scope > [data-fountain-path]');
  const before = await blocks.count();
  const initialPlaceholders = await editor.locator('[data-fountain-caret-placeholder]').count();
  const target = editor.locator(':scope > [data-fountain-node="paragraph"]', { hasText: /\S/ }).last();
  const initialHeight = await target.evaluate((element) => element.getBoundingClientRect().height);
  await selectBlockEnd(target);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(blocks).toHaveCount(before + 3);
  const emptyLines = blocks.filter({ has: page.locator('[data-fountain-caret-placeholder]') });
  await expect(emptyLines).toHaveCount(initialPlaceholders + 3);
  const geometry = await emptyLines.evaluateAll((items) => items.map((item) => {
    const box = item.getBoundingClientRect();
    return { top: box.top, height: box.height };
  }));
  expect(geometry.every(({ height }) => height > 0)).toBe(true);
  expect(new Set(geometry.map(({ top }) => Math.round(top))).size).toBe(initialPlaceholders + 3);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(blocks).toHaveCount(before);
  await expect(editor.locator('[data-fountain-caret-placeholder]')).toHaveCount(initialPlaceholders);
  const restoredHeight = await target.evaluate((element) => element.getBoundingClientRect().height);
  expect(Math.abs(restoredHeight - initialHeight)).toBeLessThan(1);
});

test('undoes and redoes real typing with both common browser keyboard chords', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await selectBlockEnd(editor.locator(':scope > p').first());
  const firstText = () => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent
  ));
  await page.keyboard.type('!');
  await expect.poll(firstText).toBe('Alpha Beta!');
  await page.keyboard.press('Control+z');
  await expect.poll(firstText).toBe('Alpha Beta');
  await page.keyboard.press('Control+y');
  await expect.poll(firstText).toBe('Alpha Beta!');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(firstText).toBe('Alpha Beta!');
});

test('keeps a backward DOM selection backward after model synchronization', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const expected = await editor.locator('[data-fountain-text-path]').first().evaluate((wrapper) => {
    const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT);
    const leaves: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) leaves.push(node as Text);
    const start = leaves[0];
    const end = leaves.at(-1);
    if (!start || !end) throw new Error('Expected browser-test text.');
    const selection = document.getSelection();
    selection?.setBaseAndExtent(end, end.data.length, start, 1);
    document.dispatchEvent(new Event('selectionchange'));
    return { anchorText: end.data, anchorOffset: end.data.length, to: wrapper.textContent?.length ?? 0 };
  });
  await expect.poll(() => page.evaluate(() => {
    const selection = document.getSelection();
    return selection ? [selection.anchorNode?.textContent, selection.anchorOffset, selection.focusOffset] : [];
  })).toEqual([expected.anchorText, expected.anchorOffset, 1]);
  await expect.poll(() => page.evaluate(() => {
    const selection = (globalThis as any).fountainBrowserTest.editor.state.selection;
    return [selection.from, selection.to];
  })).toEqual([1, 10]);
});

test('preserves a backward selection made with real keyboard input', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const paragraph = editor.locator('[data-fountain-path="1"]');
  await paragraph.click();
  await page.keyboard.press('End');
  for (let index = 0; index < 6; index += 1) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => {
    const selection = document.getSelection();
    return {
      text: selection?.toString(),
      backward: Boolean(selection && selection.anchorOffset > selection.focusOffset),
    };
  })).toEqual({ text: 'agraph', backward: true });
});

test('replaces a backward selection made by a real reverse pointer drag', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const wrapper = editor.locator('[data-fountain-text-path="1.0"]');
  const box = await wrapper.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 12 });
  await page.mouse.up();

  const selected = await page.evaluate(() => {
    const dom = document.getSelection();
    const model = (globalThis as any).fountainBrowserTest.editor.state.selection;
    return {
      text: dom?.toString() ?? '',
      backward: Boolean(dom && dom.anchorNode === dom.focusNode && dom.anchorOffset > dom.focusOffset),
      path: model.path,
      from: model.from,
      to: model.to,
    };
  });
  expect(selected.text.length).toBeGreaterThan(3);
  expect(selected.backward).toBe(true);
  expect(selected.path).toEqual([1, 0]);
  expect(selected.to).toBeGreaterThan(selected.from);

  const original = 'Second paragraph';
  const expected = `${original.slice(0, selected.from)}X${original.slice(selected.to)}`;
  await page.keyboard.type('X');
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(1).textContent
  ))).toBe(expected);
});

test('turns multi-format and multi-block selections into visible paragraph boundaries', async ({ page }, info) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const contract = (globalThis as any).fountainBrowserTest;
    contract.commands.commands.selectText([0, 0], 0, 5);
    contract.commands.commands.toggleMark('strong');
    contract.commands.commands.closeHistory();
    contract.commands.commands.selectTextRange([0, 0], 2, [0, 1], 3);
    contract.view.focus();
  });
  await page.keyboard.press('Enter');
  await expect(editor.locator(':scope > p')).toHaveCount(4);
  await expect(editor.locator(':scope > p').nth(0)).toHaveText('Al');
  await expect(editor.locator(':scope > p').nth(1)).toHaveText('ta');
  const firstGeometry = await editor.locator(':scope > p').nth(0).evaluate((element) => element.getBoundingClientRect());
  const secondGeometry = await editor.locator(':scope > p').nth(1).evaluate((element) => element.getBoundingClientRect());
  expect(secondGeometry.top).toBeGreaterThan(firstGeometry.top);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator(':scope > p')).toHaveCount(3);
  await expect(editor.locator(':scope > p').first()).toHaveText('Alpha Beta');
  await expect.poll(() => readDocumentDOMText(editor.locator(':scope > p').first().locator('strong'))).toBe('Alpha');

  await page.reload();
  const freshEditor = page.getByRole('textbox', { name: 'Browser contract editor' });
  await page.evaluate(() => {
    const textPoint = (path: string, offset: number) => {
      const wrapper = document.querySelector<HTMLElement>(`[data-fountain-text-path="${path}"]`);
      const walker = wrapper && document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
      });
      let remaining = offset;
      for (let text = walker?.nextNode(); text; text = walker?.nextNode()) {
        const length = text.textContent?.length ?? 0;
        if (remaining <= length) return { wrapper, text, offset: remaining };
        remaining -= length;
      }
      return { wrapper, text: null, offset: 0 };
    };
    const start = textPoint('0.0', 5);
    const end = textPoint('1.0', 6);
    if (!start.wrapper || !start.text || !end.text) throw new Error('Expected both paragraph text nodes.');
    start.wrapper.closest<HTMLElement>('[contenteditable="true"]')?.focus();
    const selection = document.getSelection();
    selection?.setBaseAndExtent(end.text, end.offset, start.text, start.offset);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect.poll(() => page.evaluate(() => document.getSelection()?.anchorOffset)).toBe(6);
  await page.keyboard.press('Enter');
  await expect(freshEditor.locator(':scope > p')).toHaveCount(3);
  await expect(freshEditor.locator(':scope > p').nth(0)).toHaveText('Alpha');
  await info.attach('native-range-enter-state', { contentType: 'application/json', body: JSON.stringify(await freshEditor.evaluate(element => ({
    html: element.innerHTML,
    widgetCount: element.querySelectorAll('[data-fountain-widget="remote"]').length,
    document: (globalThis as any).fountainBrowserTest.editor.getJSON(),
  })), null, 2) });
  await expect(freshEditor.locator('[data-fountain-widget="remote"]')).toHaveCount(1);
  await expect.poll(() => readDocumentDOMText(freshEditor.locator(':scope > p').nth(1))).toBe(' paragraph');
  await freshEditor.screenshot({ path: info.outputPath('range-enter-single-widget.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(freshEditor.locator(':scope > p').nth(0)).toHaveText('Alpha Beta');
  await expect.poll(() => readDocumentDOMText(freshEditor.locator(':scope > p').nth(1))).toBe('Second paragraph');
  await expect(freshEditor.locator('[data-fountain-widget="remote"]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.content
      .filter((node: any) => node.type.name === 'paragraph').slice(0, 2).map((node: any) => node.textContent)
  ))).toEqual(['Alpha Beta', 'Second paragraph']);
});

test('visibly splits and joins ordinary paragraphs with both deletion directions', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const blocks = editor.locator(':scope > p[data-fountain-path]');
  const expectJoinedContent = async (text: string) => {
    // This fixture deliberately renders a non-document "Remote" cursor label.
    // Verify both the visible content and the model without treating that
    // retained widget as text inserted by the paragraph join.
    await expect.poll(() => blocks.first().evaluate(element => {
      const content = element.cloneNode(true) as HTMLElement;
      content.querySelectorAll('[data-fountain-widget]').forEach(widget => widget.remove());
      return content.textContent;
    })).toBe(text);
    const widget = blocks.first().locator('[data-fountain-widget="remote"]');
    await expect(widget).toHaveCount(1);
    await expect(widget).toHaveText('Remote');
    await expect(widget).toHaveAttribute('contenteditable', 'false');
    expect(await page.evaluate(() => {
      const model = (globalThis as any).fountainBrowserTest.editor;
      return { text: model.state.doc.child(0).textContent, includesWidget: JSON.stringify(model.getJSON()).includes('Remote') };
    })).toEqual({ text, includesWidget: false });
  };
  await blocks.first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(blocks).toHaveCount(4);
  await expect(blocks.nth(1).locator('[data-fountain-caret-placeholder]')).toHaveCount(1);
  const emptyGeometry = await blocks.nth(1).evaluate((element) => element.getBoundingClientRect());
  expect(emptyGeometry.height).toBeGreaterThan(0);

  await page.keyboard.type('Bridge');
  await expect(blocks.nth(1)).toHaveText('Bridge');
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(blocks).toHaveCount(3);
  await expectJoinedContent('Alpha BetaBridge');

  await blocks.first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await expect(blocks).toHaveCount(2);
  await expectJoinedContent('Alpha BetaBridgeSecond paragraph');
});

test('deletes an adjacent inline atom without eating surrounding text', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Browser contract editor' });
  const setFixture = async (direction: 'backward' | 'forward') => page.evaluate((value) => {
    const contract = (globalThis as any).fountainBrowserTest;
    const { editor: instance } = contract;
    const paragraph = instance.state.schema.node('paragraph', {}, [
      instance.state.schema.text('Before'),
      instance.state.schema.node('hard_break'),
      instance.state.schema.text('After'),
    ]);
    const offset = value === 'backward' ? 0 : 6;
    const path = value === 'backward' ? [0, 2] : [0, 0];
    instance.dispatch(instance.state.createTransaction().replace(0, instance.state.doc.childCount, [paragraph]));
    contract.commands.commands.selectText(path, offset);
    contract.view.focus();
  }, direction);

  await setFixture('backward');
  const hardBreak = editor.locator('br[data-fountain-node="hard_break"]');
  await expect(hardBreak).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(hardBreak).toHaveCount(0);
  await expect(editor).toHaveText('BeforeAfter');

  await setFixture('forward');
  await page.keyboard.press('Delete');
  await expect(hardBreak).toHaveCount(0);
  await expect(editor).toHaveText('BeforeAfter');
});

test('unwraps and exits an inserted quote with ordinary browser keys', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const quotes = editor.locator(':scope > blockquote[data-fountain-path]');
  const before = await quotes.count();
  await page.getByRole('button', { name: '❝ Quote' }).click();
  await expect(quotes).toHaveCount(before + 1);
  const inserted = quotes.filter({ hasText: 'A thought worth keeping…' });
  await expect(inserted).toHaveCount(1);
  await inserted.locator('[data-fountain-text-path]').first().evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error('Expected quote text.');
    document.getSelection()?.setBaseAndExtent(text, 0, text, 0);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Backspace');
  await expect(quotes).toHaveCount(before);
  await expect(editor.locator(':scope > p[data-fountain-path]').filter({ hasText: 'A thought worth keeping…' })).toHaveCount(1);

  await page.getByRole('button', { name: '❝ Quote' }).click();
  const second = quotes.filter({ hasText: 'A thought worth keeping…' });
  await selectBlockEnd(second);
  await page.keyboard.press('Enter');
  await expect(second.locator('[data-fountain-caret-placeholder]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(quotes).toHaveCount(before + 1);
  await expect(editor.locator(':scope > p[data-fountain-path] [data-fountain-caret-placeholder]')).toHaveCount(1);
});

test('publishes semantic selection controls and table interaction in the demo gallery', async ({ page }) => {
  await page.goto('/demos/svelte-report.html');
  await expect(page.getByRole('heading', { name: 'Structured data report' })).toBeVisible();
  await expect(page.getByText('Table editing', { exact: true })).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Svelte report editor' });
  await expect(editor).toContainText('Quarterly service report');

  await page.locator('[data-fountain-path="2.0.0"]').click();
  await page.locator('[data-fountain-path="2.1.2"]').click({ modifiers: ['Shift'] });
  await expect(page.locator('[data-fountain-selected-cell="true"]')).toHaveCount(6);

  await page.getByRole('button', { name: 'Place cursor after title' }).click();
  await expect(page.locator('[data-fountain-path="1"]')).toHaveAttribute('data-fountain-gap', 'before');
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString() ?? '')).toContain('Quarterly service report');
});

test('edits, validates, disables and resets the Angular campaign brief form', async ({ page }, info) => {
  await angularBriefFormJourney(page, info);
});

test('runs campaign images, native media and safe embeds through Angular with honest upload boundaries', async ({ page }) => {
  await page.goto('/demos/angular-media.html');
  await expect(page.locator('fountain-angular-campaign-editor')).toHaveCSS('display', 'block');
  await expect(page.getByRole('heading', { name: 'Media-rich campaign story' })).toBeVisible();

  const editor = page.getByRole('textbox', { name: 'Angular campaign editor' });
  await expect(editor.locator('[data-fountain-node="inline_image"]')).toHaveCount(1);
  const figure = editor.locator('.fountain-image');
  await expect(figure).toHaveCount(1);
  await expect(figure.getByRole('textbox', { name: 'Image caption' })).toHaveValue(/Select me to edit/);
  await expect(figure.getByRole('slider', { name: 'Resize image from right' })).toBeVisible();

  const imageBytes = await editor.evaluate((element) => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
    const context = canvas.getContext('2d')!; context.fillStyle = '#6044ff'; context.fillRect(0, 0, 32, 32);
    const base64 = canvas.toDataURL('image/png').split(',')[1];
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'portable.png', { type: 'image/png' }));
    element.dispatchEvent(new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
      clientX: 20,
      clientY: 20,
    }));
    return base64;
  });

  const status = page.getByRole('status', { name: 'Upload status' });
  await expect(status).toContainText('Added portable.png locally.');
  await expect(editor.locator('.fountain-image')).toHaveCount(2);
  const droppedImage = editor.locator('.fountain-image img[alt="portable.png"]');
  await expect(droppedImage).toBeVisible();
  await expect(droppedImage).toHaveAttribute('src', `data:image/png;base64,${imageBytes}`);
  await droppedImage.scrollIntoViewIfNeeded();
  await expect.poll(() => droppedImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(32);
  await expect(page.locator('.demo-output pre')).toContainText('Local image; embedded in the document.');

  await expect(editor.locator('.fountain-media--audio audio[controls]')).toHaveCount(1);
  await expect(editor.locator('.fountain-media--video video[controls][playsinline]')).toHaveCount(1);
  await expect(editor.locator('.fountain-media--file .fountain-file')).toContainText('campaign-artwork.svg');
  await expect(editor.locator('.fountain-media--file .fountain-file__preview')).toHaveAttribute('alt', 'Preview of campaign-artwork.svg');
  await expect(editor.locator('.fountain-media--file .fountain-file__download')).toHaveText('Download file');
  await editor.locator('.fountain-media--file').getByRole('button', { name: 'Select attachment' }).click();
  const selectedMedia = page.getByRole('group', { name: 'Selected media attributes' });
  // A reader must scroll back to the author controls before editing them.
  // fill() alone can focus an off-screen input without moving the viewport.
  await selectedMedia.scrollIntoViewIfNeeded();
  await expect(selectedMedia).toBeInViewport();
  await selectedMedia.getByLabel('Media title or filename').fill('campaign-preview.svg');
  await selectedMedia.getByLabel('Media caption or description').fill('Editable attachment metadata with an image preview.');
  await selectedMedia.getByRole('button', { name: 'Update selected media' }).click();
  await expect(editor.locator('.fountain-media--file .fountain-file')).toContainText('campaign-preview.svg');
  await expect(editor.locator('.fountain-media--file .fountain-file__preview')).toHaveAttribute('alt', 'Preview of campaign-preview.svg');
  await expect(page.locator('.demo-output pre')).toContainText('Editable attachment metadata with an image preview.');
  const embed = editor.locator('.fountain-media--embed iframe');
  await expect(embed).toHaveAttribute('src', /youtube-nocookie\.com\/embed/);
  await expect(embed).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  await expect(embed).toHaveAttribute('title', 'Approved campaign embed');

  await editor.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['framework-neutral audio'], 'voice.mp3', { type: 'audio/mpeg' }));
    element.dispatchEvent(new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
      clientX: 20,
      clientY: 20,
    }));
  });
  await expect(status).toContainText('uploads need a host adapter returning a persistent URL');
  await expect(editor.locator('.fountain-media--audio')).toHaveCount(1);
  await expect(page.locator('.demo-output pre')).not.toContainText('voice.mp3');
});

test('uses the public React media workflow for native playback, provider-gated embeds, and asset uploads', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Insert audio, video, file, or embed' }).click();
  await page.getByLabel('Media URL').fill('https://cdn.example.com/podcast.mp3');
  await page.getByLabel('Media title').fill('Product podcast');
  await page.getByLabel('Media caption').fill('A framework-neutral audio node.');
  await page.getByRole('button', { name: 'Insert URL' }).click();
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await expect(editor.locator('.fountain-media--audio audio[controls]')).toHaveCount(1);
  await expect(editor.locator('.fountain-media--audio')).toContainText('A framework-neutral audio node.');

  await editor.locator('.fountain-media--audio figcaption').click();
  await page.getByRole('button', { name: 'Edit selected media' }).click();
  await expect(page.getByLabel('Media type')).toBeDisabled();
  await page.getByLabel('Media title').fill('Edited podcast');
  await page.getByRole('button', { name: 'Save media' }).click();
  await expect(editor.locator('.fountain-media--audio')).toHaveAttribute('aria-label', '[Audio: Edited podcast]');

  await editor.locator('.fountain-media--audio figcaption').click();
  await page.keyboard.press('Delete');
  await expect(editor.locator('.fountain-media--audio')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('.fountain-media--audio')).toHaveAttribute('aria-label', '[Audio: Edited podcast]');

  await editor.locator('.fountain-media--audio figcaption').click();
  await page.getByRole('button', { name: 'Edit selected media' }).click();
  const replacement = 'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3';
  await page.locator('input[type="file"][accept^="audio/"]').setInputFiles({
    name: 'revised.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('replacement audio'),
  });
  await expect(page.getByLabel('Media URL')).toHaveValue(replacement);
  await expect(page.getByLabel('Media title')).toHaveValue('revised');
  await expect(page.getByLabel('Media caption')).toHaveValue('Uploaded through the local demo adapter.');
  await page.getByLabel('Media caption').fill('New recording');
  const panel = page.locator('form.is-media');
  expect(await panel.evaluate(form => form.scrollWidth <= form.clientWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath('replacement.png') });
  await page.getByRole('button', { name: 'Save media' }).click();
  await expect(editor.locator('.fountain-media--audio audio')).toHaveAttribute('src', replacement);
  await expect(editor.locator('.fountain-media--audio figcaption')).toHaveText('New recording');

  await editor.locator(':scope > [data-fountain-node="paragraph"]').last().click();
  await page.getByRole('button', { name: 'Insert audio, video, file, or embed' }).click();
  await page.getByLabel('Media type').selectOption('embed');
  await page.getByLabel('Media URL').fill('https://untrusted.example/embed/42');
  await page.getByLabel('Media title').fill('Rejected iframe');
  await page.getByRole('button', { name: 'Insert URL' }).click();
  await expect(page.getByLabel('Media URL')).toBeVisible();
  await expect(editor.locator('iframe')).toHaveCount(0);
  await page.getByLabel('Media URL').fill('https://vimeo.com/12345678');
  await page.getByLabel('Media title').fill('Approved Vimeo demo');
  await page.getByRole('button', { name: 'Insert URL' }).click();
  await expect(editor.locator('.fountain-media--embed iframe')).toHaveAttribute('src', 'https://player.vimeo.com/video/12345678');
  await expect(editor.locator('.fountain-media--embed iframe')).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');

  const upload = page.locator('input[type="file"][accept^="audio/"]');
  await upload.setInputFiles({ name: 'voice.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('demo audio') });
  await expect(page.getByRole('status').filter({ hasText: /Uploading voice\.mp3|voice\.mp3 inserted/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'voice.mp3 inserted' })).toBeVisible();
  await expect(editor.locator('.fountain-media--audio')).toHaveCount(2);
  await expect(page.getByLabel('Media title')).toHaveValue('voice');
  await page.getByLabel('Media caption').fill('Second recording');
  await page.getByRole('button', { name: 'Save media' }).click();
  await expect(editor.locator('.fountain-media--audio')).toHaveCount(2);
  await expect(editor.locator('.fountain-media--audio figcaption')).toHaveText(['New recording', 'Second recording']);
});

test('streams an optional AI proposal outside the document until review is ready', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const original = await editor.textContent();
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  await panel.getByRole('button', { name: 'Improve' }).click();

  await expect(panel.locator('.fountain-ai-review__status')).toHaveText('Generating…');
  const streamingState = await panel.evaluate((element) => ({
    stop: [...element.querySelectorAll('button')].some((button) => button.textContent === 'Stop generating'),
    accept: [...element.querySelectorAll('button')].some((button) => button.textContent === 'Accept change'),
    partial: element.querySelector('[aria-busy="true"] ins')?.textContent ?? '',
  }));
  expect(streamingState.stop).toBe(true);
  expect(streamingState.accept).toBe(false);
  expect(streamingState.partial.length).toBeGreaterThan(0);
  expect(await editor.textContent()).toBe(original);

  await expect(panel.locator('.fountain-ai-review__status')).toHaveText('Review needed');
  await expect(panel.getByRole('button', { name: 'Accept change' })).toBeVisible();
  await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0);
  expect(await editor.textContent()).toBe(original);
});

test('reports a stale AI proposal without overwriting newer typing or throwing in the page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const paragraph = editor.locator(':scope > p').first();
  await paragraph.click({ position: { x: 80, y: 12 } });
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  await panel.getByRole('button', { name: 'Improve' }).click();
  const accept = panel.getByRole('button', { name: 'Accept change' });
  await expect(accept).toBeVisible();
  await paragraph.click({ position: { x: 80, y: 12 } });
  await page.keyboard.type('revision');
  await expect(paragraph).toContainText('revision');
  const edited = await editor.textContent();
  await accept.click();
  await expect(panel.getByRole('alert')).toContainText('document changed');
  await expect(accept).toHaveCount(0);
  expect(await editor.textContent()).toBe(edited);
  expect(errors).toEqual([]);
});

test('preserves whitespace when an AI proposal ends at a formatting boundary', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await editor.locator(':scope > p').first().click({ position: { x: 80, y: 12 } });
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  await panel.getByRole('button', { name: 'Improve' }).click();
  await expect(panel.locator('.fountain-ai-review__status')).toHaveText('Review needed');
  await panel.getByRole('button', { name: 'Accept change' }).click();

  await expect(editor).toContainText('This is the FountainJS engine');
  await expect(editor).not.toContainText('This is theFountainJS engine');
  await expect(page.locator('.studio__export pre')).toContainText('the **FountainJS engine**');
});

test('runs a host-owned multi-turn AI conversation with reusable prompts and clear confirmation', async ({ page }) => {
  await page.goto('/');
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  const conversation = panel.getByRole('region', { name: 'Multi-turn conversation' });
  const message = conversation.getByRole('textbox', { name: 'Message' });

  await expect(conversation.getByText('No messages yet.', { exact: false })).toBeVisible();
  await conversation.getByRole('button', { name: 'Use prompt' }).click();
  await expect(message).toHaveValue('Challenge the strongest assumption in this discussion and suggest a safer alternative.');
  await conversation.getByRole('button', { name: 'Send' }).click();
  await expect(conversation.getByText('Responding…')).toBeVisible();
  await expect(conversation.getByText('I can keep this discussion across turns.', { exact: false })).toBeVisible();
  await expect(conversation.getByText('Ready', { exact: true })).toBeVisible();

  await message.fill('What did I ask before?');
  await conversation.getByRole('button', { name: 'Send' }).click();
  await expect(conversation.getByText('This is follow-up 2.', { exact: false })).toBeVisible();
  await expect(conversation.locator('.fountain-ai-conversation__messages article')).toHaveCount(4);
  await expect(conversation.getByText('Ready', { exact: true })).toBeVisible();

  await conversation.getByRole('button', { name: 'Clear history' }).click();
  await expect(conversation.getByRole('button', { name: 'Confirm clear' })).toBeVisible();
  await conversation.getByRole('button', { name: 'Confirm clear' }).click();
  await expect(conversation.locator('.fountain-ai-conversation__messages article')).toHaveCount(0);
  await expect(conversation.getByText('No messages yet.', { exact: false })).toBeVisible();
});

test('reviews generated media before the normal host upload inserts one undoable node', async ({ page }) => {
  await page.goto('/');
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  const workflow = panel.getByRole('region', { name: 'Generated asset review' });
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const before = await editor.textContent();
  await expect(workflow.locator('details')).toContainText('"includesDocumentContent": false');

  await workflow.getByRole('button', { name: 'Generate preview' }).click();
  await expect(workflow.locator('.fountain-ai-media__status')).toContainText('Generating');
  await expect(workflow.locator('.fountain-ai-media__status')).toHaveText('Review required');
  await expect(workflow.getByRole('img', { name: 'A clear launch diagram for a modular editor' })).toBeVisible();
  await expect(workflow.getByText('local canvas adapter · deterministic browser demo')).toBeVisible();
  expect(await editor.textContent()).toBe(before);
  await expect(editor.locator(':scope > figure.fountain-image')).toHaveCount(0);

  await workflow.getByRole('button', { name: 'Upload and insert' }).click();
  await expect(workflow.getByText('Inserted', { exact: true })).toBeVisible();
  await expect(editor.locator(':scope > figure.fountain-image')).toHaveCount(1);
  await expect(editor.locator(':scope > figure.fountain-image img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(editor.locator(':scope > figure.fountain-image')).toHaveCount(0);
  expect(await editor.textContent()).toBe(before);
});

test('reviews a schema-aware agent tool proposal before one-step apply and undo', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const original = await editor.textContent();
  const panel = page.locator('.optional-ai');
  await panel.locator(':scope > summary').click();
  const tools = panel.getByRole('region', { name: 'Schema-aware agent document tools' });

  await tools.getByRole('button', { name: 'Plan structured section' }).click();
  await expect(tools.getByRole('status')).toHaveText('Preview ready. The live document is still unchanged.');
  await expect(tools).toContainText('Status: pending');
  expect(await editor.textContent()).toBe(original);
  await expect(editor).not.toContainText('Agent-proposed next step');

  await tools.getByRole('button', { name: 'Accept structured change' }).click();
  await expect(tools.getByRole('status')).toHaveText('Accepted as one undoable editor transaction.');
  await expect(tools).toContainText('Status: accepted');
  await expect(editor).toContainText('Agent-proposed next step');
  await expect(editor).toContainText('This structured section stays outside the document until you accept it.');

  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(editor).not.toContainText('Agent-proposed next step');
  expect(await editor.textContent()).toBe(original);
});

test('keeps a 1,000-block input update local and paints within budget', async ({ page }) => {
  await page.goto('/browser-tests.html');
  const metrics = await page.evaluate(() => (globalThis as typeof globalThis & {
    fountainBrowserTest: { performanceBudget(): Promise<{
      inputToPaint: number;
      added: number;
      removed: number;
      retainedBlocks: number;
      text: string;
      remainingDOM: number;
    }> };
  }).fountainBrowserTest.performanceBudget());

  expect(metrics.text).toBe('Line 500!');
  expect(metrics.retainedBlocks).toBe(999);
  expect(metrics.added).toBeLessThanOrEqual(3);
  expect(metrics.removed).toBeLessThanOrEqual(3);
  expect(metrics.inputToPaint).toBeLessThan(250);
  expect(metrics.remainingDOM).toBe(0);
});

test('virtualizes 100,000 blocks while preserving scrolling, distant selection, IME, and copy', async ({ page }) => {
  test.setTimeout(60_000);
  const metrics = await page.evaluate(() => (globalThis as typeof globalThis & {
    fountainBrowserTest: { virtualizationBudget(blockCount: number): Promise<{
      blockCount: number;
      createDurationMs: number;
      initialMounted: number;
      scrolledMounted: number;
      scrolledPathMinimum: number;
      scrolledPathMaximum: number;
      anchorInsertDelta: number;
      anchorRestoreDelta: number;
      selectedMounted: boolean;
      composedText: string;
      copyMiddleBefore: boolean;
      copyMiddleDuring: boolean;
      copyRichMiddleDuring: boolean;
      copyHandled: boolean;
      copySelectionComplete: boolean;
      copyRichSelectionComplete: boolean;
      copyMiddleAfter: boolean;
      finalMounted: number;
      totalHeight: number;
      remainingDOM: number;
      printMounted: number;
      printRestored: boolean;
    }> };
  }).fountainBrowserTest.virtualizationBudget(100_000));

  expect(metrics).toMatchObject({
    blockCount: 100_000,
    selectedMounted: true,
    copyMiddleBefore: false,
    copyMiddleDuring: false,
    copyRichMiddleDuring: false,
    copyHandled: true,
    copySelectionComplete: true,
    copyRichSelectionComplete: true,
    copyMiddleAfter: false,
    remainingDOM: 0,
    printMounted: 300,
    printRestored: true,
  });
  expect(metrics.initialMounted).toBeLessThan(100);
  expect(metrics.scrolledMounted).toBeLessThan(100);
  expect(metrics.finalMounted).toBeLessThan(100);
  // The initial caret remains mounted as a pinned island while the viewport
  // itself advances tens of thousands of blocks.
  expect(metrics.scrolledPathMinimum).toBe(0);
  expect(metrics.scrolledPathMaximum).toBeGreaterThan(1_000);
  expect(metrics.scrolledPathMaximum).toBeLessThan(99_000);
  expect(metrics.anchorInsertDelta).toBeGreaterThan(20);
  expect(Math.abs(metrics.anchorRestoreDelta)).toBeLessThan(1);
  expect(metrics.composedText).toBe('東京Virtual browser block 75000');
  expect(metrics.totalHeight).toBeGreaterThan(1_000_000);
  expect(metrics.createDurationMs).toBeLessThan(5_000);
});

test('exports rich tables as HTML Markdown and exposes the compatibility note', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  const source = '<table><tr><th colspan="2" data-colwidth="120,160"><p>First</p><p>Second</p><pre><code>one()\n\ntwo()</code></pre></th></tr></table>';
  await page.getByRole('button', { name: 'Server HTML', exact: true }).click();
  await page.getByLabel('Server HTML input', { exact: true }).fill(source);
  const output = page.locator('.demo-output');
  await expect(output.locator('pre')).toContainText('table_header');
  const original = JSON.parse(await output.locator('pre').innerText());
  await output.getByRole('button', { name: 'markdown', exact: true }).click();
  await expect(output.locator('details')).toContainText('flattened');
  await output.getByRole('checkbox', { name: 'Keep table structure with HTML' }).check();
  await expect(output.locator('details')).toContainText('HTML-enabled Markdown reader');
  const exported = await output.locator('pre').innerText();
  expect(exported).toContain('colspan="2"');
  expect(exported).toContain('one()&#10;&#10;two()');
  await page.locator('.headless-input-tabs').getByRole('button', { name: 'Markdown', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await page.getByLabel('Markdown input', { exact: true }).fill(exported);
  await output.getByRole('button', { name: 'json', exact: true }).click();
  await expect.poll(async () => JSON.parse(await output.locator('pre').innerText())).toEqual(original);
});

test('HTML comments do not insert phantom paragraphs in converted Markdown', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('Before\n\n<!-- internal note -->\n\nAfter');
  const output = page.locator('.demo-output pre');
  await expect(output).toContainText('internal note');
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(async () => expect(JSON.parse(await output.innerText()).content).toHaveLength(2)).toPass();
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('comment');
  await page.getByLabel('Markdown input', { exact: true }).fill('Before\n\n<!-- internal note -->\n\n<p data-fountain-empty="block"></p>\n\nAfter');
  await expect(async () => expect(JSON.parse(await output.innerText()).content).toHaveLength(3)).toPass();
});

test('imported table section order matches the physically rendered source table', async ({ page }) => {
  const source = '<table><tfoot><tr><td>Total</td><td>30</td></tr></tfoot><tbody><tr><td>Build</td><td>10</td></tr><tr><td>Deploy</td><td>20</td></tr></tbody><thead><tr><th scope="col">Stage</th><th scope="col">Minutes</th></tr></thead></table>';
  await page.setContent(source);
  const expected = await page.locator('tr').evaluateAll(rows => rows
    .map(row => ({ top: row.getBoundingClientRect().top, text: row.textContent }))
    .sort((a, b) => a.top - b.top).map(row => row.text));
  expect(expected).toEqual(['StageMinutes', 'Build10', 'Deploy20', 'Total30']);
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill(source);
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  await expect(async () => {
    const table = JSON.parse(await page.locator('.demo-output pre').innerText()).content[0];
    const text = (node: { text?: string; content?: unknown[] }): string => node.text ?? (node.content ?? []).map(child => text(child as typeof node)).join('');
    expect(table.content.map(text)).toEqual(expected);
  }).toPass();
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  await editor.click();
  await page.keyboard.press('Control+a');
  await editor.evaluate((element, html) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: (type: string) => type === 'text/html' ? html : '' } });
    element.dispatchEvent(event);
  }, source);
  await expect(editor.locator('tr')).toHaveText(expected);
  const actual = await editor.locator('tr').evaluateAll(rows => rows
    .map(row => ({ top: row.getBoundingClientRect().top, text: row.textContent }))
    .sort((a, b) => a.top - b.top).map(row => row.text));
  expect(actual).toEqual(expected);
});

test('imports zero-rowspan cells with the same row-group geometry in server and browser', async ({ page }) => {
  const source = '<table><tbody><tr><td rowspan="0">Ada</td><td>Build</td></tr><tr><td>Deploy</td></tr></tbody><tbody><tr><td rowspan="0">Grace</td><td>Review</td></tr><tr><td>Approve</td></tr></tbody></table>';
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill(source);
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  const output = page.locator('.demo-output pre');
  await expect(async () => {
    const table = JSON.parse(await output.innerText()).content[0];
    expect(table.content[0].content[0].attrs.rowspan).toBe(2);
    expect(table.content[2].content[0].attrs.rowspan).toBe(2);
  }).toPass();
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('Zero rowspan');
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  await editor.click();
  await page.keyboard.press('Control+a');
  await editor.evaluate((element, html) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: (type: string) => type === 'text/html' ? html : '' } });
    element.dispatchEvent(event);
  }, source);
  await expect(editor.locator('td[rowspan="2"]')).toHaveCount(2);
  await expect(editor.locator('tr')).toHaveCount(4);
  const ada = await editor.locator('td').filter({ hasText: /^Ada$/ }).boundingBox();
  const deploy = await editor.locator('td').filter({ hasText: /^Deploy$/ }).boundingBox();
  const grace = await editor.locator('td').filter({ hasText: /^Grace$/ }).boundingBox();
  expect(ada).not.toBeNull(); expect(deploy).not.toBeNull(); expect(grace).not.toBeNull();
  expect(Math.abs((ada!.y + ada!.height) - (deploy!.y + deploy!.height))).toBeLessThan(2);
  expect(grace!.y).toBeGreaterThanOrEqual(ada!.y + ada!.height - 1);
});

test('reconstructs HTML tables across Markdown block boundaries', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('<table>\n\n<tr>\n\n<td>\nHi\n</td>\n\n</tr>\n\n</table>');
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  const output = page.locator('.demo-output');
  await expect(async () => {
    const doc = JSON.parse(await output.locator('pre').innerText());
    expect(doc.content.map((node: { type: string }) => node.type)).toEqual(['table']);
    expect(doc.content[0].content[0].content[0].content[0].content[0].text.trim()).toBe('Hi');
  }).toPass();
  await page.getByLabel('Markdown input', { exact: true }).fill('<table><tr><td>\n<pre>\n**Hello**,\n\n_world_.\n</pre>\n</td></tr></table>');
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('protected Markdown block');
  await expect(output.locator('pre')).toContainText('<pre>');
  const inertOutput = JSON.parse(await output.locator('pre').innerText());
  await page.getByRole('checkbox', { name: 'Convert inline HTML formatting' }).check();
  await expect(async () => {
    expect(JSON.parse(await output.locator('pre').innerText())).toEqual(inertOutput);
  }).toPass();
  await expect(output.locator('pre')).toContainText('</pre>');
});

test('applies surrounding HTML formatting without replacing Markdown block content', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('<del>\n\n*Old wording*\n\n</del>\n\nCurrent wording');
  await page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' }).check();
  const output = page.locator('.demo-output');
  await expect(async () => {
    const doc = JSON.parse(await output.locator('pre').innerText());
    expect(doc.content).toHaveLength(2);
    expect(doc.content[0].content[0].marks.map((mark: { type: string }) => mark.type)).toEqual(['strike', 'em']);
    expect(doc.content[1].content[0].marks ?? []).toEqual([]);
  }).toPass();
});

test('converts raw HTML blocks only when the headless demo option is enabled', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  await page.getByLabel('Markdown input', { exact: true }).fill('<div><h2>Imported title</h2><p><strong>Owner</strong> &amp; *literal*</p><a href="javascript:alert(1)">Unsafe</a></div>');
  const output = page.locator('.demo-output');
  await output.getByRole('button', { name: 'html', exact: true }).click();
  await expect(output.locator('pre')).toContainText('&lt;div&gt;');
  const option = page.getByRole('checkbox', { name: 'Convert HTML blocks to rich content' });
  await option.check();
  await expect(output.locator('pre')).toContainText('<h2');
  await expect(output.locator('pre')).toContainText('<strong>Owner</strong>');
  await expect(output.locator('pre')).toContainText('*literal*');
  await expect(output.locator('pre')).not.toContainText('javascript:');
  await option.uncheck();
  await expect(output.locator('pre')).toContainText('&lt;div&gt;');
});

test('projects inline HTML around Markdown nodes only with explicit opt-in and visible fallback', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demos/node-markdown.html');
  const source = page.getByLabel('Markdown input', { exact: true });
  await source.fill('A <em>one **two**</em> three.\n\nA *<a href="/safe">first* second</a>.');
  const output = page.locator('.demo-output');
  await output.getByRole('button', { name: 'html', exact: true }).click();
  await expect(output.locator('pre')).toContainText('&lt;em&gt;');
  const option = page.getByRole('checkbox', { name: 'Convert inline HTML formatting' });
  await option.check();
  await expect(output.locator('pre')).toContainText('<em>one <strong>two</strong></em>');
  await expect(output.locator('pre')).toContainText('<strong>two</strong>');
  await expect(output.locator('pre')).not.toContainText('&lt;em&gt;');
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('not lossless HTML conversion');
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' }).getByRole('listitem')).toHaveCount(1);
  await source.fill('A <script>**readable**</script> after.');
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toContainText('Kept inline HTML as text');
  await expect(output.locator('pre')).toContainText('&lt;script&gt;');
  await expect(output.locator('pre')).toContainText('<strong>readable</strong>');
  await option.uncheck();
  await expect(page.getByRole('list', { name: 'Markdown HTML conversion details' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('shows specific discarded HTML and rejected URL losses in both conversion surfaces', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  const source = 'Notice <unknown-inline>label</unknown-inline><!-- private note --><a href="javascript:privateLink()"> end</a><img src="javascript:privateImage()">';
  const output = page.locator('.demo-output');
  await page.getByLabel('Markdown input', { exact: true }).fill(source);
  await page.getByRole('checkbox', { name: 'Convert inline HTML formatting' }).check();
  const markdownNotes = page.getByRole('list', { name: 'Markdown HTML conversion details' });
  await expect(markdownNotes).toContainText('An HTML comment was omitted: the schema, comment data, or containing projection cannot retain it. Original source must be retained separately.');
  await expect(markdownNotes).toContainText('Unmapped inline HTML elements');
  await expect(markdownNotes).toContainText('Unsafe link URLs');
  await expect(markdownNotes).toContainText('Images with missing or unsafe');
  await expect(markdownNotes).not.toContainText('private');
  await output.getByRole('button', { name: 'html', exact: true }).click();
  await expect(output.locator('pre')).toHaveText('<p>Notice label end</p>');
  await page.locator('.headless-input-tabs').getByRole('button', { name: 'Server HTML', exact: true }).click();
  await page.getByLabel('Server HTML input', { exact: true }).fill(`<p>${source}</p>`);
  const htmlNotes = page.getByRole('list', { name: 'Server HTML conversion details' });
  await expect(htmlNotes.getByRole('listitem')).toHaveCount(4);
  await expect(htmlNotes).toContainText('An HTML comment was omitted: the schema, comment data, or containing projection cannot retain it. Original source must be retained separately.');
  await expect(htmlNotes).toContainText('Unmapped inline HTML elements');
  await expect(htmlNotes).toContainText('Unsafe link URLs');
  await expect(htmlNotes).toContainText('Images with missing or unsafe');
  await expect(htmlNotes).not.toContainText('private');
  await expect(output.locator('pre')).toHaveText('<p>Notice label end</p>');
});

test('repairs source after native nested heading-to-paragraph changes', async ({ page }, info) => {
  await runMarkdownBoundaryRepairJourney(page, info);
});

test('keeps full Markdown export out of real large-issue typing', async ({ page }, info) => {
  await runIssueInputJourney(page, info);
});

test('optional site fonts do not block issue editing', async ({ page }, info) => {
  await runSiteFontJourney(page, info);
});

test('replaces selected nested sibling blocks and media through native pointer input', async ({ page }, info) => {
  await runNestedSiblingRangeJourney(page, info);
});

test('replaces native selections across quote and list ancestors without leaving selected media', async ({ page }, info) => {
  await runCrossContainerRangeJourney(page, info);
});

test('retains different quote attributes through native replacement and JSON export', async ({ page }, info) => {
  await runCrossContainerAttributesJourney(page, info);
});

test('replaces and restores selections across offscreen document content', async ({ page }, info) => {
  await runVirtualSelectionJourney(page, info);
});
