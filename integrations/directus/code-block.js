import { Plugin, RangeSelection, Selection, StarterKit } from '../../src/index';
import { selectedBlockPaths } from '../../src/core/block-range';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { textPointToPosition } from '../../src/core/transaction/mapping';

const base = StarterKit.schema.nodes.code_block;
const languageClass = /^language-([\w.+#-]+)$/u;
export const fieldCodeBlock = {
  ...base,
  attrs: { ...base.attrs, directusCode: { default: false }, directusLanguageClass: { default: false } },
  parseDOM: [{ tag: 'pre', contentElement: ':scope > code', getAttrs: pre => {
    const code = pre.firstChild;
    if (pre.attributes.length || pre.childNodes.length !== 1 || code?.nodeName !== 'CODE' ||
        Array.from(code.childNodes).some(n => n.nodeType !== 3)) return false;
    if (!code.attributes.length) return { directusCode: true };
    const language = languageClass.exec(code.getAttribute('class') ?? '')?.[1];
    return code.attributes.length === 1 && language ? { directusCode: true, language, directusLanguageClass: true } : false;
  } }],
};

export function renderFieldCode(node) {
  if (!node.attrs.directusCode || node.attrs.layout || node.attrs.dir || node.attrs.directionGroup ||
      node.attrs.lineNumbers === false || node.content.some(child => child.marks.length)) return;
  const language = node.attrs.language;
  if (!languageClass.test('language-' + language)) return;
  const style = node.attrs.directusLanguageClass || language !== 'text' ? ' class="language-' + language + '"' : '';
  // Match the browser's serialization of a text node (quotes remain literal).
  const text = node.textContent.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\u00a0', '&nbsp;');
  return '<pre><code' + style + '>' + text + '</code></pre>';
}

const convertible = new Set(['paragraph', 'heading', 'code_block']);
function targets({ doc, selection }) {
  const paths = selection.kind === 'text' && selection.isCollapsed
    ? [selection.path.slice(0, -1)] : selectedBlockPaths(doc, selection);
  return paths.map(path => ({ path, node: getNodeAtPath(doc, path) }));
}
const canConvert = ({ node }) => convertible.has(node.type.name) &&
  node.content.every(child => child.isText || child.type.name === 'hard_break');
export function canToggleCode(editor) {
  const blocks = targets(editor.state);
  return blocks.length > 0 && blocks.every(canConvert);
}
function literalContent(block) {
  return block.content.map(child => child.isText ? child.text : '\n').join('');
}
function prose(schema, text) {
  return text.split('\n').flatMap((line, index) => index ?
    [schema.node('hard_break'), schema.text(line)] : [schema.text(line)]);
}
function logicalOffset(block, index, offset) {
  return block.content.slice(0, index).reduce((size, child) => size + (child.isText ? child.text.length : 1), offset);
}
function pointAt(block, path, offset) {
  for (const [index, child] of block.content.entries()) {
    if (child.isText && offset <= child.text.length) return { path: [...path, index], offset };
    offset -= child.isText ? child.text.length : 1;
  }
  return { path: [...path, block.childCount - 1], offset: block.content.at(-1).text.length };
}

export function toggleFieldCode(editor) {
  if (!editor.editable) return false;
  const { doc, schema, selection } = editor.state;
  const blocks = targets(editor.state);
  if (!blocks.length || !blocks.every(canConvert)) return false;
  const toProse = blocks.every(({ node }) => node.type.name === 'code_block');
  const tr = editor.createTransaction();
  for (const { node, path } of blocks) {
    if (!toProse && node.type.name === 'code_block') continue;
    const text = literalContent(node);
    tr.replaceNode(path, [toProse ? schema.node('paragraph', {}, prose(schema, text))
      : schema.node('code_block', { directusCode: true }, [schema.text(text)])]);
  }
  function mapPoint(path, offset) {
    const parent = path.slice(0, -1);
    const before = getNodeAtPath(doc, parent), after = getNodeAtPath(tr.doc, parent);
    return before === after ? { path, offset } : pointAt(after, parent, logicalOffset(before, path.at(-1), offset));
  }
  if (selection.kind === 'text' || selection.kind === 'range' && selection.textSelection) {
    const start = mapPoint(selection.path, selection.from), end = mapPoint(selection.endPath, selection.to);
    if (selection.kind === 'range' && selection.anchor > selection.head) {
      tr.setSelection(new RangeSelection(tr.doc, textPointToPosition(tr.doc, end.path, end.offset), textPointToPosition(tr.doc, start.path, start.offset)));
    } else tr.setSelection(Selection.range(start.path, start.offset, end.path, end.offset));
  }
  return editor.dispatch(tr.setStoredMarks([]));
}

function leaveCode(editor, input) {
  const { schema, doc, selection } = editor.state;
  if (!editor.editable || (!selection.isCollapsed && selection.kind !== 'node')) return false;
  if (selection.kind !== 'text' && selection.kind !== 'node') return false;
  const path = selection.kind === 'node' ? selection.nodePath : selection.path.slice(0, -1);
  const block = getNodeAtPath(doc, path);
  if (block.type.name !== 'code_block' || !block.attrs.directusCode) return false;
  const empty = !block.textContent.length;
  const paragraph = schema.node('paragraph', {}, [schema.text('')]);
  if (input === 'deleteContentBackward' && empty)
    return editor.dispatch(editor.createTransaction().replaceNode(path, [paragraph]).setSelection(Selection.cursor([...path, 0], 0)));
  if (input !== 'insertParagraph' || selection.kind !== 'text' || !block.textContent.endsWith('\n\n') ||
      logicalOffset(block, selection.path.at(-1), selection.from) !== block.textContent.length) return false;
  let remaining = block.textContent.length - 2;
  const content = [];
  for (const child of block.content) {
    if (!remaining) break;
    content.push(remaining >= child.text.length ? child : child.withText(child.text.slice(0, remaining)));
    remaining -= Math.min(remaining, child.text.length);
  }
  const tr = editor.createTransaction().replaceNode(path, [block.copy(content.length ? content : [schema.text('')]), paragraph]);
  return editor.dispatch(tr.setSelection(Selection.cursor([...path.slice(0, -1), path.at(-1) + 1, 0], 0)).setStoredMarks([]));
}
export const fieldCodeKeys = new Plugin({ props: {
  handleKeyDown: (editor, event) => !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
    (event.key === 'Enter' || event.key === 'Backspace') &&
    leaveCode(editor, event.key === 'Enter' ? 'insertParagraph' : 'deleteContentBackward'),
  handleBeforeInput: (editor, event) => (event.inputType === 'insertParagraph' || event.inputType === 'deleteContentBackward') &&
    leaveCode(editor, event.inputType),
} });
