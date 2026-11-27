import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';

import { checkInlineImages } from './audit-inline-images.mjs';
import { checkLinkedImages } from './audit-linked-images.mjs';
import { checkAssetAccess } from './audit-asset-access.mjs';
import { checkRevisions } from './audit-revisions.mjs';
import { checkVersions } from './audit-versions.mjs';
import { checkLivePreview } from './audit-live-preview.mjs';
import { checkAutoDraft } from './audit-auto-draft.mjs';
import { checkMedia } from './audit-media.mjs';
import { checkMediaEmbed } from './audit-media-embed.mjs';
import { checkTwoAuthors } from './audit-two-authors.mjs';
import { checkDividers } from './audit-dividers.mjs';
import { checkClearFormatting } from './audit-clear-formatting.mjs';
import { checkFullscreen } from './audit-fullscreen.mjs';
import { checkNormalization } from './audit-normalization.mjs';
import { checkImagePresets } from './audit-image-presets.mjs';
import { auditImages } from './audit-images.mjs';
import { auditLinks } from './audit-links.mjs';
import { checkLinkProtocols } from './audit-link-protocols.mjs';
import { checkCommentClipboard } from './audit-comment-clipboard.mjs';
import { checkContainerParagraphs } from './audit-container-paragraphs.mjs';
import { checkWrapperElements } from './audit-wrapper-elements.mjs';
import { checkLegacyAttributes } from './audit-legacy-attributes.mjs';
import { checkFormElements } from './audit-form-elements.mjs';
import { checkInlineStyles } from './audit-inline-styles.mjs';
import { checkStructuralStyles } from './audit-structural-styles.mjs';
import { checkMediaStyles } from './audit-media-styles.mjs';
import { checkAssetToken } from './audit-asset-token.mjs';
import { checkHtmlComments } from './audit-html-comments.mjs';
import { auditSource } from './audit-source.mjs';
import { auditQuote } from './audit-quote.mjs';
import { auditStructure } from './audit-structure.mjs';
import { checkListDepth } from './audit-list-depth.mjs';
import { checkAlignment } from './audit-alignment.mjs';
import { checkDirection } from './audit-direction.mjs';
import { checkPageBreak } from './audit-page-break.mjs';
import { checkClipboard } from './audit-clipboard.mjs';
import { checkCodeBlocks, checkEmptyCode } from './audit-code-block.mjs';
import { checkMediaFormats } from './audit-media-formats.mjs';
import { checkBlockFormats, checkTableFormats } from './audit-block-formats.mjs';
import { checkCustomFormats } from './audit-custom-formats.mjs';
import { checkContributedMark } from './audit-contributed-mark.mjs';
import { checkContributedBlock } from './audit-contributed-block.mjs';
import { checkExtensionOptions } from './audit-extension-options.mjs';
import { checkTableGuides } from './audit-table-guides.mjs';
import { checkColors } from './audit-colors.mjs';
import { checkFonts } from './audit-fonts.mjs';
import { checkDateTime } from './audit-date-time.mjs';
import { checkTextEntities } from './audit-text-entities.mjs';
import { checkLegacyEmphasis } from './audit-legacy-emphasis.mjs';
import { checkUploadFolder } from './audit-upload-folder.mjs';
import { checkSoftLength } from './audit-soft-length.mjs';
import { checkTables, checkTableSelection } from './audit-tables.mjs';
import { auditToolbar } from './audit-toolbar.mjs';

