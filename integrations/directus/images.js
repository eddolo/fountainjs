import { NodeSelection, isSafeLinkHref, isSafeURL } from '../../src/index';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { blockMetadata, isBlockMetadata, readBlockMetadata } from './block-formats';
import { addInlineStyle, inlineStyle, readContainerStyle, readResidualStyle } from './inline-styles';

const asset = 'directus_asset';
const inlineAsset = 'directus_inline_asset';
const figure = 'directus_figure';
const caption = 'directus_caption';
const linkedImageSelector = 'a[href]:has(> img:only-child)';

export function createImageNodes(linkProtocols, keepStyles = false) {
  const hasMetadata = (element, image = false) => element.getAttributeNames().every(name =>
    isBlockMetadata(name) || (keepStyles && name === 'style' && readContainerStyle(element))
    || (image && ['src','alt','title','loading'].includes(name)));
  const isAsset = element => element?.matches(keepStyles ? 'img[src]' : 'img[src][alt]') && hasMetadata(element, true);
  const isLinkedImage = element => element?.matches(linkedImageSelector) && element.childNodes.length === 1 &&
    isAsset(element.firstElementChild) && isSafeLinkHref(element.getAttribute('href'), linkProtocols);
  const isFigure = element => element?.matches('figure') && hasMetadata(element) && element.children.length === 2 &&
    (isAsset(element.firstElementChild) || isLinkedImage(element.firstElementChild)) &&
    element.lastElementChild.matches('figcaption') && hasMetadata(element.lastElementChild);

  const metadata = { directusBlockAttrs: blockMetadata, ...(keepStyles && { directusImageStyle: inlineStyle }) };
  const readMetadata = (element, except) => ({
    ...readBlockMetadata(element, except),
    ...(keepStyles && { directusImageStyle: readResidualStyle(element) }),
  });
  const renderMetadata = attrs => addInlineStyle(attrs.directusBlockAttrs ?? {}, keepStyles && attrs.directusImageStyle);
  const imageAttrs = element => ({
    ...readBlockMetadata(element, 'title'),
    ...(keepStyles && { directusImageStyle: readContainerStyle(element) }),
    src:element.getAttribute('src'), alt:element.getAttribute('alt'), title:element.getAttribute('title'), loading:element.getAttribute('loading'),
  });
  const imageDOM = attrs => ['img', addInlineStyle({ ...attrs.directusBlockAttrs, title:attrs.title,
    src:attrs.src, alt:attrs.alt, loading:attrs.loading }, keepStyles && attrs.directusImageStyle)];
  const assetSpec = {
    group:'block', atom:true, selectable:true,
    attrs:{
      ...metadata,
      src:{ validate: value => typeof value === 'string' && isSafeURL(value) },
      alt:{ default:'', validate: value => typeof value === 'string' || (keepStyles && value === null) },
      title:{ default:null, validate: value => value === null || typeof value === 'string' },
      loading:{ default:null, validate: value => value === null || value === 'lazy' || value === 'eager' },
    },
    parseDOM:[{tag:'img[src]', getAttrs:element => isAsset(element) ? imageAttrs(element) : false}],
    toDOM: node => imageDOM(node.attrs),
  };
  return {
    [asset]: {
      ...assetSpec,
      linkProtocols,
      attrs: { ...assetSpec.attrs,
        href: { default:null, validate: value => value === null || isSafeLinkHref(value, linkProtocols) },
        target: { default:null, validate: value => value === null || ['_blank','_self'].includes(value) },
        rel: { default:null, validate: value => value === null || typeof value === 'string' },
      },
      parseDOM: [...assetSpec.parseDOM, {tag:linkedImageSelector, getAttrs:element => isLinkedImage(element) && {
        ...imageAttrs(element.firstElementChild), href:element.getAttribute('href'), target:element.getAttribute('target'), rel:element.getAttribute('rel'),
      }}],
      toDOM: ({attrs}) => attrs.href ? ['a', {href:attrs.href,target:attrs.target,rel:attrs.rel}, imageDOM(attrs)] : imageDOM(attrs),
    },
    [inlineAsset]: { ...assetSpec, inline: true, group: 'inline' },
    [figure]: {
      group:'block', content:asset + ' ' + caption, attrs:metadata,
      parseDOM:[{tag:'figure',getAttrs:element => isFigure(element) ? readMetadata(element) : false}],
      toDOM: ({attrs}) => ['figure',renderMetadata(attrs),0],
    },
    [caption]: {
      content:'inline*', attrs:metadata,
      parseDOM:[{tag:'figcaption',getAttrs:element => isFigure(element.parentElement) ? readMetadata(element) : false}],
      toDOM: ({attrs}) => ['figcaption',renderMetadata(attrs),0],
    },
  };
}
export const imageNodes = createImageNodes([]);

export function selectedImageLink(doc, selection) {
  if (selection.kind !== 'node') return null;
  const path = selection.nodePath;
  const image = getNodeAtPath(doc, path);
  if (image.type.name === inlineAsset) return { doc, path, image, inline: true, active: image.marks.find(mark => mark.type.name === 'link') };
  if (image.type.name === asset) return { doc, path, image, active: image.attrs.href ? image : null };
  return null;
}

