// Private synthetic experiment. Only a single seed, plain paragraphs,
// text steps and top-level paragraph operations. Never attach to an application room.
export function sparseExperiment(core, Y) {
  function adapter(doc) {
    if (
      [...doc.share.keys()].some(
        (key) =>
          ![
            'experiment:order',
            'experiment:text',
            'experiment:moves',
            'experiment:shown',
            'experiment:removed',
          ].includes(key)
      )
    )
      throw Error('Expected an isolated experimental room');
    const initial = doc.getArray('experiment:order');
    const texts = doc.getMap('experiment:text');
    const moves = doc.getArray('experiment:moves');
    const shown = doc.getMap('experiment:shown');
    const removed = doc.getArray('experiment:removed');
    const origin = {};
    let undoingInsertion = false;
    const plain = (node) =>
      node.type.name === 'paragraph' &&
      node.childCount === 1 &&
      node.child(0).isText &&
      !node.child(0).marks.length &&
      node.attrs.align === 'left' &&
      Object.keys(node.attrs).length === 1 &&
      !Object.keys(node.child(0).attrs).length;

    let ids, history, ctx;

    function order() {
      const result = initial.toArray();
      if (new Set(result).size !== result.length || result.length !== texts.size) throw Error('Invalid seed');
      for (const [id, anchor] of moves.toArray()) {
        const from = result.indexOf(id);
        if (from < 0) throw Error('Missing paragraph');
        result.splice(from, 1);
        const to = anchor === null ? result.length : result.indexOf(anchor);
        if (to < 0) throw Error('Missing destination');
        result.splice(to, 0, id);
      }
      // Keep hidden blocks in the ordering pass. Another author's move may
      // still reference them, and undo must recover their original identity.
      const hidden = new Set(removed.toArray());
      return result.filter((id) => (!id.startsWith('+') || shown.has(id)) && !hidden.has(id));
    }

    function read(transaction) {
      if (transaction?.origin === origin) return;
      ids = order();
      const content = ids.map((id) => {
        const value = texts.get(id);
        if (!(value instanceof Y.Text)) throw Error('Invalid text');
        return { type: 'paragraph', content: [{ type: 'text', text: value.toString() }] };
      });
      // Independent deletions can leave no visible block. Give every peer
      // a local caret without creating a shared paragraph on each read.
      if (!content.length) content.push({ type: 'paragraph', content: [{ type: 'text', text: '' }] });
      const next = ctx.editor.state.schema.nodeFromJSON({ type: 'doc', content });
      if (!next.eq(ctx.editor.state.doc) && !ctx.applyRemoteDocument(next)) throw Error('Projection rejected');
    }

    return {
      connect(context) {
        ctx = context;
        if (!initial.length) {
          const blocks = ctx.editor.state.doc.content;
          if (doc.store.clients.size || !blocks.every(plain)) throw Error('Expected a fresh synthetic document');
          ids = blocks.map((_, i) => i.toString(36));
          doc.transact(() => {
            initial.push(ids);
            blocks.forEach((node, i) => texts.set(ids[i], new Y.Text(node.textContent)));
          });
        } else read();
        // Insertion is one atomic update. Undo hides its new paragraphs while
        // retaining their streams and anchors for remote edits and redo.
        history = new Y.UndoManager([texts, moves, shown, removed], {
          trackedOrigins: new Set([origin]),
          captureTimeout: 0,
          deleteFilter: (item) => !undoingInsertion || item.parent === shown,
        });
        history.on('stack-item-added', ({ stackItem, changedParentTypes }) => {
          if (changedParentTypes.has(shown)) stackItem.meta.set(shown, true);
        });
        doc.on('afterTransaction', read);
        ctx.setStatus('connected');
      },
      onLocalUpdate({ before, document, transaction }) {
        const [step] = transaction.steps;
        if (transaction.steps.length !== 1) throw Error('Expected one operation');
        if (ids.length && step instanceof core.ReplaceTextStep) {
          const text = texts.get(ids[step.path[0]]);
          doc.transact(() => {
            if (step.to > step.from) text.delete(step.from, step.to - step.from);
            if (step.text) text.insert(step.from, step.text);
          }, origin);
          return;
        }
        if (!ids.length || (step instanceof core.ReplaceStep && step.from === step.to && step.content.length)) {
          const blocks = ids.length ? step.content : document.content;
          const index = ids.length ? step.from : 0;
          if (!blocks.every(plain)) throw Error('Expected plain paragraphs');
          const added = blocks.map(() => '+' + crypto.randomUUID());
          const anchor = ids[index] ?? null;
          ids.splice(index, 0, ...added);
          doc.transact(() => {
            initial.push(added);
            added.forEach((id, i) => {
              texts.set(id, new Y.Text(blocks[i].textContent));
              shown.set(id, true);
            });
            // Even an append must follow prior moves to the end during replay.
            moves.push(added.map((id) => [id, anchor]));
          }, origin);
          return;
        }
        if (step instanceof core.ReplaceStep && !step.content.length && step.to > step.from) {
          // Each deletion has its own entry. Undoing one cannot cancel a peer's deletion.
          const hidden = ids.splice(step.from, step.to - step.from);
          doc.transact(() => removed.push(hidden), origin);
          return;
        }
        const to = transaction.selection.path[0];
        const from = before.content.indexOf(document.child(to));
        if (from < 0 || from === to) throw Error('Expected a move');
        const expected = [...before.content];
        expected.splice(to, 0, ...expected.splice(from, 1));
        if (expected.length !== document.childCount || expected.some((node, i) => node !== document.child(i)))
          throw Error('Unsupported structure');
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        doc.transact(() => moves.push([[moved, ids[to + 1] ?? null]]), origin);
      },
      undo() {
        undoingInsertion = history.undoStack.at(-1)?.meta.has(shown) === true;
        try {
          return !!history.undo();
        } finally {
          undoingInsertion = false;
        }
      },
      redo: () => !!history.redo(),
      canUndo: () => history.canUndo(),
      canRedo: () => history.canRedo(),
      destroy() {
        doc.off('afterTransaction', read);
        history?.destroy();
      },
    };
  }
  return {
    createYjsCollaborationExtension: ({ document }) =>
      core.createCollaborationExtension({ adapter: () => adapter(document) }),
  };
}
