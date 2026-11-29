import { ClipboardHistoryExtension, StarterKit, composeExtensions } from 'fountainjs-editor';
import { InMemoryCommentsStore, createCommentsExtension } from 'fountainjs-editor/comments';
import { hebrewToolbar } from 'fountainjs-editor/locales/he';
import { hebrewReview } from 'fountainjs-editor/locales/he/review';
import { FountainComposer, useFountain } from 'fountainjs-editor/react';
import { FountainComments } from 'fountainjs-editor/react/comments';
import { FountainTrackedChanges } from 'fountainjs-editor/react/tracked-changes';
import { createTrackedChangesExtension } from 'fountainjs-editor/tracked-changes';
import { useState } from 'react';
import 'fountainjs-editor/styles.css';

const documentAttributes = { dir: 'ltr', lang: 'en' };
const reviewer = { id: 'ada', name: 'Ada' };

export function LocalizedToolbarExample() {
  const [lang, setLang] = useState('en');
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
  return (
    <>
      <label>Toolbar language <select value={lang} onChange={event => setLang(event.currentTarget.value)}>
        <option value="en" lang="en">English</option>
        <option value="he" lang="he">עברית</option>
      </select></label>
      <FountainComposer editor={editor} ariaLabel="Localization example document"
        attributes={documentAttributes}
        toolbarProps={lang === 'he' ? hebrewToolbar : { lang: 'en', dir: 'ltr' }} />
      <details id="localized-review">
        <summary>Review this document</summary>
        <div className="localized-review-panels">
          <FountainComments editor={editor} {...reviewLocale} />
          <FountainTrackedChanges editor={editor} {...reviewLocale} />
        </div>
      </details>
    </>
  );
}
