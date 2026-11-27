import { CoreSchemaSpec, Schema } from '../../src/index';

const coreLink = CoreSchemaSpec.marks.link;
const coreCode = CoreSchemaSpec.nodes.code_block;
const outlineId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const commentAttributes = ['id', 'userId', 'resolved', 'draft'];
export const outlineSchema = new Schema({
  ...CoreSchemaSpec,
  nodes: {
    ...CoreSchemaSpec.nodes,
    code_block: {
      ...coreCode,
      attrs: {
        ...coreCode.attrs,
        language: { default: 'javascript', validate: value => value === null || typeof value === 'string' },
        wrap: { default: false, validate: value => typeof value === 'boolean' },
      },
      validate: node => node.content.every(child => child.marks.every(mark => mark.type.name === 'outline_comment')),
      toDOM(node) {
        const [tag, attrs] = coreCode.toDOM(node);
        return [tag, { ...attrs, 'aria-label': (node.attrs.language || 'Plain text') + ' code',
          ...(node.attrs.wrap && { 'data-outline-code-wrap': 'true' }) }, ['code', { spellcheck: 'false' }, 0]];
      },
    },
  },
  marks: {
    ...CoreSchemaSpec.marks,
    link: { ...coreLink, attrs: { ...coreLink.attrs,
      title: { default: null, validate: value => value === null || (typeof value === 'string' && value.length <= 1000) },
    } },
    outline_comment: {
      attrs: {
        id: { required: true, validate: outlineId },
        userId: { required: true, validate: outlineId },
        resolved: { default: false, validate: value => typeof value === 'boolean' },
        draft: { default: false, validate: value => typeof value === 'boolean' },
      },
      toDOM: mark => ['span', {
        class: 'fountain-outline-comment',
        'data-outline-comment': mark.attrs.id,
        ...(mark.attrs.resolved && { 'data-outline-resolved': 'true' }),
        ...(mark.attrs.draft && { 'data-outline-draft': 'true' }),
      }, 0],
    },
  },
});

const nodeNames = {
  doc: 'doc', paragraph: 'paragraph', heading: 'heading', text: 'text', br: 'hard_break',
  hr: 'horizontal_rule', blockquote: 'blockquote', bullet_list: 'bullet_list',
  ordered_list: 'ordered_list', list_item: 'list_item', code_fence: 'code_block',
};
const markNames = { strong: 'strong', em: 'em', underline: 'underline', strikethrough: 'strike',
  code_inline: 'code', link: 'link', comment: 'outline_comment' };
const invert = map => Object.fromEntries(Object.entries(map).map(([key, value]) => [value, key]));
const stockNodes = invert(nodeNames);
const stockMarks = invert(markNames);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function unsupported(path, detail) {
  throw new TypeError(path + ' cannot be exchanged with Outline: ' + detail);
}

function nameOf(map, value, path) {
  if (typeof value !== 'string' || !Object.hasOwn(map, value)) unsupported(path, 'unsupported type ' + String(value));
  return map[value];
}

function checkKeys(value, allowed, path) {
  if (!record(value)) unsupported(path, 'expected an object');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) unsupported(path, 'unsupported field ' + key);
  }
}

function importMarks(marks = [], path) {
  if (!Array.isArray(marks)) unsupported(path, 'expected a mark list');
  return marks.map((mark, index) => {
    const at = path + '.marks[' + index + ']';
    checkKeys(mark, ['type', 'attrs'], at);
    const type = nameOf(markNames, mark.type, at);
    const attrs = mark.attrs === undefined ? {} : mark.attrs;
    checkKeys(attrs, type === 'link' ? ['href', 'title'] : type === 'outline_comment' ? commentAttributes : [], at + '.attrs');
    return outlineSchema.mark(type, attrs);
  });
}

