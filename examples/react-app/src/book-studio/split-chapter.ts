import { isGraphemeBoundary } from '../../../../src/core/grapheme';
import type { Editor, NodeJSON } from 'fountainjs-editor';
import type { WritingPlace } from './library';
import { schema, section, type BookSection } from './project';

/** Partition one chapter without publishing a half-completed editor transaction. */
export function splitChapter(source: BookSection, state: Editor['state'], fallbackTitle: string, mode: 'cursor' | 'title' = 'cursor') {
  const { selection, doc } = state;
  if (source.kind !== 'chapter' || selection.kind !== 'text' || !selection.isCollapsed || selection.path.length !== 2) {
    throw Error('Place the cursor in a chapter paragraph or at the start of a heading.');
  }
  const [index, run] = selection.path;
  const block = doc.content[index];
  const leaf = block?.content[run];
  if (!leaf?.isText || !['paragraph', 'heading'].includes(block.type.name)) {
    throw Error('Place the cursor in a paragraph or at the start of a heading.');
  }
  const blocks = source.body.content ?? [];
  const before = blocks.slice(0, index);
  const after = blocks.slice(index + 1);
  // The title action moves the whole block, even with the caret inside a
  // styled run. Leave the imported JSON intact so Undo split can restore it.
  const offset = mode === 'title' ? 0 : selection.from;
  const text = leaf.text ?? '';
  if (mode === 'cursor' && !isGraphemeBoundary(block.content, run, offset)) {
    throw Error('Move the cursor to the edge of the character.');
  }
  const atStart = !offset && block.content.slice(0, run).every(n => n.type.name === 'html_anchor' || (n.isText && !n.text));
  const atEnd = offset === text.length && block.content.slice(run + 1).every(n => n.isText && !n.text);
  if (!blocks[index]) throw Error('Place the cursor before the content for the new chapter.');
  if (mode === 'title') {
    const title = block.textContent.trim();
    if (!title || title.length > 512 || block.content.some(node => node.type.name === 'hard_break')) {
      throw Error('Choose a single-line chapter title of 1 to 512 characters.');
    }
    const opening = blocks[0];
    const level = opening.type === 'heading' ? opening.attrs?.level ?? 1 : 1;
    const selected = blocks[index];
    after.unshift(selected.type === 'heading' ? selected
      : { ...selected, type: 'heading', attrs: { ...selected.attrs, level } });
  } else if (atStart) after.unshift(blocks[index]);
  else if (atEnd) before.push(blocks[index]);
  else {
    if (block.type.name !== 'paragraph') throw Error('Place the cursor at the start of the heading to use it as the new chapter title.');
    const left = block.content.slice(0, run);
    const right = block.content.slice(run + 1);
    if (offset) left.push(leaf.withText(text.slice(0, offset)));
    if (offset < text.length) right.unshift(leaf.withText(text.slice(offset)));
    const attrs = Object.fromEntries(Object.entries(block.attrs)
      .filter(([key]) => key !== 'nodeId' && block.type.spec.attrs?.[key]?.keepOnSplit !== false));
    before.push(block.copy(left).toJSON());
    after.unshift(block.type.create(attrs, right).toJSON());
  }
  if (!before.length || !after.length) throw Error('Place the cursor between the two parts of the chapter.');
  function body(content: NodeJSON[]) {
    const result = { ...source.body, content };
    schema.validate(schema.nodeFromJSON(result));
    return result;
  }
  const heading = after[0].type === 'heading' && schema.nodeFromJSON(after[0]).textContent.trim();
  const next = section('chapter', heading || fallbackTitle);
  if (heading) next.titleFromHeading = true;
  else if (source.omitTitle) next.omitTitle = true;
  if (source.listHeadings) next.listHeadings = true;
  if (source.language) next.language = source.language;
  if (source.direction) next.direction = source.direction;
  next.body = body(after);
  function movePlace(place?: WritingPlace): WritingPlace | undefined {
    if (!place || place.section !== source.id) return place;
    const [blockIndex, child, ...rest] = place.path;
    const firstMoved = blocks.length - after.length;
    if (blockIndex < firstMoved) return place;
    // A split inside a paragraph creates two blocks from one. Only the
    // right fragment loses preceding inline runs and part of the cut run.
    if (blockIndex === firstMoved && before.length > firstMoved) {
      if (child < run || (child === run && place.offset < offset)) return place;
      if (child === run && offset === text.length) return place;
      const shift = run + Number(offset === text.length);
      return { section: next.id, path: [0, child - shift, ...rest], offset: place.offset - (child === run ? offset : 0) };
    }
    return { ...place, section: next.id, path: [blockIndex - firstMoved, ...place.path.slice(1)] };
  }
  return { first: { ...source, body: body(before) }, next, movePlace };
}
