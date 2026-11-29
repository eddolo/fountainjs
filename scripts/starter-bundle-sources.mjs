import assert from 'node:assert/strict';
import { globSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

function recordFountainModule(modules, installed, base, source) {
  if (!/(?:^|\/)node_modules\/fountainjs-editor\//.test(source.replaceAll('\\', '/'))) return;
  const resolved = realpathSync(resolve(base, source));
  const local = relative(installed, resolved);
  assert(local && !local.startsWith('..') && !isAbsolute(local),
    'Browser bundle includes FountainJS from outside the installed candidate: ' + resolved);
  modules.add(local.replaceAll('\\', '/'));
}

// An installed tarball can match the checkout while the bundler resolves an
// older copy from an ancestor project. Audit the inputs to the served JS.
export function bundledFountainModules(outputDirectory, installedPackage) {
  const modules = new Set();
  const installed = realpathSync(installedPackage);
  for (const file of globSync('**/*.js.map', { cwd: outputDirectory })) {
    const path = resolve(outputDirectory, file);
    const map = JSON.parse(readFileSync(path, 'utf8'));
    for (const source of map.sources) {
      recordFountainModule(modules, installed, resolve(dirname(path), map.sourceRoot ?? ''), source);
    }
  }
  assert(modules.size, 'No FountainJS modules found in the browser bundle source maps.');
  return [...modules].sort();
}

// Angular's esbuild report records actual resolved inputs and emitted bytes.
// Its composed source maps can also refer to original files outside the package.
export function bundledAngularFountainModules(project, installedPackage) {
  const modules = new Set();
  const installed = realpathSync(installedPackage);
  const { outputs } = JSON.parse(readFileSync(resolve(project, 'dist/stats.json'), 'utf8'));
  for (const [file, output] of Object.entries(outputs)) {
    if (!file.endsWith('.js')) continue;
    for (const [source, input] of Object.entries(output.inputs)) {
      if (input.bytesInOutput > 0) recordFountainModule(modules, installed, project, source);
    }
  }
  assert(modules.has('dist/angular/index.js') && modules.has('dist/angular/forms.js'),
    'The Angular bundle did not use both installed FountainJS Angular entries.');
  return [...modules].sort();
}
