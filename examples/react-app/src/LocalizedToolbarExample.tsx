import { ClipboardHistoryExtension, StarterKit, composeExtensions } from 'fountainjs-editor';
import { hebrewToolbar } from 'fountainjs-editor/locales/he';
import { FountainComposer, useFountain } from 'fountainjs-editor/react';
import { useState } from 'react';
import 'fountainjs-editor/styles.css';

const documentAttributes = { dir: 'ltr', lang: 'en' };
const kit = composeExtensions([...StarterKit.extensions, ClipboardHistoryExtension]);

export function LocalizedToolbarExample() {
  const [lang, setLang] = useState('en');
  const editor = useFountain({
    schema: kit.schema,
    plugins: kit.plugins,
    content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Review the launch plan before confirming the launch date.' }] },
    ] },
  });
  return (
    <>
      <label>Toolbar language <select value={lang} onChange={event => setLang(event.currentTarget.value)}>
        <option value="en" lang="en">English</option>
        <option value="he" lang="he">עברית</option>
      </select></label>
      <FountainComposer editor={editor} ariaLabel="Localization example document"
        attributes={documentAttributes}
        toolbarProps={lang === 'he' ? hebrewToolbar : { lang: 'en', dir: 'ltr' }} />
    </>
  );
}
