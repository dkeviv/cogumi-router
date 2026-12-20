import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateReplay, replayTable } from '../lib/replay.mjs';
import { TRACE_PREFIX, traceConfig, traceEvent } from '../lib/replay-trace.mjs';
import { drain, shadowHarness, step, traceOf } from './harness.mjs';
import { jevResponse, user } from './helpers.mjs';

const glm = {
  id: 'glm-5.4[1m]',
  input: 1,
  output: 2,
  cacheRead: 0.1,
  contextWindow: 1_000_000,
  billing: 'credits',
  efforts: ['high', 'max'],
};

test('fallback projection preserves valid chains in initial and config snapshots without leaking malformed values', () => {
  const config = {
    models: { opus: { efforts: ['high'] }, glm, sonnet: { efforts: ['high'] } },
    fallbacks: {
      opus: ['glm@max', 'sonnet', '/secret/path', 'glm@/secret', 'glm@max@bad', 42],
      '/secret/source': ['glm'],
    },
  };
  for (const type of ['initial', 'config']) {
    const event = traceEvent({ type, at: 1, configured: config, config, loop: {} });
    for (const snapshot of [event.config, event.configured])
      assert.deepEqual(snapshot.fallbacks, { opus: ['glm@max', 'sonnet'] });
    assert.equal(JSON.stringify(event).includes('/secret'), false);
  }
  assert.equal(Object.hasOwn(traceConfig({}), 'fallbacks'), false);
});

test('a held chain target in no tier survives a real hook trace and replays', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-22T10:00:00Z') });
  const h = shadowHarness(
    { models: { glm }, fallbacks: { opus: ['glm@max', 'sonnet'] } },
    new Map(),
    jevResponse('high', { high: 1 }, 0, { code: 1 }, 'produce'),
  );
  await h.event('session.start', { cwd: '/fixture' });
  await h.event('turn.start', { turnId: 't1', text: 'Synthetic task' });
  h.messages(async () => [user('Synthetic task')]);
  await drain(h.step({ ...step, turnId: 't1' }, { usage: undefined }));
  await h.event('classic.StopFailure', { hook_event_name: 'StopFailure', error: 'overloaded' });
  await h.event('turn.complete', { turnId: 't1' });
  await h.event('turn.start', { turnId: 't2', text: 'Synthetic task' });
  await drain(h.step({ ...step, turnId: 't2' }));
  await h.event('turn.complete', { turnId: 't2' });
  const record = traceOf(h);
  const request = record.events.find((e) => e.type === 'request' && e.turn === 2);
  assert.equal(request.model, glm.id);
  assert.equal(request.effort, 'max');
  assert.deepEqual(replayTable(record).mismatches, []);
});

test('history coverage requires an explicitly verified initial snapshot', () => {
  const record = { version: 3, startedAt: 1, updatedAt: 1, active: false, incomplete: [], lostWrites: 0, events: [] };
  const result = evaluateReplay([{ version: 1, sessions: { [`${TRACE_PREFIX}missing`]: record } }]);
  assert.equal(result.coverage.historyCompatibility.verifiedSessions, 0);
  assert.equal(result.coverage.historyCompatibility.unverifiedLegacySessions, 1);
  assert.equal(result.coverage.exportCohort.usableSessions, 0);
});

test('history coverage counts only explicitly verified headers, including legacy and false markers', async () => {
  const h = shadowHarness();
  await h.event('session.start', { cwd: '/fixture' });
  await h.event('turn.start', { turnId: 'fresh', text: 'Synthetic task' });
  h.messages(async () => [user('Synthetic task')]);
  await drain(h.step({ ...step, turnId: 'fresh' }));
  await h.event('turn.complete', { turnId: 'fresh' });
  const fresh = traceOf(h);
  const legacy = structuredClone(fresh);
  delete legacy.events[0].historyVerified;
  const denied = structuredClone(fresh);
  denied.events[0].historyVerified = false;
  const result = evaluateReplay([
    {
      version: 1,
      sessions: {
        [`${TRACE_PREFIX}fresh`]: fresh,
        [`${TRACE_PREFIX}legacy`]: legacy,
        [`${TRACE_PREFIX}denied`]: denied,
      },
    },
  ]);
  assert.deepEqual(result.coverage.historyCompatibility, { verifiedSessions: 1, unverifiedLegacySessions: 2 });
});
