import { StarterKit } from '../../src/index';
import { renderDOMOutputSpec, renderHTMLSourceFragment } from '../../src/core/exporters/html-exporter';
import { storedMediaFrame } from './media';
import { renderDirectusTable } from './tables';
import { renderFieldCode } from './code-block';
import { renderFormattedRuns } from './custom-formats';
import { htmlCommentSource } from '../../src/core/html-comment';
import { parseFieldHTML } from './page-break';
import { writeContainerParagraph } from './container-paragraphs';
import { formSource, isFormNode, labelOf, renderFormLabel } from './form-elements';
import { addInlineStyle, writeStyleTag } from './inline-styles';

// Directus stores an explicit direction independently of CSS alignment.
// Retain that distinction when importing bare directed paragraphs and headings.
function directedBlock(type, tags) {
  const spec = StarterKit.schema.nodes[type];
  return { ...spec, parseDOM: [...tags.map(tag => ({
    tag: tag + '[dir]:not([style])',
    getAttrs: element => {
      const dir = element.getAttribute('dir');
      if (element.attributes.length !== 1 || !['ltr', 'rtl', 'auto'].includes(dir)) return false;
      return { dir, align: 'start', directusImplicitAlignment: true, ...(type === 'heading' ? { level: Number(tag[1]) } : {}) };
    },
  })), ...tags.map(tag => ({
    tag: tag + '[style]',
    getAttrs: element => {
      const style = element.getAttribute('style');
      const match = /^text-align: (left|center|right|justify);$/.exec(style);
      const dir = element.getAttribute('dir');
      if (!match || (dir !== null && !['ltr', 'rtl', 'auto'].includes(dir))
          || element.attributes.length !== (dir === null ? 1 : 2)) return false;
      return { align: match[1], alignExplicit: match[1] === 'left' || undefined, directusAlignment: true,
        ...(dir && element.attributes[0].name === 'dir' && { directusDirectionFirst: true }),
        ...(dir && { dir }), ...(type === 'heading' && { level: Number(tag[1]) }) };
    },
  })), ...(spec.parseDOM ?? [])] };
}

export const directedTextBlocks = {
  paragraph: directedBlock('paragraph', ['p']),
  heading: directedBlock('heading', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']),
};

function renderFieldInline(content, renderChild, mergeMarks) {
  const hasControls = content.some(isFormNode);
  if (!hasControls && !content.some(labelOf)) return renderFormattedRuns(content, renderChild);
  // One editable label or link can wrap both text and a protected control.
  // Coalesce marks only in normal inline runs, outside the control's source.
  const outer = node => labelOf(node) ?? (hasControls && node.marks.find(mark => mark.type.name === 'link'));
  let html = '';
  for (let start = 0; start < content.length;) {
    const mark = outer(content[start]);
    if (!mark && isFormNode(content[start])) {
      html += renderChild(content[start], start++);
      continue;
    }
    let end = start + 1;
    while (end < content.length) {
      const next = outer(content[end]);
      if (mark ? !next || !mark.eq(next) : next || isFormNode(content[end])) break;
      end++;
    }
    const render = (child, index) => renderChild(child, start + index);
    const run = content.slice(start, end);
    if (mark) {
      const inner = run.map(node => {
        const current = outer(node);
        return node.withMarks(node.marks.filter(candidate => candidate !== current));
      });
      const nested = renderFieldInline(inner, render, mergeMarks) ?? mergeMarks(inner.map(render).join(''));
      html += mark === labelOf(run[0]) ? renderFormLabel(mark, nested)
        : renderDOMOutputSpec((mark.type.spec.toHTML ?? mark.type.spec.toDOM)(mark), nested, mark.type.spec.linkProtocols);
    } else {
      html += mergeMarks(renderFormattedRuns(run, render) ?? run.map(render).join(''));
    }
    start = end;
  }
  return html;
}

const directusProjection = {
  renderInlineChildren: renderFieldInline,
  browserTextEntities: true,
  opaque: node => isFormNode(node) || node.type.name === 'directus_stylesheet',
  renderBlockChild: writeContainerParagraph,
  containerAttributes: (node, attrs) =>
    addInlineStyle(attrs, node.type.spec.attrs?.directusInlineStyle && node.attrs.directusInlineStyle),
  render(node) {
    if (isFormNode(node)) return formSource(node);
    if (node.type.name === 'directus_stylesheet') return writeStyleTag(node);
    if (node.type.name === 'code_block') return renderFieldCode(node);
    if (node.type.name === 'table' && node.attrs.directusGrid)
      return renderDirectusTable(node, (block, index, cell) =>
        writeContainerParagraph(cell, index, renderHTMLSourceFragment(block, this)));
    if (node.type.name === 'directus_page_break') return htmlCommentSource(node.attrs.marker);
    if (node.type.name === 'directus_media' && node.attrs.tag === 'iframe')
      return storedMediaFrame(node.attrs, node.type.spec.keepLegacyMediaAttributes, !!node.type.spec.attrs.directusMediaStyle);
  },
  textBlockAttributes(node, attrs) {
    if (node.attrs.directusBlockAttrs && node.type.spec.attrs?.directusBlockAttrs)
      attrs = { ...node.attrs.directusBlockAttrs, ...attrs };
    if (node.attrs.directusAlignment && !node.attrs.layout && !node.attrs.emphasis && !node.attrs.directionGroup) {
      const { dir, style, 'data-fountain-align-explicit': explicit, ...rest } = attrs;
      const css = { style: style?.replace(/^text-align:(left|center|right|justify)$/, 'text-align: $1;') };
      attrs = node.attrs.directusDirectionFirst ? { ...rest, dir, ...css } : { ...rest, ...css, dir };
    }
    if (node.attrs.directusImplicitAlignment && node.attrs.align === 'start' && !node.attrs.alignExplicit) {
      const rest = attrs.style?.split(';').filter(part => part !== 'text-align:start').join(';');
      attrs = { ...attrs, style: rest || undefined };
    }
    return addInlineStyle(attrs, node.type.spec.attrs?.directusInlineStyle && node.attrs.directusInlineStyle);
  },
};

const legacyProjection = { ...directusProjection, browserTextEntities: false };
export function serializeField(doc) {
  const projection = doc.attrs.directusLegacyTextEntities ? legacyProjection : directusProjection;
  return doc.content.map(block => renderHTMLSourceFragment(block, projection)).join('');
}

export function inspectFieldHTML(html, schema) {
  try {
    const doc = parseFieldHTML(html, schema);
    const output = serializeField(doc);
    if (!html || html === output) return { doc, output, exact: true };
    // An earlier field build encoded quotation marks and wrote NBSP literally.
    // Carry that spelling through edits and undo only on an exact legacy match.
    if (/&quot;|&#39;|\u00a0/u.test(html)) {
      const legacy = doc.withAttrs({ ...doc.attrs, directusLegacyTextEntities: true });
      if (serializeField(legacy) === html) return { doc: legacy, output: html, exact: true };
    }
    return { doc, output, exact: false };
  } catch {
    return null;
  }
}
