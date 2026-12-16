import {
  CellSelection,
  TableMap,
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
import { ownsResizeEvent } from './resize-event';
import { isTableColumnWidth } from '../../core/table-column-width';
import { cellAppearanceAttribute, cellAppearanceDOMAttributes } from '../../core/table-appearance';
import { textDirectionAttribute, sharedDirectionGroupAttribute, textDirectionDOMAttributes } from '../../core/text-direction';

const MIN_WIDTH = 40;
const MAX_WIDTH = 2_000;

// Private, relative geometry is shared by the views of one immutable table.
// Announcing every handle must not rebuild/scan the whole grid for every cell.
// Weak keys release old projections with the document/history that owns them.
const resizeMaps = new WeakMap<Node, { map: TableMap; widths: readonly (number | null)[] }>();

function resizeMap(table: Node): { map: TableMap; widths: readonly (number | null)[] } {
  let projection = resizeMaps.get(table);
  if (!projection) {
    const map = TableMap.create(table);
    const columns: (number | null)[] = Array(map.width).fill(null);
    for (const cell of map.cells) for (let offset = 0; offset < cell.colspan; offset += 1) {
      const column = cell.column + offset;
      const width = Array.isArray(cell.node.attrs.colwidth) ? Number(cell.node.attrs.colwidth[offset]) : 0;
      if (columns[column] === null && Number.isFinite(width) && width > 0) columns[column] = width;
    }
    projection = { map, widths: columns };
    resizeMaps.set(table, projection);
  }
  return projection;
}

function validColwidth(value: unknown): boolean {
  return value === null || (Array.isArray(value)
    && value.length <= 100
    && value.every(isTableColumnWidth));
}

export const tableCellAttributes = {
  dir: textDirectionAttribute, directionGroup: sharedDirectionGroupAttribute,
  colspan: { default: 1, validate: (value: unknown) => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 100 },
  rowspan: { default: 1, validate: (value: unknown) => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 100 },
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

interface TableEditorView { readonly editor: Editor }

export function createTableCellNodeView(tagName: 'td' | 'th'): new (
  node: Node,
  view: unknown,
  getPath: () => number[],
) => NodeViewLike {
  return class TableCellNodeView implements NodeViewLike {
    readonly dom = document.createElement(tagName);
    readonly contentDOM = document.createElement('div');
    private readonly handle = document.createElement('span');
    private current: Node;
    private startX = 0;
    private startWidth = 0;
    private startDOMWidth = 0;
    private previewWidth = 0;
    private fit?: (delta: number, finish: boolean) => number;
    private dragDelta = 0;
    private dragging = false;
    private dragDirection = 1;

    constructor(node: Node, private readonly view: unknown, private readonly getPath: () => number[]) {
      this.current = node;
      this.contentDOM.className = 'fountain-table-cell__content';
      this.dom.append(this.contentDOM);
      this.renderAttributes();
      if (!this.editor?.editable) return;
      const handle = this.handle;
      handle.className = 'fountain-table-cell__resize-handle';
      handle.contentEditable = 'false';
      handle.tabIndex = 0;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute('aria-label', 'Resize table column');
      handle.setAttribute('aria-valuemin', String(MIN_WIDTH));
      handle.setAttribute('aria-valuemax', String(MAX_WIDTH));
      handle.addEventListener('pointerdown', this.onPointerDown);
      handle.addEventListener('keydown', this.onKeyDown);
      handle.addEventListener('focus', this.onFocus);
      this.dom.append(handle);
    }

    update(node: Node): boolean {
      if (node.type !== this.current.type) return false;
      this.current = node;
      this.renderAttributes();
      return true;
    }

    // Parent appearance can change while this cell remains equal. The existing
    // post-reconciliation hook supplies fresh paths without rebuilding views.
    updateDocument(): void { this.renderAttributes(); }

    stopEvent(event: Event): boolean { return event.target === this.handle && ownsResizeEvent(event); }

    ignoreMutation(mutation: MutationRecord): boolean {
      return mutation.target === this.handle || (mutation.type === 'attributes' && (mutation.target === this.dom || mutation.target === this.contentDOM));
    }

    destroy(): void {
      this.finishDrag(false);
      this.handle.removeEventListener('pointerdown', this.onPointerDown);
      this.handle.removeEventListener('keydown', this.onKeyDown);
      this.handle.removeEventListener('focus', this.onFocus);
    }

    private get editor(): Editor | null {
      const candidate = this.view as Partial<TableEditorView> | null;
      return candidate?.editor ?? null;
    }

    private renderAttributes(): void {
      const editor = this.editor;
      const attrs = tableCellDOMAttributes(this.current, editor ? { document: editor.state.doc, path: this.getPath() } : undefined);
      this.dom.colSpan = Number(attrs.colspan) || 1;
      this.dom.rowSpan = Number(attrs.rowspan) || 1;
      if (attrs.dir) this.dom.setAttribute('dir', String(attrs.dir));
      else this.dom.removeAttribute('dir');
      const direction = this.columnDirection;
      this.dom.dataset.fountainColumnDirection = direction === -1 ? 'rtl' : 'ltr';
      // Column geometry belongs to the table, not a cell's text override.
      this.handle.style.left = direction === -1 ? '-4px' : 'auto';
      this.handle.style.right = direction === -1 ? 'auto' : '-4px';
      if (tagName === 'th') this.dom.setAttribute('scope', String(this.current.attrs.scope ?? 'col'));
      const colwidth = String(attrs['data-colwidth'] ?? '');
      if (colwidth) this.dom.dataset.colwidth = colwidth;
      else delete this.dom.dataset.colwidth;
      const previewWidth = this.dom.style.width;
      this.dom.style.cssText = String(attrs.style ?? '');
      if (this.dragging) this.dom.style.width = previewWidth;
      const appearance = attrs['data-fountain-table-appearance'];
      if (appearance) this.dom.setAttribute('data-fountain-table-appearance', String(appearance));
      else this.dom.removeAttribute('data-fountain-table-appearance');
      if (attrs['data-fountain-cell-appearance']) this.dom.dataset.fountainCellAppearance = 'true';
      else delete this.dom.dataset.fountainCellAppearance;
      this.contentDOM.style.padding = attrs['data-fountain-cell-appearance'] ? '0' : '';
      this.updateResizeValue();
    }

    private updateResizeValue(): void {
      const width = this.dragging ? this.previewWidth : this.activeColumn()?.width;
      if (width === undefined) return;
      this.handle.setAttribute('aria-valuenow', String(width));
      this.handle.setAttribute('aria-valuetext', `${width} pixels`);
    }

    private get columnDirection(): number {
      return getComputedStyle(this.dom.closest('table') ?? this.dom).direction === 'rtl' ? -1 : 1;
    }

    private activeColumn(): { column: number; tablePath: readonly number[]; width: number } | null {
      const editor = this.editor;
      if (!editor) return null;
      const path = this.getPath();
      const tablePath = path.slice(0, -2);
      try {
        const table = getNodeAtPath(editor.state.doc, tablePath);
        if (table.type.name !== 'table') return null;
        const projection = resizeMap(table);
        const cell = projection.map.cellInfo(path.slice(-2));
        if (!cell) return null;
        const column = cell.column + cell.colspan - 1;
        const configured = projection.widths[column];
        const measured = configured === null ? Math.round(this.dom.getBoundingClientRect().width / cell.colspan) : 0;
        return { column, tablePath, width: configured ?? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, measured || 120)) };
      } catch { return null; /* A detached/stale view cannot resize a different node. */ }
    }

    // A fixed table owns the grid. Changing just one cell width would
    // redistribute every other column when its preferred width is applied.
    private fittedResize() {
      const table = this.dom.closest('table');
      const parent = table?.parentElement;
      const editor = this.editor;
      if (!editor || !parent || !table || (table.dataset.fountainTableLayout !== 'fixed' && !table.closest('[data-fountain-fit-tables]'))) return;
      const active = getActiveTableCell(editor, this.getPath());
      if (!active?.map.valid) return;
      const { map, cell, tablePath } = active;
      const index = cell.column + cell.colspan - 1;
      const outside = index === map.width - 1;
      const style = getComputedStyle(parent);
      const indent = active.table.attrs.indentTwips;
      const offset = typeof indent === 'number' && !['center', 'right'].includes(String(active.table.attrs.placement)) ? Math.max(0, indent / 15) : 0;
      const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - offset;
      const width = table.getBoundingClientRect().width;
      if (!width || !(available >= MIN_WIDTH)) return;
      const columns = Array.from(table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'));
      const original = Array.from({ length: map.width }, (_, i) => {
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
      const pair = original[index] + (original[index + 1] ?? 0);
      const minimum = Math.min(MIN_WIDTH, pair / 2);
      return (delta: number, finish: boolean) => {
        const widths = original.slice();
        let next = width;
        if (outside) {
          const factor = active.table.attrs.placement === 'center' ? 2 : 1;
          next = Math.min(available, Math.max(Math.min(width, MIN_WIDTH * map.width), width + factor * delta));
        } else {
          widths[index] = Math.max(minimum, Math.min(pair - minimum, original[index] + delta));
          widths[index + 1] = pair - widths[index];
        }
        table.style.width = finish ? savedWidth : next + 'px';
        columns.forEach((col, i) => { col.style.width = finish ? savedColumns[i] : widths[i] / total * 100 + '%'; });
        if (finish && delta && doc === editor.state.doc && editor.editable &&
          (outside ? Math.abs(next - width) >= .5 : widths[index] !== original[index])) {
          const tr = editor.createTransaction();
          const preferredWidth = { unit: 'percent', value: Math.min(100, Math.round(next / (available + offset) * 10000) / 100) };
          tr.setNodeAttrs(tablePath, { ...active.table.attrs, layout: 'fixed', preferredWidth });
          // Percentage grids are ratios. Avoid rounding a narrow column up on each resize.
          const scale = Math.max(1, MIN_WIDTH / Math.min(...widths));
          const grid = widths.map(w => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w * scale))));
          for (const item of map.cells) {
            const colwidth = grid.slice(item.column, item.column + item.colspan);
            const previous = item.node.attrs.colwidth;
            if (!Array.isArray(previous) || colwidth.some((value, i) => previous[i] !== value)) tr.setNodeAttrs(item.path, { colwidth });
          }
          editor.dispatch(tr.setMeta('table$resize', true));
        }
        return Math.round(widths[index] * next / total);
      };
    }

    private commit(width: number): boolean {
      const editor = this.editor;
      const active = this.activeColumn();
      return Boolean(editor && active && resizeTableColumn(editor, width, active.column, active.tablePath));
    }

    private onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      const active = this.activeColumn();
      if (!active) return;
      event.preventDefault();
      this.handle.focus({ preventScroll: true });
      this.dragging = true;
      this.startX = event.clientX;
      this.dragDirection = this.columnDirection;
      this.dragDelta = 0;
      this.fit = this.fittedResize();
      this.startWidth = active.width;
      this.startDOMWidth = this.dom.getBoundingClientRect().width || active.width * Number(this.current.attrs.colspan || 1);
      this.previewWidth = active.width;
      this.updateResizeValue();
      this.dom.dataset.fountainResizing = 'true';
      window.addEventListener('pointermove', this.onPointerMove);
      window.addEventListener('pointerup', this.onPointerUp, { once: true });
      window.addEventListener('pointercancel', this.onPointerCancel, { once: true });
    };

    private onPointerMove = (event: PointerEvent): void => {
      if (!this.dragging) return;
      // Windows Firefox reports the screen origin outside the window.
      if (event.clientX === 0 && event.clientY < 0) return;
      const delta = this.dragDelta = (event.clientX - this.startX) * this.dragDirection;
      if (this.fit) {
        this.previewWidth = this.fit(delta, false);
        this.updateResizeValue();
        return;
      }
      this.previewWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, this.startWidth + Math.round(delta)));
      this.dom.style.width = `${Math.max(MIN_WIDTH, this.startDOMWidth + this.previewWidth - this.startWidth)}px`;
      this.updateResizeValue();
    };

    private onPointerUp = (): void => { this.finishDrag(true); };
    private onPointerCancel = (): void => { this.finishDrag(false); };

    private onFocus = (): void => {
      // Auto-sized columns may change without a document transaction.
      this.updateResizeValue();
      const editor = this.editor;
      if (!editor) return;
      const path = this.getPath();
      const active = getActiveTableCell(editor);
      if (editor.state.selection instanceof CellSelection && active?.cell.path.join('.') === path.join('.')) return;
      try {
        editor.dispatch(editor.state.createTransaction().setSelection(new CellSelection(editor.state.doc, path)));
      } catch { /* Ignore a stale handle while the table is being redrawn. */ }
    };

    private finishDrag(commit: boolean): void {
      if (!this.dragging) return;
      this.dragging = false;
      window.removeEventListener('pointermove', this.onPointerMove);
      window.removeEventListener('pointerup', this.onPointerUp);
      window.removeEventListener('pointercancel', this.onPointerCancel);
      delete this.dom.dataset.fountainResizing;
      const fit = this.fit;
      this.fit = undefined;
      if (fit) fit(commit && this.columnDirection === this.dragDirection ? this.dragDelta : 0, true);
      else if (commit && this.previewWidth !== this.startWidth && this.columnDirection === this.dragDirection) this.commit(this.previewWidth);
      this.renderAttributes();
    }

    private onKeyDown = (event: KeyboardEvent): void => {
      if (this.dragging && event.key === 'Escape') {
        event.preventDefault();
        this.finishDrag(false);
        return;
      }
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!direction) return;
      const active = this.activeColumn();
      if (!active) return;
      event.preventDefault();
      const delta = direction * this.columnDirection * (event.shiftKey ? 25 : 5);
      const fit = this.fittedResize();
      if (fit) fit(delta, true);
      else this.commit(active.width + delta);
    };
  };
}
