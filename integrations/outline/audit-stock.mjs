import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { chromium, expect, firefox, webkit } from '@playwright/test';
import { hashOutlineFrontend } from './frontend-identity.mjs';
import { outlineImage, outlineRevision, outlineVersion } from './pin.mjs';

const images = {
  outline: outlineImage,
  postgres: 'postgres@sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73',
  redis: 'redis@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe',
  dex: 'ghcr.io/dexidp/dex@sha256:5d0656fce7d453c0e3b2706abf40c0d0ce5b371fb0b73b3cf714d05f35fa5f86',
};
const id = randomUUID();
const mountedIndex = process.argv.indexOf('--mounted');
const mounted = mountedIndex !== -1;
if (mounted) assert.ok(process.argv[mountedIndex + 1], 'Pass the candidate directory after --mounted');
const hostBuild = mounted ? resolve(process.argv[mountedIndex + 1]) : undefined;
const engineIndex = process.argv.indexOf('--engine');
const engine = engineIndex === -1 ? 'chromium' : process.argv[engineIndex + 1];
const browsers = new Map([['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]);
assert.ok(browsers.has(engine), 'Pass chromium, firefox, or webkit after --engine');
const permissions = process.argv.includes('--permissions');
if (permissions) assert.ok(mounted, 'The permissions workflow requires an installed candidate');
const comments = process.argv.includes('--comments');
if (comments) assert.ok(mounted && !permissions, 'Use --comments with an installed candidate in its own run');
const createComment = process.argv.includes('--create-comment');
if (createComment) assert.ok(mounted && !permissions && !comments, 'Use --create-comment with an installed candidate in its own run');
const nestedRangeEdits = process.argv.includes('--nested-range-edits');
const rangeEdits = process.argv.includes('--range-edits') || nestedRangeEdits;
if (rangeEdits) assert.ok(mounted && !permissions && !comments && !createComment, 'Use --range-edits with an installed candidate in its own run');
const paste = process.argv.includes('--paste');
if (paste) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits, 'Use --paste with an installed candidate in its own run');
const formatting = process.argv.includes('--formatting');
if (formatting) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste,
  'Use --formatting with an installed candidate in its own run');
const lists = process.argv.includes('--lists');
if (lists) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting,
  'Use --lists with an installed candidate in its own run');
const concurrentListMove = process.argv.includes('--concurrent-list-move');
if (concurrentListMove) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists,
  'Use --concurrent-list-move with an installed candidate in its own run');
const overlappingText = process.argv.includes('--overlapping-text');
if (overlappingText) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove,
  'Use --overlapping-text with an installed candidate in its own run');
const dividers = process.argv.includes('--dividers');
if (dividers) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText,
  'Use --dividers with an installed candidate in its own run');
const blockStyles = process.argv.includes('--block-styles');
if (blockStyles) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers,
  'Use --block-styles with an installed candidate in its own run');
const overlappingRanges = process.argv.includes('--overlapping-ranges');
if (overlappingRanges) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles,
  'Use --overlapping-ranges with an installed candidate in its own run');
const draftPublication = process.argv.includes('--draft-publication');
if (draftPublication) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges,
  'Use --draft-publication with an installed candidate in its own run');
const restoreRevision = process.argv.includes('--restore-revision');
if (restoreRevision) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication,
  'Use --restore-revision with an installed candidate in its own run');
const templateInsertion = process.argv.includes('--templates');
if (templateInsertion) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision,
  'Use --templates with an installed candidate in its own run');
const searchNavigation = process.argv.includes('--search-navigation');
if (searchNavigation) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion,
  'Use --search-navigation with an installed candidate in its own run');
const findAndReplace = process.argv.includes('--find-and-replace');
if (findAndReplace) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation,
  'Use --find-and-replace with an installed candidate in its own run');
const codeFences = process.argv.includes('--code-fences');
if (codeFences) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace,
  'Use --code-fences with an installed candidate in its own run');
const tables = process.argv.includes('--tables');
if (tables) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences,
  'Use --tables with an installed candidate in its own run');
const imagesWorkflow = process.argv.includes('--images');
if (imagesWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables,
  'Use --images with an installed candidate in its own run');
const attachmentsWorkflow = process.argv.includes('--attachments');
if (attachmentsWorkflow) assert.equal(engine, 'chromium', 'The native PDF preview check uses full Chromium');
if (attachmentsWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow,
  'Use --attachments with an installed candidate in its own run');
const videosWorkflow = process.argv.includes('--videos');
if (videosWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow,
  'Use --videos with an installed candidate in its own run');
const checklistsWorkflow = process.argv.includes('--checklists');
if (checklistsWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow,
  'Use --checklists with an installed candidate in its own run');
const linksWorkflow = process.argv.includes('--links');
if (linksWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow,
  'Use --links with an installed candidate in its own run');
const noticesWorkflow = process.argv.includes('--notices');
if (noticesWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow,
  'Use --notices with an installed candidate in its own run');
const togglesWorkflow = process.argv.includes('--toggles');
if (togglesWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow && !noticesWorkflow,
  'Use --toggles with an installed candidate in its own run');
const mathWorkflow = process.argv.includes('--math');
if (mathWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow && !noticesWorkflow && !togglesWorkflow,
  'Use --math with an installed candidate in its own run');
const mentionsWorkflow = process.argv.includes('--mentions');
if (mentionsWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow && !noticesWorkflow && !togglesWorkflow && !mathWorkflow,
  'Use --mentions with an installed candidate in its own run');
const emojiWorkflow = process.argv.includes('--emoji');
if (emojiWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow && !noticesWorkflow && !togglesWorkflow && !mathWorkflow && !mentionsWorkflow,
  'Use --emoji with an installed candidate in its own run');
const embedsWorkflow = process.argv.includes('--embeds');
if (embedsWorkflow) assert.ok(mounted && !permissions && !comments && !createComment && !rangeEdits && !paste && !formatting && !lists && !concurrentListMove && !overlappingText && !dividers && !blockStyles && !overlappingRanges && !draftPublication && !restoreRevision && !templateInsertion && !searchNavigation && !findAndReplace && !codeFences && !tables && !imagesWorkflow && !attachmentsWorkflow && !videosWorkflow && !checklistsWorkflow && !linksWorkflow && !noticesWorkflow && !togglesWorkflow && !mathWorkflow && !mentionsWorkflow && !emojiWorkflow,
  'Use --embeds with an installed candidate in its own run');
const compare = mounted || process.argv.includes('--fountain');
const out = fileURLToPath(new URL('../../artifacts/outline-' + (mounted ? 'deployment' : compare ? 'handover' : 'stock') + '/' + id + '/', import.meta.url));
const dexConfig = join(out, 'dex.json');
const composeFile = join(out, 'compose.json');
const report = { version: outlineVersion, revision: outlineRevision, images, passed: false };
const candidate = new URL('../../artifacts/outline-candidate/', import.meta.url);
const token = () => randomBytes(32).toString('hex');
const databasePassword = token(), oidcSecret = token(), secretKey = token(), utilsSecret = token();
const ownerAccount = { email: 'editor@fountain-audit.example', password: token(), name: 'Release Editor', id, role: 'admin' };
const memberAccount = { email: 'collaborator@fountain-audit.example', password: token(), name: 'Collaborating Editor', id: randomUUID(), role: 'member' };
const viewerAccount = { email: 'viewer@fountain-audit.example', password: token(), name: 'Release Viewer', id: randomUUID(), role: 'viewer' };
const accounts = permissions ? [ownerAccount, memberAccount, viewerAccount]
  : createComment ? [ownerAccount, viewerAccount] : concurrentListMove || overlappingText || overlappingRanges || findAndReplace || linksWorkflow || mentionsWorkflow ? [ownerAccount, memberAccount] : [ownerAccount];
