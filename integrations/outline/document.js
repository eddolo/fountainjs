import { CoreSchemaSpec, Schema, TableMap } from '../../src/index';
import { outlineImage } from './image';
import { outlineAttachment } from './attachment';
import { outlineVideo } from './video';
import { OutlineChecklistView } from './checklist-view';
import { OutlineToggleView } from './toggle-view';
import { isOutlineMath, outlineMath } from './math';
import { outlineMention } from './mention';
import { outlineEmoji } from './emoji';
import { outlineEmbed } from './embed';

const coreLink = CoreSchemaSpec.marks.link;
const coreCode = CoreSchemaSpec.nodes.code_block;
const coreTable = CoreSchemaSpec.nodes.table;
const coreTaskList = CoreSchemaSpec.nodes.task_list;
const outlineHexColor = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const highlightDefault = '#FDEA9B';
export const noticeStyles = new Map([['info', 'Info'], ['tip', 'Tip'], ['warning', 'Warning'], ['success', 'Success']]);
const outlineId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const commentAttributes = ['id', 'userId', 'resolved', 'draft'];

function outlineTableCell(coreCell) {
  const BaseView = coreCell.nodeView;
  return {
    ...coreCell,
    attrs: { ...coreCell.attrs, outlineAlignment: { default: null, validate: value =>
      value === null || ['left', 'center', 'right'].includes(value) } },
    validate: node => (!node.attrs.colwidth || node.attrs.colwidth.length === node.attrs.colspan)
      && (!node.attrs.background || outlineHexColor.test(node.attrs.background)),
    nodeView: class extends BaseView {
      constructor(node, ...args) {
        super(node, ...args);
        this.outlineCell = node;
        this.updateAppearance();
      }
      update(node) {
        if (!super.update(node)) return false;
        this.outlineCell = node;
        this.updateAppearance();
        return true;
      }
      updateDocument() {
        super.updateDocument();
        this.updateAppearance();
      }
      updateAppearance() {
        const { outlineAlignment, background } = this.outlineCell.attrs;
        this.dom.style.textAlign = outlineAlignment ?? '';
        if (background) this.dom.style.backgroundColor = background;
      }
    },
    toDOM(node, context) {
      const [tag, attrs, content] = coreCell.toDOM(node, context);
      const { outlineAlignment, background } = node.attrs;
      const style = [attrs.style, outlineAlignment && 'text-align:' + outlineAlignment,
        background && 'background-color:' + background].filter(Boolean).join(';');
      return [tag, { ...attrs, ...(style && { style }) }, content];
    },
  };
}

