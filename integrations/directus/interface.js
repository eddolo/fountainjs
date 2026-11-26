import { computed, defineComponent, h, nextTick, resolveComponent, shallowRef, watch, watchEffect } from 'vue';
import { HTMLImporter, Schema, StarterKit } from '../../src/index';
import { FountainDocumentField } from '../../src/vue';
import { defaultToolbar, FieldToolbar, toolbarOption } from './toolbar';
import { directusLink, linkSelection } from './links';
import { imageNodes, imageTarget } from './images';
import { ImageDrawer } from './image-drawer';
import { LinkDrawer } from './link-drawer';
import { updateSourceText } from './source';
import { RevisionField } from './revision-field';
import fieldCss from './field.css?inline';
import { directedTextBlocks, serializeField as serialize } from './field-html';

const fieldSchema = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...directedTextBlocks, ...imageNodes }, marks: { ...StarterKit.schema.marks, link: directusLink } };
const schema = new Schema(fieldSchema);
const config = { schema: fieldSchema, plugins: StarterKit.plugins };
const options = { ariaLabel: 'Rich text', attributes: { 'data-fountain-directus-build': __FOUNTAIN_DIRECTUS_BUILD__ } };

function exactDocument(html, targetSchema = schema) {
  try {
    const doc = HTMLImporter.parse(html, targetSchema);
    return !html || serialize(doc) === html ? doc : null;
  } catch {
    return null;
  }
}