const compose = (...args) => execFileSync('docker', ['compose', '-p', 'fountain-outline-' + id,
  '-f', composeFile, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).trim();

async function freePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

function redact(error) {
  return [...accounts.map(account => account.password), databasePassword, oidcSecret, secretKey, utilsSecret]
    .reduce((message, secret) => message.replaceAll(secret, '[redacted]'), String(error))
    .replace(/(\b(?:code|state|access_token)=)[^&\s"']+/gi, '$1[redacted]')
    .replace(/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+\b/g, '[redacted token]');
}

async function delayCollaborationFrames(page, insertion) {
  let holding = false;
  const outbound = [];
  const evidence = { paths: [], intercepted: 0, pending: [] };
  page.on('websocket', socket => evidence.paths.push(new URL(socket.url()).pathname));
  await page.routeWebSocket(url => url.pathname.startsWith('/collaboration/'), socket => {
    evidence.intercepted++;
    const server = socket.connectToServer();
    socket.onMessage(payload => {
      if (!holding) { server.send(payload); return; }
      outbound.push({ payload, server });
      evidence.pending.push({ length: payload.length, containsInsertion: payload.includes(insertion) });
    });
  });
  return {
    evidence,
    hold() { holding = true; },
    async waitForInsertion() {
      await expect.poll(() => outbound.some(({ payload }) => payload.includes(insertion)), { timeout: 15_000 }).toBe(true);
    },
    release() {
      holding = false;
      for (const { payload, server } of outbound.splice(0)) server.send(payload);
    },
  };
}

await mkdir(out, { recursive: true });
let browser, started = false;
try {
  let bundle, fountainAsset;
  if (mounted) {
    report.stage = 'identify the installed Outline frontend';
    report.candidate = JSON.parse(await readFile(join(hostBuild, 'identity.json'), 'utf8'));
    assert.equal(report.candidate.outlineImage, images.outline);
    assert.equal(report.candidate.outlineRevision, outlineRevision);
    assert.equal(await hashOutlineFrontend(join(hostBuild, 'app')), report.candidate.frontendSHA256);
    const manifest = JSON.parse(await readFile(join(hostBuild, 'app', '.vite', 'manifest.json'), 'utf8'));
    const surface = manifest['app/scenes/Document/components/FountainDocumentBody.tsx'];
    assert.ok(surface?.isDynamicEntry, 'Expected Fountain to be loaded on demand');
    fountainAsset = '/static/' + surface.file;
  } else if (compare) {
    report.stage = 'identify the Fountain browser candidate';
    report.candidate = JSON.parse(await readFile(new URL('identity.json', candidate), 'utf8'));
    bundle = await readFile(new URL('fountain-outline.js', candidate));
    assert.equal(createHash('sha256').update(bundle).digest('hex'), report.candidate.bundleSHA256);
    assert.equal(report.candidate.outlineImage, images.outline);
  }
  report.stage = 'provision a loopback-only stock deployment';
  const outlinePort = await freePort();
  const dexPort = await freePort();
  const outline = 'http://127.0.0.1:' + outlinePort;
  const issuer = 'http://127.0.0.1:' + dexPort + '/dex';
  const staticPasswords = accounts.map(({ email, password, name, id: userID }) => {
    const hash = execFileSync('python', ['-c', 'import bcrypt,sys; print(bcrypt.hashpw(sys.stdin.buffer.read(), bcrypt.gensalt()).decode())'],
      { input: password, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    return { email, hash, username: name, userID };
  });
  await writeFile(dexConfig, JSON.stringify({
    issuer, storage: { type: 'memory' }, web: { http: '0.0.0.0:5556' },
    oauth2: { responseTypes: ['code'], skipApprovalScreen: true },
    enablePasswordDB: true,
    staticClients: [{ id: 'outline', name: 'Outline', secret: oidcSecret, redirectURIs: [outline + '/auth/oidc.callback'] }],
    staticPasswords,
  }));
  const settings = {
    URL: outline, FORCE_HTTPS: 'false', SECRET_KEY: secretKey, UTILS_SECRET: utilsSecret,
    DATABASE_URL: 'postgres://outline:' + databasePassword + '@postgres:5432/outline',
    PGSSLMODE: 'disable', REDIS_URL: 'redis://redis:6379', FILE_STORAGE: 'local',
    // Two cold browser sessions share one loopback address and load the full client.
    RATE_LIMITER_REQUESTS: compare ? '6000' : '4000',
    OIDC_CLIENT_ID: 'outline', OIDC_CLIENT_SECRET: oidcSecret, OIDC_DISPLAY_NAME: 'Local Dex',
    OIDC_AUTH_URI: issuer + '/auth', OIDC_TOKEN_URI: 'http://dex:5556/dex/token',
    OIDC_USERINFO_URI: 'http://dex:5556/dex/userinfo',
  };
  const deployment = {
    services: {
      postgres: { image: images.postgres, environment: {
        POSTGRES_DB: 'outline', POSTGRES_USER: 'outline', POSTGRES_PASSWORD: databasePassword,
      }, healthcheck: { test: ['CMD', 'pg_isready', '-U', 'outline', '-d', 'outline'], interval: '2s', timeout: '2s', retries: 30 },
      volumes: ['pgdata:/var/lib/postgresql/data'] },
      redis: { image: images.redis, healthcheck: { test: ['CMD', 'redis-cli', 'ping'], interval: '2s', timeout: '2s', retries: 30 } },
      dex: { image: images.dex, command: ['dex', 'serve', '/etc/dex/audit.json'],
        ports: ['127.0.0.1:' + dexPort + ':5556'],
        volumes: [{ type: 'bind', source: dexConfig, target: '/etc/dex/audit.json', read_only: true }] },
      outline: { image: images.outline, environment: settings, ports: ['127.0.0.1:' + outlinePort + ':3000'],
        depends_on: { postgres: { condition: 'service_healthy' }, redis: { condition: 'service_healthy' } },
        volumes: ['attachments:/var/lib/outline/data', ...(mounted ? [{
          type: 'bind', source: join(hostBuild, 'app'), target: '/opt/outline/build/app', read_only: true,
        }] : [])] },
    },
    volumes: { pgdata: {}, attachments: {} },
  };
  await writeFile(composeFile, JSON.stringify(deployment));
  started = true;
  compose('up', '--detach', '--pull', 'never');
  async function ready() {
    await expect.poll(async () => {
      try { return (await fetch(outline + '/_health', { signal: AbortSignal.timeout(1500) })).status; }
      catch { return 0; }
    }, { timeout: 90_000 }).toBe(200);
  }
  await ready();
  report.imageId = execFileSync('docker', ['inspect', '--format', '{{.Image}}', compose('ps', '-q', 'outline')],
    { encoding: 'utf8' }).trim();
  report.localSettings = { rateLimiterRequests: Number(settings.RATE_LIMITER_REQUESTS) };
  report.stage = 'launch requested browser';
  report.engine = engine;
  // The full Chromium binary includes the PDF viewer. Headless Shell does not.
  browser = await browsers.get(engine).launch({ headless: true, ...(attachmentsWorkflow && {
    channel: 'chromium',
    ignoreDefaultArgs: ['--disable-extensions', '--disable-component-extensions-with-background-pages'],
  }) });
  report.browser = browser.version();
  if (attachmentsWorkflow) report.browserChannel = 'chromium';
  async function pdfPainted(page, embed) {
    await expect.poll(async () => {
      const png = await embed.screenshot({ timeout: 5000 });
      return page.evaluate(async source => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + source;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, 64, 64);
        const { data } = ctx.getImageData(0, 0, 64, 64);
        let paper = 0, surrounding = 0;
        for (let index = 0; index < data.length; index += 4) {
          if (data[index] > 240 && data[index + 1] > 240 && data[index + 2] > 240) paper++;
          else if (data[index] < 96 && data[index + 1] < 96 && data[index + 2] < 96) surrounding++;
        }
        return paper > 600 && surrounding > 80;
      }, png.toString('base64'));
    }, { timeout: 20_000, message: 'The PDF viewport should contain painted pages and viewer chrome' }).toBe(true);
  }
  async function signIn(account = ownerAccount, hasTouch = false) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch });
    // Keep network requests local and let Chromium load its bundled PDF resources.
    await context.route(attachmentsWorkflow ? /^https?:\/\// : '**/*',
      route => [outline, new URL(issuer).origin].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
    if (embedsWorkflow) {
      for (const [pattern, title] of [
        ['https://codepen.io/sample/embed/release-chart', 'Release chart'],
        [/^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?/, 'Training video preview'],
      ]) {
        await context.route(pattern, route => route.fulfill({ contentType: 'text/html', body:
          '<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;background:#eef7f2;color:#173e34;padding:12px}</style>'
          + '<h1>' + title + '</h1><p>Local preview fixture</p>',
        }));
      }
    }
    const page = await context.newPage();
    await page.goto(outline + '/auth/oidc');
    await page.locator('input[name=login], input[type=email]').first().fill(account.email);
    await page.locator('input[type=password]').fill(account.password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(url => url.origin === outline && !url.pathname.startsWith('/auth/'));
    const request = async (method, data = {}) => {
      const csrf = (await context.cookies(outline)).find(cookie => cookie.name === 'csrfToken')?.value;
      return context.request.post(outline + '/api/' + method, {
        headers: { 'x-api-version': '3', ...(csrf && { 'x-csrf-token': csrf }) }, data,
      });
    };
    const api = async (method, data = {}) => {
      const response = await request(method, data);
      assert.ok(response.ok(), method + ' returned HTTP ' + response.status());
      return (await response.json()).data;
    };
    const session = await api('auth.info');
    assert.equal(session.user.email, account.email);
    if (accounts.length > 1) assert.equal(session.user.role, account.role);
    return { context, page, api, request, userId: session.user.id, collaborationToken: session.collaborationToken };
  }

  report.stage = 'sign in through the real OIDC flow';
  const author = await signIn(ownerAccount, concurrentListMove);
  const stockRequests = new Set();
  if (mounted) author.page.on('request', request => stockRequests.add(new URL(request.url()).pathname));
  report.stage = 'create a collection and seed a document through the authenticated API';
  const collection = await author.api('collections.create', { name: 'Engineering handoffs', permission: permissions ? null : 'read_write' });
  const codeText = 'const status = "pending";';
  const legacyCode = '  legacy value\n\n  next line';
  const sampleText = value => ({ type: 'text', text: value });
  const sampleParagraph = value => ({ type: 'paragraph', content: [sampleText(value)] });
  const sampleFence = (value, language, wrap) => ({ type: 'code_fence', attrs: { language, wrap }, content: [sampleText(value)] });
  const codeTemplate = codeFences && await author.api('templates.create', { title: 'Deployment script template', data: { type: 'doc', content: [
    sampleParagraph('Deployment script'), sampleFence(codeText, 'javascript', true),
    sampleFence(legacyCode, null, false), sampleParagraph('Keep this paragraph.'),
  ] } });
  const row = (...cells) => ({ type: 'tr', content: cells });
  const cell = (type, value, widths, attrs = {}) => ({
    type, attrs: { colspan: 1, rowspan: 1, alignment: null, colwidth: widths, ...attrs },
    content: [value ? sampleParagraph(value) : { type: 'paragraph' }],
  });
  const tableFixture = { type: 'table', attrs: { layout: 'full-width' }, content: [
    row(cell('th', 'Phase', [160]), cell('th', 'Owners and checks', [200, 180], { colspan: 2, alignment: 'center' })),
    row(cell('td', 'Launch', [160], { rowspan: 2, alignment: 'center', marks: [{ type: 'background', attrs: { color: '#fbcfe8' } }] }),
      cell('td', 'Ada', [200]), cell('td', 'Pending', [180], { alignment: 'right' })),
    row(cell('td', 'Grace', [200]), cell('td', 'Ready', [180])),
  ] };
  const tableTemplate = tables && await author.api('templates.create', { title: 'Handoff table template', data: { type: 'doc', content: [
    sampleParagraph('Release checklist'), tableFixture, sampleParagraph('Table notes remain.'),
  ] } });
  const outerChecklistId = randomUUID(), nestedChecklistId = randomUUID();
  const task = (value, checked, ...nested) => ({
    type: 'checkbox_item', attrs: { checked }, content: [sampleParagraph(value), ...nested],
  });
  const checklist = (id, ...content) => ({ type: 'checkbox_list', attrs: { id }, content });
  const checklistTemplate = checklistsWorkflow && await author.api('templates.create', { title: 'Release checklist template', data: {
    type: 'doc', content: [
      checklist(outerChecklistId, task('Prepare release', true), task('Verify package', false,
        checklist(nestedChecklistId, task('Check license', true)))),
      sampleParagraph('Follow-on task'), sampleParagraph('Task notes remain.'),
    ],
  } });
  const outerToggleId = randomUUID(), innerToggleId = randomUUID();
  const toggle = (id, ...content) => ({ type: 'container_toggle', attrs: { id }, content });
  const toggleFixture = toggle(outerToggleId, { type: 'heading', attrs: { level: 2 }, content: [sampleText('Recovery plan')] },
    sampleParagraph('Start with the latest backup.'),
    toggle(innerToggleId, sampleParagraph('Restore checks'), sampleParagraph('Verify the replica.')));
  const siblingToggle = toggle(randomUUID(), sampleParagraph('Launch protocol'), sampleParagraph('Notify the on-call engineer.'));
  const toggleTemplate = togglesWorkflow && await author.api('templates.create', { title: 'Release recovery template', data: {
    type: 'doc', content: [toggleFixture, sampleParagraph('Operations checklist.'), siblingToggle, sampleParagraph('Other release notes.')],
  } });
  const originalMention = { type: 'mention', attrs: {
    type: 'user', label: ownerAccount.name, modelId: author.userId, actorId: author.userId, id: randomUUID(),
  } };
  const mentionTemplate = mentionsWorkflow && await author.api('templates.create', { title: 'Release mention fixture', data: {
    type: 'doc', content: [
      { type: 'paragraph', content: [sampleText('Owner '), originalMention, sampleText(' approves.')] },
      sampleParagraph('Escalate to'), sampleParagraph('Names: a fallback remains.'), sampleParagraph('Other release notes.'),
    ],
  } });
  const sampleEmoji = (name, legacy) => ({ type: 'emoji', attrs: { 'data-name': name },
    ...(legacy && { content: [sampleText(legacy)] }),
  });
  const codePenUrl = 'https://codepen.io/sample/pen/release-chart';
  const codePenFrame = 'https://codepen.io/sample/embed/release-chart';
  const videoEmbedUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=25';
  const videoEmbedFrame = 'https://www.youtube.com/embed/dQw4w9WgXcQ?modestbranding=1&start=25';
  const pastedEmbedUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42';
  const pastedEmbedFrame = 'https://www.youtube.com/embed/dQw4w9WgXcQ?modestbranding=1&start=42';
  const sampleEmbed = (href, width, height, content) => ({ type: 'embed', attrs: { href, width, height }, ...(content && { content }) });
  const legacyEmbedText = [{ ...sampleText('Existing embed metadata'), marks: [{ type: 'strong' }] }];
  const embedTemplate = embedsWorkflow && await author.api('templates.create', { title: 'Release embed fixture', data: {
    type: 'doc', content: [
      sampleParagraph('The release chart is attached below.'), sampleEmbed(codePenUrl, 350, 175, legacyEmbedText),
      sampleParagraph('Add a training video here.'), sampleParagraph('Clip: follow-up.'),
      sampleParagraph('Keep source:'), sampleParagraph('Keep in Fountain:'), sampleParagraph('Plain source:'), sampleParagraph('Other release notes.'),
    ],
  } });
  let customEmoji, emojiTemplate;
  if (emojiWorkflow) {
    report.stage = 'upload a workspace emoji and seed native Outline emoji';
    const pixels = await author.page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#167768';
      ctx.beginPath();
      ctx.arc(16, 16, 15, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(9, 16);
      ctx.lineTo(14, 21);
      ctx.lineTo(23, 11);
      ctx.stroke();
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const buffer = Buffer.from(pixels, 'base64');
    const name = 'release-stamp.png', contentType = 'image/png';
    const upload = await author.api('attachments.create', { preset: 'emoji', name, contentType, size: buffer.length });
    assert.equal(upload.mode, 'post');
    const uploadUrl = new URL(upload.uploadUrl, outline);
    assert.equal(uploadUrl.origin, outline);
    const uploaded = await author.context.request.post(uploadUrl.href, { multipart: {
      ...upload.form, file: { name, mimeType: contentType, buffer },
    } });
    assert.ok(uploaded.ok(), 'Emoji upload returned HTTP ' + uploaded.status());
    customEmoji = await author.api('emojis.create', { name: 'release_stamp', attachmentId: upload.attachment.id });
    const source = await author.context.request.get(outline + '/api/emojis.redirect?id=' + customEmoji.id);
    assert.ok(source.ok());
    assert.deepEqual(await source.body(), buffer);
    emojiTemplate = await author.api('templates.create', { title: 'Release emoji fixture', data: {
      type: 'doc', content: [
        { type: 'paragraph', content: [
          sampleText('Existing reactions: '), sampleEmoji('thumbs_up'), sampleText(' '), sampleEmoji(customEmoji.id),
          sampleText(' '), sampleEmoji('grey_question', 'legacy emoji text'),
        ] },
        sampleParagraph('Add reactions:'),
        sampleParagraph('Other release notes.'),
      ],
    } });
  }
  const fixtureTemplate = codeTemplate || tableTemplate || checklistTemplate || toggleTemplate || mentionTemplate || emojiTemplate || embedTemplate;
  const noticeFixture = [':::warning', '**Pause** the deployment.', '', '- Verify the release tag.', ':::', '',
    'Escalation details.', '', 'Other release notes.'].join('\n');
  const importedDisplay = String.raw`\frac{1}{2}`;
  const mathFixture = ['Use $x^2$ in this proof.', '', '$$', importedDisplay, '$$', '', 'Other release notes.'].join('\n');
  const initialParagraph = mathWorkflow ? mathFixture : noticesWorkflow ? noticeFixture : formatting ? '==Ready for review.== Confirmed by the release owner.'
    : restoreRevision ? '**Ready for review.**' : 'Ready for review.';
  const document = await author.api('documents.create', {
    title: templateInsertion ? '' : 'Release handoff',
    ...(fixtureTemplate ? { templateId: fixtureTemplate.id }
      : { text: templateInsertion ? '' : '## Checks\n\n' + initialParagraph }),
    collectionId: collection.id, publish: !draftPublication && !templateInsertion,
  });
  const listRevisions = () => author.api('revisions.list', { documentId: document.id });
  const revisionRecord = ({ createdBy, collaborators, ...record }) => ({
    ...record, collaboratorIds: collaborators.map(user => user.id),
  });
  let originalRevision;
  if (restoreRevision) {
    report.stage = 'wait for Outline to record its first real revision';
    await expect.poll(async () => (await listRevisions()).length, { timeout: 30_000 }).toBeGreaterThan(0);
    const [earliest] = await listRevisions();
    originalRevision = await author.api('revisions.info', { id: earliest.id });
    assert.equal(originalRevision.documentId, document.id);
    assert.match(originalRevision.text, /\*\*Ready for review\.\*\*/);
  }
  const editor = author.page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: 'Ready for review.' });
  let expected = templateInsertion ? '' : 'Ready for review. Confirmed by the release owner.';
  const read = async view => (await view.api('documents.info', { id: document.id })).document;
  async function playVideo(locator) {
    await expect.poll(() => locator.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
    await locator.evaluate(video => { video.muted = true; return video.play(); });
    await expect.poll(() => locator.evaluate(video => video.currentTime)).toBeGreaterThan(0.15);
    await expect.poll(() => locator.evaluate(video => video.getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(0);
    await locator.evaluate(video => video.pause());
  }
  const templateMenuItem = (page, name) => page.getByRole('menuitem', { name, exact: true });
  const openTemplateMenu = async page => {
    await page.getByRole('button', { name: 'Document options', exact: true }).click({ timeout: 5000 });
    await templateMenuItem(page, 'Apply template').press('ArrowRight', { timeout: 5000 });
  };
  const checkTemplateScope = async (page, title) => {
    await expect(templateMenuItem(page, title)).toBeVisible();
    await expect(templateMenuItem(page, 'Verification appendix')).toBeVisible();
    await expect(templateMenuItem(page, 'Another collection handoff')).toHaveCount(0);
    await expect(templateMenuItem(page, 'Unpublished handoff')).toHaveCount(0);
  };
  const hasEdit = async view => {
    const saved = await read(view);
    const paragraph = saved.data.content.at(-1);
    return paragraph.type === 'paragraph' && paragraph.content.map(node => node.text).join('') === expected;
  };
  if (!templateInsertion && !fixtureTemplate && !formatting && !noticesWorkflow && !mathWorkflow) {
    report.stage = 'edit the stock document and wait for persisted structured content';
    await author.page.goto(new URL(document.url, outline).href);
    await editor.getByText('Ready for review.', { exact: true }).click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(' Confirmed by the release owner.');
    await expect(editor.locator('p').last()).toHaveText(expected);
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
  }
  const anchors = [];
  const stockParagraphText = locator => locator.evaluate(node => {
    const paragraph = node.cloneNode(true);
    paragraph.querySelectorAll('.comment-gutter, .ProseMirror-yjs-cursor').forEach(decoration => decoration.remove());
    return paragraph.textContent;
  });
  const readAnchors = view => Promise.all(anchors.map(async anchor => {
    const result = await view.api('comments.info', { id: anchor.id, includeAnchorText: true });
    return { id: result.id, text: result.anchorText, author: result.createdById };
  }));
  if (embedsWorkflow) {
    report.stage = 'compare the existing Outline embed and the document preview setting';
    expected = 'Other release notes.';
    const actor = await signIn();
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]').first();
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const getEmbeds = async view => (await read(view)).data.content.filter(block => block.type === 'embed');
    const codePen = root => root.locator('iframe[src="' + codePenFrame + '"]');
    await expect(codePen(stock)).toBeVisible();
    await expect(codePen(body)).toBeVisible();
    await expect(codePen(body).contentFrame().getByRole('heading', { name: 'Release chart' })).toBeVisible();
    const sandbox = (await codePen(body).getAttribute('sandbox')).split(' ');
    assert.equal(sandbox.includes('allow-same-origin'), false);
    const initial = await getEmbeds(author);
    assert.deepEqual(initial, [sampleEmbed(codePenUrl, 350, 175, legacyEmbedText)]);
    const flipEmbeds = async () => {
      await actor.page.getByRole('button', { name: 'Document options', exact: true }).click();
      await actor.page.getByText('Enable embeds', { exact: true }).click();
      await actor.page.keyboard.press('Escape');
    };
    await flipEmbeds();
    await expect(body.locator('iframe')).toHaveCount(0);
    await expect(body.getByRole('link', { name: codePenUrl, exact: true })).toBeVisible();
    await flipEmbeds();
    await expect(codePen(body)).toBeVisible();
    assert.deepEqual(await getEmbeds(actor), initial);

    report.stage = 'edit the native frame dimensions and add an embed using Outline’s provider renderer';
    const details = fountain.getByRole('form', { name: 'Embed details' });
    const width = details.getByLabel('Width (px)');
    const height = details.getByLabel('Height (px)');
    const firstCard = body.locator('[data-fountain-node="outline_embed"]').first();
    await firstCard.locator('.fountain-outline-embed__source').click({ position: { x: 3, y: 8 } });
    await expect(width).toHaveValue('350');
    await height.fill('215');
    await details.getByRole('button', { name: 'Apply embed details' }).click();
    await expect.poll(async () => Math.round((await codePen(stock).boundingBox()).height)).toBe(215);
    await actor.page.keyboard.press('Control+z');
    await expect.poll(async () => Math.round((await codePen(stock).boundingBox()).height)).toBe(175);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => Math.round((await codePen(stock).boundingBox()).height)).toBe(215);

    await body.getByText('Add a training video here.', { exact: true }).click();
    await fountain.getByRole('button', { name: 'Add embed', exact: true }).click();
    const address = details.getByLabel('Embed URL');
    await expect(address).toBeFocused();
    await address.fill('javascript:alert(1)');
    await details.getByRole('button', { name: 'Insert embed', exact: true }).click();
    await expect(details.getByText('Enter a complete HTTP or HTTPS URL.')).toBeVisible();
    await address.fill(videoEmbedUrl);
    await width.fill('340');
    await height.fill('164');
    await details.getByRole('button', { name: 'Insert embed', exact: true }).click();
    const video = root => root.locator('iframe[src="' + videoEmbedFrame + '"]');
    await expect(video(stock)).toBeVisible();
    await expect(video(body)).toBeVisible();
    await video(body).scrollIntoViewIfNeeded();
    await expect(video(body).contentFrame().getByRole('heading', { name: 'Training video preview' })).toBeVisible();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-embeds.png') });

    report.stage = 'compare the original and Fountain paste choices for the same video URL';
    const pasteUrl = async (session, shortcut = 'Control+v') => {
      await session.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: outline });
      await session.page.evaluate(href => navigator.clipboard.writeText(href), pastedEmbedUrl);
      await session.page.keyboard.press(shortcut);
    };
    const stockChoice = stock.getByText('Keep source:', { exact: true });
    await stockChoice.click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(' ');
    const checkResponses = [];
    author.page.on('response', response => {
      if (response.url().endsWith('/api/urls.checkEmbed')) checkResponses.push(response.status());
    });
    await pasteUrl(author);
    const nativeMenu = author.page.getByRole('listbox', { name: 'Suggestions' });
    try {
      await expect(nativeMenu.getByText('Embed', { exact: true })).toBeVisible();
      await nativeMenu.getByText('Keep as link', { exact: true }).click();
    } catch (error) {
      report.stockPaste = { checkResponses, options: await author.page.getByRole('option').allTextContents(),
        text: await stock.locator('p').filter({ hasText: 'Keep source:' }).first().textContent() };
      await author.page.screenshot({ path: join(out, 'stock-paste-diagnostic.png') });
      throw error;
    }
    await expect(stock.getByRole('link', { name: pastedEmbedUrl, exact: true })).toHaveCount(1);

    const menu = fountain.getByRole('group', { name: 'Pasted link' });
    const clip = body.getByText('Clip: follow-up.', { exact: true });
    await clip.click();
    await actor.page.keyboard.press('Home');
    for (const _ of 'Clip: ') await actor.page.keyboard.press('ArrowRight');
    await pasteUrl(actor);
    await expect(menu.getByRole('button', { name: 'Embed', exact: true })).toBeVisible();
    await expect(body.getByRole('link', { name: pastedEmbedUrl, exact: true })).toHaveCount(2);
    const stockClip = stock.locator('p').filter({ hasText: 'Clip:' });
    await stockClip.click({ position: { x: 3, y: 9 } });
    await author.page.keyboard.press('Home');
    await author.page.keyboard.insertText('Peer ');
    await expect(stockClip).toContainText('Peer Clip:');
    await expect(body.locator('p').filter({ hasText: 'Peer Clip:' })).toContainText(pastedEmbedUrl);
    await expect(menu).toBeVisible();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-paste-embed.png') });
    await menu.getByRole('button', { name: 'Embed', exact: true }).click();
    const converted = root => root.locator('iframe[src="' + pastedEmbedFrame + '"]');
    await expect(converted(stock)).toBeAttached();
    await expect(body.getByText('Peer Clip:', { exact: true })).toBeVisible();
    await expect(body.getByText('follow-up.', { exact: true })).toBeVisible();
    await actor.page.keyboard.press('Control+z');
    await expect(converted(stock)).toHaveCount(0);
    await expect(body.locator('p').filter({ hasText: 'Peer Clip:' })).toContainText(pastedEmbedUrl + 'follow-up.');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(converted(stock)).toBeAttached();

    await body.getByText('Keep in Fountain:', { exact: true }).click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await pasteUrl(actor);
    await expect(menu).toBeVisible();
    await actor.page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('button', { name: 'Keep as link' })).toBeFocused();
    await actor.page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expect(stock.locator('p').filter({ hasText: 'Keep in Fountain:' }).getByRole('link')).toHaveAttribute('href', pastedEmbedUrl);

    const plain = body.getByText('Plain source:', { exact: true });
    await plain.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await pasteUrl(actor, 'Control+Shift+v');
    await expect(body.locator('p').filter({ hasText: 'Plain source:' })).toHaveText('Plain source: ' + pastedEmbedUrl);
    await expect(body.locator('p').filter({ hasText: 'Plain source:' }).locator('a')).toHaveCount(0);
    await expect(menu).toBeHidden();

    report.stage = 'persist exact embed source, dimensions and legacy content';
    const embedData = [sampleEmbed(codePenUrl, 350, 215, legacyEmbedText), sampleEmbed(videoEmbedUrl, 340, 164),
      sampleEmbed(pastedEmbedUrl, null, null)];
    await expect.poll(() => getEmbeds(author), { timeout: 30_000 }).toEqual(embedData);
    report.embeds = { exactNativeData: true, disabledPreviewKeepsSource: true, openedStockProviderPreviews: true,
      frameDestinationsVerifiedWithLocalFixtures: [codePenFrame, videoEmbedFrame, pastedEmbedFrame],
      resizeUndoRedoObservedInStock: true, authoredProviderEmbed: true, invalidAuthorUrlRejected: true,
      stockOffersLinkOrEmbed: true, convertedPastedLinkAfterPeerEdit: true, pasteConversionUndoRedo: true, keptLinkByKeyboard: true,
      explicitPlainPasteStaysPlain: true };
    await actor.context.close();
  } else if (emojiWorkflow) {
    report.stage = 'open existing built-in, custom and legacy emoji in both editors';
    expected = 'Other release notes.';
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    const actor = await signIn();
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]').first();
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const emoji = (root, id) => root.locator('[data-name="' + id + '"]');
    async function expectImage(root, id) {
      const img = emoji(root, id).locator('img');
      await expect(img).toBeVisible();
      await expect.poll(() => img.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(emoji(stock, 'thumbs_up')).toHaveText('👍');
    await expect(emoji(body, 'thumbs_up')).toHaveText('👍');
    await expect(emoji(body, 'grey_question')).toHaveText(await emoji(stock, 'grey_question').innerText());
    await expectImage(body, customEmoji.id);
    await expectImage(stock, customEmoji.id);
    const glyph = await emoji(body, 'thumbs_up').boundingBox();
    const image = await emoji(body, customEmoji.id).locator('img').boundingBox();
    assert.ok(glyph && image && image.x > glyph.x && Math.abs(image.y - glyph.y) < 6,
      'A workspace emoji should render on the same line as adjacent Unicode emoji');
    const emojiNodes = block => block.content.filter(node => node.type === 'emoji');
    const existing = emojiNodes((await read(author)).data.content[0]);
    assert.deepEqual(existing, [sampleEmoji('thumbs_up'), sampleEmoji(customEmoji.id), sampleEmoji('grey_question', 'legacy emoji text')]);
    const caretAt = page => page.evaluate(() => {
      const selection = document.getSelection();
      return { text: selection.anchorNode?.textContent, offset: selection.anchorOffset };
    });
    await body.locator('p').first().click();
    const clicked = await caretAt(actor.page);
    await actor.page.keyboard.press('Home');
    const home = await caretAt(actor.page);
    await stock.locator('p').first().click();
    const stockClicked = await caretAt(author.page);
    await author.page.keyboard.press('Home');
    report.emojiCaret = { fountain: { clicked, home }, stock: { clicked: stockClicked, home: await caretAt(author.page) } };
    assert.deepEqual(home, { text: 'Existing reactions: ', offset: 0 });
    assert.deepEqual(report.emojiCaret.stock.home, home);
    await actor.page.keyboard.insertText('Saved ');
    await expect(stock.locator('p').first()).toContainText('Saved Existing reactions:');

    report.stage = 'search and insert an Outline shortcode and a custom workspace emoji';
    const destination = body.locator('p').nth(1);
    const picker = fountain.getByRole('group', { name: 'Insert emoji' });
    const search = picker.getByRole('combobox', { name: 'Find an emoji' });
    const openPicker = () => fountain.getByRole('button', { name: 'Emoji', exact: true }).click();
    await destination.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await openPicker();
    await expect(search).toBeFocused();
    await search.fill('rocket');
    const rocket = picker.getByRole('option', { name: /^rocket$/i });
    await expect(rocket).toBeVisible();
    await search.press('ArrowDown');
    await expect(rocket).toHaveAttribute('aria-selected', 'true');
    await search.press('Enter');
    await expect(emoji(stock.locator('p').nth(1), 'rocket')).toHaveText('🚀');
    await actor.page.keyboard.insertText(' then ');
    await openPicker();
    await search.fill(customEmoji.name);
    const stamp = picker.getByRole('option', { name: customEmoji.name, exact: true });
    await expect(stamp).toBeVisible();
    await expect(stamp.locator('img')).toBeVisible();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-emoji-picker.png') });
    await stamp.click();
    await expect(picker).toBeHidden();
    await expectImage(destination, customEmoji.id);
    await expectImage(stock.locator('p').nth(1), customEmoji.id);
    await actor.page.keyboard.press('Backspace');
    await expect(emoji(stock.locator('p').nth(1), customEmoji.id)).toHaveCount(0);
    await expect(emoji(destination, 'rocket')).toHaveText('🚀');
    await actor.page.keyboard.press('Control+z');
    await expectImage(destination, customEmoji.id);
    await expectImage(stock.locator('p').nth(1), customEmoji.id);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(emoji(stock.locator('p').nth(1), customEmoji.id)).toHaveCount(0);
    await actor.page.keyboard.press('Control+z');
    await expectImage(destination, customEmoji.id);
    await expect(picker).toBeHidden();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-emoji.png') });

    report.stage = 'verify exact native emoji content and authenticated asset after persistence';
    const inserted = [sampleEmoji('rocket'), sampleEmoji(customEmoji.id)];
    await expect.poll(async () => emojiNodes((await read(author)).data.content[1]), { timeout: 30_000 }).toEqual(inserted);
    assert.deepEqual(emojiNodes((await read(author)).data.content[0]), existing);
    report.emoji = { builtInGlyphAndWorkspaceImage: true, authenticatedImageBytes: true, inlineLayoutAndHomeMatchStock: true,
      legacyTextPreserved: true, builtInInsertedByKeyboard: true, customInsertedByPointer: true,
      deletionUndoRedoObservedInStock: true, customId: customEmoji.id };
    await actor.context.close();
  } else if (mentionsWorkflow) {
    report.stage = 'open an existing native mention in both editors and confirm member access';
    expected = 'Other release notes.';
    const { sent } = await author.api('users.invite', { invites: [memberAccount].map(({ email, name, role }) =>
      ({ email, name, role })), suppressEmail: true });
    assert.equal(sent.length, 1);
    const actor = await signIn(memberAccount);
    await author.api('documents.add_user', { id: document.id, userId: actor.userId, permission: 'read_write' });
    const createTarget = (title, collectionId) => author.api('documents.create', {
      title, text: 'Reference for the release.', collectionId, publish: true,
    });
    const reference = await createTarget('Release recovery guide', collection.id);
    const privateCollection = await author.api('collections.create', { name: 'Private runbooks', permission: null });
    const privateDoc = await createTarget('Release recovery private', privateCollection.id);
    assert.equal((await actor.request('documents.info', { id: privateDoc.id })).status(), 403);
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]').first();
    const nativeUser = stock.locator('.mention[data-type=user]');
    const nativeDocument = stock.locator('.mention[data-type=document]');
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const userMentions = body.locator('[data-outline-mention-kind=user]');
    await expect(nativeUser).toHaveAttribute('data-id', author.userId);
    await expect(userMentions).toHaveText('@' + ownerAccount.name);
    const savedOriginal = (await read(author)).data.content[0].content.find(node => node.type === 'mention');
    assert.equal(savedOriginal.attrs.id, originalMention.attrs.id);
    await body.locator('p').first().click();
    await actor.page.keyboard.press('Home');
    await actor.page.keyboard.insertText('Today: ');
    await expect(stock.locator('p').first()).toContainText('Today: Owner');

    report.stage = 'insert a person by keyboard and a permission-scoped document by pointer';
    const escalation = body.locator('p').nth(1);
    const mentionButton = fountain.getByRole('button', { name: 'Mention', exact: true });
    const picker = fountain.getByRole('group', { name: 'Insert mention' });
    const search = picker.getByRole('combobox', { name: 'Find a mention' });
    await escalation.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await mentionButton.click();
    await expect(search).toBeFocused();
    await search.fill(ownerAccount.name);
    const person = picker.getByRole('option', { name: ownerAccount.name + ' Person' });
    await expect(person).toBeVisible();
    await search.press('ArrowDown');
    await expect(person).toHaveAttribute('aria-selected', 'true');
    await search.press('Enter');
    await expect(picker).toBeHidden();
    await expect(nativeUser).toHaveCount(2);

    await actor.page.keyboard.insertText('and ');
    await mentionButton.click();
    await search.fill('Release recovery');
    await expect(picker.getByRole('option')).toHaveText([reference.title + ' Document']);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-mention-picker.png') });
    await picker.getByRole('option').click();
    const documentLink = escalation.getByRole('link', { name: reference.title, exact: true });
    await expect(documentLink).toHaveAttribute('href', '/doc/' + reference.id);
    await expect(nativeDocument).toHaveAttribute('data-id', reference.id);
    await actor.page.keyboard.press('Control+z');
    await expect(nativeDocument).toHaveCount(0);
    await expect(nativeUser).toHaveCount(2);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(nativeDocument).toHaveAttribute('data-id', reference.id);

    report.stage = 'use the native-style inline mention shortcut without moving the document caret';
    const typedParagraph = body.locator('p').nth(2);
    const popup = picker.and(fountain.locator('[data-typed-mention]'));
    await typedParagraph.click();
    await actor.page.keyboard.press('Home');
    for (const _ of 'Names: ') await actor.page.keyboard.press('ArrowRight');
    await actor.page.keyboard.type('team@example.test ');
    await expect(picker).toBeHidden();
    await actor.page.keyboard.type('@');
    await expect(popup).toBeVisible();
    await actor.page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await actor.page.keyboard.type(' as a literal. ');
    await expect(picker).toBeHidden();
    await actor.page.keyboard.insertText('＠');
    await actor.page.keyboard.type(ownerAccount.name);
    const typedPerson = popup.getByRole('option', { name: ownerAccount.name + ' Person', exact: true });
    await expect(typedPerson).toHaveAttribute('aria-selected', 'true');
    await expect(body).toBeFocused();
    await expect(body).toHaveAttribute('aria-activedescendant', await typedPerson.getAttribute('id'));
    const stockTyped = stock.locator('p').nth(2);
    await stockTyped.click();
    await author.page.keyboard.press('Home');
    await author.page.keyboard.insertText('Owner note: ');
    await expect(typedParagraph).toContainText('Owner note: Names:');
    await expect(typedPerson).toBeVisible();
    await expect(body).toBeFocused();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-inline-mention.png') });
    await actor.page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect(typedParagraph.locator('[data-outline-mention-kind=user]')).toHaveText('@' + ownerAccount.name);
    await expect(nativeUser).toHaveCount(3);
    await expect(typedParagraph).toHaveText('Owner note: Names: team@example.test @ as a literal. @Release Editor a fallback remains.');
    await actor.page.keyboard.press('Control+z');
    await expect(nativeUser).toHaveCount(2);
    await expect(typedParagraph).toContainText('Owner note: Names: team@example.test @ as a literal. ＠Release Editora fallback remains.');
    await expect(picker).toBeHidden();
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(nativeUser).toHaveCount(3);
    await expect(picker).toBeHidden();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-mentions.png') });

    report.stage = 'verify native mention identity, author and targets after persistence';
    const mentions = block => block.content.filter(node => node.type === 'mention');
    await expect.poll(async () => mentions((await read(author)).data.content[2]).length, { timeout: 30_000 }).toBe(1);
    const { content } = (await read(author)).data;
    assert.deepEqual(mentions(content[0]), [savedOriginal]);
    const [personData, documentData] = mentions(content[1]).map(node => node.attrs);
    assert.equal(personData.type, 'user');
    assert.equal(personData.modelId, author.userId);
    assert.equal(documentData.type, 'document');
    assert.equal(documentData.modelId, reference.id);
    assert.equal(personData.actorId, actor.userId);
    assert.equal(documentData.actorId, actor.userId);
    const [typedData] = mentions(content[2]).map(node => node.attrs);
    assert.equal(typedData.type, 'user');
    assert.equal(typedData.modelId, author.userId);
    assert.equal(typedData.actorId, actor.userId);
    assert.equal(new Set([savedOriginal.attrs.id, personData.id, documentData.id, typedData.id]).size, 4);
    for (const mention of [personData, documentData, typedData]) assert.match(mention.id, /^[a-f0-9-]{36}$/i);
    report.mentions = { existingMentionPreserved: true, personInsertedByKeyboard: true, documentInsertedByPointer: true,
      privateDocumentExcluded: true, distinctNativeIdsAndAuthenticActor: true, undoRedoObservedInStock: true,
      inlineAsciiAndFullwidthTriggers: true, emailIgnoredAndEscapePreservedLiteral: true,
      inlineCaretAndSuffixPreservedDuringPeerEdit: true, inlineUndoRedoPreservedPeerEdit: true,
      documentTarget: reference.id, personTarget: author.userId };
    await actor.context.close();
  } else if (mathWorkflow) {
    report.stage = 'open and render native inline and display math imported by stock Outline';
    expected = 'Other release notes.';
    const sources = async () => {
      const { content } = (await read(author)).data;
      return {
        inline: content.flatMap(block => (block.content ?? []).filter(child => child.type === 'math_inline').map(child => child.content[0].text)),
        display: content.filter(block => block.type === 'math_block').map(block => block.content[0].text),
      };
    };
    const imported = await sources();
    assert.deepEqual(imported.inline, ['x^2']);
    assert.deepEqual(imported.display.map(source => source.trim()), [importedDisplay]);
    const actor = await signIn();
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]').first();
    const stockInline = stock.locator('math-inline');
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const inline = body.locator('[data-fountain-math="inline"]');
    const display = body.locator('[data-fountain-math="block"]');
    await expect(inline).toHaveAttribute('data-latex', imported.inline[0]);
    await expect(display).toHaveAttribute('data-latex', imported.display[0]);
    await expect(inline.locator('.katex-html')).toBeVisible();
    await expect(display.locator('.katex-html')).toBeVisible();

    report.stage = 'receive a stock edit while an author is editing source directly in Fountain';
    await inline.click();
    const inlineInput = inline.getByRole('textbox', { name: 'Edit math source' });
    await inlineInput.focus();
    await expect(inlineInput).toHaveValue('x^2');
    await stockInline.locator('.math-render').click();
    const stockSource = stockInline.locator('.math-src .ProseMirror');
    await expect(stockSource).toBeVisible();
    await stockSource.fill('x^2+y');
    await expect.poll(async () => (await sources()).inline, { timeout: 20_000 }).toEqual(['x^2+y']);
    await expect(inlineInput).toHaveValue('x^2+y');
    await expect(inlineInput).toBeFocused();
    await inlineInput.press('End');
    await actor.page.keyboard.type('+z');
    await expect.poll(async () => (await sources()).inline, { timeout: 20_000 }).toEqual(['x^2+y+z']);
    await body.locator('p').first().click({ position: { x: 2, y: 7 } });
    await actor.page.keyboard.press('Control+z');
    await expect(inline).toHaveAttribute('data-latex', 'x^2+y');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(inline).toHaveAttribute('data-latex', 'x^2+y+z');
    await expect.poll(async () => (await sources()).inline, { timeout: 20_000 }).toEqual(['x^2+y+z']);

    report.stage = 'show invalid display source verbatim, then correct it and wait for native persistence';
    await display.click();
    const displayInput = display.getByRole('textbox', { name: 'Edit math source' });
    const invalid = String.raw`\frac{`;
    const corrected = String.raw`\frac{3}{5}`;
    await displayInput.fill(invalid);
    await expect(display).toHaveAttribute('data-fountain-math-error', 'true');
    await expect(display.locator('[data-fountain-math-source]')).toHaveText(invalid);
    await displayInput.fill(corrected);
    await expect(display.locator('.katex-html')).toBeVisible();
    await expect.poll(sources, { timeout: 30_000 }).toEqual({ inline: ['x^2+y+z'], display: [corrected] });

    report.stage = 'create a second inline and display equation through the toolbar and verify their native types';
    const prose = body.locator('p').first();
    const equation = fountain.getByRole('button', { name: 'Equation', exact: true });
    const panel = fountain.getByRole('form', { name: 'Insert equation' });
    const source = panel.getByRole('textbox', { name: 'LaTeX source' });
    await prose.click();
    await actor.page.keyboard.press('End');
    await equation.click();
    await source.fill('a+b');
    await panel.getByRole('button', { name: 'Inline equation' }).click();
    await expect(inline).toHaveCount(2);
    await expect(inline.last()).toHaveAttribute('data-latex', 'a+b');
    await actor.page.keyboard.press('Delete');
    await expect(inline).toHaveCount(1);
    await actor.page.keyboard.press('Control+z');
    await expect(inline).toHaveCount(2);

    await prose.click({ position: { x: 2, y: 7 } });
    await equation.click();
    await source.fill(String.raw`\sqrt{2}`);
    await panel.getByRole('button', { name: 'Display equation' }).click();
    await expect(display).toHaveCount(2);
    await expect(display.first().locator('.katex-html')).toBeVisible();
    const final = { inline: ['x^2+y+z', 'a+b'], display: [String.raw`\sqrt{2}`, corrected] };
    await expect.poll(sources, { timeout: 30_000 }).toEqual(final);
    await body.getByText(expected, { exact: true }).click();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-math.png') });
    report.math = { stockMathRendered: true, editedInBlock: true, keptPeerEditInActiveField: true,
      localUndoRedoPreservedPeerSource: true, invalidSourceVisible: true, insertedInlineAndDisplay: true,
      deletedAndRestoredInline: true, exactSavedSource: final };
    await actor.context.close();
  } else if (togglesWorkflow) {
    report.stage = 'open native nested toggle blocks and verify local fold preferences';
    expected = 'Other release notes.';
    assert.deepEqual((await read(author)).data, toggleTemplate.data);
    const actor = await signIn();
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const buttons = (title, label) => body.getByRole('button', { name: label + ' ' + title, exact: true });
    const replica = body.getByText('Verify the replica.', { exact: true });
    await expect(body.getByRole('heading', { name: 'Recovery plan' })).toBeVisible();
    await expect(replica).toBeHidden();
    await buttons('Recovery plan', 'Expand').focus();
    await actor.page.keyboard.press('Space');
    await expect(buttons('Recovery plan', 'Collapse')).toBeFocused();
    await expect(body.getByText('Start with the latest backup.', { exact: true })).toBeVisible();
    await expect(replica).toBeHidden();
    await buttons('Restore checks', 'Expand').click();
    await expect(replica).toBeVisible();
    await buttons('Recovery plan', 'Collapse').click();
    await expect(replica).toBeHidden();
    await buttons('Recovery plan', 'Expand').click();
    await expect(replica).toBeVisible();
    const stockEditor = author.page.locator('.ProseMirror[contenteditable=true]');
    await expect(stockEditor.getByText('Verify the replica.', { exact: true })).toBeHidden();

    report.stage = 'fold a subtree by keyboard, fold all by pointer, then find text in a folded body';
    const otherBody = body.getByText('Notify the on-call engineer.', { exact: true });
    const recovery = body.getByRole('heading', { name: 'Recovery plan' });
    await replica.click();
    await buttons('Recovery plan', 'Collapse').press('Alt+Enter');
    await expect(replica).toBeHidden();
    await expect.poll(() => body.evaluate(() => document.getSelection()?.anchorNode?.parentElement?.closest('h2')?.textContent))
      .toBe('Recovery plan');
    await buttons('Recovery plan', 'Expand').press('Alt+Enter');
    await expect(replica).toBeVisible();
    await expect(otherBody).toBeHidden();
    await buttons('Launch protocol', 'Expand').click({ modifiers: ['Control'] });
    await expect(otherBody).toBeVisible();
    await buttons('Recovery plan', 'Collapse').click({ modifiers: ['Control'] });
    await expect(replica).toBeHidden();
    await expect(otherBody).toBeHidden();

    await fountain.getByRole('button', { name: 'Find and replace' }).click();
    const findPanel = fountain.getByRole('search', { name: 'Find and replace' });
    const findText = findPanel.getByRole('searchbox', { name: 'Find text' });
    await findText.fill('Recovery plan');
    await expect(recovery.locator('.fountain-outline-search-current')).toHaveText('Recovery plan');
    await expect(replica).toBeHidden();
    await findText.fill('Verify the replica.');
    await expect(replica).toBeVisible();
    await expect(otherBody).toBeHidden();
    await findPanel.getByRole('button', { name: 'Close' }).click();
    assert.deepEqual((await read(actor)).data, toggleTemplate.data);

    report.stage = 'reopen the same nested sections in stock with the browser fold choices';
    await actor.page.goto(stockUrl.href);
    const actorStock = actor.page.locator('.ProseMirror[contenteditable=true]');
    await expect(actorStock.getByText('Verify the replica.', { exact: true })).toBeVisible();
    await expect(actorStock.getByText('Notify the on-call engineer.', { exact: true })).toBeHidden();
    await actor.page.goto(candidateUrl.href);
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    await expect(replica).toBeVisible();

    report.stage = 'edit the nested body and verify stock and Fountain retain their existing IDs';
    await replica.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' Confirmed.');
    await expect(stockEditor.locator('p').filter({ hasText: 'Verify the replica.' })).toHaveText('Verify the replica. Confirmed.');
    const edited = structuredClone(toggleFixture);
    edited.content[2].content[1].content[0].text += ' Confirmed.';
    await expect.poll(async () => (await read(actor)).data.content[0], { timeout: 30_000 }).toEqual(edited);

    report.stage = 'wrap a paragraph, add a body, and persist a new ID with the stock editor closed';
    await author.page.goto(outline + '/');
    await body.getByText('Operations checklist.', { exact: true }).click();
    await fountain.getByRole('button', { name: 'Collapsible section' }).click();
    await expect(buttons('Operations checklist.', 'Collapse')).toBeVisible();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await actor.page.keyboard.insertText('Notify the release owner.');
    await expect(body.getByText('Notify the release owner.', { exact: true })).toBeVisible();
    const readNew = async () => (await read(actor)).data.content[1];
    await expect.poll(async () => (await readNew()).attrs?.id, { timeout: 30_000 }).toMatch(/^[0-9a-f-]{36}$/i);
    const newId = (await readNew()).attrs.id;
    assert.notEqual(newId, outerToggleId);
    assert.notEqual(newId, innerToggleId);
    const saved = { type: 'doc', content: [edited,
      toggle(newId, sampleParagraph('Operations checklist.'), sampleParagraph('Notify the release owner.')), siblingToggle, sampleParagraph(expected)] };
    await expect.poll(async () => (await read(actor)).data, { timeout: 30_000 }).toEqual(saved);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-toggles.png') });
    report.toggles = { nestedViewPreferences: true, keyboardAndPointer: true, stockReusedBrowserPreference: true,
      otherBrowserStayedFolded: true, foldingLeftSavedDocumentIdentical: true,
      liveNativeTextUpdate: true, preservedExistingIds: true, generatedIdWithoutStockEditor: true, continuedTypingInBody: true,
      bulkSubtreeAndDocument: true, caretMovedOutOfFold: true, searchRevealedOnlyMatchingBody: true };
    await actor.context.close();
  } else if (noticesWorkflow) {
    report.stage = 'open a native warning with bold text and a list in stock and Fountain';
    expected = 'Other release notes.';
    const noticeBlocks = async () => (await read(author)).data.content.filter(block => block.type === 'container_notice');
    const initial = await noticeBlocks();
    assert.equal(initial.length, 1);
    assert.equal(initial[0].attrs.style, 'warning');
    const actor = await signIn();
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const warning = body.locator('aside[data-outline-notice="warning"]');
    const stockWarning = stock.locator('.notice-block.warning');
    const noticeParagraph = warning.locator('p').first();
    await expect(noticeParagraph).toHaveText('Pause the deployment.');
    await expect(stockWarning.locator('li')).toHaveText('Verify the release tag.');
    await expect(warning.locator('li')).toHaveText('Verify the release tag.');

    report.stage = 'edit the warning text and update its native style with undo and redo';
    await noticeParagraph.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' Confirmed.');
    await expect.poll(() => stockParagraphText(stockWarning.locator('p').first())).toBe('Pause the deployment. Confirmed.');
    const style = fountain.getByRole('combobox', { name: 'Callout style' });
    await expect(style).toHaveValue('warning');
    await style.selectOption('tip');
    const stockTip = stock.locator('.notice-block.tip');
    await expect(stockTip).toBeVisible();
    await expect(body.locator('aside[data-outline-notice="tip"] strong')).toHaveText('Pause');
    await actor.page.keyboard.press('Control+z');
    await expect(stockWarning).toBeVisible();
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(stockTip).toBeVisible();

    report.stage = 'wrap a paragraph in an info callout, continue typing, then lift and undo the lift';
    const toggle = fountain.getByRole('button', { name: 'Callout', exact: true });
    await body.getByText('Escalation details.', { exact: true }).click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    const info = body.locator('aside[data-outline-notice="info"]');
    const stockInfo = stock.locator('.notice-block.info');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(info.locator('p')).toHaveText('Escalation details.');
    await expect(stockInfo.locator('p')).toHaveText('Escalation details.');
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await actor.page.keyboard.insertText('Notify the owner.');
    const newParagraphs = ['Escalation details.', 'Notify the owner.'];
    await expect(info.locator('p')).toHaveText(newParagraphs);
    await expect.poll(async () => Promise.all((await stockInfo.locator('p').all()).map(stockParagraphText))).toEqual(newParagraphs);
    await toggle.click();
    await expect(info).toHaveCount(0);
    await expect(stockInfo).toHaveCount(0);
    await expect.poll(async () => Promise.all((await stock.locator(':scope > p').all()).map(stockParagraphText)))
      .toEqual([...newParagraphs, expected]);
    await actor.page.keyboard.press('Control+z');
    await expect(info.locator('p')).toHaveText(newParagraphs);
    await expect.poll(async () => Promise.all((await stockInfo.locator('p').all()).map(stockParagraphText))).toEqual(newParagraphs);
    const first = structuredClone(initial[0]);
    first.attrs.style = 'tip';
    first.content[0].content.at(-1).text += ' Confirmed.';
    await expect.poll(noticeBlocks, { timeout: 30_000 }).toEqual([
      first, { type: 'container_notice', attrs: { style: 'info' }, content: newParagraphs.map(sampleParagraph) },
    ]);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-notices.png') });
    report.notices = { nativeWarningOpened: true, nestedListRetained: true, editedTextLive: true, styleUndoRedo: true,
      wrappedAndContinuedTyping: true, liftedAndUndidLift: true, exactSavedNoticeData: true };
    await actor.context.close();
  } else if (linksWorkflow) {
    report.stage = 'compose a link to formatted text while stock Outline edits elsewhere in the same paragraph';
    await author.page.goto(outline + '/');
    const guide = '/s/release-guide';
    const mail = 'mailto:release@example.test';
    expected = 'Contact release engineering';
    await author.api('documents.update', { id: document.id, text: 'Review the **handoff** notes.\n\nContact' });
    const { sent } = await author.api('users.invite', { invites: [{ email: memberAccount.email, name: memberAccount.name, role: memberAccount.role }], suppressEmail: true });
    assert.equal(sent.length, 1);
    const actor = await signIn(memberAccount);
    await author.api('documents.add_user', { id: document.id, userId: actor.userId, permission: 'read_write' });
    const stockUrl = new URL(document.url, outline);
    const candidateUrl = new URL(stockUrl);
    candidateUrl.searchParams.set('editor', 'fountain');
    await Promise.all([author.page.goto(stockUrl.href), actor.page.goto(candidateUrl.href)]);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const paragraph = body.locator('p').first();
    await expect(paragraph).toHaveText('Review the handoff notes.');
    const place = async prefix => {
      await paragraph.click();
      await actor.page.keyboard.press('Home');
      for (const _ of prefix) await actor.page.keyboard.press('ArrowRight');
    };
    await place('Review the ');
    for (const _ of 'handoff') await actor.page.keyboard.press('Shift+ArrowRight');
    await actor.page.keyboard.press('Control+k');
    const panel = fountain.getByRole('form', { name: 'Link details' });
    const url = panel.getByRole('textbox', { name: 'Link address' });
    await expect(url).toBeFocused();
    await stock.locator('p').first().click();
    await author.page.keyboard.press('Home');
    await author.page.keyboard.insertText('Latest: ');
    await expect(paragraph).toHaveText('Latest: Review the handoff notes.');
    await url.fill('javascript:alert(1)');
    await panel.getByRole('button', { name: 'Apply link' }).click();
    await expect(panel.getByText('Enter a valid link address.')).toBeVisible();
    await expect(paragraph.locator('a')).toHaveCount(0);
    await url.fill(guide);
    await panel.getByRole('button', { name: 'Apply link' }).click();
    const fountainLink = body.getByRole('link', { name: 'handoff', exact: true });
    const stockLink = stock.getByRole('link', { name: 'handoff', exact: true });
    await expect(fountainLink).toHaveAttribute('href', guide);
    await expect(stockLink).toHaveAttribute('href', guide);
    await expect(paragraph.locator('strong')).toHaveText('handoff');

    report.stage = 'edit and remove the native link from the caret, preserving text and bold';
    const openAtLink = async () => {
      await place('Latest: Review the hand');
      await actor.page.keyboard.press('Control+k');
    };
    await openAtLink();
    await expect(url).toHaveValue(guide);
    await url.fill(mail);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-links.png') });
    await url.press('Enter');
    await expect(stockLink).toHaveAttribute('href', mail);
    await actor.page.keyboard.press('Control+z');
    await expect(stockLink).toHaveAttribute('href', guide);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(stockLink).toHaveAttribute('href', mail);
    await openAtLink();
    await panel.getByRole('button', { name: 'Remove link' }).click();
    await expect(stockLink).toHaveCount(0);
    await expect(stock.locator('p').first().locator('strong')).toHaveText('handoff');

    report.stage = 'insert a native link with display text at the caret and verify the saved link';
    await body.locator('p').last().click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await fountain.getByRole('button', { name: 'Link', exact: true }).click();
    await url.fill(mail);
    await panel.getByRole('textbox', { name: 'Display text' }).fill('release engineering');
    await panel.getByRole('button', { name: 'Apply link' }).click();
    await expect(stock.getByRole('link', { name: 'release engineering' })).toHaveAttribute('href', mail);
    await expect.poll(() => hasEdit(actor), { timeout: 30_000 }).toBe(true);
    const bodyData = (await read(actor)).data;
    assert.deepEqual(bodyData.content.at(-1).content.at(-1).marks, [{ type: 'link', attrs: { href: mail, title: '' } }]);
    assert.equal(bodyData.content[0].content.map(node => node.text).join(''), 'Latest: Review the handoff notes.');

    report.stage = 'search for published documents as a member and omit private, archived and draft matches';
    const createTarget = (user, title, collectionId = collection.id, publish = true) =>
      user.api('documents.create', { title, text: 'Reference for the release.', collectionId, publish });
    const reference = await createTarget(author, 'Release bridge guide');
    const log = await createTarget(author, 'Operations recovery log');
    const draft = await createTarget(actor, 'Release bridge draft', collection.id, false);
    const archived = await createTarget(author, 'Release bridge archived');
    await author.api('documents.archive', { id: archived.id });
    const privateCollection = await author.api('collections.create', { name: 'Private references', permission: null });
    const privateDoc = await createTarget(author, 'Release bridge private', privateCollection.id);
    assert.equal((await actor.request('documents.info', { id: privateDoc.id })).status(), 403);
    assert.equal((await actor.request('documents.info', { id: draft.id })).status(), 200);

    const contact = stock.getByRole('link', { name: 'release engineering' });
    await body.locator('p').last().click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('ArrowLeft');
    await actor.page.keyboard.press('Control+k');
    const search = panel.getByRole('combobox', { name: 'Find an Outline document' });
    const options = panel.getByRole('option');
    await search.fill('Release bridge');
    await expect(options).toHaveText([reference.title]);
    await search.press('ArrowDown');
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    await actor.page.screenshot({ path: join(out, 'fountain-outline-document-picker.png') });
    await search.press('Enter');
    await expect(contact).toHaveAttribute('href', reference.path);
    await expect(panel).toBeHidden();

    report.stage = 'ignore a slower title search and insert the current result with its document title';
    await paragraph.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await actor.page.keyboard.press('Control+k');
    const endpoint = '**/api/documents.search_titles';
    const releaseOlder = Promise.withResolvers();
    const isOlder = request => request.url().endsWith('documents.search_titles')
      && request.postDataJSON().query === 'Release bridge';
    const holdOlder = async route => {
      if (!isOlder(route.request())) return route.fallback();
      const response = await route.fetch();
      await releaseOlder.promise;
      await route.fulfill({ response });
    };
    await actor.page.route(endpoint, holdOlder);
    try {
      const olderStarted = actor.page.waitForRequest(isOlder, { timeout: 5_000 });
      await search.fill('Release bridge');
      await olderStarted;
      await search.fill('Operations recovery');
      await expect(options).toHaveText([log.title]);
      const finishingOlder = actor.page.waitForResponse(response => isOlder(response.request()), { timeout: 5_000 });
      releaseOlder.resolve();
      await (await finishingOlder).finished();
      await search.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(options).toHaveText([log.title]);
      await options.first().click();
    } finally {
      releaseOlder.resolve();
      await actor.page.unroute(endpoint, holdOlder);
    }
    await expect(stock.getByRole('link', { name: log.title })).toHaveAttribute('href', log.path);
    await expect.poll(async () => (await read(actor)).data.content.map(block =>
      block.content.flatMap(node => (node.marks ?? []).filter(mark => mark.type === 'link').map(mark => mark.attrs.href)),
    ), { timeout: 30_000 }).toEqual([[log.path], [reference.path]]);
    report.links = { selectedTextKeptAfterPeerEdit: true, invalidAddressRejected: true, changedDestination: true,
      undoRedo: true, removedWithoutChangingBold: true, insertedAtCaret: true, persistedHref: reference.path,
      documentPicker: { nativeTitleSearch: true, omittedPrivateArchivedAndDrafts: true, staleResponseIgnored: true,
        keyboardUpdatedExistingLink: true, pointerInsertedTitleAndPath: true, insertedTitle: log.title, insertedHref: log.path } };
    await actor.context.close();
  } else if (checklistsWorkflow) {
    report.stage = 'toggle a native checkbox from Fountain and compare with stock Outline';
    expected = 'Task notes remain.';
    assert.deepEqual((await read(author)).data, checklistTemplate.data);
    const actor = await signIn();
    const url = new URL(document.url, outline);
    await author.page.goto(url.href);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const stockCheck = label => stock.getByRole('checkbox', { name: label, exact: true });
    await expect(stockCheck('Prepare release')).toHaveAttribute('aria-checked', 'true');
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const check = label => body.getByRole('checkbox', { name: label, exact: true });
    const prepare = check('Prepare release');
    await expect(prepare).toBeChecked();
    await prepare.click();
    await expect(prepare).not.toBeChecked();
    await expect(stockCheck('Prepare release')).toHaveAttribute('aria-checked', 'false');
    await body.getByText('Prepare release', { exact: true }).click();
    await actor.page.keyboard.press('Control+Enter');
    await expect(prepare).toBeChecked();
    await actor.page.keyboard.press('Control+z');
    await expect(stockCheck('Prepare release')).toHaveAttribute('aria-checked', 'false');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(stockCheck('Prepare release')).toHaveAttribute('aria-checked', 'true');

    report.stage = 'split, indent, and outdent a task while preserving existing checklist identities';
    await body.getByText('Prepare release', { exact: true }).click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await actor.page.keyboard.insertText('Publish release');
    await expect(check('Publish release')).not.toBeChecked();
    await expect(stockCheck('Publish release')).toHaveAttribute('aria-checked', 'false');
    // Close the stock document so it cannot supply IDs for newly created lists.
    await author.page.goto(outline + '/');
    await actor.page.keyboard.press('Tab');
    const nativeList = async () => (await read(actor)).data.content[0];
    await expect.poll(async () => (await nativeList()).content[0].content[1]?.attrs?.id, { timeout: 30_000 })
      .toMatch(/^[0-9a-f-]{36}$/i);
    const addedNested = (await nativeList()).content[0].content[1];
    assert.notEqual(addedNested.attrs.id, outerChecklistId);
    assert.notEqual(addedNested.attrs.id, nestedChecklistId);
    assert.deepEqual(addedNested.content, [task('Publish release', false)]);
    await actor.page.keyboard.press('Shift+Tab');
    const expectedList = checklist(outerChecklistId, task('Prepare release', true), task('Publish release', false),
      task('Verify package', false, checklist(nestedChecklistId, task('Check license', true))));
    await expect.poll(nativeList, { timeout: 30_000 }).toEqual(expectedList);
    await expect(check('Check license')).toBeChecked();

    report.stage = 'create a new checklist from the toolbar without stock ID repair';
    await body.getByText('Follow-on task', { exact: true }).click();
    await fountain.getByRole('button', { name: 'Task list', exact: true }).click();
    await expect(check('Follow-on task')).not.toBeChecked();
    await expect.poll(async () => (await read(actor)).data.content[1].attrs?.id, { timeout: 30_000 })
      .toMatch(/^[0-9a-f-]{36}$/i);
    const newList = (await read(actor)).data.content[1];
    assert.notEqual(newList.attrs.id, outerChecklistId);
    assert.notEqual(newList.attrs.id, addedNested.attrs.id);
    const completeChecklistDocument = { type: 'doc', content: [
      expectedList, checklist(newList.attrs.id, task('Follow-on task', false)), sampleParagraph(expected),
    ] };
    assert.deepEqual((await read(actor)).data, completeChecklistDocument);

    report.stage = 'filter completed tasks with the keyboard and carry the same preference between editors';
    const filter = body.getByRole('button', { name: 'Hide completed', exact: true });
    await expect(filter).toHaveCount(1);
    await filter.focus();
    await actor.page.keyboard.press('Space');
    const reveal = body.getByRole('button', { name: 'Show 2 completed', exact: true });
    await expect(reveal).toBeFocused();
    await expect(body.getByText('Prepare release', { exact: true })).toBeHidden();
    await expect(body.getByText('Check license', { exact: true })).toBeHidden();
    await expect(check('Verify package')).toBeVisible();
    await expect(check('Follow-on task')).toBeVisible();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-checklists.png') });
    const stockUrl = new URL(url);
    stockUrl.searchParams.delete('editor');
    await actor.page.goto(stockUrl.href);
    const stockInActor = actor.page.locator('.ProseMirror[contenteditable=true]');
    const stockReveal = stockInActor.getByRole('button', { name: 'Show 2 completed', exact: true });
    await expect(stockReveal).toBeVisible();
    await expect(stockInActor.getByText('Prepare release', { exact: true })).toBeHidden();
    await expect(stockInActor.getByText('Check license', { exact: true })).toBeHidden();
    await author.page.goto(stockUrl.href);
    await expect(stockCheck('Prepare release')).toBeVisible();
    await stockReveal.click();
    await expect(stockInActor.getByText('Prepare release', { exact: true })).toBeVisible();
    await actor.page.goto(url.href);
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    await expect(filter).toBeVisible();
    await expect(check('Prepare release')).toBeChecked();
    await expect(check('Check license')).toBeChecked();
    assert.deepEqual((await read(actor)).data, completeChecklistDocument);
    report.checklists = { existingIdsPreserved: true, pointerAndKeyboardToggle: true, stockSawChecksLive: true, checkUndoRedo: true,
      splitProducesUncheckedItem: true, indentAndOutdent: true, newIdsWithoutStockEditor: true,
      keyboardVisibilityToggle: true, visibilityPreferenceSharedWithStock: true, otherBrowserUnaffected: true,
      viewPreferenceLeavesSavedDocumentIdentical: true };
    await actor.context.close();
  } else if (videosWorkflow) {
    report.stage = 'upload a real WebM from the stock Outline Video command';
    const fixture = await readFile(new URL('../../tests/fixtures/directus-motion.webm', import.meta.url));
    const savedVideos = async actor => (await read(actor)).data.content.filter(node => node.type === 'video');
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    await stock.locator('p').last().click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.press('Enter');
    await author.page.keyboard.press('/');
    const videoCommand = author.page.getByText('Video', { exact: true });
    const [chooser] = await Promise.all([author.page.waitForEvent('filechooser'), videoCommand.click()]);
    await chooser.setFiles({ name: 'stock-motion.webm', mimeType: 'video/webm', buffer: fixture });
    await expect.poll(async () => (await savedVideos(author)).length, { timeout: 30_000 }).toBe(1);
    const [native] = await savedVideos(author);
    assert.ok(native.attrs.width > 0 && native.attrs.height > 0);
    assert.ok(native.attrs.src.includes('attachments.redirect'));

    report.stage = 'play the native video in Fountain and edit its caption and dimensions';
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const firstVideo = body.locator('video');
    await playVideo(firstVideo);
    const pausedAt = await firstVideo.evaluate(video => video.currentTime);
    await body.locator('figcaption').click();
    const details = fountain.getByRole('form', { name: 'Video details' });
    await expect(details).toBeVisible();
    const caption = details.getByRole('textbox', { name: 'Video caption' });
    const width = Math.max(320, native.attrs.width + 100);
    const resized = { ...native, attrs: { ...native.attrs, title: 'Stock progress clip', width,
      height: Math.round(native.attrs.height * width / native.attrs.width) } };
    await caption.fill(resized.attrs.title);
    await details.getByRole('spinbutton', { name: 'Width (px)', exact: true }).fill(String(width));
    await details.getByRole('button', { name: 'Apply video details' }).click();
    await expect.poll(() => savedVideos(actor), { timeout: 30_000 }).toEqual([resized]);
    await expect(stock.getByText('Stock progress clip', { exact: true })).toBeVisible();
    assert.equal(await firstVideo.evaluate(video => video.currentTime), pausedAt);
    await actor.page.keyboard.press('Control+z');
    await expect.poll(() => savedVideos(actor), { timeout: 30_000 }).toEqual([native]);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect.poll(() => savedVideos(actor), { timeout: 30_000 }).toEqual([resized]);

    report.stage = 'upload and play another video through the Fountain file picker';
    await body.getByText(expected, { exact: true }).click();
    await expect(fountain.getByRole('button', { name: 'Add video' })).toBeEnabled();
    await fountain.getByLabel('Video file', { exact: true }).setInputFiles({
      name: 'fountain-motion.webm', mimeType: 'video/webm', buffer: fixture,
    });
    const uploadedVideo = body.getByLabel('fountain-motion.webm', { exact: true });
    await playVideo(uploadedVideo);
    await expect.poll(async () => (await savedVideos(actor)).length, { timeout: 30_000 }).toBe(2);
    const saved = await savedVideos(actor);
    const uploaded = saved.find(node => node.attrs.title === 'fountain-motion.webm');
    assert.notEqual(uploaded.attrs.src, native.attrs.src);
    assert.equal(uploaded.attrs.width, native.attrs.width);
    assert.equal(uploaded.attrs.height, native.attrs.height);
    const downloaded = await actor.context.request.get(new URL(uploaded.attrs.src, outline).href);
    assert.equal(downloaded.status(), 200);
    assert.match(downloaded.headers()['content-type'], /video\/webm/);
    assert.deepEqual(await downloaded.body(), fixture);
    await expect(stock.locator('video[src]')).toHaveCount(2);
    await body.getByText(resized.attrs.title, { exact: true }).scrollIntoViewIfNeeded();
    await actor.page.screenshot({ path: join(out, 'fountain-outline-video.png') });
    report.videos = { stockUpload: true, stockVideoPlayedInFountain: true, captionAndSize: true,
      captionKeptPlaybackPosition: true, undoRedo: true, fountainVideoPlayed: true, exactHostedBytes: true, stockSawBoth: true };
    await actor.context.close();
  } else if (attachmentsWorkflow) {
    report.stage = 'attach an actual PDF through the stock Outline editor';
    const fixture = new URL('../../artifacts/manual-ui-review-1e86e5e0/fountain-a4-export.pdf', import.meta.url);
    const pdf = await readFile(fixture);
    const items = async view => (await read(view)).data.content.filter(node => node.type === 'attachment');
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    await stock.locator('p').last().click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.press('Enter');
    await author.page.keyboard.press('/');
    const pdfCommand = author.page.getByText('Embed PDF', { exact: true });
    await expect(pdfCommand).toBeVisible();
    const [chooser] = await Promise.all([author.page.waitForEvent('filechooser'), pdfCommand.click()]);
    await chooser.setFiles({ name: 'release-proof.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect.poll(async () => (await items(author)).length, { timeout: 30_000 }).toBe(1);
    const [native] = await items(author);
    assert.equal(native.attrs.title, 'release-proof.pdf');
    assert.equal(native.attrs.contentType, 'application/pdf');
    assert.equal(native.attrs.preview, true);
    assert.equal(native.attrs.size, pdf.length);

    report.stage = 'open the native PDF preview and follow the document’s embed setting';
    const actor = await signIn();
    const previewMessages = [];
    actor.page.on('console', message => {
      if (message.type() === 'error' && /frame|plugin|content security/i.test(message.text()))
        previewMessages.push(redact(message.text().replace(/https?:\/\/[^\s"']+/g, '[local URL]')));
    });
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const embed = body.locator('embed[type="application/pdf"]');
    await expect(embed).toHaveAttribute('title', 'release-proof.pdf preview');
    const servedPdf = await actor.context.request.get(new URL(native.attrs.href, outline).href);
    assert.equal(servedPdf.status(), 200);
    assert.match(servedPdf.headers()['content-type'], /application\/pdf/);
    assert.deepEqual(await servedPdf.body(), pdf);
    report.pdfPreviewHeaders = { disposition: servedPdf.headers()['content-disposition'] ?? null,
      frameOptions: servedPdf.headers()['x-frame-options'] ?? null };
    report.pdfPreviewMessages = previewMessages;
    const setEmbeds = async () => {
      await actor.page.getByRole('button', { name: 'Document options', exact: true }).click();
      await actor.page.getByText('Enable embeds', { exact: true }).click();
      await actor.page.keyboard.press('Escape');
    };
    await setEmbeds();
    await expect(embed).toHaveCount(0);
    await expect(body.getByRole('link', { name: 'Download release-proof.pdf' })).toBeVisible();
    await setEmbeds();
    await expect(embed).toHaveCount(1);
    assert.deepEqual(await items(actor), [native]);

    report.stage = 'upload, rename, download, and undo deletion of a file in Fountain';
    const payload = Buffer.from('Release handoff\n1. Verify the export.\n2. Record approval.\n');
    await body.getByText(expected, { exact: true }).click();
    await expect(fountain.getByRole('button', { name: 'Attach file', exact: true })).toBeEnabled();
    await fountain.getByLabel('Attachment file', { exact: true }).setInputFiles({
      name: 'release-checks.txt', mimeType: 'text/plain', buffer: payload,
    });
    const details = fountain.getByRole('form', { name: 'Attachment details' });
    await expect(details).toBeVisible();
    const name = details.getByRole('textbox', { name: 'Attachment name' });
    await expect(name).toHaveValue('release-checks.txt');
    await name.fill('Handoff checklist.txt');
    await details.getByRole('button', { name: 'Apply attachment details' }).click();
    const downloadLink = body.getByRole('link', { name: 'Download Handoff checklist.txt' });
    const [download] = await Promise.all([actor.page.waitForEvent('download'), downloadLink.click()]);
    assert.deepEqual(await readFile(await download.path()), payload);
    await expect.poll(async () => (await items(author)).map(item => item.attrs.title), { timeout: 30_000 }).toContain('Handoff checklist.txt');
    const uploaded = (await items(actor)).find(item => item.attrs.title === 'Handoff checklist.txt');
    assert.equal(uploaded.attrs.size, payload.length);
    assert.equal(uploaded.attrs.contentType, 'text/plain');
    assert.notEqual(uploaded.attrs.href, native.attrs.href);

    await body.getByText('Handoff checklist.txt', { exact: true }).click();
    await actor.page.keyboard.press('Backspace');
    await expect(downloadLink).toHaveCount(0);
    await actor.page.keyboard.press('Control+z');
    await expect(downloadLink).toBeVisible();
    await expect.poll(() => items(actor), { timeout: 30_000 }).toEqual([uploaded, native]);
    report.stage = 'visually verify that Chromium paints the PDF page in Fountain';
    await embed.scrollIntoViewIfNeeded();
    await pdfPainted(actor.page, embed);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-attachments.png') });
    report.attachments = { stockPdf: true, nativePreview: true, embedsSetting: true, fountainFileUpload: true,
      downloadedExactBytes: true, stockSawRenamedFile: true, deletionUndo: true, fountainPdfPainted: true };
    await actor.context.close();
  } else if (imagesWorkflow) {
    report.stage = 'upload a real PNG through the stock Outline editor';
    const fixture = new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url);
    const bytes = await readFile(fixture);
    const readImages = node => node.type === 'image' ? [node] : (node.content ?? []).flatMap(readImages);
    const nativeImages = async view => readImages((await read(view)).data);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    await author.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: outline });
    await stock.locator('p').last().click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.press('Enter');
    await author.page.evaluate(async encoded => {
      const pixels = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([pixels], { type: 'image/png' }) })]);
    }, bytes.toString('base64'));
    await author.page.keyboard.press('Control+v');
    await expect.poll(async () => (await nativeImages(author)).length, { timeout: 30_000 }).toBe(1);
    const [stockImage] = await nativeImages(author);
    assert.ok(stockImage.attrs.src.includes('attachments.redirect'));

    report.stage = 'change an existing image caption and layout in Fountain';
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const originalImage = body.locator('img');
    const details = fountain.getByRole('form', { name: 'Image details' });
    const caption = details.getByRole('textbox', { name: 'Caption', exact: true });
    await expect.poll(() => originalImage.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    await originalImage.click();
    await expect(details).toBeVisible();
    await caption.fill('Stock deployment diagram');
    await details.getByRole('combobox', { name: 'Image layout' }).selectOption('right-50');
    await details.getByRole('button', { name: 'Apply image details' }).click();
    const captioned = { ...stockImage, attrs: { ...stockImage.attrs, alt: 'Stock deployment diagram', layoutClass: 'right-50' } };
    await expect.poll(() => nativeImages(actor), { timeout: 30_000 }).toEqual([captioned]);
    await expect(stock.locator('img[src]').first()).toHaveAttribute('alt', captioned.attrs.alt);
    await actor.page.keyboard.press('Control+z');
    await expect.poll(() => nativeImages(actor), { timeout: 30_000 }).toEqual([stockImage]);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect.poll(() => nativeImages(actor), { timeout: 30_000 }).toEqual([captioned]);

    report.stage = 'upload a second PNG in Fountain through Outline storage';
    await body.getByText(expected, { exact: true }).click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await expect(fountain.getByRole('button', { name: 'Add image' })).toBeEnabled();
    await fountain.getByLabel('Image file', { exact: true }).setInputFiles({
      name: 'fountain-diagram.png', mimeType: 'image/png', buffer: bytes,
    });
    await expect(body.locator('img')).toHaveCount(2);
    await expect(details).toBeVisible();
    await caption.fill('Fountain upload');
    await details.getByRole('button', { name: 'Apply image details' }).click();
    const fountainAsset = body.getByRole('img', { name: 'Fountain upload', exact: true });
    await expect.poll(() => fountainAsset.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    await expect(stock.locator('img[src]')).toHaveCount(2);
    await expect.poll(async () => (await nativeImages(actor)).find(image => image.attrs.alt === 'Fountain upload')?.attrs.src,
      { timeout: 30_000 }).toContain('attachments.redirect');
    const saved = await nativeImages(actor);
    const uploaded = saved.find(image => image.attrs.alt === 'Fountain upload');
    assert.notEqual(uploaded.attrs.src, stockImage.attrs.src);
    const downloaded = await actor.context.request.get(new URL(uploaded.attrs.src, outline).href);
    assert.equal(downloaded.status(), 200);
    assert.deepEqual(await downloaded.body(), bytes);
    assert.deepEqual(saved.find(image => image.attrs.src === stockImage.attrs.src), captioned);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-images.png') });
    report.images = { nativeUpload: true, fountainUpload: true, hostedBytesUnchanged: true, existingImageMetadataPreserved: true,
      captionAndLayoutUndoRedo: true, stockSawBothImages: true };
    await actor.context.close();
  } else if (tables) {
    report.stage = 'open the native merged table in stock and Fountain';
    expected = 'Table notes remain.';
    assert.deepEqual((await read(author)).data, tableTemplate.data);
    const actor = await signIn();
    const url = new URL(document.url, outline);
    await author.page.goto(url.href);
    const stock = author.page.locator('.ProseMirror[contenteditable=true] table');
    await expect(stock.locator('tr')).toHaveCount(3);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const table = fountain.locator('.fountain-editor table');
    const launch = table.getByRole('cell', { name: /Launch/ });
    const header = table.getByRole('columnheader', { name: /Owners and checks/ });
    const pending = table.getByRole('cell', { name: /Pending/ });
    await expect(table).toHaveAttribute('data-outline-table-layout', 'full-width');
    await expect(header).toHaveAttribute('colspan', '2');
    await expect(launch).toHaveAttribute('rowspan', '2');
    await expect(launch).toHaveCSS('background-color', 'rgb(251, 207, 232)');
    await expect(pending).toHaveCSS('text-align', 'right');

    report.stage = 'edit a cell and resize one column without changing spans or styles';
    await pending.locator('p').click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' and checked');
    await expect.poll(() => stockParagraphText(stock.getByText('Pending and checked', { exact: true }))).toBe('Pending and checked');
    const resize = launch.getByRole('separator', { name: 'Resize table column' });
    await resize.focus();
    await resize.press('ArrowRight');
    await expect(launch).toHaveAttribute('data-colwidth', '165');
    await expect(table.getByRole('columnheader', { name: /Phase/ })).toHaveAttribute('data-colwidth', '165');
    await expect(launch).toHaveCSS('text-align', 'center');

    report.stage = 'append a row from the final cell and verify undo and redo';
    await table.getByRole('cell', { name: /Ready/ }).locator('p').click();
    await actor.page.keyboard.press('Tab');
    await expect(table.locator('tr')).toHaveCount(4);
    await expect(table.locator('tr').last().locator('td')).toHaveCount(3);
    await actor.page.keyboard.insertText('Follow-up');
    await expect(table.locator('tr').last().locator('td').first().locator('p')).toHaveText('Follow-up');
    await expect(stock.locator('tr')).toHaveCount(4);
    await actor.page.keyboard.press('Control+z');
    await expect(table.locator('tr').last().locator('td').first().locator('p')).toHaveText('');
    await actor.page.keyboard.press('Control+z');
    await expect(table.locator('tr')).toHaveCount(3);
    await expect(launch).toHaveAttribute('data-colwidth', '165');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(table.locator('tr')).toHaveCount(4);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(stock.locator('tr').last().locator('td').first().locator('p')).toContainText('Follow-up');
    const finalData = structuredClone(tableTemplate.data);
    const rows = finalData.content[1].content;
    rows[0].content[0].attrs.colwidth = [165];
    rows[1].content[0].attrs.colwidth = [165];
    rows[1].content[2].content = [sampleParagraph('Pending and checked')];
    rows.push(row(cell('td', 'Follow-up', [165]), cell('td', '', [200]), cell('td', '', [180])));
    await expect.poll(async () => (await read(actor)).data, { timeout: 30_000 }).toEqual(finalData);
    await actor.page.screenshot({ path: join(out, 'fountain-outline-table.png') });
    report.tables = { headersAndSpans: true, colorAndAlignment: true, liveStockCellEdit: true, keyboardResize: true,
      tabAppendsRow: true, rowAndTextUndoRedo: true, exactStructuredSave: true };

    report.stage = 'build a second table with author-selected dimensions';
    const body = fountain.locator('.fountain-editor');
    const allTables = body.locator('table');
    const originalTable = allTables.first();
    const added = allTables.nth(1);
    const panel = fountain.getByRole('region', { name: 'Table controls' });
    await body.getByText(expected, { exact: true }).click();
    await fountain.getByRole('button', { name: 'Table', exact: true }).click();
    await panel.getByRole('spinbutton', { name: 'Rows', exact: true }).fill('2');
    await panel.getByRole('spinbutton', { name: 'Columns', exact: true }).fill('3');
    await panel.getByRole('button', { name: 'Insert table', exact: true }).click();
    await expect(allTables).toHaveCount(2);
    await expect(added.locator('tr')).toHaveCount(2);
    await expect(added.getByRole('columnheader')).toHaveCount(3);
    const lastRow = added.locator('tr').last();
    const bodyCells = lastRow.locator('td');
    await expect(bodyCells).toHaveCount(3);
    await bodyCells.first().locator('p').click();
    await actor.page.keyboard.insertText('Draft');
    await bodyCells.nth(1).locator('p').click();
    await actor.page.keyboard.insertText('Review');
    await expect(bodyCells.nth(1).locator('p')).toHaveText('Review');

    report.stage = 'edit the new table from its contextual row and column controls';
    const command = name => panel.getByRole('button', { name, exact: true }).click();
    await command('Add row below');
    await expect(added.locator('tr')).toHaveCount(3);
    await command('Delete row');
    await expect(added.locator('tr')).toHaveCount(2);
    await bodyCells.last().locator('p').click();
    await command('Add column after');
    await expect(bodyCells).toHaveCount(4);
    await command('Delete column');
    await expect(bodyCells).toHaveCount(3);
    await added.locator('th p').first().click();
    await command('Toggle header row');
    await expect(added.locator('th')).toHaveCount(0);
    await command('Toggle header row');
    await expect(added.locator('th')).toHaveCount(3);

    report.stage = 'merge selected cells and split the result without dropping their text';
    await bodyCells.first().locator('p').click();
    await actor.page.keyboard.press('Alt+Shift+ArrowRight');
    await command('Merge selected cells');
    await expect(bodyCells).toHaveCount(2);
    await expect(bodyCells.first()).toHaveAttribute('colspan', '2');
    await expect(bodyCells.first().locator('p')).toHaveText(['Draft', 'Review']);
    await command('Split cell');
    await expect(bodyCells).toHaveCount(3);
    await expect(bodyCells.first().locator('p')).toHaveText(['Draft', 'Review']);
    const savedNew = structuredClone(cell('td', 'Draft', null));
    savedNew.content.push(sampleParagraph('Review'));
    const newTable = { type: 'table', attrs: { layout: null }, content: [
      row(cell('th', '', null), cell('th', '', null), cell('th', '', null)),
      row(savedNew, cell('td', '', null), cell('td', '', null)),
    ] };
    const trailingParagraph = { type: 'paragraph' };
    await expect.poll(async () => (await read(actor)).data, { timeout: 30_000 }).toEqual({
      ...finalData, content: [...finalData.content, newTable, trailingParagraph],
    });
    await actor.page.screenshot({ path: join(out, 'fountain-outline-table-controls.png') });

    report.stage = 'delete only the new table, undo it, then redo it';
    await command('Delete table');
    await expect(allTables).toHaveCount(1);
    await expect(originalTable.locator('tr')).toHaveCount(4);
    await actor.page.keyboard.press('Control+z');
    await expect(allTables).toHaveCount(2);
    await expect(bodyCells.first().locator('p')).toHaveText(['Draft', 'Review']);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(allTables).toHaveCount(1);
    await expect.poll(async () => (await read(actor)).data, { timeout: 30_000 }).toEqual({
      ...finalData, content: [...finalData.content, trailingParagraph],
    });
    report.tableAuthoring = { customDimensions: [2, 3], addAndDeleteRow: true, addAndDeleteColumn: true,
      toggleHeaderRow: true, mergeAndSplit: true, preservedMergedText: true, deleteUndoRedo: true, originalTableUnchanged: true, savedNewTable: newTable };
    await actor.context.close();
  } else if (codeFences) {
    report.stage = 'verify stock persistence of code metadata using the same template';
    const newCode = 'console.log(status);';
    const finalFirst = codeText + '\n  report(status);';
    expected = 'Keep this paragraph.';
    assert.deepEqual((await read(author)).data, codeTemplate.data);
    const control = await author.api('documents.create', { collectionId: collection.id, title: 'Stock code control', templateId: codeTemplate.id, publish: true });
    const readControl = async () => (await author.api('documents.info', { id: control.id })).document.data;
    assert.deepEqual(await readControl(), codeTemplate.data);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const controlNote = expected + ' Stock note.';
    await author.page.goto(new URL(control.url, outline).href);
    await stock.getByText(expected, { exact: true }).click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(' Stock note.');
    await expect.poll(async () => (await readControl()).content.at(-1), { timeout: 30_000 }).toEqual(sampleParagraph(controlNote));
    const [stockIntro, stockCode, stockLegacy] = (await readControl()).content;
    assert.deepEqual(stockIntro, sampleParagraph('Deployment script'));
    assert.deepEqual(stockCode, sampleFence(codeText, 'javascript', true));
    assert.ok([null, 'javascript'].includes(stockLegacy.attrs.language));
    assert.deepEqual(stockLegacy, sampleFence(legacyCode, stockLegacy.attrs.language, false));
    report.codeLanguageBaseline = { original: null, afterStockSave: stockLegacy.attrs.language };

    report.stage = 'open existing Outline code with language and wrap settings';
    const actor = await signIn();
    const url = new URL(document.url, outline);
    await author.page.goto(url.href);
    await expect(stock.locator('pre code').first()).toContainText(codeText);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const blocks = body.locator('pre');
    const first = blocks.first();
    const codeControls = fountain.getByRole('group', { name: 'Code block', exact: true });
    await expect(first).toHaveAttribute('data-outline-code-wrap', 'true');
    await expect(blocks.nth(1).locator('code')).toHaveJSProperty('textContent', legacyCode);
    await expect(first.locator('.fjs-token--keyword')).toHaveText('const');
    await first.locator('.fjs-token--keyword').click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await actor.page.keyboard.insertText('  report(status);');
    await expect(first.locator('code')).toHaveJSProperty('textContent', finalFirst);
    await expect(stock.locator('pre code').first()).toContainText('report(status);');

    report.stage = 'edit language and wrap in Fountain and verify native metadata and undo';
    const language = codeControls.getByRole('textbox', { name: 'Code language' });
    await expect(language).toHaveValue('javascript');
    await language.fill('');
    await language.press('Enter');
    await expect(first).toHaveAttribute('data-language', 'text');
    await expect.poll(async () => (await read(actor)).data.content[1].attrs.language, { timeout: 30_000 }).toBe('text');
    await language.fill('typescript');
    await language.press('Enter');
    await expect(first).toHaveAttribute('data-language', 'typescript');
    const wrap = codeControls.getByRole('button', { name: 'Wrap code' });
    await wrap.click();
    await expect(wrap).toHaveAttribute('aria-pressed', 'false');
    await actor.page.keyboard.press('Control+z');
    await expect(wrap).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toHaveAttribute('data-language', 'typescript');
    await expect(first.locator('code')).toHaveJSProperty('textContent', finalFirst);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(wrap).toHaveAttribute('aria-pressed', 'false');

    report.stage = 'insert a code block and leave it with a second Enter';
    await body.getByText('Keep this paragraph.', { exact: true }).click();
    await fountain.getByRole('button', { name: 'Insert code block' }).click();
    await expect(blocks).toHaveCount(3);
    await actor.page.keyboard.insertText(newCode);
    await actor.page.keyboard.press('Enter');
    await actor.page.keyboard.press('Enter');
    expected = 'Code sample complete.';
    await actor.page.keyboard.insertText(expected);
    await expect(blocks.last().locator('code')).toHaveJSProperty('textContent', newCode + '\n');
    await expect(body.locator('p').last()).toHaveText(expected);
    await expect(stock.locator('pre code').last()).toContainText(newCode);
    const finalData = { type: 'doc', content: [
      sampleParagraph('Deployment script'), sampleFence(finalFirst, 'typescript', false),
      stockLegacy, sampleParagraph('Keep this paragraph.'),
      sampleFence(newCode + '\n', 'javascript', false), sampleParagraph(expected),
    ] };
    await expect.poll(async () => (await read(actor)).data, { timeout: 30_000 }).toEqual(finalData);
    await first.locator('.fjs-token--keyword').click();
    await actor.page.screenshot({ path: join(out, 'fountain-code-blocks.png') });
    report.codeFences = { openedLegacyFixture: true, matchedStockLegacyLanguage: true, highlighted: true, preservedWhitespace: true, liveStockText: true,
      languageAndWrapPersisted: true, explicitPlainTextPersisted: true, metadataUndoRedo: true, insertedAndExited: true };
    await actor.context.close();
  } else if (findAndReplace) {
    report.stage = 'open the same document in Fountain and in a stock collaborator session';
    const { sent } = await author.api('users.invite', { invites: [{ email: memberAccount.email, name: memberAccount.name, role: memberAccount.role }], suppressEmail: true });
    assert.equal(sent.length, 1);
    const original = ['İpek marked pending and pending now.', 'The pending approval is here.'];
    expected = original[1];
    await author.api('documents.update', { id: document.id, text: '## Checks\n\nİpek marked **pending** and pending now.\n\nThe *pending* approval is here.' });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    const peer = await signIn(memberAccount);
    const url = new URL(document.url, outline);
    await peer.page.goto(url.href);
    const stock = peer.page.locator('.ProseMirror[contenteditable=true]');
    const stockParagraphs = async () => Promise.all((await stock.locator('p').all()).map(stockParagraphText));
    const stockMark = tag => stockParagraphText(stock.locator(tag));
    await expect.poll(stockParagraphs, { timeout: 20_000 }).toEqual(original);
    url.searchParams.set('editor', 'fountain');
    await author.page.goto(url.href);
    const fountain = author.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.locator('.fountain-editor');
    const panel = fountain.getByRole('search', { name: 'Find and replace' });

    report.stage = 'find three matches, navigate and replace one formatted match';
    await body.locator('p').first().click();
    await author.page.keyboard.press('Control+f');
    const find = panel.getByRole('searchbox', { name: 'Find text' });
    await expect(find).toBeFocused();
    await find.fill('PENDING');
    await expect(panel.locator('output')).toHaveText('1 of 3 matches');
    await panel.getByRole('checkbox', { name: 'Match case' }).check();
    await expect(panel.locator('output')).toHaveText('No matches');
    await panel.getByRole('checkbox', { name: 'Match case' }).uncheck();
    await panel.getByRole('button', { name: 'Previous match' }).click();
    await expect(panel.locator('output')).toHaveText('3 of 3 matches');
    await panel.getByRole('button', { name: 'Next match' }).click();
    await expect(panel.locator('output')).toHaveText('1 of 3 matches');
    await expect(body.locator('.fountain-outline-search-current')).toHaveText('pending');
    await panel.getByRole('textbox', { name: 'Replace with' }).fill('ready');
    await author.page.screenshot({ path: join(out, 'fountain-find-and-replace.png') });
    await panel.getByRole('button', { name: 'Replace', exact: true }).click();
    await expect(body.locator('strong')).toHaveText('ready');
    await expect.poll(() => stockMark('strong')).toBe('ready');
    await expect(panel.locator('output')).toHaveText('1 of 2 matches');

    report.stage = 'replace both remaining matches and undo the batch while retaining a peer edit';
    await panel.getByRole('button', { name: 'Replace all', exact: true }).click();
    await expect(panel.locator('output')).toHaveText('No matches');
    await expect.poll(stockParagraphs).toEqual(['İpek marked ready and ready now.', 'The ready approval is here.']);
    await expect.poll(() => stockMark('em')).toBe('ready');
    await stock.locator('p').last().click();
    await peer.page.keyboard.press('End');
    await peer.page.keyboard.insertText(' Peer note.');
    expected = 'The ready approval is here. Peer note.';
    await expect(body.locator('p').last()).toHaveText(expected);
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(body).toBeFocused();
    await author.page.keyboard.press('Control+z');
    await expect.poll(stockParagraphs).toEqual(['İpek marked ready and pending now.', 'The pending approval is here. Peer note.']);
    await expect.poll(() => stockMark('strong')).toBe('ready');
    await author.page.keyboard.press('Control+Shift+z');
    await expect.poll(stockParagraphs).toEqual(['İpek marked ready and ready now.', expected]);
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    report.findAndReplace = { keyboardOpened: true, matchCase: true, navigationWraps: true, singleReplace: true,
      replaceAll: true, stockPeerSawEdits: true, oneStepUndo: true, preservedMarksAndPeerText: true, redo: true };
    await peer.context.close();
  } else if (searchNavigation) {
    report.stage = 'index a formatted search phrase after a Unicode prefix';
    const phrase = 'release owner';
    expected = 'İpek asked the release owner to confirm the handoff.';
    const notes = Array.from({ length: 18 }, (_, index) => `Context note ${index + 1}. Keep the handoff record current.`);
    await author.api('documents.update', { id: document.id,
      text: ['## Checks', ...notes, 'İpek asked the **release** owner to confirm the handoff.'].join('\n\n') });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    await expect.poll(async () => (await author.api('documents.search', { query: phrase })).some(result => result.document.id === document.id),
      { timeout: 30_000 }).toBe(true);
    const original = (await read(author)).data;
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);

    report.stage = 'search through Outline’s sidebar and open the real search result';
    await actor.page.getByRole('link', { name: 'Search', exact: true }).click();
    await expect.poll(() => new URL(actor.page.url()).pathname).toBe('/search');
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');
    const query = actor.page.getByRole('searchbox');
    await query.fill(phrase);
    await query.press('Enter');
    const result = actor.page.locator('[aria-label="Search Results"]').getByRole('link', { name: /Release handoff/ });
    const href = await result.getAttribute('href');
    report.searchRoute = { results: actor.page.url(), href };
    assert.equal(new URL(href, outline).searchParams.get('editor'), 'fountain');
    await result.hover();
    await expect(result.getByRole('button', { name: 'Document options' })).toBeVisible();
    await result.getByText('Release handoff', { exact: true }).click();
    try { await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId, { timeout: 15_000 }); }
    catch (error) {
      report.searchRoute.afterClick = actor.page.url();
      await actor.page.screenshot({ path: join(out, 'fountain-search-diagnostic.png') });
      throw error;
    }
    assert.equal(new URL(actor.page.url()).searchParams.get('q'), phrase);
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');

    report.stage = 'verify the visible match and clear it with Outline’s search highlight control';
    const marks = fountain.locator('.fountain-outline-search-match');
    await expect.poll(async () => (await marks.allTextContents()).join('')).toBe(phrase);
    await expect(marks.first()).toBeInViewport();
    await expect(fountain.locator('.fountain-editor strong')).toHaveText('release');
    const clear = actor.page.getByRole('button', { name: 'Clear search highlight' });
    await expect(clear).toBeVisible();
    await actor.page.screenshot({ path: join(out, 'fountain-search-highlight.png') });
    await clear.click();
    await expect(marks).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    assert.equal(new URL(actor.page.url()).searchParams.get('q'), null);
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');
    assert.deepEqual((await read(author)).data, original);
    report.searchNavigation = { phrase, realSearchResult: true, retainedEditor: true, matchedAcrossFormatting: true, matchedAfterUnicodePrefix: true,
      scrolledIntoView: true, nativeClear: true, savedDocumentUnchanged: true };
    await actor.context.close();
  } else if (templateInsertion) {
    report.stage = 'create scoped and workspace templates and open a blank draft';
    const text = (value, bold = false) => ({ type: 'text', text: value, ...(bold && { marks: [{ type: 'strong' }] }) });
    const p = (...content) => ({ type: 'paragraph', content });
    const h = (level, value) => ({ type: 'heading', attrs: { level }, content: [text(value)] });
    const lead = 'Before the handoff. ', tail = 'After the handoff.';
    const field = (value, bold = false) => ({ type: 'text', text: value,
      marks: [...(bold ? [{ type: 'strong' }] : []), { type: 'placeholder' }] });
    const fieldRow = p(text('Owner: '), field('Choose owner', true), text('. Due: '), field('Add date'), text('.'));
    const mainData = { type: 'doc', content: [h(2, 'Deployment handoff'),
      p(text('Prepared by '), text('{author}', true), text('.')), fieldRow, p(text(lead + tail))] };
    const indented = { ...sampleFence('  archive --verify\n  check --ready', 'text', false), type: 'code_block' };
    const appendixData = { type: 'doc', content: [h(3, 'Verification appendix'), indented, p(text('Confirm the schedule.'))] };
    const otherCollection = await author.api('collections.create', { name: 'Operations handoffs', permission: 'read_write' });
    const main = await author.api('templates.create', { title: 'Deployment handoff for {author}', data: mainData, collectionId: collection.id, publish: true });
    const appendix = await author.api('templates.create', { title: 'Verification appendix', data: appendixData, publish: true });
    const other = await author.api('templates.create', { title: 'Another collection handoff', data: mainData, collectionId: otherCollection.id, publish: true });
    const unpublished = await author.api('templates.create', { title: 'Unpublished handoff', data: mainData, collectionId: collection.id, publish: false });
    assert.equal(main.collectionId, collection.id);
    assert.equal(appendix.collectionId, null);
    assert.equal(other.collectionId, otherCollection.id);
    // Outline briefly caches the account’s visible collection IDs.
    const templateIds = new Set([main.id, appendix.id, other.id, unpublished.id]);
    await expect.poll(async () => (await author.api('templates.list'))
      .filter(item => templateIds.has(item.id))
      .map(item => [item.id, Boolean(item.publishedAt)]).sort(), { timeout: 15_000 })
      .toEqual([[main.id, true], [appendix.id, true], [other.id, true], [unpublished.id, false]].sort());
    const actor = await signIn();
    const templateSaves = [];
    report.templateSaves = templateSaves;
    actor.page.on('request', request => {
      if (new URL(request.url()).pathname !== '/api/documents.update') return;
      const data = request.postDataJSON();
      if (data.id === document.id) templateSaves.push({ title: data.title, templateId: data.templateId ?? null });
    });
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const root = fountain.locator('.fountain-editor');
    const title = actor.page.getByRole('textbox', { name: 'Document title' });
    const selectTemplate = async (name, checkScope = false) => {
      try {
        await openTemplateMenu(actor.page);
        if (checkScope) {
          await checkTemplateScope(actor.page, name);
          await actor.page.screenshot({ path: join(out, 'fountain-template-menu.png') });
        }
        await templateMenuItem(actor.page, name).press('Enter', { timeout: 5000 });
      } catch (error) {
        report.templateDiagnostic = await actor.page.locator('body').innerText({ timeout: 2000 }).catch(() => '');
        await actor.page.screenshot({ path: join(out, 'fountain-template-diagnostic.png') });
        throw error;
      }
    };
    const titleText = 'Deployment handoff for ' + ownerAccount.name;
    const prepared = 'Prepared by ' + ownerAccount.name + '.';
    await expect(title).toHaveText('');
    await expect(root.locator('p')).toHaveText('');
    report.stage = 'apply the native template picker to a blank Fountain draft';
    await selectTemplate(titleText, true);
    await expect(title).toHaveText(titleText);
    await expect(root.locator('h2')).toHaveText('Deployment handoff');
    const unfilled = 'Owner: Choose owner. Due: Add date.';
    const filled = 'Owner: Sasha. Due: Monday.';
    await expect(root.locator('p')).toHaveText([prepared, unfilled, lead + tail]);
    await expect(root.locator('p').first().locator('strong')).toHaveText(ownerAccount.name);
    await expect.poll(async () => {
      const persisted = await read(actor);
      return { title: persisted.title, templateId: persisted.templateId };
    }, { timeout: 15_000 }).toEqual({ title: titleText, templateId: main.id });
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');

    report.stage = 'fill two native template prompts by typing and pasting';
    const fields = root.locator('[data-outline-placeholder]');
    await expect(fields).toHaveText(['Choose owner', 'Add date']);
    await fields.first().click();
    assert.equal(await actor.page.evaluate(() => document.getSelection()?.toString()), 'Choose owner');
    await actor.page.keyboard.insertText('Sasha');
    await expect(root.locator('p').nth(1)).toContainText('Owner: Sasha.');
    await expect(root.locator('p').nth(1).locator('strong')).toHaveText('Sasha');
    await expect(fields).toHaveText('Add date');
    await fields.first().click();
    await actor.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: outline });
    await actor.page.evaluate(() => navigator.clipboard.writeText('Monday'));
    await actor.page.keyboard.press('Control+v');
    await expect(root.locator('p').nth(1)).toHaveText(filled);
    await expect(fields).toHaveCount(0);
    await actor.page.keyboard.press('Control+z');
    await expect(fields).toHaveText('Add date');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(root.locator('p').nth(1)).toHaveText(filled);
    await expect(fields).toHaveCount(0);

    report.stage = 'insert a second template at the caret without replacing the title or surrounding text';
    await root.locator('p').last().click();
    await actor.page.keyboard.press('Home');
    for (const _ of lead) await actor.page.keyboard.press('ArrowRight');
    await selectTemplate('Verification appendix');
    await expect(title).toHaveText(titleText);
    await expect(root.locator('h3')).toHaveText('Verification appendix');
    expected = 'Confirm the schedule.';
    await expect(root.locator('p')).toHaveText([prepared, filled, lead.trimEnd(), expected, tail]);
    await actor.page.keyboard.press('Control+z');
    await expect(root.locator('p')).toHaveText([prepared, filled, lead + tail]);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(root.locator('p')).toHaveText([prepared, filled, lead.trimEnd(), expected, tail]);
    report.stage = 'edit the imported indented code and keep its native type';
    const code = root.locator('pre code');
    await expect(code).toHaveJSProperty('textContent', indented.content[0].text);
    await code.click({ position: { x: 5, y: 8 } });
    await actor.page.keyboard.press('Home');
    await actor.page.keyboard.insertText('  # reviewed\n');
    const updatedCode = '  # reviewed\n' + indented.content[0].text;
    await expect(code).toHaveJSProperty('textContent', updatedCode);
    const finalData = { type: 'doc', content: [mainData.content[0], p(text('Prepared by '), text(ownerAccount.name, true), text('.')),
      p(text('Owner: '), text('Sasha', true), text('. Due: Monday.')),
      p(text(lead)), appendixData.content[0], { ...indented, content: [text(updatedCode)] }, appendixData.content[2], p(text(tail))] };
    await expect.poll(async () => {
      const saved = await read(actor);
      return { data: saved.data, title: saved.title, templateId: saved.templateId };
    }, { timeout: 30_000 }).toEqual({ data: finalData, title: titleText, templateId: appendix.id });
    assert.deepEqual((await actor.api('templates.info', { id: main.id })).data, mainData);
    await actor.page.screenshot({ path: join(out, 'fountain-template-insertion.png') });
    report.templates = { title: titleText, templateId: appendix.id, scopedTemplateId: main.id, filledDraft: true, expandedAuthor: true,
      fountainMenu: { collectionAndWorkspace: true, excludedOtherCollectionAndUnpublished: true },
      insertedAtCaret: true, undoRedo: true, templateSourceUnchanged: true, promptsTypedAndPasted: true,
      promptUndoRedo: true, indentedCodeEditedWithoutChangingNativeType: true };
    await actor.context.close();
  } else if (restoreRevision) {
    report.stage = 'open the historical revision and use Outline’s native restore command';
    const actor = await signIn();
    const url = new URL(document.url, outline);
    const history = new URL(url);
    history.pathname += '/history/' + originalRevision.id;
    history.searchParams.set('editor', 'fountain');
    await actor.page.goto(history.href);
    await expect(actor.page.locator('.ProseMirror strong').filter({ hasText: 'Ready for review.' })).toBeVisible();
    await expect(actor.page.locator('[data-fountain-outline-build]')).toHaveCount(0);
    const restore = actor.page.getByText('Restore', { exact: true });
    await expect(restore).toBeVisible();
    await restore.click();
    await expect.poll(() => new URL(actor.page.url()).pathname).toBe(url.pathname);
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    try { await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId, { timeout: 15_000 }); }
    catch (error) {
      report.restoreDiagnostic = await actor.page.locator('main').innerText({ timeout: 2000 }).catch(() => '');
      await actor.page.screenshot({ path: join(out, 'fountain-restore-diagnostic.png') });
      throw error;
    }
    const paragraph = fountain.locator('.fountain-editor p');
    const previous = expected;
    expected = 'Ready for review.';
    await expect(paragraph).toHaveText(expected);
    await expect(paragraph.locator('strong')).toHaveText(expected);
    await expect.poll(async () => (await read(author)).data, { timeout: 30_000 }).toEqual(originalRevision.data);
    await expect(author.page.locator('.ProseMirror p')).toHaveText(expected, { timeout: 20_000 });

    report.stage = 'undo and redo the restore while keeping the history entry intact';
    await paragraph.click();
    await actor.page.keyboard.press('Control+z');
    await expect(paragraph).toHaveText(previous);
    await expect(author.page.locator('.ProseMirror p')).toHaveText(previous, { timeout: 20_000 });
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(paragraph).toHaveText(expected);
    await expect.poll(async () => (await read(author)).data, { timeout: 30_000 }).toEqual(originalRevision.data);
    assert.deepEqual(revisionRecord(await actor.api('revisions.info', { id: originalRevision.id })), revisionRecord(originalRevision));
    await actor.page.screenshot({ path: join(out, 'fountain-restored-revision.png') });
    report.restoreRevision = { revisionId: originalRevision.id, restoredNativeRevision: true, undoRedo: true,
      restoredFormatting: true, historyEntryUnchanged: true, retainedEditorAfterRestore: true };
    await actor.context.close();
  } else if (draftPublication) {
    report.stage = 'open the unpublished Outline draft in Fountain';
    assert.ok(!(await read(author)).publishedAt);
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const title = actor.page.getByRole('textbox', { name: 'Document title' });
    const body = fountain.locator('.fountain-editor');
    const paragraph = body.locator('p').last();
    await expect(body).toHaveAttribute('contenteditable', 'true');
    const originalBody = expected;
    await expect(paragraph).toHaveText(originalBody);
    const renamed = 'Reviewed release handoff';

    report.stage = 'edit the host title, use Tab to reach Fountain, and autosave the title';
    await title.fill(renamed);
    await title.press('Tab');
    await expect(body).toBeFocused();
    await expect.poll(async () => (await read(actor)).title, { timeout: 20_000 }).toBe(renamed);
    await expect.poll(() => new URL(actor.page.url()).pathname.toLowerCase()).toContain('reviewed-release-handoff');
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');
    assert.ok(!(await read(actor)).publishedAt);

    report.stage = 'edit and undo the collaborative body without undoing the title';
    await paragraph.click();
    await actor.page.keyboard.press('End');
    const addition = ' Approved for the team.';
    await actor.page.keyboard.insertText(addition);
    expected = originalBody + addition;
    await expect(paragraph).toHaveText(expected);
    await actor.page.keyboard.press('Control+z');
    await expect(paragraph).toHaveText(originalBody);
    await expect(title).toHaveText(renamed);
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(paragraph).toHaveText(expected);

    report.stage = 'publish through the real Outline command and keep the installed editor on the same document';
    const publish = actor.page.getByRole('button', { name: 'Publish', exact: true });
    await publish.click();
    await expect.poll(async () => {
      const saved = await read(actor);
      return { published: Boolean(saved.publishedAt), title: saved.title, text: saved.data.content.at(-1).content.map(node => node.text).join('') };
    }, { timeout: 30_000 }).toEqual({ published: true, title: renamed, text: expected });
    await expect(publish).toHaveCount(0);
    assert.equal(new URL(actor.page.url()).searchParams.get('editor'), 'fountain');
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    await expect(paragraph).toHaveText(expected);
    await actor.page.screenshot({ path: join(out, 'fountain-published-draft.png') });
    report.draftPublication = { title: renamed, titleAutosaved: true, titleToBodyTab: true, retainedEditorAfterRename: true,
      bodyUndoIndependent: true, publishedInOutline: true, retainedEditorAfterPublish: true };
    await actor.context.close();
  } else if (overlappingRanges) {
    report.stage = 'prepare matching range edits by two authenticated Outline users';
    const { sent } = await author.api('users.invite', { invites: [memberAccount].map(({ email, name, role }) => ({ email, name, role })), suppressEmail: true });
    assert.equal(sent.length, 1);
    const writer = await signIn(memberAccount);
    assert.notEqual(writer.userId, author.userId);
    const prefix = 'Review items (', kept = 'draft', removed = ' urgent', suffix = ') before submission.';
    const replacement = 'approved';
    const original = prefix + kept + removed + suffix;
    const writerOnly = prefix + kept + suffix;
    const merged = prefix + replacement + suffix;
    const text = '## Checks\n\n' + original;
    const stockDocument = await author.api('documents.create', { title: 'Stock review notes', text, collectionId: collection.id, publish: true });
    await author.api('documents.update', { id: document.id, text });
    const transport = await delayCollaborationFrames(author.page, replacement);
    report.overlappingRanges = { original, writerOnly, expectedMerge: merged, transport: transport.evidence };

    async function selectText(page, paragraph, lead, value) {
      await page.bringToFront();
      await paragraph.click();
      await page.keyboard.press('Home');
      for (const _ of lead) await page.keyboard.press('ArrowRight');
      for (const _ of value) await page.keyboard.press('Shift+ArrowRight');
      await expect.poll(() => page.evaluate(() => {
        const selection = document.getSelection();
        if (!selection?.rangeCount) return null;
        const range = selection.getRangeAt(0).cloneContents();
        range.querySelectorAll('.ProseMirror-yjs-cursor').forEach(cursor => cursor.remove());
        return range.textContent;
      })).toBe(value);
    }

    async function compareRanges(testDocument, useFountain) {
      const mode = useFountain ? 'fountain' : 'stock';
      await author.api('documents.add_user', { id: testDocument.id, userId: writer.userId, permission: 'read_write' });
      const url = new URL(testDocument.url, outline), authorUrl = new URL(url);
      if (useFountain) authorUrl.searchParams.set('editor', 'fountain');
      await Promise.all([author.page.goto(authorUrl.href), writer.page.goto(url.href)]);
      const mountedEditor = author.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
      if (useFountain) await expect(mountedEditor).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
      else await expect(mountedEditor).toHaveCount(0);
      const authorParagraph = useFountain ? mountedEditor.locator('.fountain-editor > p') : author.page.locator('.ProseMirror[contenteditable=true] > p');
      const writerParagraph = writer.page.locator('.ProseMirror[contenteditable=true] > p');
      const readSaved = async () => (await author.api('documents.info', { id: testDocument.id })).document.data.content.at(-1).content.map(node => node.text).join('');
      const expectBoth = async value => {
        await expect.poll(() => stockParagraphText(authorParagraph), { timeout: 20_000 }).toBe(value);
        await expect.poll(() => stockParagraphText(writerParagraph), { timeout: 20_000 }).toBe(value);
      };
      await expectBoth(original);

      report.stage = mode + ' comparison: delay the range replacement until the overlapping deletion has saved';
      await selectText(author.page, authorParagraph, prefix, kept + removed);
      transport.hold();
      await author.page.keyboard.insertText(replacement);
      await transport.waitForInsertion();
      await expect.poll(() => stockParagraphText(authorParagraph)).toBe(merged);
      await expect.poll(() => stockParagraphText(writerParagraph)).toBe(original);
      await selectText(writer.page, writerParagraph, prefix + kept, removed);
      await writer.page.keyboard.press('Backspace');
      await expect.poll(() => stockParagraphText(writerParagraph)).toBe(writerOnly);
      await expect.poll(readSaved, { timeout: 30_000 }).toBe(writerOnly);
      transport.release();
      await expectBoth(merged);
      await expect.poll(readSaved, { timeout: 30_000 }).toBe(merged);

      report.stage = mode + ' comparison: determine whether undo restores text deleted independently by the other author';
      await author.page.bringToFront();
      await author.page.keyboard.press('Control+z');
      await expect.poll(async () => [original, writerOnly].includes(await stockParagraphText(authorParagraph))).toBe(true);
      const undone = await stockParagraphText(authorParagraph);
      await expectBoth(undone);
      await expect.poll(readSaved, { timeout: 30_000 }).toBe(undone);
      await author.page.keyboard.press('Control+Shift+z');
      await expectBoth(merged);
      await expect.poll(readSaved, { timeout: 30_000 }).toBe(merged);
      await author.page.screenshot({ path: join(out, mode + '-overlapping-ranges.png') });
      return { merged, undone, preservedPeerDeletionOnUndo: undone === writerOnly, redoPersisted: true };
    }
    report.overlappingRanges.stock = await compareRanges(stockDocument, false);
    report.overlappingRanges.fountain = await compareRanges(document, true);
    const { stock, fountain } = report.overlappingRanges;
    report.overlappingRanges.classification = stock.preservedPeerDeletionOnUndo
      ? (fountain.preservedPeerDeletionOnUndo ? 'parity' : 'regression')
      : (fountain.preservedPeerDeletionOnUndo ? 'improvement' : 'shared limitation');
    assert.notEqual(report.overlappingRanges.classification, 'regression', 'Fountain undo must preserve an overlapping deletion whenever stock Outline preserves it');
    expected = merged;
    await writer.context.close();
  } else if (blockStyles) {
    report.stage = 'seed an Outline paragraph with formatting and an anchored comment';
    const phrase = 'handoff';
    const body = 'Publish the handoff on Friday.';
    const neighbor = 'Keep this paragraph separate.';
    await author.api('documents.update', { id: document.id, text: ['## Checks', 'Publish the **handoff** on *Friday*.', neighbor].join('\n\n') });
    const comment = await author.api('comments.create', { documentId: document.id, anchorText: phrase, text: 'Verify the handoff.' });
    anchors.push({ id: comment.id, author: author.userId, text: phrase });
    assert.deepEqual(await readAnchors(author), anchors);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const root = fountain.locator('.fountain-editor');
    const toolbar = fountain.getByRole('group', { name: 'Block formatting' });
    const type = toolbar.getByRole('combobox', { name: 'Block style' });
    const bullet = toolbar.getByRole('button', { name: 'Bulleted list' });
    const numbered = toolbar.getByRole('button', { name: 'Numbered list' });
    const verify = async selector => {
      const fountainBlock = root.locator(selector).filter({ hasText: body });
      const stockBlock = stock.locator(selector).filter({ hasText: body });
      await expect(fountainBlock).toBeVisible();
      await expect(stockBlock).toBeVisible({ timeout: 20_000 });
      for (const block of [fountainBlock, stockBlock]) {
        await expect(block.locator('strong')).toHaveText(phrase);
        await expect(block.locator('em')).toHaveText('Friday');
      }
      await expect(root.locator(':scope > p').filter({ hasText: neighbor })).toHaveCount(1);
      await expect(stock.locator(':scope > p').filter({ hasText: neighbor })).toHaveCount(1);
    };

    report.stage = 'convert a paragraph to headings, undo the level change, and return to a paragraph';
    await verify(':scope > p');
    await root.locator('p').filter({ hasText: body }).click();
    await expect(type).toHaveValue('paragraph');
    await type.selectOption('heading-2');
    await verify(':scope > h2');
    await expect(type).toHaveValue('heading-2');
    await type.selectOption('heading-3');
    await verify(':scope > h3');
    await actor.page.keyboard.press('Control+z');
    await verify(':scope > h2');
    await expect(type).toHaveValue('heading-2');
    await type.selectOption('paragraph');
    await verify(':scope > p');

    report.stage = 'wrap, convert and lift a list using the toolbar';
    await bullet.click();
    await verify(':scope > ul > li > p');
    await expect(bullet).toHaveAttribute('aria-pressed', 'true');
    await numbered.click();
    await verify(':scope > ol > li > p');
    await expect(numbered).toHaveAttribute('aria-pressed', 'true');
    await numbered.click();
    await verify(':scope > p');
    await expect(numbered).toHaveAttribute('aria-pressed', 'false');
    await numbered.click();
    await verify(':scope > ol > li > p');
    expected = body;
    await expect.poll(async () => (await read(author)).data.content[1]?.type, { timeout: 30_000 }).toBe('ordered_list');
    assert.deepEqual(await readAnchors(author), anchors);
    await actor.page.screenshot({ path: join(out, 'fountain-block-styles.png') });
    report.blockStyles = { headingConversionAndUndo: true, listConversionAndLift: true, inlineFormattingAndCommentPreserved: true };
    await actor.context.close();
  } else if (dividers) {
    report.stage = 'open a stock Outline divider with marked paragraphs on either side';
    const above = 'Keep these release instructions.';
    const below = 'Keep this delivery checklist.';
    await author.api('documents.update', { id: document.id, text: ['## Checks', '**' + above + '**', '---', '*' + below + '*'].join('\n\n') });
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const root = fountain.locator('.fountain-editor');
    const divider = root.locator('hr');
    const checkBody = async (paragraphs, separators) => {
      await expect(root.locator('p')).toHaveText(paragraphs);
      await expect(stock.locator('p')).toHaveText(paragraphs, { timeout: 20_000 });
      await expect(divider).toHaveCount(separators);
      await expect(stock.locator('hr')).toHaveCount(separators, { timeout: 20_000 });
      for (const pane of [root, stock]) {
        await expect(pane.locator('p strong')).toHaveText(above);
        await expect(pane.locator('p em')).toHaveText(below);
      }
    };
    await checkBody([above, below], 1);

    report.stage = 'click the divider, delete it, and undo without merging its neighbors';
    await divider.click();
    await expect(divider).toHaveAttribute('data-fountain-selected-node', 'true');
    await actor.page.keyboard.press('Delete');
    await checkBody([above, below], 0);
    await actor.page.keyboard.press('Control+z');
    await checkBody([above, below], 1);
    await actor.page.keyboard.press('Control+Shift+z');
    await checkBody([above, below], 0);
    await actor.page.keyboard.press('Control+z');
    await checkBody([above, below], 1);

    report.stage = 'replace the selected divider with a paragraph and verify all saved marks';
    await divider.click();
    await expect(divider).toHaveAttribute('data-fountain-selected-node', 'true');
    expected = 'Add the verification note here.';
    await actor.page.keyboard.insertText(expected);
    await checkBody([above, expected, below], 0);
    await expect.poll(async () => (await read(author)).data.content.slice(1), { timeout: 30_000 }).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: above, marks: [{ type: 'strong' }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: expected }] },
      { type: 'paragraph', content: [{ type: 'text', text: below, marks: [{ type: 'em' }] }] },
    ]);
    await actor.page.screenshot({ path: join(out, 'fountain-divider-replacement.png') });
    report.dividers = { selectedByClick: true, removedAndUndone: true, redone: true, replacedWithText: true, neighboringParagraphsAndMarksPreserved: true };
    await actor.context.close();
  } else if (overlappingText) {
    report.stage = 'prepare matching same-position text edits by two signed-in Outline users';
    const { sent } = await author.api('users.invite', { invites: [memberAccount].map(({ email, name, role }) => ({ email, name, role })), suppressEmail: true });
    assert.equal(sent.length, 1);
    const writer = await signIn(memberAccount);
    assert.notEqual(writer.userId, author.userId);
    const lead = 'Release notes';
    const tail = ' are ready.';
    const ownerInsertion = ' reviewed by Alex';
    const peerInsertion = ' checked by Lee';
    const text = '## Checks\n\n' + lead + tail;
    const stockDocument = await author.api('documents.create', { title: 'Stock release notes', text, collectionId: collection.id, publish: true });
    await author.api('documents.update', { id: document.id, text });
    const transport = await delayCollaborationFrames(writer.page, peerInsertion.trim());
    report.overlappingText = { transport: transport.evidence };
    async function compareText(testDocument, useFountain) {
      const mode = useFountain ? 'fountain' : 'stock';
      await author.api('documents.add_user', { id: testDocument.id, userId: writer.userId, permission: 'read_write' });
      const url = new URL(testDocument.url, outline);
      const authorUrl = new URL(url);
      if (useFountain) authorUrl.searchParams.set('editor', 'fountain');
      await Promise.all([author.page.goto(authorUrl.href), writer.page.goto(url.href)]);
      const mountedEditor = author.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
      if (useFountain) await expect(mountedEditor).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
      else await expect(mountedEditor).toHaveCount(0);
      const authorParagraph = useFountain ? mountedEditor.locator('.fountain-editor > p') : author.page.locator('.ProseMirror[contenteditable=true] > p');
      const writerParagraph = writer.page.locator('.ProseMirror[contenteditable=true] > p');
      const expectBoth = async value => {
        await expect.poll(() => stockParagraphText(authorParagraph), { timeout: 20_000 }).toBe(value);
        await expect.poll(() => stockParagraphText(writerParagraph), { timeout: 20_000 }).toBe(value);
      };
      const placeCaret = async (page, paragraph) => {
        await page.bringToFront();
        await paragraph.click();
        await page.keyboard.press('Home');
        for (const _ of lead) await page.keyboard.press('ArrowRight');
      };
      const textBeforeCaret = () => authorParagraph.evaluate(paragraph => {
        const selection = document.getSelection();
        if (!selection?.isCollapsed || !paragraph.contains(selection.anchorNode)) return null;
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        range.setEnd(selection.anchorNode, selection.anchorOffset);
        const copy = range.cloneContents();
        copy.querySelectorAll('.ProseMirror-yjs-cursor').forEach(cursor => cursor.remove());
        return copy.textContent;
      });
      await expectBoth(lead + tail);
      report.stage = mode + ' comparison: type at the same position before the other insert arrives';
      await placeCaret(writer.page, writerParagraph);
      transport.hold();
      await writer.page.keyboard.insertText(peerInsertion);
      await expect.poll(() => stockParagraphText(writerParagraph)).toBe(lead + peerInsertion + tail);
      await transport.waitForInsertion();
      await expect.poll(() => stockParagraphText(authorParagraph)).toBe(lead + tail);
      await placeCaret(author.page, authorParagraph);
      await author.page.keyboard.insertText(ownerInsertion);
      await expect.poll(() => stockParagraphText(authorParagraph)).toBe(lead + ownerInsertion + tail);
      await author.page.keyboard.press('End');
      await expect.poll(textBeforeCaret).toBe(lead + ownerInsertion + tail);
      const permitted = [lead + ownerInsertion + peerInsertion + tail, lead + peerInsertion + ownerInsertion + tail];
      const waitForMerge = paragraph => expect.poll(async () => {
        const value = await stockParagraphText(paragraph);
        return permitted.includes(value) ? 'both edits intact' : value;
      }, { timeout: 20_000 }).toBe('both edits intact');
      await waitForMerge(writerParagraph);
      transport.release();
      await waitForMerge(authorParagraph);
      const merged = await stockParagraphText(authorParagraph);
      await expectBoth(merged);
      const caretStayedAfterTail = (await textBeforeCaret()) === merged;

      report.stage = mode + ' comparison: undo and redo each insert without removing the other author’s text';
      await author.page.bringToFront();
      await author.page.keyboard.press('Control+z');
      await expectBoth(lead + peerInsertion + tail);
      await author.page.keyboard.press('Control+Shift+z');
      await expectBoth(merged);
      await writer.page.bringToFront();
      await writer.page.keyboard.press('Control+z');
      await expectBoth(lead + ownerInsertion + tail);
      await writer.page.keyboard.press('Control+Shift+z');
      await expectBoth(merged);
      const readComparison = async () => (await author.api('documents.info', { id: testDocument.id })).document.data.content.at(-1);
      await expect.poll(async () => (await readComparison()).content.map(node => node.text).join(''), { timeout: 30_000 }).toBe(merged);
      await author.page.screenshot({ path: join(out, mode + '-concurrent-text.png') });
      return { merged, caretStayedAfterTail, ownInsertUndoRedo: true, persisted: await readComparison() };
    }
    report.overlappingText.stock = await compareText(stockDocument, false);
    report.overlappingText.fountain = await compareText(document, true);
    assert.ok(report.overlappingText.stock.caretStayedAfterTail, 'Stock Outline kept the caret after the original text');
    assert.ok(report.overlappingText.fountain.caretStayedAfterTail, 'Fountain should keep the same caret position through the merge');
    expected = report.overlappingText.fountain.merged;
    await writer.context.close();
  } else if (concurrentListMove) {
    report.stage = 'set up equivalent stock and Fountain collaboration documents';
    const invited = await author.api('users.invite', { invites: [memberAccount].map(({ email, name, role }) => ({ email, name, role })), suppressEmail: true });
    assert.equal(invited.sent.length, 1);
    const writer = await signIn(memberAccount);
    assert.notEqual(writer.userId, author.userId);
    const peerText = 'Need to run checks.';
    const delayedText = ' Waiting for Lee.';
    const tail = 'Follow the release procedure.';
    const subsequentText = ' Logged by the second editor.';
    const fixture = ['## Checks', '1. Gather context.\n2. ' + peerText, tail].join('\n\n');
    const stockDocument = await author.api('documents.create', { title: 'Stock release checklist', text: fixture, collectionId: collection.id, publish: true });
    await author.api('documents.update', { id: document.id, text: fixture });
    const childrenText = node => node?.text ?? node?.content?.map(childrenText).join('') ?? '';
    const nestedContent = content => content[1]?.content?.[0]?.content?.[1];
    const peerRoot = writer.page.locator('.ProseMirror[contenteditable=true]');
    const directItem = root => root.locator(':scope > ol > li > p').nth(1);
    const nestedItem = root => root.locator(':scope > ol > li :is(ol, ul) > li > p');
    const transport = await delayCollaborationFrames(writer.page, delayedText);
    report.concurrentListMove = { textEntered: peerText + delayedText, transport: transport.evidence };
    async function compareMove(testDocument, useFountain) {
      const mode = useFountain ? 'Fountain' : 'stock';
      await author.api('documents.add_user', { id: testDocument.id, userId: writer.userId, permission: 'read_write' });
      const stockUrl = new URL(testDocument.url, outline);
      const moverUrl = new URL(stockUrl);
      if (useFountain) moverUrl.searchParams.set('editor', 'fountain');
      await Promise.all([author.page.goto(moverUrl.href), writer.page.goto(stockUrl.href)]);
      const mountedEditor = author.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
      if (useFountain) await expect(mountedEditor).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
      else await expect(mountedEditor).toHaveCount(0);
      const moverRoot = useFountain ? mountedEditor.locator('.fountain-editor') : author.page.locator('.ProseMirror[contenteditable=true]');
      await expect(directItem(peerRoot)).toHaveText(peerText);
      await expect(directItem(moverRoot)).toHaveText(peerText);

      report.stage = mode + ' comparison: delay the second editor’s insertion until after the first editor indents the item';
      await directItem(peerRoot).click();
      await writer.page.keyboard.press('End');
      transport.hold();
      await writer.page.keyboard.insertText(delayedText);
      await expect(directItem(peerRoot)).toHaveText(peerText + delayedText);
      await transport.waitForInsertion();
      await expect(directItem(moverRoot)).toHaveText(peerText);
      await author.page.bringToFront();
      await directItem(moverRoot).click({ position: { x: 4, y: 10 } });
      await author.page.keyboard.press('Home');
      const selectionInside = await directItem(moverRoot).evaluate(node => node.contains(document.getSelection()?.anchorNode));
      assert.ok(selectionInside, mode + ' caret was outside the item before indenting');
      await author.page.keyboard.press('Tab');
      try { await expect(nestedItem(moverRoot)).toHaveText(peerText); }
      catch (error) {
        transport.evidence.moveFailure = { mode, list: await moverRoot.locator(':scope > ol').innerHTML({ timeout: 2000 }).catch(() => '') };
        await author.page.screenshot({ path: join(out, mode.toLowerCase() + '-list-move-diagnostic.png') });
        throw error;
      }
      await expect(nestedItem(peerRoot)).toBeVisible({ timeout: 20_000 });
      const readComparison = async () => (await author.api('documents.info', { id: testDocument.id })).document.data;
      const packed = async () => (await readComparison()).content;
      await expect.poll(async () => childrenText(nestedContent(await packed())), { timeout: 30_000 }).toBe(peerText);

      transport.release();
      // A later text operation from the same peer confirms its stream was processed after the held edit.
      await peerRoot.locator(':scope > p').click();
      await writer.page.keyboard.press('End');
      await writer.page.keyboard.insertText(subsequentText);
      await expect.poll(() => stockParagraphText(moverRoot.locator(':scope > p')), { timeout: 20_000 }).toBe(tail + subsequentText);
      await expect.poll(async () => childrenText((await packed()).at(-1)), { timeout: 30_000 }).toBe(tail + subsequentText);
      const saved = await readComparison();
      const movedText = childrenText(nestedContent(saved.content));
      await expect.poll(() => stockParagraphText(nestedItem(peerRoot))).toBe(movedText);
      await expect.poll(() => stockParagraphText(nestedItem(moverRoot))).toBe(movedText);
      const nestedMarker = await nestedItem(moverRoot).evaluate(node => getComputedStyle(node.closest('ol')).listStyleType);
      await author.page.screenshot({ path: join(out, mode.toLowerCase() + '-after-concurrent-list-move.png') });
      return { moveAction: 'Tab', movedText, delayedInsertionPreserved: movedText === peerText + delayedText,
        subsequentEditPersisted: true, nestedMarker, saved };
    }
    report.concurrentListMove.stock = await compareMove(stockDocument, false);
    report.concurrentListMove.fountain = await compareMove(document, true);
    const { stock, fountain } = report.concurrentListMove;
    report.concurrentListMove.classification = stock.delayedInsertionPreserved
      ? (fountain.delayedInsertionPreserved ? 'parity' : 'regression')
      : (fountain.delayedInsertionPreserved ? 'improvement' : 'shared limitation');
    assert.equal(stock.nestedMarker, 'lower-alpha');
    assert.equal(fountain.nestedMarker, stock.nestedMarker, 'Fountain should display the same nested list markers as Outline');
    expected = tail + subsequentText;
    await writer.context.close();
  } else if (lists) {
    report.stage = 'seed a stock Outline checklist and open it with the identified Fountain build';
    const original = ['Plan the release.', 'Write the handoff for review.', 'Notify the team.'];
    const tail = 'Follow the release procedure.';
    await author.api('documents.update', { id: document.id,
      text: ['## Checks', '4. Plan the release.\n5. Write the *handoff* for review.\n6. Notify the team.', tail].join('\n\n'),
    });
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const root = fountain.locator('.fountain-editor');
    const stockList = stock.locator(':scope > ol');
    const list = root.locator(':scope > ol');
    const directRows = target => target.locator(':scope > li > p');
    const checkRows = async rows => {
      await expect(directRows(list)).toHaveText(rows);
      await expect(directRows(stockList)).toHaveText(rows, { timeout: 20_000 });
    };
    await expect(list).toHaveAttribute('start', '4');
    await checkRows(original);
    report.stage = 'split a numbered item at the marked suffix and indent it with Tab';
    await directRows(list).nth(1).click();
    await actor.page.keyboard.press('Home');
    for (const _ of 'Write the ') await actor.page.keyboard.press('ArrowRight');
    await actor.page.keyboard.press('Enter');
    const split = [original[0], 'Write the', 'handoff for review.', original[2]];
    const nested = list.locator(':scope > li > ol > li > p');
    const stockNested = stockList.locator(':scope > li > ol > li > p');
    await checkRows(split);
    await expect(directRows(list).nth(2).locator('em')).toHaveText('handoff');
    await actor.page.keyboard.press('Tab');
    const indented = [original[0], 'Write the', original[2]];
    await checkRows(indented);
    await expect(nested.locator('em')).toHaveText('handoff');
    await expect(stockNested.locator('em')).toHaveText('handoff', { timeout: 20_000 });
    await actor.page.screenshot({ path: join(out, 'fountain-list-editing.png') });

    report.stage = 'undo and redo the indent, then lift and rejoin the numbered item';
    await actor.page.keyboard.press('Control+z');
    await checkRows(split);
    await expect(nested).toHaveCount(0);
    await actor.page.keyboard.press('Control+Shift+z');
    await checkRows(indented);
    await expect(nested).toHaveText(split[2]);
    await nested.click();
    await actor.page.keyboard.press('Shift+Tab');
    await checkRows(split);
    await expect(nested).toHaveCount(0);
    await directRows(list).nth(2).click();
    await actor.page.keyboard.press('Home');
    await actor.page.keyboard.press('Backspace');
    await checkRows(original);
    await expect(directRows(stockList).nth(1).locator('em')).toHaveText('handoff');

    report.stage = 'exit the list with Enter on an empty item and persist the following paragraph';
    await directRows(list).last().click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Enter');
    await checkRows([...original, '']);
    await actor.page.keyboard.press('Enter');
    expected = 'Record the outcome.';
    await actor.page.keyboard.insertText(expected);
    await checkRows(original);
    await expect(root.locator(':scope > p')).toHaveText([expected, tail]);
    await expect(stock.locator(':scope > p')).toHaveText([expected, tail], { timeout: 20_000 });
    await expect.poll(async () => (await read(author)).data.content.slice(1), { timeout: 30_000 }).toMatchObject([
      { type: 'ordered_list', attrs: { order: 4, listStyle: 'number' }, content: original.map((text, index) => ({
        type: 'list_item', content: [{ type: 'paragraph', content: index === 1 ? [
          { type: 'text', text: 'Write the ' }, { type: 'text', text: 'handoff', marks: [{ type: 'em' }] },
          { type: 'text', text: ' for review.' },
        ] : [{ type: 'text', text }] }],
      })) },
      { type: 'paragraph', content: [{ type: 'text', text: expected }] },
      { type: 'paragraph', content: [{ type: 'text', text: tail }] },
    ]);
    report.lists = { numberedStart: 4, enterSplitAndExit: true, tabAndShiftTab: true, indentUndoRedo: true,
      backspaceJoin: true, markedTextAndFollowingParagraphPreserved: true, stockPeerAndSavedTreeMatched: true };
    await actor.context.close();
  } else if (formatting) {
    const phrase = 'Ready for review.';
    report.stage = 'open the native highlight imported by stock Outline';
    await author.page.goto(new URL(document.url, outline).href);
    const stockHighlight = editor.locator('p mark');
    await expect(stockHighlight).toHaveText(phrase);
    await expect.poll(async () => (await read(author)).data.content.at(-1).content[0].marks
      .find(mark => mark.type === 'highlight'), { timeout: 30_000 }).toEqual({ type: 'highlight', attrs: { color: null } });
    report.stage = 'create an existing comment on the highlighted text';
    const comment = await author.api('comments.create', { documentId: document.id, anchorText: phrase, text: 'Keep this wording.' });
    anchors.push({ id: comment.id, author: author.userId, text: phrase });
    assert.deepEqual(await readAnchors(author), anchors);
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const paragraph = fountain.locator('.fountain-editor p');
    await expect(paragraph).toHaveText(expected);
    const controls = fountain.getByRole('group', { name: 'Text formatting' });
    const bold = controls.getByRole('button', { name: 'Bold', exact: true });
    const italic = controls.getByRole('button', { name: 'Italic', exact: true });
    const underline = controls.getByRole('button', { name: 'Underline', exact: true });
    const highlight = controls.getByRole('button', { name: 'Highlight', exact: true });
    const highlightColor = controls.getByRole('combobox', { name: 'Highlight color' });
    const marked = paragraph.locator('mark');
    await expect(marked).toHaveText(phrase);
    await expect(marked).toHaveCSS('background-color', 'rgba(253, 234, 155, 0.4)');
    await paragraph.click();
    await actor.page.keyboard.press('Home');
    for (const _character of phrase) await actor.page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => actor.page.evaluate(() => document.getSelection()?.toString())).toBe(phrase);

    report.stage = 'add and remove native text styling through the toolbar and keyboard';
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await expect(paragraph.locator('strong')).toHaveText(phrase);
    await expect(editor.locator('p strong')).toHaveText(phrase, { timeout: 20_000 });
    await actor.page.keyboard.press('Control+i');
    await expect(italic).toHaveAttribute('aria-pressed', 'true');
    await expect(paragraph.locator('em')).toHaveText(phrase);
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    await expect(paragraph.locator('strong')).toHaveCount(0);
    await underline.click();
    await expect(underline).toHaveAttribute('aria-pressed', 'true');
    await expect(paragraph.locator('u')).toHaveText(phrase);
    await expect(editor.locator('p em')).toHaveText(phrase, { timeout: 20_000 });
    assert.deepEqual(await readAnchors(author), anchors);

    report.stage = 'recolor the native highlight, undo and redo it, and remove it with the shortcut';
    const blue = '#3CBEFC';
    await expect(highlight).toHaveAttribute('aria-pressed', 'true');
    await highlightColor.selectOption(blue);
    await expect(marked).toHaveAttribute('data-color', blue);
    await expect(stockHighlight).toHaveAttribute('data-color', blue);
    await expect(marked).toHaveCSS('background-color', 'rgba(60, 190, 252, 0.4)');
    await actor.page.keyboard.press('Control+z');
    await expect(stockHighlight).not.toHaveAttribute('data-color');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(stockHighlight).toHaveAttribute('data-color', blue);
    await paragraph.click();
    await actor.page.keyboard.press('Home');
    for (const _ of phrase) await actor.page.keyboard.press('Shift+ArrowRight');
    await actor.page.keyboard.press('Control+Shift+h');
    await expect(stockHighlight).toHaveCount(0);
    await expect(paragraph.locator('em')).toHaveText(phrase);
    await actor.page.keyboard.press('Control+z');
    await expect(stockHighlight).toHaveAttribute('data-color', blue);

    report.stage = 'type with an active bold mark and undo and redo the typed run';
    await paragraph.click();
    await actor.page.keyboard.press('Control+End');
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    const typed = ' Follow-up.';
    await actor.page.keyboard.type(typed);
    await expect(paragraph.locator('strong')).toHaveText(typed.trim());
    await expect(editor.locator('p strong')).toHaveText(typed.trim(), { timeout: 20_000 });
    await actor.page.keyboard.press('Control+z');
    await expect(paragraph).toHaveText(expected);
    await expect(paragraph.locator('strong')).toHaveCount(0);
    await actor.page.keyboard.press('Control+Shift+z');
    expected += typed;
    await expect(paragraph).toHaveText(expected);
    await expect(paragraph.locator('strong')).toHaveText(typed.trim());
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    const final = (await read(author)).data.content.at(-1).content;
    assert.equal(final[0].text, phrase);
    assert.deepEqual(final[0].marks.map(mark => mark.type).sort(), ['comment', 'em', 'highlight', 'underline']);
    assert.deepEqual(final[0].marks.find(mark => mark.type === 'highlight'), { type: 'highlight', attrs: { color: blue } });
    assert.deepEqual(final.at(-1), { type: 'text', text: typed, marks: [{ type: 'strong' }] });
    assert.deepEqual(await readAnchors(author), anchors);
    await actor.page.screenshot({ path: join(out, 'fountain-inline-formatting.png') });
    report.formatting = { selectionBoldItalicUnderline: true, boldRemovedIndependently: true,
      typedBoldUndoRedo: true, existingCommentUnchanged: true,
      highlight: { openedNativeDefault: true, recoloredInStockLive: true, undoRedo: true, removedIndependently: true, color: blue } };
    await actor.context.close();
  } else if (paste) {
    report.stage = 'seed the Outline document and prepare its browser clipboard';
    const prefix = 'Keep prefix. ';
    const selection = 'Replace this.';
    const unchanged = 'Keep the following paragraph.';
    const originalParagraph = prefix + selection + ' Keep bold.';
    await author.api('documents.update', {
      id: document.id,
      text: ['## Checks', prefix + selection + ' **Keep bold.**', unchanged].join('\n\n'),
    });
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    await expect(stock.locator('p')).toHaveText([originalParagraph, unchanged], { timeout: 20_000 });
    const actor = await signIn();
    await actor.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: outline });
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const paragraphs = fountain.locator('.fountain-editor p');
    await expect(paragraphs).toHaveText([originalParagraph, unchanged]);
    await paragraphs.first().click();
    await actor.page.keyboard.press('Home');
    for (const _character of prefix) await actor.page.keyboard.press('ArrowRight');
    for (const _character of selection) await actor.page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => actor.page.evaluate(() => document.getSelection()?.toString())).toBe(selection);

    report.stage = 'paste multiline text with a blank line and undo and redo it as one edit';
    await actor.page.evaluate(() => navigator.clipboard.writeText('First line\r\n\r\nLast line'));
    await actor.page.keyboard.press('Control+v');
    const plain = [prefix + 'First line', '', 'Last line Keep bold.', unchanged];
    await expect(paragraphs).toHaveText(plain);
    await expect(stock.locator('p')).toHaveText(plain, { timeout: 20_000 });
    await expect(paragraphs.nth(2).locator('strong')).toHaveText('Keep bold.');
    await actor.page.keyboard.press('Control+z');
    await expect(paragraphs).toHaveText([originalParagraph, unchanged]);
    await expect(stock.locator('p')).toHaveText([originalParagraph, unchanged], { timeout: 20_000 });
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(paragraphs).toHaveText(plain);
    await expect(stock.locator('p')).toHaveText(plain, { timeout: 20_000 });

    report.stage = 'paste a formatted heading paragraph and list into the same Outline document';
    await actor.page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([
        '<p><strong>Release checklist</strong></p><ul><li>Verify the build</li><li><em>Write the handoff</em></li></ul>',
      ], { type: 'text/html' }),
      'text/plain': new Blob(['Release checklist\nVerify the build\nWrite the handoff'], { type: 'text/plain' }),
    })]));
    await paragraphs.last().click();
    await actor.page.keyboard.press('Control+End');
    await actor.page.keyboard.press('Control+v');
    await expect(fountain.locator('ul li')).toHaveText(['Verify the build', 'Write the handoff']);
    await expect(stock.locator('ul li')).toHaveText(['Verify the build', 'Write the handoff'], { timeout: 20_000 });
    await expect(fountain.locator('strong').filter({ hasText: 'Release checklist' })).toHaveText('Release checklist');
    await expect(fountain.locator('li em')).toHaveText('Write the handoff');
    const savedBody = [
      { type: 'paragraph', content: [{ type: 'text', text: plain[0] }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [
        { type: 'text', text: 'Last line ' },
        { type: 'text', text: 'Keep bold.', marks: [{ type: 'strong' }] },
      ] },
      { type: 'paragraph', content: [{ type: 'text', text: unchanged }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Release checklist', marks: [{ type: 'strong' }] }] },
      { type: 'bullet_list', content: [
        { type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verify the build' }] }] },
        { type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Write the handoff', marks: [{ type: 'em' }] }] }] },
      ] },
      { type: 'paragraph' },
    ];
    await expect.poll(async () => (await read(author)).data.content.slice(1), { timeout: 30_000 }).toEqual(savedBody);

    report.stage = 'replace a single paragraph selection with rich inline clipboard content';
    const inline = paragraphs.nth(2);
    await inline.click();
    await actor.page.keyboard.press('Home');
    for (const _character of 'Last ') await actor.page.keyboard.press('ArrowRight');
    for (const _character of 'line') await actor.page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => actor.page.evaluate(() => document.getSelection()?.toString())).toBe('line');
    await actor.page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob(['<p><strong>notes</strong><br><em>from review</em></p>'], { type: 'text/html' }),
      'text/plain': new Blob(['notes\nfrom review'], { type: 'text/plain' }),
    })]));
    await actor.page.keyboard.press('Control+v');
    await expect(inline.locator('strong')).toHaveText(['notes', 'Keep bold.']);
    await expect(inline.locator('br')).toHaveCount(1);
    await expect(inline.locator('em')).toHaveText('from review');
    await actor.page.keyboard.press('Control+z');
    await expect(inline).toHaveText('Last line Keep bold.');
    await actor.page.keyboard.press('Control+Shift+z');
    await expect(inline.locator('em')).toHaveText('from review');
    await expect(stock.locator('p').nth(2).locator('em')).toHaveText('from review', { timeout: 20_000 });

    report.stage = 'copy formatted text within Fountain and paste it into another paragraph';
    const italic = inline.locator('em');
    const box = await italic.boundingBox();
    assert.ok(box, 'Expected the italic text to be visible');
    await actor.page.mouse.move(box.x + 0.2, box.y + box.height / 2);
    await actor.page.mouse.down();
    await actor.page.mouse.move(box.x + box.width - 0.2, box.y + box.height / 2, { steps: 10 });
    await actor.page.mouse.up();
    await expect.poll(() => actor.page.evaluate(() => document.getSelection()?.toString())).toBe('from review');
    await actor.page.keyboard.press('Control+c');
    await paragraphs.nth(3).click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(' ');
    await actor.page.keyboard.press('Control+v');
    await expect(paragraphs.nth(3).locator('em')).toHaveText('from review');
    await expect(stock.locator('p').nth(3).locator('em')).toHaveText('from review', { timeout: 20_000 });
    savedBody[2].content = [
      { type: 'text', text: 'Last ' },
      { type: 'text', text: 'notes', marks: [{ type: 'strong' }] },
      { type: 'br' },
      { type: 'text', text: 'from review', marks: [{ type: 'em' }] },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'Keep bold.', marks: [{ type: 'strong' }] },
    ];
    savedBody[3].content = [
      { type: 'text', text: unchanged + ' ' },
      { type: 'text', text: 'from review', marks: [{ type: 'em' }] },
    ];
    await expect.poll(async () => (await read(author)).data.content.slice(1), { timeout: 30_000 }).toEqual(savedBody);
    expected = plain[0];
    await actor.page.screenshot({ path: join(out, 'fountain-multiline-paste.png') });
    report.paste = { plainBlankLinePreserved: true, plainUndoRedo: true, richListAndMarksSaved: true,
      inlineBreakAndFormattingSaved: true, inlineUndoRedo: true, sameEditorRichCopyPaste: true };
    await actor.context.close();
  } else if (rangeEdits) {
    report.stage = 'seed real Outline paragraphs and a formatted suffix';
    const original = ['Ready to remove this.', 'Remove this middle paragraph.', 'Discard this, retain the emphasis.', 'Keep this paragraph untouched.'];
    const keptItem = 'Keep this list item.';
    const firstBlock = nestedRangeEdits ? '3. ' + keptItem + '\n4. ' + original[0] : original[0];
    const leadingItems = nestedRangeEdits ? [keptItem] : [];
    const startIndex = leadingItems.length;
    await author.api('documents.update', {
      id: document.id,
      text: ['## Checks', firstBlock, original[1], 'Discard this, **retain the emphasis.**', original[3]].join('\n\n'),
    });
    const stock = author.page.locator('.ProseMirror[contenteditable=true]');
    const initialText = [...leadingItems, ...original];
    await expect(stock.locator('p')).toHaveText(initialText, { timeout: 20_000 });
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await actor.page.goto(url.href);
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const paragraphs = fountain.locator('.fountain-editor p');
    await expect(paragraphs).toHaveText(initialText);

    async function selectRange() {
      const point = (paragraph, offset) => paragraph.locator('[data-fountain-text-path]').first().evaluate((leaf, at) => {
        const node = leaf.ownerDocument.createTreeWalker(leaf, NodeFilter.SHOW_TEXT).nextNode();
        const range = leaf.ownerDocument.createRange();
        range.setStart(node, at);
        range.collapse(true);
        const box = range.getBoundingClientRect();
        return [box.left, box.top + box.height / 2];
      }, offset);
      const start = await point(paragraphs.nth(startIndex), 'Ready '.length);
      const end = await point(paragraphs.nth(startIndex + 2), 'Discard this, '.length);
      await actor.page.mouse.move(...end);
      await actor.page.mouse.down();
      await actor.page.mouse.move(...start, { steps: 16 });
      await actor.page.mouse.up();
      await expect.poll(() => actor.page.evaluate(() => document.getSelection()?.toString().replace(/\s+/g, ' ').trim()))
        .toBe('to remove this. Remove this middle paragraph. Discard this,');
    }

    report.stage = nestedRangeEdits ? 'delete across a list boundary and undo' : 'delete a backward selection across three paragraphs and undo';
    await selectRange();
    await actor.page.keyboard.press('Backspace');
    const deleted = [...leadingItems, 'Ready retain the emphasis.', original[3]];
    await expect(paragraphs).toHaveText(deleted);
    await expect(stock.locator('p')).toHaveText(deleted, { timeout: 20_000 });
    await actor.page.keyboard.press('Control+z');
    await expect(paragraphs).toHaveText(initialText);
    await expect(stock.locator('p')).toHaveText(initialText, { timeout: 20_000 });
    await expect(paragraphs.nth(startIndex + 2).locator('strong')).toHaveText('retain the emphasis.');
    if (nestedRangeEdits) {
      await expect(fountain.locator('ol')).toHaveAttribute('start', '3');
      await expect(fountain.locator('ol > li > p')).toHaveText([keptItem, original[0]]);
    }

    report.stage = 'replace the same selection and check the saved structure and marks';
    await selectRange();
    await actor.page.keyboard.insertText('ship: ');
    expected = 'Ready ship: retain the emphasis.';
    await expect(paragraphs).toHaveText([...leadingItems, expected, original[3]]);
    await expect(stock.locator('p')).toHaveText([...leadingItems, expected, original[3]], { timeout: 20_000 });
    await expect(paragraphs.nth(startIndex).locator('strong')).toHaveText('retain the emphasis.');
    const merged = { type: 'paragraph', content: [
      { type: 'text', text: 'Ready ship: ' },
      { type: 'text', text: 'retain the emphasis.', marks: [{ type: 'strong' }] },
    ] };
    const expectedBody = [nestedRangeEdits ? {
      type: 'ordered_list', attrs: { order: 3, listStyle: 'number' }, content: [
        { type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: keptItem }] }] },
        { type: 'list_item', content: [merged] },
      ],
    } : merged,
      { type: 'paragraph', content: [{ type: 'text', text: original[3] }] },
    ];
    await expect.poll(async () => (await read(author)).data.content.slice(1), { timeout: 30_000 }).toEqual(expectedBody);
    await actor.page.screenshot({ path: join(out, 'fountain-range-replacement.png') });
    report.rangeEdits = { crossedListBoundary: nestedRangeEdits, backwardSelection: true, deletedAndUndone: true, replacementSavedWithMarks: true };
    await actor.context.close();
  } else if (createComment) {
    report.stage = 'set up duplicate text and share the document with a comment-only viewer';
    const phrase = 'Ready for review.';
    const appended = ' Later: ' + phrase;
    await editor.locator('p').click();
    await author.page.keyboard.press('Control+End');
    await author.page.keyboard.insertText(appended);
    expected += appended;
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    await author.api('users.invite', {
      invites: [{ email: viewerAccount.email, name: viewerAccount.name, role: viewerAccount.role }], suppressEmail: true,
    });
    const viewer = await signIn(viewerAccount);
    assert.notEqual(viewer.userId, author.userId);
    await author.api('documents.add_user', { id: document.id, userId: viewer.userId, permission: 'read' });
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    await viewer.page.goto(url.href);
    const fountain = viewer.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const body = fountain.getByRole('textbox', { name: 'Fountain document body' });
    await expect(body).toHaveAttribute('contenteditable', 'false');
    const action = fountain.getByRole('button', { name: 'Comment on selection' });
    await expect(action).toBeDisabled();
    const original = (await read(author)).data;
    const sidebar = viewer.page.locator('#comments');
    async function selectOccurrence(last) {
      const coordinates = await body.locator('p').evaluate((paragraph, { text, last: useLast }) => {
        const leaf = paragraph.querySelector('[data-fountain-text-path]');
        const walker = paragraph.ownerDocument.createTreeWalker(leaf, NodeFilter.SHOW_TEXT);
        const node = walker.nextNode();
        const offset = useLast ? node.textContent.lastIndexOf(text) : node.textContent.indexOf(text);
        if (offset < 0) throw new Error('Expected the repeated phrase in the first text run');
        const range = paragraph.ownerDocument.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + text.length);
        const rects = [...range.getClientRects()];
        const first = rects[0], final = rects.at(-1);
        return { start: [first.left + .2, first.top + first.height / 2],
          end: [final.right - .2, final.top + final.height / 2] };
      }, { text: phrase, last });
      await viewer.page.mouse.move(...coordinates.end);
      await viewer.page.mouse.down();
      await viewer.page.mouse.move(...coordinates.start, { steps: 10 });
      await viewer.page.mouse.up();
      await expect.poll(() => viewer.page.evaluate(() => document.getSelection()?.toString())).toBe(phrase);
      await expect(action).toBeEnabled();
    }
    report.stage = 'cancel a native draft without writing a comment or a mark';
    await selectOccurrence(false);
    await action.click();
    const draft = sidebar.locator('[data-comment-thread]').filter({ hasText: phrase });
    await expect(draft).toBeVisible();
    await draft.locator('[contenteditable=true]').click();
    await viewer.page.keyboard.insertText('This comment will be cancelled.');
    await expect(draft.locator('[contenteditable=true]')).toHaveText('This comment will be cancelled.');
    await draft.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(viewer.page.getByText('This comment will be cancelled.', { exact: true })).toHaveCount(0);
    assert.deepEqual((await read(author)).data, original);
    assert.equal((await author.api('comments.list', { documentId: document.id })).length, 0);

    report.stage = 'post an anchored comment on the second occurrence through Outline’s native composer';
    await selectOccurrence(true);
    await expect(draft).toHaveCount(0);
    await action.click();
    await expect(draft).toBeVisible();
    await draft.locator('[contenteditable=true]').click();
    const message = 'Please verify the final handoff.';
    await viewer.page.keyboard.insertText(message);
    const posted = viewer.page.waitForResponse(response => new URL(response.url()).pathname === '/api/comments.create');
    await draft.getByRole('button', { name: 'Post', exact: true }).click();
    const response = await posted;
    assert.equal(response.ok(), true, 'Outline should accept the native anchored comment, HTTP ' + response.status());
    const savedComment = (await response.json()).data;
    assert.equal(savedComment.createdById, viewer.userId);
    anchors.push({ id: savedComment.id, author: viewer.userId, text: phrase });
    await expect(body.locator('[data-outline-comment="' + savedComment.id + '"]')).toHaveText(phrase);
    await expect(sidebar.getByText(message, { exact: true })).toBeVisible();
    await expect.poll(async () => {
      const runs = (await read(author)).data.content.at(-1).content;
      const marked = runs.findIndex(run => run.marks?.some(mark => mark.type === 'comment' && mark.attrs.id === savedComment.id));
      return marked < 0 ? '' : runs.slice(0, marked).map(run => run.text).join('');
    }, { timeout: 30_000 }).toBe(expected.slice(0, -phrase.length));
    assert.ok(await hasEdit(author), 'Commenting should leave the document text intact');
    assert.deepEqual(await readAnchors(author), anchors);
    await expect(editor.locator('.comment-marker[id="comment-' + savedComment.id + '"]')).toHaveText(phrase, { timeout: 20_000 });
    await viewer.page.screenshot({ path: join(out, 'fountain-new-comment.png') });
    report.commentCreation = { fromReadOnlyViewer: true, draftCancelledWithoutWrite: true, anchoredToSecondOccurrence: true };
    await viewer.context.close();
  } else if (comments) {
    const originalText = expected;
    const prefix = 'Status:';
    await editor.locator('p').click();
    await author.page.keyboard.press('Home');
    await author.page.keyboard.insertText(prefix + ' ');
    expected = prefix + ' ' + originalText;
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    report.stage = 'create overlapping stock Outline comment anchors';
    const message = 'Check this wording before publication.';
    const siblingMessage = 'Confirm the review step.';
    for (const [text, body] of [['for review.', siblingMessage], ['Ready for review.', message]]) {
      const result = await author.api('comments.create', { documentId: document.id, anchorText: text, text: body });
      anchors.unshift({ id: result.id, text, author: author.userId });
    }
    assert.deepEqual(await readAnchors(author), anchors);
    const actor = await signIn();
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    // Outline skips fetching comments on documents created in the last ten seconds.
    await expect.poll(() => Date.now() - new Date(document.createdAt).getTime(), { timeout: 15_000 }).toBeGreaterThan(10_000);
    const commentsLoaded = actor.page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/comments.list' && response.ok());
    await actor.page.goto(url.href);
    await commentsLoaded;
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    const paragraphs = fountain.locator('.fountain-editor p');
    const marksFor = ({ id }) => fountain.locator('[data-outline-comment="' + id + '"]');
    async function checkMarks() {
      for (const anchor of anchors) {
        await expect.poll(async () => (await marksFor(anchor).allTextContents()).join('')).toBe(anchor.text);
      }
    }
    await checkMarks();

    report.stage = 'move both comment anchors through a paragraph split and join';
    await paragraphs.last().click();
    await actor.page.keyboard.press('Home');
    for (const _character of prefix) await actor.page.keyboard.press('ArrowRight');
    await actor.page.keyboard.press('Enter');
    await expect(paragraphs).toHaveText([prefix, originalText]);
    await checkMarks();
    await expect.poll(async () => (await read(author)).data.content.length, { timeout: 30_000 }).toBe(3);
    assert.deepEqual(await readAnchors(author), anchors);
    await paragraphs.first().click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.press('Delete');
    try {
      await expect(paragraphs).toHaveText([expected]);
    } catch (error) {
      report.joinStatus = await fountain.locator('output').innerText().catch(() => '');
      report.joinReason = await fountain.locator('output').getAttribute('title').catch(() => '');
      await actor.page.screenshot({ path: join(out, 'comment-join-diagnostic.png') }).catch(() => {});
      throw error;
    }
    const addition = ' Approved after review.';
    await actor.page.keyboard.press('Control+End');
    await actor.page.keyboard.insertText(addition);
    expected += addition;
    await expect(paragraphs).toHaveText([expected]);
    await checkMarks();
    await expect.poll(() => stockParagraphText(editor.locator('p')), { timeout: 20_000 }).toBe(expected);
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    assert.deepEqual(await readAnchors(author), anchors);

    report.stage = 'open the original Outline thread from a Fountain highlight';
    await marksFor(anchors[0]).first().click();
    try {
      const sidebar = actor.page.locator('#comments');
      await expect(sidebar.getByText(message, { exact: true })).toBeVisible({ timeout: 10_000 });
      await expect(sidebar.getByText(siblingMessage, { exact: true })).toBeVisible();
      assert.equal(await sidebar.evaluate((element, [first, second]) =>
        element.textContent.indexOf(first) < element.textContent.indexOf(second), [message, siblingMessage]), true);
    } catch (error) {
      await actor.page.screenshot({ path: join(out, 'comment-thread-diagnostic.png') }).catch(() => {});
      throw error;
    }
    await actor.page.screenshot({ path: join(out, 'fountain-comment-thread.png') });
    report.comments = { overlappingAnchors: anchors, joinedAndEdited: true, openedNativeThread: true };
    await actor.context.close();
  } else if (permissions) {
    report.stage = 'invite distinct workspace members through Outline and sign in through Dex';
    const invited = await author.api('users.invite', {
      invites: [memberAccount, viewerAccount].map(({ email, name, role }) => ({ email, name, role })),
      suppressEmail: true,
    });
    assert.equal(invited.sent.length, 2);
    const collaborator = await signIn(memberAccount);
    const viewer = await signIn(viewerAccount);
    assert.equal(new Set([author.userId, collaborator.userId, viewer.userId]).size, 3);
    const options = { id: document.id };
    const save = { id: document.id, text: 'Unauthorized test edit.' };
    const memberDenied = await collaborator.request('documents.info', options);
    assert.ok([403, 404].includes(memberDenied.status()), 'Private document should be inaccessible before sharing');
    await author.api('documents.add_user', { ...options, userId: collaborator.userId, permission: 'read_write' });
    await author.api('documents.add_user', { ...options, userId: viewer.userId, permission: 'read' });

    report.stage = 'check the installed editor follows separate read and write permissions';
    const url = new URL(document.url, outline);
    url.searchParams.set('editor', 'fountain');
    const bodyFor = view => view.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    const editFor = view => bodyFor(view).getByRole('textbox', { name: 'Fountain document body' });
    for (const view of [collaborator, viewer]) {
      await view.page.goto(url.href);
      await expect(bodyFor(view)).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
      await expect(editFor(view).locator('p')).toHaveText(expected);
    }
    await expect(editFor(collaborator)).toHaveAttribute('contenteditable', 'true');
    await expect(editFor(viewer)).toHaveAttribute('contenteditable', 'false');
    const viewerWrite = await viewer.request('documents.update', save);
    assert.equal(viewerWrite.status(), 403);
    await editFor(viewer).locator('p').click();
    await viewer.page.keyboard.insertText(' READ ONLY PROBE ');
    await expect(editFor(viewer).locator('p')).toHaveText(expected);
    await viewer.page.screenshot({ path: join(out, 'fountain-viewer.png') });

    report.stage = 'save as the collaborator and observe live read-only updates';
    await editFor(collaborator).locator('p').click();
    await collaborator.page.keyboard.press('Control+End');
    const addition = ' Added by the collaborating editor.';
    await collaborator.page.keyboard.insertText(addition);
    expected += addition;
    await expect(editFor(collaborator).locator('p')).toHaveText(expected);
    await expect(editFor(viewer).locator('p')).toHaveText(expected, { timeout: 20_000 });
    await expect(editor.locator('p')).toHaveText(expected, { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    report.permissions = { distinctAccounts: 3, privateReadDenied: memberDenied.status(), viewerWriteDenied: viewerWrite.status(),
      writerSaved: true, viewerReceivedChange: true };

    report.stage = 'downgrade the open collaborator session to view-only';
    await author.api('documents.add_user', { ...options, userId: collaborator.userId, permission: 'read' });
    const downgradedWrite = await collaborator.request('documents.update', save);
    assert.equal(downgradedWrite.status(), 403);
    await expect(editFor(collaborator)).toHaveAttribute('contenteditable', 'false', { timeout: 15_000 });
    await editFor(collaborator).locator('p').click();
    await collaborator.page.keyboard.insertText(' DOWNGRADED PROBE ');
    await expect(editFor(collaborator).locator('p')).toHaveText(expected);
    assert.ok(await hasEdit(author));
    report.permissions.liveDowngrade = true;
    report.permissions.downgradedWriteDenied = downgradedWrite.status();
    await collaborator.context.close();
    await viewer.context.close();
  } else if (compare) {
    report.stage = 'mount Fountain on the authenticated Outline document page';
    const actor = await signIn();
    assert.ok(actor.collaborationToken, 'Expected the collaboration token issued to the browser session');
    const url = new URL(document.url, outline);
    let openSockets = 0, peakSockets = 0;
    const socketPaths = new Set();
    if (mounted) {
      url.searchParams.set('editor', 'fountain');
      actor.page.on('websocket', socket => {
        const path = new URL(socket.url()).pathname;
        socketPaths.add(path);
        if (path !== '/collaboration' && !path.startsWith('/collaboration/')) return;
        peakSockets = Math.max(peakSockets, ++openSockets);
        socket.on('close', () => { openSockets--; });
      });
    }
    await actor.page.goto(url.href);
    if (!mounted) {
      const stock = actor.page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: expected });
      await expect(stock).toBeVisible({ timeout: 20_000 });
      const scriptURL = outline + '/static/fountain-outline-audit.js';
      await actor.page.route(scriptURL, route => route.fulfill({ contentType: 'text/javascript', body: bundle }));
      await actor.page.evaluate(async ({ scriptURL, id, token }) => {
        const script = window.document.createElement('script');
        script.src = scriptURL;
        script.nonce = window.document.querySelector('script[nonce]')?.nonce ?? '';
        await new Promise((resolve, reject) => {
          script.onload = resolve;
          script.onerror = () => reject(new Error('Fountain’s script could not load in the Outline page'));
          window.document.head.append(script);
        });
        const nativeBody = window.document.querySelector('.ProseMirror[contenteditable=true]');
        const host = window.document.createElement('section');
        host.setAttribute('aria-label', 'Fountain editor connected to Outline');
        nativeBody.after(host);
        const service = new URL('/collaboration', location.href);
        service.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        await window.FountainOutline.mountOutlineEditor(host, {
          documentId: id, token, url: service.href, editable: true, nonce: script.nonce,
        });
        // The original instance stays mounted as a host peer. Fountain owns input in this page.
        nativeBody.hidden = true;
      }, { scriptURL, id: document.id, token: actor.collaborationToken });
    }
    const fountain = actor.page.getByRole('region', { name: 'Fountain editor connected to Outline' });
    await expect(fountain).toHaveAttribute('data-fountain-outline-build', report.candidate.buildId);
    if (mounted) await expect(actor.page.locator('.ProseMirror[contenteditable=true]')).toHaveCount(0);
    const body = fountain.locator('.fountain-editor p').last();
    await expect(body).toHaveText(expected);
    const heading = fountain.locator('h2');
    await expect(heading).toHaveText('Checks');
    assert.equal(await heading.evaluate(node => getComputedStyle(node, '::before').content), 'none');

    report.stage = 'type in Fountain and observe the stock peer and persisted Outline record';
    const base = expected;
    const addition = ' Fountain verified the checklist.';
    await body.click();
    await actor.page.keyboard.press('End');
    await actor.page.keyboard.insertText(addition);
    expected += addition;
    await expect(body).toHaveText(expected);
    await expect(editor.locator('p').last()).toHaveText(expected, { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);

    report.stage = 'type in stock and observe the Fountain peer';
    const stockAddition = ' The team approved it.';
    await editor.locator('p').last().click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(stockAddition);
    expected += stockAddition;
    await expect(body).toHaveText(expected, { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);

    report.stage = 'undo and redo independently in Fountain and stock Outline';
    await body.click();
    await actor.page.keyboard.press('Control+z');
    expected = base + stockAddition;
    await expect(body).toHaveText(expected);
    await expect(editor.locator('p').last()).toHaveText(expected, { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    await actor.page.keyboard.press('Control+Shift+z');
    expected = base + addition + stockAddition;
    await expect(body).toHaveText(expected);
    await expect(editor.locator('p').last()).toHaveText(expected, { timeout: 20_000 });

    await editor.locator('p').last().click();
    await author.page.keyboard.press('Control+z');
    expected = base + addition;
    await expect(editor.locator('p').last()).toHaveText(expected);
    await expect(body).toHaveText(expected, { timeout: 20_000 });
    await author.page.keyboard.press('Control+Shift+z');
    expected = base + addition + stockAddition;
    await expect(editor.locator('p').last()).toHaveText(expected);
    await expect(body).toHaveText(expected, { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    report.undoRedo = { fountainKeptStockEdit: true, stockKeptFountainEdit: true, bothRestored: true };

    report.stage = 'split a paragraph in Fountain and observe the stock editor and saved outline';
    const original = (await read(author)).data;
    const followUp = 'Attach the deployment notes.';
    const fountainParagraphs = fountain.locator('.fountain-editor p');
    await body.click();
    await actor.page.keyboard.press('Control+End');
    await actor.page.keyboard.press('Enter');
    await expect(fountainParagraphs).toHaveCount(2);
    await actor.page.keyboard.insertText(followUp);
    await expect(fountainParagraphs).toHaveText([expected, followUp]);
    await expect(editor.locator('p')).toHaveText([expected, followUp], { timeout: 20_000 });
    const split = structuredClone(original);
    split.content.push({ type: 'paragraph', content: [{ type: 'text', text: followUp }] });
    await expect.poll(async () => (await read(author)).data, { timeout: 30_000 }).toEqual(split);
    await actor.page.screenshot({ path: join(out, 'fountain-paragraph-split.png') });

    report.stage = 'join the paragraphs with Backspace and continue typing at the join';
    await actor.page.keyboard.press('Home');
    await actor.page.keyboard.press('Backspace');
    await expect(fountainParagraphs).toHaveText([expected + followUp]);
    await actor.page.keyboard.insertText(' ');
    expected += ' ' + followUp;
    await expect(fountainParagraphs).toHaveText([expected]);
    await expect(editor.locator('p')).toHaveText([expected], { timeout: 20_000 });
    await expect.poll(() => hasEdit(author), { timeout: 30_000 }).toBe(true);
    report.paragraphEditing = { splitSaved: split, joinedInStock: true };
    await actor.page.screenshot({ path: join(out, 'fountain-live-outline.png') });
    report.handover = { fountainToStock: true, stockToFountain: true, sameAccountSeparateBrowserSessions: true };
    if (mounted) {
      report.stage = 'verify connection ownership and lazy loading';
      report.socketPaths = [...socketPaths];
      assert.equal(peakSockets, 1, 'Expected a single live document socket');
      assert.equal(stockRequests.has(fountainAsset), false, 'The stock tab should not download the Fountain editor');
      report.hostMount = { noStockBodyInFountainTab: true, peakDocumentSockets: peakSockets, stockDidNotRequestFountain: true };
    }
    await actor.context.close();
  }
  const beforeRestart = await read(author);
  report.savedBeforeRestart = beforeRestart.data;
  await author.context.close();

  if (mounted) {
    report.stage = 'remove the frontend mount and recreate Outline with stock assets';
    deployment.services.outline.volumes.pop();
    await writeFile(composeFile, JSON.stringify(deployment));
    compose('up', '--detach', '--pull', 'never', '--no-deps', '--force-recreate', 'outline');
  } else {
    report.stage = 'restart Outline and reopen with a fresh authenticated session';
    compose('restart', 'outline');
  }
  await ready();
  const reopened = await signIn();
  assert.equal(reopened.userId, author.userId);
  const saved = await read(reopened);
  report.savedAfterRestart = saved.data;
  assert.equal(saved.collectionId, collection.id);
  assert.deepEqual(saved.data, beforeRestart.data);
  if (templateInsertion) {
    assert.equal(saved.title, report.templates.title);
    assert.equal(saved.templateId, report.templates.templateId);
    report.templates.titleAndContentSurvivedRollback = true;
  }
  if (restoreRevision) {
    assert.deepEqual(saved.data, originalRevision.data);
    assert.deepEqual(revisionRecord(await reopened.api('revisions.info', { id: originalRevision.id })), revisionRecord(originalRevision));
    report.restoreRevision.restoredBodyAndHistorySurvivedRollback = true;
  }
  if (draftPublication) {
    assert.equal(saved.title, report.draftPublication.title);
    assert.ok(saved.publishedAt);
    report.draftPublication.titleBodyAndPublicationSurvivedRollback = true;
  }
  if (comments || createComment || formatting || blockStyles) {
    assert.deepEqual(await readAnchors(reopened), anchors);
    (comments ? report.comments : formatting ? report.formatting : blockStyles ? report.blockStyles : report.commentCreation).anchorsPreservedAfterRollback = true;
  }
  // Capture the native room from this disposable database for adapter tests.
  assert.match(document.id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  const state = compose('exec', '-T', 'postgres', 'psql', '-U', 'outline', '-d', 'outline', '-Atc',
    "SELECT encode(state, 'hex') FROM documents WHERE id = '" + document.id + "'");
  assert.match(state, /^(?:[a-f0-9]{2})+$/i);
  report.nativeRoom = { field: 'default', updateBase64: Buffer.from(state, 'hex').toString('base64') };
  try {
    await expect(reopened.page.getByRole('link', { name: 'Home', exact: true })).toBeVisible({ timeout: 15_000 });
    const url = new URL(document.url, outline);
    if (mounted) url.searchParams.set('editor', 'fountain');
    const response = await reopened.page.goto(url.href);
    assert.equal(response?.status(), 200, 'Expected the saved document route to load');
    const savedParagraph = reopened.page.locator('.ProseMirror p').filter({ hasText: expected });
    if (draftPublication) await expect(reopened.page.locator('[aria-label="Document title"]')).toHaveText(report.draftPublication.title);
    if (comments || createComment || formatting || blockStyles) await expect.poll(() => stockParagraphText(savedParagraph), { timeout: 20_000 }).toBe(expected);
    else await expect(savedParagraph).toHaveText(expected, { timeout: 20_000 });
    if (imagesWorkflow) {
      const reopenedImages = reopened.page.locator('.ProseMirror img[src]');
      await expect(reopenedImages).toHaveCount(2);
      await expect.poll(() => reopenedImages.evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
      report.images.bothLoadedAfterRollback = true;
    }
    if (attachmentsWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.getByText('Handoff checklist.txt', { exact: true })).toBeVisible();
      await expect(stock.locator('embed')).toHaveCount(1);
      await pdfPainted(reopened.page, stock.locator('embed'));
      report.attachments.reopenedAfterRollback = true;
      report.attachments.stockPdfPainted = true;
    }
    if (videosWorkflow) {
      const stockVideos = reopened.page.locator('.ProseMirror video[src]');
      await expect(stockVideos).toHaveCount(2);
      await playVideo(stockVideos.first());
      report.videos.fountainUploadPlayedAfterRollback = true;
    }
    if (linksWorkflow) {
      const link = reopened.page.locator('.ProseMirror').getByRole('link', { name: 'release engineering' });
      await expect(link).toHaveAttribute('href', report.links.persistedHref);
      const { insertedHref, insertedTitle } = report.links.documentPicker;
      await expect(reopened.page.locator('.ProseMirror').getByRole('link', { name: insertedTitle })).toHaveAttribute('href', insertedHref);
      report.links.stockReopenedNativeLink = true;
    }
    if (formatting) {
      await expect(reopened.page.locator('.ProseMirror mark')).toHaveAttribute('data-color', report.formatting.highlight.color);
      report.formatting.highlight.stockReopenedColoredHighlight = true;
    }
    if (noticesWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.locator('.notice-block.tip li')).toHaveText('Verify the release tag.');
      await expect(stock.locator('.notice-block.info p')).toHaveText(['Escalation details.', 'Notify the owner.']);
      report.notices.stockReopenedBothCallouts = true;
    }
    if (togglesWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.locator('.toggle-block')).toHaveCount(4);
      await expect(stock.getByRole('heading', { name: 'Recovery plan' })).toBeVisible();
      await expect(stock.getByText('Notify the release owner.', { exact: true })).toBeHidden();
      report.toggles.stockReopenedNativeSections = true;
    }
    if (mathWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.locator('math-inline .katex')).toHaveCount(2);
      await expect(stock.locator('.math-node:not(math-inline) .katex')).toHaveCount(2);
      report.math.stockReopenedNativeMath = true;
    }
    if (mentionsWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.locator('.mention[data-type=user][data-id="' + report.mentions.personTarget + '"]')).toHaveCount(3);
      await expect(stock.locator('.mention[data-type=document]')).toHaveAttribute('data-id', report.mentions.documentTarget);
      report.mentions.stockReopenedNativeMentions = true;
    }
    if (emojiWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      await expect(stock.locator('[data-name=rocket]')).toHaveText('🚀');
      const images = stock.locator('[data-name="' + report.emoji.customId + '"] img');
      await expect(images).toHaveCount(2);
      for (const image of await images.all()) await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
      report.emoji.stockReopenedNativeEmoji = true;
    }
    if (embedsWorkflow) {
      const stock = reopened.page.locator('.ProseMirror');
      for (const src of report.embeds.frameDestinationsVerifiedWithLocalFixtures)
        await expect(stock.locator('iframe[src="' + src + '"]')).toBeVisible();
      report.embeds.stockReopenedNativeEmbeds = true;
    }
    if (checklistsWorkflow) {
      const checkboxes = reopened.page.locator('.ProseMirror').getByRole('checkbox');
      await expect(checkboxes).toHaveCount(5);
      await expect(checkboxes.first()).toHaveAttribute('aria-checked', 'true');
      report.checklists.stockReopenedNativeChecklist = true;
    }
    if (templateInsertion) {
      report.stage = 'compare template discovery in stock Outline after rollback';
      await expect(reopened.page.locator('.ProseMirror p').filter({ hasText: 'Owner: Sasha. Due: Monday.' })).toBeVisible();
      await expect(reopened.page.locator('.ProseMirror pre')).toContainText('archive --verify');
      await openTemplateMenu(reopened.page);
      await checkTemplateScope(reopened.page, report.templates.title);
      report.templates.stockMenu = { collectionAndWorkspace: true, excludedOtherCollectionAndUnpublished: true };
      await reopened.page.screenshot({ path: join(out, 'stock-template-menu.png') });
      await reopened.page.keyboard.press('Escape');
      await reopened.page.keyboard.press('Escape');
    }
  } catch (error) {
    report.reopened = { path: new URL(reopened.page.url()).pathname,
      text: await reopened.page.locator('body').innerText({ timeout: 1000 }).catch(() => '') };
    await reopened.page.screenshot({ path: join(out, 'reopen-diagnostic.png'), timeout: 4000 }).catch(() => {});
    throw error;
  }
  await reopened.page.screenshot({ path: join(out, 'reopened-stock.png') });
  report.workflow = { authenticated: true, postRestart: true, content: saved.data };
  if (mounted) {
    await expect(reopened.page.locator('[data-fountain-outline-build]')).toHaveCount(0);
    report.rollback = { removedFrontendMount: true, reopenedInStock: true, structuredContentUnchanged: true };
  }
  report.stage = 'complete';
  report.passed = true;
} catch (error) {
  report.error = redact(error);
  if (started) {
    try { report.logs = redact(compose('logs', '--tail', '18', 'outline', 'dex')); } catch { /* Startup may have failed before services were created. */ }
  }
} finally {
  await browser?.close();
  if (started) {
    try { compose('down', '--volumes'); }
    catch (error) { report.cleanupError = redact(error); report.passed = false; }
  }
  for (const temporary of [dexConfig, composeFile]) {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ out, passed: report.passed, stage: report.stage, error: report.error, cleanupError: report.cleanupError }));
  if (!report.passed) process.exitCode = 1;
}
