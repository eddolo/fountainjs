import type { Editor } from '../core';
import { navigateTableOfContents } from '../table-of-contents';
import { findMountedViewElement } from '../view/table-direction';
import { useNavigatorTableOfContentsState } from './useNavigatorState';

export interface NavigatorProps { editor: Editor | null; className?: string; }

export function Navigator({ editor, className }: NavigatorProps) {
  const navigation = useNavigatorTableOfContentsState(editor);
  if (!editor) return null;
  return (
    <nav className={['fountain-navigator', className].filter(Boolean).join(' ')} aria-label="Document outline">
      <div className="fountain-navigator__title">Outline</div>
      {navigation.entries.length === 0 ? <p className="fountain-navigator__empty">Add a heading to build an outline.</p> : navigation.entries.map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.text}
          aria-current={item.id === navigation.activeId ? 'location' : undefined}
          data-depth={item.depth}
          style={{ paddingInlineStart: `${item.depth * 12 + 8}px` }}
          onClick={event => {
            if (!navigateTableOfContents(editor, item.id)) return;
            findMountedViewElement(editor, event.currentTarget.ownerDocument, `#${CSS.escape(item.anchor)}[data-fountain-toc-id]`)
              ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }}
        >
          {item.text}
        </button>
      ))}
    </nav>
  );
}
