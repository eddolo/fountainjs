import { StarterKit } from 'fountainjs-editor';
import { FountainComposer, useFountain, type FountainToolbarTranslate } from 'fountainjs-editor/react';
import { useState } from 'react';
import 'fountainjs-editor/styles.css';

const hebrew: Readonly<Record<string, string>> = {
  'Formatting and rich content': 'עיצוב ותוכן',
  'History and search': 'היסטוריה וחיפוש',
  'Block types': 'סוגי בלוקים',
  'Undo': 'ביטול פעולה',
  'Redo': 'ביצוע חוזר',
  'Paragraph': 'פסקה',
  'H1 — Heading 1': 'כותרת 1',
  'H2 — Heading 2': 'כותרת 2',
  'H3 — Heading 3': 'כותרת 3',
  'Find and replace': 'חיפוש והחלפה',
  'Find in document': 'חיפוש במסמך',
  '{count} matches': 'נמצאו {count} תוצאות',
  'Find text': 'טקסט לחיפוש',
  'Find': 'חיפוש',
  'Replacement text': 'טקסט חלופי',
  'Replace with': 'החלפה ב־',
  'Find next': 'התוצאה הבאה',
  'Replace all': 'החלפת כל התוצאות',
  'Close': 'סגירה',
};

const translateHebrew: FountainToolbarTranslate = (source, values) =>
  source === '{count} matches' && values?.count === 1 ? 'נמצאה תוצאה אחת'
    : Object.hasOwn(hebrew, source) ? hebrew[source] : undefined;
const documentAttributes = { dir: 'ltr', lang: 'en' };

export function LocalizedToolbarExample() {
  const [lang, setLang] = useState('en');
  const editor = useFountain({
    schema: StarterKit.schema,
    plugins: StarterKit.plugins,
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
        toolbarProps={{
          lang,
          dir: lang === 'he' ? 'rtl' : 'ltr',
          translate: lang === 'he' ? translateHebrew : undefined,
          groups: ['history', 'block-types'],
        }} />
    </>
  );
}
