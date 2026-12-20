import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeEvidence } from '../lib/route-evidence.mjs';

const candidate = (model, extra = {}) => ({
  route: { model, effort: null },
  billing: 'plan',
  capability: 2,
  eligible: true,
  reasons: [],
  incumbent: false,
  ...extra,
});

test('evidence retains target, incumbent and blocked routes within a bounded list', () => {
  const candidates = Array.from({ length: 20 }, (_, i) => candidate(`m${i}`));
  candidates[18] = candidate('m18', { eligible: false, reasons: ['cash-cap'], secret: 'do not copy' });
  candidates[19] = candidate('m19', { incumbent: true });
  const result = routeEvidence(
    candidates,
    { route: { model: 'm17', effort: null }, requirement: 2 },
    { dwellAllowed: false, downAllowed: false, planPressure: true, prompt: 'private' },
  );
  assert.ok(result.candidates.length < candidates.length);
  assert.equal(result.omitted, candidates.length - result.candidates.length);
  assert.ok(result.candidates.some((c) => c.model === 'm17' && c.target));
  assert.ok(result.candidates.some((c) => c.model === 'm19' && c.incumbent));
  assert.ok(result.candidates.some((c) => c.model === 'm18' && c.reasons.includes('cash-cap')));
  assert.equal(result.checkpoint, 'waiting');
  assert.equal(result.dwellAllowed, false);
  assert.equal(result.planPressure, true);
  assert.doesNotMatch(JSON.stringify(result), /private|secret|do not copy/);
});

test('open checkpoint follows the actual downAllowed input', () => {
  const result = routeEvidence([], { route: null }, { dwellAllowed: true, downAllowed: true, planPressure: false });
  assert.equal(result.checkpoint, 'open');
  assert.equal(result.omitted, 0);
});

test('auto reports each proposal without persisting its evidence', async () => {
  const { autoRoute } = await import('../lib/auto-route.mjs');
  const { loadConfig } = await import('../lib/config.mjs');
  const { emptyLoop } = await import('../lib/route.mjs');
  const config = { ...loadConfig({}), routingEngine: 'auto' };
  const nativeModel = Object.values(config.models)[0].id;
  const seen = [];
  const input = {
    nativeModel,
    now: 0,
    advice: null,
    pin: null,
    facts: { turnKey: 'one', contextTokens: 1000, models: {}, effort: null, downAllowed: false, planPressure: true },
    onEvidence: (e) => seen.push(e),
  };
  const first = autoRoute(config, emptyLoop(config, nativeModel), input);
  autoRoute(config, first, input, { continuation: true });
  assert.equal(seen.length, 2);
  assert.equal(seen[1].checkpoint, 'waiting');
  assert.equal(seen[1].planPressure, true);
  assert.ok(seen[1].candidates.length > 0);
  assert.equal(JSON.stringify(first).includes('checkpoint'), false);
});
