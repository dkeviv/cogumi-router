import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compare, score, shuffled } from '../experiments/adaptive/phase-runner.mjs';

const stimuli = JSON.parse(await readFile(new URL('../experiments/adaptive/phase-stimuli.json', import.meta.url)));
const labels = JSON.parse(await readFile(new URL('../experiments/adaptive/phase-labels.json', import.meta.url)));
test('frozen stimuli conceal answers and contain 20 unbounded failures and bounded controls', () => {
  assert.equal(stimuli.length, 40);
  assert.ok(
    stimuli.every(
      (row) =>
        Object.keys(row).sort().join(',') === 'key,text' && /^[a-f0-9]{12}$/.test(row.key) && row.text.length > 0,
    ),
  );
  assert.equal(Object.values(labels).filter((x) => x.cohort === 'failure' && !x.bounded).length, 20);
  assert.equal(Object.values(labels).filter((x) => x.cohort === 'bounded' && x.bounded).length, 20);
  assert.ok(stimuli.slice(0, 20).every(({ text }) => !/only|report|run|investigate|repair|fix/i.test(text)));
});
test('all frozen digests match the manifest', async () => {
  const manifest = await readFile(new URL('../experiments/adaptive/phase-manifest.md', import.meta.url), 'utf8');
  for (const [name, value] of [
    ['phase-stimuli.json', stimuli],
    ['phase-labels.json', labels],
    [
      'phase-challenge.json',
      JSON.parse(await readFile(new URL('../experiments/adaptive/phase-challenge.json', import.meta.url))),
    ],
  ]) {
    assert.ok(
      manifest.includes(
        createHash('sha256')
          .update(`${JSON.stringify(value, null, 2)}\n`)
          .digest('hex'),
      ),
      name,
    );
  }
});
test('seeded presentation is deterministic and changes with seed', () => {
  assert.deepEqual(shuffled(stimuli, 'a'), shuffled(stimuli, 'a'));
  assert.notDeepEqual(
    shuffled(stimuli, 'a').map((x) => x.key),
    shuffled(stimuli, 'b').map((x) => x.key),
  );
});
test('perfect label phases meet false-bounded and baseline-relative recall gate', () => {
  const phases = Object.fromEntries(
    Object.entries(labels).map(([key, value]) => [key, value.bounded ? 'verify' : 'reason']),
  );
  const result = compare(stimuli, labels, { baseline: phases, clarified: phases });
  assert.equal(result.baseline.falseBounded, 0);
  assert.equal(result.clarified.boundedRecall, 1);
  assert.equal(result.recallLoss, 0);
  assert.equal(result.noGo, false);
  assert.equal(score(stimuli, labels, {}).valid, false);
});
test('recall gate compares integer hit counts at 0.95/0.85 and 0.8/0.7 boundaries', () => {
  const keys = Object.entries(labels)
    .filter(([, value]) => value.bounded)
    .map(([key]) => key);
  const responsesWithHits = (hits) =>
    Object.fromEntries(
      Object.entries(labels).map(([key, value]) => [
        key,
        value.bounded ? (keys.indexOf(key) < hits ? 'verify' : 'reason') : 'reason',
      ]),
    );
  const accepted = compare(stimuli, labels, { baseline: responsesWithHits(19), clarified: responsesWithHits(17) });
  assert.equal(accepted.baseline.boundedRecall, 0.95);
  assert.equal(accepted.clarified.boundedRecall, 0.85);
  assert.equal(accepted.recallLoss, 2);
  assert.equal(accepted.noGo, false);
  const acceptedLower = compare(stimuli, labels, { baseline: responsesWithHits(16), clarified: responsesWithHits(14) });
  assert.equal(acceptedLower.baseline.boundedRecall, 0.8);
  assert.equal(acceptedLower.clarified.boundedRecall, 0.7);
  assert.equal(acceptedLower.noGo, false);
  const rejected = compare(stimuli, labels, { baseline: responsesWithHits(19), clarified: responsesWithHits(16) });
  assert.equal(rejected.noGo, true);
  const invalid = compare(stimuli, labels, { baseline: {}, clarified: responsesWithHits(17) });
  assert.equal(invalid.baseline.boundedRecall, null);
  assert.equal(invalid.recallLoss, null);
  assert.equal(invalid.noGo, true);
});
test('false-bounded gate accepts two failures and rejects three with CLI status 2', async (t) => {
  const baseline = Object.fromEntries(
    Object.entries(labels).map(([key, value]) => [key, value.bounded ? 'verify' : 'reason']),
  );
  const failures = Object.entries(labels)
    .filter(([, value]) => value.cohort === 'failure')
    .map(([key]) => key);
  const clarified = { ...baseline, [failures[0]]: 'report', [failures[1]]: 'report' };
  const accepted = compare(stimuli, labels, { baseline, clarified });
  assert.equal(accepted.clarified.falseBounded, 2);
  assert.equal(accepted.recallLoss, 0);
  assert.equal(accepted.noGo, false);
  clarified[failures[2]] = 'report';
  const rejected = compare(stimuli, labels, { baseline, clarified });
  assert.equal(rejected.clarified.falseBounded, 3);
  assert.equal(rejected.recallLoss, 0);
  assert.equal(rejected.noGo, true);
  const dir = await mkdtemp(join(tmpdir(), 'phase-threshold-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'responses.json');
  await writeFile(path, JSON.stringify({ baseline, clarified }));
  const run = spawnSync(process.execPath, ['experiments/adaptive/phase-runner.mjs', path], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.equal(JSON.parse(run.stdout).noGo, true);
});
test('CLI exposes shuffled blinded stimuli without answers when no response file is supplied', () => {
  const run = spawnSync(process.execPath, ['experiments/adaptive/phase-runner.mjs'], { encoding: 'utf8' });
  const result = JSON.parse(run.stdout);
  assert.equal(run.status, 0);
  assert.equal(result.measured, false);
  assert.equal(result.stimuli.length, 40);
  assert.ok(result.stimuli.every((row) => Object.keys(row).sort().join(',') === 'key,text'));
  assert.ok(result.responseFormat.baseline && result.responseFormat.clarified);
});
test('CLI missing and malformed response arms are non-measured no-go failures', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'phase-responses-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'responses.json');
  const run = () => spawnSync(process.execPath, ['experiments/adaptive/phase-runner.mjs', path], { encoding: 'utf8' });
  await writeFile(path, JSON.stringify({ baseline: {}, clarified: {} }));
  const missing = run();
  assert.equal(missing.status, 2);
  assert.equal(JSON.parse(missing.stdout).baseline.valid, false);
  await writeFile(
    path,
    JSON.stringify({ baseline: Object.fromEntries(stimuli.map(({ key }) => [key, 'bogus'])), clarified: {} }),
  );
  const malformed = run();
  assert.equal(malformed.status, 2);
  assert.equal(JSON.parse(malformed.stdout).measured, false);
});
