import { htmlContainer } from '../../src/extensions/html-containers';
import { addInlineStyle, inlineStyle, readResidualStyle } from './inline-styles';

export const layoutTags = ['div', 'aside', 'header', 'footer', 'nav', 'main'];
const semanticTags = ['section', 'article'];
const globalAttributes = new Set(['class', 'id', 'title', 'role', 'lang', 'dir']);
const isWrapperAttribute = name => globalAttributes.has(name)
  || /^(?:aria-[a-z][a-z0-9-]*|data-(?!(?:fountain|directus|pm|page-break)(?:-|$))[a-z][a-z0-9-]*)$/.test(name);
const validAttributes = value => value && typeof value === 'object' && !Array.isArray(value)
  && Object.entries(value).every(([name, text]) => isWrapperAttribute(name) && typeof text === 'string');

function beforeListText(element) {
  if (element.parentElement?.localName !== 'li') return false;
  for (let previous = element.previousSibling; previous; previous = previous.previousSibling) {
    if (previous.nodeType === 1 || (previous.nodeType === 3 && previous.textContent.trim())) return false;
  }
  return true;
}

export function directusContainerNode(keepWrapperElements = false, keepStyles = false) {
  const tags = keepWrapperElements ? [...layoutTags, ...semanticTags] : semanticTags;
  return {
    ...htmlContainer,
    attrs: {
      tag: { default: tags[0], validate: value => tags.includes(value) },
      wrapperAttrs: { default: {}, validate: validAttributes },
      ...(keepStyles && { directusInlineStyle: inlineStyle }),
    },
    parseHTML: [],
    parseDOM: tags.map(tag => ({
      tag,
      // A contributed extension or page-break marker owns its own element.
      priority: 10,
      getAttrs(element) {
        const style = keepStyles ? readResidualStyle(element) : undefined;
        if ((layoutTags.includes(tag) && beforeListText(element))
          || element.getAttributeNames().some(name => !isWrapperAttribute(name) && !(style && name === 'style'))) return false;
        return { tag, wrapperAttrs: Object.fromEntries(Array.from(element.attributes, ({ name, value }) => [name, value])
          .filter(([name]) => name !== 'style')), ...(style && { directusInlineStyle: style }) };
      },
    })),
    toDOM: ({ attrs }) => [attrs.tag, addInlineStyle(attrs.wrapperAttrs, keepStyles && attrs.directusInlineStyle), 0],
  };
}
