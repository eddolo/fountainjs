import type { NodeType } from '../schema';

/** HTML signed integer parsing with the native reflected `ol.start` long range. */
export function htmlOrderedListStart(value: string | null): number {
  const prefix = /^[\t\n\f\r ]*([+-]?\d+)/u.exec(value ?? '')?.[1];
  const parsed = prefix === undefined ? NaN : Number(prefix);
  return Number.isInteger(parsed) && parsed >= -2147483648 && parsed <= 2147483647 ? parsed : 1;
}

interface TaskElement {
  readonly children: ArrayLike<TaskElement>;
  readonly tagName: string;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
}

export function isHTMLTaskList(element: TaskElement) {
  const type = element.getAttribute('data-type');
  return type === 'task-list' || type === 'taskList';
}

/** Use the item's own leading control. Nested lists and arbitrary form
 * controls do not provide a completion state for their ancestor.
 */
export function htmlTaskChecked(item: TaskElement, taskList: boolean, taskType: NodeType) {
  const type = item.getAttribute('data-type');
  if (type === 'list-item') return;
  let input = item.children[0];
  if (input?.tagName.toLowerCase() === 'p') input = input.children[0];
  if (input?.tagName.toLowerCase() === 'label') input = input.children[0];
  const checkbox = input?.tagName.toLowerCase() === 'input' && input.getAttribute('type')?.toLowerCase() === 'checkbox' ? input : undefined;
  const declared = taskList || type === 'task-item' || type === 'taskItem';
  if (!declared && !(checkbox && (checkbox.hasAttribute('disabled') || /(?:^|\s)task-list-item(?:\s|$)/u.test(item.getAttribute('class') ?? '')))) return;
  const value = item.getAttribute('data-checked');
  if (value === 'inapplicable') return taskType.spec.attrs?.checked?.validate?.(value) === false ? false : value;
  if (value === 'false') return false;
  return value === 'true' || type === 'taskItem' && value === '' || checkbox?.hasAttribute('checked') === true;
}
