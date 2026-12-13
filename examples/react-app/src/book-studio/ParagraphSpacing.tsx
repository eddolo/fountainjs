import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type AnySelection, type Editor, type Node } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { selectedParagraphs, spacingChange, spacingFields, spacingValue, type SpacingFields } from './paragraph-spacing';

const labels = {
  spacingBefore: 'Space before (pt)', spacingAfter: 'Space after (pt)',
  indentStart: 'Start indent (pt)', indentEnd: 'End indent (pt)', firstLineIndent: 'First line (pt)', lineHeight: 'Line height',
};
const pageOptions = [
  ['keepWithNext', 'Keep with next paragraph'],
  ['keepLinesTogether', 'Keep lines together'],
] as const;
type PageOptions = Partial<Record<typeof pageOptions[number][0], boolean>>;

type SelectionSnapshot = { doc: Node; selection: AnySelection };

export function ParagraphSpacing({ editor, focusEditor }: { editor: Editor; focusEditor: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId(), instructions = useId();
  const [draft, setDraft] = useState<SelectionSnapshot & { targets: ReturnType<typeof selectedParagraphs>; initial: SpacingFields; direction: string; pagination: PageOptions }>();
  const [direction, setDirection] = useState('');
  const [pagination, setPagination] = useState<PageOptions>({});
  const applied = useRef<SelectionSnapshot | undefined>(undefined);
  const [values, setValues] = useState<SpacingFields>({ spacingBefore: '', spacingAfter: '', indentStart: '', indentEnd: '', firstLineIndent: '', lineHeight: '' });
  const [error, setError] = useState('');

  const open = () => {
    const state = editor.state;
    const targets = selectedParagraphs(state);
    const shared = (field: typeof spacingFields[number]) => {
      const first = spacingValue(targets[0]?.layout, field);
      return targets.every(({ layout }) => spacingValue(layout, field) === first) ? first : '';
    };
    const initial = {
      spacingBefore: shared('spacingBefore'), spacingAfter: shared('spacingAfter'),
      indentStart: shared('indentStart'), indentEnd: shared('indentEnd'), firstLineIndent: shared('firstLineIndent'), lineHeight: shared('lineHeight'),
    };
    const pagination: PageOptions = {};
    for (const [key] of pageOptions) {
      const settings = targets.map(({ layout, node }) => layout?.[key] ?? (key === 'keepWithNext' && node.type.name === 'heading'));
      if (settings.every(value => value === settings[0])) pagination[key] = settings[0];
    }
    const firstDir = targets[0]?.node.attrs.dir;
    const direction = targets.every(({ node }) => node.attrs.dir === firstDir) ? String(firstDir ?? '') : 'mixed';
    setDirection(direction);
    setPagination(pagination);
    setValues(initial);
    setError('');
    applied.current = undefined;
    setDraft({ doc: state.doc, selection: state.selection, targets, initial, direction, pagination });
  };

  useLayoutEffect(() => {
    if (draft && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [draft]);

  const apply = () => {
    if (!draft?.targets.length) return;
    const state = editor.state;
    if (state.doc !== draft.doc) {
      setError('The manuscript changed. Open Paragraph spacing and indents again to use the current selection.');
      return;
    }
    try {
      const changes = { ...spacingChange(values, draft.initial) };
      for (const [key] of pageOptions) {
        if (pagination[key] !== draft.pagination[key]) changes[key] = pagination[key];
      }
      const spacingChanged = Object.keys(changes).length > 0;
      const directionChanged = direction !== draft.direction && direction !== 'mixed';
      if (spacingChanged || directionChanged) {
        const transaction = state.createTransaction().setSelection(draft.selection);
        for (const { path, node, layout } of draft.targets) {
          const next = { unit: 'pt' as const, ...layout, ...changes };
          if (changes.firstLineIndent !== undefined) delete next.hangingIndent;
          if (changes.hangingIndent !== undefined) delete next.firstLineIndent;
          if (changes.lineHeightRule === 'normal') {
            delete next.lineHeight;
            delete next.lineHeightUnit;
          }
          transaction.setNodeAttrs(path, {
            ...node.attrs,
            ...(spacingChanged && { layout: next }),
            ...(directionChanged && direction && node.attrs.align === 'left' && !node.attrs.alignExplicit && { align: 'start' }),
            ...(directionChanged && { dir: direction || undefined, directionGroup: undefined }),
          });
        }
        if (!editor.dispatch(transaction)) throw Error('Could not apply paragraph settings.');
        applied.current = { doc: editor.state.doc, selection: editor.state.selection };
      }
      dialog.current?.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not apply paragraph settings.');
    }
  };

  const close = () => {
    const snapshot = applied.current ?? draft;
    const { state } = editor;
    if (snapshot?.doc === state.doc && !snapshot.selection.eq(state.selection)) {
      editor.dispatch(state.createTransaction().setSelection(snapshot.selection).setMeta('addToHistory', false));
    }
    setDraft(undefined);
    focusEditor();
  };

  return <>
    <FountainToolbarButton actionId="paragraph-spacing" label="Paragraph spacing and indents" aria-haspopup="dialog" onAction={open} />
    {draft && createPortal(<dialog className="paragraph-spacing-dialog" ref={dialog} aria-labelledby={label} aria-describedby={instructions}
      onClose={close}>
      <h2 id={label}>Paragraph spacing and indents</h2>
      {draft.targets.length > 0 ? <form onSubmit={event => { event.preventDefault(); apply(); }}>
        <p id={instructions}>{draft.targets.length === 1 ? 'One paragraph selected.' : `${draft.targets.length} paragraphs selected.`} Blank fields keep their current values. Enter a negative value in First line for a hanging indent. Enter 0 to remove the indent.</p>
        <div className="paragraph-spacing-fields">
          {spacingFields.map(field => <label key={field}>{labels[field]}
            <input value={values[field]} inputMode={field === 'spacingBefore' || field === 'spacingAfter' ? 'decimal' : undefined}
              placeholder={field === 'lineHeight' ? 'Normal, 1.5, or 18 pt' : 'Keep current'}
              onChange={event => setValues({ ...values, [field]: event.target.value })} />
          </label>)}
          <label className="paragraph-direction">Paragraph direction
            <select value={direction} onChange={event => setDirection(event.target.value)}>
              {draft.direction === 'mixed' && <option value="mixed">Mixed — keep current directions</option>}
              <option value="">Inherit from surrounding text</option>
              <option value="ltr">Left to right</option>
              <option value="rtl">Right to left</option>
              <option value="auto">Automatic</option>
            </select>
          </label>
        </div>
        <fieldset className="paragraph-pagination">
          <legend>Page breaks</legend>
          {pageOptions.map(([key, title]) => <label key={key}>
            <input type="checkbox" checked={pagination[key] ?? false}
              ref={input => { if (input) input.indeterminate = pagination[key] === undefined; }}
              onChange={event => setPagination({ ...pagination, [key]: event.target.checked })} />
            {title}
          </label>)}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary">{direction === draft.direction ? 'Apply spacing' : 'Apply changes'}</button>
        </div>
      </form> : <>
        <p id={instructions}>Place the cursor in a paragraph or heading, or select several to format together.</p>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </>}
    </dialog>, document.body)}
  </>;
}
