import { ClipboardHistoryExtension, StarterKit, composeExtensions, type EditorViewOptions } from 'fountainjs-editor';
import { InMemoryCommentsStore, createCommentsExtension } from 'fountainjs-editor/comments';
import { createCharacterCountExtension, createSlashCommandExtension, defaultSlashCommandItems, SlashCommandRegistry, type CharacterCountService, type SlashCommandService } from 'fountainjs-editor/document-utilities';
import { hebrewToolbar } from 'fountainjs-editor/locales/he';
import { InvisibleCharacterExtension } from 'fountainjs-editor/integrity/dom';
import { FountainIntegrityInspector } from 'fountainjs-editor/react/integrity';
import { hebrewInspector } from './hebrew-inspector';
import { hebrewReview } from 'fountainjs-editor/locales/he/review';
import { StableNodeIdsExtension } from 'fountainjs-editor/node-ids';
import { FountainCharacterCount, FountainComposer, FountainSlashCommandMenu, Navigator, useFountain, type FountainEditorHandle } from 'fountainjs-editor/react';
import { FountainComments } from 'fountainjs-editor/react/comments';
import { FountainTrackedChanges } from 'fountainjs-editor/react/tracked-changes';
import { FountainVersions } from 'fountainjs-editor/react/versions';
import { localizeReviewMarkers } from 'fountainjs-editor/review-dom';
import { TableOfContentsExtension } from 'fountainjs-editor/table-of-contents';
import { createTrackedChangesExtension } from 'fountainjs-editor/tracked-changes';
import { InMemoryVersionProvider, VersionController } from 'fountainjs-editor/versions';
import { useEffect, useRef, useState } from 'react';
import 'fountainjs-editor/styles.css';

const documentAttributes = { dir: 'ltr', lang: 'en', 'data-fountain-fit-tables': '' };
const hebrewTables: EditorViewOptions['tableLabels'] = {
  resizeColumn: 'שינוי רוחב העמודה', resizeTable: 'שינוי רוחב הטבלה',
  pixels: width => `${width} פיקסלים`,
};
const reviewer = { id: 'ada', name: 'Ada' };
const hebrewImages: EditorViewOptions['imageLabels'] = {
  caption: 'כיתוב לתמונה', placeholder: 'הוספת כיתוב', error: 'טעינת התמונה נכשלה.', retry: 'ניסיון נוסף',
  left: 'שינוי רוחב התמונה משמאל', right: 'שינוי רוחב התמונה מימין', bottom: 'שינוי גובה התמונה',
  resetHeight: 'לחיצה כפולה או הקשה על Enter תחזיר גובה אוטומטי',
  auto: axis => axis === 'width' ? 'רוחב אוטומטי' : 'גובה אוטומטי',
  fitted: (pixels, original) => `מוצג בגודל ${pixels} פיקסלים, הגודל שהוגדר הוא ${original}`,
};

export function LocalizedToolbarExample() {
  const composer = useRef<FountainEditorHandle>(null);
  const language = useRef('en');
  const [lang, setLang] = useState('en');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [versions, setVersions] = useState<VersionController | null>(null);
  const [kit] = useState(() => {
    const store = new InMemoryCommentsStore();
    const registry = new SlashCommandRegistry();
    const englishItems = defaultSlashCommandItems(), hebrewItems = defaultSlashCommandItems(hebrewToolbar.translate);
    registry.register('localized-defaults', () => language.current === 'he' ? hebrewItems : englishItems);
    return composeExtensions([
      ...StarterKit.extensions,
      ClipboardHistoryExtension,
      InvisibleCharacterExtension,
      StableNodeIdsExtension,
      TableOfContentsExtension,
      createCharacterCountExtension(),
      createSlashCommandExtension({ registry, includeDefaultItems: false }),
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
  const slash = kit.services.slashCommands as SlashCommandService;
  const count = kit.services.characterCount as CharacterCountService;
  const toolbarLocale = lang === 'he' ? hebrewToolbar : { lang: 'en', dir: 'ltr' as const };
  const reviewLocale = lang === 'he' ? hebrewReview : { lang: 'en', dir: 'ltr' as const };
  useEffect(() => { setAnchor(composer.current?.view?.dom ?? null); }, [editor]);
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
      <label>Editor controls language <select value={lang} onChange={event => {
        language.current = event.currentTarget.value;
        setLang(language.current);
        slash.getController(editor).invalidate();
      }}>
        <option value="en" lang="en">English</option>
        <option value="he" lang="he">עברית</option>
      </select></label>
      <FountainComposer ref={composer} editor={editor} ariaLabel="Localization example document"
        imageLabels={lang === 'he' ? hebrewImages : undefined}
        tableLabels={lang === 'he' ? hebrewTables : undefined}
        attributes={documentAttributes}
        toolbarProps={toolbarLocale} />
      <FountainSlashCommandMenu editor={editor} service={slash} anchorElement={anchor} {...toolbarLocale} />
      <FountainCharacterCount editor={editor} service={count} {...toolbarLocale} />
      <Navigator editor={editor} {...toolbarLocale} />
      <details id="localized-integrity" className="localized-panel-demo">
        <summary lang={lang} dir={toolbarLocale.dir}>{lang === 'he' ? 'בדיקת תווים נסתרים' : 'Inspect invisible characters'}</summary>
        <FountainIntegrityInspector editor={editor} lang={lang} dir={toolbarLocale.dir}
          translate={lang === 'he' ? hebrewInspector : undefined} />
      </details>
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
