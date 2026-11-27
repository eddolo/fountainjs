import { fontFamilyCSS } from '../../src/text-style/values';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';

export const fontFamilies = [
  'Andale Mono, monospace', 'Arial, Helvetica, sans-serif', 'Arial Black, sans-serif',
  'Book Antiqua, Palatino, serif', 'Comic Sans MS, sans-serif', 'Courier New, Courier, monospace',
  'Georgia, Palatino, serif', 'Helvetica, Arial, sans-serif', 'Impact, sans-serif', 'Symbol',
  'Tahoma, Arial, Helvetica, sans-serif', 'Terminal, Monaco, monospace', 'Times New Roman, Times, serif',
  'Trebuchet MS, Geneva, sans-serif', 'Verdana, Geneva, sans-serif', 'Webdings', 'Wingdings, Zapf Dingbats',
];
export const fontSizes = [12, 14, 16, 18, 24, 30, 36, 48].map(size => size + 'px');
export const fieldFontOption = {
  field: 'font', name: '$t:font', type: 'string', schema: { default_value: 'sans-serif' },
  meta: { width: 'half', interface: 'select-dropdown', options: { choices: [
    { text: '$t:sans_serif', value: 'sans-serif' }, { text: '$t:serif', value: 'serif' },
    { text: '$t:monospace', value: 'monospace' },
  ] } },
};

const isFont = mark => mark.type.name === 'font_family' || mark.type.name === 'font_size';

// Directus stores a single outer textStyle span. Bold and other semantic marks
// may start or end inside it; a link, if present, sits outside the span.
export function renderFontRuns(content, renderChild) {
  if (!content.some(child => child.marks.some(isFont))) return;
  let output = '', inner = '', style = '', link;
  function flush() {
    if (!inner) return;
    const span = renderDOMOutputSpec(['span', { style }, 0], inner);
    output += link ? renderDOMOutputSpec(link.type.spec.toHTML(link), span) : span;
    inner = '';
  }
  content.forEach((child, index) => {
    const family = child.marks.find(mark => mark.type.name === 'font_family')?.attrs.family;
    const size = child.marks.find(mark => mark.type.name === 'font_size')?.attrs.size;
    if (!family && !size) {
      flush();
      output += renderChild(child, index);
      return;
    }
    const nextStyle = [family && 'font-family: ' + fontFamilyCSS(family).replaceAll(',', ', ') + ';',
      size && 'font-size: ' + size + ';'].filter(Boolean).join(' ');
    const nextLink = child.marks.find(mark => mark.type.name === 'link');
    if (nextStyle !== style || !(link === nextLink || (nextLink && link?.eq(nextLink)))) flush();
    style = nextStyle;
    link = nextLink;
    inner += renderChild(child.withMarks(child.marks.filter(mark => !isFont(mark) && mark !== link)), index);
  });
  flush();
  return output;
}
