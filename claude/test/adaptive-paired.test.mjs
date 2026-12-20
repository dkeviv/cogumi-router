import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(new URL('../experiments/adaptive/paired-manifest.json', import.meta.url)));
test('paired manifest defines 12 tasks and bounded design-only execution', () => {
  assert.equal(manifest.tasks.length, 12);
  assert.ok(manifest.tasks.every((task) => task.scenario && task.acceptance));
  assert.equal(manifest.arms.length * manifest.tasks.length, manifest.caps.totalArmRuns);
  assert.equal(manifest.spendCeiling.executionAllowed, false);
  assert.equal(manifest.spendCeiling.unknownPriceBlocks, true);
  assert.equal(manifest.providerCalls, 0);
});
test('manifest cost ceiling is derived from its catalog and caps', () => {
  const { catalogExample, attemptsPerArm, totalArmRuns, tokensPerAttempt } = manifest.caps;
  const prices = Object.values(catalogExample.rates).flatMap((rate) => [rate.input, rate.output]);
  const maxInput = Math.max(...Object.values(catalogExample.rates).map((rate) => rate.input));
  const maxOutput = Math.max(...Object.values(catalogExample.rates).map((rate) => rate.output));
  const base =
    totalArmRuns *
    attemptsPerArm *
    ((tokensPerAttempt.input * maxInput) / 1e6 +
      (tokensPerAttempt.output * maxOutput) / 1e6 +
      catalogExample.cacheWriteUpperBoundPerAttemptUsd);
  const computed = Math.ceil(base * 1.2 * 100) / 100;
  assert.ok(prices.length > 0);
  assert.equal(computed, manifest.spendCeiling.usd);
});
test('seeded frozen order matches the manifest rule', () => {
  const key = (task, arm) => createHash('sha256').update(`${manifest.seed}:${task}:${arm}`).digest('hex');
  const order = (task) => [...manifest.arms].sort((a, b) => key(task, a).localeCompare(key(task, b)));
  assert.deepEqual(order('T01'), ['fixed-capable', 'baseline-auto', 'candidate', 'fixed-efficient']);
});
