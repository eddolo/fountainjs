import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { hashOutlineFrontend, sha256 } from './frontend-identity.mjs';
import { outlineImage, outlineRevision } from './pin.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const repository = resolve(directory, '../..');
const reference = resolve(process.argv[2] ?? join(repository, '../outline-reference-1.13.0'));
const root = join(repository, 'artifacts', 'outline-host');
const marker = 'FOUNTAIN_OUTLINE_HOST_BUILD';
const commit = cwd => execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
assert.equal(commit(reference), outlineRevision, 'Check out the pinned Outline revision first');
const source = commit(repository);

await mkdir(root, { recursive: true });
const scratch = await mkdtemp(join(root, 'input-'));
const output = await mkdtemp(join(root, 'candidate-'));
try {
  execFileSync('git', ['-c', 'core.autocrlf=false', 'archive', '--format=tar',
    '--output=' + join(scratch, 'outline-source.tar'), outlineRevision], { cwd: reference });
  for (const name of ['FountainDocumentBody.tsx', 'fountain-outline.d.mts', 'host-overlay.mjs']) {
    await copyFile(join(directory, name), join(scratch, name));
  }
  const result = await build({
    configFile: false, logLevel: 'warn',
    define: { __FOUNTAIN_OUTLINE_BUILD__: JSON.stringify(marker) },
    build: { write: false, lib: { entry: join(directory, 'surface.js'), formats: ['es'] },
      rollupOptions: { external: ['yjs', 'katex'], output: { codeSplitting: false } } },
  });
  const outputs = Array.isArray(result) ? result.flatMap(item => item.output) : result.output;
  assert.ok(outputs.length === 1 && outputs[0].type === 'chunk',
    'Expected one host bundle using Outline’s Yjs instance');
  const bundle = outputs[0].code;
  assert.equal(bundle.split(marker).length, 2, 'Expected one Fountain build marker');
  const buildId = sha256(bundle);
  const code = bundle.replace(marker, buildId);
  await writeFile(join(scratch, 'fountain-outline.mjs'), code);

  execFileSync('docker', ['run', '--rm', '--pull', 'never', '--network', 'none', '--cpus', '2',
    '--user', '0', '--env', 'CI=1', '--workdir', '/opt/outline',
    '--mount', `type=bind,src=${scratch},dst=/input,readonly`,
    '--mount', `type=bind,src=${output},dst=/output`, '--entrypoint', 'sh', outlineImage, '-ec',
    'tar -xf /input/outline-source.tar\nnode /input/host-overlay.mjs\nnode node_modules/vite/bin/vite.js build --logLevel warn\ncp -a build/app /output/app',
  ], { stdio: 'inherit', timeout: 300_000 });
  const frontendSHA256 = await hashOutlineFrontend(join(output, 'app'));
  const identity = { buildId, bundleSHA256: sha256(code), frontendSHA256, source, outlineImage, outlineRevision };
  await writeFile(join(output, 'identity.json'), JSON.stringify(identity, null, 2) + '\n');
  console.log(JSON.stringify({ output, buildId, frontendSHA256 }));
} catch (error) {
  assert.equal(dirname(resolve(output)), resolve(root));
  await rm(output, { recursive: true, force: true });
  throw error;
} finally {
  assert.equal(dirname(resolve(scratch)), resolve(root));
  await rm(scratch, { recursive: true, force: true });
}
