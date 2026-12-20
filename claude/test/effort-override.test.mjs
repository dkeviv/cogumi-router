import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindEffort } from '../lib/effort-override.mjs';

const config = {
  models: { alpha: { id: 'model-a', efforts: ['low', 'high', 'max'] } },
  cache: { mode: 'explicit', effortScope: 'shared' },
};

test('binds one supported adjacent effort to the last served model', () => {
  assert.deepEqual(bindEffort(config, { model: 'model-a', effort: 'high' }, 'down'), {
    model: 'alpha',
    id: 'model-a',
    from: 'high',
    effort: 'low',
    cache: 'shared',
  });
});

test('does not guess missing, numeric, or unsupported served effort', () => {
  for (const effort of [null, undefined, 42, 'medium']) {
    assert.equal(bindEffort(config, { model: 'model-a', effort }, 'up'), null);
  }
});

test('does not wrap at either end or bind an unknown model', () => {
  assert.equal(bindEffort(config, { model: 'model-a', effort: 'max' }, 'up'), null);
  assert.equal(bindEffort(config, { model: 'model-a', effort: 'low' }, 'down'), null);
  assert.equal(bindEffort(config, { model: 'model-b', effort: 'high' }, 'up'), null);
});

test('refuses ambiguous catalog aliases for the served physical model', () => {
  const ambiguous = { ...config, models: { ...config.models, beta: { id: 'model-a', efforts: ['high', 'max'] } } };
  assert.equal(bindEffort(ambiguous, { model: 'model-a', effort: 'high' }, 'up'), null);
});

test('reports separate, disabled and unknown cache behavior without promising a hit', () => {
  for (const [mode, effortScope, expected] of [
    ['explicit', 'separate', 'separate'],
    ['disabled', 'shared', 'disabled'],
    ['explicit', 'unknown', 'unknown'],
  ]) {
    const result = bindEffort({ ...config, cache: { mode, effortScope } }, { model: 'model-a', effort: 'high' }, 'up');
    assert.equal(result.cache, expected);
  }
});

test('matches dated snapshots in either direction, and rejects snapshot alias ambiguity', () => {
  const c = { ...config, models: { alpha: { id: 'claude-haiku-4-5', efforts: ['low', 'high'] } } };
  assert.equal(bindEffort(c, { model: 'claude-haiku-4-5-20251001', effort: 'low' }, 'up')?.model, 'alpha');
  const reverse = { ...c, models: { alpha: { ...c.models.alpha, id: 'claude-haiku-4-5-20251001' } } };
  assert.equal(bindEffort(reverse, { model: 'claude-haiku-4-5', effort: 'low' }, 'up')?.model, 'alpha');
  const ambiguous = { ...c, models: { ...c.models, beta: reverse.models.alpha } };
  assert.equal(bindEffort(ambiguous, { model: 'claude-haiku-4-5', effort: 'low' }, 'up'), null);
});

test('names the cache by the served model’s own policy, not the profile’s', () => {
  const models = { alpha: { ...config.models.alpha, cache: { effortScope: 'separate' } } };
  assert.equal(bindEffort({ ...config, models }, { model: 'model-a', effort: 'high' }, 'down')?.cache, 'separate');
});
