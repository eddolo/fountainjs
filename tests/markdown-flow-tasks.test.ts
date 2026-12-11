import { describe, expect, it, vi } from 'vitest';
import { MarkdownImporter, MarkdownExporter, Schema, type MarkdownHTMLFlowContext } from '../src/headless';
import { CoreSchemaSpec } from '../src/extensions';
import { ServerHTMLImporter } from '../src/html/server';

describe('Markdown task paragraph boundaries', () => {
  const schema = new Schema(CoreSchemaSpec);

  it.each([
    ['- [ ] # Check the access rules', '# Check the access rules', false],
    ['- [x] > Quote the approval', '> Quote the approval', true],
    ['- [ ] - Record the exact flag', '- Record the exact flag', false],
    ['4. [X] ---', '---', true],
  ])('treats same-line content as a task paragraph: %s', (source, text, checked) => {
    const parsed = MarkdownImporter.parseWithSource(source, schema);
    const item = parsed.document.child(0).child(0);
    expect(item.type.name).toBe('task_item');
    expect(item.attrs.checked).toBe(checked);
    expect(item.child(0).type.name).toBe('paragraph');
    expect(item.textContent).toBe(text);
    expect(MarkdownExporter.exportWithSource(parsed.document, parsed.source).markdown).toBe(source);
    expect(MarkdownImporter.parse(MarkdownExporter.export(parsed.document), schema).toJSON()).toEqual(parsed.document.toJSON());
  });

  it.each([' ', '\t'])('keeps indented blocks after a task marker on its own line (%j)', marker => {
    const source = ['- [' + marker + ']', '', '  Read __the notes__.', '', '  - [X] Double-check.', '- [X] Publish.'].join('\r\n');
    const { document, source: snapshot } = MarkdownImporter.parseWithSource(source, schema);
    expect(document.childCount).toBe(1);
    const list = document.child(0);
    expect(list.childCount).toBe(2);
    const first = list.child(0);
    expect(first.type.name).toBe('task_item');
    expect(first.attrs.checked).toBe(false);
    expect(first.content.map(node => node.type.name)).toEqual(['paragraph', 'task_list']);
    expect(first.child(0).textContent).toBe('Read the notes.');
    expect(first.child(1).child(0).attrs.checked).toBe(true);
    expect(list.child(1).attrs.checked).toBe(true);
    expect(MarkdownExporter.exportWithSource(document, snapshot).markdown).toBe(source);
    const checked = first.withAttrs({ ...first.attrs, checked: true });
    const changed = document.copy([list.copy([checked, list.child(1)])]);
    expect(MarkdownExporter.exportWithSource(changed, snapshot).markdown).toBe(source.replace('[' + marker + ']', '[x]'));
    const canonical = MarkdownExporter.export(changed);
    expect(MarkdownImporter.parse(canonical, schema).toJSON()).toEqual(changed.toJSON());
  });

  it('keeps a Setext heading inside a recognized task', () => {
    const list = MarkdownImporter.parse('- [x] Heading\n  -------', schema).child(0);
    expect(list.type.name).toBe('task_list');
    expect(list.child(0).attrs.checked).toBe(true);
    expect(list.child(0).child(0).type.name).toBe('heading');
    expect(list.textContent).toBe('Heading');
  });

  it('keeps lazy continuation in a task inside a blockquote', () => {
    const doc = MarkdownImporter.parse('> - [x] # Keep the literal prefix\nand the next line', schema);
    expect(doc.childCount).toBe(1);
    expect(doc.child(0).type.name).toBe('blockquote');
    const item = doc.child(0).child(0).child(0);
    expect(item.child(0).type.name).toBe('paragraph');
    expect(item.textContent).toBe('# Keep the literal prefix and the next line');
  });

  it('does not discover link definitions inside literal checklist text', () => {
    const doc = MarkdownImporter.parse('- [ ] > [guide]: /internal\n\nSee [guide].', schema);
    expect(doc.child(0).textContent).toBe('> [guide]: /internal');
    expect(doc.child(1).textContent).toBe('See [guide].');
    expect(doc.child(1).content.every(node => node.marks.length === 0)).toBe(true);
  });

  it('preserves nested source when toggling a checkbox before literal block punctuation', () => {
    const source = '- [ ] # Check access\r\n  - [ ] Verify guests\r\n- [X] > Record approval\r\n';
    const parsed = MarkdownImporter.parseWithSource(source, schema);
    const list = parsed.document.child(0);
    const item = list.child(0).withAttrs({ ...list.child(0).attrs, checked: true });
    const changed = parsed.document.copy([list.copy([item, list.child(1)])]);
    expect(MarkdownExporter.exportWithSource(changed, parsed.source).markdown).toBe(source.replace('[ ] #', '[x] #'));
  });

  it('keeps a real heading authored as the first block of a task through canonical export', () => {
    const heading = schema.node('heading', { level: 2 }, [schema.text('Approval')]);
    const task = schema.node('task_item', { checked: true }, [heading]);
    const doc = schema.node('doc', {}, [schema.node('task_list', {}, [task])]);
    const saved = MarkdownExporter.export(doc);
    expect(saved).toBe('- [x] \n  ## Approval');
    expect(MarkdownImporter.parse(saved, schema).toJSON()).toEqual(doc.toJSON());
  });
});