const pin = {
  version: '12.7.0',
  revision: '3e3bdddd20bc5f80200452d2b1aad4e3029c95e4',
  image: 'directus/directus@sha256:f197911d949a37d882f781b0381955b851c86625435014cd67bdaf3eabcff2a7',
};
const source = '<h2>Publication brief</h2><p>Owner: <strong>Research</strong>.</p><p>Ready for review.</p>';
const expected = source.replace('Ready for review.', 'Ready for review. Approved.');
const id = randomUUID();
const structureOnly = process.argv.includes('--structure');
const listDepthOnly = process.argv.includes('--list-depth');
const alignmentOnly = process.argv.includes('--alignment');
const directionOnly = process.argv.includes('--direction');
const pageBreakOnly = process.argv.includes('--page-break');
const clipboardOnly = process.argv.includes('--clipboard');
const codeBlocksOnly = process.argv.includes('--code-blocks');
const emptyCodeOnly = process.argv.includes('--empty-code');
const mediaFormatsOnly = process.argv.includes('--media-formats');
const contributedOnly = process.argv.includes('--contributed-mark');
const contributedBlockOnly = process.argv.includes('--contributed-block');
const extensionOptionsOnly = process.argv.includes('--extension-options');
const tableFormatsOnly = process.argv.includes('--table-formats');
const blockFormatsOnly = process.argv.includes('--block-formats');
const customFormatsOnly = process.argv.includes('--custom-formats');
const tableGuidesOnly = process.argv.includes('--table-guides');
const colorsOnly = process.argv.includes('--colors');
const fontsOnly = process.argv.includes('--fonts');
const dateTimeOnly = process.argv.includes('--date-time');
const textEntitiesOnly = process.argv.includes('--text-entities');
const tablesOnly = process.argv.includes('--tables');
const tableSelectionOnly = process.argv.includes('--table-selection');
const quoteOnly = process.argv.includes('--quote');
const sourceOnly = process.argv.includes('--source');
const linksOnly = process.argv.includes('--links');
const linkProtocolsOnly = process.argv.includes('--link-protocols');
const commentClipboardOnly = process.argv.includes('--comment-clipboard');
const containerParagraphsOnly = process.argv.includes('--container-paragraphs');
const wrapperElementsOnly = process.argv.includes('--layout-tags');
const htmlCommentsOnly = process.argv.includes('--html-comments');
const stockLinks = process.argv.includes('--stock-links');
const imagesOnly = process.argv.includes('--images');
const stockImages = process.argv.includes('--stock-images');
const presetsOnly = process.argv.includes('--image-presets');
const inlineOnly = process.argv.includes('--inline-images');
const toolbarOnly = process.argv.includes('--toolbar');
const linkedImagesOnly = process.argv.includes('--linked-images');
const filteredAssets = process.argv.includes('--filtered-assets');
const assetAccessOnly = filteredAssets || process.argv.includes('--asset-access');
const assetTokenOnly = process.argv.includes('--asset-token');
const revisionsOnly = process.argv.includes('--revisions');
const versionsOnly = process.argv.includes('--versions');
const previewOnly = process.argv.includes('--live-preview');
const legacyEmphasisOnly = process.argv.includes('--legacy-emphasis');
const legacyAttributesOnly = process.argv.includes('--legacy-attributes');
const formElementsOnly = process.argv.includes('--form-elements');
const inlineStylesOnly = process.argv.includes('--inline-styles');
const structuralStylesOnly = process.argv.includes('--structural-styles');
const mediaStylesOnly = process.argv.includes('--media-styles');
const uploadFolderOnly = process.argv.includes('--upload-folder');
const softLengthOnly = process.argv.includes('--soft-length');
const autoDraftOnly = process.argv.includes('--auto-draft');
const twoAuthorsOnly = process.argv.includes('--two-authors');
const dividersOnly = process.argv.includes('--dividers');
const clearOnly = process.argv.includes('--clear-formatting');
const fullscreenOnly = process.argv.includes('--fullscreen');
const normalizationOnly = process.argv.includes('--normalization');
const runPaired = process.argv.includes('--paired');
const fromWorkflow = process.argv.find(arg => arg.startsWith('--paired-from='))?.slice('--paired-from='.length);
const throughWorkflow = process.argv.find(arg => arg.startsWith('--paired-through='))?.slice('--paired-through='.length);
if ((fromWorkflow !== undefined || throughWorkflow !== undefined) && !runPaired)
  throw new Error('Paired workflow bounds require --paired');
