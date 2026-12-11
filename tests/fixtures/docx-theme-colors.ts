import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = (body: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;
const relation = (id: string, target: string, external = false) =>
  `<Relationship Id="${id}" Type="${office}/${id}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`;
const color = (name: string, modifier = '') => `<w:color w:val="auto" w:themeColor="${name}"${modifier}/>`;
const line = (label: string, run = '', paragraph = '') => `<w:p>${paragraph ? `<w:pPr>${paragraph}</w:pPr>` : ''}
  <w:r>${run ? `<w:rPr>${run}</w:rPr>` : ''}<w:t>${label}</w:t></w:r></w:p>`;

export const wordThemeSamples = [
  ['Default style color', '#8064a2'],
  ['Mapped paragraph color', '#26584c'],
  ['Character style color', '#c0504d'],
  ['Direct accent color', '#4bacc6'],
  ['Tinted accent color', '#95b3d7'],
  ['Shaded neutral color', '#404040'],
  ['Table style color', '#f79646'],
] as const;

export function makeThemeColorDOCX({ withStyles = true, externalTheme = false, directColor = color('accent5') } = {}) {
  const native = unzipSync(readFileSync(new URL('./native-docx/cooling-report.docx', import.meta.url)));
  const theme = strFromU8(native['word/theme/theme1.xml']!).replace('val="9BBB59"', 'val="26584C"').replace('val="1F497D"', 'val="808080"');
  const styles = `<w:styles xmlns:w="${word}"><w:docDefaults><w:rPrDefault><w:rPr>${color('accent4')}</w:rPr></w:rPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="Mapped"><w:name w:val="Mapped"/><w:basedOn w:val="Normal"/><w:rPr>${color('text1')}</w:rPr></w:style>
    <w:style w:type="character" w:styleId="Accent"><w:name w:val="Accent"/><w:rPr>${color('accent2')}</w:rPr></w:style>
    <w:style w:type="table" w:styleId="Palette"><w:name w:val="Palette"/><w:rPr>${color('accent6')}</w:rPr></w:style>
    </w:styles>`;
  const body = [
    line(wordThemeSamples[0][0]), line(wordThemeSamples[1][0], '', '<w:pStyle w:val="Mapped"/>'),
    line(wordThemeSamples[2][0], '<w:rStyle w:val="Accent"/>'), line(wordThemeSamples[3][0], directColor),
    line(wordThemeSamples[4][0], color('accent1', ' w:themeTint="99" w:themeShade="40"')),
    line(wordThemeSamples[5][0], color('dark2', ' w:themeShade="80"')),
    line('Explicit automatic color', '<w:color w:val="auto"/>', '<w:pStyle w:val="Mapped"/>'),
  ].join('');
  const table = `<w:tbl><w:tblPr><w:tblStyle w:val="Palette"/><w:tblW w:w="4200" w:type="dxa"/></w:tblPr>
    <w:tblGrid><w:gridCol w:w="4200"/></w:tblGrid>
    <w:tr><w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/></w:tcPr>${line(wordThemeSamples[6][0])}</w:tc></w:tr></w:tbl>`;
  const entries: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      <Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
      <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
      ${withStyles ? '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' : ''}</Types>`,
    '_rels/.rels': relationships(relation('officeDocument', 'word/document.xml')),
    'word/_rels/document.xml.rels': relationships(relation('theme', externalTheme ? 'https://example.invalid/palette.xml' : 'theme/theme1.xml', externalTheme)
      + relation('settings', 'settings.xml') + (withStyles ? relation('styles', 'styles.xml') : '')),
    'word/document.xml': `<w:document xmlns:w="${word}"><w:body>${body}${withStyles ? table : ''}<w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"
      w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/theme/theme1.xml': theme,
    'word/settings.xml': `<w:settings xmlns:w="${word}"><w:clrSchemeMapping w:t1="accent3"/></w:settings>`,
  };
  if (withStyles) entries['word/styles.xml'] = styles;
  return zipSync(Object.fromEntries(Object.entries(entries).map(([path, contents]) => [path, strToU8(contents)])));
}

export const wordThemeParagraphFills = [
  ['Inherited paragraph fill', '#95b3d7'],
  ['Direct paragraph fill', '#4bacc6'],
  ['Cleared paragraph fill', null],
] as const;

export const wordThemeCellFills = [
  ['Styled cell fill', '#b7dee8'],
  ['Direct cell shade', '#404040'],
  ['Solid cell fill', '#f79646'],
  ['Cleared cell fill', null],
] as const;

export function makeThemeShadingDOCX({ cached = false, withStyles = true, directTheme = 'accent5' } = {}) {
  const entries = unzipSync(makeThemeColorDOCX({ withStyles }));
  const fill = (theme: string, rgb: string, modifier = '') =>
    `<w:shd w:val="clear" w:fill="${cached ? rgb : 'auto'}" w:themeFill="${theme}"${modifier}/>`;
  const cleared = '<w:shd w:val="nil"/>';
  const styled = withStyles ? '<w:pStyle w:val="Tinted"/>' : '';
  const solid = `<w:shd w:val="solid" w:color="${cached ? 'F79646' : 'auto'}" w:themeColor="accent6" w:fill="FFFFFF"/>`;
  const cellShading = ['', fill('dark2', '404040', ' w:themeFillShade="80"'), solid, cleared];
  const cells = wordThemeCellFills.map(([label], index) => `<w:tc><w:tcPr><w:tcW w:w="2160" w:type="dxa"/>${cellShading[index]}</w:tcPr>
    ${line(label, index === 1 ? '<w:color w:val="FFFFFF"/>' : '')}</w:tc>`).join('');
  const body = [
    line(wordThemeParagraphFills[0][0], '', styled),
    line(wordThemeParagraphFills[1][0], '', styled + fill(directTheme, '4BACC6')),
    line(wordThemeParagraphFills[2][0], '', styled + cleared),
    `<w:tbl><w:tblPr>${withStyles ? '<w:tblStyle w:val="Palette"/>' : ''}<w:tblW w:w="8640" w:type="dxa"/></w:tblPr>
      <w:tblGrid>${'<w:gridCol w:w="2160"/>'.repeat(4)}</w:tblGrid><w:tr>${cells}</w:tr></w:tbl>`,
  ].join('');
  const xml = strFromU8(entries['word/document.xml']!);
  entries['word/document.xml'] = strToU8(xml.replace(/<w:body>[\s\S]*?<w:sectPr>/, `<w:body>${body}<w:sectPr>`));
  if (withStyles) entries['word/styles.xml'] = strToU8(`<w:styles xmlns:w="${word}">
    <w:style w:type="paragraph" w:styleId="Tinted"><w:name w:val="Tinted"/><w:pPr>${fill('accent1', '95B3D7', ' w:themeFillTint="99"')}</w:pPr></w:style>
    <w:style w:type="table" w:styleId="Palette"><w:name w:val="Palette"/><w:tcPr>${fill('accent5', 'B7DEE8', ' w:themeFillTint="66"')}</w:tcPr></w:style>
    </w:styles>`);
  return zipSync(entries);
}
