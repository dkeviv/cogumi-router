import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepOverride } from '../experiments/adaptive/comparison-step.mjs';
import { acceptPhase } from '../lib/activity.mjs';
import { assessCandidates } from '../lib/auto-engine.mjs';
import { loadConfig } from '../lib/config.mjs';
import { effortSharesCache } from '../lib/cost.mjs';
import { completedSince } from '../lib/facts.mjs';

const base = loadConfig({});
const config = {
  ...base,
  cache: { ...base.cache, mode: 'automatic', effortScope: 'shared' },
  models: {
    a: {
      id: 'synthetic-a',
      input: 1,
      cacheRead: 0.1,
      output: 2,
      contextWindow: 100000,
      efforts: ['medium', 'high'],
      billing: 'plan',
      capability: { medium: 2.5, high: 3 },
    },
  },
};
const high = { model: 'a', effort: 'high' };
const checkedMessages = [
  { role: 'assistant', content: [{ type: 'tool_use', id: 'test', name: 'Bash', input: { command: 'npm test' } }] },
  {
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'test', is_error: false, content: [{ type: 'text', text: 'ok' }] }],
  },
];
const facts = {
  contextTokens: 1000,
  historyMeasured: true,
  models: {},
  effort: 'high',
  downAllowed: false,
  checkpoint: completedSince(checkedMessages, 0, 'code'),
  dwellAllowed: true,
  progress: true,
  lastRequest: { tokens: 1000, outputTokens: 10 },
};
const advice = { phase: { choice: 'report', probabilities: { report: 1 } } };
function run(patch = {}) {
  const f = patch.facts ?? facts;
  const cfg = patch.config ?? config;
  return stepOverride({
    state: null,
    goalId: 'synthetic-goal',
    goal: 3,
    incumbent: high,
    config: cfg,
    facts: f,
    advice,
    pin: null,
    recovery: false,
    effortSharesCache,
    acceptPhase,
    candidates: assessCandidates({ config: cfg, facts: f, incumbent: high, now: 0, held: patch.held ?? [] }),
    ...patch,
  });
}
test('a continuing bounded step uses a same-model half-step and restores immediately on an edit', () => {
  const start = run();
  assert.deepEqual(start.route, { model: 'a', effort: 'medium' });
  const end = run({
    state: start.state,
    incumbent: start.route,
    facts: { ...facts, edit: true },
    advice: { phase: { choice: 'produce', probabilities: { produce: 1 } } },
  });
  assert.deepEqual(end.route, high);
  assert.equal(run({ state: end.state }).action, 'policy');
});
for (const [name, patch] of [
  ['direct request', { facts: { ...facts, progress: false } }],
  ['failure', { facts: { ...facts, failure: { signature: 'x' } } }],
  ['pin', { pin: 'high' }],
  ['recovery', { recovery: true }],
  ['uncertain phase', { advice: null }],
  ['held model', { held: ['synthetic-a'] }],
  ['split cache', { config: { ...config, cache: { ...config.cache, effortScope: 'separate' } } }],
  ['unknown cache', { config: { ...config, cache: { ...config.cache, effortScope: 'unknown' } } }],
  ['dwell', { facts: { ...facts, dwellAllowed: false } }],
])
  test(`the step intervention fails closed on ${name}`, () => assert.equal(run(patch).action, 'policy'));
test('a held saved route is never restored and cannot be regranted', () => {
  const start = run();
  const end = run({
    state: start.state,
    incumbent: start.route,
    held: ['synthetic-a'],
    facts: { ...facts, edit: true },
  });
  assert.equal(end.action, 'policy');
  assert.equal(end.route, null);
  assert.equal(run({ state: end.state }).action, 'policy');
});

test('reset defers to policy and revokes even with stale bounded advice', () => {
  const start = run();
  const end = run({ state: start.state, incumbent: start.route, reset: true });
  assert.equal(end.route, null);
  assert.equal(run({ state: end.state }).action, 'policy');
});

test('a saved route becoming inadmissible ends an active lease', () => {
  const start = run();
  const candidates = assessCandidates({ config, facts, incumbent: start.route, now: 0 });
  const saved = candidates.find((c) => c.route.effort === 'high');
  saved.eligible = false;
  const end = run({ state: start.state, incumbent: start.route, candidates });
  assert.equal(end.action, 'policy');
  assert.equal(end.state.revoked, true);
});

test('a direct continuing request may qualify only with explicit continuation evidence', () => {
  const direct = { ...facts, progress: false };
  assert.equal(run({ facts: direct, advice: { ...advice, continuation: 1 } }).action, 'step');
  assert.equal(run({ facts: direct, advice: { ...advice, continuation: 0 } }).action, 'policy');
});
for (const control of ['pin', 'recovery', 'reset'])
  test(`${control} defers restoration to normal policy`, () => {
    const start = run();
    const end = run({ state: start.state, incumbent: start.route, [control]: control === 'pin' ? 'high' : true });
    assert.equal(end.action, 'policy');
    assert.equal(end.route, null);
  });
