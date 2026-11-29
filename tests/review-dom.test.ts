// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { CoreExtension, EditorView, HTMLExporter, composeExtensions, createEditor, selectText } from '../src';
import { InMemoryCommentsStore, createCommentThread, createCommentsExtension } from '../src/comments';
import { hebrewReview } from '../src/locales/he/review';
import { localizeReviewMarkers } from '../src/review/dom';
import { addTrackedReplacement, createTrackedChangesExtension } from '../src/tracked-changes';

it('localizes mounted review markers per view and restores their labels without editing the document', async () => {
  const user = { id: 'ada', name: 'Ada <Reviewer>' };
  const store = new InMemoryCommentsStore();
  const kit = composeExtensions([
    CoreExtension,
    createCommentsExtension({ user, adapter: () => store.createAdapter() }),
    createTrackedChangesExtension({ user }),
  ]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
    type: 'doc', content: ['Original text', 'Notes for review'].map(text => ({
      type: 'paragraph', content: [{ type: 'text', text }],
    })),
  } });
  expect(addTrackedReplacement(editor, [0, 0], 0, 8, 'Updated', 'Review reason')).toBe(true);
  selectText(editor, [1, 0], 2);
  const point = await createCommentThread(editor, { content: 'Point comment' });
  const mount = document.createElement('div');
  document.body.append(mount);
  const english = new EditorView(mount, editor);
  const hebrew = new EditorView(mount, editor);
  const marker = (view: EditorView) => view.dom.querySelector<HTMLButtonElement>(`button[data-fountain-comment-thread="${point.id}"]`)!;
  const original = editor.getJSON();
  const selection = editor.state.selection;
  const exportBefore = HTMLExporter.export(editor.state.doc);
  const pointButton = marker(hebrew);
  pointButton.focus();
  const dispose = localizeReviewMarkers(hebrew, hebrewReview);
  try {
    expect(pointButton.getAttribute('aria-label')).toBe('פתיחת הדיון בתגובה של Ada <Reviewer>');
    expect(pointButton.textContent).toBe('תגובה');
    expect(pointButton.lang).toBe('he');
    expect(document.activeElement).toBe(pointButton);
    expect(marker(english).textContent).toBe('Comment');
    expect(hebrew.dom.querySelector('ins')?.title).toBe('הצעת הוספה מאת Ada <Reviewer> — Review reason');
    expect(english.dom.querySelector('ins')?.title).toBe('Suggested insertion by Ada <Reviewer> — Review reason');
    expect(editor.state.selection).toBe(selection);
    expect(editor.getJSON()).toEqual(original);
    expect(HTMLExporter.export(editor.state.doc)).toBe(exportBefore);
    const rebind = localizeReviewMarkers(hebrew, { translate: source => source === 'Comment' ? 'Note' : undefined });
    dispose();
    expect(pointButton.textContent).toBe('Note');
    rebind();
  } finally {
    dispose();
    try {
      expect(pointButton.textContent).toBe('Comment');
      expect(pointButton.hasAttribute('lang')).toBe(false);
      expect(document.activeElement).toBe(pointButton);
    } finally {
      english.destroy();
      hebrew.destroy();
      editor.destroy();
      mount.remove();
    }
  }
});
