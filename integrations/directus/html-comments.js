import { Plugin, Selection, deleteBackward, deleteForward, insertDocument, joinBackward, joinForward } from '../../src/index';
import { htmlComment } from '../../src/extensions/html-comments';
import { htmlCommentSource, isHTMLCommentData } from '../../src/core/html-comment';
import { getNodeAtPath } from '../../src/core/transaction/path';

const blockType = 'html_block_comment';
const isComment = node => node?.type.name === 'html_comment' || node?.type.name === blockType;
const blockSources = new WeakMap();
const badge = (node, tag) => [tag, { class: 'directus-html-comment', contenteditable: 'false' }, htmlCommentSource(node.attrs.data)];
export const commentNodes = {
  html_comment: { ...htmlComment, selectable: false, toDOM: node => badge(node, 'span') },
  [blockType]: { ...htmlComment, inline: false, group: 'block', selectable: false, toDOM: node => badge(node, 'div'),
    parseDOM: [{ tag: 'div[data-directus-block-comment]', getAttrs: el => blockSources.has(el) ? { data: blockSources.get(el) } : false }] },
};

// Only actual comment nodes from the stored fragment can become block atoms.
// A lookalike element pasted into the field cannot supply a comment payload.
export function prepareBlockComment(comment) {
  const parent = comment.parentElement;
  if (!parent?.matches('body,blockquote,div,section,article,aside,header,footer,nav,main,li,td,th') || !isHTMLCommentData(comment.data)) return;
  if ([...parent.childNodes].some(node => node.nodeType === 3 ? node.data.trim()
    : node.nodeType === 1 && !node.matches('p,h1,h2,h3,h4,h5,h6,ol,ul,blockquote,div,section,article,aside,pre,table,figure,img,hr,video,audio'))) return;
  const marker = comment.ownerDocument.createElement('div');
  marker.setAttribute('data-directus-block-comment', '');
  blockSources.set(marker, comment.data);
  comment.replaceWith(marker);
}

function deletePastComments(editor, backwards) {
  const { doc, selection } = editor.state;
  if (!editor.editable || selection.kind !== 'text' || !selection.isCollapsed) return false;
  const path = selection.path, parentPath = path.slice(0, -1);
  const parent = getNodeAtPath(doc, parentPath);
  const index = path.at(-1), step = backwards ? -1 : 1;
  if (selection.from !== (backwards ? 0 : parent.child(index).text.length)) return false;
  let next = index + step;
  while (isComment(parent.content[next])) next += step;
  const command = backwards ? deleteBackward : deleteForward;
  if (next !== index + step) {
    const target = parent.content[next];
    if (target?.isText) editor.runCommandBatch(() => {
      const caret = Selection.cursor([...parentPath, next], backwards ? target.text.length : 0);
      return editor.dispatch(editor.createTransaction().setSelection(caret)) && command(editor);
    });
    if (target) return true;
  }
  if (parent.content[next] || !parentPath.length) return false;
  const siblingsPath = parentPath.slice(0, -1), siblings = getNodeAtPath(doc, siblingsPath);
  const position = parentPath.at(-1);
  let adjacent = position + step;
  while (isComment(siblings.content[adjacent])) adjacent += step;
  const join = backwards ? joinBackward : joinForward;
  if (adjacent === position + step) {
    if (next === index + step) return false;
    join(editor);
    return true;
  }
  if (!siblings.content[adjacent]) return true;
  const first = Math.min(position + step, adjacent - step);
  const count = Math.abs(adjacent - position) - 1;
  editor.runCommandBatch(() => {
    const tr = editor.createTransaction();
    const group = siblings.content.slice(first, first + count);
    for (let i = count - 1; i >= 0; i--) tr.replaceNode([...siblingsPath, first + i], []);
    const moved = backwards ? position - count : position;
    tr.replaceNode([...siblingsPath, moved], backwards ? [parent, ...group] : [...group, parent]);
    tr.setSelection(Selection.cursor([...siblingsPath, backwards ? moved : moved + count, index], selection.from));
    return editor.dispatch(tr) && join(editor);
  });
  return true;
}

export function commentPlugin() {
  const copied = new WeakMap();
  const texts = doc => {
    const found = new Set();
    doc.descendants(node => { if (isComment(node)) found.add(node.attrs.data); });
    return found;
  };
  return new Plugin({ props: {
    handleKeyDown: (editor, e) => !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      && ['Backspace','Delete'].includes(e.key) && deletePastComments(editor, e.key === 'Backspace'),
    handleBeforeInput: (editor, e) => !e.isComposing && ['deleteContentBackward','deleteContentForward'].includes(e.inputType)
      && deletePastComments(editor, e.inputType === 'deleteContentBackward'),
    transformCopiedDocument(editor, doc) { copied.set(editor, texts(doc)); return doc; },
    handlePasteDocument(editor, doc) {
      const allowed = copied.get(editor);
      if (![...texts(doc)].some(data => !allowed?.has(data))) return;
      let hasContent = false;
      const clean = node => {
        if (!node.childCount) {
          hasContent = true;
          return node;
        }
        return node.copy(node.content.filter(child => !isComment(child) || allowed?.has(child.attrs.data)).map(clean));
      };
      const filtered = clean(doc);
      return hasContent && insertDocument(editor, filtered);
    },
  } });
}
