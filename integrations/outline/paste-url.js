import { NodeSelection, Selection, insertDocument, setLink } from '../../src/core';
import { getNodeAtPath, getTextRangeSegments } from '../../src/core/transaction/path';
import { outlineEmbedURL } from './embed';
import { OUTLINE_PASTE, captureOutlineCaret, resolveOutlineCaret } from './room';

export function createOutlineUrlPaste(owner, editor, fragment, canEmbed, focusEditor) {
  const menu = owner.createElement('div');
  menu.className = 'fountain-outline-formatting fountain-outline-pasted-link';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', 'Pasted link');
  menu.hidden = true;
  const keep = owner.createElement('button');
  keep.type = 'button';
  keep.textContent = 'Keep as link';
  const embed = owner.createElement('button');
  embed.type = 'button';
  embed.textContent = 'Embed';
  menu.append(keep, embed);
  const window = owner.defaultView;
  let pending, frame;

  function position() {
    if (!pending) return;
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => {
      const result = liveRange();
      if (!result) return close(menu.contains(owner.activeElement));
      const leaf = pending.body.querySelector('[data-fountain-text-path="' + result.lastPath.join('.') + '"]');
      const anchor = leaf?.closest('a') ?? leaf?.querySelector('a');
      if (!anchor) return close(menu.contains(owner.activeElement));
      const caret = Array.from(anchor.getClientRects()).at(-1) ?? anchor.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(caret.right, window.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = (caret.bottom + menu.offsetHeight + 8 <= window.innerHeight
        ? caret.bottom + 4 : Math.max(8, caret.top - menu.offsetHeight - 4)) + 'px';
      menu.style.visibility = '';
    });
  }

  function close(restoreFocus = false) {
    pending = undefined;
    menu.hidden = true;
    window.cancelAnimationFrame(frame);
    if (restoreFocus) focusEditor();
  }

  function liveRange() {
    if (!pending || !editor.editable || !canEmbed?.(pending.href)) return;
    const { doc } = editor.state;
    const from = resolveOutlineCaret(fragment, doc, pending.from);
    const to = resolveOutlineCaret(fragment, doc, pending.to);
    if (!from || !to || from.path.length !== 2 || to.path.length !== 2 || from.path[0] !== to.path[0]) return;
    const block = doc.child(from.path[0]);
    if (block.type.name !== 'paragraph' || from.path[1] > to.path[1]
      || (from.path[1] === to.path[1] && from.from >= to.from)
      || block.content.slice(from.path[1], to.path[1] + 1).some(node => !node.isText)) return;
    const segments = getTextRangeSegments(doc, from.path, from.from, to.path, to.from).filter(run => run.from !== run.to);
    if (segments.some(run => !run.node.marks.some(mark => mark.type.name === 'link' && mark.attrs.href === pending.href))
      || segments.map(run => run.node.text.slice(run.from, run.to)).join('') !== pending.href) return;
    return { block, from, to, lastPath: segments.at(-1).path };
  }

  function convert() {
    const match = liveRange();
    if (!match) return close(true);
    const { block, from, to } = match;
    const { doc, schema } = editor.state;
    const index = from.path[0];
    const before = block.content.slice(0, from.path[1]);
    const after = block.content.slice(to.path[1] + 1);
    const prefix = block.child(from.path[1]).text.slice(0, from.from);
    const suffix = block.child(to.path[1]).text.slice(to.from);
    if (prefix) before.push(block.child(from.path[1]).withText(prefix));
    if (suffix) after.unshift(block.child(to.path[1]).withText(suffix));
    const blocks = [
      ...(before.length ? [block.copy(before)] : []),
      schema.node('outline_embed', { href: pending.href, width: null, height: null }),
      ...(after.length ? [block.type.create(block.attrs, after)]
        : index === doc.childCount - 1 ? [schema.node('paragraph', {}, [schema.text('')])] : []),
    ];
    // Preserve the original prefix in the native room and apply conversion as one history item.
    editor.dispatch(editor.createTransaction().setSelection(Selection.range(from.path, from.from, to.path, to.from)));
    const transaction = editor.createTransaction().replaceNode([index], blocks).setMeta(OUTLINE_PASTE, true);
    transaction.setSelection(new NodeSelection(transaction.doc, [index + Number(before.length > 0)]));
    editor.dispatch(transaction);
    close(true);
  }

  keep.addEventListener('click', () => close(true));
  embed.addEventListener('click', convert);
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  });
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);

  return {
    menu,
    paste(event, body) {
      close();
      const clipboard = event.clipboardData;
      const href = clipboard?.getData('text/plain').trim();
      const url = href && href.length <= 2048 && !/\s/u.test(href) && outlineEmbedURL(href);
      if (!url || url.origin === owner.location.origin || clipboard.files.length || clipboard.getData('text/html')) return false;
      const { doc, schema, selection } = editor.state;
      if (selection.kind !== 'text' || selection.path.length < 2
        || !['paragraph', 'heading'].includes(getNodeAtPath(doc, selection.path.slice(0, -1)).type.name)) return false;
      if (!selection.isCollapsed) return setLink(editor, href);
      const paragraph = schema.node('paragraph', {}, [schema.text(href, [schema.mark('link', { href })])]);
      const pasted = editor.runCommandBatch(() => insertDocument(editor, schema.node('doc', {}, [paragraph]))
        && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
      if (!pasted || selection.path.length !== 2 || !canEmbed?.(href)) return pasted;
      const ending = editor.state.selection;
      const start = Selection.cursor(ending.path, ending.from - href.length);
      const from = captureOutlineCaret(fragment, editor.state.doc, start);
      const to = captureOutlineCaret(fragment, editor.state.doc, ending);
      if (!from || !to) return true;
      pending = { href, from, to, body };
      menu.style.visibility = 'hidden';
      menu.hidden = false;
      // Wait for the view to finish rendering the new link before positioning the menu.
      position();
      return true;
    },
    handleKeyDown(event) {
      if (!pending || event.isComposing || event.shiftKey) return false;
      if (event.key === 'Escape') { close(); return true; }
      if (event.key === 'ArrowDown') { keep.focus(); return true; }
      close();
      return false;
    },
    refresh() {
      if (pending) position();
    },
    destroy() {
      close();
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    },
  };
}
