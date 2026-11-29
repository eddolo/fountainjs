import { ClipboardHistoryExtension, StarterKit, composeExtensions } from 'fountainjs-editor';
import { InMemoryCommentsStore, createCommentsExtension } from 'fountainjs-editor/comments';
import { hebrewToolbar } from 'fountainjs-editor/locales/he';
import { hebrewReview } from 'fountainjs-editor/locales/he/review';
import { FountainComposer, useFountain, type FountainEditorHandle } from 'fountainjs-editor/react';
import { FountainComments } from 'fountainjs-editor/react/comments';
import { FountainTrackedChanges } from 'fountainjs-editor/react/tracked-changes';
import { FountainVersions } from 'fountainjs-editor/react/versions';
import { localizeReviewMarkers } from 'fountainjs-editor/review-dom';
import { createTrackedChangesExtension } from 'fountainjs-editor/tracked-changes';
import { InMemoryVersionProvider, VersionController } from 'fountainjs-editor/versions';
import { useEffect, useRef, useState } from 'react';
import 'fountainjs-editor/styles.css';

const documentAttributes = { dir: 'ltr', lang: 'en' };
const reviewer = { id: 'ada', name: 'Ada' };

export function LocalizedToolbarExample() {
  const composer = useRef<FountainEditorHandle>(null);
  const [lang, setLang] = useState('en');
  const [versions, setVersions] = useState<VersionController | null>(null);
  const [kit] = useState(() => {
    const store = new InMemoryCommentsStore();
    return composeExtensions([
      ...StarterKit.extensions,
      ClipboardHistoryExtension,
      createCommentsExtension({ user: reviewer, adapter: () => store.createAdapter() }),
      createTrackedChangesExtension({ user: reviewer, enabled: false }),
    ]);
  });
  const editor = useFountain({
    schema: kit.schema,
    plugins: kit.plugins,
    content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Review the launch plan before confirming the launch date.' }] },
    ] },
  });
  const reviewLocale = lang === 'he' ? hebrewReview : { lang: 'en', dir: 'ltr' as const };
  useEffect(() => {
    const controller = new VersionController({
      editor, provider: new InMemoryVersionProvider(), documentId: 'localized-example', user: reviewer,
    });
    setVersions(controller);
    return () => controller.destroy();
  }, [editor]);
  useEffect(() => {
    const view = composer.current?.view;
    if (view && lang === 'he') return localizeReviewMarkers(view, hebrewReview);
  }, [editor, lang]);
  return (
    <>
      <label>Editor controls language <select value={lang} onChange={event => setLang(event.currentTarget.value)}>
        <option value="en" lang="en">English</option>
        <option value="he" lang="he">עברית</option>
      </select></label>
      <FountainComposer ref={composer} editor={editor} ariaLabel="Localization example document"
        attributes={documentAttributes}
        toolbarProps={lang === 'he' ? hebrewToolbar : { lang: 'en', dir: 'ltr' }} />
      <details id="localized-review" className="localized-panel-demo">
        <summary>Review this document</summary>
        <div className="localized-review-panels">
          <FountainComments editor={editor} {...reviewLocale} />
          <FountainTrackedChanges editor={editor} {...reviewLocale} />
        </div>
      </details>
      <details id="localized-versions" className="localized-panel-demo">
        <summary>Save and compare versions</summary>
        <FountainVersions controller={versions} {...reviewLocale} />
      </details>
    </>
  );
}
