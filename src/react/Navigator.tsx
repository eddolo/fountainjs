import type { Editor } from '../core';
import { navigateTableOfContents } from '../table-of-contents';
import { findMountedViewElement } from '../view/table-direction';
import { useNavigatorTableOfContentsState } from './useNavigatorState';
import { formatMessages, type FountainTranslate } from './messages';

export interface NavigatorProps {
  editor: Editor | null;
  className?: string;
  lang?: string;
  dir?: 'ltr' | 'rtl';
  translate?: FountainTranslate;
}

export function Navigator({ editor, className, lang, dir, translate }: NavigatorProps) {
  const navigation = useNavigatorTableOfContentsState(editor);
  if (!editor) return null;
  const t = formatMessages(translate);
  return (
    <nav className={['fountain-navigator', className].filter(Boolean).join(' ')} lang={lang} dir={dir} aria-label={t('Document outline')}>
      <div className="fountain-navigator__title">{t('Outline')}</div>
      {navigation.entries.length === 0 ? <p className="fountain-navigator__empty">{t('Add a heading to build an outline.')}</p> : navigation.entries.map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.text}
          aria-current={item.id === navigation.activeId ? 'location' : undefined}
          data-depth={item.depth}
          style={{ paddingInlineStart: `${item.depth * 12 + 8}px` }}
          onClick={event => {
            if (!navigateTableOfContents(editor, item.id)) return;
            findMountedViewElement(editor, event.currentTarget.ownerDocument, '[data-fountain-path="' + item.path.join('.') + '"]')
              ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }}
        >
          <bdi>{item.text}</bdi>
        </button>
      ))}
    </nav>
  );
}
