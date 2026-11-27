import { readExplicitEmphasis } from '../../src/core/explicit-emphasis';
import { HTML_BLOCK_TAGS } from '../../src/core/importers/html-rules';
import { readParagraphLayout } from '../../src/core/paragraph-layout';
import { readTextAlignmentAttributes, readTextDirection } from '../../src/core/text-direction';
import { layoutTags } from './wrapper-elements';

const containerTags = { list_item: 'li', blockquote: 'blockquote', table_cell: 'td', table_header: 'th' };
const generatedParagraphs = new WeakSet();

export function withContainerParagraphs(spec, noContainerParagraphs = true, keepWrapperElements = false) {
  const bareParagraphTags = [
    ...(noContainerParagraphs ? Object.values(containerTags) : []),
    ...(keepWrapperElements ? layoutTags : []),
  ];
  const selector = bareParagraphTags.join(',');
  const explicitWrapper = element => element.matches('p') && element.parentElement?.matches(selector)
    && !generatedParagraphs.has(element);
  return {
    ...spec,
    bareParagraphTags,
    attrs: { ...spec.attrs, directusKeepParagraph: { default: undefined, keepOnSplit: false,
      validate: value => value === undefined || value === true } },
    parseDOM: [
      ...(spec.parseDOM ?? []).map(rule => ({
        ...rule,
        getAttrs(element) {
          const attrs = rule.getAttrs?.(element);
          if (attrs === false || !explicitWrapper(element)) return attrs;
          return { ...attrs, directusKeepParagraph: true };
        },
      })),
      { tag: ':is(' + selector + ') > p', getAttrs(element) {
        const dir = element.hasAttribute('dir') ? readTextDirection(element) : {};
        return {
          ...readTextAlignmentAttributes(element, element.style.textAlign, dir),
          ...dir, ...readParagraphLayout(element), ...readExplicitEmphasis(element),
          ...(explicitWrapper(element) && { directusKeepParagraph: true }),
        };
      } },
    ],
  };
}

// The general importer treats a bare image as a block. In the first inline
// run of these Directus containers it belongs to the editable text paragraph.
export function prepareContainerParagraphs(body, tags, excluded) {
  for (const container of body.querySelectorAll(tags.join(','))) {
    if (excluded && container.closest(excluded)) continue;
    const layout = layoutTags.includes(container.localName);
    if (layout && container.hasAttribute('data-page-break')) continue;
    const inline = [];
    for (const child of container.childNodes) {
      if (child.nodeType === 1 && child.localName !== 'img' && HTML_BLOCK_TAGS.has(child.localName)) break;
      inline.push(child);
    }
    const needsParagraph = layout
      ? !container.childNodes.length || inline.some(node => node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim()))
      : inline.some(node => node.nodeType === 1 && (node.matches('img') || node.querySelector('img')));
    if (!needsParagraph) continue;
    const paragraph = body.ownerDocument.createElement('p');
    generatedParagraphs.add(paragraph);
    container.prepend(paragraph);
    paragraph.append(...inline);
  }
}

export function writeContainerParagraph(parent, index, html) {
  if (index) return html;
  const paragraph = parent.child(index);
  const tag = parent.type.name === 'html_container' ? parent.attrs.tag : containerTags[parent.type.name];
  if (paragraph.type.name !== 'paragraph' || !paragraph.type.spec.bareParagraphTags?.includes(tag)
    || paragraph.attrs.directusKeepParagraph) return html;
  if (parent.childCount > 1 && paragraph.content.every(node => node.isText && !node.text)) return html;
  // The source writer has already rendered all formatting and attributes.
  // An attributed paragraph keeps its element so no metadata is lost.
  return html.startsWith('<p>') ? html.slice(3, -4) : html;
}
