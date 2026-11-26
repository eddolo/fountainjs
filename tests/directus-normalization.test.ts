// @vitest-environment jsdom
import { createApp, defineComponent, h, nextTick, reactive } from 'vue';
import { expect, it, vi } from 'vitest';

it('invalidates conversion consent when the stored HTML, item or permission changes', async () => {
  vi.stubGlobal('__FOUNTAIN_DIRECTUS_BUILD__', 'normalization-test');
  // @ts-expect-error The Directus extension is distributed as JavaScript.
  const { default: extension } = await import('../integrations/directus/interface.js');
  const props = reactive({ collection: 'briefs', primaryKey: 1, field: 'body', disabled: false, value: '<marquee>Original</marquee>' });
  const onInput = vi.fn();
  const app = createApp({ setup: () => () => h(extension.component, { ...props, onInput }) });
  app.component('v-button', defineComponent({ setup: (_, { slots }) => () => h('button', slots.default?.()) }));
  app.component('v-drawer', defineComponent({ setup: (_, { slots }) => () =>
    h('section', [slots.default?.(), slots['actions:primary']?.()]) }));
  app.component('v-icon', defineComponent({ setup: () => () => h('span') }));
  const host = document.body.appendChild(document.createElement('div'));
  const button = (label: string) => [...host.querySelectorAll('button')].find(el => el.textContent === label);
  async function click(label: string) {
    const target = button(label);
    expect(target).toBeDefined();
    target!.click();
    await nextTick();
  }
  try {
    app.mount(host);
    await click('Review visual editing changes');
    props.value = '<marquee>Another author changed this</marquee>';
    await nextTick();
    expect(button('Use visual editor')).toBeUndefined();
    expect(host.querySelector('pre')?.textContent).toBe(props.value);
    await click('Review visual editing changes');
    await click('Use visual editor');
    expect(host.querySelector('.fountain-editor')?.textContent).toContain('Another author changed this');
    props.primaryKey = 2;
    await nextTick();
    expect(host.querySelector('.fountain-editor')).toBeNull();
    await click('Review visual editing changes');
    props.disabled = true;
    await nextTick();
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('pre')?.textContent).toBe(props.value);
    expect(onInput).not.toHaveBeenCalled();
  } finally {
    app.unmount();
    host.remove();
    vi.unstubAllGlobals();
  }
});
