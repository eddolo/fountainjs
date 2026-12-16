import { useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from 'fountainjs-editor';

// Keep controls outside contenteditable so they never enter the manuscript
// selection, clipboard, imported markup or export.
export function BookObjectHandles({ editor, activeTable, selectTable }: {
  editor: Editor; activeTable?: string; selectTable: (path: readonly number[]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HTMLTableElement>();
  const { doc } = editor.state;
  const tableHandle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const surface = host.current!.parentElement!;
    const hover = (event: PointerEvent) => {
      const target = event.target as Element;
      if (host.current?.contains(target)) return;
      const next = target.closest<HTMLTableElement>('.fountain-editor table[data-fountain-path]');
      if (next || target.closest('[data-fountain-path], .book-toolbar-dock')) setHovered(next ?? undefined);
    };
    const leave = () => setHovered(undefined);
    surface.addEventListener('pointerover', hover);
    surface.addEventListener('pointerleave', leave);
    return () => {
      surface.removeEventListener('pointerover', hover);
      surface.removeEventListener('pointerleave', leave);
    };
  }, []);
  useLayoutEffect(() => {
    const surface = host.current!.parentElement!;
    const table = hovered && surface.contains(hovered) ? hovered :
      activeTable && surface.querySelector<HTMLTableElement>('table[data-fountain-path="' + activeTable + '"]');
    const grip = tableHandle.current!;
    const place = () => {
      const origin = surface.getBoundingClientRect();
      grip.hidden = !table;
      if (table) {
        const rect = table.getBoundingClientRect();
        grip.style.left = Math.max(0, rect.left - 30) - origin.left + 'px';
        grip.style.top = rect.top - origin.top + 'px';
        grip.dataset.path = table.dataset.fountainPath;
      }
    };
    const observer = new ResizeObserver(place);
    observer.observe(surface);
    if (table) observer.observe(table);
    place();
    return () => observer.disconnect();
  }, [doc, activeTable, hovered]);
  return <div ref={host} className="book-object-handles" lang="en" dir="ltr">
    <button ref={tableHandle} type="button" aria-label="Select whole table" title="Select whole table"
      onMouseDown={event => event.preventDefault()}
      onClick={event => {
        const path = event.currentTarget.dataset.path;
        if (path && editor.state.doc === doc) selectTable(path.split('.').map(Number));
      }}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="1" y="2" width="14" height="12" rx="1"/><path d="M1 6h14M1 10h14M6 6v8M11 6v8"/>
      </svg>
    </button>
  </div>;
}
