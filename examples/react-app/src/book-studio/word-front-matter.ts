import type { NodeJSON } from 'fountainjs-editor';
import type { Book, BookSection } from './project';

// Only rebuild a generated list when every line is a link to the matching
// opening heading, in order. Never discard extra text, images or annotations.
function generatedContents(part: BookSection, chapters: BookSection[]) {
  const [heading, ...lines] = part.body.content ?? [];
  if (heading?.type !== 'heading' || heading.content?.length !== 1 || heading.content[0].text !== 'Contents'
      || heading.content[0].marks?.some(mark => !['font_family', 'font_size', 'strong'].includes(mark.type))
      || lines.length !== chapters.length) return false;
  return lines.every((line, index) => {
    const chapter = chapters[index];
    const anchor = chapter.body.content?.[0].content?.[0];
    const text = line.content?.[0];
    return anchor?.type === 'html_anchor' && !!anchor.attrs?.id && line.type === 'paragraph'
      && line.content?.length === 1 && text?.type === 'text' && text.text === chapter.title
      && text.marks?.some(mark => mark.type === 'link' && mark.attrs?.href === '#' + anchor.attrs!.id)
      && text.marks.every(mark => ['link', 'underline', 'font_family', 'font_size'].includes(mark.type));
  });
}

function restoreNumbers(book: Book) {
  const footers = book.sections.flatMap(section => section.body.content?.filter(node => node.type === 'page_footer') ?? []);
  const variant = (name: string) => footers.find(node => node.attrs?.variant === name);
  const alignment = (footer?: NodeJSON) => {
    const line = footer?.content?.[0];
    if (footer?.content?.length !== 1 || line?.type !== 'paragraph') return;
    if (!line.content?.length) return 'blank';
    const field = line.content[0];
    if (line.content.length === 1 && field.type === 'page_field' && field.attrs?.kind === 'page-number'
        && !field.marks?.some(mark => !['font_family', 'font_size'].includes(mark.type))) return line.attrs?.align;
  };
  const odd = alignment(variant('default'));
  const even = variant('even') ? alignment(variant('even')) : odd;
  const first = variant('first') ? alignment(variant('first')) : odd;
  if ((odd !== 'left' && odd !== 'right' && odd !== 'center') || (first !== 'blank' && first !== odd)
      || (even !== odd && !(odd === 'right' && even === 'left'))) return false;
  book.pageNumbering = { format: 'roman-front', firstPage: first !== 'blank', position: even === odd ? odd : 'outside' };
  for (const part of book.sections) {
    if (part.body.content?.some(node => node.type === 'page_footer')) {
      part.body = { ...part.body, content: part.body.content.filter(node => node.type !== 'page_footer') };
    }
  }
  return true;
}

export function restoreWordFrontMatter(book: Book, firstChapter: number, notes: string[]) {
  for (const part of book.sections.slice(0, firstChapter)) part.kind = 'front';
  const [title, contents, ...chapters] = book.sections;
  if (firstChapter >= 2 && generatedContents(contents, chapters)) {
    title.titlePage = true;
    book.title = title.title;
    const byline = title.body.content?.[1];
    if (title.body.content?.length === 2 && byline?.type === 'paragraph' && byline.content?.length === 1
        && byline.content[0].type === 'text') book.author = byline.content[0].text ?? '';
    book.sections.splice(1, 1);
    notes.push('The linked Word contents list was rebuilt from the matching chapter headings.');
  } else {
    notes.push('The original opening pages remain in front matter. Check for duplicate title or contents pages before publishing.');
  }
  if (!restoreNumbers(book)) notes.push('Word uses a custom running template. Check the numbering restart before printing.');
}
