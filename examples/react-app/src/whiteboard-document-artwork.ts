import type { Node } from 'fountainjs-editor/core';
import type { WhiteboardDocumentFrame } from 'fountainjs-editor/whiteboard';
import type { WhiteboardArtworkElement } from 'fountainjs-editor/whiteboard/dom';

/** A bounded reading preview of the committed document for the launch board. */
export function renderDocumentArtwork(frame: WhiteboardDocumentFrame, body: Node): readonly WhiteboardArtworkElement[] | undefined {
  if (frame.width < 140 || frame.height < 74) return;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return;
  const art: WhiteboardArtworkElement[] = [
    { tag: 'rect', attributes: { x: .5, y: .5, width: frame.width - 1, height: frame.height - 1, rx: 10,
      fill: '#ffffff', stroke: '#bcb3d4' } },
    { tag: 'rect', attributes: { x: 1, y: 1, width: frame.width - 2, height: 4, fill: '#6150a3' } },
  ];
  const inset = 14, width = frame.width - inset * 2, limit = frame.height - 12;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const text = (label: string, x: number, y: number, available: number, size = 13, weight = 400) => {
    const normalized = label.slice(0, 1200).replace(/\s+/gu, ' ').trim();
    if (!normalized) return;
    context.font = `${weight} ${size}px system-ui, sans-serif`;
    let value = normalized;
    if (context.measureText(normalized).width > available || label.length > 1200) {
      let end = 0;
      for (const { index, segment } of segmenter.segment(normalized)) {
        const next = index + segment.length;
        if (context.measureText(normalized.slice(0, next) + '…').width > available) break;
        end = next;
      }
      value = normalized.slice(0, end).trimEnd() + '…';
    }
    art.push({ tag: 'text', text: value, attributes: { x, y, fill: '#242239', 'font-size': size, 'font-weight': weight } });
  };
  text(frame.title, inset, 28, width, 17, 700);
  let y = 41, cellsRemaining = 48;
  const first = body.content[0];
  const blocks = first?.type.name === 'heading' && first.textContent === frame.title ? body.content.slice(1) : body.content;
  for (const block of blocks.slice(0, 5)) {
    if (y + 16 > limit) break;
    if (block.type.name !== 'table') {
      const heading = block.type.name === 'heading';
      text(block.textContent, inset, y + 14, width, 13, heading ? 700 : 400);
      y += 22;
      continue;
    }
    const rows = block.content.slice(0, 5);
    const columns = rows[0]?.childCount ?? 0;
    const hasGrid = columns > 0 && columns <= 4 && rows.every(row => row.childCount === columns &&
      row.content.every(cell => Number(cell.attrs.colspan ?? 1) === 1 && Number(cell.attrs.rowspan ?? 1) === 1));
    if (!hasGrid || y + 23 > limit) {
      text(`Table · ${block.childCount} rows`, inset, y + 14, width);
      y += 22;
      continue;
    }
    const rowHeight = 23, cellWidth = width / columns;
    const visibleRows = rows.slice(0, Math.min(Math.floor((limit - y) / rowHeight), Math.floor(cellsRemaining / columns)));
    for (const row of visibleRows) {
      cellsRemaining -= columns;
      for (const [column, cell] of row.content.entries()) {
        const x = inset + column * cellWidth, heading = cell.type.name === 'table_header';
        art.push({ tag: 'rect', attributes: { x, y, width: cellWidth, height: rowHeight,
          fill: heading ? '#ebe5f8' : '#ffffff', stroke: '#bcb3d4' } });
        text(cell.textContent, x + 6, y + 16, cellWidth - 12, 12, heading ? 700 : 400);
      }
      y += rowHeight;
    }
    if (visibleRows.length < block.childCount && y + 16 <= limit) {
      text(`${block.childCount - visibleRows.length} more rows`, inset, y + 15, width, 12);
      y += 22;
    }
    y += 6;
  }
  return art;
}
