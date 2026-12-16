import { useId, useRef, useState } from 'react';

export function StudioGuide({ details, library, layout, publish }: Record<'details' | 'library' | 'layout' | 'publish', () => void>) {
  const [open, setOpen] = useState(false);
  const title = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const actions = [
    ['Book details', 'Set the title, author, language and cover. Use Show title as heading to print a section label above its text or keep it just for navigation. Edit headings already in the manuscript directly. Press Alt+Shift+O to focus the outline. Use Up and Down to browse, Enter to write or Escape to return.', details],
    ['Library and backups', 'Drafts stay in this browser. Use Save project file or back up named versions before clearing site data.', library],
    ['Page layout', 'Press Ctrl+Enter or Command+Enter in a paragraph to start a new page at the cursor. Check margins and page breaks before printing. Use Book preview for reflowable text.', layout],
    ['Publishing tools', 'Check links and images and review any empty chapters. In EPUB preview, choose the edition and follow its contents links. Check the download in Kindle Previewer before submitting to KDP.', publish],
  ] as const;
  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>Quick guide</button>
    {open && <dialog className="paper-settings-dialog studio-guide" aria-labelledby={title}
      ref={node => { if (node && !node.open) node.showModal(); }} onClose={event => {
        setOpen(false);
        if (!event.currentTarget.returnValue) trigger.current?.focus();
      }}>
      <div className="row">
        <h2 id={title}>Using Book Studio</h2>
        <button type="button" onClick={event => event.currentTarget.closest('dialog')?.close()}>Close</button>
      </div>
      <p>Start typing in Write, or drop a manuscript into Studio to open a separate copy. Your original file stays unchanged. In Markdown, use <strong># Chapter title</strong> to start a chapter and <strong>## Subheading</strong> within it.</p>
      <p>Select a phrase in Write and choose <strong>Inspect text</strong> to reveal hidden characters and preview any cleanup.</p>
      <details>
        <summary>Tables, images and side panels</summary>
        <p><strong>Center a table.</strong> Click a cell, choose <strong>Select table</strong>, then choose <strong>Center table</strong> under <strong>Align table</strong>. This keeps the table width and text alignment. If the table fills the page, try <strong>75%</strong> under <strong>Table width</strong> to see it move.</p>
        <p><strong>Adjust spacing.</strong> Drag an inside divider to redistribute column widths or the outside edge to resize the whole table. <strong>Compact rows</strong> clears fixed row heights and reduces cell padding.</p>
        <p><strong>Resize an image.</strong> Select the image and drag a side handle for width or the bottom handle for height. Double-click the bottom handle or focus it and press Enter to restore automatic height.</p>
        <p><strong>Make room to write.</strong> On desktop, use the arrows beside the outline and book settings to hide or reopen either panel. Drag a divider to resize it. Double-click to reset its width.</p>
        <p>On a phone, tap <strong>Files &amp; outline</strong> to hide the file panel. Tap <strong>Book settings ↓</strong> to jump to publishing tools, then <strong>Hide settings</strong> to close the panel or <strong>Manuscript ↑</strong> to return to your text.</p>
      </details>
      {actions.map(([label, description, go]) => <section key={label}>
        <button type="button" onClick={event => {
          event.currentTarget.closest('dialog')?.close('navigate');
          go();
        }}>{label}<span aria-hidden="true"> →</span></button>
        <p>{description}</p>
      </section>)}
    </dialog>}
  </>;
}
