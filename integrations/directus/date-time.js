import { defineComponent, h } from 'vue';
import { insertText } from '../../src/index';

const formats = ['date', 'time', 'datetime', 'locale'];
const pad = value => String(value).padStart(2, '0');

function timestamp(format, now, locale) {
  if (format === 'locale') return now.toLocaleString(locale);
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(':');
  if (format === 'date') return date;
  if (format === 'time') return time;
  return date + ' ' + time;
}

export const FieldDateTimeControl = defineComponent({
  props: { editor: Object, disabled: Boolean },
  emits: ['refocus'],
  render() {
    const label = this.$t('wysiwyg_options.insertdatetime');
    return h('select', {
      'aria-label': label, title: label, disabled: this.disabled,
      onChange: event => {
        const control = event.currentTarget;
        const format = control.value;
        control.value = '';
        if (this.disabled || !formats.includes(format)) return;
        insertText(this.editor, timestamp(format, new Date(), this.$i18n.locale));
        this.$emit('refocus');
      },
    }, [h('option', { value: '', disabled: true, selected: true }, label),
      ...formats.map(value => h('option', { value }, this.$t('wysiwyg_options.insertdatetime_' + value)))]);
  },
});
