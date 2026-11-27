import { defineComponent, h, ref, resolveComponent } from 'vue';
import { setMark, unsetMark } from '../../src/core';
import { fieldRGB } from './colors';

export const FieldColorControl = defineComponent({
  props: { editor: Object, foreground: Boolean, current: String, mixed: Boolean, disabled: Boolean },
  setup(props) {
    const menu = resolveComponent('v-menu');
    const icon = resolveComponent('v-icon');
    const picker = resolveComponent('interface-select-color');
    const open = ref(false);
    const draft = ref(null);
    function apply(value) {
      if (props.disabled || !props.editor.editable) return;
      draft.value = value;
      const mark = props.foreground ? 'text_color' : 'highlight';
      if (!value) { unsetMark(props.editor, mark); return; }
      if (!/^#[0-9a-f]{6}$/i.test(value)) return;
      const color = value.toLowerCase();
      setMark(props.editor, mark, { color, fieldColor: fieldRGB(color) });
    }
    return function render() {
      const label = this.$t('wysiwyg_options.' + (props.foreground ? 'forecolor' : 'backcolor'));
      return h(menu, { placement: 'bottom-start', showArrow: true, closeOnContentClick: false,
        modelValue: open.value, disabled: props.disabled, 'onUpdate:modelValue': value => {
          if (value) draft.value = props.current ?? null;
          open.value = value;
        },
      }, {
        activator: ({ toggle }) => h('button', { type: 'button', title: label, 'aria-label': label,
          'aria-expanded': open.value, disabled: props.disabled,
          onMousedown: event => event.preventDefault(), onClick: toggle,
        }, [h(icon, { name: props.foreground ? 'format_color_text' : 'format_color_fill', small: true,
          style: props.current && { color: props.current } })]),
        default: () => h('div', { class: 'fountain-directus-color-picker' }, [
          h(picker, { width: 'full', value: draft.value, disabled: props.disabled,
            placeholder: props.mixed ? 'Mixed colors' : undefined, onInput: apply }),
        ]),
      });
    };
  },
});