describe('task-aware Markdown HTML source recovery', () => {
  const schema = new Schema(CoreSchemaSpec);
  const find = (node: ReturnType<typeof MarkdownImporter.parse>, type: string): typeof node[] =>
    [...(node.type.name === type ? [node] : []), ...node.content.flatMap(child => find(child, type))];
  const bodies = [
    '- [ ] Inspect logs\n- [x] Notify team',
    '- [X] **Notify** team\n\n- [ ] Check again',
    '- [ ] Inspect logs  \n  Check timestamps\n- [x] Notify team',
    '- [ ] Parent\n  - [x] Child\n  - [ ] Second child',
    '3. Tasks\n   - [ ] First\n   - [x] Second',
    '> - [x] ![Diagram](/diagram.png "Caption") reviewed\n> - [ ] Follow up',
    '- [ ] # Heading\n- [x] Done',
    '- [ ] Parent\n\n  > Nested quote\n\n- [x] Done',
    '- [ ] Code\n\n  ```js\n  const x = 1;\n  ```\n\n- [x] Done',
  ];
  it.each(bodies)('preserves complete task trees and exact source: %s', body => {
    for (const ending of ['\n', '\r\n']) {
      const source = `<blockquote>\n\n${body}\n\n</blockquote>\n`.replaceAll('\n', ending);
      const fallback = vi.fn();
      const result = MarkdownImporter.parseWithSource(source, schema, {
        parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: fallback,
      });
      expect(fallback).not.toHaveBeenCalled();
      expect(result.document.child(0).type.name).toBe('blockquote');
      expect(find(result.document, 'task_list').map(node => node.toJSON())).toEqual(
        find(MarkdownImporter.parse(body, schema), 'task_list').map(node => node.toJSON()));
      expect(find(result.document, 'task_list').length).toBeGreaterThan(0);
      expect(MarkdownExporter.exportWithSource(result.document, result.source).markdown).toBe(source);
      schema.validate(result.document);
    }
  });

  it.each(['pre', 'select', 'textarea', 'script'])('refuses task flattening inside %s', tag => {
    const source = `<div><${tag}>\n\n- [x] Done\n- [ ] Pending\n\n</${tag}></div>`;
    const fallback = vi.fn();
    const result = MarkdownImporter.parseWithSource(source, schema, {
      parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: fallback,
    });
    expect(fallback).toHaveBeenCalled();
    expect(result.document.toJSON()).toEqual(MarkdownImporter.parse(source, schema).toJSON());
    expect(MarkdownExporter.exportWithSource(result.document, result.source).markdown).toBe(source);
  });

  it.each(['task_list', 'task_item'])('refuses custom %s metadata rather than dropping it', type => {
    const custom = new Schema({ ...CoreSchemaSpec, nodes: { ...CoreSchemaSpec.nodes,
      [type]: { ...CoreSchemaSpec.nodes[type], attrs: { ...CoreSchemaSpec.nodes[type].attrs, owner: { default: 'Alice' } } },
    } });
    const source = '<blockquote>\n\n- [x] Done\n\n</blockquote>';
    const fallback = vi.fn();
    const result = MarkdownImporter.parseWithSource(source, custom, {
      parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: fallback,
    });
    expect(fallback).toHaveBeenCalledOnce();
    expect(result.document.toJSON()).toEqual(MarkdownImporter.parse(source, custom).toJSON());
    expect(MarkdownExporter.exportWithSource(result.document, result.source).markdown).toBe(source);
  });

  it('exposes cached, deeply frozen task syntax with explicit checked state', () => {
    let context: MarkdownHTMLFlowContext | undefined;
    const inline = vi.fn(() => null);
    MarkdownImporter.parse('<blockquote>\n\n- [x] **Done**\n- [ ] Pending\n\n</blockquote>', schema, {
      parseHTMLInline: inline, parseHTMLFlow(_segments, _schema, value) { context = value; return null; },
    });
    const calls = inline.mock.calls.length;
    const tree = context!.readBlockSources!();
    expect(context!.readBlockSources!()).toBe(tree);
    const tasks = tree.find(source => source.kind === 'taskList');
    expect(tasks?.kind).toBe('taskList');
    if (tasks?.kind !== 'taskList') throw new Error('Missing task source');
    expect(Object.isFrozen(tasks.children)).toBe(true);
    expect(tasks.children.map(item => item.kind === 'taskItem' && item.checked)).toEqual([true, false]);
    for (const item of tasks.children) {
      expect(Object.isFrozen(item)).toBe(true);
      if (item.kind !== 'taskItem') throw new Error('Missing task item source');
      expect(Object.isFrozen(item.children)).toBe(true);
      expect(item.children.flatMap(child => child.blocks)).toEqual(item.blocks[0].content);
    }
    expect(inline).toHaveBeenCalledTimes(calls);
  });

  it('refuses HTML that changes task text instead of silently reinterpreting it', () => {
    const source = '<blockquote>\n\n- [x] <b>Done</b>\n\n</blockquote>';
    const fallback = vi.fn();
    const result = MarkdownImporter.parseWithSource(source, schema, {
      parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: fallback,
    });
    expect(fallback).toHaveBeenCalledOnce();
    expect(result.document.toJSON()).toEqual(MarkdownImporter.parse(source, schema).toJSON());
    expect(MarkdownExporter.exportWithSource(result.document, result.source).markdown).toBe(source);
  });
});

it.each([
  '- Plain\n- [x] Done\n- [ ] Pending',
  '3. [ ] Pending\n4. Plain\n5. [x] Done',
])('retains mixed lists through HTML flow and refuses raw-text flattening: %s', body => {
  const schema = new Schema(CoreSchemaSpec);
  const source = '<blockquote>\n\n' + body + '\n\n</blockquote>';
  const fallback = vi.fn();
  const result = MarkdownImporter.parseWithSource(source, schema, {
    parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: fallback,
  });
  expect(fallback).not.toHaveBeenCalled();
  expect(result.document.child(0).child(0).toJSON()).toEqual(MarkdownImporter.parse(body, schema).child(0).toJSON());
  expect(MarkdownExporter.exportWithSource(result.document, result.source).markdown).toBe(source);
  for (const tag of ['pre', 'select', 'textarea', 'script']) {
    const raw = `<div><${tag}>\n\n${body}\n\n</${tag}></div>`;
    const refused = vi.fn();
    MarkdownImporter.parseWithSource(raw, schema, { parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow, onHTMLFlowFallback: refused });
    expect(refused).toHaveBeenCalled();
  }
});
