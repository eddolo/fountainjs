import { useId, useRef, useState } from 'react';
import { isSectionDirection, isSectionLanguage, type BookSection } from './project';

type Settings = Pick<BookSection, 'language' | 'direction'>;

export function SectionLanguage({ spellcheck, changeSpellcheck, section, bookLanguage, original, apply }: {
  spellcheck: boolean; changeSpellcheck: (enabled: boolean) => void;
  section: BookSection; bookLanguage: string; original: boolean; apply: (settings: Settings) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [error, setError] = useState('');
  return <>
    <button type="button" aria-haspopup="dialog" onClick={event => {
      // WebKit can leave focus in the manuscript after a pointer click.
      // Give the native dialog an explicit focus return point.
      event.currentTarget.focus({ preventScroll: true });
      setError('');
      dialog.current?.querySelector('form')?.reset();
      dialog.current?.showModal();
    }}>Language and direction</button>
    <dialog ref={dialog} className="paper-settings-dialog" aria-labelledby={heading}>
      <h2 id={heading}>Section language and direction</h2>
      <p>Language and direction apply only to <strong><bdi>{section.title || 'this section'}</bdi></strong>.</p>
      <form key={JSON.stringify([section.language, section.direction, spellcheck])} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const language = String(fields.get('language')).trim();
        const direction = fields.get('direction');
        const settings: Settings = {};
        if (language) {
          try {
            if (!isSectionLanguage(language)) throw new RangeError();
            Intl.getCanonicalLocales(language);
          } catch {
            setError('Enter a language code such as en, ar or pt-BR, or leave it blank to use the book language.');
            event.currentTarget.querySelector('input')?.focus();
            return;
          }
          settings.language = language;
        }
        if (isSectionDirection(direction)) settings.direction = direction;
        if (section.language !== settings.language || section.direction !== settings.direction) apply(settings);
        if (fields.has('spellcheck') !== spellcheck) changeSpellcheck(fields.has('spellcheck'));
        dialog.current?.close();
      }}>
        <label>Section language code
          <input name="language" defaultValue={section.language} placeholder={bookLanguage || 'en'}
            maxLength={64} spellCheck={false} autoCapitalize="none" aria-describedby={heading + '-hint'} aria-invalid={!!error} onChange={() => setError('')} />
        </label>
        <p id={heading + '-hint'} className="paper-settings-note">Use a code such as en, ar or pt-BR. Leave blank to follow the book language. Word uses this setting for proofing.</p>
        <label>Reading direction
          <select name="direction" defaultValue={section.direction ?? ''}>
            <option value="">Inherit</option>
            <option value="auto">Detect from text</option>
            <option value="ltr">Left to right</option>
            <option value="rtl">Right to left</option>
          </select>
        </label>
        {original && <p className="paper-settings-note">For original-layout export, sections that share one XHTML file must use the same settings.</p>}
        <label className="paper-settings-check">
          <input type="checkbox" name="spellcheck" defaultChecked={spellcheck} aria-describedby={heading + '-spelling'} />
          Check spelling as I write
        </label>
        <p id={heading + '-spelling'} className="paper-settings-note">For all manuscripts in this browser. Suggestions depend on your browser and installed dictionaries.</p>
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary">Apply to section</button>
        </div>
      </form>
    </dialog>
  </>;
}
