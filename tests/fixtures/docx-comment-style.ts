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
