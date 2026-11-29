import { mount } from 'svelte';
import 'fountainjs-editor/styles.css';
import HandoffForm from './HandoffForm.svelte';

mount(HandoffForm, { target: document.querySelector('#app') });
