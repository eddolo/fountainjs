// Yjs follows Item.redone locally. Peers receive fresh items instead, with
// the old item as rightOrigin. Never infer restored marks from visible text.
export function trackFormatHistory(Y, manager) {
  const history = new WeakMap();
  function remember({ stackItem, type }) {
    history.delete(stackItem);
    if (type !== 'undo' || stackItem.deletions.clients.size) return;
    const fields = [];
    let stream, unique = false;
    for (const [client, ranges] of stackItem.insertions.clients) {
      for (const { clock, len } of ranges) {
        if (fields.length + len > 64) return;
        for (let n = clock; n < clock + len; n++) {
          const item = Y.getItem(manager.doc.store, Y.createID(client, n));
          const content = item.content;
          if (!(content instanceof Y.ContentFormat) || item.deleted || !(item.parent instanceof Y.Text)
              || (stream && stream !== item.parent)) return;
          stream = item.parent;
          if ((content.key === 'fountain_leaf' || content.key === 'run') && typeof content.value === 'string') unique = true;
          fields.push({ id: item.id, key: content.key, value: content.value });
        }
      }
    }
    if (unique) history.set(stackItem, { stream, fields });
  }
  manager.on('stack-item-added', remember);
  manager.on('stack-item-updated', remember);

  return () => {
    const store = manager.doc.store;
    let budget = 8192;
    // A single Yjs undo can pop several entries. Look through insertions
    // that are entirely gone, stopping before any potentially live edit.
    let index = manager.undoStack.length - 1;
    for (; index >= 0; index--) {
      const candidate = manager.undoStack[index];
      if (history.has(candidate)) break;
      if (--budget < 0 || candidate.deletions.clients.size) return;
      for (const [client, ranges] of candidate.insertions.clients) {
        for (const { clock, len } of ranges) {
          for (let n = clock; n < clock + len;) {
            if (--budget < 0) return;
            const item = Y.getItem(store, Y.createID(client, n));
            if (!item.deleted || item.redone) return;
            n = item.id.clock + item.length;
          }
        }
      }
    }
    if (index < 0) return;
    const entry = manager.undoStack[index];
    const { stream, fields } = history.get(entry);
    if (!fields.some(({ id }) => Y.getItem(store, id).deleted)) return;
    const originals = new Map(fields.map(field => [field.id.client + ':' + field.id.clock, field]));
    const found = new Map();
    for (let item = stream._start; item; item = item.right) {
      if (--budget < 0) return;
      if (item.deleted || !(item.content instanceof Y.ContentFormat)) continue;
      let link = item;
      while (link) {
        const field = originals.get(link.id.client + ':' + link.id.clock);
        if (field) {
          if (found.has(field) || item.content.key !== field.key || item.content.value !== field.value) return;
          found.set(field, item.id);
          break;
        }
        if (!link.rightOrigin) break;
        if (--budget < 0) return;
        const next = Y.getItem(store, link.rightOrigin);
        if (!next.deleted || next.parent !== stream || !Y.compareIDs(next.id, link.rightOrigin)) break;
        link = next;
      }
    }
    if (found.size !== fields.length) return;
    // Scope the native undo to just the witnessed format records. Leave the
    // document, peer history, selection bookmarks and all character IDs alone.
    const updates = Y.createDeleteSet();
    for (const { client, clock } of found.values()) {
      if (!updates.clients.has(client)) updates.clients.set(client, []);
      updates.clients.get(client).push({ clock, len: 1 });
    }
    for (const ranges of updates.clients.values()) ranges.sort((a, b) => a.clock - b.clock);
    entry.insertions = updates;
  };
}