function importNode(input, path) {
  checkKeys(input, ['type', 'attrs', 'text', 'content', 'marks'], path);
  const type = nameOf(nodeNames, input.type, path);
  const attrs = input.attrs === undefined ? {} : input.attrs;
  const marks = importMarks(input.marks, path);
  if (type === 'text') {
    checkKeys(attrs, [], path + '.attrs');
    if (typeof input.text !== 'string' || input.text.length === 0 || input.content !== undefined)
      unsupported(path, 'expected nonempty text and no children');
    return outlineSchema.text(input.text, marks);
  }
  if (input.text !== undefined) unsupported(path, 'non-text node contains text');
  const allowed = type === 'heading' ? ['level'] : type === 'ordered_list' ? ['order', 'listStyle']
    : type === 'horizontal_rule' ? ['markup'] : type === 'code_block' ? ['language', 'wrap'] : [];
  checkKeys(attrs, allowed, path + '.attrs');
  if (attrs.listStyle !== undefined && attrs.listStyle !== 'number') unsupported(path, 'unsupported list style');
  if (attrs.markup !== undefined && attrs.markup !== '---') unsupported(path, 'unsupported rule markup');
  const children = input.content === undefined ? [] : input.content;
  if (!Array.isArray(children)) unsupported(path, 'expected a child list');
  const content = children.map((child, i) => importNode(child, path + '.content[' + i + ']'));
  if (!content.length && (type === 'paragraph' || type === 'heading' || type === 'code_block')) content.push(outlineSchema.text(''));
  const mapped = type === 'heading' || type === 'code_block' ? attrs
    : type === 'ordered_list' && attrs.order !== undefined ? { start: attrs.order } : {};
  return outlineSchema.node(type, mapped, content, undefined, marks);
}

export function readOutlineDocument(input) {
  const document = importNode(input, 'doc');
  if (document.type !== outlineSchema.nodes.doc) unsupported('doc', 'expected the document root');
  outlineSchema.validate(document);
  return document;
}

function checkDefaults(attrs, specs, allowed, path) {
  for (const [name, value] of Object.entries(attrs)) {
    if (!allowed.includes(name) && (!Object.hasOwn(specs ?? {}, name) || !Object.is(specs[name].default, value)))
      unsupported(path, 'unsupported attribute ' + name);
  }
}

export function writeOutlineNode(node, path = 'doc', canonicalMarks = false) {
  const type = nameOf(stockNodes, node.type.name, path);
  const allowed = type === 'heading' ? ['level'] : type === 'ordered_list' ? ['start']
    : type === 'code_fence' ? ['language', 'wrap'] : [];
  checkDefaults(node.attrs, outlineSchema.nodes[node.type.name].spec.attrs, allowed, path);
  const attrs = type === 'heading' ? { level: node.attrs.level }
    : type === 'ordered_list' ? { order: node.attrs.start, listStyle: 'number' }
      : type === 'hr' ? { markup: '---' }
        : type === 'code_fence' ? { language: node.attrs.language, wrap: node.attrs.wrap } : undefined;
  const marks = node.marks.map((mark, i) => {
    const at = path + '.marks[' + i + ']';
    const type = nameOf(stockMarks, mark.type.name, at);
    checkDefaults(mark.attrs, outlineSchema.marks[mark.type.name].spec.attrs,
      type === 'link' ? ['href', 'title'] : type === 'comment' ? commentAttributes : [], at);
    if (type === 'comment') return { type, attrs: { ...mark.attrs } };
    return type === 'link' ? { type, attrs: { href: mark.attrs.href, title: mark.attrs.title } } : { type };
  });
  if (canonicalMarks && marks.length > 1) {
    marks.sort((left, right) => {
      const a = JSON.stringify(left), b = JSON.stringify(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  const content = [];
  for (const [index, child] of node.content.entries()) {
    const value = writeOutlineNode(child, path + '.content[' + index + ']', canonicalMarks);
    const previous = content.at(-1);
    // Stock collapses adjacent like-marked runs and omits empty caret leaves.
    if (value.type === 'text' && value.text === '') continue;
    if (value.type === 'text' && previous?.type === 'text'
      && JSON.stringify(previous.marks) === JSON.stringify(value.marks)) previous.text += value.text;
    else content.push(value);
  }
  return { type, ...(attrs && { attrs }), ...(node.isText && { text: node.text }),
    ...(marks.length && { marks }), ...(content.length && { content }) };
}

export function writeOutlineDocument(document, { canonicalMarks = false } = {}) {
  if (document.type !== outlineSchema.nodes.doc) unsupported('doc', 'expected a document in the Outline schema');
  outlineSchema.validate(document);
  return writeOutlineNode(document, 'doc', canonicalMarks);
}
