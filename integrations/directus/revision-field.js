import { computed, defineComponent, h, shallowReactive, shallowRef, watch } from 'vue';
import { createEditor, Decoration, EditorState, nodeRangeAtPath, Plugin } from '../../src/core';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { compareVersionDocuments } from '../../src/versions/diff';
import { versionContentFingerprint } from '../../src/versions/model';
import { FountainEditor } from '../../src/vue';

// Directus supplies each interface with one side. Pair only fields mounted in
// the same comparison dialog for the same collection, record and field.
const dialogs = new WeakMap();
const words = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

function endpoint(id, doc) {
  return { id, label: id, contentFingerprint: versionContentFingerprint(doc.toJSON()) };
}

function pairFor(dialog, key) {
  let fields = dialogs.get(dialog);
  if (!fields) dialogs.set(dialog, fields = new Map());
  if (!fields.has(key)) {
    const documents = shallowReactive({});
    const changes = computed(() => {
      const { base, incoming } = documents;
      if (!base || !incoming) return [];
      try {
        return compareVersionDocuments(base, incoming, endpoint('base', base), endpoint('incoming', incoming)).changes;
      } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
      }
    });
    fields.set(key, { documents, changes });
  }
  return fields;
}

function decorations(doc, side, changes) {
  const base = side === 'base';
  const attrs = { class: base ? 'comparison-diff--removed' : 'comparison-diff--added' };
  const ranges = [];
  for (const change of changes) {
    const path = base ? change.beforePath : change.afterPath;
    if (!path?.length) continue;
    const node = getNodeAtPath(doc, path);
    const { from, to } = nodeRangeAtPath(doc, path);
    if (!node.isText) {
      ranges.push(Decoration.node(from, to, attrs));
      continue;
    }
    let start = (base ? change.beforeFrom : change.afterFrom) ?? 0;
    let end = (base ? change.beforeTo : change.afterTo) ?? node.text.length;
    if (start === end) continue;
    const segments = words?.segment(node.text);
    const first = segments?.containing(start);
    const last = segments?.containing(end - 1);
    if (first?.isWordLike) start = first.index;
    if (last?.isWordLike) end = last.index + last.segment.length;
    ranges.push(Decoration.inline(from + start, from + end, attrs));
  }
  return ranges;
}

export const RevisionField = defineComponent({
  props: { doc: Object, side: String, fieldKey: String, options: Object },
  setup(props) {
    const root = shallowRef(null);
    const pair = shallowRef(null);
    const editor = shallowRef(null);
    watch([root, () => props.fieldKey, () => props.side, () => props.doc], ([el, key, side, doc], _, cleanup) => {
      const dialog = el?.closest('.comparison-modal');
      if (!dialog || !['base', 'incoming'].includes(side)) return;
      const fields = pairFor(dialog, key);
      const entry = fields.get(key);
      pair.value = entry;
      entry.documents[side] = doc;
      cleanup(() => {
        pair.value = null;
        if (entry.documents[side] === doc) delete entry.documents[side];
        if (!entry.documents.base && !entry.documents.incoming) fields.delete(key);
      });
    }, { flush: 'post' });
    const changes = computed(() => pair.value ? pair.value.changes.value : []);
    watch([() => props.doc, changes], ([doc, differences], _, cleanup) => {
      const painted = differences ? decorations(doc, props.side, differences) : [];
      const plugin = new Plugin({ filterTransaction: tx => !tx.docChanged, props: { decorations: () => painted } });
      const state = EditorState.create({ schema: doc.type.schema, doc, plugins: [plugin] });
      const current = createEditor({ state, editable: false });
      editor.value = current;
      cleanup(() => current.destroy());
    }, { immediate: true });
    return () => h('div', {ref: root}, [
      changes.value === null && h('p', 'This revision exceeds the inline comparison limit.'),
      h(FountainEditor, { editor: editor.value, options: props.options }),
    ]);
  },
});
