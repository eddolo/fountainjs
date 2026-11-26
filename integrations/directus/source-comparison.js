// Keep both sources copyable and bound the comparison cost for large fields.
export function changedRegion(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return { prefix: before.slice(0, start), original: before.slice(start, oldEnd),
    replacement: after.slice(start, newEnd), suffix: before.slice(oldEnd) };
}
