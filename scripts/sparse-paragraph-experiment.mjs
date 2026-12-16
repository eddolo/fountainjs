// Private synthetic experiment. Single seed with paragraphs, headings,
// quotes, lists, block images and tables. Never attach to an application room.
import { trackFormatHistory } from '../src/yjs/format-history.mjs';
export const sparseSource = () => '(' + sparseExperiment.toString() + ')(core,Y,' + trackFormatHistory.toString() + ')';
export function sparseExperiment(core, Y, trackHistory = trackFormatHistory) {
  function adapter(doc, expectedIdentity, { awareness, user, awarenessField = 'fountain', presenceThrottleMs = 32 }) {
    if (!Number.isFinite(presenceThrottleMs) || presenceThrottleMs < 0 || presenceThrottleMs > 1000 ||
        typeof awarenessField !== 'string' || !/^[\w.-]{1,100}$/.test(awarenessField))
      throw new TypeError('Invalid presence timing or awareness field');
    const foreignRoots = () =>
      [...doc.share.keys()].some(
        (key) =>
          !/^experiment:cross:[a-f0-9-]{36}:[a-f0-9-]{36}$/.test(key) &&
          ![
            'experiment:gate',
            'experiment:order',
            'experiment:text',
            'experiment:moves',
            'experiment:shown',
            'experiment:removed',
            'experiment:empty',
            'experiment:blocks',
            'experiment:layouts',
            'experiment:containers',
            'experiment:root-fields',
          ].includes(key)
      );
    if (foreignRoots()) throw Error('Expected an isolated experimental room');
    // Independent seeds have overlapping short IDs. A map entry would
    // silently pick a winner, so retain every competing identity in a list.
    const gate = doc.getArray('experiment:gate');
    let identity, failure, disconnectedDraft;
    function assertRoom() {
      const token = gate.get(0);
      if (failure) throw failure;
      if (gate.length !== 1 || typeof token !== 'string' ||
          !/^compact-v[123]:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(token) ||
          (expectedIdentity !== undefined && expectedIdentity !== token) ||
          (identity && identity !== token) || foreignRoots())
        throw Error('Invalid or conflicting compact room identity. Preserve the draft and replace the session.');
      identity = token;
    }
    function stop(error) {
      failure = error instanceof Error ? error : new Error(String(error));
      detachPresence();
      ctx?.setPresences([]);
      ctx?.setStatus('error', { message: failure.message, recoverable: false });
    }
    function writable() {
      if (!ctx || failure) return false;
      try {
        assertRoom();
        return true;
      } catch (error) {
        stop(error);
        return false;
      }
    }
    const initial = doc.getArray('experiment:order');
    const texts = doc.getMap('experiment:text');
    const moves = doc.getArray('experiment:moves');
    const shown = doc.getMap('experiment:shown');
    const removed = doc.getArray('experiment:removed');
    const empty = doc.getMap('experiment:empty');
    const blocks = doc.getMap('experiment:blocks');
    const layouts = doc.getMap('experiment:layouts');
    const containers = doc.getMap('experiment:containers');
    // Keep the original seed intact. A separate shared root makes older
    // experimental readers reject edited snapshots instead of showing stale fields.
    const rootFields = doc.getMap('experiment:root-fields');
    function validateRootValue(value) {
      if (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)) return;
      if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
      if (Array.isArray(value) && Object.keys(value).length === value.length) return value.forEach(validateRootValue);
      if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)))
        return Object.values(value).forEach(validateRootValue);
      throw Error('Root fields require portable JSON values');
    }
    function rootAttributes() {
      const seed = blocks.get('/root');
      const base = seed === undefined ? {} : JSON.parse(seed);
      if (!base || typeof base !== 'object' || Array.isArray(base)) throw Error('Invalid root metadata');
      if (!rootFields.size) return base;
      const attrs = Object.assign(Object.create(null), base);
      for (const key of [...rootFields.keys()].sort()) {
        const name = JSON.parse(key), value = rootFields.get(key);
        if (typeof name !== 'string' || JSON.stringify(name) !== key) throw Error('Invalid root field key');
        if (value === null) delete attrs[name];
        else {
          if (typeof value !== 'string') throw Error('Invalid root field');
          attrs[name] = JSON.parse(value);
          validateRootValue(attrs[name]);
        }
      }
      return attrs;
    }
    function rootChanges(before, after) {
      validateRootValue(after.attrs);
      const changes = [];
      for (const name of new Set([...Object.keys(before.attrs), ...Object.keys(after.attrs)])) {
        const previous = Object.hasOwn(before.attrs, name) ? JSON.stringify(before.attrs[name]) : null;
        const next = Object.hasOwn(after.attrs, name) ? JSON.stringify(after.attrs[name]) : null;
        if (previous !== next) changes.push([JSON.stringify(name), next]);
      }
      return changes;
    }
    // Independently created axes have no pre-existing cell at their crossing.
    // Use a named Y.Text so simultaneous first edits merge instead of racing
    // to assign two different nested Y.Text instances to the same map key.
    const crossings = new Map(),
      crossStreams = new Map();
    const streamOf = (id) => texts.get(id) ?? crossStreams.get(id);
    const chainOf = (id) => containers.get(id) ?? crossings.get(id);
    // Keep the fast, flat stream order. A nested block carries its chain
    // of wrappers. Adjacent blocks share only their common ancestor prefix.
    const containerTypes = new Set([
      'blockquote',
      'direction_scope',
      'table',
      'table_row',
      'table_header',
      'table_cell',
      'bullet_list',
      'ordered_list',
      'task_list',
      'list_item',
      'task_item',
    ]);
    function layout(root) {
      const starts = [],
        paths = [],
        content = [],
        chains = [],
        offsets = new Map();
      function visit(node, path, parents) {
        offsets.set(path.join('.'), content.length);
        if (!containerTypes.has(node.type.name)) {
          paths.push(path);
          content.push(node);
          chains.push(parents);
          return;
        }
        if (
          !node.childCount ||
          node.marks.length ||
          Object.entries(node.attrs).some(
            ([key, v]) =>
              v !== null &&
              typeof v === 'object' &&
              !(key === 'colwidth' && Array.isArray(v) && v.every(Number.isFinite))
          )
        )
          throw Error('Unsupported container');
        const descriptor = { type: node.type.name, attrs: { ...node.attrs }, first: content.length };
        if (node.type.name === 'table') descriptor.columns = [];
        if (parents.at(-1)?.type === 'table_row') {
          const table = parents.at(-2),
            col = path.at(-1);
          descriptor.axis = table.columns[col] ??= {};
        }
        const chain = [...parents, descriptor];
        node.content.forEach((child, j) => {
          // A row entirely covered by rowspans has no text stream.
          if (node.type.name === 'table' && child.type.name === 'table_row' && !child.childCount) {
            if (Object.keys(child.attrs).length || child.marks.length) throw Error('Unsupported empty row');
            (descriptor.gaps ??= []).push(j);
          } else visit(child, [...path, j], chain);
        });
      }
      root.content.forEach((node, i) => {
        starts.push(content.length);
        visit(node, [i], []);
      });
      starts.push(content.length);
      return { starts, paths, content, chains, offsets, childCount: content.length, child: (i) => content[i] };
    }
    function flatPath(frame, path) {
      if (!frame.starts) return path;
      const exact = frame.offsets.get(path.join('.'));
      if (exact !== undefined) return [exact];
      const parent = frame.offsets.get(path.slice(0, -1).join('.'));
      if (parent === undefined && path.length >= 3) {
        const block = frame.offsets.get(path.slice(0, -2).join('.'));
        if (block !== undefined && frame.child(block).content[path.at(-2)]?.type.name === 'inline_direction')
          return [block, ...path.slice(-2)];
      }
      if (parent === undefined) throw Error('Missing nested block');
      return [parent, path.at(-1)];
    }
    function wrap(content) {
      if (!containers.size) return content;
      const result = [],
        stack = [],
        gaps = [];
      content.forEach((node, i) => {
        const chain = chainOf(ids[i]) ?? [];
        let depth = 0;
        while (depth < chain.length && stack[depth]?.id === chain[depth].id) depth++;
        stack.length = depth;
        let target = stack.at(-1)?.content ?? result;
        for (const { type, id, attrs, gaps: missing } of chain.slice(depth)) {
          const children = [];
          const values = { ...attrs };
          if (type === 'task_item') values.checked = blocks.get(id + '/checked') ?? false;
          if (type === 'direction_scope' && blocks.has(id + '/direction')) {
            const { dir, directionGroup } = blocks.get(id + '/direction');
            values.dir = dir;
            if (directionGroup === undefined) delete values.directionGroup;
            else values.directionGroup = directionGroup;
          }
          target.push({ type, attrs: values, content: children });
          if (missing) gaps.push([children, missing]);
          stack.push({ id, content: children });
          target = children;
        }
        target.push(node);
      });
      for (const [rows, indices] of gaps)
        for (const j of indices) rows.splice(j, 0, { type: 'table_row', content: [] });
      return result;
    }
    function writeChain(frame, i, id, known = new Map()) {
      const chain = frame.chains[i].map((descriptor) => {
        if (known.has(descriptor)) return known.get(descriptor);
        const { type, first } = descriptor;
        const attrs = { ...descriptor.attrs };
        // A task's checked register follows its first paragraph through
        // indentation. Moving a task must not overwrite a peer's check.
        let key = crypto.randomUUID();
        if (type === 'task_item') {
          const prior = ids[i] === id && chainOf(ids[first])?.findLast((entry) => entry.type === type);
          if (prior && i === first && prior.primary === ids[first]) key = prior.id;
          else if (attrs.checked) blocks.set(key + '/checked', attrs.checked);
          delete attrs.checked;
        }
        const entry = { id: key, type, attrs, primary: first === i ? id : ids[first] };
        if (descriptor.axis) entry.column = descriptor.axis.id ??= crypto.randomUUID();
        if (descriptor.gaps) entry.gaps = descriptor.gaps;
        known.set(descriptor, entry);
        return entry;
      });
      const previous = chainOf(id);
      if (previous && previous.length === chain.length && chain.every((entry, k) => entry.id === previous[k].id))
        return;
      if (chain.length) containers.set(id, chain);
      else if (containers.has(id)) containers.delete(id);
    }
    function setWrappers(frame, from, to) {
      const known = new Map();
      for (let i = frame.starts[from]; i < frame.starts[to]; i++) writeChain(frame, i, ids[i], known);
    }
    // Table commands rebuild rows and cells but reuse the paragraphs they
    // contain. Use those exact references to carry the streams into the new
    // grid. Identical empty cells must never match by text or coordinates.
    function changeTable(before, after, index, insert, drop) {
      const prior = layout(before),
        next = layout(after);
      const start = prior.starts[index],
        end = insert ? start : prior.starts[index + 1];
      const limit = drop ? start : next.starts[index + 1];
      const byNode = new Map();
      for (let i = start; i < end; i++) {
        const node = prior.child(i);
        if (byNode.has(node)) throw Error('Ambiguous reused cell paragraph');
        byNode.set(node, ids[i]);
      }
      const added = new Map(),
        sequence = [];
      for (let i = start; i < limit; i++) {
        const node = next.child(i);
        let id = byNode.get(node);
        if (id) byNode.delete(node);
        else {
          if (!supported(node)) throw Error('Unsupported table content');
          id = '+' + crypto.randomUUID();
          added.set(id, node);
        }
        sequence.push(id);
      }
      if (added.size && byNode.size) throw Error('Ambiguous replacement of table content');
      const hidden = [...byNode.values()].flatMap(group);
      const anchor = ids[end] ?? null;
      const retained = ids.slice(start, end).filter((id, i) => !byNode.has(prior.child(start + i)));
      const kept = sequence.filter((id) => !added.has(id));
      const reordered = kept.some((id, i) => id !== retained[i]);
      if (reordered && added.size) throw Error('Unsupported simultaneous insertion and reorder');
      const placements = [];
      if (reordered) {
        for (const id of sequence) for (const member of group(id)) placements.push([member, anchor]);
      } else {
        let following = anchor;
        for (let i = sequence.length - 1; i >= 0; i--) {
          const id = sequence[i];
          if (added.has(id)) placements.push([id, following]);
          // Derived intersections have no position in the physical log.
          if (!crossStreams.has(id)) following = id;
        }
      }
      // A new cell must inherit the existing table and row even when it
      // becomes their first child. Otherwise concurrent column additions
      // project as separate tables. Claim each old container at most once.
      const known = new Map(),
        claimed = new Set();
      sequence.forEach((id, i) => {
        const priorChain = chainOf(id);
        if (!priorChain) return;
        next.chains[start + i].forEach((descriptor, k) => {
          const entry = priorChain[k];
          if (descriptor.axis && entry?.column) descriptor.axis.id ??= entry.column;
          if (
            !entry ||
            known.has(descriptor) ||
            claimed.has(entry.id) ||
            !['table', 'table_row', 'table_cell', 'table_header'].includes(descriptor.type) ||
            descriptor.type !== entry.type ||
            JSON.stringify(descriptor.attrs) !== JSON.stringify(entry.attrs) ||
            JSON.stringify(descriptor.gaps) !== JSON.stringify(entry.gaps)
          )
            return;
          known.set(descriptor, entry);
          claimed.add(entry.id);
        });
      });
      ids.splice(start, end - start, ...sequence);
      doc.transact(() => {
        if (added.size) initial.push([...added.keys()]);
        for (const [id, node] of added) {
          seed(id, node);
          shown.set(id, true);
        }
        if (placements.length) moves.push(placements);
        if (hidden.length) removed.push(hidden);
        for (let i = start; i < limit; i++) writeChain(next, i, ids[i], known);
      }, origin);
    }
    // Level carries heading identity, and alignment and explicit-left are a
    // single choice. Concurrent edits to different properties must commute.
    const image = (node) => node.type.name === 'image_super';
    const code = (node) => node?.type.name === 'code_block';
    const divider = (node) => node.type.name === 'horizontal_rule' || node.type.name === 'page_break';
    const equation = (node) => node?.type.name === 'math_block';
    const inlineMath = (node) => node?.type.name === 'inline_math';
    const nonText = (node) => image(node) || divider(node) || equation(node);
    // Keep TeX, its semantic expression and spoken description in one
    // register. A concurrent formula must never inherit another's label.
    function mathParts(node) {
      const { latex, expression, ariaLabel, ...attrs } = node.attrs;
      return [JSON.stringify({ latex, expression, ariaLabel }), JSON.stringify({ ...node.toJSON(), attrs })];
    }
    function writeMath(key, next, old) {
      const prior = old ? mathParts(old) : [];
      mathParts(next).forEach((value, i) => {
        if (value !== prior[i]) blocks.set(key + '/' + i, value);
      });
    }
    function readMath(key, base) {
      const source = blocks.get(key + '/0'), metadata = blocks.get(key + '/1');
      if (!metadata && !source) return base;
      const node = metadata ? JSON.parse(metadata) : base;
      if (source) {
        delete node.attrs.expression;
        Object.assign(node.attrs, JSON.parse(source));
      } else {
        const { latex, expression, ariaLabel } = base.attrs;
        Object.assign(node.attrs, { latex, expression, ariaLabel });
      }
      return node;
    }
    // Keep dependent fields in a single register so two valid paragraph
    // settings cannot merge into an invalid line height or indent.
    const layoutGroups = [
      ['unit'], ['lineHeight', 'lineHeightUnit', 'lineHeightRule'],
      ['firstLineIndent', 'hangingIndent'],
      ['indentStart'], ['indentEnd'], ['keepWithNext'], ['keepLinesTogether'], ['pageBreakBefore'],
      ['fontFamily'], ['fontSize'], ['background'], ['borders'],
    ];
    // Old rooms keep their original composite spacing register. New
    // rooms let peers change opposite edges without replacing each other.
    const legacyGroups = [...layoutGroups, ['spacingBefore', 'spacingAfter', 'innerSpacing', 'spacingGroup', 'contextualSpacing']];
    const edgeGroups = [...layoutGroups, ['spacingGroup', 'contextualSpacing']];
    const edges = [['spacingBefore', 'before'], ['spacingAfter', 'after']];
    const inside = (layout, edge) => layout?.innerSpacing === edge || layout?.innerSpacing === 'both';
    // V3 keeps a seed value and one replaceable vote per editing Y.Doc.
    // Undo of a losing edit still targets that author's own Y.Map entry.
    // Read the map once per layout change, never once per paragraph.
    let winners;
    function layoutWinners() {
      if (winners) return winners;
      const index = new Map();
      layouts.forEach((record, name) => {
        const split = name.indexOf('\0');
        if (split < 0) return;
        const key = name.slice(0, split), author = Number(name.slice(split + 1));
        if (!Number.isSafeInteger(author) || author < 0 || String(author) !== name.slice(split + 1) ||
            !Array.isArray(record) || record.length !== 2 || !Number.isSafeInteger(record[0]) || record[0] <= 0 ||
            !(record[1] === null || typeof record[1] === 'string')) throw Error('Invalid paragraph layout edit');
        const [clock, value] = record, previous = index.get(key);
        if (!previous || clock > previous.clock || (clock === previous.clock && author > previous.author))
          index.set(key, { clock, author, value });
      });
      return winners = index;
    }
    function layoutValue(key) {
      const edit = identity.startsWith('compact-v3:') && layoutWinners().get(key);
      return edit ? edit.value ?? undefined : layouts.get(key);
    }
    function writeLayout(id, next, prior, seed) {
      function put(key, value) {
        if (seed || !identity.startsWith('compact-v3:')) {
          if (value === undefined) layouts.delete(key);
          else layouts.set(key, value);
          return;
        }
        const index = layoutWinners(), clock = (index.get(key)?.clock ?? 0) + 1;
        if (!Number.isSafeInteger(clock)) throw Error('Paragraph layout edit clock exhausted');
        const author = doc.clientID;
        layouts.set(key + '\0' + author, [clock, value ?? null]);
        index.set(key, { clock, author, value });
      }
      const legacy = identity.startsWith('compact-v1:');
      if (!legacy) for (const [name, edge] of edges) {
        const key = id + '/' + name;
        const value = next?.[name];
        if (value === undefined) {
          if (prior?.[name] !== undefined) put(key, undefined);
          continue;
        }
        // Grouped spacing takes precedence over inner spacing. On leaving
        // a group, clear any hidden inner flag left by a concurrent edit.
        const inner = inside(next, edge);
        if (value === prior?.[name] && (next.spacingGroup !== undefined ||
            prior?.spacingGroup === undefined && inner === inside(prior, edge))) continue;
        const encoded = JSON.stringify([value, inner]);
        // Removing grouping alone must not compete with a peer's new length.
        if (layoutValue(key) !== encoded) put(key, encoded);
      }
      for (const keys of legacy ? legacyGroups : edgeGroups) {
        const encode = layout => JSON.stringify(keys.map(key => layout?.[key]));
        const value = encode(next);
        if (value === encode(prior)) continue;
        const key = id + '/' + keys[0];
        put(key, keys.every(name => next?.[name] === undefined) ? undefined : value);
      }
    }
    function readLayout(id) {
      let layout;
      const legacy = identity.startsWith('compact-v1:');
      for (const keys of legacy ? legacyGroups : edgeGroups) {
        const raw = layoutValue(id + '/' + keys[0]);
        if (raw === undefined) continue;
        const values = JSON.parse(raw);
        if (!Array.isArray(values) || values.length !== keys.length) throw Error('Invalid paragraph layout');
        // A concurrent field edit can survive another author's layout reset.
        layout ??= { unit: 'pt' };
        keys.forEach((key, i) => {
          if (values[i] !== null) layout[key] = values[i];
        });
      }
      if (!legacy) for (const [name, edge] of edges) {
        const raw = layoutValue(id + '/' + name);
        if (raw === undefined) continue;
        const pair = JSON.parse(raw);
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'number' || typeof pair[1] !== 'boolean')
          throw Error('Invalid paragraph edge spacing');
        layout ??= { unit: 'pt' };
        layout[name] = pair[0];
        if (pair[1] && layout.spacingGroup === undefined) layout.innerSpacing = layout.innerSpacing ? 'both' : edge;
      }
      return layout;
    }
    function writeBlock(id, block, prior) {
      if (equation(block)) {
        writeMath(id + '/math', block, prior);
        return;
      }
      if (divider(block)) {
        blocks.set(id + (block.type.name === 'page_break' ? '/page' : '/divider'), JSON.stringify(block.attrs));
        return;
      }
      if (image(block) || code(block)) {
        // Source stays in Y.Text. A language change, line-number toggle
        // and peer typing must be independent operations.
        const key = id + (code(block) ? '/code' : '/image');
        if (prior?.type !== block.type) prior = undefined;
        const fields = prior ? blocks.get(key) : new Y.Map();
        if (!prior) {
          blocks.set(key, fields);
          if (block.childCount) blocks.set(key + '/rich', true);
        }
        for (const name of Object.keys(prior?.attrs ?? {}))
          if (!Object.hasOwn(block.attrs, name)) fields.delete(name);
        for (const [name, value] of Object.entries(block.attrs)) {
          const encoded = JSON.stringify(value);
          if (!prior || JSON.stringify(prior.attrs[name]) !== encoded) fields.set(name, encoded);
        }
        return;
      }
      if (code(prior)) {
        blocks.delete(id + '/code');
        blocks.delete(id + '/code/rich');
      }
      const a = block.attrs,
        b = prior?.attrs ?? { align: 'left' };
      if (a.layout !== b.layout) writeLayout(id, a.layout, b.layout, !prior);
      if (a.nodeId !== b.nodeId) blocks.set(id + '/nodeId', a.nodeId ?? null);
      // Word's normal-weight heading and upright quote defaults are
      // independent of inline bold/italic marks and paragraph layout.
      if (a.emphasis !== b.emphasis) {
        if (a.emphasis === undefined) blocks.delete(id + '/emphasis');
        else blocks.set(id + '/emphasis', a.emphasis);
      }
      if (a.level !== b.level) blocks.set(id + '/level', a.level ?? null);
      // An explicit direction detaches a paragraph from automatic resolution.
      // Preserve the scalar encoding for paragraphs without a group.
      if (a.dir !== b.dir || a.directionGroup !== b.directionGroup)
        blocks.set(id + '/dir', a.directionGroup === undefined ? a.dir ?? null : [a.dir ?? null, a.directionGroup]);
      if (a.align !== b.align || a.alignExplicit !== b.alignExplicit) {
        blocks.set(id + '/align', [a.align, a.alignExplicit === true]);
      }
    }
    function projectBlock(id, content, styled, hasLayout) {
      if (!styled) return { type: 'paragraph', content };
      const source = blocks.get(id + '/code');
      const fields = source ?? blocks.get(id + '/image');
      if (fields)
        return {
          type: source ? 'code_block' : 'image_super',
          attrs: Object.fromEntries(Array.from(fields, ([key, value]) => [key, JSON.parse(value)])),
          ...((blocks.has(id + (source ? '/code/rich' : '/image/rich')) || content.some((leaf) => leaf.text)) && { content }),
        };
      if (blocks.has(id + '/math/0')) return readMath(id + '/math');
      const page = blocks.get(id + '/page');
      if (page) return { type: 'page_break', attrs: JSON.parse(page) };
      const rule = blocks.get(id + '/divider');
      if (rule) return { type: 'horizontal_rule', attrs: JSON.parse(rule) };
      const level = blocks.get(id + '/level'),
        dir = blocks.get(id + '/dir');
      const align = blocks.get(id + '/align');
      const attrs = {};
      const layout = hasLayout && readLayout(id);
      if (layout) attrs.layout = layout;
      const nodeId = blocks.get(id + '/nodeId');
      if (nodeId != null) attrs.nodeId = nodeId;
      const emphasis = blocks.get(id + '/emphasis');
      if (emphasis !== undefined) attrs.emphasis = emphasis;
      if (level != null) attrs.level = level;
      if (Array.isArray(dir)) {
        if (dir[0] != null) attrs.dir = dir[0];
        attrs.directionGroup = dir[1];
      } else if (dir != null) attrs.dir = dir;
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
    let undoingInsertion = false, fillTarget;
    const supported = (node) =>
      !node.marks.length &&
      (((divider(node) || equation(node)) && !node.childCount) || image(node) || code(node) ||
        ((node.type.name === 'paragraph' || node.type.name === 'heading') &&
          node.childCount > 0 &&
          Object.keys(node.attrs).every(
            (key) =>
              (key === 'nodeId' && typeof node.attrs.nodeId === 'string') ||
              ['align', 'alignExplicit', 'dir', 'directionGroup', 'layout'].includes(key) ||
              (key === 'emphasis' && node.attrs.emphasis === 'explicit') ||
              (key === 'level' && node.type.name === 'heading')
          ))) &&
      node.content.every(
        (leaf, index) =>
          inline(leaf) ||
          (leaf.isText &&
            !Object.keys(leaf.attrs).length &&
            (leaf.text ||
              node.childCount === 1 ||
              (index === node.childCount - 1 && inline(node.content[index - 1]))) &&
            new Set(leaf.marks.map((mark) => mark.type.name)).size === leaf.marks.length)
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
    const directional = leaf => leaf?.type.name === 'inline_direction';
    const inline = (leaf) => directional(leaf)
      ? leaf.childCount > 0 && leaf.content.every(child => child.isText && !Object.keys(child.attrs).length &&
          (child.text || leaf.childCount === 1) && new Set(child.marks.map(mark => mark.type.name)).size === child.marks.length)
      : (leaf?.type.name === 'inline_image' || leaf?.type.name === 'hard_break' || leaf?.type.name === 'html_anchor' || inlineMath(leaf)) && !leaf.childCount;
    // The outer embed owns one position. Its editable text has a separate
    // Y.Text so offsets inside the phrase cannot spill into surrounding prose.
    const directionKey = id => '/bdi/' + id;
    // Keep the original character IDs across Enter. A marker inside the
    // phrase projects a paragraph boundary without copying either half.
    function innerParts(text) {
      let offset = 0, part = { offset, runs: [] };
      const result = [part];
      for (const { insert, attributes: attrs = {} } of text.toDelta()) {
        if (typeof insert === 'string') {
          const run = { offset, value: insert, attrs };
          // Backspace between isolates leaves an editable, unisolated caret.
          // Keep its text in the same stream so undoing the split cannot
          // orphan a collaborator's characters.
          if (part.boundary && !part.runs.length && attrs.between === part.boundary) {
            (part.gap ??= []).push(run);
            part.offset += insert.length;
          } else part.runs.push(run);
          offset += insert.length;
        } else {
          // A distinct marker makes older trial readers reject the update
          // instead of displaying the outer gap as a new directional phrase.
          const boundary = insert?.gapBreak ?? insert?.boundary;
          if (typeof boundary !== 'string') throw Error('Invalid directional text');
          // A break in the plain text between phrases cuts the gap only.
          // Keep the right phrase's original key for direction and marks.
          if (insert.gapBreak && insert.between && insert.between === part.boundary && !part.runs.length) {
            part.gapOnly = true;
            part = { offset: ++offset, id: boundary, boundary: part.boundary, dir: part.dir, runs: [], afterGap: true };
          } else part = { offset: ++offset, id: boundary, boundary, dir: insert.dir, runs: [] };
          result.push(part);
        }
      }
      return result;
    }
    function innerRuns(text, key, boundary) {
      const part = innerParts(text).find(item => !item.gapOnly && item.boundary === boundary);
      if (!part) throw Error('Missing directional fragment');
      return part.runs.length ? part.runs : [{ offset: part.offset, value: '', attrs: empty.get(boundary ?? key) ?? {} }];
    }
    // Embed identity keeps field edits independent of the surrounding text.
    // An empty final text leaf is a caret, not a character in the stream.
    function insertFigure(text, at, node, tail) {
      const id = crypto.randomUUID();
      const source = node.toJSON();
      if (directional(node)) {
        const inner = new Y.Text();
        blocks.set(directionKey(id), inner);
        insertContent(inner, node, 0);
        if (!inner.length) rememberEmpty(directionKey(id), node.child(0));
        delete source.content;
      }
      text.insertEmbed(
        at,
        { inline: id, source: JSON.stringify(source), ...(tail && { caret: attributes(tail) }) },
        { run: id }
      );
    }
    // The first fragment retains the original embed ID. Each later
    // fragment owns its attributes independently, even after reordering.
    const inlineField = (figure, name) => '/inline/' + (figure.fragment ?? figure.inline) + '/' + name;
    function projectRun({ value, attrs, figure }) {
      if (!figure) return { type: 'text', text: value, marks: decode(attrs) };
      const node = JSON.parse(figure.source);
      if (node.type === 'hard_break') return node;
      if (node.type === 'inline_math') return readMath('/inline/' + figure.inline, node);
      if (node.type === 'inline_direction') {
        const inner = blocks.get(directionKey(figure.inline));
        if (!(inner instanceof Y.Text)) throw Error('Missing directional text');
        if (figure.dir !== undefined) node.attrs.dir = figure.dir;
        node.content = innerRuns(inner, directionKey(figure.inline), figure.fragment).map(projectRun);
      } else if (node.type !== 'inline_image' && node.type !== 'html_anchor') throw Error('Invalid inline embed');
      for (const name of Object.keys(node.attrs)) {
        const field = blocks.get(inlineField(figure, name));
        if (field !== undefined) node.attrs[name] = JSON.parse(field);
      }
      return node;
    }
    function innerHasSplit(figure) {
      const text = blocks.get(directionKey(figure.inline));
      return text && innerParts(text).length > 1;
    }
    function changeInline(step, path, before, after) {
      const [i, k] = path;
      const old = before.child(i).child(k);
      const { stream, offset, figure } = point(path);
      const target = streamOf(stream);
      if (!figure) throw Error('Missing inline image');
      if (step instanceof core.SetNodeAttrsStep) {
        const next = after.child(i).child(k);
        if (
          !inline(next) ||
          Object.keys(next.attrs).length !== Object.keys(old.attrs).length ||
          Object.keys(next.attrs).some((name) => !Object.hasOwn(old.attrs, name))
        )
          throw Error('Unsupported image fields');
        doc.transact(() => {
          for (const [name, field] of Object.entries(next.attrs)) {
            const encoded = JSON.stringify(field);
            if (encoded !== JSON.stringify(old.attrs[name]))
              blocks.set(inlineField(figure, name), encoded);
          }
        }, origin);
      } else {
        if (innerHasSplit(figure)) throw Error('Unsupported split phrase replacement');
        const [typed] = step.content;
        if (step.content.length > 1 || (typed && !typed.isText)) throw Error('Unsupported inline replacement');
        doc.transact(() => {
          target.delete(offset, 1);
          if (typed?.text) target.insert(offset, typed.text, { ...attributes(typed), run: crypto.randomUUID() });
        }, origin);
      }
      scan(stream);
    }
    // Anchor inside a replacement to keep both edges available for peer
    // typing. Never split a surrogate pair to manufacture an interior point.
    function inset(value, from, count) {
      const width = value.codePointAt(from) > 0xffff ? 2 : 1;
      return width < count ? width : 0;
    }
    function replaceText(text, at, count, insert, attrs, shift) {
      if (insert) text.insert(at + shift, insert, { ...attrs });
      if (count) text.delete(at + shift + insert.length, count - shift);
      if (shift) text.delete(at, shift);
    }
    // Prepare the deletion without touching Yjs. Its replacement must be
    // validated first and both changes must share a single undo item.
    function pasteInPhrase(deletion, paste, before, document, start, end) {
      const [i, j, first] = start;
      if (end.length !== 3 || end[0] !== i || end[1] !== j || paste.getRetainedSplit?.() ||
          !paste.content.every(node => node.isText) || before.childCount !== document.childCount)
        throw Error('Unsupported directional paste');
      const old = before.child(i).child(j), next = document.child(i).child(j);
      if (!directional(next) || !inline(next) || !old.copy(next.content).eq(next))
        throw Error('Unsupported directional content');
      const { text, key, base, runs } = innerPoint(start);
      if (runs.map(run => run.value).join('') !== old.textContent) throw Error('Stale directional paste');
      // Use the actual selection, even when the pasted string repeats nearby
      // text. Preserve the Yjs identities of both unselected ends.
      const offset = index => old.content.slice(0, index).reduce((n, leaf) => n + leaf.text.length, 0);
      const from = offset(first) + deletion.from, to = offset(end[2]) + deletion.to;
      const until = next.textContent.length - (old.textContent.length - to);
      const slice = (phrase, left, right) => {
        const result = [];
        let pos = 0;
        for (const leaf of phrase.content) {
          const value = leaf.text.slice(Math.max(0, left - pos), Math.max(0, right - pos));
          if (value) result.push(leaf.withText(value));
          pos += leaf.text.length;
        }
        return result;
      };
      if (to < from || until < from ||
          !old.copy(slice(old, 0, from)).eq(old.copy(slice(next, 0, from))) ||
          !old.copy(slice(old, to, old.textContent.length)).eq(old.copy(slice(next, until, next.textContent.length))))
        throw Error('Unexpected directional paste boundaries');
      const inserted = slice(next, from, until);
      doc.transact(() => {
        const shift = inserted.length ? inset(old.textContent, from, to - from) : 0;
        let at = base + from + shift;
        for (const leaf of inserted) {
          text.insert(at, leaf.text, { ...attributes(leaf), run: crypto.randomUUID() });
          at += leaf.text.length;
        }
        if (to > from) text.delete(at, to - from - shift);
        if (shift) text.delete(base + from, shift);
        if (!next.textContent.length) rememberEmpty(key, next.child(0));
      }, origin);
    }
    function selectedPaste(deletion, paste, before, cleared) {
      const start = deletion.startPath ?? deletion.path, end = deletion.endPath ?? start;
      const boundary = paste.getRetainedSplit?.();
      const target = boundary?.textPath ?? paste.path;
      if (start.slice(0, -1).some((n, i) => n !== target[i]) ||
          (target.length === start.length
            ? target.at(-1) !== start.at(-1) || (boundary?.offset ?? paste.offset) !== deletion.from
            : target.length !== start.length - 1 || deletion.from))
        throw Error('Paste does not match selected text');
      const fromPath = flatPath(before, start), toPath = flatPath(before, end);
      if (fromPath.length !== 2 || toPath.length !== 2) throw Error('Unsupported nested paste selection');
      const [index, first] = fromPath, [stop, last] = toPath;
      const across = stop !== index;
      const gap = point(fromPath)?.text;
      if (gap && (across || boundary || target.length !== start.length))
        throw Error('Unsupported cross-phrase paste');
      // Follow the core deletion's actual shape. Sibling list items can
      // join, whereas cells must retain separate streams and grid positions.
      const chains = before.chains?.slice(index, stop + 1) ?? [];
      const owner = chains[0]?.at(-1);
      const siblings = chains.every(chain => chain.at(-1) === owner);
      const items = owner?.type === 'list_item' &&
        chains.every(chain => chain.at(-1)?.type === 'list_item' && chain.at(-2) === chains[0].at(-2));
      const cells = !siblings && chains.every(chain =>
        ['table_cell', 'table_header'].includes(chain.at(-1)?.type) && chain.at(-3) === chains[0].at(-3));
      // The core can join across a quote boundary. The first block owns
      // the surviving paragraph while the second contributes its text stream.
      // Accept only the wrapper shape the core actually retained.
      const quoteJoin = across && start.length !== end.length && !siblings && chains.every(chain =>
        !chain.length || (chain.length === 1 && chain[0].type === 'blockquote')) &&
        cleared.paths[index]?.join('.') === before.paths[index].join('.') &&
        cleared.chains[index].length === chains[0].length &&
        (!owner || cleared.chains[index][0].type === owner.type) &&
        cleared.content.every((node, i) => i <= index || node === before.content[stop + i - index]);
      if ((start.length !== end.length && !quoteJoin) || stop < index || (across && (
          (!siblings && !items && !cells && !quoteJoin) ||
          cleared.childCount !== before.childCount - (cells ? 0 : stop - index) ||
          nonText(before.child(index)) || nonText(before.child(stop)) ||
          !before.content.slice(index, stop + 1).every(supported))))
        throw Error('Unsupported cross-block paste');
      if (cells && chains.some((_, i) => {
        const row = index + i;
        return before.paths[row].join('.') !== cleared.paths[row].join('.') ||
          (i && row !== stop && cleared.child(row).textContent);
      })) throw Error('Unsupported grid replacement');
      // The last list item's remaining paragraphs now belong to the
      // first item. Preserve their streams and any deeper container IDs.
      const continuations = [];
      if (items && !siblings) {
        const depth = chains[0].length;
        const destination = chainOf(ids[index]);
        const source = chains.at(-1).at(-1);
        for (let i = stop + 1; before.chains[i]?.[depth - 1] === source; i++) {
          const chain = chainOf(ids[i]);
          continuations.push([ids[i], [...destination, ...chain.slice(depth)]]);
        }
      }
      // A start-to-start deletion preserves the entire last block, including
      // its formatting, identity and stream. Paste directly into that block.
      if (across && siblings && !first && !last && !deletion.from && !deletion.to && !deletion.text) {
        const hidden = ids.slice(index, stop).flatMap(group);
        return { across, destination: stop, apply: () => removed.push(hidden) };
      }
      const spans = [];
      function collect(block, low, high) {
        const fragments = fragmentsOf(ids[block]);
        for (let i = high; i >= low; i--) {
          const { stream, offset, value, figure } = fragments[i];
          const from = block === index && i === first ? deletion.from : 0;
          const to = block === stop && i === last ? deletion.to : value.length;
          const leaf = before.child(block).child(i);
          // An inline image occupies one Y.Text unit. Leave its identity
          // and attribute overrides intact so undo reveals concurrent edits.
          if (fragments[i].text !== gap || (gap && fragments[i].attrs.between !== fragments[first].attrs.between) ||
              (figure && innerHasSplit(figure))) throw Error('Unsupported split phrase replacement');
          const matches = figure ? inline(leaf) && from === 0 && to === 1 : leaf.isText && value === leaf.text;
          if (!matches || from < 0 || from > to || to > value.length)
            throw Error('Stale paste selection');
          if (to > from) spans.push({ stream: gap ?? stream, at: offset + from, count: to - from, value, from });
        }
      }
      collect(index, first, across ? before.child(index).childCount - 1 : last);
      if (cells) {
        for (let block = index + 1; block < stop; block++) collect(block, 0, before.child(block).childCount - 1);
      }
      if (across) collect(stop, 0, last);
      spans.sort((a, b) => b.at - a.at);
      return {
        across,
        anchor(stream, start) {
          const first = spans.at(-1), next = spans.at(-2);
          if (across || first?.stream !== stream || first.at !== start) return start;
          const adjacent = next?.stream === stream && next.at === start + first.count;
          return start + inset(first.value, first.from, first.count + (adjacent ? next.count : 0));
        },
        apply(insertedStream, start, length) {
          // A paste anchored before the old selection shifts only the spans
          // at or after the insertion in that same physical Y.Text.
          for (const { stream, at, count } of spans) {
            const target = gap ?? streamOf(stream);
            if (stream !== insertedStream || at + count <= start) target.delete(at, count);
            else if (at >= start) target.delete(at + length, count);
            else {
              target.delete(start + length, at + count - start);
              target.delete(at, start - at);
            }
          }
          if (!across || cells) return;
          // Keep both endpoint streams alive. A subsequent block split
          // transfers the join to its right half during order replay.
          for (const [id, chain] of continuations) containers.set(id, chain);
          const hidden = ids.slice(index + 1, stop).flatMap(group);
          if (hidden.length) removed.push(hidden);
          moves.push([[group(ids[index]).at(-1), ids[stop], 'join']]);
        },
      };
    }
    // Plain-text paste is a batch of text edits and splits. Plan the
    // entire batch before writing. Yjs cannot roll back a partial paste.
    function multiline(steps, before, document, oldRoot) {
      const first = steps[0];
      const edit = first instanceof core.ReplaceTextStep || first instanceof core.ReplaceTextRangeStep ? first : undefined;
      const start = edit ? edit.startPath ?? edit.path : first.getRetainedSplit().textPath;
      const from = edit ? edit.from : first.getRetainedSplit().offset;
      const [index, leaf] = flatPath(before, start);
      if (start.length !== 2 || before.chains?.[index].length || !before.child(index).child(leaf).isText)
        throw Error('Unsupported multiline paste target');
      const cleared = edit?.apply(oldRoot);
      const plan = edit && selectedPaste(edit, { path: start, offset: from }, before, before.starts ? layout(cleared) : cleared);
      const destination = plan?.destination ?? index;
      const target = point([destination, leaf]);
      if (target.text || target.figure || target.value !== before.child(destination).child(leaf).text)
        throw Error('Stale multiline paste target');
      const lines = [edit?.text ?? ''];
      let i = edit ? 1 : 0;
      while (i < steps.length) {
        const split = steps[i++].getRetainedSplit?.();
        const line = lines.length;
        if (!split || split.textPath.length !== 2 || split.textPath[0] !== start[0] + line - 1 ||
            split.textPath[1] !== (line === 1 ? leaf : 0) ||
            split.offset !== (line === 1 ? from : 0) + lines.at(-1).length)
          throw Error('Unexpected multiline split');
        const insert = steps[i];
        if (insert instanceof core.ReplaceTextStep) {
          if (insert.path.length !== 2 || insert.path[0] !== start[0] + line || insert.path[1] !== 0 ||
              insert.from !== 0 || insert.to !== 0) throw Error('Unexpected multiline insertion');
          lines.push(insert.text);
          i++;
        } else lines.push('');
      }
      const blocks = lines.map((_, n) => {
        if (document.chains?.[index + n].length) throw Error('Unsupported multiline container');
        return document.child(index + n);
      });
      for (const block of blocks) {
        const visible = block.childCount > 1 && block.child(0).text === '' ? block.copy(block.content.slice(1)) : block;
        if (nonText(block) || !supported(visible)) throw Error('Unsupported multiline paragraph');
      }
      const boundaries = lines.slice(1).map(() => '#' + crypto.randomUUID());
      const { stream, offset, id } = target;
      const text = streamOf(stream);
      doc.transact(() => {
        plan?.apply();
        let at = offset + from, previous = id ?? stream;
        lines.forEach((value, n) => {
          const block = blocks[n];
          if (n) {
            const boundary = boundaries[n - 1];
            text.insertEmbed(at++, { boundary }, {});
            moves.push([[boundary, previous, 'split', stream]]);
            previous = boundary;
            writeBlock(boundary, block);
          }
          if (value) {
            text.insert(at, value, { ...attributes(block.child(n ? 0 : leaf)) });
            at += value.length;
          }
          if (!block.textContent) rememberEmpty(previous, block.child(0));
        });
      }, origin);
      ids = order();
    }
    function spliceInline(step, path, before, erase) {
      const old = before.child(path[0]).child(path[1]);
      const { stream, offset, value, text: gap, attrs } = point([erase?.destination ?? path[0], path[1]]);
      const removed = step.removed ?? 0,
        start = step.offset,
        end = start + removed;
      if (!old.isText || (!erase && old.text !== value) || start < 0 || removed < 0 || end > old.text.length)
        throw Error('Invalid inline splice');
      // Only the inserted slice gets new character identities. Keep the
      // original prefix and suffix even when pasted text matches either one.
      const inserted = step.content.slice(start ? 1 : 0, end < old.text.length ? -1 : undefined);
      if (
        inserted.reduce((n, leaf) => n + leaf.nodeSize, 0) !== step.length ||
        !inserted.every(
          (leaf, index) =>
            inline(leaf) ||
            (leaf.isText &&
              !Object.keys(leaf.attrs).length &&
              (leaf.text || (index === inserted.length - 1 && inline(inserted[index - 1]))))
        )
      )
        throw Error('Unsupported clipboard fragment');
      // A joined directional pair shares one outer embed. The editable
      // text between its halves lives in the inner stream, outside both runs.
      if (gap && (!attrs.between || inserted.some(leaf => !leaf.isText)))
        throw Error('Unsupported directional gap paste');
      const target = gap ?? streamOf(stream);
      doc.transact(() => {
        const anchor = erase?.anchor?.(gap ?? stream, offset + start) ?? offset + start;
        let at = anchor;
        inserted.forEach((leaf, i) => {
          if (inline(leaf)) {
            const next = inserted[i + 1];
            insertFigure(target, at++, leaf, next?.text === '' ? next : undefined);
          } else if (leaf.text) {
            target.insert(at, leaf.text, { ...attributes(leaf), ...(gap && { between: attrs.between }), run: crypto.randomUUID() });
            at += leaf.text.length;
          }
        });
        if (removed) target.delete(at, removed);
        erase?.apply(gap ?? stream, anchor, at - anchor);
      }, origin);
      if (erase?.across) ids = order();
      else if (!gap) scan(stream);
    }
    function seed(id, block) {
      writeBlock(id, block);
      if (block.childCount === 1 && block.child(0).text === '') rememberEmpty(id, block.child(0));
      if (!block.childCount || (block.childCount === 1 && block.child(0).isText && !block.child(0).marks.length)) {
        texts.set(id, new Y.Text(block.childCount ? block.child(0).text : ''));
        return;
      }
      const text = new Y.Text();
      texts.set(id, text);
      insertContent(text, block, 0);
    }
    function insertContent(text, block, start) {
      const previousLength = text.length;
      block.content.forEach((leaf, i) => {
        const next = block.content[i + 1];
        const at = start + text.length - previousLength;
        if (inline(leaf)) insertFigure(text, at, leaf, next?.text === '' ? next : undefined);
        else if (leaf.text)
          text.insert(at, leaf.text, {
            ...attributes(leaf),
            ...(block.childCount > 1 ? { run: crypto.randomUUID() } : {}),
          });
      });
    }

    let ids, history, restoreFormatHistory, ctx;

    // The common unsplit case uses the original text directly. An embedded
    // boundary occupies one Y.Text unit and leaves peer character IDs intact.
    const parts = new Map(),
      groups = new Map();
    const group = (id) => groups.get(id) ?? [id];
    const valueOf = (id) => parts.get(id)?.value ?? streamOf(id).toString();
    const leaves = (id) => {
      const all = group(id);
      if (all.length === 1) return all;
      const filled = all.filter((key) => valueOf(key).length);
      return filled.length ? filled : [all[0]];
    };
    function runs(id) {
      const stream = streamOf(id);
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
    function fragmentsOf(id) {
      const all = leaves(id).flatMap(runs);
      if (!all.some(run => run.figure?.fragment)) return all;
      const projected = all.flatMap((run, i) => {
        const { figure } = run;
        if (!figure?.fragment) return run;
        const text = blocks.get(directionKey(figure.inline));
        const part = innerParts(text).find(item => item.id === run.id);
        const joined = all[i - 1]?.figure?.inline === figure.inline;
        const gap = part.gap ?? (joined || part.gapOnly || part.afterGap
          ? [{ offset: part.offset, value: '', attrs: { between: figure.fragment } }] : []);
        const plain = gap.map(item => ({ ...item, text, id: run.id }));
        return part.gapOnly ? plain : [...plain, run];
      });
      // A rejoined gap keeps a single empty caret only if both sides
      // were empty. Nonempty leaves keep their original editing positions.
      return projected.filter(({ text, value, attrs }, i) => {
        if (!text || value) return true;
        const same = run => run?.text === text && run.attrs.between === attrs.between;
        if (same(projected[i - 1])) return false;
        for (let j = i + 1; same(projected[j]); j++) if (projected[j].value) return false;
        return true;
      });
    }
    function point(path) {
      return fragmentsOf(ids[path[0]])[path[1]];
    }
    function innerPoint(path) {
      const figure = point(path).figure;
      const key = directionKey(figure?.inline);
      const text = blocks.get(key);
      if (!(text instanceof Y.Text)) throw Error('Missing directional text');
      const runs = innerRuns(text, key, figure.fragment);
      const run = runs[path[2]];
      if (!run) throw Error('Stale directional text');
      return { ...run, text, key: figure.fragment ?? key, base: runs[0].offset, runs };
    }
    function scan(stream) {
      const segments = [];
      let part = { stream, id: stream, offset: 0, value: '', runs: [] };
      segments.push(part);
      for (const { insert, attributes: attrs = {} } of streamOf(stream).toDelta()) {
        if (typeof insert === 'string') {
          part.runs.push({ stream, id: part.id, offset: part.offset + part.value.length, value: insert, attrs });
          part.value += insert;
        } else if (typeof insert?.inline === 'string') {
          const offset = part.offset + part.value.length;
          const inner = blocks.get(directionKey(insert.inline));
          for (const { boundary, id, dir } of inner ? innerParts(inner) : [{}]) {
            if (boundary) {
              // Every projected fragment shares one outer embed position.
              part = { stream, id, offset, value: '', runs: [] };
              segments.push(part);
            }
            const figure = boundary ? { ...insert, fragment: boundary, dir } : insert;
            part.runs.push({ stream, id: part.id, offset, value: '\uFFFC', figure, attrs });
            part.value += '\uFFFC';
          }
        } else {
          if (typeof insert?.boundary !== 'string') throw Error('Invalid split marker');
          part = { stream, id: insert.boundary, offset: part.offset + part.value.length + 1, value: '', runs: [] };
          segments.push(part);
        }
      }
      for (const [rank, segment] of segments.entries()) {
        segment.rank = rank;
        const caret = segment.runs.at(-1)?.figure?.caret;
        if (caret)
          segment.runs.push({
            stream,
            id: segment.id,
            offset: segment.offset + segment.value.length,
            value: '',
            attrs: caret,
          });
        parts.set(segment.id, segment);
      }
    }
    function format(step, before) {
      const first = flatPath(before, step.startPath ?? step.path),
        last = flatPath(before, step.endPath ?? step.path);
      const key = 'm:' + (step.mark?.type ?? step.markType).name;
      const edits = [];
      function add(path, leaf, start, end) {
        const from = start ? step.from : 0, to = end ? step.to : leaf.text.length;
        if (from === to) return;
        const { stream, text, offset, attrs, value } = path.length === 3 ? innerPoint(path) : point(path);
        if (text && value !== leaf.text) throw Error('Stale directional mark');
        const rank = attrs[key] ? JSON.parse(attrs[key])[0] : 1 + Math.max(-1,
          ...Object.keys(attrs).filter(k => k.startsWith('m:')).map(k => JSON.parse(attrs[k])[0]));
        const change = { [key]: step.mark ? JSON.stringify([rank, step.mark.toJSON()]) : null };
        // Fountain retains boundaries after a mark is removed.
        if (from || to < leaf.text.length) change.run = crypto.randomUUID();
        edits.push({ stream, text: text ?? streamOf(stream), start: offset + from, length: to - from, change });
      }
      for (let i = first[0]; i <= last[0]; i++) {
        const block = before.child(i);
        for (let j = i === first[0] ? first[1] : 0; j <= (i === last[0] ? last[1] : block.childCount - 1); j++) {
          const leaf = block.child(j);
          const start = i === first[0] && j === first[1], end = i === last[0] && j === last[1];
          if (leaf.isText) add([i, j], leaf, start, end);
          else if (directional(leaf)) {
            for (let k = start ? first[2] : 0; k <= (end ? last[2] : leaf.childCount - 1); k++)
              add([i, j, k], leaf.child(k), start && k === first[2], end && k === last[2]);
          }
        }
      }
      doc.transact(() => {
        for (const edit of edits) edit.text.format(edit.start, edit.length, edit.change);
      }, origin);
      for (const stream of new Set(edits.map((edit) => edit.stream))) if (stream !== undefined) scan(stream);
    }
    function completeGrid(rows) {
      // Only rectangular, unmerged rows with an unambiguous full-width
      // reference row can infer missing cells. Preserve multi-paragraph cells.
      const tables = new Map();
      for (const row of rows.values()) {
        const [table, owner] = containers.get(row[0]) ?? [];
        if (table?.type !== 'table' || owner?.type !== 'table_row') continue;
        if (!tables.has(table.id)) tables.set(table.id, []);
        tables.get(table.id).push(row);
      }
      for (const tableRows of tables.values()) {
        const grids = tableRows.map((row) => {
          const cells = new Map();
          for (const id of row) {
            const cell = containers.get(id)?.[2];
            if (!cell?.column || cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1) return;
            if (!cells.has(cell.column)) cells.set(cell.column, []);
            cells.get(cell.column).push(id);
          }
          return cells;
        });
        if (grids.some((g) => !g)) continue;
        const full = grids.reduce((a, b) => (a.size >= b.size ? a : b));
        if (grids.every((g) => g.size === full.size)) continue;
        const columns = [...full.keys()];
        for (const [index, cells] of grids.entries()) {
          if (cells.size === full.size) continue;
          const row = tableRows[index];
          const [table, owner, example] = containers.get(row[0]);
          if ([...cells.keys()].some((column) => !full.has(column))) throw Error('Conflicting table axes');
          const completed = [];
          for (const column of columns) {
            if (cells.has(column)) {
              completed.push(...cells.get(column));
              continue;
            }
            const id = 'experiment:cross:' + owner.id + ':' + column;
            const sample = containers.get(full.get(column)[0])[2];
            const attrs = { ...example.attrs, background: '', colwidth: sample.attrs.colwidth };
            crossings.set(id, [table, owner, { type: example.type, attrs, id, column, primary: id }]);
            if (!crossStreams.has(id)) {
              const text = doc.getText(id);
              crossStreams.set(id, text);
              history?.addToScope(text);
            }
            completed.push(id);
          }
          row.splice(0, row.length, ...completed);
        }
      }
    }
    function order() {
      cursorIndex = undefined;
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
                candidate.rank < segment.rank &&
                candidate.rank > nearest
              ) {
                nearest = candidate.rank;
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
            parts.get(result[to]).rank < segment.rank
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
      if (!containers.size) return visible;
      // A last-column insertion and the next row's first-column insertion
      // share a flat anchor. Group by row before mapping text paths so both
      // edits stay in their own row regardless of Yjs delivery order.
      const rows = new Map(),
        ordered = [];
      for (const id of visible) {
        const row = chainOf(id)?.find((entry) => entry.type === 'table_row');
        if (!row) {
          ordered.push(id);
          continue;
        }
        if (!rows.has(row.id)) {
          const cells = [];
          rows.set(row.id, cells);
          ordered.push(cells);
        }
        rows.get(row.id).push(id);
      }
      crossings.clear();
      if (rows.size) completeGrid(rows);
      return rows.size ? ordered.flat() : visible;
    }

    // Search emits non-overlapping ranges in reverse document order. Resolve
    // every fragment first because a thrown Yjs transaction still commits.
    function replaceRanges(steps, before, document) {
      const edits = new Map(),
        blanks = new Map();
      let previous, fragments, phrase;
      for (const step of steps) {
        if (!(step instanceof core.ReplaceTextRangeStep)) throw Error('Expected search ranges');
        const { from, to, text } = step;
        const startPath = flatPath(before, step.startPath),
          endPath = flatPath(before, step.endPath);
        const [i, outer] = startPath;
        const nested = startPath.length === 3;
        const first = startPath.at(-1), last = endPath.at(-1);
        // Compare full leaf positions. Several isolates and the plain text
        // between them can all share the same underlying Y.Text.
        const end = [i, endPath[1], endPath[2] ?? 0, to];
        const diff = previous && end.findIndex((n, k) => n !== previous[k]);
        if (
          (!nested && startPath.length !== 2) || endPath.length !== startPath.length ||
          i !== endPath[0] || (nested && outer !== endPath[1]) || first > last ||
          (previous && diff !== -1 && end[diff] > previous[diff])
        ) throw Error('Expected descending paragraph ranges');
        if (i !== previous?.[0]) {
          fragments = fragmentsOf(ids[i]);
          const block = document.child(i);
          if (!block.textContent && block.child(0).isText) blanks.set(ids[i], block.child(0));
        }
        if (nested && (i !== previous?.[0] || outer !== previous[1])) {
          phrase = innerPoint(startPath);
          const final = document.child(i).content[outer];
          if (directional(final) && !final.textContent) blanks.set(phrase.key, final.child(0));
        }
        previous = [i, outer, startPath[2] ?? 0, from];
        const parent = nested ? before.child(i).child(outer) : before.child(i);
        // A formatting boundary inside one replacement is not a second
        // deletion. Keep the selected interval intact until insertion, but
        // never join adjacent search matches or cross a physical stream.
        let interval;
        for (let k = last; k >= first; k--) {
          const run = nested ? phrase.runs[k] : fragments[k];
          const { offset, value, attrs } = run;
          const stream = nested ? phrase.text : run.text ?? run.stream;
          const start = k === first ? from : 0;
          const end = k === last ? to : value.length;
          if (parent.child(k).text !== value || start < 0 || end > value.length || start > end)
            throw Error('Stale search range');
          const at = offset + start;
          if (interval?.stream !== stream || interval.at !== offset + end) {
            interval = { stream, at, count: 0, insert: '', attrs, shift: 0 };
            if (!edits.has(stream)) edits.set(stream, []);
            edits.get(stream).push(interval);
          }
          interval.at = at;
          interval.count += end - start;
          if (end > start) interval.width = value.codePointAt(start) > 0xffff ? 2 : 1;
          if (k === first) {
            interval.insert = text;
            interval.attrs = attrs;
            if (text && interval.width < interval.count) interval.shift = interval.width;
          }
        }
      }
      // A moved paragraph can share a stream with its former neighbour.
      for (const batch of edits.values()) batch.sort((a, b) => b.at - a.at);
      doc.transact(() => {
        for (const [stream, batch] of edits) {
          const target = stream instanceof Y.Text ? stream : streamOf(stream);
          for (const { at, count, insert, attrs, shift } of batch) replaceText(target, at, count, insert, attrs, shift);
        }
        for (const [id, leaf] of blanks) rememberEmpty(id, leaf);
      }, origin);
      for (const stream of edits.keys()) if (parts.has(stream)) scan(stream);
    }

    const bookmark = Symbol('sparse selection');
    const historyRange = Symbol('sparse history range');
    function pinHistory(document, selection) {
      // History and awareness address structural targets by the same IDs.
      if (!ids.length || !selection) return;
      try { return structuralCursor(document, selection) ?? pinRange(document, selection); }
      catch { return undefined; }
    }
    let nativeBackward;
    // Yjs can start a formatting cleanup transaction while rebuilding
    // the local order. The new editor paths cannot be pinned to the old IDs.
    let writing = false;
    function capture(transaction) {
      if (!ctx || failure || transaction.origin === origin || !ids.length || (writing && transaction.local && !transaction.origin)) return;
      const { doc: current, selection: model } = ctx.editor.state;
      const selection =
        nativeBackward?.document === current && nativeBackward.range.textSelection?.eq(model)
          ? nativeBackward.range
          : model;
      const saved = pinRange(current, selection);
      if (saved) transaction.meta.set(bookmark, saved);
    }
    function pinRange(current, selection) {
      const range = selection.kind === 'range' ? selection.textSelection : selection;
      if (range?.kind !== 'text') return;
      const frame = containers.size ? layout(current) : current;
      function pin(raw, index, end) {
        const path = flatPath(frame, raw);
        if (path.length === 3) {
          // The editor may still have an empty styled run after deletion.
          // Pin by the phrase offset even if Y.Text has coalesced its runs.
          const phrase = frame.child(path[0]).child(path[1]);
          const figure = point(path).figure;
          const key = directionKey(figure.inline);
          const text = blocks.get(key);
          if (!(text instanceof Y.Text)) throw Error('Missing directional text');
          const assoc = index && (end || index === phrase.child(path[2]).text.length) ? -1 : 0;
          for (let j = 0; j < path[2]; j++) index += phrase.child(j).text.length;
          return Y.createRelativePositionFromTypeIndex(text, innerRuns(text, key, figure.fragment)[0].offset + index, assoc);
        }
        // An erased marked leaf can remain as an empty caret in the editor
        // until sync. Y.Text already coalesced its adjacent runs.
        const block = frame.child(path[0]);
        const fragments = fragmentsOf(ids[path[0]]);
        let k = path[1];
        if (fragments.length !== block.childCount) {
          for (let j = 0; j < k; j++) index += block.child(j).text?.length ?? 1;
          k = 0;
          while (k + 1 < fragments.length && index > fragments[k].value.length)
            index -= fragments[k++].value.length;
        }
        const { stream, offset, value, text } = fragments[k];
        // At a mark boundary stay on the selected side of the boundary.
        // An empty join caret shares the following phrase's first offset.
        // Associate with the preceding marker to retain the outside caret.
        const assoc = (text && !value) || (index && (end || index === value.length)) ? -1 : 0;
        return Y.createRelativePositionFromTypeIndex(text ?? streamOf(stream), offset + index, assoc);
      }
      const start = pin(range.path, range.from, false);
      return {
        start,
        end: range.isCollapsed ? start : pin(range.endPath, range.to, true),
        backward: selection.backward,
        directed: selection.kind === 'range',
      };
    }
    // An awareness packet can repaint many authors. Index the current
    // projection once, retaining every visible part of a split stream.
    let cursorIndex;
    function indexCursors(document) {
      if (cursorIndex?.document === document) return cursorIndex;
      const streams = new Map();
      ids.forEach((id, index) => {
        for (const key of group(id)) {
          const text = streamOf(parts.get(key)?.stream ?? key);
          const entries = streams.get(text);
          if (!entries) streams.set(text, [index]);
          else if (entries.at(-1) !== index) entries.push(index);
        }
      });
      return cursorIndex = { document, streams, paths: containers.size ? layout(document).paths : undefined };
    }
    function restore(saved, next, cursors) {
      if (!saved) return;
      if (saved.kind) {
        // A peer may have removed a target or changed the table geometry.
        try { return resolveCursor(next, saved, true); }
        catch { return undefined; }
      }
      const paths = cursors ? cursors.paths : containers.size ? layout(next).paths : undefined;
      function find(pin) {
        const pos = Y.createAbsolutePositionFromRelativePosition(pin, doc);
        if (!pos) return;
        if (pos.type.parent === blocks) {
          for (let i = 0; i < ids.length; i++) {
            const fragments = fragmentsOf(ids[i]);
            for (const [k, { figure, text, offset, value }] of fragments.entries()) {
              if (text === pos.type && pos.index >= offset && pos.index <= offset + value.length &&
                  (pos.index < offset + value.length || pin.assoc < 0))
                return { path: [...(paths?.[i] ?? [i]), k], block: i, index: pos.index - offset };
              if (!figure || blocks.get(directionKey(figure.inline)) !== pos.type) continue;
              const inner = innerRuns(pos.type, directionKey(figure.inline), figure.fragment);
              if (pos.index < inner[0].offset) continue;
              const j = inner.findIndex(({ offset, value }, n) => pos.index < offset + value.length ||
                (pos.index === offset + value.length && (pin.assoc < 0 || n === inner.length - 1)));
              if (j >= 0) return { path: [...(paths?.[i] ?? [i]), k, j], block: i, index: pos.index - inner[j].offset };
            }
          }
          return;
        }
        const candidates = cursors?.streams.get(pos.type);
        if (cursors && !candidates) return;
        for (let n = 0; n < (candidates?.length ?? ids.length); n++) {
          const i = candidates ? candidates[n] : n;
          const id = ids[i];
          if (!groups.has(id) && streamOf(parts.get(id)?.stream ?? id) !== pos.type) continue;
          const keys = leaves(id);
          if (!keys.some((key) => streamOf(parts.get(key)?.stream ?? key) === pos.type)) continue;
          const fragments = fragmentsOf(id);
          let match;
          for (let k = 0; k < fragments.length; k++) {
            const { stream, offset, value } = fragments[k];
            if (
              fragments[k].figure ||
              streamOf(stream) !== pos.type ||
              pos.index < offset ||
              pos.index > offset + value.length
            )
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
        if (cursors) return saved.backward ? { anchor: end, head: start } : { anchor: start, head: end };
        return saved.backward
          ? new core.RangeSelection(next, end, start)
          : new core.RangeSelection(next, start, end);
      }
      // When a peer replaces the selection, opposite associations can
      // resolve to adjacent runs at the same position in reverse path order.
      let reversed = a.block > b.block;
      if (a.block === b.block) {
        const start = core.textPointToPosition(next, a.path, a.index);
        const end = core.textPointToPosition(next, b.path, b.index);
        if (start === end) return core.Selection.cursor(a.path, a.index);
        reversed = start > end;
      }
      return reversed
        ? core.Selection.range(b.path, b.index, a.path, a.index)
        : core.Selection.range(a.path, a.index, b.path, b.index);
    }

    function receive(transaction) {
      if (transaction.changed.has(layouts)) winners = undefined;
      if (!writable() || transaction.origin === origin || (writing && transaction.local && !transaction.origin)) return;
      try {
        read(transaction);
      } catch (error) {
        stop(error);
      }
    }
    function read(transaction) {
      ids = order();
      // Y.Map.size scans all live entries. Count once per projection so a
      // manuscript with layout on every paragraph stays linear here.
      const hasLayout = layouts.size > 0;
      const styled = hasLayout || blocks.size > 0;
      const content = ids.map((id) => {
        const stream = streamOf(id);
        if (!groups.has(id) && !parts.has(id) && stream?._hasFormatting === false && stream.length) {
          return projectBlock(id, [{ type: 'text', text: stream.toString() }], styled, hasLayout);
        }
        return projectBlock(id, fragmentsOf(id).map(projectRun), styled, hasLayout);
      });
      // Independent deletions can leave no visible block. Give every peer
      // a local caret without creating a shared paragraph on each read.
      if (!content.length) content.push({ type: 'paragraph', content: [{ type: 'text', text: '' }] });
      const attrs = rootAttributes();
      const next = ctx.editor.state.schema.nodeFromJSON({
        type: 'doc',
        attrs,
        content: wrap(content),
      });
      const saved = transaction && transaction.origin === history
        ? history.currStackItem?.meta.get(historyRange) : undefined;
      const selection = restore(history?.undoing ? saved?.before : saved?.after, next)
        ?? restore(transaction?.meta.get(bookmark), next);
      const changed = !next.eq(ctx.editor.state.doc) || (selection && !selection.eq(ctx.editor.state.selection));
      if (changed) nativeBackward = undefined;
      if (changed && !ctx.applyRemoteDocument(next, { selection })) throw Error('Projection rejected');
    }

    // Ephemeral coordinates only. Never write cursor traffic to the room
    // or reuse coordinates after a migration changes its identity.
    let published, painted, presenceDocument, listening = false;
    let pending, timer, lastSent = -Infinity;
    function cancelCursor() {
      if (timer !== undefined) clearTimeout(timer);
      timer = pending = undefined;
    }
    function sendCursor(value, signature) {
      cancelCursor();
      published = signature;
      lastSent = Date.now();
      awareness.setLocalStateField(awarenessField, value);
    }
    function queueCursor(value) {
      const signature = JSON.stringify(value);
      if (signature === published) return cancelCursor();
      const elapsed = Date.now() - lastSent;
      if (!presenceThrottleMs || elapsed < 0 || elapsed >= presenceThrottleMs)
        return sendCursor(value, signature);
      // Keep the first deadline even when the caret moves continuously.
      pending = { value, signature };
      timer ??= setTimeout(() => {
        const latest = pending;
        cancelCursor();
        if (!latest || !listening || !ctx || failure) return;
        try { sendCursor(latest.value, latest.signature); }
        catch (error) { stop(error); }
      }, presenceThrottleMs - elapsed);
    }
    function structuralCursor(document, selection) {
      if (selection.kind === 'all') return { kind: 'all' };
      if (!['node', 'cell', 'gap'].includes(selection.kind)) return;
      const frame = containers.size ? layout(document) : document;
      function ref(path) {
        const [index, leaf] = flatPath(frame, path);
        const id = ids[index];
        if (leaf !== undefined) return { inline: point([index, leaf])?.figure?.inline };
        const wrapper = chainOf(id)?.[path.length - 1];
        return wrapper ? { wrapper: wrapper.id } : { block: id };
      }
      if (selection.kind === 'node') return { kind: 'node', target: ref(selection.nodePath) };
      if (selection.kind === 'cell') return {
        kind: 'cell', first: ref(selection.anchorCellPath), last: ref(selection.headCellPath),
      };
      const { parentPath, index, association } = selection;
      const parent = parentPath.reduce((node, i) => node.child(i), document);
      const neighbor = i => parent.content[i] && !parent.content[i].isText ? ref([...parentPath, i]) : undefined;
      return { kind: 'gap', left: neighbor(index - 1), right: neighbor(index), association };
    }
    function resolveCursor(document, cursor, local = false) {
      if (cursor.kind === 'all') return local ? new core.AllSelection(document) : { anchor: 0, head: document.nodeSize - 2 };
      const paths = containers.size ? layout(document).paths : undefined;
      function locate(ref) {
        if (!ref) return;
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i], path = paths ? paths[i] : [i];
          if (ref.block === id) return path;
          if (ref.wrapper) {
            const depth = chainOf(id)?.findIndex(item => item.id === ref.wrapper);
            if (depth >= 0) return path.slice(0, depth + 1);
          }
          if (ref.inline) {
            const leaf = fragmentsOf(id).findIndex(run => run.figure?.inline === ref.inline);
            if (leaf >= 0) return [...path, leaf];
          }
        }
      }
      function bounds(ref) {
        const path = locate(ref);
        if (path) return core.nodeRangeAtPath(document, path);
      }
      if (cursor.kind === 'gap') {
        const left = bounds(cursor.left)?.to, right = bounds(cursor.right)?.from;
        const head = cursor.association < 0 ? left ?? right : right ?? left;
        if (head !== undefined) return local ? new core.GapSelection(document, head, cursor.association) : { anchor: head, head };
      } else if (cursor.kind === 'node' || cursor.kind === 'cell') {
        if (local) {
          if (cursor.kind === 'node') {
            const path = locate(cursor.target);
            return path && new core.NodeSelection(document, path);
          }
          const anchor = locate(cursor.first), head = locate(cursor.last);
          return anchor && head && new core.CellSelection(document, anchor, head);
        }
        const first = bounds(cursor.kind === 'node' ? cursor.target : cursor.first);
        const last = cursor.kind === 'node' ? first : bounds(cursor.last);
        if (first && last) return first.from <= last.from
          ? { anchor: first.from, head: last.to } : { anchor: first.to, head: last.from };
      }
    }
    function refreshPresence(change) {
      if (!listening || !ctx || failure) return;
      const local = awareness.clientID ?? doc.clientID;
      if (change && [change.added, change.updated, change.removed].every(
        clients => Array.isArray(clients) && clients.every(client => client === local)
      )) return;
      presenceDocument = ctx.editor.state.doc;
      const peers = [];
      for (const [client, state] of awareness.getStates()) {
        if (peers.length >= 1000) break;
        if (client === local) continue;
        const remote = state?.[awarenessField];
        if (remote?.room !== identity || !remote.user) continue;
        const peer = { clientId: String(client), user: remote.user };
        try {
          if (remote.structural) peer.selection = resolveCursor(presenceDocument, remote.structural);
          else if (remote.start && remote.end) {
            const range = restore({
              start: Y.createRelativePositionFromJSON(remote.start),
              end: Y.createRelativePositionFromJSON(remote.end),
              directed: true, backward: remote.backward === true,
            }, presenceDocument, indexCursors(presenceDocument));
            if (range) peer.selection = range;
          }
        } catch {
          // Malformed or detached peer coordinates must not interrupt editing.
        }
        peers.push(peer);
      }
      const signature = JSON.stringify(peers);
      if (painted === signature) return;
      painted = signature;
      ctx.setPresences(peers);
    }
    function detachPresence() {
      if (!listening) return;
      listening = false;
      cancelCursor();
      lastSent = -Infinity;
      awareness.off('change', refreshPresence);
      published = painted = presenceDocument = cursorIndex = undefined;
      awareness.setLocalStateField(awarenessField, null);
    }
    function disconnect() {
      detachPresence();
      doc.off('beforeTransaction', capture);
      doc.off('afterTransaction', receive);
      if (ctx) disconnectedDraft = ctx.editor.state.doc;
      ctx = undefined;
    }
    const write = Symbol('write');
    return {
      disconnect,
      connect(context) {
        winners = undefined;
        if (failure) throw failure;
        // A delta may be waiting for an earlier insertion or deletion target
        // even when there are no integrated clients. Never seed over it or
        // let a late base update replace this editor's local draft on retry.
        if (doc.store.pendingStructs || doc.store.pendingDs) {
          failure = Error('Room has unresolved update dependencies. Preserve the draft and replace the session.');
          throw failure;
        }
        if (disconnectedDraft && !disconnectedDraft.eq(context.editor.state.doc))
          throw Error('Local draft changed while disconnected. Preserve it before rejoining.');
        ctx = context;
        if (!initial.length) {
          const root = ctx.editor.state.doc;
          const frame = root.content.some((n) => containerTypes.has(n.type.name)) ? layout(root) : root;
          const leaves = frame.content;
          if (expectedIdentity !== undefined || root.marks.length || doc.store.clients.size || !leaves.length || !leaves.every(supported))
            throw Error('Expected a fresh synthetic document');
          validateRootValue(root.attrs);
          ids = leaves.map((_, i) => i.toString(36));
          identity = 'compact-v3:' + crypto.randomUUID();
          doc.transact(() => {
            gate.push([identity]);
            if (Object.keys(root.attrs).length) blocks.set('/root', JSON.stringify(root.attrs));
            initial.push(ids);
            if (frame.starts) setWrappers(frame, 0, root.childCount);
            leaves.forEach((node, i) => seed(ids[i], node));
          });
          assertRoom();
        } else {
          assertRoom();
          read();
        }
        if (ctx !== context) return;
        if (!history) {
          // Insertion is one atomic update. Undo hides its new paragraphs while
          // retaining their streams and anchors for remote edits and redo.
          history = new Y.UndoManager(
            [texts, moves, shown, removed, empty, blocks, layouts, containers, rootFields, ...crossStreams.values()],
            {
              trackedOrigins: new Set([origin]),
              captureTimeout: 0,
              deleteFilter: (item) =>
                !(item.parent === texts && item.parentSub?.startsWith('~')) &&
                // A paste also splits an existing text stream. Undo the cut
                // and its ordering record while keeping pasted streams for redo.
                (!undoingInsertion ||
                  item.parent === shown || item.parent === removed || item.parent === rootFields ||
                  // A fill paste writes into the original stream too. Only
                  // newly allocated siblings should keep their data on undo.
                  (fillTarget && (item.parent === fillTarget.text ||
                    ((item.parent === blocks || item.parent === layouts) && item.parentSub.startsWith(fillTarget.id + '/')))) ||
                  item.parent === containers ||
                  (item.parent instanceof Y.Text &&
                    item.content instanceof Y.ContentEmbed &&
                    typeof (item.content.embed?.boundary ?? item.content.embed?.gapBreak) === 'string') ||
                  (item.parent === moves && item.content.getContent().some((entry) => entry[2] === 'split' || entry[2] === 'join'))),
            }
          );
          restoreFormatHistory = trackHistory(Y, history);
          history.on('stack-item-added', ({ stackItem, changedParentTypes, origin: source }) => {
            // Yjs allocates a new inverse entry even when redoing an undo.
            const saved = source === history && history.currStackItem?.meta.get(historyRange);
            if (saved) stackItem.meta.set(historyRange, saved);
            if (changedParentTypes.has(shown)) stackItem.meta.set(shown, true);
            if (fillTarget) stackItem.meta.set(texts, fillTarget);
          });
        }
        disconnectedDraft = undefined;
        doc.on('beforeTransaction', capture);
        doc.on('afterTransaction', receive);
        ctx.setStatus('connected');
        if (awareness && ctx === context) {
          listening = true;
          awareness.on('change', refreshPresence);
          refreshPresence();
        }
      },
      captureRelativeRange(document, from, to) {
        if (!ctx || failure || !identity || from > to) return;
        try {
          const saved = pinRange(document, new core.RangeSelection(document, from, to));
          if (saved) return identity + ':' + JSON.stringify([saved.start, saved.end].map(Y.relativePositionToJSON));
        } catch { return undefined; }
      },
      resolveRelativeRange(document, token) {
        if (!ctx || failure || !identity || !token.startsWith(identity + ':')) return;
        try {
          const data = JSON.parse(token.slice(identity.length + 1));
          if (!Array.isArray(data) || data.length !== 2) return null;
          const [start, end] = data.map(Y.createRelativePositionFromJSON);
          const range = restore({ start, end, directed: true }, document);
          return range && !range.backward ? { from: range.anchor, to: range.head } : null;
        } catch { return null; }
      },
      onLocalSelection(document, range) {
        // The editor may store ordered endpoints while the view retains direction.
        nativeBackward = range.backward ? { document, range } : undefined;
        if (!listening || failure || !ctx) return;
        const saved = ids.length && pinRange(document, range);
        const value = { room: identity, user };
        if (saved) {
          value.start = Y.relativePositionToJSON(saved.start);
          value.end = Y.relativePositionToJSON(saved.end);
          value.backward = saved.backward === true;
        } else if (ids.length) value.structural = structuralCursor(document, range);
        queueCursor(value);
        // Relative positions can move even without a new awareness message.
        if (presenceDocument !== document) refreshPresence();
      },
      onLocalUpdate(update) {
        if (!writable()) return;
        try {
          writing = true;
          cursorIndex = undefined;
          const { before, document, transaction } = update;
          const rootStep = step => step instanceof core.SetNodeAttrsStep && !step.path.length;
          const prior = history.undoStack.at(-1);
          const start = pinHistory(before, update.beforeSelection);
          if (!transaction.steps.some(rootStep)) {
            if (before.attrs !== document.attrs && JSON.stringify(before.attrs) !== JSON.stringify(document.attrs))
              throw Error('Expected explicit root metadata steps');
            this[write](update);
          } else {
            // Root attribute steps leave every body path intact. Preflight their
            // values first because Yjs transactions do not roll back on throw.
            const changes = rootChanges(before, document);
            const steps = transaction.steps.filter(step => !rootStep(step));
            doc.transact(() => {
              if (steps.length) this[write]({ before, document, transaction: {
                steps, selection: transaction.selection, getMeta: key => transaction.getMeta(key),
              } });
              for (const [key, value] of changes) rootFields.set(key, value);
            }, origin);
          }
          const item = history.undoStack.at(-1);
          if (item && item !== prior) {
            item.meta.set(historyRange, { before: start, after: pinHistory(document, update.selection) });
          }
        } catch (error) {
          stop(error);
        } finally {
          writing = false;
          // Keep paste ownership available until the outer undo item is added.
          fillTarget = undefined;
        }
      },
      [write]({ before, document, transaction }) {
        let [step, tail] = transaction.steps;
        // StarterKit appends an editable paragraph after a final quote or list.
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
            this[write]({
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
        if (transaction.steps.length === 1) {
          if (
            transaction.getMeta?.('table$resize') &&
            step.path?.length === 1 &&
            before.child(step.path[0]).type.name === 'table'
          )
            return changeTable(before, document, step.path[0], false, false);
          if (
            step instanceof core.ReplaceStep &&
            step.from === step.to &&
            step.content.length === 1 &&
            step.content[0].type.name === 'table'
          )
            return changeTable(before, document, step.from, true, false);
          if (
            step instanceof core.ReplaceNodeStep &&
            step.path.length === 1 &&
            before.child(step.path[0]).type.name === 'table' &&
            (!step.content.length || (step.content.length === 1 && step.content[0].type.name === 'table'))
          )
            return changeTable(before, document, step.path[0], false, !step.content.length);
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
        if (containers.size) {
          before = layout(before);
          document = layout(document);
        }
        if (
          transaction.steps.length === 1 &&
          (step instanceof core.ReplaceNodeStep || step instanceof core.SetNodeAttrsStep)
        ) {
          const path = flatPath(before, step.path);
          const priorBlock = before.child(path[0]);
          if (path.length === 1 && equation(priorBlock) && step instanceof core.ReplaceNodeStep &&
              step.content.length === 1 && equation(step.content[0])) {
            doc.transact(() => writeBlock(ids[path[0]], step.content[0], priorBlock), origin);
            return;
          }
          if (path.length === 2) {
            const old = priorBlock.content[path[1]];
            if (inlineMath(old) && (step instanceof core.SetNodeAttrsStep ||
                (step.content.length === 1 && inlineMath(step.content[0])))) {
              const { figure } = point(path);
              const next = document.child(path[0]).child(path[1]);
              doc.transact(() => writeMath('/inline/' + figure.inline, next, old), origin);
              return;
            }
          }
          // Shift+Enter and inline equations split a text leaf around an
          // embed. Keep both surviving sides in the original Y.Text.
          if (path.length === 2 && step instanceof core.ReplaceNodeStep && step.offset == null) {
            const at = step.content.findIndex(leaf => leaf.type.name === 'hard_break' || inlineMath(leaf));
            if (at >= 0) {
              const old = before.child(path[0]).child(path[1]);
              const prefix = at ? step.content[0] : undefined, suffix = step.content[at + 1];
              if (!old.isText || at > 1 || step.content.length !== at + 2 || !suffix?.isText ||
                  (prefix && (!prefix.isText || !old.withText(prefix.text).eq(prefix))) ||
                  !old.text.startsWith(prefix?.text ?? '') || !old.text.endsWith(suffix.text))
                throw Error('Invalid inline replacement');
              const removed = old.text.length - (prefix?.text.length ?? 0) - suffix.text.length;
              if (removed < 0 || (removed && !inlineMath(step.content[at]))) throw Error('Invalid inline span');
              const { stream, offset, value } = point(path);
              if (value !== old.text) throw Error('Stale inline target');
              const start = offset + (prefix?.text.length ?? 0);
              doc.transact(() => {
                const target = streamOf(stream);
                if (removed) target.delete(start, removed);
                insertFigure(target, start, step.content[at], suffix.text ? undefined : suffix);
                if (suffix.text && !old.withText(suffix.text).eq(suffix)) {
                  const marks = Object.fromEntries(Object.keys(attributes(old)).map(key => [key, null]));
                  target.format(start + 1, suffix.text.length, { ...marks, ...attributes(suffix) });
                }
              }, origin);
              scan(stream);
              return;
            }
          }
          if (path.length === 2 && inline(before.child(path[0]).child(path[1])))
            return changeInline(step, path, before, document);
        }
        // Source editors can submit a whole node (e.g. setLeanSource).
        // Keep the unchanged prefix and suffix attached to their Yjs IDs.
        if (transaction.steps.length === 1 && step instanceof core.ReplaceNodeStep &&
            step.content.length === 1 && code(step.content[0])) {
          const path = flatPath(before, step.path);
          const index = path[0], prior = before.child(index), next = step.content[0];
          if (path.length !== 1 || !code(prior) || !supported(next) ||
              prior.childCount > 1 || next.childCount !== 1 || prior.content.some(leaf => leaf.marks.length) ||
              next.child(0).marks.length || next !== document.child(index))
            throw Error('Unsupported code replacement');
          const { stream, offset, value } = point([index, 0]);
          if (value !== prior.textContent) throw Error('Stale code source');
          const source = next.textContent;
          let left = 0, right = value.length, limit = source.length;
          while (left < right && left < limit && value[left] === source[left]) left++;
          // Never cut a UTF-16 surrogate pair at either splice boundary.
          if (left && /[\uD800-\uDBFF]/.test(value[left - 1])) left--;
          while (right > left && limit > left && value[right - 1] === source[limit - 1]) {
            right--;
            limit--;
          }
          if (right < value.length && /[\uDC00-\uDFFF]/.test(value[right])) {
            right++;
            limit++;
          }
          doc.transact(() => {
            const target = streamOf(stream);
            writeBlock(ids[index], next, prior);
            if (!prior.childCount) blocks.set(ids[index] + '/code/rich', true);
            if (right > left) target.delete(offset + left, right - left);
            if (limit > left) target.insert(offset + left, source.slice(left, limit), {});
          }, origin);
          if (parts.has(stream)) scan(stream);
          return;
        }
        // The image view promotes the initial textarea to editable inline
        // content on blur. Keep the existing image identity and peer edits.
        if (
          transaction.steps.length === 1 &&
          step instanceof core.ReplaceNodeStep &&
          step.content.length === 1 &&
          image(step.content[0])
        ) {
          const path = flatPath(before, step.path);
          const prior = before.child(path[0]),
            next = step.content[0],
            id = ids[path[0]];
          if (
            path.length !== 1 ||
            !image(prior) ||
            prior.childCount ||
            next.childCount > 1 ||
            !supported(next) ||
            next.attrs.caption !== '' ||
            next !== document.child(path[0])
          )
            throw Error('Unsupported image replacement');
          doc.transact(() => {
            writeBlock(id, next, prior);
            if (next.childCount) {
              const leaf = next.child(0);
              blocks.set(id + '/image/rich', true);
              // Each concurrent promotion is a distinct authored text run.
              if (leaf.text) streamOf(id).insert(0, leaf.text, { ...attributes(leaf), run: crypto.randomUUID() });
              else rememberEmpty(id, leaf);
            }
          }, origin);
          return;
        }
        if (ids.length && transaction.steps.length > 1 &&
            transaction.steps.some(s => !(s instanceof core.ReplaceNodeStep) && s.getRetainedSplit?.()) &&
            transaction.steps.every(s => s instanceof core.ReplaceTextStep || s instanceof core.ReplaceTextRangeStep ||
              (!(s instanceof core.ReplaceNodeStep) && s.getRetainedSplit?.())) &&
            !(transaction.steps.length === 2 && step.text === ''))
          return multiline(transaction.steps, before, document, oldRoot);
        let erase;
        if (ids.length && transaction.steps.length === 2 && (tail instanceof core.ReplaceNodeStep || tail.getRetainedSplit?.()) &&
            (step instanceof core.ReplaceTextStep || step instanceof core.ReplaceTextRangeStep) && step.text === '') {
          const cleared = step.apply(oldRoot);
          const next = before.starts ? layout(cleared) : cleared;
          const start = flatPath(before, step.startPath ?? step.path);
          if (start.length === 3) {
            const end = flatPath(before, step.endPath ?? step.path);
            const target = flatPath(next, tail.path);
            if (target.length !== 3 || target.some((n, i) => n !== start[i])) throw Error('Unexpected directional target');
            return pasteInPhrase(step, tail, before, document, start, end);
          }
          erase = selectedPaste(step, tail, before, next);
          before = next;
          step = tail;
        }
        if (ids.length && step instanceof core.ReplaceTextRangeStep) {
          // A typed replacement across paragraphs retains both endpoint
          // streams, just like a paste. Search replacements stay within runs.
          const start = flatPath(before, step.startPath), end = flatPath(before, step.endPath);
          if (transaction.steps.length === 1 && step.text && start.length === 2 && end.length === 2 &&
              start[0] !== end[0] && (!before.starts || before.chains.slice(start[0], end[0] + 1)
                .every(chain => !chain.length || (chain.length === 1 && chain[0].type === 'blockquote')))) {
            const plan = selectedPaste(step, { path: step.startPath, offset: step.from }, before, document);
            const { stream, offset, attrs } = point(start);
            const at = offset + step.from;
            doc.transact(() => {
              streamOf(stream).insert(at, step.text, { ...attrs });
              plan.apply(stream, at, step.text.length);
            }, origin);
            ids = order();
            return;
          }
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
          if (before.childCount !== document.childCount) throw Error('Unexpected block count');
          // A wrapper shares its flat index with its first leaf. Classify
          // every step before writing so a mixed batch cannot drop either.
          const indices = new Set(), wrappers = new Map();
          for (const change of transaction.steps) {
            const index = flatPath(before, change.path)[0];
            if (!before.offsets || change.path.length === before.paths[index].length) {
              indices.add(index);
              continue;
            }
            const depth = change.path.length - 1;
            const item = chainOf(ids[index])?.[depth];
            const changed = document.chains[index][depth];
            if (!(change instanceof core.SetNodeAttrsStep) || !item || changed?.type !== item.type)
              throw Error('Unsupported wrapper properties');
            if (item.type === 'direction_scope') {
              const { dir, directionGroup, ...other } = changed.attrs;
              if (other.nodeId !== item.attrs.nodeId || Object.keys(other).some(key => key !== 'nodeId'))
                throw Error('Unsupported direction scope attributes');
              wrappers.set(item.id + '/direction', directionGroup === undefined ? { dir } : { dir, directionGroup });
            } else if (item.type === 'task_item') {
              // A checkbox toggle carries the task's existing direction and identity.
              // Reject actual metadata edits until they have their own registers.
              const prior = before.chains[index][depth].attrs;
              for (const name of new Set([...Object.keys(prior), ...Object.keys(changed.attrs)])) {
                if (name !== 'checked' && prior[name] !== changed.attrs[name])
                  throw Error('Unsupported task properties');
              }
              wrappers.set(item.id + '/checked', changed.attrs.checked);
            } else throw Error('Unsupported wrapper properties');
          }
          for (const i of indices) {
            const a = before.child(i),
              b = document.child(i);
            if (
              image(a) !== image(b) || divider(a) !== divider(b) || (divider(a) && a.type !== b.type) || equation(a) !== equation(b) ||
              !supported(b) ||
              a.childCount !== b.childCount ||
              a.content.some((leaf, k) => leaf !== b.child(k))
            )
              throw Error('Unsupported block conversion');
          }
          doc.transact(() => {
            for (const [key, value] of wrappers) blocks.set(key, value);
            for (const i of indices) writeBlock(ids[i], document.child(i), before.child(i));
          }, origin);
          return;
        }
        // Backspace at an item boundary replaces the previous item and
        // removes its sibling. Only accept the precise two-to-one text join.
        let joinPath = step.getRetainedJoin?.();
        if (
          !erase && transaction.steps.length === 2 &&
          step instanceof core.ReplaceNodeStep &&
          tail instanceof core.ReplaceNodeStep &&
          step.content.length === 1 &&
          !tail.content.length &&
          step.path.length === tail.path.length &&
          step.path.at(-1) + 1 === tail.path.at(-1) &&
          step.path.slice(0, -1).every((n, i) => tail.path[i] === n) &&
          before.offsets
        ) {
          const first = before.offsets.get(step.path.join('.'));
          const second = before.offsets.get(tail.path.join('.'));
          const kind = before.chains[first]?.[step.path.length - 1]?.type;
          if (
            !['list_item', 'task_item'].includes(kind) ||
            second !== first + 1 ||
            document.childCount !== before.childCount - 1 ||
            before.content.some(
              (n, i) => i !== first && i !== second && n !== document.child(i > second ? i - 1 : i)
            ) ||
            document.child(first).textContent !==
              before.child(first).textContent + before.child(second).textContent
          )
            throw Error('Unsupported compound list join');
          joinPath = step.path;
        } else if (!erase && transaction.steps.length !== 1) throw Error('Expected one operation');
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
          return spliceInline(step, flatPath(before, step.path), before, erase);
        }
        if (
          step instanceof core.ReplaceNodeStep &&
          step.path.length === 1 &&
          !before.starts &&
          step.content.length &&
          before.child(step.path[0]).type.name === 'paragraph' &&
          !before.child(step.path[0]).textContent &&
          before.child(step.path[0]).content.every((leaf) => leaf.isText) &&
          step.content.every(supported) &&
          !nonText(step.content[0]) && step.content[0].childCount &&
          step.content[0].child(0).isText
        ) {
          const index = erase?.destination ?? step.path[0], id = ids[index];
          const { stream, offset } = point([index, 0]);
          const [first, ...rest] = step.content;
          const added = rest.map(() => '+' + crypto.randomUUID());
          const anchor = ids[index + 1] ?? null;
          fillTarget = { id, text: streamOf(stream) };
          doc.transact(() => {
            writeBlock(id, first, before.child(step.path[0]));
            const target = streamOf(stream), oldLength = target.length;
            const at = erase?.anchor?.(stream, offset) ?? offset;
            insertContent(target, first, at);
            erase?.apply(stream, at, target.length - oldLength);
            if (added.length) {
              initial.push(added);
              added.forEach((key, i) => {
                seed(key, rest[i]);
                shown.set(key, true);
              });
              moves.push(added.map((key) => [key, anchor]));
            }
          }, origin);
          ids = order();
          return;
        }
        const split = step.getRetainedSplit?.();
        const join = joinPath && flatPath(before, joinPath);
        if (split && ids.length) {
          const splitPath = flatPath(before, split.textPath);
          const inner = splitPath.length === 3 && !erase ? innerPoint(splitPath) : undefined;
          if (!inner && splitPath.length !== 2) throw Error('Unsupported nested split');
          const [index, leaf] = splitPath;
          const destination = erase?.destination ?? index;
          const target = point([destination, leaf]);
          const { stream = parts.get(target.id)?.stream, offset, id = stream } = target;
          const gap = target.text;
          if (gap && (erase || !target.attrs.between || target.value !== before.child(index).child(leaf).text))
            throw Error('Stale split between phrases');
          if (
            step instanceof core.ReplaceNodeStep &&
            !document.starts &&
            step.content.some((node) => containerTypes.has(node.type.name))
          )
            document = layout(document);
          const end = flatPath(document, split.rightTextPath)[0];
          const left = document.child(index),
            right = document.child(end);
          const inserted = document.content.slice(index + 1, end);
          if (end <= index || !inserted.every(supported)) throw Error('Unsupported pasted blocks');
          let checkedRight = (gap || erase) && right.childCount > 1 && right.child(0).text === ''
            ? right.copy(right.content.slice(1)) : right;
          // Splitting at the end of a run leaves a zero-width caret before
          // the next run. It has no characters in the shared stream.
          const phrase = inner && right.child(0);
          if (directional(phrase) && phrase.childCount > 1 && phrase.child(0).text === '' &&
              !phrase.child(0).marks.length && !Object.keys(phrase.child(0).attrs).length) {
            checkedRight = right.copy([phrase.copy(phrase.content.slice(1)), ...right.content.slice(1)]);
          }
          if (nonText(before.child(index)) || nonText(left) || nonText(right) || !supported(left) || !supported(checkedRight))
            throw Error('Unsupported split');
          const boundary = '#' + crypto.randomUUID();
          const owner = document.chains ? chainOf(ids[destination]) ?? [] : undefined;
          doc.transact(() => {
            erase?.apply();
            if (inner) {
              // Snapshot the effective value, including a previous override.
              // Undoing later changes must restore the direction at split time.
              inner.text.insertEmbed(inner.offset + split.offset, { boundary, dir: right.child(0).attrs.dir });
              if (!left.child(leaf).textContent) rememberEmpty(inner.key, left.child(leaf).child(0));
              if (!right.child(0).textContent) rememberEmpty(boundary, right.child(0).child(0));
            } else if (gap) {
              gap.insertEmbed(offset + split.offset, { gapBreak: boundary, between: target.attrs.between });
            } else streamOf(stream).insertEmbed(offset + split.offset, { boundary });
            moves.push([[boundary, id, 'split', stream]]);
            writeBlock(ids[destination], left, before.child(index));
            writeBlock(boundary, right);
            const added = inserted.map(() => '+' + crypto.randomUUID());
            if (added.length) {
              initial.push(added);
              added.forEach((key, i) => {
                seed(key, inserted[i]);
                shown.set(key, true);
              });
              moves.push(added.map((key) => [key, boundary]));
              if (document.chains) ids = ids.slice(0, index + 1).concat(added, ids.slice(index + 1));
            }
            if (document.chains) {
              const known = new Map();
              document.chains[index].forEach((d, k) => known.set(d, owner[k]));
              added.forEach((key, i) => writeChain(document, index + 1 + i, key, known));
              writeChain(document, end, boundary, known);
            }
            if (!inner && !left.textContent) rememberEmpty(id, left.child(0));
            if (!inner && !right.textContent) rememberEmpty(boundary, right.child(0));
          }, origin);
          ids = order();
          return;
        }
        if (erase) throw Error('Unsupported paste over selected text');
        if (join) {
          const left = group(ids[join[0]]).at(-1),
            right = ids[join[0] + 1];
          const joined = document.child(join[0]);
          const leftBlock = before.child(join[0]);
          const seam = leftBlock.childCount;
          const last = point([join[0], seam - 1]);
          const first = point([join[0] + 1, 0]);
          const outsideCaret = first.figure?.fragment && first.figure.inline === last?.figure?.inline &&
            joined.content[seam]?.text === '' ? seam :
            first.text && first.text === last?.text && joined.content[seam - 1]?.text === '' ? seam - 1 : -1;
          if (
            nonText(before.child(join[0])) ||
            nonText(before.child(join[0] + 1)) ||
            nonText(joined) ||
            !supported(outsideCaret >= 0 ? joined.copy(joined.content.filter((_, i) => i !== outsideCaret)) : joined)
          )
            throw Error('Unsupported joined block');
          doc.transact(() => {
            moves.push([[left, right, 'join']]);
            writeBlock(ids[join[0]], joined, before.child(join[0]));
          }, origin);
          ids = order();
          return;
        }
        if (ids.length && step instanceof core.ReplaceTextStep) {
          const path = flatPath(before, step.path);
          if (path.length === 3) {
            const { text, offset, attrs, key, value } = innerPoint(path);
            if (before.child(path[0]).child(path[1]).child(path[2]).text !== value)
              throw Error('Stale directional text');
            doc.transact(() => {
              const count = step.to - step.from;
              replaceText(text, offset + step.from, count, step.text, attrs, step.text ? inset(value, step.from, count) : 0);
              if (!document.child(path[0]).child(path[1]).textContent) rememberEmpty(key, document.child(path[0]).child(path[1]).child(0));
            }, origin);
            return;
          }
          const { stream, offset, attrs, id, value, text = streamOf(stream) } = point(path);
          doc.transact(() => {
            const count = step.to - step.from;
            replaceText(text, offset + step.from, count, step.text, attrs, step.text ? inset(value, step.from, count) : 0);
            const block = document.child(flatPath(before, step.path)[0]);
            if (block.childCount === 1 && block.child(0).text === '') rememberEmpty(id, block.child(0));
          }, origin);
          if (parts.has(stream)) scan(stream);
          return;
        }
        // Replacing an AllSelection with a display equation hides the
        // previous streams in the same undo item as the new blocks.
        const replaceAll = step instanceof core.ReplaceStep && step.from === 0 &&
          step.to === oldRoot.childCount && equation(step.content[0]);
        if (replaceAll || !ids.length || (step instanceof core.ReplaceStep && step.from === step.to && step.content.length)) {
          const blocks = ids.length ? step.content : document.content;
          const index = ids.length ? before.starts?.[step.from] ?? step.from : 0;
          if (!blocks.every(supported)) throw Error('Expected text paragraphs');
          const added = blocks.map(() => '+' + crypto.randomUUID());
          const hidden = replaceAll ? ids.splice(0).flatMap(group) : [];
          const anchor = ids[index] ?? null;
          ids.splice(index, 0, ...added);
          doc.transact(() => {
            if (hidden.length) removed.push(hidden);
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
        if (step instanceof core.ReplaceNodeStep && step.path.length === 1 && !step.content.length &&
            nonText(oldRoot.child(step.path[0]))) {
          const index = before.starts?.[step.path[0]] ?? step.path[0];
          const [id] = ids.splice(index, 1);
          doc.transact(() => removed.push(group(id)), origin);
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
        if (!history || !writable()) return false;
        const meta = history.undoStack.at(-1)?.meta;
        undoingInsertion = meta?.has(shown) === true;
        fillTarget = meta?.get(texts);
        try {
          restoreFormatHistory();
          return !!history.undo();
        } finally {
          undoingInsertion = false;
          fillTarget = undefined;
        }
      },
      redo() {
        if (!history || !writable()) return false;
        fillTarget = history.redoStack.at(-1)?.meta.get(texts);
        try {
          return !!history.redo();
        } finally {
          fillTarget = undefined;
        }
      },
      canUndo: () => !!ctx && !failure && !!history?.canUndo(),
      canRedo: () => !!ctx && !failure && !!history?.canRedo(),
      destroy() {
        disconnect();
        history?.destroy();
      },
    };
  }
  return {
    createYjsCollaborationExtension: ({ document, expectedIdentity, ...options }) =>
      core.createCollaborationExtension({ adapter: () => adapter(document, expectedIdentity, options) }),
  };
}
