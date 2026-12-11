export const contentsHierarchyMessage = 'Some nested contents entries moved to a higher level to follow the reading order. Their links were retained.';

/** Retain a group's hierarchy while its links remain contiguous in chapter order. */
export function orderContentsByChapter<Entry extends { readonly children: readonly Entry[] }>(
  entries: readonly Entry[], chapter: (entry: Entry) => number | undefined,
): { entries: Entry[]; hierarchyChanged: boolean } {
  const links: { entry: Entry; ancestors: readonly Entry[]; chapter: number }[] = [];
  const collect = (items: readonly Entry[], ancestors: readonly Entry[]) => {
    for (const entry of items) {
      const index = chapter(entry);
      if (index !== undefined) links.push({ entry, ancestors, chapter: index });
      if (entry.children.length) collect(entry.children, [...ancestors, entry]);
    }
  };
  collect(entries, []);
  links.sort((a, b) => a.chapter - b.chapter);

  const result: Entry[] = [], emitted = new Set<Entry>(), open = new Map<Entry, Entry[]>();
  let previous: readonly Entry[] = [], hierarchyChanged = false;
  const append = (entry: Entry, target: Entry[]) => {
    const children: Entry[] = [];
    target.push({ ...entry, children });
    open.set(entry, children);
    emitted.add(entry);
    return children;
  };
  for (const { entry, ancestors } of links) {
    let shared = 0;
    while (shared < ancestors.length && previous[shared] === ancestors[shared]) shared++;
    for (let index = shared; index < previous.length; index++) open.delete(previous[index]);

    let target = result;
    for (const ancestor of ancestors) {
      const children = open.get(ancestor);
      if (children) target = children;
      else if (!emitted.has(ancestor) && chapter(ancestor) === undefined) target = append(ancestor, target);
      // A linked parent may come later, or a previously emitted group may
      // have closed. Keep the link next in the nearest open original group.
      else hierarchyChanged = true;
    }
    append(entry, target);
    previous = [...ancestors, entry];
  }
  return { entries: result, hierarchyChanged };
}
