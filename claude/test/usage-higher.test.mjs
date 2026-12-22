import assert from 'node:assert/strict';
import test from 'node:test';
import { higherModelOf } from '../lib/ui/model/usage-higher.mjs';

const summary = (whatIf, extra = {}) => ({
  replies: 2,
  routedUsd: 2,
  observed: { uncomparedReplies: 0 },
  whatIf,
  ...extra,
});

test('the higher-model default is the costliest fully covered candidate', () => {
  const got = higherModelOf(summary({ haiku: [2, 1], sonnet: [2, 4], opus: [2, 6] }), null);
  assert.equal(got.model, 'opus');
  assert.equal(got.costliest, 'opus');
  assert.equal(got.automatic, true);
  assert.equal(got.actualUsd, 2);
  assert.equal(got.higherUsd, 6);
  assert.equal(got.differenceUsd, -4);
  assert.ok(Math.abs(got.differencePct - -400 / 6) < 1e-10);
  assert.deepEqual(got.candidates, [
    { id: 'opus', usd: 6 },
    { id: 'sonnet', usd: 4 },
    { id: 'haiku', usd: 1 },
  ]);
});

test('an explicit candidate wins, and an unknown choice falls back to auto', () => {
  const whatIf = { haiku: [2, 1], sonnet: [2, 4], opus: [2, 6] };
  const chosen = higherModelOf(summary(whatIf), 'sonnet');
  assert.equal(chosen.model, 'sonnet');
  assert.equal(chosen.costliest, 'opus');
  assert.equal(chosen.automatic, false);
  assert.equal(chosen.differenceUsd, -2);

  const explicitTop = higherModelOf(summary(whatIf), 'opus');
  assert.equal(explicitTop.model, 'opus');
  assert.equal(explicitTop.automatic, false);

  const stale = higherModelOf(summary(whatIf), 'retired-model');
  assert.equal(stale.model, 'opus');
  assert.equal(stale.automatic, true);
});

test('equal candidates are ordered by model id', () => {
  const got = higherModelOf(summary({ zebra: [2, 3], alpha: [2, 3] }), null);
  assert.equal(got.model, 'alpha');
  assert.equal(got.automatic, true);
  assert.deepEqual(
    got.candidates.map((candidate) => candidate.id),
    ['alpha', 'zebra'],
  );
});

test('missing, partial or incomparable What-if coverage has no comparison', () => {
  assert.equal(higherModelOf(summary(undefined), null), null);
  assert.equal(higherModelOf(summary({ opus: [1, 6], sonnet: [1, 2] }), null), null);
  assert.equal(higherModelOf(summary({ opus: [2, Number.NaN] }), null), null);
  assert.equal(higherModelOf(summary({ opus: [2, 6] }, { observed: { uncomparedReplies: 1 } }), null), null);
  assert.equal(higherModelOf(summary({ opus: [2, 6] }, { replies: 0 }), null), null);
});

test('a covered candidate survives a partial candidate for another model', () => {
  const got = higherModelOf(summary({ opus: [1, 6], sonnet: [2, 3] }), null);
  assert.equal(got.model, 'sonnet');
  assert.deepEqual(got.candidates, [{ id: 'sonnet', usd: 3 }]);
});

test('zero costs keep the arithmetic and only a zero higher amount removes the percentage', () => {
  const noHigher = higherModelOf(summary({ opus: [2, 0] }, { routedUsd: 1.5 }), null);
  assert.equal(noHigher.higherUsd, 0);
  assert.equal(noHigher.differenceUsd, 1.5);
  assert.equal(noHigher.differencePct, null);

  const noActual = higherModelOf(summary({ opus: [2, 3] }, { routedUsd: 0 }), null);
  assert.equal(noActual.differenceUsd, -3);
  assert.equal(noActual.differencePct, -100);
});

test('a much cheaper chosen model keeps a true percentage and mixed native models are irrelevant', () => {
  const got = higherModelOf(
    summary({ haiku: [2, 1], sonnet: [2, 4] }, { routedUsd: 5, yours: { haiku: 1, sonnet: 1 } }),
    'haiku',
  );
  assert.equal(got.model, 'haiku');
  assert.equal(got.differenceUsd, 4);
  assert.equal(got.differencePct, 400);
  assert.equal(got.automatic, false);
});