export function canMoveInlineImageToBlock(image) {
  const link = image.marks.find(mark => mark.type.name === 'link');
  // A block image has one tooltip and has no representation for other inline marks.
  return image.marks.every(mark => mark === link) &&
    (!image.attrs.title || !link?.attrs.title || image.attrs.title === link.attrs.title);
}

export function imageTarget(editor) {
  if (!editor?.editable) return null;
  const {doc,selection} = editor.state;
  const path = selection.kind === 'node' ? selection.nodePath : selection.path;
  for (let size=path.length;size>0;size--) {
    const at = path.slice(0,size);
    const node = getNodeAtPath(doc,at);
    if (node.type.name === figure) {
      const existingCaption = node.child(1);
      return { doc, path:at, image:node.child(0), figure:node, caption:existingCaption.textContent,
        richCaption:existingCaption.content.some(child => !child.isText || child.marks.length > 0) };
    }
    if (node.type.name === inlineAsset) return { doc, path:at, image:node, inline:true, caption:'' };
    if (node.type.name === asset && getNodeAtPath(doc,at.slice(0,-1)).type.name !== figure) {
      return {doc, path:at, image:node, caption:''};
    }
  }
  if (selection.kind !== 'text' || !selection.isCollapsed || path.length < 2) return null;
  const blockPath = path.slice(0,-1), block = getNodeAtPath(doc,blockPath);
  return ['paragraph','heading'].includes(block.type.name) && getNodeAtPath(doc,path).isText
    ? {doc, selection} : null;
}

export function saveImage(editor, target, attrs, captionText, inline = false) {
  if (!editor?.editable || editor.state.doc !== target.doc) return false;
  const schema = editor.state.schema;
  const text = captionText.trim();
  if (inline && (target.figure || text)) return false;
  if (!inline && target.inline && !canMoveInlineImageToBlock(target.image)) return false;
  const previous = target.image?.attrs;
  const existingMark = target.image?.marks.find(mark => mark.type.name === 'link');
  // Directus stores the link on block images and as a mark around inline images.
  const link = target.inline ? existingMark?.attrs : previous;
  const linkAttrs = { href: link?.href ?? null, target: link?.target ?? null, rel: link?.rel ?? null };
  const title = previous?.title ?? (!inline ? existingMark?.attrs.title : null) ?? null;
  const marks = target.inline ? target.image.marks : linkAttrs.href ? [schema.mark('link', linkAttrs)] : [];
  const imageAttributes = { ...attrs, alt:previous?.alt === null && attrs.alt === '' ? null : attrs.alt,
    directusBlockAttrs: previous?.directusBlockAttrs, directusImageStyle: previous?.directusImageStyle, title };
  const image = inline ? schema.node(inlineAsset, imageAttributes, [], undefined, marks)
    : schema.node(asset, { ...imageAttributes, ...linkAttrs });
  if (target.richCaption && captionText !== target.caption) return false;
  const captionNode = target.figure && target.caption === captionText
    ? target.figure.child(1) : text && schema.node(caption,target.figure?.child(1).attrs,[schema.text(text)]);
  const content = captionNode ? schema.node(figure,target.figure?.attrs,[image,captionNode]) : image;
  const transaction = editor.createTransaction();
  let imagePath;
  if (target.image && (!target.inline || inline)) {
    const wrap = inline && !target.inline;
    transaction.replaceNode(target.path, [wrap ? schema.node('paragraph', {}, [image]) : content]);
    imagePath = wrap ? [...target.path, 0] : target.path;
  } else {
    const path = target.inline ? target.path : target.selection.path;
    const blockPath = path.slice(0, -1);
    const block = getNodeAtPath(target.doc, blockPath);
    const index = path.at(-1), leaf = block.child(index);
    const left = [...block.content.slice(0,index)];
    const right = [...block.content.slice(index+1)];
    if (!target.inline) {
      const offset = target.selection.from;
      if (offset) left.push(leaf.withText(leaf.text.slice(0, offset)));
      if (offset < leaf.text.length) right.unshift(leaf.withText(leaf.text.slice(offset)));
    }
    if (inline) {
      transaction.replaceNode(blockPath, [block.copy([...left, image, ...right])]);
      imagePath = [...blockPath, left.length];
    } else {
      const before = left.length ? [block.copy(left)] : [];
      const after = right.length ? [block.copy(right)] : [];
      const parent = getNodeAtPath(target.doc, blockPath.slice(0,-1));
      if (!after.length && blockPath.at(-1) === parent.childCount-1) after.push(schema.node('paragraph',{},[schema.text('')]));
      transaction.replaceNode(blockPath,[...before,content,...after]);
      imagePath = [...blockPath.slice(0,-1),blockPath.at(-1)+before.length];
    }
  }
  // A host schema can require a paragraph in this slot (for example a list item).
  try { schema.validate(transaction.doc); } catch { return false; }
  const selected = captionNode ? [...imagePath,0] : imagePath;
  transaction.setSelection(new NodeSelection(transaction.doc,selected));
  return editor.dispatch(transaction);
}
