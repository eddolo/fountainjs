import { fontFamilyCSS } from '../../src/text-style/values';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';
import { fieldColorCSS } from './colors';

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

const isFieldStyle = mark => mark.type.name === 'font_family' || mark.type.name === 'font_size' || mark.type.name === 'directus_residual_style' ||
  (mark.type.name === 'text_color' || mark.type.name === 'highlight') && !!mark.attrs.fieldColor;

// Directus stores a single outer textStyle span. Bold and other semantic marks
// may start or end inside it; a link, if present, sits outside the span.
export function renderFieldStyleRuns(content, renderChild) {
  if (!content.some(child => child.marks.some(isFieldStyle))) return;
  let output = '', inner = '', style = '', link;
  function flush() {
    if (!inner) return;
    const span = renderDOMOutputSpec(['span', { style }, 0], inner);
    output += link ? renderDOMOutputSpec(link.type.spec.toHTML(link), span, link.type.spec.linkProtocols) : span;
    inner = '';
  }
  content.forEach((child, index) => {
    const family = child.marks.find(mark => mark.type.name === 'font_family')?.attrs.family;
    const size = child.marks.find(mark => mark.type.name === 'font_size')?.attrs.size;
    const foreground = fieldColorCSS(child.marks.find(mark => mark.type.name === 'text_color'));
    const background = fieldColorCSS(child.marks.find(mark => mark.type.name === 'highlight'));
    const residual = child.marks.find(mark => mark.type.name === 'directus_residual_style')?.attrs.css;
    if (!family && !size && !foreground && !background && !residual) {
      flush();
      output += renderChild(child, index);
      return;
    }
    const nextStyle = [background && 'background-color: ' + background + ';', foreground && 'color: ' + foreground + ';',
      family && 'font-family: ' + fontFamilyCSS(family).replaceAll(',', ', ') + ';',
      size && 'font-size: ' + size + ';', residual].filter(Boolean).join(' ');
    const nextLink = child.marks.find(mark => mark.type.name === 'link');
    if (nextStyle !== style || !(link === nextLink || (nextLink && link?.eq(nextLink)))) flush();
    style = nextStyle;
    link = nextLink;
    inner += renderChild(child.withMarks(child.marks.filter(mark => !isFieldStyle(mark) && mark !== link)), index);
  });
  flush();
  return output;
}
