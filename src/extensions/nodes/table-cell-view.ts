import { tableProjection } from '../../core/table-projection';
import {
  CellSelection,
  getActiveTableCell,
  resizeTableColumn,
  type Attributes,
  type Editor,
  type Node,
  type NodeDOMContext,
  type NodeViewLike,
} from '../../core';
import { getNodeAtPath } from '../../core/transaction/path';
import { tableBackground } from '../../core/table-background';
import { ownsResizeEvent, trackResize } from './resize-event';
import { isTableColumnWidth } from '../../core/table-column-width';
import { cellAppearanceAttribute, cellAppearanceDOMAttributes } from '../../core/table-appearance';
import { textDirectionAttribute, sharedDirectionGroupAttribute, textDirectionDOMAttributes } from '../../core/text-direction';

const MIN_WIDTH = 40;
const MAX_WIDTH = 2_000;

function validSpan(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100;
}

function validColwidth(value: unknown): boolean {
  return value === null || (Array.isArray(value)
    && value.length <= 100
    && value.every(isTableColumnWidth));
}

export const tableCellAttributes = {
  dir: textDirectionAttribute, directionGroup: sharedDirectionGroupAttribute,
  colspan: { default: 1, validate: validSpan },
  rowspan: { default: 1, validate: validSpan },
  colwidth: { default: null, validate: validColwidth },
  background: { default: '', validate: (value: unknown) => typeof value === 'string' && value.length <= 128 },
  appearance: cellAppearanceAttribute,
} as const;

function widths(node: Node): readonly number[] {
  return Array.isArray(node.attrs.colwidth) ? node.attrs.colwidth.map(Number) : [];
}

export function tableCellDOMAttributes(node: Node, context?: NodeDOMContext): Attributes {
  const colwidth = widths(node);
  const complete = colwidth.length === Number(node.attrs.colspan) && colwidth.every((width) => width > 0);
  const background = tableBackground(node.attrs.background);
  const appearance = cellAppearanceDOMAttributes(node, context);
  const style = [appearance.style, complete ? `width:${colwidth.reduce((sum, width) => sum + width, 0)}px` : '', background ? `background-color:${background}` : ''].filter(Boolean).join(';');
  return {
    ...textDirectionDOMAttributes(node.attrs),
    ...appearance,
    colspan: node.attrs.colspan,
    rowspan: node.attrs.rowspan,
    ...(colwidth.length ? { 'data-colwidth': colwidth.join(',') } : {}),
    ...(style ? { style } : {}),
  };
}

interface TableEditorView {
  readonly editor: Editor;
  readonly tableLabels?: import('../../view/view').EditorViewOptions['tableLabels'];
}