export default {
  id: 'fountain-rich-text-html',
  name: 'Fountain rich text (evaluation)',
  icon: 'format_quote',
  types: ['text'],
  group: 'standard',
  options: [toolbarOption],
  component: defineComponent({
    name: 'FountainDirectusHTML',
    props: { toolbar: Array, folder: String, value: String, disabled: Boolean, nonEditable: Boolean, comparisonMode: Boolean,
      comparisonSide: String, collection: String, primaryKey: [String, Number], field: String },
    emits: ['input'],
    setup(props, { emit }) {
      const drawer = resolveComponent('v-drawer');
      const button = resolveComponent('v-button');
      const field = shallowRef(null);
      const canEdit = computed(() => !props.disabled && !props.nonEditable && !props.comparisonMode);
      // Directus echoes each input as HTML. Parsing our own echo can coalesce
      // adjacent text runs and look like an external replacement, clearing undo.
      let lastEmission;
      const revision = computed(() => props.comparisonMode ? exactDocument(props.value ?? '') : null);
      const incoming = computed(() => {
        if (props.comparisonMode) return null;
        if (lastEmission && props.value === lastEmission.html) return lastEmission.doc;
        lastEmission = undefined;
        return exactDocument(props.value ?? '')?.toJSON();
      });
      const draft = shallowRef(null);
      const selectedImage = shallowRef(null);
      function openImage() {
        if (canEdit.value) selectedImage.value = imageTarget(field.value?.editor);
      }
      const linkRange = shallowRef(null);
      const fullscreen = shallowRef(false);
      watch(() => [props.collection, props.primaryKey, props.field], () => { fullscreen.value = false; });
      watchEffect(() => {
        if (!canEdit.value || !incoming.value || !(props.toolbar ?? defaultToolbar).includes('fullscreen')) fullscreen.value = false;
      });
      watchEffect(onCleanup => {
        if (!fullscreen.value) return;
        const escape = event => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.target.closest?.('.v-drawer, [role="dialog"]') ||
              draft.value !== null || linkRange.value || selectedImage.value) return;
          fullscreen.value = false;
          field.value?.focus();
        };
        window.addEventListener('keydown', escape);
        onCleanup(() => window.removeEventListener('keydown', escape));
      });
      function openLink() {
        if (canEdit.value) linkRange.value = linkSelection(field.value?.editor);
      }
      function closeLink() {
        linkRange.value = null;
        nextTick(() => field.value?.focus());
      }
      let original, beforeSourceInput, applying = false;
      const error = shallowRef('');

      function openSource() {
        if (!canEdit.value) return;
        original = props.value;
        beforeSourceInput = undefined;
        draft.value = original ?? '';
        error.value = '';
      }
      function cancelSource() { draft.value = null; }
      function applySource() {
        if (!canEdit.value || draft.value === null) return;
        if (props.value !== original) {
          error.value = 'The field changed while this drawer was open. Copy your edits, then reopen the source.';
          return;
        }
        if (draft.value !== (original ?? '')) {
          const value = draft.value || null;
          const editor = field.value?.editor;
          const next = editor && exactDocument(value ?? '', editor.state.schema);
          if (next && !next.eq(editor.state.doc)) {
            applying = true;
            try {
              if (!editor.dispatch(editor.createTransaction().replaceDocument(next))) {
                error.value = 'The editor could not apply this change.';
                return;
              }
            } finally { applying = false; }
          }
          lastEmission = undefined;
          emit('input', value);
        }
        cancelSource();
      }
      function publish(value) {
        if (applying || !canEdit.value) return;
        const doc = schema.nodeFromJSON(value);
        const sole = doc.childCount === 1 ? doc.child(0) : null;
        const empty = sole?.type.name === 'paragraph' &&
          sole.content.every(child => child.isText && child.text === '');
        const html = empty ? null : serialize(doc);
        lastEmission = { html, doc: value };
        emit('input', html);
      }
      return () => h('div', { class: ['fountain-directus-field', { 'fountain-directus-fullscreen': fullscreen.value }], ...options.attributes,
        onClick: event => {
          if (canEdit.value && event.target.closest?.('.fountain-editor a[href] img')) event.preventDefault();
        },
        onKeydown: event => {
          if (fullscreen.value && event.key === 'Tab' && !event.defaultPrevented && draft.value === null && !linkRange.value && !selectedImage.value) {
            const controls = event.currentTarget.querySelectorAll('.fountain-directus-toolbar button:enabled, .fountain-editor[contenteditable="true"]');
            const first = controls[0], last = controls[controls.length - 1];
            if (first && (event.shiftKey ? event.target === first : event.target === last)) {
              event.preventDefault();
              (event.shiftKey ? last : first).focus();
            }
          }
          if (canEdit.value && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' &&
              event.target.closest('.fountain-editor') && (props.toolbar ?? defaultToolbar).includes('customLink')) {
            event.preventDefault();
            openLink();
          }
        },
      }, [
        h('style', fieldCss),
        ...(revision.value ? [
          h(RevisionField, { doc: revision.value, side: props.comparisonSide, options,
            fieldKey: JSON.stringify([props.collection, props.primaryKey, props.field]) }),
        ] : incoming.value ? [
          !props.nonEditable && h(FieldToolbar, {
            key: JSON.stringify([props.collection, props.primaryKey, props.field]),
            editor: field.value?.editor, buttons: props.toolbar, disabled: !canEdit.value, fullscreen: fullscreen.value,
            onFullscreen: () => { fullscreen.value = !fullscreen.value; nextTick(() => field.value?.focus()); },
            onRefocus: () => field.value?.focus(), onSource: openSource, onLink: openLink, onImage: openImage,
          }),
          h(FountainDocumentField, {
            ref: field, config, options, modelValue: incoming.value, readOnly: !canEdit.value, 'onUpdate:modelValue': publish,
          }),
        ] : [
          h('div', { class: 'fountain-directus-stored' }, [
            canEdit.value && h('p', 'This HTML contains markup that the visual editor cannot preserve.'),
            h('pre', props.value ?? ''),
            canEdit.value && h(button, { small: true, onClick: openSource }, () => 'Edit HTML source'),
          ]),
        ]),
        canEdit.value && selectedImage.value && h(ImageDrawer, {
          editor:field.value?.editor, target:selectedImage.value, folder:props.folder,
          onClose:() => { selectedImage.value = null; nextTick(() => field.value?.focus()); },
        }),
        canEdit.value && linkRange.value && h(LinkDrawer, {
          editor: field.value?.editor, range: linkRange.value, onClose: closeLink,
        }),
        canEdit.value && draft.value !== null && h(drawer, {
          title: 'Edit HTML source', icon: 'html', modelValue: true,
          onApply: applySource, onCancel: cancelSource,
          'onUpdate:modelValue': open => { if (!open) cancelSource(); },
        }, {
          default: () => h('div', { class: 'fountain-directus-source' }, [
            h('label', ['HTML source', h('textarea', {
              value: draft.value.replace(/\r\n?/g, '\n'), spellcheck: false, autocapitalize: 'off',
              onBeforeinput: event => { beforeSourceInput = event.target.selectionStart; },
              onInput: ({ target }) => {
                draft.value = updateSourceText(draft.value, target.value, beforeSourceInput, target.selectionStart);
                beforeSourceInput = undefined;
              },
            })]),
            error.value && h('p', { role: 'alert' }, error.value),
          ]),
          'actions:primary': () => h(button, { small: true, onClick: applySource }, () => 'Apply source'),
        }),
      ]);
    },
  }),
};
