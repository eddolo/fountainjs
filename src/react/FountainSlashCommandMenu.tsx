import type { ReactNode } from 'react';
import type {
  SlashCommandItem,
  SlashCommandService,
} from '../extensions/slash-command';
import type { Editor } from '../core';
import { FountainSuggestionMenu, type FountainSuggestionMenuProps } from './FountainSuggestionMenu';
import { formatMessages } from './messages';

export interface FountainSlashCommandMenuProps extends Pick<FountainSuggestionMenuProps<SlashCommandItem>,
  'anchorElement' | 'label' | 'className' | 'emptyMessage' | 'lang' | 'dir' | 'translate'> {
  editor: Editor;
  service: SlashCommandService;
  renderItem?: (item: SlashCommandItem) => ReactNode;
}

/** Accessible grouped React rendering for a framework-neutral slash registry. */
export function FountainSlashCommandMenu({
  editor,
  service,
  label,
  className,
  renderItem,
  ...menu
}: FountainSlashCommandMenuProps) {
  return <FountainSuggestionMenu<SlashCommandItem>
    {...menu}
    controller={service.getController(editor)}
    label={label ?? formatMessages(menu.translate)('Insert a block or run a command')}
    className={['fountain-slash-command-menu', className].filter(Boolean).join(' ')}
    groupBy={(item) => item.group}
    renderItem={(item) => renderItem?.(item) ?? <>
      <span className="fountain-slash-command-menu__icon" aria-hidden="true" dir="ltr">{item.icon ?? '↳'}</span>
      <span className="fountain-slash-command-menu__copy">
        <strong>{item.label}</strong>
        {item.description && <small>{item.description}</small>}
      </span>
    </>}
  />;
}