export function createTableCellNodeView(tagName: 'td' | 'th'): new (
  node: Node,
  view: unknown,
  getPath: () => number[],
) => NodeViewLike {
  return class TableCellNodeView implements NodeViewLike {
    readonly dom = document.createElement(tagName);
    readonly contentDOM = document.createElement('div');
    readonly #handle = document.createElement('span');
    #current: Node;
    #startX = 0;
    #startWidth = 0;
    #startDOMWidth = 0;
    #previewWidth = 0;
    #fit?: (delta: number, finish: boolean) => void;
    #dragDelta = 0;
    #cancelResize?: () => void;
    #dragDirection = 1;
    #step = 1;
    #outer = false;

    constructor(node: Node, private readonly view: unknown, private readonly getPath: () => number[]) {
      this.#current = node;
      this.contentDOM.className = 'fountain-table-cell__content';
      this.dom.append(this.contentDOM);
      this.#renderAttributes();
      if (!this.editor?.editable) return;
      const handle = this.#handle;
      handle.className = 'fountain-table-cell__resize-handle';
      handle.contentEditable = 'false';
      handle.tabIndex = 0;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.addEventListener('pointerdown', this.#onPointerDown);
      handle.addEventListener('keydown', this.#onKeyDown);
      handle.addEventListener('focus', this.#onFocus);
      this.dom.append(handle);
    }

    update(node: Node): boolean {
      if (node.type !== this.#current.type) return false;
      this.#current = node;
      this.#renderAttributes();
      return true;
    }

    // Parent appearance can change while this cell remains equal. The existing
    // post-reconciliation hook supplies fresh paths without rebuilding views.
    updateDocument(): void { this.#renderAttributes(); }

    stopEvent(event: Event): boolean { return event.target === this.#handle && ownsResizeEvent(event); }

    ignoreMutation(mutation: MutationRecord): boolean {
      return mutation.target === this.#handle || (mutation.type === 'attributes' && (mutation.target === this.dom || mutation.target === this.contentDOM));
    }

    destroy(): void {
      this.#cancelResize?.();
      this.#handle.removeEventListener('pointerdown', this.#onPointerDown);
      this.#handle.removeEventListener('keydown', this.#onKeyDown);
      this.#handle.removeEventListener('focus', this.#onFocus);
    }

    private get editor(): Editor | null {
      const candidate = this.view as Partial<TableEditorView> | null;
      return candidate?.editor ?? null;
    }

    #renderAttributes(): void {
      const editor = this.editor;
      const attrs = tableCellDOMAttributes(this.#current, editor ? { document: editor.state.doc, path: this.getPath() } : undefined);
      this.dom.colSpan = Number(attrs.colspan) || 1;
      this.dom.rowSpan = Number(attrs.rowspan) || 1;
      for (const name of ['dir', 'data-colwidth', 'data-fountain-table-appearance', 'data-fountain-cell-appearance']) {
        if (attrs[name]) this.dom.setAttribute(name, String(attrs[name]));
        else this.dom.removeAttribute(name);
      }
      const direction = this.columnDirection;
      this.dom.dataset.fountainColumnDirection = direction === -1 ? 'rtl' : 'ltr';
      // Column geometry belongs to the table, not a cell's text override.
      // A table pinned to its reading end must expose the opposite outer
      // edge. Switch every cell together so each divider has one owner.
      const table = this.#fittedTable();
      const placement = table && (table.dataset.fountainTablePlacement ??
        (table.style.marginRight === 'auto' || !table.parentElement || getComputedStyle(table.parentElement).direction !== 'rtl' ? 'left' : 'right'));
      this.#step = placement === (direction === 1 ? 'right' : 'left') ? -1 : 1;
      const left = direction * this.#step < 0;
      this.#handle.style.left = left ? '-4px' : 'auto';
      this.#handle.style.right = left ? 'auto' : '-4px';
      if (tagName === 'th') this.dom.setAttribute('scope', String(this.#current.attrs.scope ?? 'col'));
      const previewWidth = this.dom.style.width;
      this.dom.style.cssText = String(attrs.style ?? '');
      if (this.#cancelResize) this.dom.style.width = previewWidth;
      this.contentDOM.style.padding = attrs['data-fountain-cell-appearance'] ? '0' : '';
      this.#updateResizeValue();
    }

    // Switching language must not measure every cell or change an active drag.
    refreshTableLabels(): void {
      const labels = (this.view as TableEditorView | undefined)?.tableLabels;
      const handle = this.#handle;
      const width = Number(handle.getAttribute('aria-valuenow'));
      handle.title = this.#outer ? labels?.resizeTable ?? 'Resize table width'
        : labels?.resizeColumn ?? 'Resize table column';
      handle.setAttribute('aria-label', handle.title);
      handle.setAttribute('aria-valuetext', labels?.pixels?.(width) ?? `${width} pixels`);
    }

    #updateResizeValue(): void {
      const width = this.#cancelResize && !this.#fit ? this.#previewWidth : this.#activeColumn()?.width;
      if (width === undefined) return;
      const handle = this.#handle;
      handle.setAttribute('aria-valuemin', String(Math.min(width, MIN_WIDTH)));
      handle.setAttribute('aria-valuemax', String(Math.max(width, MAX_WIDTH)));
      handle.setAttribute('aria-valuenow', String(width));
      this.refreshTableLabels();
    }

    private get columnDirection(): number {
      return getComputedStyle(this.dom.closest('table') ?? this.dom).direction === 'rtl' ? -1 : 1;
    }

    #edge(cell: { column: number; colspan: number }, width: number) {
      const column = this.#step < 0 ? cell.column : cell.column + cell.colspan - 1;
      const neighbor = column + this.#step;
      return { column, neighbor, outside: neighbor < 0 || neighbor >= width };
    }

    #activeColumn(): { column: number; tablePath: readonly number[]; width: number } | null {
      const editor = this.editor;
      if (!editor) return null;
      const path = this.getPath();
      const tablePath = path.slice(0, -2);
      try {
        const table = getNodeAtPath(editor.state.doc, tablePath);
        if (table.type.name !== 'table') return null;
        const projection = tableProjection(table);
        const cell = projection.map.cellInfo(path.slice(-2));
        if (!cell) return null;
        const { column, outside } = this.#edge(cell, projection.map.width);
        const fitted = this.#fittedTable();
        this.#outer = !!fitted && outside;
        this.#handle.style.cursor = this.#outer ? 'ew-resize' : '';
        // Stored widths in fitted grids are ratios, not rendered pixels.
        // WebKit can give <col> zero width even when the cell is visible.
        const target = outside ? fitted : fitted && (cell.colspan === 1 ? this.dom : fitted.querySelector(':scope > colgroup')?.children[column]);
        // Hidden or detached tables have no layout. Retain the exact model value there.
        const configured = Math.round(target?.getBoundingClientRect().width || 0) || projection.widths[column];
        return { column, tablePath, width: configured ?? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH,
          Math.round(this.dom.getBoundingClientRect().width / cell.colspan) || 120)) };
      } catch { return null; /* A detached/stale view cannot resize a different node. */ }
    }

    // A fixed table owns the grid. Changing just one cell width would
    // redistribute every other column when its preferred width is applied.
    #fittedTable() {
      const table = this.dom.closest('table');
      return table && (table.dataset.fountainTableLayout === 'fixed' || table.closest('[data-fountain-fit-tables]')) ? table : null;
    }

    #fittedResize() {
      const table = this.#fittedTable();
      const parent = table?.parentElement;
      const editor = this.editor;
      if (!editor || !parent || !table) return;
      const active = getActiveTableCell(editor, this.getPath());
      if (!active?.map.valid) return;
      const { map, cell, tablePath } = active;
      const { column: index, neighbor, outside } = this.#edge(cell, map.width);
      const style = getComputedStyle(parent);
      const indent = active.table.attrs.indentTwips;
      const offset = typeof indent === 'number' && !['center', 'right'].includes(String(active.table.attrs.placement)) ? Math.max(0, indent / 15) : 0;
      const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - offset;
      const width = table.getBoundingClientRect().width;
      if (!width || !(available >= MIN_WIDTH)) return;
      const columns = Array.from(table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'));
      // An existing proportional grid already scales with the outside edge.
      // Rebuilding it from rounded screen pixels loses the authored ratios.
      const proportional = columns.length === map.width && columns.every(col => col.style.width.endsWith('%'));
      const keepGrid = outside && proportional;
      const original = keepGrid ? [] : Array.from({ length: map.width }, (_, i) => {
        if (proportional) return map.columnWidth(i)!;
        const measured = columns[i]?.getBoundingClientRect().width;
        if (measured) return measured;
        const single = map.cells.find(item => item.column === i && item.colspan === 1);
        return single && table.querySelector('[data-fountain-path="' + single.path.join('.') + '"]')?.getBoundingClientRect().width
          || map.columnWidth(i) || width / map.width;
      });
      const total = original.reduce((a, b) => a + b, 0);
      const doc = editor.state.doc;
      const savedWidth = table.style.width;
      const savedColumns = columns.map(col => col.style.width);
      const pair = outside ? 0 : original[index] + original[neighbor];
      // Translate the visible divider movement back into authored units.
      // Physical widths also require the original sum to stay unchanged.
      const ratio = proportional ? total / (table.clientWidth || width) : 1;
      const physical = proportional && !savedWidth.endsWith('%');
      const minimum = Math.max(MIN_WIDTH * ratio, physical ? Math.max(MIN_WIDTH, pair - MAX_WIDTH) : 0);
      // A fitted column can already be narrower than the screen minimum.
      // Keep its starting width legal so grabbing or shrinking never widens it.
      const start = original[index];
      const lower = Math.min(start, minimum), upper = Math.max(start, pair - minimum);
      return (delta: number, finish: boolean) => {
        delta *= this.#step;
        const widths = original.slice();
        let next = width;
        if (outside) {
          const factor = active.table.attrs.placement === 'center' ? 2 : 1;
          next = Math.min(available, Math.max(Math.min(width, MIN_WIDTH * map.width), width + factor * delta));
        } else {
          widths[index] = Math.max(lower, Math.min(upper, start + delta * ratio));
          widths[neighbor] = pair - widths[index];
        }
        table.style.width = finish ? savedWidth : next + 'px';
        if (!keepGrid) columns.forEach((col, i) => { col.style.width = finish ? savedColumns[i] : widths[i] / total * 100 + '%'; });
        if (finish && delta && doc === editor.state.doc && editor.editable &&
          (outside ? Math.abs(next - width) >= .5 : widths[index] !== original[index])) {
          const tr = editor.createTransaction();
          const preferredWidth = { unit: 'percent', value: Math.min(100, Math.round(next / (available + offset) * 10000) / 100) };
          if (outside || !proportional) tr.setNodeAttrs(tablePath, { ...active.table.attrs, layout: 'fixed', preferredWidth });
          if (keepGrid) return editor.dispatch(tr.setMeta('table$resize', true));
          // Percentage grids are ratios. Avoid rounding a narrow column up on each resize.
          const scale = Math.max(1, MIN_WIDTH / Math.min(...widths));
          const grid = proportional && scale === 1 && Math.max(...widths) <= MAX_WIDTH ? widths
            : widths.map(w => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w * scale))));
          for (const item of map.cells) {
            const colwidth = grid.slice(item.column, item.column + item.colspan);
            const previous = item.node.attrs.colwidth;
            if (!Array.isArray(previous) || colwidth.some((value, i) => previous[i] !== value)) tr.setNodeAttrs(item.path, { colwidth });
          }
          editor.dispatch(tr.setMeta('table$resize', true));
        }
      };
    }

    #commit(width: number): void {
      const active = this.#activeColumn();
      if (active) resizeTableColumn(this.editor!, width, active.column, active.tablePath);
    }

    #onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0 || this.#cancelResize) return;
      const active = this.#activeColumn();
      if (!active) return;
      event.preventDefault();
      this.#handle.focus({ preventScroll: true });
      this.#cancelResize = trackResize(event, this.#onPointerMove, commit => this.#finishDrag(commit));
      this.#startX = event.clientX;
      this.#dragDirection = this.columnDirection;
      this.#dragDelta = 0;
      this.#fit = this.#fittedResize();
      this.#startWidth = this.#previewWidth = active.width;
      this.#startDOMWidth = this.dom.getBoundingClientRect().width || active.width * this.dom.colSpan;
      // The resizing state releases the CSS width cap. Start the preview at
      // the measured size before that happens, even if the pointer stays still.
      this.#fit?.(0, false);
      this.#updateResizeValue();
      this.dom.dataset.fountainResizing = 'true';
    };

    #onPointerMove = (event: MouseEvent): void => {
      // Windows Firefox reports the screen origin outside the window.
      if (event.clientX === 0 && event.clientY < 0) return;
      const delta = this.#dragDelta = (event.clientX - this.#startX) * this.#dragDirection;
      if (this.#fit) this.#fit(delta, false);
      else {
        this.#previewWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, this.#startWidth + Math.round(delta)));
        this.dom.style.width = `${Math.max(MIN_WIDTH, this.#startDOMWidth + this.#previewWidth - this.#startWidth)}px`;
      }
      this.#updateResizeValue();
    };

    #onFocus = (): void => {
      // Auto-sized columns may change without a document transaction.
      this.#updateResizeValue();
      const editor = this.editor;
      if (!editor) return;
      const path = this.getPath();
      const selection = editor.state.selection;
      if (selection instanceof CellSelection && selection.headCellPath.join('.') === path.join('.')) return;
      try {
        editor.dispatch(editor.state.createTransaction().setSelection(new CellSelection(editor.state.doc, path)));
      } catch { /* Ignore a stale handle while the table is being redrawn. */ }
    };

    #finishDrag(commit: boolean): void {
      this.#cancelResize = undefined;
      delete this.dom.dataset.fountainResizing;
      const fit = this.#fit;
      this.#fit = undefined;
      const apply = commit && this.columnDirection === this.#dragDirection;
      if (fit) fit(apply ? this.#dragDelta : 0, true);
      else if (apply && this.#previewWidth !== this.#startWidth) this.#commit(this.#previewWidth);
      this.#renderAttributes();
    }

    #onKeyDown = (event: KeyboardEvent): void => {
      if (this.#cancelResize && event.key === 'Escape') {
        event.preventDefault();
        this.#cancelResize();
        return;
      }
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!direction) return;
      const active = this.#activeColumn();
      if (!active) return;
      event.preventDefault();
      const delta = direction * this.columnDirection * (event.shiftKey ? 25 : 5);
      const fit = this.#fittedResize();
      if (fit) fit(delta, true);
      else this.#commit(active.width + delta);
    };
  };
}
