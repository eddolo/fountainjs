import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export function makeCharacterStyledWordComment(withParagraphStyle = true): Uint8Array {
  const files = unzipSync(readFileSync(new URL('./native-docx/comment-paragraph-style.docx', import.meta.url)));
  const styles = strFromU8(files['word/styles.xml']!);
  const characterStyles = `<w:style w:type="character" w:styleId="ReviewCitationBase" w:customStyle="1">
    <w:name w:val="Review citation base"/><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif" w:cs="Liberation Serif"/>
    <w:b/><w:sz w:val="30"/><w:szCs w:val="30"/><w:u w:val="single"/></w:rPr></w:style>
    <w:style w:type="character" w:styleId="ReviewCitation" w:customStyle="1"><w:name w:val="Review citation"/>
    <w:basedOn w:val="ReviewCitationBase"/><w:rPr><w:color w:val="32536A"/></w:rPr></w:style>`;
  files['word/styles.xml'] = strToU8(styles.replace('</w:styles>', characterStyles + '</w:styles>'));
  const source = strFromU8(files['word/comments.xml']!);
  const citation = '<w:r><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif" w:cs="Liberation Serif"/>'
    + '<w:b/><w:color w:val="32536A"/><w:sz w:val="33"/><w:szCs w:val="33"/><w:u w:val="single"/></w:rPr>'
    + '<w:t>the temperature log</w:t></w:r>';
  const comments = source.replace(citation, '<w:r><w:rPr><w:rStyle w:val="ReviewCitation"/><w:sz w:val="33"/>'
    + '<w:szCs w:val="33"/></w:rPr><w:t>the temperature log</w:t></w:r>');
  if (comments === source) throw new Error('The styled comment fixture no longer contains the expected citation run.');
  files['word/comments.xml'] = strToU8(withParagraphStyle ? comments : comments.replaceAll('<w:pPr><w:pStyle w:val="CommentText"/></w:pPr>', ''));
  return zipSync(files);
}

export const wordCommentThemeSamples = [
  ['Can we cite', '#95b3d7'], ['the temperature log', '#404040'], ['Use the field copy.', '#26584c'],
] as const;

export function makeThemeColoredWordComment(withParagraphStyle = true): Uint8Array {
  const files = unzipSync(makeCharacterStyledWordComment(withParagraphStyle));
  const theme = 'word/theme/theme1.xml', settings = 'word/settings.xml', part = 'word/comments.xml';
  files[theme] = strToU8(strFromU8(files[theme]!).replace('val="9BBB59"', 'val="26584C"').replace('val="1F497D"', 'val="808080"'));
  files[settings] = strToU8(strFromU8(files[settings]!).replace('w:t1="dark1"', 'w:t1="accent3"'));
  const comments = strFromU8(files[part]!);
  const replacements = [
    ['<w:r><w:t xml:space="preserve">Can we cite ', '<w:r><w:rPr><w:color w:val="993366" w:themeColor="accent1" w:themeTint="99"/></w:rPr><w:t xml:space="preserve">Can we cite '],
    ['<w:rStyle w:val="ReviewCitation"/><w:sz', '<w:rStyle w:val="ReviewCitation"/><w:color w:val="auto" w:themeColor="dark2" w:themeShade="80"/><w:sz'],
    ['<w:r><w:t>Use the field copy.', '<w:r><w:rPr><w:color w:val="auto" w:themeColor="text1"/></w:rPr><w:t>Use the field copy.'],
  ] as const;
  files[part] = strToU8(replacements.reduce((xml, [before, after]) => {
    if (!xml.includes(before)) throw new Error('The theme comment fixture no longer contains the expected run.');
    return xml.replace(before, after);
  }, comments));
  return zipSync(files);
}

export function makeHighlightedWordComment(): Uint8Array {
  const files = unzipSync(readFileSync(new URL('./native-docx/comment-paragraph-style.docx', import.meta.url)));
  const styles = 'word/styles.xml', comments = 'word/comments.xml';
  const named = '<w:basedOn w:val="ReviewAncestor"/></w:style>';
  files[styles] = strToU8(strFromU8(files[styles]!).replace(named,
    '<w:basedOn w:val="ReviewAncestor"/><w:rPr><w:highlight w:val="yellow"/></w:rPr></w:style>'));
  files[comments] = strToU8(strFromU8(files[comments]!)
    .replace('<w:u w:val="single"/></w:rPr>', '<w:highlight w:val="none"/><w:u w:val="single"/></w:rPr>')
    .replace('<w:r><w:t>Use the field copy.', '<w:r><w:rPr><w:highlight w:val="none"/><w:shd w:val="clear" w:color="auto" w:fill="B8E3D4"/></w:rPr><w:t>Use the field copy.')
    .replace('<w:i/></w:rPr><w:t>trip date', '<w:i/><w:highlight w:val="cyan"/></w:rPr><w:t>trip date'));
  return zipSync(files);
}
