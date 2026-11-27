import { computed, defineComponent, h, nextTick, resolveComponent, shallowRef, watch, watchEffect } from 'vue';
import { Schema, StarterKit } from '../../src/index';
import { pageBreakNode } from './page-break';
import { commentNodes, commentPlugin } from './html-comments';
import { createTableNodes, tableNodes } from './tables';
import { fieldCodeBlock, fieldCodeKeys } from './code-block';
import { fontFamily } from '../../src/extensions/marks/font-family';
import { fontSize } from '../../src/extensions/marks/font-size';
import { fieldFontOption } from './fonts';
import { fieldColors } from './colors';
import { buildFieldFormats, customFormatsOption } from './custom-formats';
import { withBlockFormats } from './block-formats';
import { legacyEmphasisMarks } from './legacy-emphasis';
import { FountainDocumentField } from '../../src/vue';
import { defaultToolbar, FieldToolbar, toolbarOption } from './toolbar';
import { createDirectusLink, directusLink, fieldLinkProtocols, linkSelection } from './links';
import { createImageNodes, imageNodes, imageTarget } from './images';
import { ImageDrawer } from './image-drawer';
import { createMediaNode, mediaNode, mediaTarget } from './media';
import { MediaDrawer } from './media-drawer';
import { LinkDrawer } from './link-drawer';
import { updateSourceText } from './source';
import { changedRegion } from './source-comparison';
import { RevisionField } from './revision-field';
import fieldCss from './field.css?inline';
import { directedTextBlocks, inspectFieldHTML, serializeField as serialize } from './field-html';
import { withContainerParagraphs } from './container-paragraphs';
import { directusContainerNode } from './wrapper-elements';
import { formLabelMarks, formNodes } from './form-elements';
import { styleTagNode, withInlineStyleMarks, withStyledContainers, withStyledTextBlock } from './inline-styles';

const fieldSchema = { ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...tableNodes, ...directedTextBlocks, ...imageNodes, code_block: fieldCodeBlock, directus_media:mediaNode, directus_page_break:pageBreakNode, html_container: directusContainerNode() }, marks: { ...StarterKit.schema.marks, ...fieldColors, link: directusLink, font_family: fontFamily, font_size: fontSize } };
function fieldRuntime(spec) {
  return { schema: new Schema(spec), config: { schema: spec, plugins: [
    ...(spec.nodes.html_block_comment ? [commentPlugin()] : []), fieldCodeKeys, ...StarterKit.plugins] } };
}
const defaultRuntime = fieldRuntime(fieldSchema);
const options = { ariaLabel: 'Rich text', className: 'richtext-content', attributes: { 'data-fountain-directus-build': __FOUNTAIN_DIRECTUS_BUILD__ } };

function fieldValue(doc, output) {
  const sole = doc.childCount === 1 ? doc.child(0) : null;
  const empty = sole?.type.name === 'paragraph' && sole.content.every(child => child.isText && child.text === '');
  return empty ? null : output ?? serialize(doc);
}

// Match the stock field's UTF-16 text count. Formatting and paragraph
// boundaries add nothing; a leaf such as a hard break occupies one character.
function fieldCharacters(node, schema) {
  if (node.type === 'text') return node.text.length;
  if (!schema.nodes[node.type].spec.content) return 1;
  return (node.content ?? []).reduce((count, child) => count + fieldCharacters(child, schema), 0);
}

