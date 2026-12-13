import type { NodeJSON } from 'fountainjs-editor';
import { bookByline, type Book, type BookPageNumbering } from './project';

export function isRunningTemplate(node: NodeJSON) {
  return node.type === 'page_header' || node.type === 'page_footer';
}

function hasPageNumber(node: NodeJSON): boolean {
  return (node.type === 'page_field' && (node.attrs?.kind ?? 'page-number') === 'page-number')
    || node.content?.some(hasPageNumber) === true;
}

export function hasRunningPageNumbers(book: Book): boolean {
  return book.sections.some(section => section.body.content?.some(node => isRunningTemplate(node) && hasPageNumber(node)));
}

export function withRunningHeaders(templates: NodeJSON[], book: Book): NodeJSON[] {
  const settings = book.runningHeaders;
  if (!settings || templates.some(node => node.type === 'page_header')) return templates;
  const header = (variant: 'default' | 'even' | 'first'): NodeJSON => {
    const source = variant === 'even' ? settings.even : settings.odd;
    const text = variant === 'first' || source === 'none' ? '' : (source === 'author' ? bookByline(book) : book.title).trim();
    return {
      type: 'page_header', attrs: { variant }, content: [{
        type: 'paragraph', attrs: { align: 'center', alignExplicit: true },
        ...(text && { content: [{ type: 'text', text }] }),
      }],
    };
  };
  const result = [...templates, header('default')];
  if (settings.even !== settings.odd) result.push(header('even'));
  if (!settings.firstPage && settings.odd !== 'none') result.push(header('first'));
  return result;
}

// Sheet indexes still control facing margins and outside-edge alignment.
export function printedNumber(sheet: number, firstChapter: number): string {
  if (sheet >= firstChapter) return String(sheet - firstChapter + 1);
  let label = '';
  for (const [value, symbol] of [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'],
    [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ] as const) {
    label += symbol.repeat(Math.floor(sheet / value));
    sheet %= value;
  }
  return label;
}

export function publicationTemplates(templates: NodeJSON[], numbering?: BookPageNumbering): NodeJSON[] {
  if (!numbering || templates.some(hasPageNumber)) return templates;
  const originals = templates.filter(node => node.type === 'page_footer');
  const footers = new Map(originals.map(node => [node.attrs?.variant ?? 'default', node]));
  if (footers.size !== originals.length) return templates; // Leave duplicate templates visible to validation.
  const ordinary = footers.get('default');
  const odd = footers.get('odd') ?? ordinary;
  const number = (align: string): NodeJSON => ({
    type: 'paragraph', attrs: { align, alignExplicit: true }, content: numbering.format !== 'page-of-total'
      ? [{ type: 'page_field', attrs: { kind: 'page-number' } }]
      : [
          { type: 'text', text: 'Page ' }, { type: 'page_field', attrs: { kind: 'page-number' } },
          { type: 'text', text: ' of ' }, { type: 'page_field', attrs: { kind: 'page-count' } },
        ],
  });
  const footer = (variant: 'default' | 'first' | 'even', original?: NodeJSON, numbered = true): NodeJSON => {
    const align = numbering.position !== 'outside' ? numbering.position : variant === 'even' ? 'left' : 'right';
    const content = [...(original?.content ?? [])];
    if (numbered) content.push(number(align));
    return { type: 'page_footer', attrs: { variant }, content: content.length ? content : [{ type: 'paragraph' }] };
  };
  // Use the same first/odd/even fallback rules as Pages. Generate distinct
  // variants only when the original story or effective alignment requires it.
  const result = templates.filter(node => node.type !== 'page_footer');
  result.push(footer('default', odd));
  if (footers.has('first') || !numbering.firstPage) result.push(footer('first', footers.get('first') ?? odd, numbering.firstPage));
  if (footers.has('even') || footers.has('odd') || numbering.position === 'outside') {
    result.push(footer('even', footers.get('even') ?? ordinary));
  }
  return result;
}
