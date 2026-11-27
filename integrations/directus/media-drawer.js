import { defineComponent, h, inject, ref, resolveComponent } from 'vue';
import { isMediaSource, parseMediaEmbed, saveMedia } from './media';
import { withAssetToken } from './asset-token';

export const MediaDrawer = defineComponent({
  name: 'FountainDirectusMediaDrawer',
  props: { editor: Object, target: { type:Object, required:true }, folder: String, imageToken: String },
  emits: ['close'],
  setup(props, { emit }) {
    const drawer = resolveComponent('v-drawer'), upload = resolveComponent('v-upload'), button = resolveComponent('v-button');
    const api = inject('api');
    const root = new URL(api.defaults.baseURL, window.location.origin);
    const previewSource = src => withAssetToken(src, root, props.imageToken);
    const form = ref(props.target.attrs ? { ...props.target.attrs } : null);
    const mode = ref('Media');
    const markup = ref('');
    const message = ref('');
    const close = () => emit('close');
    const mediaSpec = () => props.editor?.state.schema.nodes.directus_media.spec;
    const keepLegacy = () => mediaSpec()?.keepLegacyMediaAttributes;
    const keepStyles = () => !!mediaSpec()?.attrs.directusMediaStyle;
    function select(file) {
      const tag = file?.type?.split('/')[0];
      if (!['audio','video'].includes(tag)) { message.value = 'Choose an audio or video file.'; return; }
      const asset = new URL(root.pathname.replace(/\/?$/, '/') + 'assets/' + encodeURIComponent(file.id), root);
      form.value = { tag, src:previewSource(asset.href), type:file.type, width:file.width ?? 300, height:file.height ?? 150,
        controls:true, loop:false };
      message.value = '';
    }
    function apply() {
      const attrs = mode.value === 'Embed' ? parseMediaEmbed(markup.value, keepLegacy(), keepStyles()) : form.value;
      if (mode.value === 'Embed' && !attrs) {
        message.value = 'Paste an audio, video or iframe with a supported source and dimensions. For additional sources, captions or other markup, use Edit HTML source.';
        return;
      }
      if (attrs && saveMedia(props.editor, props.target, attrs)) close();
      else message.value = 'Check the source and dimensions. If the document changed, reopen Media.';
    }
    function dimension(label, key) {
      return h('label', [label, h('input', {type:'number', min:0, value:form.value[key],
        onInput:({target}) => { form.value[key] = target.value === '' ? null : target.valueAsNumber; }})]);
    }
    return () => h(drawer, { title:'Media', icon:'slideshow', modelValue:true, onCancel:close, onApply:apply,
      'onUpdate:modelValue':open => { if (!open) close(); } }, {
      sidebar:() => h('div', {class:'fountain-directus-media-modes', role:'group', 'aria-label':'Media input'}, ['Media','Embed'].map(label =>
        h(button, {secondary:mode.value !== label, 'aria-pressed':mode.value === label,
          onClick:() => { mode.value = label; message.value = ''; }}, () => label))),
      default:() => h('div', {class:'fountain-directus-image-form'}, [
        ...(mode.value === 'Embed' ? [h('label', ['Embed markup', h('textarea', {rows:7, spellcheck:false, value:markup.value,
          onInput:event => { markup.value = event.target.value; message.value = ''; }})])] : form.value ? [
          isMediaSource(form.value.src, form.value.tag, keepLegacy() || keepStyles()) && (form.value.tag === 'iframe'
            ? h('iframe', {src:previewSource(form.value.src), title:form.value.frameOptions.title || 'Embedded media', sandbox:'', referrerpolicy:'no-referrer', tabindex:-1})
            : h(form.value.tag, {src:previewSource(form.value.src), controls:true, preload:'metadata', style:{maxWidth:'100%'}})),
          h('label', ['Source', h('input', {type:'text', value:form.value.src, onInput:event => { form.value.src = event.target.value; }})]),
          dimension('Width','width'), dimension('Height','height'),
          ...(form.value.tag === 'iframe' ? [] : [['controls','Playback controls'],['loop','Loop']]).map(([key,label]) => h('label', [
            h('input', {type:'checkbox', checked:form.value[key], onChange:event => { form.value[key] = event.target.checked; }}), label])),
        ] : [h(upload, {multiple:false, fromLibrary:true, fromUrl:true, accept:'audio/*,video/*', folder:props.folder,
          filter:{_or:[{type:{_starts_with:'audio/'}},{type:{_starts_with:'video/'}}]}, onInput:select})]),
        message.value && h('p', {role:'alert'}, message.value),
      ]),
      'actions:primary':() => h(button, {small:true, disabled:mode.value === 'Embed' ? !markup.value.trim() : !form.value, onClick:apply}, () => 'Save Media'),
    });
  },
});
