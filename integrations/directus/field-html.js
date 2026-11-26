import { StarterKit } from '../../src/index';
import { HTMLExporter, renderHTMLSourceFragment } from '../../src/core/exporters/html-exporter';
import { storedMediaFrame } from './media';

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
  })), ...(spec.parseDOM ?? [])] };
}

export const directedTextBlocks = {
  paragraph: directedBlock('paragraph', ['p']),
  heading: directedBlock('heading', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']),
};

const directusProjection = {
  opaque: () => false,
  render(node) {
    if (node.type.name === 'directus_media' && node.attrs.tag === 'iframe') return storedMediaFrame(node.attrs);
    if (!node.attrs.directusImplicitAlignment || node.attrs.align !== 'start' || node.attrs.alignExplicit ||
        !['paragraph', 'heading'].includes(node.type.name)) return;
    // The ordinary exporter owns all escaping, element names and other styles.
    // Rewrite only the generated opening tag, leaving the children untouched.
    return HTMLExporter.export(node, { document: false })
      .replace(/^[^>]+>/, tag => tag.replace(/ style="([^"]*)"/, (_style, value) => {
        const rest = value.split(';').filter(part => part !== 'text-align:start').join(';');
        return rest ? ' style="' + rest + '"' : '';
      }));
  },
};

export const serializeField = doc => doc.content.map(block => renderHTMLSourceFragment(block, directusProjection)).join('');