export const outlineSchema = new Schema({
  ...CoreSchemaSpec,
  nodes: {
    ...CoreSchemaSpec.nodes,
    ...outlineMath,
    outline_mention: outlineMention,
    outline_emoji: outlineEmoji,
    outline_embed: outlineEmbed,
    outline_image: outlineImage,
    outline_attachment: outlineAttachment,
    outline_video: outlineVideo,
    outline_toggle: {
      group: 'block',
      content: '(paragraph | heading) block*',
      attrs: { id: { default: undefined, validate: value => value == null || typeof value === 'string' } },
      nodeView: OutlineToggleView,
      toDOM: () => ['div', { 'data-type': 'container_toggle' }, ['div', 0]],
    },
    outline_notice: {
      group: 'block',
      content: '(bullet_list | ordered_list | task_list | blockquote | horizontal_rule | paragraph | heading | code_block | outline_attachment | table)+',
      attrs: { style: { default: 'info', validate: value => value === null || typeof value === 'string' } },
      toDOM(node) {
        const style = noticeStyles.has(node.attrs.style) ? node.attrs.style : 'info';
        const label = noticeStyles.get(style);
        return ['aside', { class: 'fountain-outline-notice', 'data-outline-notice': style, 'aria-label': label + ' callout' },
          ['div', { class: 'fountain-outline-notice-label', contenteditable: 'false', 'aria-hidden': 'true' }, label],
          ['div', { class: 'fountain-outline-notice-content' }, 0]];
      },
    },
    task_list: {
      ...coreTaskList,
      content: 'task_item+',
      attrs: { ...coreTaskList.attrs, outlineChecklistId: { default: null, validate: value => value === null || typeof value === 'string' } },
      nodeView: OutlineChecklistView,
    },
    table: {
      ...coreTable,
      attrs: { ...coreTable.attrs, outlineLayout: { default: null, validate: value => value === null || value === 'full-width' } },
      validate: node => TableMap.create(node).valid,
      toDOM(node) {
        const [tag, attrs, ...content] = coreTable.toDOM(node);
        return [tag, { ...attrs, ...(node.attrs.outlineLayout && { 'data-outline-table-layout': node.attrs.outlineLayout }) }, ...content];
      },
    },
    table_cell: outlineTableCell(CoreSchemaSpec.nodes.table_cell),
    table_header: outlineTableCell(CoreSchemaSpec.nodes.table_header),
    code_block: {
      ...coreCode,
      attrs: {
        ...coreCode.attrs,
        language: { default: 'javascript', validate: value => value === null || typeof value === 'string' },
        wrap: { default: false, validate: value => typeof value === 'boolean' },
        outlineIndented: { default: false, validate: value => typeof value === 'boolean' },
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
    highlight: {
      attrs: { color: { default: null, validate: value => value === null || typeof value === 'string' } },
      retainAttributesOnToggle: true,
      toDOM(mark) {
        const { color } = mark.attrs;
        const hex = outlineHexColor.test(color ?? '') ? color : highlightDefault;
        const rgb = hex.length < 6 ? '#' + [...hex.slice(1, 4)].map(digit => digit.repeat(2)).join('') : hex.slice(0, 7);
        return ['mark', { 'data-color': color, style: 'background-color:' + rgb + '66;color:inherit' }, 0];
      },
    },
    link: { ...coreLink, attrs: { ...coreLink.attrs,
      title: { default: null, validate: value => value === null || (typeof value === 'string' && value.length <= 1000) },
    } },
    outline_placeholder: {
      inclusive: false,
      toDOM: () => ['span', { 'data-outline-placeholder': '' }, 0],
      parseDOM: [{ tag: 'span.template-placeholder' }, { tag: 'span[data-outline-placeholder]' }],
    },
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
  ordered_list: 'ordered_list', list_item: 'list_item', code_block: 'code_block', code_fence: 'code_block',
  table: 'table', tr: 'table_row', td: 'table_cell', th: 'table_header', image: 'outline_image',
  attachment: 'outline_attachment', video: 'outline_video', checkbox_list: 'task_list', checkbox_item: 'task_item',
  container_notice: 'outline_notice', container_toggle: 'outline_toggle',
  math_inline: 'inline_math', math_block: 'math_block',
  mention: 'outline_mention', emoji: 'outline_emoji', embed: 'outline_embed',
};
const markNames = { strong: 'strong', em: 'em', underline: 'underline', strikethrough: 'strike',
  code_inline: 'code', link: 'link', highlight: 'highlight', placeholder: 'outline_placeholder', comment: 'outline_comment' };
const allowedMarkAttributes = { link: ['href', 'title'], highlight: ['color'], outline_comment: commentAttributes };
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
    checkKeys(attrs, allowedMarkAttributes[type] ?? [], at + '.attrs');
    return outlineSchema.mark(type, attrs);
  });
}

const cellNode = type => type === 'table_cell' || type === 'table_header';
function importCellAttributes({ colspan = 1, rowspan = 1, colwidth = null, alignment = null, marks }, path) {
  let background = '';
  if (marks != null) {
    if (!Array.isArray(marks) || marks.length > 1) unsupported(path, 'unsupported cell marks');
    if (marks.length) {
      const [mark] = marks;
      checkKeys(mark, ['type', 'attrs'], path);
      checkKeys(mark.attrs, ['color'], path);
      if (mark.type !== 'background' || typeof mark.attrs.color !== 'string' || !outlineHexColor.test(mark.attrs.color))
        unsupported(path, 'unsupported cell mark');
      background = mark.attrs.color;
    }
  }
  return { colspan, rowspan, colwidth, outlineAlignment: alignment, background };
}

function normalizeEmbedContent(children, path, canonicalMarks) {
  return children.map((child, index) => {
    const at = path + '.content[' + index + ']';
    const type = Object.hasOwn(nodeNames, child?.type) ? outlineSchema.nodes[nodeNames[child.type]] : undefined;
    if (!type?.isInline) unsupported(at, 'expected legacy inline embed content');
    return writeOutlineNode(importNode(child, at), at, canonicalMarks);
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
  if (type === 'inline_math' || type === 'math_block') {
    checkKeys(attrs, [], path + '.attrs');
    const source = input.content ?? [];
    if (marks.length || !Array.isArray(source)) unsupported(path, 'expected unmarked TeX source');
    const latex = source.map((leaf, index) => {
      const at = path + '.content[' + index + ']';
      checkKeys(leaf, ['type', 'text'], at);
      if (leaf.type !== 'text' || typeof leaf.text !== 'string') unsupported(at, 'expected TeX text');
      return leaf.text;
    }).join('');
    return outlineSchema.node(type, { latex });
  }
  if (type === 'outline_emoji') {
    checkKeys(attrs, ['data-name'], path + '.attrs');
    const children = input.content ?? [];
    if (marks.length || !Array.isArray(children)) unsupported(path, 'unsupported emoji content');
    const legacyText = children.map((child, index) => {
      const at = path + '.content[' + index + ']';
      checkKeys(child, ['type', 'text'], at);
      if (child.type !== 'text' || typeof child.text !== 'string') unsupported(at, 'expected unmarked legacy emoji text');
      return child.text;
    }).join('');
    return outlineSchema.node(type, { ...attrs, legacyText: legacyText || undefined });
  }
  if (type === 'outline_image') {
    checkKeys(attrs, ['src', 'width', 'height', 'alt', 'source', 'layoutClass', 'title', 'marks'], path + '.attrs');
    const { marks: assetMarks, ...image } = attrs;
    const nativeText = input.content ?? [];
    if (marks.length || !Array.isArray(nativeText)) unsupported(path, 'unsupported image content');
    const legacyText = nativeText.map((leaf, index) => {
      checkKeys(leaf, ['type', 'text'], path + '.content[' + index + ']');
      if (leaf.type !== 'text' || typeof leaf.text !== 'string') unsupported(path, 'unsupported image caption text');
      return leaf.text;
    }).join('');
    return outlineSchema.node(type, { ...image, assetMarks, legacyText: legacyText || undefined });
  }
  const nativeAttrs = ['outline_attachment', 'outline_video', 'outline_mention'].includes(type);
  const allowed = type === 'heading' ? ['level'] : type === 'ordered_list' ? ['order', 'listStyle']
    : type === 'horizontal_rule' ? ['markup'] : type === 'code_block' ? ['language', 'wrap'] : type === 'table' ? ['layout']
      : cellNode(type) ? ['colspan', 'rowspan', 'colwidth', 'alignment', 'marks']
        : type === 'task_list' || type === 'outline_toggle' ? ['id'] : type === 'task_item' ? ['checked'] : type === 'outline_notice' ? ['style']
          : type === 'outline_embed' ? ['href', 'width', 'height']
            : nativeAttrs ? Object.keys(outlineSchema.nodes[type].spec.attrs) : [];
  checkKeys(attrs, allowed, path + '.attrs');
  if (attrs.listStyle !== undefined && attrs.listStyle !== 'number') unsupported(path, 'unsupported list style');
  if (attrs.markup !== undefined && attrs.markup !== '---') unsupported(path, 'unsupported rule markup');
  const children = input.content === undefined ? [] : input.content;
  if (!Array.isArray(children)) unsupported(path, 'expected a child list');
  if (type === 'outline_embed') {
    if (marks.length) unsupported(path, 'expected an unmarked embed');
    const legacyContent = children.length ? normalizeEmbedContent(children, path, false) : undefined;
    return outlineSchema.node(type, { ...attrs, legacyContent });
  }
  const content = children.map((child, i) => importNode(child, path + '.content[' + i + ']'));
  if (!content.length && (type === 'paragraph' || type === 'heading' || type === 'code_block')) content.push(outlineSchema.text(''));
  const mapped = type === 'code_block' ? { ...attrs, outlineIndented: input.type === 'code_block' }
    : ['heading', 'task_item', 'outline_notice', 'outline_toggle'].includes(type) || nativeAttrs ? attrs
    : type === 'ordered_list' && attrs.order !== undefined ? { start: attrs.order }
      : type === 'task_list' ? { outlineChecklistId: attrs.id ?? null }
      : type === 'table' ? { outlineLayout: attrs.layout ?? null }
        : cellNode(type) ? importCellAttributes(attrs, path + '.attrs') : {};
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
  const type = node.type.name === 'code_block' && node.attrs.outlineIndented ? 'code_block'
    : nameOf(stockNodes, node.type.name, path);
  if (isOutlineMath(node)) {
    checkDefaults(node.attrs, node.type.spec.attrs, ['latex'], path);
    if (node.marks.length) unsupported(path, 'expected unmarked TeX source');
    return { type, ...(node.attrs.latex && { content: [{ type: 'text', text: node.attrs.latex }] }) };
  }
  if (type === 'attachment' || type === 'video') {
    const specs = outlineSchema.nodes[node.type.name].spec.attrs;
    checkDefaults(node.attrs, specs, Object.keys(specs), path);
    return { type, attrs: { ...node.attrs } };
  }
  if (type === 'mention') {
    checkDefaults(node.attrs, outlineMention.attrs, Object.keys(outlineMention.attrs), path);
    return { type, attrs: Object.fromEntries(Object.entries(node.attrs).filter(([, value]) => value !== undefined)) };
  }
  if (type === 'emoji') {
    checkDefaults(node.attrs, outlineEmoji.attrs, Object.keys(outlineEmoji.attrs), path);
    const { legacyText, ...attrs } = node.attrs;
    return { type, attrs, ...(legacyText && { content: [{ type: 'text', text: legacyText }] }) };
  }
  if (type === 'embed') {
    checkDefaults(node.attrs, outlineEmbed.attrs, Object.keys(outlineEmbed.attrs), path);
    const { legacyContent, ...attrs } = node.attrs;
    return { type, attrs: Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== undefined)),
      ...(legacyContent?.length && { content: normalizeEmbedContent(legacyContent, path, canonicalMarks) }) };
  }
  if (type === 'image') {
    checkDefaults(node.attrs, outlineImage.attrs, Object.keys(outlineImage.attrs), path);
    const { assetMarks, legacyText, ...attrs } = node.attrs;
    return { type, attrs: { ...attrs, ...(assetMarks !== undefined && { marks: assetMarks }) },
      ...(legacyText && { content: [{ type: 'text', text: legacyText }] }) };
  }
  const { colspan, rowspan, colwidth, background, outlineAlignment } = node.attrs;
  const allowed = type === 'heading' ? ['level'] : type === 'ordered_list' ? ['start']
    : node.type.name === 'code_block' ? ['language', 'wrap', 'outlineIndented'] : type === 'table' ? ['outlineLayout']
      : cellNode(node.type.name) ? ['colspan', 'rowspan', 'colwidth', 'background', 'outlineAlignment', 'scope']
        : type === 'checkbox_list' ? ['outlineChecklistId'] : type === 'checkbox_item' ? ['checked']
          : type === 'container_notice' ? ['style'] : type === 'container_toggle' ? ['id'] : [];
  checkDefaults(node.attrs, outlineSchema.nodes[node.type.name].spec.attrs, allowed, path);
  const attrs = type === 'heading' ? { level: node.attrs.level }
    : type === 'ordered_list' ? { order: node.attrs.start, listStyle: 'number' }
      : type === 'hr' ? { markup: '---' }
      : node.type.name === 'code_block' ? { language: node.attrs.language, wrap: node.attrs.wrap }
          : type === 'checkbox_list' ? { id: node.attrs.outlineChecklistId }
            : type === 'checkbox_item' ? { checked: node.attrs.checked }
          : type === 'container_notice' ? { style: node.attrs.style }
          : type === 'container_toggle' ? (node.attrs.id === undefined ? {} : { id: node.attrs.id })
          : type === 'table' ? { layout: node.attrs.outlineLayout }
            : cellNode(node.type.name) ? { colspan, rowspan, colwidth, alignment: outlineAlignment,
              ...(background && { marks: [{ type: 'background', attrs: { color: background } }] }) } : undefined;
  const marks = node.marks.map((mark, i) => {
    const at = path + '.marks[' + i + ']';
    const type = nameOf(stockMarks, mark.type.name, at);
    checkDefaults(mark.attrs, outlineSchema.marks[mark.type.name].spec.attrs, allowedMarkAttributes[mark.type.name] ?? [], at);
    if (type === 'comment') return { type, attrs: { ...mark.attrs } };
    if (type === 'highlight') return { type, attrs: { color: mark.attrs.color } };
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
