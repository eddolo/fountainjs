/** Finds a single replacement while keeping unchanged Unicode code points intact. */
export function mathSourceChange(before: string, after: string): { from: number; to: number; text: string } {
  const oldPoints = Array.from(before), newPoints = Array.from(after);
  const length = Math.min(oldPoints.length, newPoints.length);
  let start = 0, end = 0, from = 0, suffix = 0;
  while (start < length && oldPoints[start] === newPoints[start]) from += oldPoints[start++]!.length;
  while (start + end < length && oldPoints[oldPoints.length - 1 - end] === newPoints[newPoints.length - 1 - end]) {
    suffix += oldPoints[oldPoints.length - 1 - end++]!.length;
  }
  return { from, to: before.length - suffix, text: after.slice(from, after.length - suffix) };
}
