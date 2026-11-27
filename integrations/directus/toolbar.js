import { computed, defineComponent, h, ref, resolveComponent } from 'vue';
import { canRedo, canUndo, deleteSelection, indentListItem, isMarkActive, outdentListItem, redo, selectAll, setBlockType, toggleList, toggleMark, toggleQuote, undo } from '../../src/index';
import { clipboardAction } from './clipboard';
import { FieldTableControl } from './table-control';
import { FieldDateTimeControl } from './date-time';
import { FieldColorControl } from './color-control';
import { fontFamilies, fontSizes } from './fonts';
import { getActiveTextStyle, setFontFamily, setFontSize, unsetFontFamily, unsetFontSize } from '../../src/text-style/commands';
import { canToggleCode, toggleFieldCode } from './code-block';
import { selectedBlockPaths } from '../../src/core/block-range';
import { alignmentChoices, alignmentKey, applyAlignment, selectedAlignmentBlocks } from './alignment';
import { applyDirection } from './direction';
import { insertPageBreak } from './page-break';
import { imageTarget } from './images';
import { mediaTarget } from './media';
import { insertHorizontalRule } from './horizontal-rule';
import { clearFormatting } from './clear-formatting';
import { linkSelection, writeLink } from './links';
import { useFountainState } from '../../src/vue';
import { toggleBlockWrapper } from '../../src/core/commands';
import { blockFormatActive, toggleBlockFormat } from './block-formats';

const marks = {
  bold: ['Bold', 'format_bold', 'strong'],
  italic: ['Italic', 'format_italic', 'em'],
  underline: ['Underline', 'format_underlined', 'underline'],
  strikethrough: ['Strikethrough', 'strikethrough_s', 'strike'],
  subscript: ['Subscript', 'subscript', 'subscript'],
  superscript: ['Superscript', 'superscript', 'superscript'],
  customInlineCode: ['Inline code', 'code', 'code'],
};
const actions = new Map(Object.entries(marks).map(([key, [label, icon, mark]]) => [key, {
  label, icon, run: editor => toggleMark(editor, mark), pressed: editor => isMarkActive(editor, mark),
}]));
actions.set('blockquote', {
  label: 'Block quote', icon: 'format_quote', run: editor => toggleQuote(editor, 'selection'),
  pressed: (_editor, blocks) => blocks.has('blockquote'),
});
actions.set('undo', { label: 'Undo', icon: 'undo', run: undo, available: canUndo });
actions.set('redo', { label: 'Redo', icon: 'redo', run: redo, available: canRedo });
const hasSelection = editor => !editor.state.selection.isCollapsed;
for (const [key, label] of [['copy', 'Copy'], ['cut', 'Cut'], ['paste', 'Paste']]) {
  actions.set(key, { label, icon: 'content_' + key, clipboard: true, available: key === 'paste' ? undefined : hasSelection });
}
actions.set('selectall', { label: 'Select all', icon: 'select_all', run: selectAll });
actions.set('remove', { label: 'Delete selection', icon: 'delete', run: deleteSelection, available: hasSelection });

for (let level = 1; level <= 6; level++) {
  const key = 'h' + level;
  actions.set(key, {
    label: 'Heading ' + level, icon: 'format_h' + level,
    run: (editor, active) => active ? setBlockType(editor, 'paragraph') : setBlockType(editor, 'heading', { level }),
    pressed: (_editor, blocks) => blocks.has(key),
  });
}
for (const [key, label, kind, icon] of [
  ['numlist', 'Numbered list', 'ordered', 'format_list_numbered'],
  ['bullist', 'Bulleted list', 'bullet', 'format_list_bulleted'],
]) {
  actions.set(key, {
    label, icon, run: editor => toggleList(editor, kind, 'list'), pressed: (_editor, blocks) => blocks.has(key),
  });
}

