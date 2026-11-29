import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { docxResearchWorkflowJourney } from './docx-research-workflow-journey';

// The original manual audit uses a 90-second budget. Preserve its interactions
// and assertions; record each attempt separately, including CI retries.
test.use({ video: 'on', trace: 'on' });
test.setTimeout(90_000);

test('a researcher edits the actual Word paper and retains spacing through HTML and native export/reopen', async ({ page }, info) => {
  await docxResearchWorkflowJourney(page, info);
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