export default {
  id: 'fountain-rich-text-html',
  name: 'Fountain rich text (evaluation)',
  icon: 'format_quote',
  types: ['text'],
  group: 'standard',
  options: ({ field }) => {
    const settings = field?.meta?.options ?? {};
    const bindings = buildFieldFormats(null, settings.extensions, settings.fountainMarks, settings.extensionOptions).choices;
    const choices = [...toolbarOption.meta.options.choices, ...bindings.map(binding => ({ value: binding.button, text: binding.title }))];
    return { standard: [
      { ...toolbarOption, meta: { ...toolbarOption.meta, options: { ...toolbarOption.meta.options, choices } } },
      fieldFontOption,
      { field: 'folder', name: '$t:folder', type: 'uuid', meta: { width: 'half', interface: 'system-folder',
        note: '$t:interfaces.input-rich-text-html.folder_note' } },
      { field: 'imageToken', name: '$t:interfaces.input-rich-text-html.imageToken', type: 'string',
        meta: { width: 'half', interface: 'input', note: '$t:interfaces.input-rich-text-html.imageToken_label' } },
      customFormatsOption,
      { field: 'extensions', name: 'Enabled rich-text extension IDs', type: 'json', meta: { interface: 'tags' } },
      ...(Array.isArray(settings.extensions) && settings.extensions.length ? [{
        field: 'extensionOptions', name: '$t:interfaces.input-rich-text-html.extension_options', type: 'json',
        meta: { width: 'full', interface: 'system-richtext-extension-options', options: { extensions: settings.extensions } },
      }] : []),
      { field: 'fountainMarks', name: 'Extension bindings', type: 'json',
        meta: { interface: 'input-code', options: { language: 'json' }, note: 'Map an enabled extension’s toolbar button to its inline mark or block container.' } },
    ], advanced: [{ field: 'softLength', name: '$t:soft_length', type: 'integer',
      meta: { width: 'half', interface: 'input', options: { min: 1, placeholder: '255' } } },
      { field: 'linkProtocols', name: '$t:interfaces.input-rich-text-html.link_protocols', type: 'csv',
        meta: { interface: 'system-link-protocols', note: '$t:interfaces.input-rich-text-html.link_protocols_note',
          options: { placeholder: '$t:interfaces.input-rich-text-html.link_protocols_placeholder' } } },
      { field: 'keepHtmlComments', name: '$t:interfaces.input-rich-text-html.keep_html_comments', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.keep_html_comments_note' } },
      { field: 'noContainerParagraphs', name: '$t:interfaces.input-rich-text-html.no_container_paragraphs', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.no_container_paragraphs_note',
          options: { label: '$t:interfaces.input-rich-text-html.do_not_wrap' } } },
      { field: 'keepWrapperElements', name: '$t:interfaces.input-rich-text-html.keep_wrapper_elements', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.keep_wrapper_elements_note' } },
      { field: 'keepLegacyAttributes', name: '$t:interfaces.input-rich-text-html.keep_legacy_attributes', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.keep_legacy_attributes_note' } },
      { field: 'keepFormElements', name: '$t:interfaces.input-rich-text-html.keep_form_elements', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.keep_form_elements_note' } },
      { field: 'keepInlineStyles', name: '$t:interfaces.input-rich-text-html.keep_inline_styles', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: 'Preserve supported inline styles and keep stylesheet tags as source.' } },
      { field: 'keepLegacyEmphasisTags', name: '$t:interfaces.input-rich-text-html.keep_legacy_emphasis_tags', type: 'boolean',
        schema: { default_value: false }, meta: { interface: 'boolean', width: 'half',
          note: '$t:interfaces.input-rich-text-html.keep_legacy_emphasis_tags_note' } }] };
  },
  component: defineComponent({
    name: 'FountainDirectusHTML',
    props: { toolbar: Array, extensions: Array, extensionOptions: [Object, String], fountainMarks: [Array, String], customFormats: [Array, String], font: String, folder: String, imageToken: String, value: String, disabled: Boolean, nonEditable: Boolean, comparisonMode: Boolean, autoSwitchToDraft: Boolean,
      comparisonSide: String, collection: String, primaryKey: [String, Number], field: String, softLength: Number, keepLegacyEmphasisTags: Boolean, linkProtocols: Array, keepHtmlComments: Boolean, noContainerParagraphs: Boolean, keepWrapperElements: Boolean, keepLegacyAttributes: Boolean, keepFormElements: Boolean, keepInlineStyles: Boolean },
    emits: ['input', 'setFieldValue'],
    setup(props, { emit }) {
      const drawer = resolveComponent('v-drawer');
      const button = resolveComponent('v-button');
      const field = shallowRef(null);
      const canEdit = computed(() => !props.disabled && !props.nonEditable && !props.comparisonMode);
      const formats = computed(() => buildFieldFormats(props.customFormats, props.extensions, props.fountainMarks, props.extensionOptions));
      const protocols = computed(() => fieldLinkProtocols(props.linkProtocols));
      const schemaKey = computed(() => JSON.stringify([formats.value.key, props.keepLegacyEmphasisTags, protocols.value,
        props.keepHtmlComments, props.noContainerParagraphs, props.keepWrapperElements, props.keepLegacyAttributes, props.keepFormElements, props.keepInlineStyles]));
      const runtime = computed(() => {
        if (!formats.value.choices.length && !props.keepLegacyEmphasisTags && !protocols.value.length
          && !props.keepHtmlComments && !props.noContainerParagraphs && !props.keepWrapperElements
          && !props.keepLegacyAttributes && !props.keepFormElements && !props.keepInlineStyles) return defaultRuntime;
        const nodes = { ...fieldSchema.nodes, ...createImageNodes(protocols.value, props.keepInlineStyles) };
        if (formats.value.choices.some(choice => choice.block)) Object.assign(nodes, withBlockFormats(nodes));
        if (props.keepInlineStyles) {
          Object.assign(nodes, withStyledContainers(nodes));
          nodes.paragraph = withStyledTextBlock(nodes.paragraph, 'paragraph');
          nodes.heading = withStyledTextBlock(nodes.heading, 'heading');
          nodes.directus_stylesheet = styleTagNode;
        }
        if (props.noContainerParagraphs || props.keepWrapperElements)
          nodes.paragraph = withContainerParagraphs(nodes.paragraph, props.noContainerParagraphs, props.keepWrapperElements);
        if (props.keepWrapperElements || props.keepInlineStyles)
          nodes.html_container = directusContainerNode(props.keepWrapperElements, props.keepInlineStyles);
        if (props.keepLegacyAttributes || props.keepInlineStyles)
          Object.assign(nodes, createTableNodes(props.keepLegacyAttributes, props.keepInlineStyles));
        if (props.keepLegacyAttributes || props.keepInlineStyles)
          nodes.directus_media = createMediaNode(props.keepLegacyAttributes, props.keepInlineStyles);
        const marks = { ...fieldSchema.marks, link: createDirectusLink(protocols.value),
          ...(props.keepLegacyEmphasisTags && legacyEmphasisMarks), ...formats.value.marks,
          ...(props.keepFormElements && formLabelMarks) };
        if (props.keepInlineStyles) Object.assign(marks, withInlineStyleMarks(marks));
        return fieldRuntime({ ...fieldSchema, marks,
          nodes: { ...nodes, ...formats.value.nodes,
            ...(props.keepHtmlComments && commentNodes), ...(props.keepFormElements && formNodes(protocols.value)) } });
      });
      // Directus echoes each input as HTML. Parsing our own echo can coalesce
      // adjacent text runs and look like an external replacement, clearing undo.
      let lastEmission;
      const projection = computed(() => inspectFieldHTML(props.value ?? '', runtime.value.schema));
      const revision = computed(() => props.comparisonMode && projection.value?.exact ? projection.value.doc : null);
      const reviewing = shallowRef(null);
      const accepted = shallowRef(null);
      const difference = computed(() => reviewing.value && changedRegion(props.value ?? '', fieldValue(reviewing.value.doc, reviewing.value.output) ?? ''));
      watch([() => props.collection, () => props.primaryKey, () => props.field, () => props.value, schemaKey, canEdit], () => {
        accepted.value = null;
        reviewing.value = null;
      }, { flush: 'sync' });
      const incoming = computed(() => {
        if (props.comparisonMode) return null;
        if (lastEmission?.key === schemaKey.value && props.value === lastEmission.html) return lastEmission.doc;
        lastEmission = undefined;
        const result = projection.value;
        return result && (result.exact || accepted.value === result) ? result.doc.toJSON() : null;
      });
      const draft = shallowRef(null);
      const remaining = computed(() => props.softLength > 0 && incoming.value
        ? props.softLength - fieldCharacters(incoming.value, runtime.value.schema) : null);
      const selectedImage = shallowRef(null);
      const selectedMedia = shallowRef(null);
      function openImage() {
        if (canEdit.value) selectedImage.value = imageTarget(field.value?.editor);
      }
      const linkRange = shallowRef(null);
      const fullscreen = shallowRef(false);
      const visualAid = shallowRef(false);
      const showComments = shallowRef(false);
      watch([() => props.collection, () => props.primaryKey, () => props.field, () => props.keepHtmlComments], () => { showComments.value = false; });
      watch(() => [props.collection, props.primaryKey, props.field], () => { fullscreen.value = false; visualAid.value = false; });
      watchEffect(() => {
        if (!canEdit.value || !incoming.value || !(props.toolbar ?? defaultToolbar).includes('fullscreen')) fullscreen.value = false;
        if (!canEdit.value || !incoming.value || !props.toolbar?.includes('visualaid')) visualAid.value = false;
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
        reviewing.value = null;
        original = props.value;
        beforeSourceInput = undefined;
        draft.value = original ?? '';
        error.value = '';
        if (!incoming.value && props.autoSwitchToDraft && props.field) {
          emit('setFieldValue', { field: props.field, value: original });
        }
      }
      function cancelSource() {
        draft.value = null;
        if (fullscreen.value) nextTick(() => field.value?.focus());
      }
      function applySource() {
        if (!canEdit.value || draft.value === null) return;
        if (props.value !== original) {
          error.value = 'The field changed while this drawer was open. Copy your edits, then reopen the source.';
          return;
        }
        if (draft.value !== (original ?? '')) {
          const value = draft.value || null;
          const editor = field.value?.editor;
          const result = editor && inspectFieldHTML(value ?? '', editor.state.schema);
          const next = result?.exact && result.doc;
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
        const doc = runtime.value.schema.nodeFromJSON(value);
        const html = fieldValue(doc);
        lastEmission = { html, doc: value, key: schemaKey.value };
        emit('input', html);
      }
      return () => h('div', { class: ['fountain-directus-field', { 'fountain-directus-fullscreen': fullscreen.value }], ...options.attributes,
        'data-field-font': props.font,
        'data-table-guides': visualAid.value || undefined,
        'data-show-comments': showComments.value || undefined,
        onClick: event => {
          if (canEdit.value && event.target.closest?.('.fountain-editor a[href] img')) event.preventDefault();
        },
        onKeydown: event => {
          if (fullscreen.value && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            fullscreen.value = false;
            field.value?.focus();
            return;
          }
          if (fullscreen.value && event.key === 'Tab' && !event.defaultPrevented && draft.value === null && !linkRange.value && !selectedImage.value && !selectedMedia.value) {
            const controls = event.currentTarget.querySelectorAll('.fountain-directus-toolbar :is(button, select, input):enabled, .fountain-editor[contenteditable="true"]');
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
            editor: field.value?.editor, buttons: props.toolbar, formats: formats.value.choices, disabled: !canEdit.value, fullscreen: fullscreen.value, visualAid: visualAid.value,
            onVisualaid: () => { visualAid.value = !visualAid.value; nextTick(() => field.value?.focus()); },
            commentsEnabled: props.keepHtmlComments, showComments: showComments.value,
            onHtmlcomments: () => { showComments.value = !showComments.value; nextTick(() => field.value?.focus()); },
            onFullscreen: () => { fullscreen.value = !fullscreen.value; nextTick(() => field.value?.focus()); },
            onRefocus: () => field.value?.focus(), onSource: openSource, onLink: openLink, onImage: openImage,
            onMedia: () => { if (canEdit.value) selectedMedia.value = mediaTarget(field.value?.editor); },
          }),
          h(FountainDocumentField, {
            key: schemaKey.value, ref: field, config: runtime.value.config, options, modelValue: incoming.value, readOnly: !canEdit.value, 'onUpdate:modelValue': publish,
          }),
          remaining.value !== null && h('span', {
            class: ['fountain-directus-remaining', { warning: remaining.value < props.softLength * 0.1, danger: remaining.value < props.softLength * 0.05 }],
            title: 'Characters remaining',
          }, String(remaining.value)),
        ] : [
          h('div', { class: 'fountain-directus-stored' }, [
            canEdit.value && h('p', 'This HTML contains markup that the visual editor cannot preserve.'),
            h('pre', props.value ?? ''),
            canEdit.value && h(button, { small: true, onClick: openSource }, () => 'Edit HTML source'),
            canEdit.value && projection.value && h(button, { small: true, secondary: true,
              onClick: () => { reviewing.value = projection.value; } }, () => 'Review visual editing changes'),
          ]),
        ]),
        canEdit.value && reviewing.value && h(drawer, {
          title: 'Review visual editing changes', icon: 'difference', modelValue: true,
          onCancel: () => { reviewing.value = null; },
          'onUpdate:modelValue': open => { if (!open) reviewing.value = null; },
        }, {
          default: () => h('div', { class: 'fountain-directus-source' }, [
            h('p', 'Switching to visual editing uses the HTML shown below. The original stays stored until you edit and save the item.'),
            h('h3', 'Stored HTML'), h('pre', [difference.value.prefix, h('mark', { class: 'fountain-source-before' }, difference.value.original), difference.value.suffix]),
            h('h3', 'HTML for visual editing'), h('pre', [difference.value.prefix, h('mark', { class: 'fountain-source-after' }, difference.value.replacement), difference.value.suffix]),
            !fieldValue(reviewing.value.doc, reviewing.value.output) && h('p', 'The resulting field will be empty.'),
            h(button, { secondary: true, onClick: openSource }, () => 'Edit HTML source'),
          ]),
          'actions:primary': () => h(button, { small: true, onClick: () => {
            if (canEdit.value && reviewing.value === projection.value) accepted.value = reviewing.value;
            reviewing.value = null;
            nextTick(() => field.value?.focus());
          } }, () => 'Use visual editor'),
        }),
        canEdit.value && selectedImage.value && h(ImageDrawer, {
          editor:field.value?.editor, target:selectedImage.value, folder:props.folder, imageToken:props.imageToken,
          onClose:() => { selectedImage.value = null; nextTick(() => field.value?.focus()); },
        }),
        canEdit.value && selectedMedia.value && h(MediaDrawer, {
          editor:field.value?.editor, target:selectedMedia.value, folder:props.folder, imageToken:props.imageToken,
          onClose:() => { selectedMedia.value = null; nextTick(() => field.value?.focus()); },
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
