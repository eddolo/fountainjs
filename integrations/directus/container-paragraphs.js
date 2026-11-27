import { readExplicitEmphasis } from '../../src/core/explicit-emphasis';
import { HTML_BLOCK_TAGS } from '../../src/core/importers/html-rules';
import { readParagraphLayout } from '../../src/core/paragraph-layout';
import { readTextAlignmentAttributes, readTextDirection } from '../../src/core/text-direction';

const containerTags = 'li,blockquote,td,th';
const containerTypes = new Set(['list_item', 'blockquote', 'table_cell', 'table_header']);
const generatedParagraphs = new WeakSet();
const explicitWrapper = element => element.matches('p') && element.parentElement?.matches(containerTags)
  && !generatedParagraphs.has(element);

export function withContainerParagraphs(spec) {
  return {
    ...spec,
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
      { tag: ':is(' + containerTags + ') > p', getAttrs(element) {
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
export function prepareContainerParagraphs(body) {
  for (const container of body.querySelectorAll(containerTags)) {
    const inline = [];
    for (const child of container.childNodes) {
      if (child.nodeType === 1 && child.localName !== 'img' && HTML_BLOCK_TAGS.has(child.localName)) break;
      inline.push(child);
    }
    if (!inline.some(node => node.nodeType === 1 && (node.matches('img') || node.querySelector('img')))) continue;
    const paragraph = body.ownerDocument.createElement('p');
    generatedParagraphs.add(paragraph);
    container.prepend(paragraph);
    paragraph.append(...inline);
  }
}

export function writeContainerParagraph(parent, index, html) {
  const paragraph = parent.child(index);
  if (index || !containerTypes.has(parent.type.name) || paragraph.type.name !== 'paragraph'
      || !paragraph.type.spec.attrs?.directusKeepParagraph || paragraph.attrs.directusKeepParagraph) return html;
  if (parent.childCount > 1 && paragraph.content.every(node => node.isText && !node.text)) return html;
  // The source writer has already rendered all formatting and attributes.
  // An attributed paragraph keeps its element so no metadata is lost.
  return html.startsWith('<p>') ? html.slice(3, -4) : html;
}
