// Synthetic, disconnected editors only. Use a local Vite library build.
import { build } from 'vite';
import { chromium, firefox, webkit } from '@playwright/test';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { sparseSource } from './sparse-paragraph-experiment.mjs';

// --retained-move runs only the duplicate paragraph regression with the public Yjs adapter.
const retainedMove = process.argv.includes('--retained-move');
const mathCheck = process.argv.includes('--math');
const codeCheck = process.argv.includes('--code');
const quoteLine = process.argv.includes('--multiline-into-quote') ? 1 : process.argv.includes('--multiline-out-of-quote') ? 0 : -1;
const multiline = quoteLine >= 0 || process.argv.includes('--multiline');
const breaks = multiline || process.argv.includes('--breaks');
const discussion = process.argv.includes('--discussion');
const peers = process.argv.includes('--peers');
const ranges = process.argv.includes('--ranges');
if (ranges && (!peers || process.argv.includes('--sparse'))) throw Error('--ranges requires --peers with the default adapter');
const directedTask = process.argv.includes('--directed-task');
const metadata = process.argv.includes('--metadata');
const direction = process.argv.includes('--direction');
const structuredLayout = process.argv.includes('--structured-layout');
const layoutCheck = structuredLayout || process.argv.includes('--layout');
if (structuredLayout && process.argv.includes('--sparse')) throw Error('Structured attributes require the public adapter');
const burst = process.argv.includes('--burst');
const awarenessFixture = process.argv.find(arg => arg.startsWith('--awareness='))?.slice('--awareness='.length);
if (peers && (!awarenessFixture || burst)) throw Error('--peers requires --awareness=<fixture> without --burst');
if (burst && !awarenessFixture) throw Error('--burst requires --awareness=<fixture>');
let awarenessEntry;
if (awarenessFixture) {
  // Use the existing pinned comparison fixture without adding an editor dependency.
  const fixture = createRequire(resolve(awarenessFixture, 'package.json'));
  const collaboration = createRequire(fixture.resolve('@tiptap/extension-collaboration'));
  const binding = createRequire(collaboration.resolve('y-prosemirror'));
  awarenessEntry = resolve(binding.resolve('y-protocols/awareness'), '../../awareness.js');
}
const reviewImport = awarenessEntry ? "export * as protocol from 'virtual:awareness';" : discussion ? "import * as comments from './comments.js';export {comments};" : '';
const rejoin = process.argv.includes('--rejoin');
const emptyPaste = process.argv.includes('--empty-paste');
const leaveQuote = process.argv.includes('--leave-quote-paste');
const quotePaste = leaveQuote || process.argv.includes('--quote-paste');
const cellPaste = process.argv.includes('--cell-paste');
const listPaste = process.argv.includes('--list-paste');
const crossPaste = cellPaste || listPaste || quotePaste || process.argv.includes('--cross-paste');
const imagePaste = process.argv.includes('--image-paste');
const selectionPaste = imagePaste || crossPaste || process.argv.includes('--selection-paste');
const multi = selectionPaste || emptyPaste || process.argv.includes('--block-paste');
const markedReplace = process.argv.includes('--marked-replace');
const prefixPaste = process.argv.includes('--prefix-paste');
const suffixPaste = process.argv.includes('--suffix-paste');
const edgePaste = prefixPaste || suffixPaste;
const phrasePaste = process.argv.includes('--phrase-paste');
const pasteCheck = phrasePaste || multi || edgePaste || process.argv.includes('--paste');
const captionCheck = process.argv.includes('--captions');
const entry = resolve(process.argv[2] ?? 'dist', 'sparse-keys.mjs');
const paragraphExample = resolve('examples/react-app/src/shared-paragraphs.ts');
const bundle = await build({
  configFile: false,
  resolve: { dedupe: ['yjs'] },
  logLevel: 'error',
  plugins: [
    {
      name: 'sparse-keys',
      resolveId(id, importer) {
        if (id === 'virtual:paragraph-example') return paragraphExample;
        if (importer?.replaceAll('\\', '/') === paragraphExample.replaceAll('\\', '/') && id.startsWith('fountainjs-editor')) {
          const name = id.split('/')[1] ?? 'index';
          return resolve(process.argv[2] ?? 'dist', name + '.js');
        }
        if (id === entry) return entry;
        if (id === 'virtual:awareness') return awarenessEntry;
      },
      load(id) {
        if (id === entry && (retainedMove || ((directedTask || direction || layoutCheck || metadata || awarenessEntry || mathCheck || codeCheck || breaks || discussion || rejoin || captionCheck || pasteCheck || markedReplace) && !process.argv.includes('--sparse'))))
          return reviewImport + (structuredLayout ? "export {sharedParagraphs} from 'virtual:paragraph-example';" : '')
            + "import * as core from './index.js';import * as Y from 'yjs';import * as adapter from './yjs.js';export {core,Y,adapter};";
        if (id === entry)
          return (
            reviewImport + "import * as core from './index.js';import * as Y from 'yjs';export {core,Y};export const adapter=" + sparseSource() + ';'
          );
      },
    },
  ],
  build: { write: false, lib: { entry, name: 'fixture', formats: ['iife'] } },
});
const engines = peers ? [chromium] : [chromium, firefox, webkit];
const selectedEngine = process.env.FOUNTAIN_CLIPBOARD_ENGINE;
if (selectedEngine && !engines.some(engine => engine.name() === selectedEngine))
  throw Error('Requested clipboard browser is unavailable for this check.');
