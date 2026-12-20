import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessCandidates, selectTarget } from '../lib/auto-engine.mjs';
import { ACTIVITIES, loadConfig } from '../lib/config.mjs';
import { T0 } from './helpers.mjs';

const route = (model) => ({ model, effort: null });
const allActivities = (rating) => Object.fromEntries(ACTIVITIES.map((activity) => [activity, rating]));
const spec = (id, capability, billing = 'plan', input = 1) => ({
  id,
  input,
  cacheRead: input / 10,
  output: input * 2,
  contextWindow: 100_000,
  efforts: [],
  billing,
  capability: { default: capability },
});

function fixture({ creditRatings = allActivities(2.5), pressure = false } = {}) {
  const base = loadConfig({});
  const config = {
    ...base,
    models: {
      credit: spec('credit', creditRatings, 'credits'),
      weakPlan: spec('weak-plan', { ...allActivities(2.5), code: 2, debug: 2 }),
      matchingPlan: spec('matching-plan', allActivities(2.5)),
      capped: spec('capped', allActivities(3), 'credits', 3000),
    },
    cache: { ...base.cache, mode: 'disabled' },
    policy: { ...base.policy, cashCapUsd: 2 },
  };
  const facts = {
    contextTokens: 1000,
    historyMeasured: true,
    models: {},
    effort: null,
    downAllowed: true,
    dwellAllowed: true,
    planPressure: pressure,
    lastRequest: { tokens: 1000, outputTokens: 0 },
  };
  const candidates = assessCandidates({
    config,
    facts,
    now: T0,
    incumbent: route('outside-catalog'),
    activity: 'plan',
  });
  return { candidates, facts };
}

const target = (candidates, extra = {}) =>
  selectTarget({
    candidates,
    demand: 3,
    mode: 'balanced',
    ...extra,
  });

test('only the plan with 2.5 capability in every activity replaces the strongest below-demand credit route', () => {
  const { candidates } = fixture();
  const result = target(candidates);
  assert.deepEqual(result.route, route('matchingPlan'));
  assert.equal(result.reason, 'plan-equivalent');
  assert.equal(result.outcome, 'cash-capped');
  assert.deepEqual(result.capped, route('capped'));
});

test('headroom and escalation exclude the fallback even when the incumbent is ineligible', () => {
  const { candidates } = fixture();
  for (const flags of [{ headroom: true }, { escalation: true }]) {
    const result = target(candidates, flags);
    assert.deepEqual(result.route, route('credit'));
    assert.notEqual(result.reason, 'plan-equivalent');
  }
});

test('an unknown credit activity rating and later plan pressure retain the credit fallback', () => {
  const missingDebug = { plan: 2.5, code: 2.5 };
  const { candidates } = fixture({ creditRatings: missingDebug });
  assert.notEqual(target(candidates).reason, 'plan-equivalent');

  const pressured = fixture({ pressure: true });
  assert.notEqual(target(pressured.candidates, { planPressure: true }).reason, 'plan-equivalent');
});
