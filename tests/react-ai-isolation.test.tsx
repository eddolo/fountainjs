/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AIController, AIConversationController, AIGeneratedMediaController, CoreSchemaSpec,
  createEditor, createAIAdapter, createAIConversationAdapter, createAIGeneratedMediaAdapter,
  InMemoryAIConversationStore,
} from '../src';
import { FountainAIConversation, FountainAIGeneratedMedia, FountainAIReview } from '../src/react';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mount = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  document.body.append(mount);
  root = createRoot(mount);
});
afterEach(() => {
  act(() => root.unmount());
  mount.remove();
});

function type(value: string) {
  const field = mount.querySelector('input,textarea')!;
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('keeps instructions through rerenders but never sends them through the next review controller', async () => {
  const editor = createEditor({ schema: CoreSchemaSpec,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft' }] }] },
  });
  const transform = vi.fn(async () => 'Rewrite');
  const first = new AIController(editor, createAIAdapter(transform));
  const second = new AIController(editor, createAIAdapter(transform));
  act(() => root.render(<FountainAIReview controller={first} />));
  type('Private instruction');
  act(() => root.render(<FountainAIReview controller={first} title="Edited" />));
  expect(mount.querySelector('input')?.value).toBe('Private instruction');
  act(() => root.render(<FountainAIReview controller={second} />));
  await act(async () => mount.querySelector('button')!.click());
  expect(transform).toHaveBeenCalledOnce();
  expect(JSON.stringify(transform.mock.calls[0])).not.toContain('Private instruction');
  editor.destroy();
});

it('uses the new media defaults when the generator changes', () => {
  const generator = () => new AIGeneratedMediaController({
    adapter: createAIGeneratedMediaAdapter(async () => { throw new Error('Unexpected generation'); }),
  });
  const accept = async () => true;
  act(() => root.render(<FountainAIGeneratedMedia controller={generator()} onAccept={accept} />));
  type('Confidential design');
  act(() => root.render(<FountainAIGeneratedMedia controller={generator()} onAccept={accept}
    initialKind="audio" initialPrompt="Read aloud" />));
  expect(mount.querySelector('textarea')?.value).toBe('Read aloud');
  expect(mount.querySelector('select')?.value).toBe('audio');
  expect(mount.textContent).not.toContain('Confidential design');
});

it('isolates unsent drafts and clear confirmation across threads with the same ID', async () => {
  const chat = () => new AIConversationController({
    threadId: 'shared-name', store: new InMemoryAIConversationStore(), autoLoad: false,
    adapter: createAIConversationAdapter(async () => 'Reply'),
  });
  const first = chat(), second = chat();
  await first.send('One');
  await second.send('Two');
  await act(async () => root.render(<FountainAIConversation controller={first} />));
  type('Unsent notes');
  act(() => mount.querySelector<HTMLButtonElement>('button[type="button"]')!.click());
  expect(mount.textContent).toContain('Confirm clear');
  await act(async () => root.render(<FountainAIConversation controller={second} />));
  expect(mount.textContent).toContain('Two');
  expect(mount.textContent).not.toContain('Confirm clear');
  expect(mount.querySelector('textarea')?.value).toBe('');
});

it.each([false, true])('preserves newer typing after a failed send, switch threads = %s', async (swap) => {
  let fail!: (error: Error) => void;
  const pending = new Promise<string>((_, reject) => { fail = reject; });
  const chat = () => new AIConversationController({
    threadId: 'thread', store: new InMemoryAIConversationStore(), autoLoad: false,
    adapter: createAIConversationAdapter(() => pending),
  });
  const first = chat(), second = chat();
  await act(async () => root.render(<FountainAIConversation controller={first} />));
  type('First request');
  await act(async () => mount.querySelector('form')!.requestSubmit());
  expect(first.getSnapshot().status).toBe('requesting');
  if (swap) await act(async () => root.render(<FountainAIConversation controller={second} />));
  type('Second draft');
  await act(async () => fail(new Error('Offline')));
  expect(mount.querySelector('textarea')?.value).toBe('Second draft');
});

it('shows a failed initial load once and allows an explicit retry', async () => {
  const load = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('Offline'));
  const chat = new AIConversationController({
    threadId: 'thread', store: { load, save: vi.fn() }, autoLoad: false,
    adapter: createAIConversationAdapter(async () => 'Reply'),
  });
  await act(async () => root.render(<FountainAIConversation controller={chat} />));
  expect(load).toHaveBeenCalledOnce();
  expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Offline');
  await act(async () => { await chat.load(); });
  expect(load).toHaveBeenCalledTimes(2);
  expect(mount.querySelector('[role="alert"]')).toBeNull();
});