for (const [key, label, icon, command] of [
  ['indent', 'Indent list items', 'format_indent_increase', indentListItem],
  ['outdent', 'Outdent list items', 'format_indent_decrease', outdentListItem],
]) {
  actions.set(key, {
    label, icon, run: editor => command(editor),
    available: (editor, blocks) => (blocks.has('numlist') || blocks.has('bullist'))
      && editor.runCommandBatch(() => command(editor), { dryRun: true }),
  });
}

for (const [key, label, icon] of [
  ['ltr', 'Left-to-right text', 'format_textdirection_l_to_r'],
  ['rtl', 'Right-to-left text', 'format_textdirection_r_to_l'],
]) {
  actions.set(key, { label, icon, run: editor => applyDirection(editor, key),
    pressed: (_editor, blocks) => blocks.has(key) });
}

// Intersect the structures covering the selection. A caret only needs its own ancestors.
function selectedStructures({ doc, selection }) {
  const paths = selection.kind === 'text' && selection.isCollapsed
    ? [selection.path] : selectedBlockPaths(doc, selection);
  let common;
  for (const path of paths) {
    const keys = new Set();
    let node = doc;
    let direction;
    for (const index of path) {
      node = node.child(index);
      if (node.type.isBlock && node.attrs.dir) direction = node.attrs.dir;
      if (node.type.isBlock) keys.add(node.type.name);
      if (node.type.name === 'code_block') keys.add('customPre');
      if (node.type.name === 'heading') keys.add('h' + node.attrs.level);
      if (node.type.name === 'ordered_list') keys.add('numlist');
      if (node.type.name === 'bullet_list') keys.add('bullist');
    }
    if (direction) keys.add(direction);
    common = common ? new Set([...common].filter(key => keys.has(key))) : keys;
    if (!common.size) break;
  }
  return common ?? new Set();
}

actions.set('customImage', { label:'Image', icon:'image', available:editor => !!imageTarget(editor) });
actions.set('customMedia', { label:'Media', icon:'slideshow', available:editor => !!mediaTarget(editor),
  pressed:editor => !!mediaTarget(editor)?.attrs });
actions.set('customLink', {
  label: 'Link', icon: 'link', available: editor => !!linkSelection(editor),
  pressed: editor => !!linkSelection(editor)?.active,
});
actions.set('unlink', {
  label: 'Unlink', icon: 'link_off', available: editor => !!linkSelection(editor)?.active,
  run: editor => writeLink(editor, linkSelection(editor), null),
});
actions.set('code', { label: 'Edit HTML source', icon: 'html' });
actions.set('customPre', { label: 'Code block', icon: 'code_blocks', available: canToggleCode, run: toggleFieldCode,
  pressed: (_editor, blocks) => blocks.has('customPre') });
actions.set('hr', { label: 'Horizontal rule', icon: 'horizontal_rule', run: insertHorizontalRule });
actions.set('pagebreak', { label: 'Page break', icon: 'insert_page_break', run: insertPageBreak });
actions.set('table', { label: 'Table' });
actions.set('fontfamily', { label: 'Select Font' });
actions.set('fontsize', { label: 'Select Font Size' });
actions.set('forecolor', { label: 'Foreground Color' });
actions.set('backcolor', { label: 'Background Color' });
actions.set('insertdatetime', { label: 'Insert Date/Time' });
actions.set('removeformat', { label: 'Clear formatting', icon: 'format_clear', run: clearFormatting });
actions.set('fullscreen', { label: 'Full screen', icon: 'zoom_out_map' });
actions.set('visualaid', { label: 'View invisible elements', icon: 'border_clear' });

