import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { outlineImage } from './pin.mjs';

const out = fileURLToPath(new URL('../../artifacts/outline-candidate', import.meta.url));
const entry = fileURLToPath(new URL('./browser.js', import.meta.url));
const repository = fileURLToPath(new URL('../..', import.meta.url));
const marker = 'FOUNTAIN_OUTLINE_UNSTAMPED_BUILD';
const hash = value => createHash('sha256').update(value).digest('hex');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000 }).trim();

await mkdir(out, { recursive: true });
const scratch = await mkdtemp(join(out, 'deps-'));
try {
  const modules = join(scratch, 'node_modules');
  await mkdir(modules);
  const container = docker('create', '--pull', 'never', outlineImage);
  try {
    for (const name of ['@hocuspocus/provider', '@hocuspocus/common', '@lifeomic/attempt', 'yjs', 'y-protocols', 'lib0', 'isomorphic.js']) {
      const destination = join(modules, name);
      await mkdir(dirname(destination), { recursive: true });
      docker('cp', '-L', container + ':/opt/outline/node_modules/' + name, destination);
    }
  } finally {
    docker('rm', '-v', container);
  }

  const hostRequire = createRequire(join(scratch, 'stub.cjs'));
  const fromOutline = name => hostRequire.resolve(name);
  const providerRoot = join(modules, '@hocuspocus', 'provider');
  const providerPackage = JSON.parse(await readFile(join(providerRoot, 'package.json'), 'utf8'));
  if (providerPackage.version !== '1.1.3') throw new Error('Unexpected provider in the pinned Outline image');
  const provider = providerPackage.module ? join(providerRoot, providerPackage.module) : fromOutline('@hocuspocus/provider');
  const result = await build({
    configFile: false, logLevel: 'warn',
    define: { __FOUNTAIN_OUTLINE_BUILD__: JSON.stringify(marker) },
    resolve: { alias: [
      { find: /^@hocuspocus\/provider$/, replacement: provider },
      { find: /^yjs$/, replacement: join(dirname(fromOutline('yjs/package.json')), 'dist/yjs.mjs') },
    ] },
    build: { write: false, lib: { entry, name: 'FountainOutline', formats: ['iife'] } },
  });
  const outputs = Array.isArray(result) ? result.flatMap(item => item.output) : result.output;
  const bundle = outputs.find(item => item.type === 'chunk' && item.isEntry)?.code;
  if (!bundle || bundle.split(marker).length !== 2) throw new Error('Expected one browser bundle with an identity marker');
  const buildId = hash(bundle);
  const code = bundle.replace(marker, buildId);
  const identity = { buildId, bundleSHA256: hash(code), outlineImage,
    source: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim() };
  await writeFile(join(out, 'fountain-outline.js'), code);
  await writeFile(join(out, 'identity.json'), JSON.stringify(identity, null, 2) + '\n');
  console.log('Built Outline collaboration candidate ' + buildId.slice(0, 12));
} finally {
  if (dirname(resolve(scratch)) !== resolve(out)) throw new Error('Unexpected Outline build scratch path');
  await rm(scratch, { recursive: true, force: true });
}
