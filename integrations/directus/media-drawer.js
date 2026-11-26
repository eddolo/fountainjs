import { defineComponent, h, inject, ref, resolveComponent } from 'vue';
import { isMediaSource, saveMedia } from './media';

export const MediaDrawer = defineComponent({
  name: 'FountainDirectusMediaDrawer',
  props: { editor: Object, target: { type:Object, required:true }, folder: String },
  emits: ['close'],
  setup(props, { emit }) {
    const drawer = resolveComponent('v-drawer'), upload = resolveComponent('v-upload'), button = resolveComponent('v-button');
    const api = inject('api');
    const form = ref(props.target.attrs ? { ...props.target.attrs } : null);
    const message = ref('');
    const close = () => emit('close');
    function select(file) {
      const tag = file?.type?.split('/')[0];
      if (!['audio','video'].includes(tag)) { message.value = 'Choose an audio or video file.'; return; }
      const root = new URL(api.defaults.baseURL, window.location.origin);
      root.pathname = root.pathname.replace(/\/?$/, '/') + 'assets/' + encodeURIComponent(file.id);
      form.value = { tag, src:root.href, type:file.type, width:file.width ?? 300, height:file.height ?? 150,
        controls:true, loop:false };
      message.value = '';
    }
    function apply() {
      if (form.value && saveMedia(props.editor, props.target, form.value)) close();
      else message.value = 'Check the source and dimensions. If the document changed, reopen Media.';
    }
    function dimension(label, key) {
      return h('label', [label, h('input', {type:'number', min:0, value:form.value[key],
        onInput:({target}) => { form.value[key] = target.value === '' ? null : target.valueAsNumber; }})]);
    }
    return () => h(drawer, { title:'Media', icon:'slideshow', modelValue:true, onCancel:close, onApply:apply,
      'onUpdate:modelValue':open => { if (!open) close(); } }, {
      default:() => h('div', {class:'fountain-directus-image-form'}, [
        ...(form.value ? [
          isMediaSource(form.value.src) && h(form.value.tag, {src:form.value.src, controls:true, preload:'metadata', style:{maxWidth:'100%'}}),
          h('label', ['Source', h('input', {type:'text', value:form.value.src, onInput:event => { form.value.src = event.target.value; }})]),
          dimension('Width','width'), dimension('Height','height'),
          ...[['controls','Playback controls'],['loop','Loop']].map(([key,label]) => h('label', [
            h('input', {type:'checkbox', checked:form.value[key], onChange:event => { form.value[key] = event.target.checked; }}), label])),
        ] : [h(upload, {multiple:false, fromLibrary:true, fromUrl:true, accept:'audio/*,video/*', folder:props.folder,
          filter:{_or:[{type:{_starts_with:'audio/'}},{type:{_starts_with:'video/'}}]}, onInput:select})]),
        message.value && h('p', {role:'alert'}, message.value),
      ]),
      'actions:primary':() => h(button, {small:true, disabled:!form.value, onClick:apply}, () => 'Save Media'),
    });
  },
});
