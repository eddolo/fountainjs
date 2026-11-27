import { defineComponent, h, ref, watch } from 'vue';
import { addTableRow, addTableColumn, deleteTable, deleteTableRow, deleteTableColumn, getActiveTableCell,
  mergeTableCells, splitTableCell, toggleTableHeaderRow, toggleTableHeaderColumn } from '../../src/index';
import { insertFieldTable } from './tables';

const groups = [
  ['Rows', [['Add row above', editor => addTableRow(editor, 'before')], ['Add row below', addTableRow],
    ['Toggle header row', editor => toggleTableHeaderRow(editor, 0)], ['Delete row', deleteTableRow]]],
  ['Columns', [['Add column left', editor => addTableColumn(editor, 'before')], ['Add column right', addTableColumn],
    ['Toggle header column', editor => toggleTableHeaderColumn(editor, 0)], ['Delete column', deleteTableColumn]]],
  ['Cells', [['Merge cells', mergeTableCells], ['Split cell', splitTableCell]]],
  ['Table', [['Delete table', deleteTable]]],
];

export const FieldTableControl = defineComponent({
  props: { editor: Object, state: Object, disabled: Boolean },
  emits: ['refocus'],
  setup(props, { emit }) {
    const inserting = ref(false), rows = ref(3), columns = ref(3);
    watch(() => [props.disabled, props.editor], () => { inserting.value = false; });
    function finish() { inserting.value = false; emit('refocus'); }
    const size = (label, dimension) => h('label', [label, h('input', { type: 'number', min: 1, max: 10,
      value: dimension.value, onInput: e => { dimension.value = e.target.valueAsNumber; } })]);
    return () => {
      const active = props.state && getActiveTableCell(props.editor);
      return h('span', { class: 'fountain-directus-table-control' }, [
        h('select', { 'aria-label': 'Table actions', disabled: props.disabled, value: '',
          onChange: event => {
            const choice = event.target.value;
            event.target.value = '';
            if (choice === 'insert') { inserting.value = true; return; }
            const command = groups.flatMap(([, items]) => items).find(([label]) => label === choice)?.[1];
            if (command && !props.disabled) command(props.editor);
            finish();
          } }, [h('option', { value: '', disabled: true }, 'Table'),
          h('option', { value: 'insert', disabled: props.state.selection.kind !== 'text' }, 'Insert table…'),
          ...groups.map(([label, items]) => h('optgroup', { label, disabled: !active }, items.map(([name, run]) =>
            h('option', { value: name, disabled: !!active && label === 'Cells'
              && !props.editor.runCommandBatch(() => run(props.editor), { dryRun: true }) }, name))))]),
        inserting.value && !props.disabled && h('span', { role: 'group', 'aria-label': 'Table size',
          onKeydown: e => { if (e.key === 'Escape') { e.preventDefault(); finish(); } } }, [
          size('Rows', rows), size('Columns', columns),
          h('button', { type: 'button', disabled: ![rows.value, columns.value].every(n => Number.isInteger(n) && n >= 1 && n <= 10),
            onClick: () => { if (insertFieldTable(props.editor, rows.value, columns.value)) finish(); } }, 'Insert table'),
          h('button', { type: 'button', onClick: finish }, 'Cancel'),
        ]),
      ]);
    };
  },
});
