import type { Editor } from '../core';
import type { CharacterCountService } from '../extensions/character-count';
import { useFountainState } from './useFountain';
import { formatMessages, type FountainTranslate } from './messages';

export interface FountainCharacterCountProps {
  editor: Editor | null;
  service: CharacterCountService;
  className?: string;
  showWords?: boolean;
  lang?: string;
  dir?: 'ltr' | 'rtl';
  translate?: FountainTranslate;
}

/** Live accessible output for an independently configured character-count service. */
export function FountainCharacterCount({
  editor,
  service,
  className,
  showWords = true,
  lang,
  dir,
  translate,
}: FountainCharacterCountProps) {
  useFountainState(editor);
  if (!editor) return null;
  const snapshot = service.snapshot(editor);
  const t = formatMessages(translate);
  const { characters, limit, words } = snapshot;
  return <output
    className={['fountain-character-count', snapshot.overLimit ? 'is-over-limit' : '', className].filter(Boolean).join(' ')}
    lang={lang}
    dir={dir}
    aria-live="polite"
    data-over-limit={snapshot.overLimit || undefined}
  >
    <span>{limit === null
      ? t(characters === 1 ? '{count} character' : '{count} characters', { count: characters })
      : t('{count} / {limit} characters', { count: characters, limit })}</span>
    {showWords && <span>{t(words === 1 ? '{count} word' : '{count} words', { count: words })}</span>}
  </output>;
}
