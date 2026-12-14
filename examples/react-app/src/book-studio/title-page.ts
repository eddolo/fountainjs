import type { NodeJSON } from 'fountainjs-editor';
import { bookByline, type Book } from './project';

// Only update a simple, editable title and byline on explicit request.
export function titlePageUpdate(book: Book, direction: 'to-page' | 'from-page' = 'to-page') {
  const page = book.sections.find(part => part.titlePage);
  if (!page?.titleFromHeading) return;
  // A printed byline cannot tell us which commas separate people.
  if (direction === 'from-page' && (!book.wordPaper || book.additionalAuthors?.trim())) return;
  const bylineText = bookByline(book);
  const blocks = page.body.content ?? [];
  if (blocks.length !== 2 && !(blocks.length === 3 && blocks[2].type === 'page_break')) return;
  function plain(block: NodeJSON) {
    // EPUB headings may start with a bookmark targeted by other chapters.
    const runs = block.content ?? [];
    const run = runs[runs.length - 1];
    if (run?.type === 'text' && runs.slice(0, -1).every(node => node.type === 'html_anchor') &&
        !run.marks?.some(mark => !['font_family', 'font_size', 'strong', 'em'].includes(mark.type))) return run.text;
  }
  const [heading, byline] = blocks;
  const title = plain(heading), author = plain(byline);
  if (heading.type !== 'heading' || byline.type !== 'paragraph' || !title || !author ||
      (title === book.title && author === bylineText)) return;
  const fromPage = direction === 'from-page';
  const source = fromPage ? book : { title, author };
  const target = fromPage ? { title, author } : { title: book.title, author: bylineText };
  if (!target.title.trim() || !target.author.trim() || target.title.length > 512 ||
      /[\r\n]/.test(target.title + target.author)) return;
  const replace = (block: NodeJSON, text: string) => ({
    ...block, content: block.content!.map(run => run.type === 'text' ? { ...run, text } : run),
  });
  // Defer scanning the manuscript until the author commits a choice.
  const plan = () => {
    let headers = 0;
    const changes = (book.wordPaper ? book.sections : [page]).flatMap(before => {
      let count = 0;
      const content = before.body.content?.map(block => {
        if (!fromPage && before === page && (block === heading || block === byline)) {
          const text = block === heading ? target.title : target.author;
          if (plain(block) === text) return block;
          count++;
          return replace(block, text);
        }
        if (!book.wordPaper || block.type !== 'page_header' || block.content?.length !== 1 || source.title === source.author) return block;
        const line = block.content[0];
        if (line.type !== 'paragraph') return block;
        const old = plain(line);
        const text = old === source.title ? target.title : old === source.author ? target.author : undefined;
        if (!text || text === old) return block;
        count++;
        headers++;
        return { ...block, content: [replace(line, text)] };
      });
      if (!count) return [];
      const after = { ...before, body: { ...before.body, content }, ...(before === page && { title: target.title }) };
      return [{ before, after, count }];
    });
    return { headers, changes };
  };
  return { title, author, plan };
}
