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

    // The common unsplit case uses the original text directly. An embedded
    // boundary occupies one Y.Text unit and leaves peer character IDs intact.
    const parts = new Map(),
      groups = new Map();
    const group = (id) => groups.get(id) ?? [id];
    const valueOf = (id) => parts.get(id)?.value ?? texts.get(id).toString();
    const leaves = (id) => {
      const all = group(id);
      if (all.length === 1) return all;
      const filled = all.filter((key) => valueOf(key).length);
      return filled.length ? filled : [all[0]];
    };
    function point(path) {
      const id = leaves(ids[path[0]])[path[1]];
      return parts.get(id) ?? { stream: id, offset: 0 };
    }
    function scan(stream) {
      const segments = [];
      let part = { stream, id: stream, offset: 0, value: '' };
      segments.push(part);
      for (const { insert } of texts.get(stream).toDelta()) {
        if (typeof insert === 'string') part.value += insert;
        else {
          if (typeof insert?.boundary !== 'string') throw Error('Invalid split marker');
          part = { stream, id: insert.boundary, offset: part.offset + part.value.length + 1, value: '' };
          segments.push(part);
        }
      }
      for (const segment of segments) parts.set(segment.id, segment);
    }
    function order() {
      const result = initial.toArray();
      if (new Set(result).size !== result.length || result.length !== texts.size) throw Error('Invalid seed');
      parts.clear();
      groups.clear();
      const links = new Map();
      for (const [id, anchor, op, stream] of moves.toArray()) {
        if (op === 'join') {
          links.set(id, anchor);
          continue;
        }
        if (op === 'split') {
          if (!parts.has(stream)) scan(stream);
          const segment = parts.get(id);
          if (!segment || segment.stream !== stream) throw Error('Missing split boundary');
          let source = result.indexOf(anchor);
          if (source < 0) {
            // A peer can undo an earlier split while our marker survives.
            // Locate the closest surviving predecessor in the same stream.
            let nearest = -1;
            result.forEach((key, index) => {
              const candidate = parts.get(key);
              if (
                candidate?.stream === stream &&
                candidate.offset < segment.offset &&
                candidate.offset > nearest
              ) {
                nearest = candidate.offset;
                source = index;
              }
            });
            if (source < 0) throw Error('Missing split source');
          }
          // Concurrent splits share the original stream. Character order
          // decides which fragment comes first, independent of delivery.
          let to = source + 1;
          while (
            to < result.length &&
            parts.get(result[to])?.stream === stream &&
            parts.get(result[to]).offset < segment.offset
          )
            to++;
          const previous = result[to - 1];
          if (links.has(previous)) {
            links.set(id, links.get(previous));
            links.delete(previous);
          }
          result.splice(to, 0, id);
          continue;
        }
        const from = result.indexOf(id);
        if (from < 0 || (anchor !== null && !result.includes(anchor))) continue;
        result.splice(from, 1);
        result.splice(anchor === null ? result.length : result.indexOf(anchor), 0, id);
      }
      if (parts.size) {
        const placed = new Set(result);
        for (const id of parts.keys()) if (!placed.has(id)) throw Error('Unplaced text fragment');
      }
      // Keep hidden blocks in the ordering pass. Another author's move may
      // still reference them, and undo must recover their original identity.
      const hidden = new Set(removed.toArray());
      const visible = [];
      let previous;
      for (const id of result) {
        if ((id.startsWith('+') && !shown.has(id)) || hidden.has(id)) continue;
        if (links.get(previous) === id) {
          const first = visible.at(-1);
          if (!groups.has(first)) groups.set(first, [first]);
          groups.get(first).push(id);
        } else visible.push(id);
        previous = id;
      }
      return visible;
    }

    function read(transaction) {
      if (transaction?.origin === origin) return;
      ids = order();
      const content = ids.map((id) => ({
        type: 'paragraph',
        content: leaves(id).map((key) => ({ type: 'text', text: valueOf(key) })),
      }));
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
        const split = step.getRetainedSplit?.();
        const join = step.getRetainedJoin?.();
        if (split && ids.length) {
          const { stream, offset, id = stream } = point(split.textPath);
          const boundary = '#' + crypto.randomUUID();
          doc.transact(() => {
            texts.get(stream).insertEmbed(offset + split.offset, { boundary });
            moves.push([[boundary, id, 'split', stream]]);
          }, origin);
          ids = order();
          return;
        }
        if (join) {
          const left = group(ids[join[0]]).at(-1),
            right = ids[join[0] + 1];
          doc.transact(() => moves.push([[left, right, 'join']]), origin);
          ids = order();
          return;
        }
        if (ids.length && step instanceof core.ReplaceTextStep) {
          const { stream, offset } = point(step.path);
          const text = texts.get(stream);
          doc.transact(() => {
            if (step.to > step.from) text.delete(offset + step.from, step.to - step.from);
            if (step.text) text.insert(offset + step.from, step.text);
          }, origin);
          if (parts.has(stream)) scan(stream);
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
          const hidden = ids.splice(step.from, step.to - step.from).flatMap(group);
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
        doc.transact(() => moves.push(group(moved).map((key) => [key, ids[to + 1] ?? null])), origin);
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
