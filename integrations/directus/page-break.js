import { HTMLImporter } from '../../src/core/importers/html-importer';
import { isHTMLCommentData } from '../../src/core/html-comment';
import { insertStandaloneBlock } from './horizontal-rule';
import { prepareBlockComment } from './html-comments';
import { prepareContainerParagraphs } from './container-paragraphs';
import { prepareLegacyTableCells, prepareTableStyles } from './tables';
import { formSourceSelector, prepareFormElements } from './form-elements';

const isMarker = data => isHTMLCommentData(data) && /^\s*pagebreak\s*$/u.test(data);
export const pageBreakNode = {
  group: 'block', atom: true, selectable: true,
  attrs: { marker: { default: ' pagebreak ', validate: isMarker } },
  parseDOM: [{ tag: 'div[data-page-break]', getAttrs: el => {
    if (el.childNodes.length) return false;
    const marker = el.getAttribute('data-directus-marker') ?? ' pagebreak ';
    return isMarker(marker) ? { marker } : false;
  } }],
  toDOM: () => ['div', { 'data-page-break': 'true', class: 'directus-page-break', role: 'separator', 'aria-label': 'Page break', contenteditable: 'false' }],
};

export function parseFieldHTML(html, schema) {
  const comments = !!schema.nodes.html_block_comment;
  const bareParagraphTags = schema.nodes.paragraph.spec.bareParagraphTags;
  const legacyTables = !!schema.nodes.table_cell?.spec.attrs?.directusLegacyAttrs;
  const styledTables = !!schema.nodes.table_cell?.spec.attrs?.directusInlineStyle && /<t(?:able|r|d|h)\b/i.test(html);
  const keepForms = !!schema.nodes.directus_form;
  const stylesheets = !!schema.nodes.directus_stylesheet && /<style\b/i.test(html);
  const hasMarkers = html.includes('<!--') && (comments || html.includes('pagebreak'));
  if (!hasMarkers && !bareParagraphTags && !legacyTables && !styledTables && !keepForms && !stylesheets) return HTMLImporter.parse(html, schema);
  // Directus values are fragments. Start in the body so a leading marker
  // stays in the field. Inspect comment nodes, never attribute or code text.
  const body = new DOMParser().parseFromString('<body>' + html, 'text/html').body;
  const doc = body.ownerDocument;
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT);
  const markers = [];
  for (let comment = walker.nextNode(); comment; comment = walker.nextNode()) {
    if ((comments || isMarker(comment.data)) && comment.parentElement?.namespaceURI === body.namespaceURI &&
        !comment.parentElement.closest('pre,code,template,textarea,script,style')
        && !(keepForms && comment.parentElement.closest(formSourceSelector))) markers.push(comment);
  }
  if (!markers.length && !bareParagraphTags && !legacyTables && !styledTables && !keepForms && !stylesheets) return HTMLImporter.parse(html, schema);
  for (const comment of markers) {
    if (!isMarker(comment.data)) { prepareBlockComment(comment); continue; }
    const placeholder = doc.createElement('div');
    placeholder.setAttribute('data-page-break', 'true');
    placeholder.setAttribute('data-directus-marker', comment.data);
    comment.replaceWith(placeholder);
  }
  if (keepForms) prepareFormElements(body);
  if (legacyTables) prepareLegacyTableCells(body, keepForms ? formSourceSelector : undefined);
  if (styledTables) prepareTableStyles(body, keepForms ? formSourceSelector : undefined);
  if (bareParagraphTags) prepareContainerParagraphs(body, bareParagraphTags, keepForms ? formSourceSelector : undefined);
  return HTMLImporter.parseBody(body, schema);
}

export function insertPageBreak(editor) {
  return insertStandaloneBlock(editor, editor.state.schema.node('directus_page_break'));
}
