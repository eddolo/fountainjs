import { EditorState, Plugin, type Editor, type Node, type NodeJSON, type Transaction } from '../core';
import { COLLABORATION_REMOTE_META } from '../extensions/collaboration-core';

const fieldWrite = 'fountain$documentField';

/** Shared replacement and publication rules for controlled framework fields. */
export function createDocumentFieldBinding(allowsEditing: () => boolean) {
  // A listener or plugin can dispatch another transaction before replace returns.
  // Only the field's own write is exempt from the current interaction mode.
  let replacing: Transaction | undefined;
  const guard = new Plugin({ filterTransaction: tx => tx === replacing || allowsEditing()
    || !tx.docChanged || tx.getMeta(COLLABORATION_REMOTE_META) === true });
  return {
    guard,
    shouldPublish(state: EditorState, tx: Transaction): boolean {
      return tx.docChanged && !tx.getMeta<Node>(fieldWrite)?.eq(state.doc);
    },
    replace(editor: Editor, value: NodeJSON | null): void {
      const schema = editor.state.schema;
      const next = EditorState.create({ schema, doc: value == null ? undefined : schema.nodeFromJSON(value) });
      if (next.doc.eq(editor.state.doc)) return;
      const tx = editor.createTransaction().replaceDocument(next.doc)
        .setSelection(next.selection).setStoredMarks(next.storedMarks)
        .setMeta('content$replace', true).setMeta('addToHistory', false)
        .setMeta('history$reset', true).setMeta(fieldWrite, next.doc);
      const previous = replacing;
      replacing = tx;
      try {
        if (!editor.dispatch(tx)) throw new Error('The Fountain document field rejected the replacement value.');
      } finally {
        replacing = previous;
      }
    },
  };
}