export const defaultToolbar = ['bold', 'italic', 'underline', 'h1', 'h2', 'h3', 'numlist', 'bullist', 'removeformat', 'blockquote', 'customLink', 'customImage', 'customMedia', 'hr', 'code', 'fullscreen'];
export const toolbarOption = {
  field: 'toolbar', name: 'Toolbar', type: 'json', schema: { default_value: defaultToolbar },
  meta: {
    interface: 'select-multiple-dropdown',
    options: { choices: [...Array.from(actions, ([value, action]) => ({ value, text: action.label })),
      { value: 'ltr rtl', text: '$t:wysiwyg_options.directionality' },
      ...Object.entries(alignmentChoices).map(([value, text]) => ({ value, text }))] },
  },
};

export const FieldToolbar = defineComponent({
  name: 'FountainDirectusToolbar',
  props: { editor: Object, buttons: Array, formats: Array, disabled: Boolean, fullscreen: Boolean, visualAid: Boolean, commentsEnabled: Boolean, showComments: Boolean },
  emits: ['refocus', 'source', 'link', 'image', 'media', 'fullscreen', 'visualaid', 'htmlcomments'],
  setup(props, { emit }) {
    const icon = resolveComponent('v-icon');
    const state = useFountainState(() => props.editor);
    const clipboardStatus = ref('');
    const structures = computed(() => state.value && selectedStructures(state.value));
    const alignedBlocks = computed(() => selectedAlignmentBlocks(state.value));
    const textStyle = computed(() => state.value && getActiveTextStyle(props.editor));
    // A peer can temporarily lock this field. Keep an author's existing tools
    // in place, while a field opened read-only starts without a toolbar.
    const showToolbar = computed(previous => !props.disabled || previous === true);
    return () => {
      const configured = (props.buttons ?? defaultToolbar).flatMap(key => key === 'ltr rtl' ? ['ltr', 'rtl'] : [key]);
      const styles = (props.formats ?? []).filter(format => !format.button);
      const contributed = new Map((props.formats ?? []).filter(format => format.button).map(format => [format.button, format]));
      const keys = [...new Set(configured)].filter(key => actions.has(key) || Object.hasOwn(alignmentChoices, key) || contributed.has(key));
      if (styles.length) keys.push('styles');
      if (props.commentsEnabled) keys.push('htmlcomments');
      const alignKeys = keys.filter(key => Object.hasOwn(alignmentChoices, key));
      if (!showToolbar.value || !keys.length || !state.value) return null;
      return h('div', { class: 'fountain-directus-toolbar', role: 'group', 'aria-label': 'Rich text formatting' },
        [...keys.map(key => {
          if (key === 'styles') {
            const choices = [];
            let group, items;
            for (const format of styles) {
              if (format.group && format.group !== group) {
                items = [];
                choices.push(h('optgroup', { label: format.group }, items));
              }
              group = format.group;
              (group ? items : choices).push(h('option', { value: format.name }, format.title));
            }
            const active = styles.find(format => format.block ? blockFormatActive(props.editor, format.block) : isMarkActive(props.editor, format.name));
            return h('select', { key, 'aria-label': 'Styles', title: 'Styles', disabled: props.disabled, value: '',
              onChange: ({ currentTarget }) => {
                const choice = currentTarget.value;
                currentTarget.value = '';
                const format = styles.find(format => format.name === choice);
                if (props.disabled || !format) return;
                if (format.block) toggleBlockFormat(props.editor, format.block);
                else toggleMark(props.editor, choice);
                emit('refocus');
              },
            }, [h('option', { value: '', disabled: true }, active?.title ?? 'Styles'), ...choices]);
          }
          if (key === 'forecolor' || key === 'backcolor') {
            const foreground = key === 'forecolor';
            const property = foreground ? 'color' : 'backgroundColor';
            return h(FieldColorControl, { key, editor: props.editor, disabled: props.disabled, foreground,
              current: textStyle.value[property], mixed: textStyle.value.mixed.includes(property) });
          }
          if (key === 'fontfamily' || key === 'fontsize') {
            const family = key === 'fontfamily';
            const property = family ? 'fontFamily' : 'fontSize';
            const choices = family ? fontFamilies : fontSizes;
            const mixed = textStyle.value.mixed.includes(property);
            const value = mixed ? 'mixed' : textStyle.value[property] ?? '';
            const label = actions.get(key).label;
            return h('select', { key, title: label, 'aria-label': label, value, disabled: props.disabled,
              onChange: event => {
                if (props.disabled) return;
                const choice = event.currentTarget.value;
                if (choice === '') (family ? unsetFontFamily : unsetFontSize)(props.editor);
                else if (choices.includes(choice)) (family ? setFontFamily : setFontSize)(props.editor, choice);
                emit('refocus');
              },
            }, [h('option', { value: '' }, family ? 'Default font' : 'Default size'),
              value && !choices.includes(value) && h('option', { value, disabled: true }, mixed ? 'Mixed' : value),
              ...choices.map(choice => h('option', { key: choice, value: choice, style: family ? { fontFamily: choice } : undefined },
                family ? choice.split(',')[0] : choice.slice(0, -2)))]);
          }
          if (key === 'insertdatetime') return h(FieldDateTimeControl, { key, editor: props.editor,
            disabled: props.disabled, onRefocus: () => emit('refocus') });
          if (key === 'table') return h(FieldTableControl, { key, editor: props.editor, state: state.value,
            disabled: props.disabled, onRefocus: () => emit('refocus') });
          if (alignKeys.includes(key)) {
            if (key !== alignKeys[0]) return null;
            const current = new Set(alignedBlocks.value.map(({ node }) => alignmentKey(node)));
            const value = current.size === 1 ? [...current][0] : '';
            return h('select', { key: 'alignment', 'aria-label': 'Text alignment', title: 'Text alignment',
              value: alignKeys.includes(value) ? value : '', disabled: props.disabled || !alignedBlocks.value.length,
              onChange: event => { applyAlignment(props.editor, event.target.value); emit('refocus'); },
            }, [h('option', { value: '', disabled: true }, 'Alignment'),
              ...alignKeys.map(value => h('option', { key: value, value }, alignmentChoices[value]))]);
          }
          const binding = contributed.get(key);
          const action = binding ? {
            label: binding.title, icon: 'extension',
            pressed: (editor, blocks) => binding.container ? blocks.has(binding.name) : isMarkActive(editor, binding.name),
            run: editor => binding.container ? toggleBlockWrapper(editor, binding.name) : toggleMark(editor, binding.name),
          } : key === 'htmlcomments' ? { label: 'Show HTML comments', icon: 'comment' } : actions.get(key);
          const pressed = key === 'htmlcomments' ? props.showComments : key === 'fullscreen' ? props.fullscreen : key === 'visualaid' ? props.visualAid : action.pressed?.(props.editor, structures.value);
          return h('button', {
            key, type: 'button', title: action.label, 'aria-label': action.label,
            'aria-pressed': pressed, disabled: props.disabled || (action.available && !action.available(props.editor, structures.value)),
            onMousedown: event => event.preventDefault(),
            onClick: async event => {
              clipboardStatus.value = '';
              if (action.clipboard) {
                const surface = event.currentTarget.closest('.fountain-directus-field')?.querySelector('.fountain-editor');
                emit('refocus');
                clipboardStatus.value = await clipboardAction(key, props.editor, surface);
                return;
              }
              if (key === 'fullscreen' || key === 'visualaid' || key === 'htmlcomments') { emit(key); return; }
              if (key === 'code') { emit('source'); return; }
              if (key === 'customImage') { emit('image'); return; }
              if (key === 'customMedia') { emit('media'); return; }
              if (key === 'customLink') { emit('link'); return; }
              action.run(props.editor, pressed);
              emit('refocus');
            },
          }, [h(icon, { name: action.icon, small: true })]);
        }), clipboardStatus.value && h('span', { role: 'status' }, clipboardStatus.value)]);
    };
  },
});