const mediaOnly = process.argv.includes('--media');
const embedOnly = process.argv.includes('--media-embed');
const withRichText = contributedOnly || contributedBlockOnly || extensionOptionsOnly || runPaired;
const paired = withRichText || commentClipboardOnly || containerParagraphsOnly || wrapperElementsOnly || htmlCommentsOnly || linkProtocolsOnly || uploadFolderOnly || legacyEmphasisOnly || legacyAttributesOnly || formElementsOnly || inlineStylesOnly || structuralStylesOnly || mediaStylesOnly || softLengthOnly || previewOnly || mediaFormatsOnly || tableFormatsOnly || blockFormatsOnly || customFormatsOnly || tableGuidesOnly || colorsOnly || fontsOnly || dateTimeOnly || textEntitiesOnly || emptyCodeOnly || codeBlocksOnly || tableSelectionOnly || tablesOnly || clipboardOnly || pageBreakOnly || directionOnly || alignmentOnly || listDepthOnly || embedOnly || mediaOnly || autoDraftOnly || normalizationOnly || fullscreenOnly || clearOnly || dividersOnly || twoAuthorsOnly || versionsOnly || revisionsOnly || assetAccessOnly || assetTokenOnly || linkedImagesOnly || toolbarOnly || inlineOnly || presetsOnly || imagesOnly || linksOnly || sourceOnly || quoteOnly || structureOnly;
const fixture = fileURLToPath(new URL('./fixtures/editorial-review/', import.meta.url));
const extension = fileURLToPath(new URL('../../artifacts/directus-extension/', import.meta.url));
const candidate = paired ? JSON.parse(await readFile(join(extension,'identity.json'),'utf8')) : null;
const out = fileURLToPath(new URL('../../artifacts/directus-'+(paired?'handover':'stock')+'/' + id + '/', import.meta.url));
const credentials = { email: 'fountain-audit@example.org', password: randomBytes(30).toString('base64url') };
const env = { ...process.env, ADMIN_EMAIL: credentials.email, ADMIN_PASSWORD: credentials.password, SECRET: randomBytes(48).toString('hex') };
// A licensed operator can explicitly supply the offline token for this disposable run.
const licensedFileAudit = filteredAssets && Boolean(process.env.FOUNTAIN_DIRECTUS_AUDIT_LICENSE_TOKEN);
if (licensedFileAudit) env.LICENSE_TOKEN = process.env.FOUNTAIN_DIRECTUS_AUDIT_LICENSE_TOKEN;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', env, timeout: 120000 }).trim();
const report = { passed: false, ...pin, source, expected };
if (runPaired) report.scope = fromWorkflow === undefined && throughWorkflow === undefined ? 'full-paired' : 'partial-paired';
await mkdir(out, { recursive: true });
let container, browser, activePage, reader, origin;
try {
  if (previewOnly || runPaired) {
    const { startPreviewReader } = await import('./preview-reader.mjs');
    reader = await startPreviewReader(() => origin);
  }
  container = docker('run', '--detach', '--rm', '--name', 'fountain-directus-' + id,
    '--publish', '127.0.0.1::8055', '-e', 'SECRET', '-e', 'ADMIN_EMAIL', '-e', 'ADMIN_PASSWORD',
    ...(licensedFileAudit ? ['-e', 'LICENSE_TOKEN'] : []),
    '-e', 'TELEMETRY=false', '-e', 'DB_CLIENT=sqlite3', '-e', 'DB_FILENAME=/directus/database/audit.sqlite',
    ...(twoAuthorsOnly || runPaired ? ['-e','WEBSOCKETS_ENABLED=true'] : []),
    ...(reader ? ['-e', "CONTENT_SECURITY_POLICY_DIRECTIVES__FRAME_SRC=array:'self'," + reader.origin] : []),
    ...(withRichText ? ['--mount', 'type=bind,src='+fixture+',dst=/directus/extensions/directus-extension-editorial-review,readonly'] : []),
    ...(paired ? ['--mount','type=bind,src='+extension+',dst=/directus/extensions/directus-extension-fountain-html,readonly'] : []), pin.image);
  function publishedOrigin() {
    const port = docker('port', container, '8055/tcp').match(/^127\.0\.0\.1:(\d+)$/u);
    assert.ok(port);
    return 'http://127.0.0.1:' + port[1];
  }
  origin = publishedOrigin();
  const ready = async () => {
    for (let i = 0; i < 120; i++) {
      if (await fetch(origin + '/server/ping').then(async r => r.ok && await r.text() === 'pong').catch(() => false)) return;
      await delay(1000);
    }
    throw new Error('The local Directus API did not become ready.');
  };
  await ready();
  assert.equal(docker('inspect', '--format', '{{.Config.Image}}', container), pin.image);
  report.imageId = docker('inspect', '--format', '{{.Image}}', container);
  const login = async () => {
    const res = await fetch(origin + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(credentials) });
    assert.equal(res.status, 200);
    const { access_token, expires } = (await res.json()).data;
    assert.ok(access_token && Number.isFinite(expires) && expires > 0, 'Expected a timed Directus audit session');
    return { token: access_token, expiresAt: Date.now() + expires };
  };
  let session = await login();
  const api = async (path, options = {}) => {
    // The aggregate run outlasts the fixture administrator's access token.
    // Renew before sending a request so writes never need to be replayed.
    if (Date.now() >= session.expiresAt - 5000) session = await login();
    const res = await fetch(origin + path, { ...options, headers: { authorization: 'Bearer ' + session.token, ...(options.body instanceof FormData ? {} : {'content-type':'application/json'}) } });
    if (!res.ok) {
      const failure = await res.json().catch(() => ({}));
      if (filteredAssets && path === '/permissions' && report.stage === 'configure filtered file read' && res.status === 403
        && failure.errors?.some(e => e.extensions?.code === 'RESOURCE_RESTRICTED' && e.extensions?.category === 'custom_permission_rules_enabled')) {
        report.verification = { status: 'needs-verification', reason: 'The Directus instance lacks the Custom Rules entitlement.' };
      }
      throw new Error(path + ' returned ' + res.status + ': ' + (failure.errors?.map(e => e.message).join(', ') || res.statusText));
    }
    return res.status === 204 ? null : (await res.json()).data;
  };
  const collection = 'publication_briefs';
  await api('/collections', { method: 'POST', body: JSON.stringify({ collection, schema: {}, meta: {},
    fields: [{field:'body',type:'text',schema:{},meta:{interface:'input-rich-text-html'}}] }) });
  const item = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({body: source}) });
  const itemPath = '/items/' + collection + '/' + item.id;
  const itemRoute = '/admin/content/' + collection + '/' + item.id;
  const field = await api('/fields/' + collection + '/body');
  assert.equal(field.meta.interface, 'input-rich-text-html');
  assert.equal(field.type, 'text');
  report.fieldInterface = field.meta.interface;
  browser = await chromium.launch({headless:true});
  report.browser = browser.version();
  async function openItem(side = 'stock', route = itemRoute, { protectedSource = false, readOnly = false, account = credentials } = {}) {
    const context = await browser.newContext({viewport:{width:1280,height:900}});
    const page = await context.newPage();
    activePage = page;
    report.stage = 'sign in to Data Studio';
    await page.goto(origin + '/admin/login');
    await page.locator('input[type=email]').fill(account.email);
    await page.locator('input[type=password]').fill(account.password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(u => !u.pathname.includes('login'));
    for (const name of ['Remind Later','Skip']) {
      const action = page.getByRole('button',{name,exact:true});
      await page.addLocatorHandler(action,()=>action.click());
    }
    report.stage = 'open item form';
    let stockChunk;
    if (side === 'stock') page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && /\/input-rich-text-html[-.][^/]*\.js$/.test(url.pathname)) stockChunk = response;
    });
    await page.goto(origin + route);
    const selector = side === 'stock' ? '.tiptap.ProseMirror' : (protectedSource ? '.fountain-directus-field' : '.fountain-editor');
    const editor = page.locator(selector + (protectedSource ? '' : '[contenteditable=' + !readOnly + ']'));
    if (side==='fountain') {
      await expect(editor).toHaveAttribute('data-fountain-directus-build',candidate.buildId,{timeout:30000});
      return {context,page,editor};
    }
    await expect(editor).toBeVisible({timeout:30000});
    report.stage = 'identify loaded editor';
    assert.ok(stockChunk, 'Expected a loaded Directus rich HTML field chunk');
    assert.equal(stockChunk.status(), 200);
    const identity = { path: new URL(stockChunk.url()).pathname, sha256: createHash('sha256').update(await stockChunk.body()).digest('hex') };
    if(report.editorChunk) assert.deepEqual(identity,report.editorChunk);
    report.editorChunk = identity;
    return {context,page,editor};
  }
  async function measureContent(editor) {
    return editor.evaluate(root => {
      const heading = root.querySelector('h2');
      const [first, second] = root.querySelectorAll('p');
      const bounds = element => element.getBoundingClientRect();
      const style = element => getComputedStyle(element);
      return {
        headingSize: style(heading).fontSize,
        headingWeight: style(heading).fontWeight,
        bodySize: style(first).fontSize,
        bodyWeight: style(first).fontWeight,
        strongWeight: style(first.querySelector('strong')).fontWeight,
        headingInset: bounds(heading).top - bounds(root).top,
        textInset: bounds(first).left - bounds(root).left,
        afterHeading: bounds(first).top - bounds(heading).bottom,
        betweenParagraphs: bounds(second).top - bounds(first).bottom,
      };
    });
  }
  async function checkOptionalField(side) {
    report.stage = side + ' optional HTML field';
    const record = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: null }) });
    const resource = '/items/' + collection + '/' + record.id;
    const route = '/admin/content/' + collection + '/' + record.id;
    const draft = await openItem(side, route);
    report.stage = side + ' optional field: enter two paragraphs';
    await draft.editor.click();
    await draft.page.keyboard.insertText('First paragraph.');
    await draft.page.keyboard.press('Enter');
    await draft.page.keyboard.press('Enter');
    await draft.page.keyboard.insertText('After a blank line.');
    const html = '<p>First paragraph.</p><p></p><p>After a blank line.</p>';
    await expect(draft.editor.locator('p')).toHaveCount(3);
    await draft.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(html);
    await draft.context.close();

    const saved = await openItem(side, route);
    await expect(saved.editor.locator('p')).toHaveCount(3);
    report.stage = side + ' optional field: clear the saved record';
    await saved.editor.locator('p').last().click();
    await saved.page.keyboard.press('Control+a');
    await saved.page.keyboard.press('Backspace');
    await saved.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(null);
    await saved.context.close();
    const empty = await openItem(side, route);
    report.stage = side + ' optional field: preserve a zero-width character';
    await empty.editor.click();
    await empty.page.keyboard.insertText('\u200b');
    await empty.page.keyboard.press('Control+s');
    const invisibleHTML = '<p>\u200b</p>';
    await expect.poll(async () => (await api(resource)).body).toBe(invisibleHTML);
    await empty.context.close();
    return { itemId: record.id, savedHTML: html, clearedValue: null, invisibleHTML };

  }
  if (paired) {
    const installedHash = docker('exec',container,'sha256sum','/directus/extensions/directus-extension-fountain-html/index.js').split(' ')[0];
    assert.equal(installedHash,candidate.bundleSHA256);
    report.fountain = candidate;
  }
  async function selectInterface(name, options = null) {
    const updated = await api('/fields/'+collection+'/body',{
      method:'PATCH',body:JSON.stringify({meta:{interface:name, options}}),
    });
    assert.equal(updated.meta.interface,name);
  }
  async function checkImages() {
    const context = { collection, api, selectInterface, openItem, out, report };
    report.images = { stock: await auditImages({...context, side:'stock'}) };
    if (!stockImages) {
      report.images.fountain = await auditImages({...context, side:'fountain', fileId:report.images.stock.assetId});
      for (const key of ['inserted','edited','dimensions','appearance','pixelSHA256','originalSHA256']) {
        assert.deepEqual(report.images.fountain[key],report.images.stock[key],key);
      }
    }
  }
  async function checkLinks() {
    report.links = {};
    for (const side of stockLinks ? ['stock'] : ['stock', 'fountain']) {
      report.links[side] = await auditLinks({ side, api, collection, selectInterface, openItem, out, report });
    }
    if (!stockLinks) {
      for (const key of ['created', 'edited', 'removed', 'richHTML', 'insertedAtCaret']) assert.equal(report.links.fountain[key], report.links.stock[key]);
    }
  }
  async function checkSource() {
    report.sourceEditing = {};
    for (const side of ['stock', 'fountain']) {
      report.sourceEditing[side] = await auditSource({ side, api, collection, selectInterface, openItem, out, report });
    }
    await selectInterface('input-rich-text-html');
    const candidate = report.sourceEditing.fountain;
    const rollback = await openItem('stock', '/admin/content/' + collection + '/' + candidate.archived);
    await expect(rollback.editor.locator('strong')).toHaveText('Ada');
    await rollback.editor.locator('p').click();
    await rollback.page.keyboard.press('End');
    await rollback.page.keyboard.insertText(' Published.');
    await rollback.page.keyboard.press('Control+s');
    const continued = candidate.savedHTML.replace('</p>', ' Published.</p>');
    await expect.poll(async () => (await api('/items/' + collection + '/' + candidate.archived)).body).toBe(continued);
    report.sourceEditing.rollback = { item: candidate.archived, saved: continued };
    await rollback.context.close();
  }
  async function checkQuotes() {
    report.quotes = {};
    for (const side of ['stock', 'fountain']) {
      report.quotes[side] = await auditQuote({ side, api, collection, selectInterface, openItem, out, report });
    }
    const { item: id, geometry, revised } = report.quotes.fountain;
    assert.deepEqual(geometry, report.quotes.stock.geometry);
    await selectInterface('input-rich-text-html');
    const stock = await openItem('stock', '/admin/content/' + collection + '/' + id);
    report.stage = 'continue editing split Fountain quote in stock Directus';
    await expect(stock.editor.locator('blockquote')).toHaveCount(2);
    await stock.editor.getByText('After the review.').click();
    await stock.page.keyboard.press('End');
    await stock.page.keyboard.insertText(' Approved.');
    await stock.page.keyboard.press('Control+s');
    const continued = revised.replace('After the review.', 'After the review. Approved.');
    await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(continued);
    report.quotes.rollback = { item: id, saved: continued };
    await stock.context.close();
  }
  async function checkStructure() {
    report.structure = {};
    for (const side of ['stock', 'fountain']) {
      report.structure[side] = await auditStructure({ side, api, collection, selectInterface, openItem, out, report });
    }
    const { item: id, marker, switchedHTML } = report.structure.fountain;
    assert.deepEqual(marker, report.structure.stock.marker);
    await selectInterface('input-rich-text-html');
    const stock = await openItem('stock', '/admin/content/' + collection + '/' + id);
    report.stage = 'continue editing the Fountain list in stock Directus';
    await expect(stock.editor.locator('ul > li')).toHaveText(['Pack assets.', 'Ship build. Ready.']);
    await stock.editor.getByText('Ship build. Ready.', { exact: true }).click();
    await stock.page.keyboard.press('End');
    await stock.page.keyboard.insertText(' Checked.');
    await stock.page.keyboard.press('Control+s');
    const continued = switchedHTML.replace('Ready.', 'Ready. Checked.');
    await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(continued);
    report.structure.rollback = { item: id, saved: continued };
    await stock.context.close();
  }
  async function checkToolbar() {
    report.toolbar = {};
    for (const side of ['stock', 'fountain']) {
      report.toolbar[side] = await auditToolbar({ side, api, collection, selectInterface, openItem, out, report });
    }
    assert.deepEqual(report.toolbar.fountain.inlineCodeStyle, report.toolbar.stock.inlineCodeStyle);
  }
  async function checkHandover() {
    await selectInterface('input-rich-text-html');
    report.optionalField = { stock: await checkOptionalField('stock') };
    await selectInterface('fountain-rich-text-html');
    report.optionalField.fountain = await checkOptionalField('fountain');
    const replacement = await openItem('fountain');
    report.stage = 'Fountain edit and save';
    const last = replacement.editor.locator('p').last();
    await expect(last).toHaveText('Ready for review. Approved.');
    await expect(replacement.editor.locator('strong')).toHaveText('Research');
    await last.click();
    await replacement.page.keyboard.press('End');
    await replacement.page.keyboard.insertText(' Scheduled.');
    await expect(last).toHaveText('Ready for review. Approved. Scheduled.');
    await replacement.page.keyboard.press('Control+z');
    await expect(last).toHaveText('Ready for review. Approved.');
    await replacement.page.keyboard.press('Control+Shift+z');
    await expect(last).toHaveText('Ready for review. Approved. Scheduled.');
    assert.equal((await api(itemPath)).body,expected);
    const finalHTML = expected.replace(' Approved.', ' Approved. Scheduled.');
    await replacement.page.keyboard.press('Control+s');
    await expect.poll(async ()=>(await api(itemPath)).body,{timeout:15000}).toBe(finalHTML);
    await replacement.context.close();
    docker('restart',container);
    origin = publishedOrigin();
    await ready();
    session = await login();
    assert.equal((await api(itemPath)).body,finalHTML);
    const fresh = await openItem('fountain');
    await expect(fresh.editor.locator('p').last()).toHaveText('Ready for review. Approved. Scheduled.');
    await expect(fresh.editor.locator('h2')).toBeVisible();
    await fresh.editor.screenshot({path:join(out,'fountain.png')});
    report.layout.fountain = await measureContent(fresh.editor);
    assert.deepEqual(report.layout.fountain, report.layout.stock, 'Reopened rich field typography and spacing');
    await fresh.context.close();
    await selectInterface('input-rich-text-html');
    const rollback = await openItem();
    const restored = rollback.editor.locator('p').last();
    await expect(restored).toHaveText('Ready for review. Approved. Scheduled.');
    await restored.click();
    await rollback.page.keyboard.press('End');
    await rollback.page.keyboard.insertText(' Published.');
    await rollback.page.keyboard.press('Control+s');
    const rollbackHTML=finalHTML.replace(' Scheduled.', ' Scheduled. Published.');
    await expect.poll(async ()=>(await api(itemPath)).body,{timeout:15000}).toBe(rollbackHTML);
    const stockReopened = await openItem();
    await expect(stockReopened.editor.locator('p').last()).toHaveText('Ready for review. Approved. Scheduled. Published.');
    await stockReopened.editor.screenshot({path:join(out,'stock-rollback.png')});
    report.handover={itemId:item.id,saved:finalHTML,rollbackSaved:rollbackHTML};
    await stockReopened.context.close();
  }
  async function checkSavedItem() {
    const {context,page,editor} = await openItem();
    await expect(editor.locator('h2')).toHaveText('Publication brief');
    await expect(editor.locator('strong')).toHaveText('Research');
    const paragraph = editor.locator('p').last();
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Approved.');
    await expect(paragraph).toHaveText('Ready for review. Approved.');
    await page.keyboard.press('Control+z');
    await expect(paragraph).toHaveText('Ready for review.');
    await page.keyboard.press('Control+Shift+z');
    await expect(paragraph).toHaveText('Ready for review. Approved.');
    assert.equal((await api(itemPath)).body, source);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(itemPath)).body,{timeout:15000}).toBe(expected);
    report.saved = (await api(itemPath)).body;
    await context.close();
    report.stage = 'restart and reopen';
    docker('restart', container);
    origin = publishedOrigin();
    await ready();
    session = await login();
    assert.equal((await api(itemPath)).body, expected);
    const reopened = await openItem();
    await expect(reopened.editor.locator('p').last()).toHaveText('Ready for review. Approved.');
    await expect(reopened.editor.locator('strong')).toHaveText('Research');
    await reopened.page.screenshot({path:join(out,'reopened.png')});
    report.restoredAfterRestart = true;
    if (paired) {
      report.layout = { stock: await measureContent(reopened.editor) };
      await reopened.context.close();
      const checks = [
        checkStructure, checkListDepth, checkAlignment, checkDirection, checkPageBreak, checkTables,
        checkTableSelection, checkClipboard, checkCodeBlocks, checkMediaFormats, checkContributedMark,
        checkContributedBlock, checkTableFormats, checkBlockFormats, checkCustomFormats, checkTableGuides,
        checkColors, checkFonts, checkDateTime, checkLegacyEmphasis, checkLegacyAttributes, checkUploadFolder, checkSoftLength,
        checkTextEntities, checkEmptyCode, checkQuotes, checkContainerParagraphs, checkWrapperElements, checkFormElements, checkSource, checkCommentClipboard, checkHtmlComments,
        checkInlineStyles, checkStructuralStyles, checkMediaStyles,
        checkLinks, checkLinkProtocols, checkImages, checkMedia, checkMediaEmbed, checkInlineImages,
        checkLinkedImages, checkAssetAccess, checkRevisions, checkImagePresets, checkToolbar, checkHandover,
        checkTwoAuthors, checkDividers, checkClearFormatting, checkFullscreen, checkNormalization,
        checkVersions, checkLivePreview, checkAutoDraft,
        checkAssetToken, checkExtensionOptions,
      ];
      const first = fromWorkflow === undefined ? 0 : checks.findIndex(check => check.name === fromWorkflow);
      const last = throughWorkflow === undefined ? checks.length - 1 : checks.findIndex(check => check.name === throughWorkflow);
      assert.ok(first >= 0, 'Unknown starting workflow: ' + fromWorkflow);
      assert.ok(last >= 0, 'Unknown ending workflow: ' + throughWorkflow);
      assert.ok(last >= first, 'Ending workflow must run at or after starting workflow');
      report.workflows = { skipped: checks.slice(0, first).map(check => check.name), completed: [],
        ...(last < checks.length - 1 && { deferred: checks.slice(last + 1).map(check => check.name) }) };
      for (const check of checks.slice(first, last + 1)) {
        report.workflows.current = check.name;
        console.log(check.name);
        await check({ api, collection, selectInterface, openItem, origin, reader, out, report });
        // Each workflow owns its browser state. Close any contexts it left
        // behind before the next workflow opens fresh author sessions.
        await Promise.all(browser.contexts().map(context => context.close()));
        report.workflows.completed.push(check.name);
      }
      delete report.workflows.current;
    }
  }
  if (uploadFolderOnly) await checkUploadFolder({ api, collection, openItem, out, report });
  else if (legacyEmphasisOnly) await checkLegacyEmphasis({ api, collection, selectInterface, openItem, out, report });
  else if (legacyAttributesOnly) await checkLegacyAttributes({ api, collection, selectInterface, openItem, out, report });
  else if (formElementsOnly) await checkFormElements({ api, collection, selectInterface, openItem, out, report });
  else if (inlineStylesOnly) await checkInlineStyles({ api, collection, selectInterface, openItem, out, report });
  else if (structuralStylesOnly) await checkStructuralStyles({ api, collection, selectInterface, openItem, out, report });
  else if (mediaStylesOnly) await checkMediaStyles({ api, collection, selectInterface, openItem, out, report });
  else if (softLengthOnly) await checkSoftLength({ api, collection, selectInterface, openItem, out, report });
  else if (previewOnly) await checkLivePreview({ api, reader, openItem, out, report });
  else if (contributedBlockOnly) await checkContributedBlock({ api, collection, selectInterface, openItem, out, report });
  else if (extensionOptionsOnly) await checkExtensionOptions({ api, collection, selectInterface, openItem, out, report });
  else if (contributedOnly) await checkContributedMark({ api, collection, selectInterface, openItem, out, report });
  else if (mediaFormatsOnly) await checkMediaFormats({ api, collection, selectInterface, openItem, out, report });
  else if (tableFormatsOnly) await checkTableFormats({ api, collection, selectInterface, openItem, out, report });
  else if (blockFormatsOnly) await checkBlockFormats({ api, collection, selectInterface, openItem, out, report });
  else if (customFormatsOnly) await checkCustomFormats({ api, collection, selectInterface, openItem, out, report });
  else if (tableGuidesOnly) await checkTableGuides({ api, collection, selectInterface, openItem, out, report });
  else if (colorsOnly) await checkColors({ api, collection, selectInterface, openItem, out, report });
  else if (fontsOnly) await checkFonts({ api, collection, selectInterface, openItem, out, report });
  else if (dateTimeOnly) await checkDateTime({ api, collection, selectInterface, openItem, out, report });
  else if (textEntitiesOnly) await checkTextEntities({ api, collection, selectInterface, openItem, out, report });
  else if (emptyCodeOnly) await checkEmptyCode({ api, collection, selectInterface, openItem, out, report });
  else if (codeBlocksOnly) await checkCodeBlocks({ api, collection, selectInterface, openItem, out, report });
  else if (tableSelectionOnly) await checkTableSelection({ api, collection, selectInterface, openItem, out, report });
  else if (tablesOnly) await checkTables({ api, collection, selectInterface, openItem, out, report });
  else if (clipboardOnly) await checkClipboard({ api, collection, selectInterface, openItem, out, report });
  else if (pageBreakOnly) await checkPageBreak({ api, collection, selectInterface, openItem, out, report });
  else if (directionOnly) await checkDirection({ api, collection, selectInterface, openItem, out, report });
  else if (alignmentOnly) await checkAlignment({ api, collection, selectInterface, openItem, out, report });
  else if (listDepthOnly) await checkListDepth({ api, collection, selectInterface, openItem, out, report });
  else if (embedOnly) await checkMediaEmbed({ api,collection,selectInterface,openItem,out,report });
  else if (mediaOnly) await checkMedia({ api,collection,selectInterface,openItem,out,report });
  else if (autoDraftOnly) await checkAutoDraft({ api,collection,selectInterface,openItem,out,report });
  else if (normalizationOnly) await checkNormalization({ api,collection,selectInterface,openItem,out,report });
  else if (fullscreenOnly) await checkFullscreen({ api,collection,selectInterface,openItem,out,report });
  else if (clearOnly) await checkClearFormatting({ api,collection,selectInterface,openItem,out,report });
  else if (dividersOnly) await checkDividers({ api,collection,selectInterface,openItem,out,report });
  else if (twoAuthorsOnly) await checkTwoAuthors({ api,collection,selectInterface,openItem,out,report });
  else if (versionsOnly) await checkVersions({ api,origin,collection,selectInterface,openItem,out,report });
  else if (revisionsOnly) await checkRevisions({ api,collection,selectInterface,openItem,out,report });
  else if (assetAccessOnly) await checkAssetAccess({ api,collection,selectInterface,openItem,out,report,filteredAssets });
  else if (assetTokenOnly) await checkAssetToken({ api, collection, selectInterface, openItem, report });
  else if (linkedImagesOnly) await checkLinkedImages({ api,collection,selectInterface,openItem,out,report });
  else if (toolbarOnly) await checkToolbar();
  else if (inlineOnly) await checkInlineImages({ api,collection,selectInterface,openItem,out,report });
  else if (presetsOnly) await checkImagePresets({ api,collection,selectInterface,openItem,origin,out,report });
  else if (imagesOnly || stockImages) await checkImages();
  else if (linksOnly || stockLinks) await checkLinks();
  else if (commentClipboardOnly) await checkCommentClipboard({ api, collection, selectInterface, openItem, out, report });
  else if (containerParagraphsOnly) await checkContainerParagraphs({ api, collection, selectInterface, openItem, out, report });
  else if (wrapperElementsOnly) await checkWrapperElements({ api, collection, selectInterface, openItem, out, report });
  else if (htmlCommentsOnly) await checkHtmlComments({ api, collection, selectInterface, openItem, out, report });
  else if (linkProtocolsOnly) await checkLinkProtocols({ api, collection, selectInterface, openItem, out, report });
  else if (sourceOnly) await checkSource();
  else if (quoteOnly) await checkQuotes();
  else if (structureOnly) await checkStructure();
  else await checkSavedItem();
  report.stage = 'complete';
  report.passed = true;
} catch(error) {
  report.error = String(error).replace(/\b(cookie|set-cookie|authorization):[^\r\n]*/gi, '$1: [redacted]');
  if (activePage && !activePage.isClosed() && !assetTokenOnly && report.workflows?.current !== 'checkAssetToken') {
    await activePage.screenshot({path:join(out,'interrupted.png'),mask:[activePage.locator('input[type=password]')]}).catch(()=>{});
  }
  process.exitCode = 1;
} finally {
  try {
    await writeFile(join(out,'report.json'), JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({out,passed:report.passed,error:report.error}));
  } finally {
    try { await browser?.close(); } finally {
      try { await reader?.close(); } finally {
        if (container) docker('stop', container);
      }
    }
  }
}
