// Private synthetic experiment. Only a single seed, paragraphs and headings,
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
            'experiment:empty',
            'experiment:blocks',
            'experiment:quotes',
          ].includes(key)
      )
    )
      throw Error('Expected an isolated experimental room');
    const initial = doc.getArray('experiment:order');
    const texts = doc.getMap('experiment:text');
    const moves = doc.getArray('experiment:moves');
    const shown = doc.getMap('experiment:shown');
    const removed = doc.getArray('experiment:removed');
    const empty = doc.getMap('experiment:empty');
    const blocks = doc.getMap('experiment:blocks');
    const quotes = doc.getMap('experiment:quotes');
    // A wrapper owns a contiguous range of block identities. A separate ID
    // keeps two adjacent quotations distinct even when their text is equal.
    function layout(root) {
      const starts = [],
        paths = [],
        content = [];
      root.content.forEach((block, i) => {
        starts.push(content.length);
        if (block.type.name === 'blockquote') {
          if (
            Object.keys(block.attrs).length ||
            block.marks.length ||
            !block.childCount ||
            block.content.some((n) => n.type.name === 'blockquote')
          )
            throw Error('Unsupported quote wrapper');
          block.content.forEach((child, j) => {
            paths.push([i, j]);
            content.push(child);
          });
        } else {
          paths.push([i]);
          content.push(block);
        }
      });
      starts.push(content.length);
      return { starts, paths, content, childCount: content.length, child: (i) => content[i] };
    }
    function flatPath(frame, path) {
      if (!frame.starts) return path;
      const i = frame.starts[path[0]];
      return frame.paths[i].length === 1 ? [i, ...path.slice(1)] : [i + path[1], ...path.slice(2)];
    }
    function wrap(content) {
      if (!quotes.size) return content;
      const result = [];
      let previous;
      content.forEach((node, i) => {
        const owner = quotes.get(ids[i]);
        if (!owner) result.push(node);
        else if (owner === previous) result.at(-1).content.push(node);
        else result.push({ type: 'blockquote', content: [node] });
        previous = owner;
      });
      return result;
    }
    function setWrappers(frame, from, to) {
      for (let i = from; i < to; i++) {
        const owner = frame.paths[frame.starts[i]].length === 2 ? crypto.randomUUID() : null;
        for (let j = frame.starts[i]; j < frame.starts[i + 1]; j++) {
          if (owner) quotes.set(ids[j], owner);
          else if (quotes.has(ids[j])) quotes.delete(ids[j]);
        }
      }
    }
    // Level carries heading identity, and alignment and explicit-left are a
    // single choice. Concurrent edits to different properties must commute.
    function writeBlock(id, block, prior) {
      const a = block.attrs,
        b = prior?.attrs ?? { align: 'left' };
      if (a.level !== b.level) blocks.set(id + '/level', a.level ?? null);
      if (a.dir !== b.dir) blocks.set(id + '/dir', a.dir ?? null);
      if (a.align !== b.align || a.alignExplicit !== b.alignExplicit) {
        blocks.set(id + '/align', [a.align, a.alignExplicit === true]);
      }
    }
    function projectBlock(id, content, styled) {
      if (!styled) return { type: 'paragraph', content };
      const level = blocks.get(id + '/level'),
        dir = blocks.get(id + '/dir');
      const align = blocks.get(id + '/align');
      const attrs = {};
      if (level != null) attrs.level = level;
      if (dir != null) attrs.dir = dir;
      if (align) {
        attrs.align = align[0];
        if (align[1]) attrs.alignExplicit = true;
      }
      return { type: level == null ? 'paragraph' : 'heading', attrs, content };
    }
    // Y.Text has no characters on which to retain formatting at an empty caret.
    function rememberEmpty(id, leaf) {
      if (leaf.marks.length) empty.set(id, attributes(leaf));
      else empty.delete(id);
    }
    const origin = {};
    let undoingInsertion = false;
    const supported = (node) =>
      (node.type.name === 'paragraph' || node.type.name === 'heading') &&
      !node.marks.length &&
      node.childCount > 0 &&
      Object.keys(node.attrs).every(
        (key) =>
          ['align', 'alignExplicit', 'dir'].includes(key) || (key === 'level' && node.type.name === 'heading')
      ) &&
      node.content.every(
        (leaf) =>
          leaf.isText &&
          !Object.keys(leaf.attrs).length &&
          (leaf.text || node.childCount === 1) &&
          new Set(leaf.marks.map((mark) => mark.type.name)).size === leaf.marks.length
      );
    // Keep independent mark keys so concurrent changes to different marks
    // can coexist. Preserve authored nesting, breaking concurrent ties by name.
    function attributes(leaf) {
      const attrs = {};
      leaf.marks.forEach((mark, index) => {
        attrs['m:' + mark.type.name] = JSON.stringify([index, mark.toJSON()]);
      });
      return attrs;
    }
    function decode(attrs) {
      return Object.keys(attrs)
        .filter((k) => k.startsWith('m:'))
        .sort()
        .map((key) => JSON.parse(attrs[key]))
        .sort((a, b) => a[0] - b[0])
        .map((entry) => entry[1]);
    }
    function seed(id, block) {
      writeBlock(id, block);
      if (!block.textContent) rememberEmpty(id, block.child(0));
      if (block.childCount === 1 && !block.child(0).marks.length) {
        texts.set(id, new Y.Text(block.textContent));
        return;
      }
      const text = new Y.Text();
      texts.set(id, text);
      for (const leaf of block.content)
        text.insert(text.length, leaf.text, {
          ...attributes(leaf),
          ...(block.childCount > 1 ? { run: crypto.randomUUID() } : {}),
        });
    }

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
    function runs(id) {
      const stream = texts.get(id);
      // Yjs 13.6.32 can rule out formatted content. Fall back to reading
      // the full delta if that internal hint is unavailable.
      if (!parts.has(id) && stream && stream._hasFormatting !== false) scan(id);
      const part = parts.get(id);
      if (part?.runs.length) return part.runs;
      return [
        {
          id,
          stream: part?.stream ?? id,
          offset: part?.offset ?? 0,
          value: valueOf(id),
          attrs: empty.get(id) ?? {},
        },
      ];
    }
    function point(path) {
      return leaves(ids[path[0]]).flatMap(runs)[path[1]];
    }
    function scan(stream) {
      const segments = [];
      let part = { stream, id: stream, offset: 0, value: '', runs: [] };
      segments.push(part);
      for (const { insert, attributes: attrs = {} } of texts.get(stream).toDelta()) {
        if (typeof insert === 'string') {
          part.runs.push({ stream, id: part.id, offset: part.offset + part.value.length, value: insert, attrs });
          part.value += insert;
        } else {
          if (typeof insert?.boundary !== 'string') throw Error('Invalid split marker');
          part = { stream, id: insert.boundary, offset: part.offset + part.value.length + 1, value: '', runs: [] };
          segments.push(part);
        }
      }
      for (const segment of segments) parts.set(segment.id, segment);
    }
    function format(step, before) {
      const first = flatPath(before, step.startPath ?? step.path),
        last = flatPath(before, step.endPath ?? step.path);
      const key = 'm:' + (step.mark?.type ?? step.markType).name;
      const edits = [];
      for (let i = first[0]; i <= last[0]; i++) {
        const block = before.child(i);
        for (let j = i === first[0] ? first[1] : 0; j <= (i === last[0] ? last[1] : block.childCount - 1); j++) {
          const leaf = block.child(j);
          const from = i === first[0] && j === first[1] ? step.from : 0;
          const to = i === last[0] && j === last[1] ? step.to : leaf.text.length;
          if (from === to) continue;
          const { stream, offset, attrs } = point([i, j]);
          const rank = attrs[key]
            ? JSON.parse(attrs[key])[0]
            : 1 +
              Math.max(
                -1,
                ...Object.keys(attrs)
                  .filter((k) => k.startsWith('m:'))
                  .map((k) => JSON.parse(attrs[k])[0])
              );
          const change = { [key]: step.mark ? JSON.stringify([rank, step.mark.toJSON()]) : null };
          // Fountain retains boundaries after a mark is removed.
          if (from || to < leaf.text.length) change.run = crypto.randomUUID();
          edits.push({ stream, start: offset + from, length: to - from, change });
        }
      }
      doc.transact(() => {
        for (const edit of edits) texts.get(edit.stream).format(edit.start, edit.length, edit.change);
      }, origin);
      for (const stream of new Set(edits.map((edit) => edit.stream))) scan(stream);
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

    // Search emits non-overlapping ranges in reverse document order. Resolve
    // every fragment first because a thrown Yjs transaction still commits.
    function replaceRanges(steps, before, document) {
      const edits = new Map(),
        blanks = new Map();
      let previous = Infinity,
        limit,
        endOffset,
        fragments;
      for (const step of steps) {
        if (!(step instanceof core.ReplaceTextRangeStep)) throw Error('Expected search ranges');
        const { from, to, text } = step;
        const startPath = flatPath(before, step.startPath),
          endPath = flatPath(before, step.endPath);
        const [i, first] = startPath,
          [j, last] = endPath;
        if (
          startPath.length !== 2 ||
          endPath.length !== 2 ||
          i !== j ||
          first > last ||
          i > previous ||
          (i === previous && (last > limit || (last === limit && to > endOffset)))
        ) {
          throw Error('Expected descending paragraph ranges');
        }
        if (i !== previous) {
          fragments = leaves(ids[i]).flatMap(runs);
          const block = document.child(i);
          if (!block.textContent) blanks.set(ids[i], block.child(0));
        }
        previous = i;
        limit = first;
        endOffset = from;
        for (let k = last; k >= first; k--) {
          const { stream, offset, value, attrs } = fragments[k];
          const start = k === first ? from : 0;
          const end = k === last ? to : value.length;
          if (before.child(i).child(k).text !== value || start < 0 || end > value.length || start > end)
            throw Error('Stale search range');
          if (!edits.has(stream)) edits.set(stream, []);
          edits
            .get(stream)
            .push({ at: offset + start, count: end - start, insert: k === first ? text : '', attrs });
        }
      }
      // A moved paragraph can share a stream with its former neighbour.
      for (const batch of edits.values()) batch.sort((a, b) => b.at - a.at);
      doc.transact(() => {
        for (const [stream, batch] of edits) {
          const target = texts.get(stream);
          for (const { at, count, insert, attrs } of batch) {
            if (count) target.delete(at, count);
            if (insert) target.insert(at, insert, { ...attrs });
          }
        }
        for (const [id, leaf] of blanks) rememberEmpty(id, leaf);
      }, origin);
      for (const stream of edits.keys()) if (parts.has(stream)) scan(stream);
    }

    const bookmark = Symbol('sparse selection');
    let nativeBackward;
    function capture(transaction) {
      if (transaction.origin === origin || !ids.length) return;
      const { doc: current, selection: model } = ctx.editor.state;
      const selection =
        nativeBackward?.document === current && nativeBackward.range.textSelection?.eq(model)
          ? nativeBackward.range
          : model;
      const range = selection.kind === 'range' ? selection.textSelection : selection;
      if (range?.kind !== 'text') return;
      const frame = quotes.size ? layout(ctx.editor.state.doc) : ctx.editor.state.doc;
      function pin(raw, index, end) {
        const path = flatPath(frame, raw);
        // An erased marked leaf can remain as an empty caret in the editor
        // until sync. Y.Text already coalesced its adjacent runs.
        const block = frame.child(path[0]);
        const fragments = leaves(ids[path[0]]).flatMap(runs);
        let k = path[1];
        if (fragments.length !== block.childCount) {
          for (let j = 0; j < k; j++) index += block.child(j).text.length;
          k = 0;
          while (k + 1 < fragments.length && index > fragments[k].value.length)
            index -= fragments[k++].value.length;
        }
        const { stream, offset, value } = fragments[k];
        // At a mark boundary stay on the selected side of the boundary.
        const assoc = index && (end || index === value.length) ? -1 : 0;
        return Y.createRelativePositionFromTypeIndex(texts.get(stream), offset + index, assoc);
      }
      const start = pin(range.path, range.from, false);
      transaction.meta.set(bookmark, {
        start,
        end: range.isCollapsed ? start : pin(range.endPath, range.to, true),
        backward: selection.backward,
        directed: selection.kind === 'range',
      });
    }
    function restore(saved, next) {
      if (!saved) return;
      const paths = quotes.size ? layout(next).paths : undefined;
      function find(pin) {
        const pos = Y.createAbsolutePositionFromRelativePosition(pin, doc);
        if (!pos) return;
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          if (!groups.has(id) && texts.get(parts.get(id)?.stream ?? id) !== pos.type) continue;
          const keys = leaves(id);
          if (!keys.some((key) => texts.get(parts.get(key)?.stream ?? key) === pos.type)) continue;
          const fragments = keys.flatMap(runs);
          let match;
          for (let k = 0; k < fragments.length; k++) {
            const { stream, offset, value } = fragments[k];
            if (texts.get(stream) !== pos.type || pos.index < offset || pos.index > offset + value.length)
              continue;
            match = { path: paths ? [...paths[i], k] : [i, k], block: i, index: pos.index - offset };
            if (pin.assoc < 0 || match.index < value.length) break;
          }
          if (match) return match;
        }
      }
      const a = find(saved.start),
        b = saved.start === saved.end ? a : find(saved.end);
      if (!a || !b) return;
      if (saved.directed) {
        const start = core.textPointToPosition(next, a.path, a.index);
        const end = core.textPointToPosition(next, b.path, b.index);
        return saved.backward
          ? new core.RangeSelection(next, end, start)
          : new core.RangeSelection(next, start, end);
      }
      const reversed =
        a.block > b.block ||
        (a.block === b.block &&
          (a.path.at(-1) > b.path.at(-1) || (a.path.at(-1) === b.path.at(-1) && a.index > b.index)));
      return reversed
        ? core.Selection.range(b.path, b.index, a.path, a.index)
        : core.Selection.range(a.path, a.index, b.path, b.index);
    }

    function read(transaction) {
      if (transaction?.origin === origin) return;
      ids = order();
      const styled = blocks.size > 0;
      const content = ids.map((id) => {
        const stream = texts.get(id);
        if (!groups.has(id) && !parts.has(id) && stream?._hasFormatting === false && stream.length) {
          return projectBlock(id, [{ type: 'text', text: stream.toString() }], styled);
        }
        return projectBlock(
          id,
          leaves(id)
            .flatMap(runs)
            .map(({ value, attrs }) => ({ type: 'text', text: value, marks: decode(attrs) })),
          styled
        );
      });
      // Independent deletions can leave no visible block. Give every peer
      // a local caret without creating a shared paragraph on each read.
      if (!content.length) content.push({ type: 'paragraph', content: [{ type: 'text', text: '' }] });
      const next = ctx.editor.state.schema.nodeFromJSON({ type: 'doc', content: wrap(content) });
      const selection = restore(transaction?.meta.get(bookmark), next);
      const changed = !next.eq(ctx.editor.state.doc) || (selection && !selection.eq(ctx.editor.state.selection));
      if (changed) nativeBackward = undefined;
      if (changed && !ctx.applyRemoteDocument(next, { selection })) throw Error('Projection rejected');
    }

    return {
      connect(context) {
        ctx = context;
        if (!initial.length) {
          const root = ctx.editor.state.doc;
          const frame = root.content.some((n) => n.type.name === 'blockquote') ? layout(root) : root;
          const blocks = frame.content;
          if (doc.store.clients.size || !blocks.every(supported))
            throw Error('Expected a fresh synthetic document');
          ids = blocks.map((_, i) => i.toString(36));
          doc.transact(() => {
            initial.push(ids);
            if (frame.starts) setWrappers(frame, 0, root.childCount);
            blocks.forEach((node, i) => seed(ids[i], node));
          });
        } else read();
        // Insertion is one atomic update. Undo hides its new paragraphs while
        // retaining their streams and anchors for remote edits and redo.
        history = new Y.UndoManager([texts, moves, shown, removed, empty, blocks, quotes], {
          trackedOrigins: new Set([origin]),
          captureTimeout: 0,
          deleteFilter: (item) =>
            !(item.parent === texts && item.parentSub?.startsWith('~')) &&
            (!undoingInsertion || item.parent === shown),
        });
        history.on('stack-item-added', ({ stackItem, changedParentTypes }) => {
          if (changedParentTypes.has(shown)) stackItem.meta.set(shown, true);
        });
        doc.on('beforeTransaction', capture);
        doc.on('afterTransaction', read);
        ctx.setStatus('connected');
      },
      onLocalSelection(document, range) {
        // The editor may store ordered endpoints while the view retains direction.
        nativeBackward = range.backward ? { document, range } : undefined;
      },
      onLocalUpdate({ before, document, transaction }) {
        const [step, tail] = transaction.steps;
        // StarterKit appends an editable paragraph after a final quote.
        // Keep its stream alive when the author undoes the wrapper or move.
        if (
          transaction.steps.length === 2 &&
          transaction.getMeta('fountain$trailingEditableBlock') &&
          tail instanceof core.ReplaceStep &&
          tail.from === tail.to &&
          tail.from === document.childCount - 1 &&
          tail.content.length === 1 &&
          tail.content[0].type.name === 'paragraph' &&
          !tail.content[0].textContent &&
          supported(tail.content[0])
        ) {
          const authored = step.apply(before);
          if (authored.childCount !== tail.from) throw Error('Unexpected repair location');
          const extra = '~' + crypto.randomUUID();
          doc.transact(() => {
            this.onLocalUpdate({
              before,
              document: authored,
              transaction: { steps: [step], selection: transaction.selection },
            });
            initial.push([extra]);
            seed(extra, tail.content[0]);
            moves.push([[extra, null]]);
            ids.push(extra);
          }, origin);
          return;
        }
        const oldRoot = before,
          newRoot = document;
        if (transaction.steps.length === 1 && step.parentPath?.length === 0 && Array.isArray(step.before)) {
          const old = layout(before),
            next = layout(document);
          if (old.childCount !== next.childCount || old.content.some((n, i) => n !== next.child(i)))
            throw Error('Expected wrapper-only change');
          doc.transact(() => setWrappers(next, step.from, step.from + step.content.length), origin);
          return;
        }
        if (quotes.size) {
          before = layout(before);
          document = layout(document);
        }
        if (ids.length && step instanceof core.ReplaceTextRangeStep) {
          replaceRanges(transaction.steps, before, document);
          return;
        }
        if (
          ids.length &&
          transaction.steps.length &&
          transaction.steps.every(
            (s) =>
              s.path &&
              flatPath(before, s.path).length === 1 &&
              (s instanceof core.SetNodeAttrsStep || s.node === document.child(flatPath(before, s.path)[0]))
          )
        ) {
          const indices = new Set(transaction.steps.map((s) => flatPath(before, s.path)[0]));
          if (before.childCount !== document.childCount) throw Error('Unexpected block count');
          for (const i of indices) {
            const a = before.child(i),
              b = document.child(i);
            if (!supported(b) || a.childCount !== b.childCount || a.content.some((leaf, k) => leaf !== b.child(k)))
              throw Error('Unsupported block conversion');
          }
          doc.transact(() => {
            for (const i of indices) writeBlock(ids[i], document.child(i), before.child(i));
          }, origin);
          return;
        }
        if (transaction.steps.length !== 1) throw Error('Expected one operation');
        if (
          step instanceof core.AddMarkStep ||
          step instanceof core.RemoveMarkStep ||
          step instanceof core.AddMarkRangeStep ||
          step instanceof core.RemoveMarkRangeStep
        ) {
          format(step, before);
          return;
        }
        if (
          ids.length &&
          step instanceof core.ReplaceNodeStep &&
          flatPath(before, step.path).length === 2 &&
          Number.isInteger(step.offset)
        ) {
          const { stream, offset } = point(flatPath(before, step.path));
          const inserted = step.content[step.offset ? 1 : 0];
          if (!inserted?.isText || inserted.text.length !== step.length) throw Error('Unsupported insertion');
          doc.transact(
            () =>
              texts.get(stream).insert(offset + step.offset, inserted.text, {
                ...attributes(inserted),
                run: crypto.randomUUID(),
              }),
            origin
          );
          scan(stream);
          return;
        }
        const split = step.getRetainedSplit?.();
        const joinPath = step.getRetainedJoin?.();
        const join = joinPath && flatPath(before, joinPath);
        if (split && ids.length) {
          const { stream, offset, id = stream } = point(flatPath(before, split.textPath));
          const index = flatPath(before, split.textPath)[0];
          const left = document.child(index),
            right = document.child(index + 1);
          if (!supported(left) || !supported(right)) throw Error('Unsupported split');
          const boundary = '#' + crypto.randomUUID();
          doc.transact(() => {
            texts.get(stream).insertEmbed(offset + split.offset, { boundary });
            moves.push([[boundary, id, 'split', stream]]);
            writeBlock(ids[index], left, before.child(index));
            writeBlock(boundary, right);
            const owner = quotes.get(ids[index]);
            if (owner) quotes.set(boundary, owner);
            if (!left.textContent) rememberEmpty(id, left.child(0));
            if (!right.textContent) rememberEmpty(boundary, right.child(0));
          }, origin);
          ids = order();
          return;
        }
        if (join) {
          const left = group(ids[join[0]]).at(-1),
            right = ids[join[0] + 1];
          const joined = document.child(join[0]);
          if (!supported(joined)) throw Error('Unsupported joined block');
          doc.transact(() => {
            moves.push([[left, right, 'join']]);
            writeBlock(ids[join[0]], joined, before.child(join[0]));
          }, origin);
          ids = order();
          return;
        }
        if (ids.length && step instanceof core.ReplaceTextStep) {
          const { stream, offset, attrs, id } = point(flatPath(before, step.path));
          const text = texts.get(stream);
          doc.transact(() => {
            if (step.to > step.from) text.delete(offset + step.from, step.to - step.from);
            if (step.text) text.insert(offset + step.from, step.text, { ...attrs });
            const block = document.child(flatPath(before, step.path)[0]);
            if (!block.textContent) rememberEmpty(id, block.child(0));
          }, origin);
          if (parts.has(stream)) scan(stream);
          return;
        }
        if (!ids.length || (step instanceof core.ReplaceStep && step.from === step.to && step.content.length)) {
          const blocks = ids.length ? step.content : document.content;
          const index = ids.length ? before.starts?.[step.from] ?? step.from : 0;
          if (!blocks.every(supported)) throw Error('Expected text paragraphs');
          const added = blocks.map(() => '+' + crypto.randomUUID());
          const anchor = ids[index] ?? null;
          ids.splice(index, 0, ...added);
          doc.transact(() => {
            initial.push(added);
            added.forEach((id, i) => {
              seed(id, blocks[i]);
              shown.set(id, true);
            });
            // Even an append must follow prior moves to the end during replay.
            moves.push(added.map((id) => [id, anchor]));
          }, origin);
          return;
        }
        if (step instanceof core.ReplaceStep && !step.content.length && step.to > step.from) {
          // Each deletion has its own entry. Undoing one cannot cancel a peer's deletion.
          const start = before.starts?.[step.from] ?? step.from,
            end = before.starts?.[step.to] ?? step.to;
          const hidden = ids.splice(start, end - start).flatMap(group);
          doc.transact(() => removed.push(hidden), origin);
          return;
        }
        const to = transaction.selection.path[0];
        const from = oldRoot.content.indexOf(newRoot.child(to));
        if (from < 0 || from === to) throw Error('Expected a move');
        const expected = [...oldRoot.content];
        expected.splice(to, 0, ...expected.splice(from, 1));
        if (expected.length !== newRoot.childCount || expected.some((node, i) => node !== newRoot.child(i)))
          throw Error('Unsupported structure');
        const start = before.starts?.[from] ?? from,
          dest = document.starts?.[to] ?? to;
        const moved = ids.splice(start, before.starts ? before.starts[from + 1] - start : 1);
        const anchor = ids[dest] ?? null;
        ids.splice(dest, 0, ...moved);
        doc.transact(() => moves.push(moved.flatMap(group).map((key) => [key, anchor])), origin);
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
        doc.off('beforeTransaction', capture);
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
