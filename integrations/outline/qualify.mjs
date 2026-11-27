import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashOutlineFrontend } from './frontend-identity.mjs';
import { outlineImage, outlineRevision } from './pin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const audit = fileURLToPath(new URL('audit-stock.mjs', import.meta.url));
const [candidatePath, ...options] = process.argv.slice(2);
assert.ok(candidatePath && !candidatePath.startsWith('--') && options.every(option => option === '--resume'),
  'Usage: node integrations/outline/qualify.mjs <candidate-directory> [--resume]');
const candidate = resolve(candidatePath);
const identity = JSON.parse(await readFile(join(candidate, 'identity.json'), 'utf8'));
assert.match(identity.buildId, /^[a-f0-9]{64}$/);
assert.match(identity.source, /^[a-f0-9]{40}$/);
assert.equal(identity.outlineImage, outlineImage);
assert.equal(identity.outlineRevision, outlineRevision);
assert.equal(await hashOutlineFrontend(join(candidate, 'app')), identity.frontendSHA256);

const installed = { 'handover.fountainToStock': true, 'handover.stockToFountain': true,
  'hostMount.noStockBodyInFountainTab': true, 'hostMount.peakDocumentSockets': 1,
  'hostMount.stockDidNotRequestFountain': true, 'paragraphEditing.joinedInStock': true };
const journeys = [
  { id: 'installed-chromium', engine: 'chromium', checks: installed },
  { id: 'permissions', flag: '--permissions', checks: { 'permissions.distinctAccounts': 3, 'permissions.privateReadDenied': 403,
    'permissions.viewerWriteDenied': 403, 'permissions.writerSaved': true, 'permissions.viewerReceivedChange': true,
    'permissions.liveDowngrade': true, 'permissions.downgradedWriteDenied': 403 } },
  { id: 'range-edits', flag: '--range-edits', checks: { 'rangeEdits.backwardSelection': true,
    'rangeEdits.deletedAndUndone': true, 'rangeEdits.replacementSavedWithMarks': true } },
  { id: 'comments', flag: '--comments', checks: { 'comments.joinedAndEdited': true, 'comments.openedNativeThread': true } },
  { id: 'paste', flag: '--paste', checks: { 'paste.plainBlankLinePreserved': true, 'paste.plainUndoRedo': true, 'paste.richListAndMarksSaved': true } },
  { id: 'draft-publication', flag: '--draft-publication', checks: { 'draftPublication.publishedInOutline': true,
    'draftPublication.bodyUndoIndependent': true, 'draftPublication.titleBodyAndPublicationSurvivedRollback': true } },
  { id: 'restore-revision', flag: '--restore-revision', checks: { 'restoreRevision.restoredNativeRevision': true,
    'restoreRevision.undoRedo': true, 'restoreRevision.restoredBodyAndHistorySurvivedRollback': true } },
  { id: 'tables', flag: '--tables', checks: { 'tables.liveStockCellEdit': true, 'tables.exactStructuredSave': true } },
  { id: 'templates', flag: '--templates', checks: { 'templates.promptsTypedAndPasted': true, 'templates.promptUndoRedo': true,
    'templates.indentedCodeEditedWithoutChangingNativeType': true, 'templates.titleAndContentSurvivedRollback': true } },
  { id: 'installed-firefox', engine: 'firefox', checks: installed },
  { id: 'installed-webkit', engine: 'webkit', checks: installed },
];
const output = join(root, 'artifacts', 'outline-qualification', identity.buildId.slice(0, 12));
const filename = join(output, 'qualification.json');
await mkdir(output, { recursive: true });
let completed = [];
if (options.includes('--resume')) {
  try {
    const previous = JSON.parse(await readFile(filename, 'utf8'));
    assert.deepEqual(previous.candidate, identity);
    completed = previous.journeys;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
const results = [];
const sharedChecks = { 'rollback.removedFrontendMount': true, 'rollback.reopenedInStock': true,
  'rollback.structuredContentUnchanged': true };

async function writeProgress() {
  const report = { candidate: identity, cases: journeys.length,
    passed: results.length === journeys.length && results.every(result => result.status === 'passed'), journeys: results };
  await writeFile(filename + '.tmp', JSON.stringify(report, null, 2) + '\n');
  await rename(filename + '.tmp', filename);
}

async function observe(journey, path, exitCode) {
  const report = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(report.candidate, identity);
  const engine = journey.engine ?? 'chromium';
  const receipt = relative(root, path).replaceAll('\\', '/');
  if (report.stage === 'launch requested browser' && !report.browser) {
    return { id: journey.id, engine, status: 'needs environment verification', receipt, error: report.error };
  }
  if (exitCode || !report.passed) {
    return { id: journey.id, engine, status: 'failed', receipt, stage: report.stage, error: report.error ?? report.cleanupError };
  }
  assert.equal(report.engine, engine);
  assert.ok(report.browser);
  assert.equal(report.stage, 'complete');
  for (const [key, value] of Object.entries({ ...sharedChecks, ...journey.checks })) {
    const actual = key.split('.').reduce((object, name) => object?.[name], report);
    assert.deepEqual(actual, value, 'Missing expected evidence for ' + key);
  }
  assert.deepEqual(report.savedBeforeRestart, report.savedAfterRestart);
  return { id: journey.id, engine, browser: report.browser, status: 'passed', receipt };
}

async function run(journey) {
  const args = [audit, '--mounted', candidate, '--engine', journey.engine ?? 'chromium'];
  if (journey.flag) args.push(journey.flag);
  const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  let stdout = '';
  child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
  const code = await new Promise((resolveExit, reject) => {
    child.once('error', reject);
    child.once('close', code => resolveExit(code ?? 1));
  });
  const result = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
  const path = join(result.out, 'report.json');
  try { return await observe(journey, path, code); }
  catch (error) {
    return { id: journey.id, engine: journey.engine ?? 'chromium', status: 'failed',
      receipt: relative(root, path).replaceAll('\\', '/'), error: error.message };
  }
}

for (const journey of journeys) {
  const previous = completed.find(result => result.id === journey.id && result.status === 'passed');
  process.stdout.write(journey.id + '\n');
  let result;
  try {
    if (previous) {
      try { result = await observe(journey, join(root, previous.receipt), 0); }
      catch { /* An absent or inconsistent receipt needs a fresh run. */ }
    }
    result ??= await run(journey);
  } catch (error) {
    result = { id: journey.id, engine: journey.engine ?? 'chromium', status: 'failed', error: error.message };
  }
  results.push(result);
  await writeProgress();
  console.log('  ' + result.status + (result.receipt ? ' ' + result.receipt : '') + (result.error ? ' ' + result.error.split('\n')[0] : ''));
}
console.log(relative(root, filename));
if (results.some(result => result.status !== 'passed')) process.exitCode = 1;