for (const engine of engines) {
  if (selectedEngine && engine.name() !== selectedEngine) continue;
  const browser = await engine.launch({ headless: process.env.FOUNTAIN_CLIPBOARD_HEADED !== '1' });
  try {
    const page = await browser.newPage();
    if (burst) {
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:02Z'));
    }
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
    );
    await page.route('**/figure.png', (route) =>
      route.fulfill({ path: resolve('tests/fixtures/cross-container-figure.png'), contentType: 'image/png' })
    );
    await page.goto('https://room.invalid/');
    await page.setContent(
      '<main style="display:flex;gap:40px"><article id="a"></article><article id="b"></article></main>'
    );
    await page.addStyleTag({ path: resolve('src/styles.css') });
    await page.addScriptTag({ content: [bundle].flat()[0].output[0].code });
    await page.evaluate(
      ({ duplicate, multiline, quoteLine, directedTask, direction, layoutCheck, peers, burst, mathCheck, pasteCheck, phrasePaste, markedReplace, prefixPaste, edgePaste, multi, emptyPaste, selectionPaste, crossPaste, imagePaste, quotePaste, leaveQuote, cellPaste, listPaste }) => {
        const { core, Y, adapter } = window.fixture;
        const reviews = window.fixture.comments && new window.fixture.comments.InMemoryCommentsStore();
        const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
        function destination() {
          if (imagePaste) return [{ type: 'paragraph', content: [
            { type: 'text', text: 'ABx' },
            { type: 'inline_image', attrs: { src: '/figure.png', alt: 'Plot', width: '2em', height: '1em' } },
            { type: 'text', text: 'xCD' },
          ] }];
          if (crossPaste) {
            const content = ['ABx', 'Middle', 'xCD'].map(paragraph);
            if (cellPaste || listPaste) {
              const items = [...content, paragraph('Outside')].map(node => ({
                type: cellPaste ? 'table_cell' : 'list_item', content: [node],
              }));
              if (listPaste) items[2].content.push(paragraph('Continuation'));
              const wrapper = cellPaste
                ? { type: 'table', content: [{ type: 'table_row', content: items }] }
                : { type: 'bullet_list', content: items };
              return [wrapper, paragraph('Tail')];
            }
            if (leaveQuote) return [{ type: 'blockquote', content: content.slice(0, 2) }, content[2], paragraph('Tail')];
            return quotePaste ? [{ type: 'blockquote', content }, paragraph('Tail')] : content;
          }
          return [paragraph(emptyPaste ? '' : selectionPaste ? 'ABxxCD' : 'ABCD')];
        }
        function open(document, id, seed) {
          if (direction || markedReplace || layoutCheck) document.clientID = seed ? 202 : 101;
          if (edgePaste) document.clientID = seed === prefixPaste ? 202 : 101;
          const awareness = window.fixture.protocol && new window.fixture.protocol.Awareness(document);
          const user = { id, name: id, color: '#7048e8' };
          const kit = window.fixture.sharedParagraphs?.({ document, user, captureTimeout: 0 }) ?? core.composeExtensions([
            ...(mathCheck ? [core.MathExtension] : []),
            ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
            adapter.createYjsCollaborationExtension({
              document,
              captureTimeout: 0,
              awareness, ...(burst ? {} : { presenceThrottleMs: 0 }),
              user,
            }),
            ...(reviews ? [window.fixture.comments.createCommentsExtension({
              user: { id, name: id }, adapter: () => reviews.createAdapter(),
            })] : []),
          ]);
          const editor = core.createEditor({
            schema: kit.schema,
            plugins: kit.plugins,
            ...(seed || (layoutCheck && !window.fixture.sharedParagraphs)
              ? {
                  content: {
                    type: 'doc',
                    content: directedTask ? [{ type: 'task_list', content: [
                      { type: 'task_item', attrs: { dir: 'rtl', checked: false }, content: [paragraph('Review')] },
                    ] }] : markedReplace ? [{ type: 'paragraph', content: [
                      { type: 'text', text: 'Ao', marks: [{ type: 'strong' }] },
                      { type: 'text', text: 'ldZ' },
                    ] }] : direction ? [
                      { type: 'direction_scope', attrs: { dir: 'auto', directionGroup: 'opening', nodeId: 'scope' },
                        content: [paragraph('123'), paragraph('שלום')] },
                      { ...paragraph('Next'), attrs: { dir: 'auto', directionGroup: 'opening' } },
                      { type: 'paragraph', content: [
                        { type: 'text', text: 'See ' },
                        { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [{ type: 'text', text: 'שלום' }] },
                        { type: 'text', text: ' now' },
                      ] },
                    ] : peers ? Array.from({ length: 5000 }, (_, i) => paragraph('Paragraph ' + i)) : multi
                      ? [
                          { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
                          {
                            type: 'paragraph',
                            content: [{ type: 'text', text: 'Second', marks: [{ type: 'strong' }] }],
                          },
                          ...destination(),
                        ]
                      : phrasePaste
                      ? ['Soup-chicken stock and soy', 'Tare is the concentrated seasoning'].map(text => ({
                          type: 'paragraph', attrs: { align: 'center' },
                          content: [{ type: 'text', text, marks: [{ type: 'strong' }] }],
                        }))
                      : pasteCheck
                      ? [
                          {
                            type: 'paragraph',
                            content: [
                              { type: 'text', text: 'rich', marks: [{ type: 'strong' }] },
                              { type: 'text', text: ' text' },
                            ],
                          },
                          { type: 'paragraph', content: [{ type: 'text', text: edgePaste ? 'ABxxCD' : 'ABCD' }] },
                        ]
                      : quoteLine >= 0 ? ['water', 'fall', 'Tail'].map((text, i) => {
                          const paragraph = { type: 'paragraph', content: [{ type: 'text', text }] };
                          return i === quoteLine ? { type: 'blockquote', content: [paragraph] } : paragraph;
                        })
                      : (duplicate ? ['same', 'same'] : multiline ? ['water', 'fall'] : ['waterfall']).map((text) => ({
                          type: 'paragraph',
                          ...(layoutCheck && { attrs: { ...(!window.fixture.sharedParagraphs && { nodeId: 'opening' }), emphasis: 'explicit', layout: { unit: 'pt', firstLineIndent: 3 } } }),
                          content: [{ type: 'text', text }],
                        })),
                  },
                }
              : {}),
          });
          const state = core.getCollaborationState(editor);
          if (state?.status !== 'connected') throw Error(state?.error?.message ?? 'Editor failed to connect');
          const host = window.document.getElementById(id);
          const view = host && new core.EditorView(host, editor);
          return { document, editor, view, awareness };
        }

        const a = open(new Y.Doc(), 'a', true);
        if (peers) {
          const bytes = Y.encodeStateAsUpdate(a.document);
          const writers = Array.from({ length: 12 }, (_, i) => {
            const doc = new Y.Doc();
            Y.applyUpdate(doc, bytes);
            return open(doc, 'author-' + i, false);
          });
          window.rooms = { a, writers };
          return;
        }
        const copy = new Y.Doc();
        Y.applyUpdate(copy, Y.encodeStateAsUpdate(a.document));
        const b = open(copy, 'b', false);
        window.rooms = { a, b };
        window.sync = () => {
          const send = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
          send(a.document, b.document);
          send(b.document, a.document);
          for (const { editor } of [a, b])
            if (core.getCollaborationState(editor).status !== 'connected')
              throw Error(JSON.stringify(core.getCollaborationState(editor)));
          if (JSON.stringify(a.editor.getJSON()) !== JSON.stringify(b.editor.getJSON()))
            throw Error('Editor mismatch');
        };
      },
      { duplicate: retainedMove, multiline, quoteLine, directedTask, direction, layoutCheck, peers, burst, mathCheck, pasteCheck, phrasePaste, markedReplace, prefixPaste, edgePaste, multi, emptyPaste, selectionPaste, crossPaste, imagePaste, quotePaste, leaveQuote, cellPaste, listPaste }
    );
    async function sync(expected) {
      await page.evaluate(() => window.sync());
      for (const id of ['a', 'b'])
        assert.deepEqual(await page.locator('#' + id + ' :is(p,h2)').allTextContents(), expected);
    }
    async function caret(id, line, offset) {
      await page
        .locator('#' + id + ' p')
        .nth(line)
        .click();
      await page.keyboard.press('Home');
      for (let i = 0; i < offset; i++) await page.keyboard.press('ArrowRight');
    }
    async function history(id, redo = false) {
      assert.ok(
        await page.evaluate(
          ({ id, redo }) => {
            const { core } = window.fixture;
            return (redo ? core.redoCollaboration : core.undoCollaboration)(window.rooms[id].editor);
          },
          { id, redo }
        )
      );
    }
    if (directedTask) {
      const check = async (text, checked) => {
        await sync([text, '']);
        for (const id of ['a', 'b']) {
          const item = page.locator('#' + id + ' li');
          assert.equal(await item.getAttribute('dir'), 'rtl');
          assert.equal(await item.locator('input').isChecked(), checked);
        }
      };
      await check('Review', false);
      const label = page.locator('#b li p');
      await label.click();
      await label.evaluate(el => window.getSelection().collapse(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode(), 6));
      await page.keyboard.type('!');
      await page.locator('#a input[data-fountain-task-toggle]').click();
      await check('Review!', true);
      await history('a');
      await check('Review!', false);
      await history('a', true);
      await check('Review!', true);
      await history('b');
      await check('Review', true);
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed RTL task toggle, peer typing and independent undo');
      continue;
    }
    if (markedReplace) {
      await caret('b', 0, 1);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
      assert.equal(await page.evaluate(() => window.getSelection().toString()), 'old');
      await page.keyboard.insertText('new');
      await caret('a', 0, 4);
      await page.keyboard.type(']');
      await caret('a', 0, 1);
      await page.keyboard.type('[');
      const check = async (text, bold) => {
        await sync([text]);
        for (const id of ['a', 'b'])
          assert.equal((await page.locator('#' + id + ' strong').allTextContents()).join(''), bold);
      };
      await check('A[new]Z', 'A[new');
      await history('b');
      await check('A[old]Z', 'A[o');
      await history('b', true);
      await check('A[new]Z', 'A[new');
      await history('a');
      await check('Anew]Z', 'Anew');
      await history('a', true);
      await check('A[new]Z', 'A[new');
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'preserved brackets across mixed-format typing and independent history');
      continue;
    }
    if (direction) {
      const check = async (first, scope, next, grouped = true) => {
        await sync([first, 'שלום', 'Next', 'See שלום now']);
        for (const id of ['a', 'b']) {
          const actual = await page.locator('#' + id + ' [data-fountain-direction-scope]').evaluate(el => [
            getComputedStyle(el).direction, getComputedStyle(el.nextElementSibling).direction,
            el.dataset.fountainDirectionGroup ?? null, el.nextElementSibling.dataset.fountainDirectionGroup,
          ]);
          assert.deepEqual(actual, [scope, next, grouped ? 'opening' : null, 'opening']);
        }
      };
      await check('123', 'rtl', 'rtl');
      await caret('a', 0, 0);
      await page.keyboard.type('A');
      await check('A123', 'ltr', 'ltr');
      await history('a');
      await check('123', 'rtl', 'rtl');
      await page.evaluate(() => {
        const { editor } = window.rooms.b;
        const { core } = window.fixture;
        editor.dispatch(editor.createTransaction().setSelection(new core.NodeSelection(editor.state.doc, [0])));
        if (!core.setTextDirection(editor, 'rtl')) throw Error('Could not set scope direction');
      });
      await history('a', true);
      await check('A123', 'rtl', 'ltr', false);
      await history('b');
      await check('A123', 'ltr', 'ltr');
      await history('a');
      await check('123', 'rtl', 'rtl');
      assert.deepEqual(errors, []);
      const phrase = async (suffix, bold) => {
        await sync(['123', 'שלום', 'Next', 'See שלום' + suffix + ' now']);
        for (const id of ['a', 'b']) {
          const bdi = page.locator('#' + id + ' bdi[dir="rtl"]');
          assert.equal(await bdi.textContent(), 'שלום' + suffix);
          assert.deepEqual(await bdi.locator('strong').allTextContents(), bold ? ['של'] : []);
        }
      };
      const formatter = process.argv.includes('--peer-format') ? 'b' : 'a';
      for (const marked of [false, true]) {
        if (marked) {
          await page.evaluate(id => {
            const { editor } = window.rooms[id];
            const path = [2, 1, 0];
            editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.range(path, 0, path, 2)));
            if (!window.fixture.core.toggleMark(editor, 'strong')) throw Error('Cannot mark phrase prefix');
          }, formatter);
          await phrase('', true);
        }
        await page.locator('#a bdi').click();
        await page.evaluate(marked => {
          const { editor } = window.rooms.a, peer = window.rooms.b.editor;
          const path = [2, 1, 0], end = marked ? [2, 1, 1] : path, offset = marked ? 2 : 4;
          editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.range(path, 0, end, offset)));
          const clip = new DataTransfer();
          clip.setData('text/html', '<em>ABC</em>');
          clip.setData('text/plain', 'ABC');
          const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clip });
          if (event.clipboardData?.getData('text/html') !== clip.getData('text/html'))
            Object.defineProperty(event, 'clipboardData', { value: clip });
          if (document.activeElement.dispatchEvent(event)) throw Error('Whole phrase paste ignored');
          peer.dispatch(peer.createTransaction().insertText(end, offset, '!'));
        }, marked);
        const wholePhrase = async () => {
          await sync(['123', 'שלום', 'Next', 'See ABC! now']);
          for (const id of ['a', 'b']) {
            const span = page.locator('#' + id + ' bdi[dir="rtl"]');
            assert.equal(await span.textContent(), 'ABC!');
            assert.equal(await span.locator('em').textContent(), 'ABC');
            assert.equal(await span.locator('strong').count(), 0);
          }
        };
        await wholePhrase();
        await history('a');
        await phrase('!', marked);
        await history('a', true);
        await wholePhrase();
        await history('a');
        await phrase('!', marked);
        await history('b');
        await phrase('', marked);
        if (marked) {
          if (formatter === 'b') {
            // A deleted typing entry and the restored bold now share one Undo.
            await page.evaluate(() => {
              const { editor } = window.rooms.b;
              editor.dispatch(editor.createTransaction().insertText([2, 1, 1], 2, '?'));
            });
            await phrase('?', true);
            await page.evaluate(() => {
              const { editor } = window.rooms.a;
              editor.dispatch(editor.createTransaction().replaceText([2, 1, 1], 2, 3, ''));
            });
            await phrase('', true);
          }
          await history(formatter);
          await phrase('', false);
        }
      }
      await page.locator('#a bdi').click();
      await page.evaluate(() => {
        const { editor } = window.rooms.a;
        editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.cursor([2, 1, 0], 4)));
      });
      await page.keyboard.type('!');
      await page.evaluate(() => {
        const { editor } = window.rooms.b;
        editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.range([2, 1, 0], 0, [2, 1, 0], 2)));
        if (!window.fixture.core.toggleMark(editor, 'strong')) throw Error('Inline formatting failed');
      });
      await phrase('!', true);
      await page.locator('#a bdi').click();
      const pasteItalic = (from, to) => page.evaluate(({ from, to }) => {
        const { editor } = window.rooms.a;
        editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.range(...from, ...to)));
        const clip = new DataTransfer();
        clip.setData('text/html', '<em>אב</em>');
        clip.setData('text/plain', 'אב');
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clip });
        if (event.clipboardData?.getData('text/html') !== clip.getData('text/html'))
          Object.defineProperty(event, 'clipboardData', { value: clip });
        if (document.activeElement.dispatchEvent(event)) throw Error('Directional paste ignored');
      }, { from, to });
      await pasteItalic([[2, 1, 0], 1], [[2, 1, 1], 1]);
      const pastedPhrase = async () => {
        await sync(['123', 'שלום', 'Next', 'See שאבם! now']);
        for (const id of ['a', 'b']) {
          const bdi = page.locator('#' + id + ' bdi[dir="rtl"]');
          assert.equal(await bdi.textContent(), 'שאבם!');
          assert.deepEqual(await bdi.locator('strong').allTextContents(), ['ש']);
          assert.deepEqual(await bdi.locator('em').allTextContents(), ['אב']);
        }
      };
      await pastedPhrase();
      await history('a');
      await phrase('!', true);
      await history('a', true);
      await pastedPhrase();
      await history('a');
      await phrase('!', true);
      await history('b');
      await phrase('!', false);
      await history('a');
      await phrase('', false);
      {
        await page.locator('#a bdi').click();
        await page.evaluate(() => {
          const { editor } = window.rooms.a;
          editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.cursor([2, 1, 0], 2)));
        });
        await page.keyboard.press('Enter');
        await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
        for (const id of ['a', 'b'])
          assert.deepEqual(await page.locator('#' + id + ' bdi[dir="rtl"]').allTextContents(), ['של', 'ום']);
        await page.evaluate(() => {
          const { editor } = window.rooms.b;
          const { core } = window.fixture;
          editor.dispatch(editor.createTransaction().setSelection(core.Selection.cursor([3, 0, 0], 1)));
          if (!core.setInlineDirection(editor, 'ltr')) throw Error('Could not change second phrase direction');
        });
        const directions = async expected => {
          await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
          for (const id of ['a', 'b'])
            assert.deepEqual(await page.locator('#' + id + ' bdi').evaluateAll(nodes =>
              nodes.map(node => getComputedStyle(node).direction)), expected);
        };
        await directions(['rtl', 'ltr']);
        await history('b');
        await directions(['rtl', 'rtl']);
        await page.keyboard.press('Backspace');
        await sync(['123', 'שלום', 'Next', 'See שלום now']);
        await page.keyboard.press('Enter');
        await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
        await page.keyboard.press('Backspace');
        await sync(['123', 'שלום', 'Next', 'See שלום now']);
        await page.keyboard.type('B');
        await sync(['123', 'שלום', 'Next', 'See שלBום now']);
        await history('a');
        await history('a');
        await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
        await page.evaluate(() => {
          const { editor } = window.rooms.a;
          editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.cursor([3, 0], 0)));
        });
        await page.keyboard.type('P');
        await sync(['123', 'שלום', 'Next', 'See של', 'Pום now']);
        for (const id of ['a', 'b'])
          assert.deepEqual(await page.locator('#' + id + ' bdi[dir="rtl"]').allTextContents(), ['של', 'ום']);
        await history('a');
        await history('a');
        await sync(['123', 'שלום', 'Next', 'See שלום now']);
        await page.keyboard.type('XY');
        await sync(['123', 'שלום', 'Next', 'See שלXYום now']);
        for (const id of ['a', 'b'])
          assert.deepEqual(await page.locator('#' + id + ' bdi[dir="rtl"]').allTextContents(), ['של', 'ום']);
        await pasteItalic([[2, 2], 0], [[2, 2], 2]);
        await sync(['123', 'שלום', 'Next', 'See שלאבום now']);
        for (const id of ['a', 'b']) {
          assert.deepEqual(await page.locator('#' + id + ' bdi[dir="rtl"]').allTextContents(), ['של', 'ום']);
          assert.deepEqual(await page.locator('#' + id + ' em').allTextContents(), ['אב']);
        }
        await history('a');
        await sync(['123', 'שלום', 'Next', 'See שלXYום now']);
        for (const [query, expected] of [['XY', 'See שלZום now'], ['של', 'See ZXYום now']]) {
          assert.equal(await page.evaluate(query =>
            window.fixture.core.replaceAllText(window.rooms.a.editor, query, 'Z'), query), query === 'XY' ? 1 : 2);
          await sync(['123', query === 'XY' ? 'שלום' : 'Zום', 'Next', expected]);
          await history('a');
          await sync(['123', 'שלום', 'Next', 'See שלXYום now']);
        }
        await history('a');
        await history('a');
        await sync(['123', 'שלום', 'Next', 'See שלום now']);
        await history('a');
        await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
        await history('a');
        await phrase('', false);
        await page.locator('#a bdi').click();
        await page.evaluate(() => {
          const { editor } = window.rooms.a;
          editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.cursor([2, 1, 0], 2)));
        });
        await page.keyboard.press('Enter');
        await sync(['123', 'שלום', 'Next', 'See של', 'ום now']);
        await pasteItalic([[3, 0, 0], 0], [[3, 0, 0], 2]);
        await page.evaluate(() => {
          const { editor } = window.rooms.b;
          editor.dispatch(editor.createTransaction().insertText([3, 0, 0], 2, '!'));
        });
        const splitPaste = async pasted => {
          const tail = pasted ? 'אב!' : 'ום!';
          await sync(['123', 'שלום', 'Next', 'See של', tail + ' now']);
          for (const id of ['a', 'b']) {
            const spans = page.locator('#' + id + ' bdi[dir="rtl"]');
            assert.deepEqual(await spans.allTextContents(), ['של', tail]);
            assert.deepEqual(await spans.last().locator('em').allTextContents(), pasted ? ['אב'] : []);
          }
        };
        await splitPaste(true);
        await history('a');
        await splitPaste(false);
        await history('a', true);
        await splitPaste(true);
        console.log(engine.name(), 'passed paragraph split, backspace and undo inside RTL text');
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed shared direction, scope override, inline peer typing, formatting, rich paste, undo and redo');
      continue;
    }
    if (layoutCheck) {
      await caret('b', 0, 5);
      await page.keyboard.type('s');
      await page.evaluate(() => {
        const { a, b } = window.rooms;
        for (const [room, settings] of [[a, { spacingAfter: 12 }], [b, { spacingBefore: 6, keepLinesTogether: true }]]) {
          const { editor } = room;
          editor.dispatch(editor.createTransaction().setNodeAttrs([0], {
            ...editor.state.doc.child(0).attrs, layout: { unit: 'pt', firstLineIndent: 3, ...settings },
          }));
        }
      });
      const check = async (spacing, together) => {
        await sync(['watersfall']);
        for (const id of ['a', 'b']) {
          const style = await page.locator('#' + id + ' p').evaluate(el =>
            [el.style.marginBlockStart, el.style.marginBlockEnd, el.style.breakInside]);
          assert.deepEqual(style, [together ? '6pt' : '', spacing ? '12pt' : '', together ? 'avoid' : '']);
        }
      };
      if (!structuredLayout && !process.argv.includes('--sparse')) {
        await sync(['watersfall']);
        const layout = await page.evaluate(() => window.rooms.a.editor.state.doc.child(0).attrs.layout);
        if (!layout || (layout.spacingAfter !== 12 && layout.keepLinesTogether !== true))
          throw Error('Both layout edits were lost');
        const spacing = layout.spacingAfter === 12, together = layout.keepLinesTogether === true;
        await check(spacing, together);
        assert.deepEqual(errors, []);
        console.log(engine.name(), browser.version(), 'default layout conflict', { spacing, together });
        continue;
      }
      await check(true, true);
      await page.evaluate(() => {
        for (const [id, change] of [['a', { firstLineIndent: 8 }], ['b', { hangingIndent: 6 }]]) {
          const { editor } = window.rooms[id];
          const attrs = editor.state.doc.child(0).attrs;
          const { firstLineIndent, ...layout } = attrs.layout;
          editor.dispatch(editor.createTransaction().setNodeAttrs([0], { ...attrs, layout: { ...layout, ...change } }));
        }
      });
      await check(true, true);
      const indent = await page.locator('#a p').evaluate(el => el.style.textIndent);
      assert.ok(['8pt', '-6pt'].includes(indent), indent);
      assert.equal(await page.locator('#b p').evaluate(el => el.style.textIndent), indent);
      await page.evaluate(() => {
        const { editor } = window.rooms.a;
        const attrs = editor.state.doc.child(0).attrs;
        const { firstLineIndent, hangingIndent, ...layout } = attrs.layout;
        editor.dispatch(editor.createTransaction().setNodeAttrs([0], { ...attrs, layout }));
      });
      await check(true, true);
      assert.equal(await page.locator('#b p').evaluate(el => el.style.textIndent), '');
      await history('a');
      await check(true, true);
      assert.equal(await page.locator('#b p').evaluate(el => el.style.textIndent), indent);
      await history('a');
      await check(true, true);
      assert.equal(await page.locator('#a p').evaluate(el => el.style.textIndent), '-6pt');
      await history('b');
      await check(true, true);
      for (const id of ['a', 'b'])
        assert.equal(await page.locator('#' + id + ' p').evaluate(el => el.style.textIndent), '3pt');
      await history('a');
      await check(false, true);
      await history('a', true);
      await check(true, true);
      await history('b');
      await check(true, false);
      if (structuredLayout) {
        const ids = () => page.evaluate(() => window.rooms.a.editor.getJSON().content.map(n => n.attrs.nodeId));
        const [original] = await ids();
        assert.ok(original);
        await caret('a', 0, 5);
        await page.keyboard.press('Enter');
        await sync(['water', 'sfall']);
        const splitIds = await ids();
        assert.equal(splitIds[0], original);
        assert.ok(splitIds[1] && splitIds[1] !== splitIds[0]);
        await history('a');
        await check(true, false);
        await history('a', true);
        await sync(['water', 'sfall']);
        assert.deepEqual(await ids(), splitIds);
        await history('a');
        await check(true, false);
        await caret('a', 0, 5);
        const paste = rich => page.evaluate(rich => {
          const clip = new DataTransfer();
          if (rich) clip.setData('text/html', '<p>One</p><p><strong>Middle</strong></p><p>Two</p>');
          clip.setData('text/plain', ' one\nMiddle\nTwo ');
          const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clip });
          if (event.clipboardData?.getData('text/plain') !== clip.getData('text/plain') || (rich && event.clipboardData.getData('text/html') !== clip.getData('text/html')))
            Object.defineProperty(event, 'clipboardData', { value: clip });
          window.rooms.a.view.dom.dispatchEvent(event);
        }, rich);
        await paste(false);
        await sync(['water one', 'Middle', 'Two sfall']);
        const pasted = await ids();
        assert.equal(new Set(pasted).size, 3);
        assert.ok(pasted.every(Boolean));
        await history('a');
        await check(true, false);
        await caret('a', 0, 5);
        await paste(true);
        const richBlocks = ['water', 'One', 'Middle', 'Two', 'sfall'];
        await sync(richBlocks);
        const richIds = await ids();
        assert.equal(new Set(richIds).size, richBlocks.length);
        assert.ok(richIds.every(Boolean));
        assert.equal(await page.locator('#b strong').textContent({ timeout: 2000 }), 'Middle');
        await history('a');
        await check(true, false);
        await history('a', true);
        await sync(richBlocks);
        assert.deepEqual(await ids(), richIds);
        await caret('b', 2, 3);
        await page.keyboard.type('X');
        await sync(['water', 'One', 'MidXdle', 'Two', 'sfall']);
        await history('b');
        await sync(richBlocks);
        await history('a');
        await check(true, false);
      }
      await caret('a', 0, 3);
      assert.ok(await page.evaluate(() => window.fixture.core.setBlockType(window.rooms.a.editor, 'heading', { level: 2 })));
      const checkEmphasis = async tag => {
        await sync(['watersfall']);
        for (const id of ['a', 'b']) {
          const block = page.locator('#' + id + ' ' + tag);
          assert.equal(await block.getAttribute('data-fountain-emphasis'), 'explicit');
          assert.equal(await block.evaluate(el => getComputedStyle(el).fontWeight), '400');
        }
      };
      await checkEmphasis('h2');
      await history('a');
      await checkEmphasis('p');
      await history('a', true);
      await checkEmphasis('h2');
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed spacing, competing indents, pagination, normal-weight heading, peer typing and independent undo');
      continue;
    }
    if (metadata) {
      await caret('b', 0, 5);
      await page.keyboard.type('s');
      await page.evaluate(() => {
        const { a, b } = window.rooms;
        a.editor.dispatch(a.editor.createTransaction().setNodeAttrs([], { title: 'River' }).insertText([0, 0], 0, 'New '));
        b.editor.dispatch(b.editor.createTransaction().setNodeAttrs([], { author: 'Ada' }));
      });
      const check = async (attrs) => {
        await sync([attrs.title ? 'New watersfall' : 'watersfall']);
        for (const id of ['a', 'b'])
          assert.deepEqual(await page.evaluate(id => window.rooms[id].editor.state.doc.attrs, id), attrs);
      };
      await check({ title: 'River', author: 'Ada' });
      await history('a');
      await check({ author: 'Ada' });
      await history('a', true);
      await check({ title: 'River', author: 'Ada' });
      await history('b');
      await check({ title: 'River' });
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed atomic title and body edits with concurrent author, typing and independent history');
      continue;
    }
    if (peers) {
      const result = await page.evaluate(measureRanges => {
        const { a, writers } = window.rooms, { core, protocol } = window.fixture;
        const rows = writers.map((_, i) => 4999 - i * 400);
        const delivery = [], typing = [];
        const positions = new Map();
        function check() {
          const state = core.getCollaborationState(a.editor);
          if (state.status !== 'connected' || state.presences.length !== writers.length)
            throw Error('Incomplete active author set');
          for (const { user, selection } of state.presences) {
            const { row, offset } = positions.get(user.id);
            const position = core.textPointToPosition(a.editor.state.doc, [row, 0], offset);
            if (selection?.anchor !== position || selection.head !== position + 3)
              throw Error('Stale selection for ' + user.id);
          }
        }
        for (let round = 0; round < 14; round++) {
          const packets = writers.map(({ editor, awareness }, i) => {
            const offset = (round + i) % 6;
            core.selectText(editor, [rows[i], 0], offset, offset + 3);
            positions.set('author-' + i, { row: rows[i], offset });
            return protocol.encodeAwarenessUpdate(awareness, [awareness.clientID]);
          });
          const start = performance.now();
          for (const packet of packets) protocol.applyAwarenessUpdate(a.awareness, packet, 'peer');
          delivery.push(performance.now() - start);
          check();
          const at = performance.now();
          a.editor.dispatch(a.editor.createTransaction().insertText([0, 0], 0, 'X'));
          typing.push(performance.now() - at);
          check();
          const highlights = document.querySelectorAll('#a .fountain-collaboration-selection');
          if (highlights.length !== writers.length || Array.from(highlights).some(el => el.textContent.length !== 3))
            throw Error('Missing painted ranges');
        }
        const result = { authors: writers.length, delivery, typing };
        if (measureRanges) {
          // The writer still has the original snapshot. Each range on the
          // receiver must have moved by the number of insertions above it.
          const source = writers[0].editor, doc = source.state.doc;
          const writer = core.getCollaborationAdapter(source), reader = core.getCollaborationAdapter(a.editor);
          const anchors = Array.from({ length: 200 }, (_, i) => {
            const from = core.textPointToPosition(doc, [i * 25 + 24, 0], 2);
            const value = writer.captureRelativeRange(doc, from, from + 3);
            if (!value) throw Error('Missing shared range');
            return { value, expected: from + typing.length };
          });
          result.rangeCount = anchors.length;
          result.ranges = Array.from({ length: 14 }, () => {
            const start = performance.now();
            const resolved = anchors.map(({ value }) => reader.resolveRelativeRange(a.editor.state.doc, value));
            const elapsed = performance.now() - start;
            if (resolved.some((range, i) => range?.from !== anchors[i].expected || range.to !== anchors[i].expected + 3))
              throw Error('Incorrect peer range after typing');
            return elapsed;
          });
        }
        return result;
      }, ranges);
      assert.deepEqual(errors, []);
      const median = samples => {
        const measured = samples.slice(4).sort((a, b) => a - b);
        return +((measured[4] + measured[5]) / 2).toFixed(2);
      };
      console.log(JSON.stringify({ chromium: browser.version(), ...result,
        deliveryMs: median(result.delivery), typingMs: median(result.typing),
        ...(ranges && { rangesMs: median(result.ranges) }) }));
      continue;
    }
    if (awarenessEntry) {
      const send = () => page.evaluate(() => {
        const { a, b } = window.rooms, { protocol } = window.fixture;
        const data = protocol.encodeAwarenessUpdate(a.awareness, [a.awareness.clientID]);
        protocol.applyAwarenessUpdate(b.awareness, data, 'peer');
      });
      const presence = () => page.evaluate(() =>
        window.fixture.core.getCollaborationState(window.rooms.b.editor).presences);
      const highlight = page.locator('#b .fountain-collaboration-selection');
      const cursor = page.locator('.fountain-widget-overlay .fountain-collaboration-caret');
      const snapshot = () => page.evaluate(() => Array.from(window.fixture.Y.encodeStateAsUpdate(window.rooms.a.document)));
      const before = await snapshot();
      if (burst) {
        await page.evaluate(() => {
          const { a } = window.rooms;
          window.writes = 0;
          a.awareness.on('update', () => window.writes++);
        });
        const writes = () => page.evaluate(() => window.writes);
        const select = (...offsets) => page.evaluate(values => {
          const { core } = window.fixture, { editor } = window.rooms.a;
          for (const offset of values) core.selectText(editor, [0, 0], offset);
        }, offsets);
        await select(1, 2, 3, 4, 5);
        await page.clock.runFor(31);
        assert.equal(await writes(), 0);
        await select(6);
        await page.clock.runFor(1);
        assert.equal(await writes(), 1);
        await send();
        assert.deepEqual((await presence())[0]?.selection, { anchor: 7, head: 7 });
        await select(7, 8, 6);
        await page.clock.runFor(32);
        assert.equal(await writes(), 1);
        assert.deepEqual(await snapshot(), before);
        await page.evaluate(() => {
          const { editor } = window.rooms.a;
          for (const char of 'XYZ') window.fixture.core.insertText(editor, char);
          window.sync();
        });
        await page.clock.runFor(32);
        await send();
        // The original pin still points before the same suffix. A peer
        // follows the document update without needing another packet.
        assert.equal(await writes(), 1);
        assert.deepEqual((await presence())[0]?.selection, { anchor: 10, head: 10 });
        await select(12);
        assert.equal(await writes(), 2);
        await send();
        assert.deepEqual((await presence())[0]?.selection, { anchor: 13, head: 13 });
        await page.evaluate(() => {
          const { editor } = window.rooms.a;
          for (const char of 'end') window.fixture.core.insertText(editor, char);
          window.sync();
        });
        await page.clock.runFor(32);
        await send();
        // Retained uses an end sentinel. Compact pins the last character.
        const afterTyping = process.argv.includes('--sparse') ? 3 : 2;
        assert.equal(await writes(), afterTyping);
        assert.deepEqual((await presence())[0]?.selection, { anchor: 16, head: 16 });
        await page.clock.runFor(32);
        await select(3, 1);
        assert.equal(await writes(), afterTyping + 1);
        assert.ok(await page.evaluate(() => window.fixture.core.disconnectCollaboration(window.rooms.a.editor)));
        await page.clock.runFor(64);
        assert.equal(await writes(), afterTyping + 2);
        await send();
        assert.deepEqual(await presence(), []);
        assert.ok(await page.evaluate(() => window.fixture.core.reconnectCollaboration(window.rooms.a.editor)));
        assert.equal(await writes(), afterTyping + 3);
        await send();
        assert.deepEqual((await presence())[0]?.selection, { anchor: 2, head: 2 });
        assert.deepEqual(errors, []);
        console.log(engine.name(), browser.version(), 'passed cursor burst, cancellation, typing, disconnect and immediate reconnect');
        continue;
      }
      await caret('a', 0, 5);
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
      await send();
      assert.deepEqual((await presence())[0]?.selection, { anchor: 6, head: 10 });
      assert.deepEqual(await highlight.allTextContents(), ['fall']);
      await cursor.waitFor({ state: 'visible', timeout: 2000 });
      assert.equal(await cursor.count(), 1);
      assert.equal(await cursor.getAttribute('aria-label'), "a's cursor");
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
      await send();
      assert.deepEqual((await presence())[0]?.selection, { anchor: 10, head: 6 });
      assert.deepEqual(await snapshot(), before);
      if (process.argv.includes('--sparse')) {
        await page.evaluate(() => {
          const { awareness } = window.rooms.a;
          const value = awareness.getLocalState().fountain;
          window.originalCursor = value;
          awareness.setLocalStateField('fountain', { ...value, room: 'compact-v3:' + crypto.randomUUID() });
        });
        await send();
        assert.deepEqual(await presence(), []);
        assert.equal(await highlight.count(), 0);
        await page.evaluate(() => window.rooms.a.awareness.setLocalStateField('fountain', window.originalCursor));
        await send();
        assert.deepEqual((await presence())[0]?.selection, { anchor: 10, head: 6 });
      }
      await caret('b', 0, 0);
      await page.keyboard.type('X');
      assert.deepEqual((await presence())[0]?.selection, { anchor: 11, head: 7 });
      assert.deepEqual(await highlight.allTextContents(), ['fall']);
      await page.evaluate(() => window.sync());
      await history('b');
      await page.evaluate(() => window.sync());
      assert.deepEqual((await presence())[0]?.selection, { anchor: 10, head: 6 });
      assert.ok(await page.evaluate(() => window.fixture.core.disconnectCollaboration(window.rooms.a.editor)));
      await send();
      assert.deepEqual(await presence(), []);
      assert.equal(await cursor.count(), 0);
      assert.equal(await highlight.count(), 0);
      assert.ok(await page.evaluate(() => window.fixture.core.reconnectCollaboration(window.rooms.a.editor)));
      await caret('a', 0, 2);
      await send();
      assert.deepEqual((await presence())[0]?.selection, { anchor: 3, head: 3 });
      await cursor.waitFor({ state: 'visible', timeout: 2000 });
      assert.equal(await highlight.count(), 0);
      assert.ok(await page.evaluate(() => window.fixture.core.insertTable(window.rooms.a.editor, { rows: 2, columns: 2 })));
      await page.evaluate(() => window.sync());
      for (const kind of ['all', 'gap', 'node', 'cell']) {
        const expected = await page.evaluate(kind => {
          const { core } = window.fixture, { editor } = window.rooms.a;
          const doc = editor.state.doc;
          const table = core.nodeRangeAtPath(doc, [1]);
          const start = [1, 1, 1], end = [1, 0, 0];
          const selection = kind === 'all' ? new core.AllSelection(doc)
            : kind === 'gap' ? new core.GapSelection(doc, table.from)
            : kind === 'node' ? new core.NodeSelection(doc, [1])
            : new core.CellSelection(doc, start, end);
          editor.dispatch(editor.createTransaction().setSelection(selection));
          if (kind === 'all') return { anchor: 0, head: doc.nodeSize - 2 };
          if (kind === 'gap') return { anchor: table.from, head: table.from };
          if (kind === 'node') return { anchor: table.from, head: table.to };
          return { anchor: core.nodeRangeAtPath(doc, start).to, head: core.nodeRangeAtPath(doc, end).from };
        }, kind);
        await send();
        assert.deepEqual((await presence())[0]?.selection, expected, kind);
        if (kind === 'cell') {
          await caret('b', 0, 0);
          await page.keyboard.type('Z');
          assert.deepEqual((await presence())[0]?.selection, { anchor: expected.anchor + 1, head: expected.head + 1 });
        }
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed remote selections, direction, typing, undo, reconnect and structural cursors');
      continue;
    }
    if (mathCheck) {
      const formula = (id, kind) => page.locator('#' + id + ' [data-fountain-math="' + kind + '"]');
      async function checkMath(kind, source, label) {
        await page.evaluate(() => window.sync());
        for (const id of ['a', 'b']) {
          const math = formula(id, kind);
          assert.equal(await math.count(), 1);
          assert.equal(await math.getAttribute('data-latex'), source);
          assert.equal(await math.getAttribute('aria-label'), label || 'Math expression: ' + source);
          assert.equal(await math.locator('.fountain-math__output').textContent(), source);
        }
      }
      await caret('a', 0, 2);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
      assert.equal(await page.evaluate(() => getSelection().toString()), 'ter');
      assert.ok(await page.evaluate(() => window.fixture.core.insertInlineMath(window.rooms.a.editor, 'x', 'Variable x')));
      await checkMath('inline', 'x', 'Variable x');
      assert.equal(await page.locator('#b p').textContent(), 'waxfall');
      await history('a');
      await sync(['waterfall']);
      await history('a', true);
      await checkMath('inline', 'x', 'Variable x');
      await caret('a', 0, 0);
      assert.ok(await page.evaluate(() => window.fixture.core.insertMathBlock(window.rooms.a.editor, 'y', 'Variable y')));
      await checkMath('block', 'y', 'Variable y');
      for (const [kind, initial, next] of [['inline', 'x', 'x^2'], ['block', 'y', 'y^3']]) {
        const math = formula('b', kind);
        await math.locator('.fountain-math__output').click({ timeout: 3000 });
        const input = math.getByLabel('Edit math source');
        assert.equal(await input.inputValue(), initial);
        await input.fill(next, { timeout: 3000 });
        await input.press(kind === 'inline' ? 'Enter' : 'Control+Enter');
        await checkMath(kind, next);
        await history('b');
        await checkMath(kind, initial, 'Variable ' + initial);
        await history('b', true);
        await checkMath(kind, next);
        await formula('a', kind).locator('.fountain-math__output').click({ timeout: 3000 });
        await page.keyboard.press('Delete');
        await page.evaluate(() => window.sync());
        assert.equal(await formula('b', kind).count(), 0);
        await history('a');
        await checkMath(kind, next);
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed inline and display equations, source editing, accessible labels and author undo/redo');
      continue;
    }
    if (codeCheck) {
      async function checkSource(source, language = 'python', numbers = false) {
        await page.evaluate(() => window.sync());
        for (const id of ['a', 'b']) {
          const pre = page.locator('#' + id + ' pre');
          assert.equal(await pre.count(), 1);
          assert.equal(await pre.getAttribute('data-language'), language);
          assert.equal(await pre.getAttribute('data-line-numbers'), String(numbers));
          assert.equal(await pre.locator('code').first().textContent(), source);
        }
      }
      await caret('a', 0, 0);
      assert.ok(await page.evaluate(() => window.fixture.core.insertBlock(
        window.rooms.a.editor, 'code_block', { language: 'python', lineNumbers: false }
      )));
      await checkSource('');
      await page.locator('#a pre').click();
      await page.keyboard.type('def square(x):');
      await page.keyboard.press('Enter');
      await page.keyboard.type('    return x ** 2');
      const source = 'def square(x):\n    return x ** 2';
      await checkSource(source);
      await page.keyboard.type('0');
      await page.evaluate(() => {
        const { editor } = window.rooms.b;
        editor.dispatch(editor.createTransaction().setNodeAttrs([1], { language: 'python3', lineNumbers: true }));
      });
      await checkSource(source + '0', 'python3', true);
      await history('b');
      await checkSource(source + '0');
      await history('a');
      await checkSource(source);
      await history('b', true);
      await checkSource(source, 'python3', true);
      await caret('a', 0, 0);
      assert.ok(await page.evaluate(() => window.fixture.core.setBlockType(
        window.rooms.a.editor, 'code_block', { language: 'text' }
      )));
      await page.evaluate(() => window.sync());
      assert.deepEqual(await page.locator('#b pre').allTextContents(), ['waterfall', source]);
      await history('a');
      await checkSource(source, 'python3', true);
      await page.locator('#b pre').click();
      await page.keyboard.press('Control+End');
      const pasted = '\n\t# <literal> **raw**  \n';
      await page.evaluate(text => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        clipboardData.setData('text/html', '<b>Wrong rich content</b>');
        const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
        // Firefox can discard constructor-supplied clipboard data.
        // This check exercises the paste handler with a known payload.
        if (event.clipboardData?.getData('text/plain') !== text)
          Object.defineProperty(event, 'clipboardData', { value: clipboardData });
        if (event.clipboardData.getData('text/plain') !== text) throw Error('Clipboard event lost source');
        const selection = window.rooms.b.editor.state.selection;
        if (selection.path[0] !== 1) throw Error('Unexpected caret ' + JSON.stringify(selection));
        if (document.activeElement.dispatchEvent(event)) throw Error('Paste ignored at ' + document.activeElement.tagName);
      }, pasted);
      await checkSource(source + pasted, 'python3', true);
      await history('b');
      await checkSource(source, 'python3', true);
      await page.evaluate(() => {
        const { editor } = window.rooms.a;
        editor.dispatch(editor.createTransaction().setNodeAttrs([1], { language: 'lean' }));
      });
      await checkSource(source, 'lean', true);
      const proof = 'example : ∀ n : Nat, n = n := by\n  intro n\n  rfl';
      assert.ok(await page.evaluate(text => window.fixture.core.setLeanSource(window.rooms.b.editor, text, [1]), proof));
      await checkSource(proof, 'lean', true);
      await history('b');
      await checkSource(source, 'lean', true);
      await history('b', true);
      await checkSource(proof, 'lean', true);
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed code typing, metadata, conversion, source paste, Lean replacement and history');
      continue;
    }
    if (breaks) {
      if (!multiline) {
        await caret('a', 0, 5);
        await page.keyboard.press('Enter');
      }
      const tail = quoteLine >= 0 ? ['Tail'] : [];
      await sync(['water', 'fall', ...tail]);
      for (const key of multiline ? ['\nline\n', 'first\r\n\r\nlast'] : ['Enter', 'X']) {
        await caret('a', 1, 2);
        await page.evaluate(() => {
          const paragraphs = document.querySelectorAll('#a p');
          const text = i => document.createTreeWalker(paragraphs[i], NodeFilter.SHOW_TEXT).nextNode();
          window.getSelection().setBaseAndExtent(text(1), 2, text(0), 3);
        });
        await page.waitForFunction(() => !window.rooms.a.editor.state.selection.isCollapsed, undefined, { timeout: 3000 });
        if (multiline) await page.evaluate(value => {
          const data = new DataTransfer();
          data.setData('text/plain', value);
          const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
          if (paste.clipboardData !== data) Object.defineProperty(paste, 'clipboardData', { value: data });
          document.activeElement.dispatchEvent(paste);
        }, key);
        else if (key === 'Enter') await page.keyboard.press(key);
        else await page.keyboard.type(key);
        const pasted = suffix => {
          const text = 'wat' + key.replaceAll('\r\n', '\n') + suffix;
          return quoteLine === 0 ? [text, ...tail] : [...text.split('\n'), ...tail];
        };
        const replaced = multiline ? pasted('ll') : key === 'Enter' ? ['wat', 'll'] : ['watXll'];
        for (const redo of [false, true]) {
          if (redo) await history('a', true);
          if (multiline) {
            await page.keyboard.type('Z');
            await sync(pasted('Zll'));
            await history('a');
          }
          await sync(replaced);
          if (quoteLine >= 0) for (const id of ['a', 'b'])
            assert.equal(await page.locator('#' + id + ' blockquote p').count(), quoteLine === 0 ? 1 : 0);
          if (multiline) await caret('a', 0, 1);
          await history('a');
          await sync(['water', 'fall', ...tail]);
          if (multiline) {
            assert.deepEqual(await page.evaluate(() => {
              const range = window.rooms.a.editor.state.selection;
              return [range.path, range.from, range.endPath, range.to];
            }), [quoteLine === 0 ? [0, 0, 0] : [0, 0], 3, quoteLine === 1 ? [1, 0, 0] : [1, 0], 2]);
          }
        }
      }
      if (multiline) {
        assert.deepEqual(errors, []);
        console.log(engine.name(), browser.version(), 'passed multiline paste, undo selection and typing after redo, quote index', quoteLine);
        continue;
      }
      await history('a');
      await sync(['waterfall']);
      // Select "ter" backwards. Replacing it must have a single history
      // entry on the writer and preserve the suffix on both peers.
      await caret('a', 0, 5);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
      assert.equal(await page.evaluate(() => window.getSelection().toString()), 'ter');
      await page.keyboard.press('Shift+Enter');
      async function checkReplacement(replaced) {
        await sync([replaced ? 'wafall' : 'waterfall']);
        for (const id of ['a', 'b']) {
          const p = page.locator('#' + id + ' p');
          assert.equal(await p.innerText(), replaced ? 'wa\nfall' : 'waterfall');
        }
      }
      await checkReplacement(true);
      await history('a');
      await checkReplacement(false);
      await history('a', true);
      await checkReplacement(true);
      await history('a');
      await checkReplacement(false);
      async function lines(count, text) {
        await sync([text]);
        for (const id of ['a', 'b']) {
          const p = page.locator('#' + id + ' p');
          assert.equal(await p.locator('br').count(), count);
          assert.equal(await p.evaluate(el => el.innerText), text.replace('water', 'water' + '\n'.repeat(count)));
        }
      }
      await caret('a', 0, 5);
      await page.keyboard.press('Shift+Enter');
      await lines(1, 'waterfall');
      await page.keyboard.press('Shift+Enter');
      await lines(2, 'waterfall');
      await page.keyboard.type('X');
      await lines(2, 'waterXfall');
      await history('a');
      await lines(2, 'waterfall');
      await page.keyboard.press('Backspace');
      await lines(1, 'waterfall');
      await history('a');
      await lines(2, 'waterfall');
      await history('a', true);
      await lines(1, 'waterfall');
      await caret('a', 0, 0);
      assert.ok(await page.evaluate(() => window.fixture.core.insertBlock(window.rooms.a.editor, 'horizontal_rule')));
      await page.evaluate(() => window.sync());
      for (const id of ['a', 'b']) assert.equal(await page.locator('#' + id + ' hr').count(), 1);
      await history('a');
      await lines(1, 'waterfall');
      assert.equal(await page.locator('hr').count(), 0);
      await history('a', true);
      await page.evaluate(() => window.sync());
      assert.equal(await page.locator('hr').count(), 2);
      await page.locator('#b hr').click({ timeout: 2500 });
      await page.keyboard.press('Delete');
      await page.evaluate(() => window.sync());
      assert.equal(await page.locator('hr').count(), 0);
      await history('b');
      await page.evaluate(() => window.sync());
      assert.equal(await page.locator('hr').count(), 2);
      await caret('a', 0, 0);
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Shift+Enter');
      await page.evaluate(() => window.sync());
      await page.keyboard.type('Tail');
      await page.evaluate(() => window.sync());
      for (const id of ['a', 'b'])
        assert.ok((await page.locator('#' + id + ' p').last().innerText()).endsWith('\nTail'));
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed hard breaks and divider sync, undo and redo');
      continue;
    }
    if (discussion) {
      await caret('a', 0, 5);
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
      assert.equal(await page.evaluate(() => getSelection().toString()), 'fall');
      const token = await page.evaluate(async () => {
        const thread = await window.fixture.comments.createCommentThread(window.rooms.a.editor, {
          content: 'Check this word', threadId: 'word',
        });
        return thread.anchor.relativeRange;
      });
      assert.ok(token);
      async function checkDiscussion(text, replies) {
        await sync([text]);
        for (const id of ['a', 'b']) {
          const mark = page.locator('#' + id + ' [data-fountain-comment-thread="word"]');
          assert.equal(await mark.textContent({ timeout: 2500 }), 'fall');
          const thread = await page.evaluate(id =>
            window.fixture.comments.getCommentsState(window.rooms[id].editor).threads[0], id);
          assert.equal(thread.anchor.relativeRange, token);
          assert.equal(thread.anchor.quote, 'fall');
          assert.equal(thread.comments.length, replies);
        }
      }
      await checkDiscussion('waterfall', 1);
      await caret('b', 0, 0);
      await page.keyboard.type('A ');
      await checkDiscussion('A waterfall', 1);
      await page.evaluate(() => window.fixture.comments.addComment(window.rooms.b.editor, 'word', {
        content: 'Confirmed',
      }));
      await checkDiscussion('A waterfall', 2);
      // captureTimeout is zero, so each typed character has its own undo.
      await history('b');
      await checkDiscussion('Awaterfall', 2);
      await history('b');
      await checkDiscussion('waterfall', 2);
      await history('b', true);
      await checkDiscussion('Awaterfall', 2);
      await history('b', true);
      await checkDiscussion('A waterfall', 2);
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'preserved discussion highlights and replies through peer edit, undo and redo');
      continue;
    }
    if (rejoin) {
      // Hold the seed until after a live view has already received a peer edit.
      if (process.argv.includes('--sparse')) await page.evaluate(() => {
        const { Y } = window.fixture;
        const { document } = window.rooms.a;
        window.seed = Y.encodeStateAsUpdate(document);
        window.basis = Y.encodeStateVector(document);
      });
      await caret('a', 0, 0);
      await page.keyboard.type('A');
      await sync(['Awaterfall']);
      if (process.argv.includes('--sparse')) {
        const status = await page.evaluate(() => {
          const { Y, core, adapter } = window.fixture;
          const pending = new Y.Doc();
          Y.applyUpdate(pending, Y.encodeStateAsUpdate(window.rooms.a.document, window.basis));
          if (!pending.store.pendingStructs) throw Error('Expected a missing seed');
          const kit = core.composeExtensions([
            ...core.StarterKit.extensions.filter(e => e.name !== 'history'),
            adapter.createYjsCollaborationExtension({ document: pending,
              user: { id: 'waiting', name: 'Waiting', color: '#7048e8' } }),
          ]);
          const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins,
            content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft' }] }] } });
          const host = document.createElement('article');
          host.id = 'waiting';
          document.body.append(host);
          window.waiting = { pending, editor, view: new core.EditorView(host, editor) };
          return core.getCollaborationState(editor);
        });
        assert.equal(status.status, 'error');
        assert.match(status.error.message, /unresolved update dependencies/i);
        await caret('waiting', 0, 0);
        await page.keyboard.type('Local ');
        assert.ok(await page.evaluate(() => {
          const { pending, editor } = window.waiting, { core, Y } = window.fixture;
          Y.applyUpdate(pending, window.seed);
          const bytes = Y.encodeStateAsUpdate(pending);
          const expected = Y.encodeStateAsUpdate(window.rooms.a.document);
          return !pending.store.pendingStructs && !pending.store.pendingDs &&
            bytes.length === expected.length && bytes.every((v, i) => v === expected[i]) &&
            !core.reconnectCollaboration(editor) && !core.canUndoCollaboration(editor);
        }));
        assert.equal(await page.locator('#waiting p').textContent(), 'Local Draft');
        await page.evaluate(() => {
          const { view, editor, pending } = window.waiting;
          view.destroy(); editor.destroy(); pending.destroy();
          document.getElementById('waiting').remove();
        });
        console.log(engine.name(), 'kept local typing isolated when a missing seed arrived late');
      }
      assert.ok(await page.evaluate(() => window.fixture.core.disconnectCollaboration(window.rooms.a.editor)));
      await caret('a', 0, 0);
      await page.keyboard.type('Local ');
      await caret('b', 0, 0);
      await page.keyboard.type('Peer ');
      const status = await page.evaluate(() => {
        const { a, b } = window.rooms, { Y, core } = window.fixture;
        Y.applyUpdate(a.document, Y.encodeStateAsUpdate(b.document));
        window.savedRoom = Y.encodeStateAsUpdate(a.document);
        core.reconnectCollaboration(a.editor);
        return core.getCollaborationState(a.editor);
      });
      assert.equal(status.status, 'error');
      assert.match(status.error.message, /draft/i);
      assert.equal(await page.locator('#a p').textContent(), 'Local Awaterfall');
      assert.equal(await page.locator('#b p').textContent(), 'Peer Awaterfall');
      await caret('a', 0, 0);
      await page.keyboard.type('Still ');
      assert.equal(await page.locator('#a p').textContent(), 'Still Local Awaterfall');
      assert.ok(await page.evaluate(() => {
        const { a } = window.rooms, { Y, core } = window.fixture;
        const bytes = Y.encodeStateAsUpdate(a.document);
        return !core.canUndoCollaboration(a.editor) && !core.undoCollaboration(a.editor)
          && bytes.length === window.savedRoom.length && bytes.every((v, i) => v === window.savedRoom[i]);
      }));
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'preserved offline draft and isolated shared history');
      continue;
    }
    if (pasteCheck) {
      const phrase = '-chicken stock', prefix = 'Tare is the concentrated';
      const selectPhrase = async () => {
        await caret('a', 0, 'Soup'.length + phrase.length);
        for (const _ of phrase) await page.keyboard.press('Shift+ArrowLeft');
        assert.equal(await page.evaluate(() => window.getSelection().toString()), phrase);
      };
      if (phrasePaste) await selectPhrase();
      else {
        await caret('a', 0, 0);
        if (multi) await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Shift+End');
      }
      // Windows Playwright WebKit drops event-authored clipboard payloads
      // even for a plain textarea. Exercise the actual handlers separately.
      // Keep the boundary comparison on the same event transport in all engines.
      const bridge = leaveQuote || (engine === webkit && process.platform === 'win32');
      if (bridge)
        await page.evaluate(() => {
          window.clip = new DataTransfer();
          const event = new ClipboardEvent('copy', {
            bubbles: true,
            cancelable: true,
            clipboardData: window.clip,
          });
          if (event.clipboardData !== window.clip) Object.defineProperty(event, 'clipboardData', { value: window.clip });
          document.activeElement.dispatchEvent(event);
          if (!window.clip.getData('text/html')) throw Error('Missing copied HTML');
        });
      else await page.keyboard.press('Control+c');
      if (phrasePaste) {
        if (bridge) {
          assert.equal(await page.evaluate(() => window.clip.getData('text/plain')), phrase);
        } else {
          // A native textarea will reveal leading or trailing newlines even
          // when the editor prefers the rich HTML representation.
          await page.evaluate(() => {
            const field = document.body.appendChild(document.createElement('textarea'));
            field.id = 'external-copy';
            field.focus();
          });
          await page.keyboard.press('Control+v');
          const field = page.locator('#external-copy');
          assert.equal(await field.inputValue(), phrase);
          await field.evaluate(element => {
            const rich = document.createElement('div');
            rich.id = 'external-rich';
            rich.contentEditable = 'true';
            element.replaceWith(rich);
            rich.focus();
          });
          await page.keyboard.press('Control+v');
          const rich = page.locator('#external-rich');
          assert.equal(await rich.innerText(), phrase);
          assert.equal(await rich.evaluate(el => {
            const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
            return Number(getComputedStyle(text.parentElement).fontWeight) >= 600;
          }), true, 'Native paste lost bold formatting');
          await rich.evaluate(element => element.remove());
        }
      }
      await caret('b', multi ? 2 : 1, phrasePaste ? prefix.length : emptyPaste ? 0 : 2);
      if (cellPaste || listPaste || leaveQuote) {
        const selected = await page.evaluate(() => {
          const paragraphs = document.querySelectorAll('#b p');
          const selection = window.getSelection();
          const text = i => document.createTreeWalker(paragraphs[i], NodeFilter.SHOW_TEXT).nextNode();
          selection.setBaseAndExtent(text(2), 2, text(4), 1);
          return selection.getRangeAt(0).cloneContents().textContent;
        });
        assert.equal(selected, 'xMiddlex');
        await page.waitForFunction(() => !window.rooms.b.editor.state.selection.isCollapsed, undefined, { timeout: 3000 });
      } else if (crossPaste) {
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Shift+Home');
        await page.keyboard.press('Shift+ArrowRight');
        assert.deepEqual(await page.evaluate(() => window.getSelection().toString().split(/[\r\n]+/)), ['x', 'Middle', 'x']);
      } else if (imagePaste) {
        await page.keyboard.press('Shift+End');
        await page.keyboard.press('Shift+ArrowLeft');
        await page.keyboard.press('Shift+ArrowLeft');
        // Firefox includes the image's alt text in Selection.toString().
        assert.deepEqual(await page.evaluate(() => {
          const selected = window.getSelection().getRangeAt(0).cloneContents();
          return [selected.textContent, ...Array.from(selected.querySelectorAll('img'), img => img.alt)];
        }), ['xx', 'Plot']);
      } else if (selectionPaste || edgePaste) {
        await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.press('Shift+ArrowRight');
        assert.equal(await page.evaluate(() => window.getSelection().toString()), 'xx');
      }
      if (bridge)
        await page.evaluate(() => {
          const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: window.clip });
          if (event.clipboardData !== window.clip) Object.defineProperty(event, 'clipboardData', { value: window.clip });
          document.activeElement.dispatchEvent(event);
        });
      else await page.keyboard.press('Control+v');
      if (phrasePaste) {
        await page.waitForFunction(expected => window.rooms.b.editor.state.doc.child(1).textContent === expected,
          prefix + phrase + ' seasoning', { timeout: 3000 });
        await page.keyboard.type('s');
        assert.equal(await page.locator('#b p').nth(1).textContent(), prefix + phrase + 's seasoning');
        await history('b');
        assert.equal(await page.locator('#b p').nth(1).textContent(), prefix + phrase + ' seasoning');
        await caret('a', 1, 0);
        await page.keyboard.press('End');
        await page.keyboard.type('!');
        const check = async (pasted, typed) => {
          const text = prefix + (pasted ? phrase : '') + ' seasoning' + (typed ? '!' : '');
          await sync(['Soup-chicken stock and soy', text]);
          for (const id of ['a', 'b']) {
            const paragraph = page.locator('#' + id + ' p').nth(1);
            assert.equal((await paragraph.locator('strong').allTextContents()).join(''), text);
            assert.equal(await paragraph.evaluate(p => getComputedStyle(p).textAlign), 'center');
          }
        };
        await check(true, true);
        await history('b');
        await check(false, true);
        await history('b', true);
        await check(true, true);
        await history('a');
        await check(true, false);
        await history('a', true);
        await check(true, true);
        await selectPhrase();
        await page.evaluate(() => {
          document.addEventListener('cut', event => {
            window.cutHTML = event.clipboardData.getData('text/html');
          }, { once: true });
        });
        await page.keyboard.press('Control+x');
        const cutHTML = await page.evaluate(() => window.cutHTML);
        assert.match(cutHTML, /<strong>-chicken stock<\/strong>/);
        assert.doesNotMatch(cutHTML, /<(?:div|p)\b/i);
        await sync(['Soup and soy', prefix + phrase + ' seasoning!']);
        await history('a');
        await check(true, true);
        assert.deepEqual(errors, []);
        console.log(engine.name(), browser.version(), bridge ? 'transferred events' : 'native clipboard',
          'passed backward phrase copy, inline paste, peer typing, cut and independent history');
        continue;
      }
      if (multi) {
        await page.waitForFunction(({ quotePaste, emptyPaste, cellPaste, listPaste }) => {
          const doc = window.rooms.b.editor.state.doc;
          if (listPaste) return doc.child(2).childCount === 2;
          if (cellPaste) return doc.child(2).child(0).child(0).childCount === 4;
          return quotePaste ? doc.child(2).childCount === 4 : doc.childCount === (emptyPaste ? 4 : 6);
        }, { quotePaste, emptyPaste, cellPaste, listPaste }, { timeout: 3000 });
        if (imagePaste) {
          assert.ok(await page.evaluate(() =>
            window.fixture.core.setImageAttributes(window.rooms.a.editor, { alt: 'Edited plot' }, [2, 1])));
          await caret('a', 2, 0);
          await page.keyboard.press('End');
          await page.keyboard.press('ArrowLeft');
        } else await caret('a', crossPaste ? 4 : 2, emptyPaste ? 0 : crossPaste ? 2 : selectionPaste ? 5 : 3);
        await page.keyboard.type('!');
        let merged;
        const check = async (pasted, typed) => {
          if (emptyPaste && !merged) {
            await page.evaluate(() => window.sync());
            merged = await page.locator('#a p').nth(2).textContent();
            assert.ok(['!First', 'First!'].includes(merged), 'Missing concurrent edit: ' + merged);
          }
          const suffix = typed ? 'C!D' : 'CD';
          if (cellPaste || listPaste) {
            const groups = !pasted ? [['ABx'], ['Middle'], ['x' + suffix], ['Outside']]
              : cellPaste ? [['AB', 'First', 'Second', ''], [''], [suffix], ['Outside']]
              : [['AB', 'First', 'Second', suffix], ['Outside']];
            if (listPaste) groups[pasted ? 0 : 2].push('Continuation');
            await sync(['First', 'Second', ...groups.flat(), 'Tail']);
            for (const id of ['a', 'b']) {
              const items = page.locator('#' + id + (cellPaste ? ' td' : ' li'));
              assert.equal(await items.count(), groups.length);
              for (const [i, expected] of groups.entries())
                assert.deepEqual(await items.nth(i).locator('p').allTextContents(), expected);
            }
          } else if (quotePaste) {
            const inside = pasted ? ['AB', 'First', 'Second', suffix] : ['ABx', 'Middle', 'x' + suffix];
            await sync(['First', 'Second', ...inside, 'Tail']);
            for (const id of ['a', 'b']) {
              const quote = page.locator('#' + id + ' blockquote');
              assert.equal(await quote.count(), 1);
              assert.deepEqual(await quote.locator('p').allTextContents(), leaveQuote && !pasted ? inside.slice(0, 2) : inside);
            }
          } else if (emptyPaste) {
            await sync(['First', 'Second', ...(pasted ? [typed ? merged : 'First', 'Second'] : ['!'])]);
          } else if (crossPaste && !pasted) {
            await sync(['First', 'Second', 'ABx', 'Middle', 'x' + suffix]);
          } else await sync(['First', 'Second', ...(pasted ? ['AB', 'First', 'Second', suffix] : [(selectionPaste ? 'ABxx' : 'AB') + suffix])]);
          if (imagePaste) for (const id of ['a', 'b']) {
            const image = page.locator('#' + id + ' p img');
            assert.equal(await image.count(), pasted ? 0 : 1);
            if (!pasted) {
              assert.equal(await image.getAttribute('alt'), 'Edited plot');
              assert.ok(await image.evaluate(async element => {
                await element.decode();
                return element.naturalWidth > 0;
              }));
            }
          }
          for (const id of ['a', 'b'])
            assert.deepEqual(
              await page.locator('#' + id + ' strong').allTextContents(),
              pasted ? ['Second', 'Second'] : ['Second']
            );
        };
        await check(true, true);
        await history('b');
        await check(false, true);
        await history('b', true);
        await check(true, true);
        await history('a');
        await check(true, false);
        await history('a', true);
        await check(true, true);
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          browser.version(),
          bridge ? 'transferred events' : 'native clipboard',
          'passed', process.argv.find(arg => arg.endsWith('-paste')),
          'with peer typing and independent undo/redo'
        );
        continue;
      }
      await page.waitForFunction(
        () => window.rooms.b.editor.state.doc.child(1).textContent === 'ABrich textCD',
        undefined,
        { timeout: 3000 }
      );
      await caret('a', 1, prefixPaste ? 2 : suffixPaste ? 4 : 3);
      await page.keyboard.type('!');
      const checkPaste = async (expected) => {
        await page.evaluate(() => window.sync());
        for (const id of ['a', 'b']) {
          const paragraph = page.locator('#' + id + ' p').nth(1);
          assert.equal(await paragraph.textContent(), expected);
          assert.deepEqual(
            await paragraph.locator('strong').allTextContents(),
            expected.includes('rich') ? ['rich'] : []
          );
        }
      };
      const punctuated = prefixPaste ? 'AB!rich textCD' : suffixPaste ? 'ABrich text!CD' : 'ABrich textC!D';
      await checkPaste(punctuated);
      await history('b');
      await checkPaste(prefixPaste ? 'AB!xxCD' : suffixPaste ? 'ABxx!CD' : 'ABC!D');
      await history('b', true);
      await checkPaste(punctuated);
      await history('a');
      await checkPaste('ABrich textCD');
      await history('a', true);
      await checkPaste(punctuated);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        browser.version(),
        bridge ? 'passed transferred clipboard events' : 'passed native clipboard',
        'with concurrent typing and independent undo and redo'
      );
      continue;
    }
    if (process.argv.includes('--inline-images')) {
      await caret('a', 0, 5);
      assert.ok(
        await page.evaluate(() =>
          window.fixture.core.insertInlineImage(window.rooms.a.editor, {
            src: '/figure.png',
            alt: 'Small plot',
            width: '2em',
            height: '1em',
          })
        )
      );
      await sync(['waterfall']);
      const check = async () => {
        for (const id of ['a', 'b']) {
          const image = page.locator('#' + id + ' p img');
          assert.equal(await image.count(), 1);
          assert.equal(await image.getAttribute('alt'), 'Small plot');
          assert.ok(
            await image.evaluate(async (el) => {
              await el.decode();
              return el.naturalWidth > 0;
            })
          );
        }
      };
      await check();
      await page.locator('#b [data-fountain-text-path="0.2"]').click();
      await page.keyboard.press('End');
      await page.keyboard.type('!');
      await sync(['waterfall!']);
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Backspace');
      await sync(['waterfall!']);
      assert.equal(await page.locator('p img').count(), 0);
      await history('b');
      await sync(['waterfall!']);
      await check();
      await history('b', true);
      await sync(['waterfall!']);
      assert.equal(await page.locator('p img').count(), 0);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        browser.version(),
        'passed inline image between words, peer typing, Backspace, undo and redo'
      );
      continue;
    }
    if (captionCheck) {
      await page.evaluate(() => {
        const { editor } = window.rooms.a;
        const figure = editor.state.schema.node('image_super', {
          src: '/figure.png',
          alt: 'Plot',
          caption: 'Original',
          width: '160px',
        });
        editor.dispatch(editor.createTransaction().replace(0, 0, [figure]));
        window.sync();
      });
      for (const [id, value] of [
        ['a', 'First'],
        ['b', 'Second'],
      ]) {
        const input = page.locator('#' + id + ' textarea[aria-label="Image caption"]').first();
        await input.fill(value, { timeout: 3000 });
        await page
          .locator('#' + id + ' p')
          .first()
          .click();
        assert.equal(
          await page.evaluate((id) => window.rooms[id].editor.state.doc.child(0).content[0]?.text, id),
          value,
          id + ' failed to commit its caption'
        );
      }
      async function check(expected) {
        await page.evaluate(() => window.sync());
        for (const id of ['a', 'b']) {
          const figure = page.locator('#' + id + ' figure');
          assert.equal(await figure.count(), 1, 'A caption edit duplicated a figure');
          assert.deepEqual(
            await page.evaluate(
              (id) =>
                window.rooms[id].editor.state.doc
                  .child(0)
                  .content.map((child) => child.text)
                  .sort(),
              id
            ),
            expected
          );
          const visible = await figure.locator('.fountain-image__caption-content').innerText();
          for (const text of expected) assert.ok(visible.includes(text));
        }
      }
      await check(['First', 'Second']);
      await history('a');
      await check(['Second']);
      await history('a', true);
      await check(['First', 'Second']);
      const figure = page.locator('#a figure');
      await figure.locator('img').click({ timeout: 3000 });
      assert.equal(await figure.getAttribute('data-fountain-selected-node'), 'true');
      await page.keyboard.press('Delete');
      await sync(['waterfall']);
      assert.equal(await page.locator('figure').count(), 0);
      await caret('a', 0, 3);
      await history('a');
      await check(['First', 'Second']);
      assert.equal(await figure.getAttribute('data-fountain-selected-node'), 'true');
      await page.keyboard.press('Delete');
      await sync(['waterfall']);
      assert.equal(await page.locator('figure').count(), 0);
      assert.deepEqual(errors, []);
      console.log(engine.name(), browser.version(), 'passed concurrent captions, selected image deletion, undo and repeated Delete');
      continue;
    }
    if (retainedMove) {
      await caret('b', 0, 4);
      assert.ok(await page.evaluate(() => window.fixture.core.moveBlock(window.rooms.a.editor, 0, 1)));
      assert.ok(
        await page.evaluate(() => document.querySelector('#b').contains(document.activeElement)),
        'A programmatic move in editor A stole focus from editor B'
      );
      await sync(['same', 'same']);
      assert.ok(await page.evaluate(() => document.querySelector('#b').contains(document.activeElement)));
      await page.keyboard.type('!');
      await sync(['same', 'same!']);
      await history('a');
      await sync(['same!', 'same']);
      await history('a', true);
      await sync(['same', 'same!']);
      await page.evaluate(() => {
        const { editor, view } = window.rooms.a;
        editor.dispatch(editor.createTransaction().setSelection(window.fixture.core.Selection.cursor([0, 0], 2)));
        view.focus();
      });
      await page.keyboard.type('-');
      await sync(['sa-me', 'same!']);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        browser.version(),
        'passed identical move, peer typing, undo, redo and focus handoff'
      );
      continue;
    }
    await caret('a', 0, 2);
    await page.keyboard.press('Enter');
    await sync(['wa', 'terfall']);
    await caret('b', 1, 3);
    await page.keyboard.press('Enter');
    await sync(['wa', 'ter', 'fall']);
    await history('a');
    await sync(['water', 'fall']);
    await history('a', true);
    await sync(['wa', 'ter', 'fall']);
    await caret('a', 1, 0);
    await page.keyboard.press('Backspace');
    await caret('b', 1, 3);
    await page.keyboard.type('s');
    await sync(['waters', 'fall']);
    await history('a');
    await sync(['wa', 'ters', 'fall']);
    await history('a', true);
    await sync(['waters', 'fall']);
    await caret('a', 1, 0);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Control+b');
    await caret('b', 1, 1);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Control+i');
    await sync(['waters', 'fall']);
    async function styles(bold, italic) {
      for (const id of ['a', 'b']) {
        const line = page.locator('#' + id + ' p').nth(1);
        assert.equal((await line.locator('strong,b').allTextContents()).join(''), bold);
        assert.equal((await line.locator('em,i').allTextContents()).join(''), italic);
      }
    }
    await styles('fal', 'all');
    await history('a');
    await sync(['waters', 'fall']);
    await styles('', 'all');
    await history('a', true);
    await sync(['waters', 'fall']);
    await styles('fal', 'all');
    assert.equal(
      await page.evaluate(() => window.fixture.core.replaceAllText(window.rooms.a.editor, 'a', 'oo')),
      2
    );
    await caret('b', 0, 6);
    await page.keyboard.type('!');
    await sync(['wooters!', 'fooll']);
    await styles('fool', 'ooll');
    await history('a');
    await sync(['waters!', 'fall']);
    await styles('fal', 'all');
    await history('a', true);
    await sync(['wooters!', 'fooll']);
    await styles('fool', 'ooll');
    await caret('b', 0, 3);
    await page.evaluate(() => {
      const { editor } = window.rooms.a;
      editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'deep '));
    });
    await sync(['deep wooters!', 'fooll']);
    await page.keyboard.type('-');
    await sync(['deep woo-ters!', 'fooll']);
    await caret('b', 0, 9);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.evaluate(() => {
      const { editor } = window.rooms.a;
      editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'very '));
    });
    await sync(['very deep woo-ters!', 'fooll']);
    assert.equal(await page.evaluate(() => getSelection().toString()), 'woo-');
    await page.keyboard.press('Shift+ArrowLeft');
    assert.equal(await page.evaluate(() => getSelection().toString()), ' woo-');
    await caret('a', 0, 0);
    await caret('b', 0, 0);
    await page.evaluate(() => {
      const { core } = window.fixture;
      if (
        !core.setBlockType(window.rooms.a.editor, 'heading', { level: 2 }) ||
        !core.setTextAlignment(window.rooms.b.editor, 'center')
      )
        throw Error('Heading or alignment failed');
    });
    const assertTitle = async (tag, title) => {
      await sync([title, 'fooll']);
      for (const id of ['a', 'b']) {
        const element = page.locator('#' + id + ' ' + tag).first();
        assert.equal(await element.textContent(), title);
        assert.equal(await element.evaluate((el) => getComputedStyle(el).textAlign), 'center');
      }
    };
    await assertTitle('h2', 'very deep woo-ters!');
    await page.keyboard.type('A ');
    await assertTitle('h2', 'A very deep woo-ters!');
    await history('a');
    await assertTitle('p', 'A very deep woo-ters!');
    await history('a', true);
    await assertTitle('h2', 'A very deep woo-ters!');
    await caret('a', 0, 2);
    await caret('b', 0, 5);
    assert.ok(await page.evaluate(() => window.fixture.core.toggleQuote(window.rooms.a.editor)));
    const quote = async (expected, wrapped) => {
      await sync(['A very deep woo-ters!', expected, '']);
      for (const id of ['a', 'b']) {
        const passages = page.locator('#' + id + ' blockquote p');
        assert.equal(await passages.count(), wrapped ? 1 : 0);
        if (wrapped) assert.equal(await passages.textContent(), expected);
      }
    };
    await quote('fooll', true);
    await page.keyboard.type('!');
    await quote('fooll!', true);
    await history('a');
    await quote('fooll!', false);
    await history('a', true);
    await quote('fooll!', true);
    await caret('a', 1, 0);
    await page.keyboard.type('Draft');
    assert.ok(await page.evaluate(() => window.fixture.core.toggleList(window.rooms.a.editor, 'task')));
    const tasks = async (labels, states) => {
      await sync(['A very deep woo-ters!', 'fooll!', ...labels, '']);
      for (const id of ['a', 'b']) {
        const toggles = page.locator('#' + id + ' input[data-fountain-task-toggle]');
        assert.deepEqual(await toggles.evaluateAll((nodes) => nodes.map((n) => n.checked)), states);
      }
    };
    await tasks(['Draft'], [false]);
    await page.locator('#b input[data-fountain-task-toggle]').click();
    await caret('a', 1, 5);
    await page.keyboard.type(' copy');
    await tasks(['Draft copy'], [true]);
    await caret('a', 1, 5);
    await page.keyboard.press('Enter');
    await tasks(['Draft', ' copy'], [true, false]);
    await page.keyboard.press('Backspace');
    await tasks(['Draft copy'], [true]);
    await history('a');
    await tasks(['Draft', ' copy'], [true, false]);
    await history('a', true);
    await tasks(['Draft copy'], [true]);
    await caret('a', 1, 10);
    await page.keyboard.press('Enter');
    await tasks(['Draft copy', ''], [true, false]);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Next paragraph');
    await tasks(['Draft copy', 'Next paragraph'], [true]);
    for (const id of ['a', 'b']) {
      assert.equal(await page.locator('#' + id + ' li').count(), 1);
      assert.equal(await page.locator('#' + id + ' li p').textContent(), 'Draft copy');
    }
    await caret('a', 2, 0);
    assert.ok(
      await page.evaluate(() => window.fixture.core.insertTable(window.rooms.a.editor, { rows: 2, columns: 2 }))
    );
    const checkGrid = async (rows, columns, label) => {
      await page.evaluate(() => window.sync());
      for (const id of ['a', 'b']) {
        const table = page.locator('#' + id + ' table');
        assert.equal(await table.locator('tr').count(), rows);
        assert.equal(await table.locator('th').count(), columns);
        assert.equal(await table.locator('td').count(), (rows - 1) * columns);
        assert.equal(await table.locator('td').last().textContent(), label);
      }
    };
    await checkGrid(2, 2, '');
    await page.locator('#b td p').last().click({ timeout: 5000 });
    await page.keyboard.type('Price');
    assert.ok(await page.evaluate(() => window.fixture.core.addTableColumn(window.rooms.a.editor, 'before')));
    await checkGrid(2, 3, 'Price');
    await page.keyboard.type(' USD');
    assert.ok(await page.evaluate(() => window.fixture.core.addTableRow(window.rooms.a.editor)));
    await checkGrid(3, 3, 'Price USD');
    await page.keyboard.type('!');
    await checkGrid(3, 3, 'Price USD!');
    await history('a');
    await checkGrid(2, 3, 'Price USD!');
    await history('a', true);
    await checkGrid(3, 3, 'Price USD!');
    await page.locator('#a td p').first().click();
    await page.locator('#b td p').last().click();
    await page.evaluate(() => {
      const { core } = window.fixture;
      if (
        !core.addTableColumn(window.rooms.a.editor, 'before') ||
        !core.addTableColumn(window.rooms.b.editor, 'after')
      )
        throw Error('Column command failed');
    });
    await checkGrid(3, 5, '');
    for (const id of ['a', 'b']) {
      const rows = page.locator('#' + id + ' table tr');
      for (let i = 0; i < 3; i++) assert.equal(await rows.nth(i).locator('td,th').count(), 5);
      assert.equal(await rows.last().locator('td').nth(3).textContent(), 'Price USD!');
    }
    // Insert a row after the first body row and a column after the
    // second column while disconnected. Neither client seeded their crossing.
    await page.locator('#a td p').first().click();
    await page.locator('#b td p').nth(1).click();
    await page.evaluate(() => {
      const { core } = window.fixture;
      if (!core.addTableRow(window.rooms.a.editor) || !core.addTableColumn(window.rooms.b.editor))
        throw Error('Crossed table commands failed');
    });
    await checkGrid(4, 6, '');
    const crossing = (id) =>
      page
        .locator('#' + id + ' tr')
        .nth(2)
        .locator('td p')
        .nth(2);
    await crossing('a').click();
    await page.keyboard.type('L');
    await crossing('b').click();
    await page.keyboard.type('R');
    await checkGrid(4, 6, '');
    const both = await crossing('a').textContent();
    assert.ok(both === 'LR' || both === 'RL');
    assert.equal(await crossing('b').textContent(), both);
    await history('a');
    await checkGrid(4, 6, '');
    assert.equal(await crossing('b').textContent(), 'R');
    await history('a');
    await checkGrid(3, 6, '');
    await history('a', true);
    await checkGrid(4, 6, '');
    assert.equal(await crossing('a').textContent(), 'R');
    await history('a', true);
    await checkGrid(4, 6, '');
    assert.equal(await crossing('b').textContent(), both);
    await page.evaluate(() => {
      const { editor } = window.rooms.a;
      const figure = editor.state.schema.node('image_super', {
        src: '/figure.png',
        alt: 'Plot',
        caption: 'Original',
        width: '160px',
      });
      editor.dispatch(editor.createTransaction().replace(0, 0, [figure]));
      window.sync();
    });
    const caption = page.locator('#a textarea[aria-label="Image caption"]').first();
    await caption.fill('New caption', { timeout: 3000 });
    await caption.press('Tab');
    await page.evaluate(() => {
      const { editor } = window.rooms.b;
      editor.dispatch(editor.createTransaction().setNodeAttrs([0], { alt: 'Updated plot' }));
      window.sync();
    });
    const checkFigure = async (rich) => {
      await page.evaluate(() => window.sync());
      for (const id of ['a', 'b']) {
        const figure = page.locator('#' + id + ' figure').first();
        const img = figure.locator('img').first();
        assert.equal(await img.getAttribute('alt'), 'Updated plot');
        assert.ok(
          await img.evaluate(async (el) => {
            await el.decode();
            return el.naturalWidth > 0;
          })
        );
        if (rich)
          assert.equal(await figure.locator('.fountain-image__caption-content').innerText(), 'New caption');
        else assert.equal(await figure.locator('textarea').inputValue(), 'Original');
      }
    };
    await checkFigure(true);
    await history('a');
    await checkFigure(false);
    await history('a', true);
    await checkFigure(true);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      browser.version(),
      'passed image caption and alt edits, table editing, tasks, quote, heading and alignment, nested Enter, Backspace, peer typing, overlapping bold and italic, Replace All, caret and backward selection, undo and redo'
    );
  } finally {
    await browser.close();
  }
}
