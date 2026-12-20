import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateReplay, replayAuto, replayTable } from '../lib/replay.mjs';
import { TRACE_PREFIX, usableTrace } from '../lib/replay-trace.mjs';
import { answering, drain, shadowHarness, step, traceOf } from './harness.mjs';
import { jevResponse, toolResult, user } from './helpers.mjs';

test('an unanswered route switch cannot reuse the prior passing checkpoint in Shadow replay', async () => {
  const h = shadowHarness({
    activityRouting: 'off',
    policy: { reviewEveryRequests: 0, minDwellRequests: 0, downgradeVotes: 1 },
  });
  await h.event('session.start', { cwd: '/fixture' });

  answering(h, jevResponse('low', { low: 1 }));
  h.messages(async () => [user('Synthetic task')]);
  await h.event('turn.start', { turnId: 't1', text: 'Synthetic task' });
  await drain(h.step({ ...step, turnId: 't1' }));
  await h.event('turn.complete', { turnId: 't1' });
  assert.equal(h.loop().switchedAt.historyCursor, 1);

  answering(h, jevResponse('high', { high: 1 }));
  const checked = [
    user('Synthetic task'),
    { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'npm test' } }] },
    toolResult('passed'),
    user('Continue the same task'),
  ];
  h.messages(async () => checked);
  await h.event('turn.start', { turnId: 't2', text: 'Continue the same task' });
  const controller = new AbortController();
  const interrupted = h.step({ ...step, turnId: 't2' }, {}, controller.signal);
  await interrupted.next();
  controller.abort();
  await drain(interrupted);
  await h.event('turn.complete', { turnId: 't2' });

  answering(h, jevResponse('low', { low: 1 }, 1));
  h.messages(async () => [...checked, user('Continue once more')]);
  await h.event('turn.start', { turnId: 't3', text: 'Continue once more' });
  await drain(h.step({ ...step, turnId: 't3' }));
  assert.equal(h.loop().decision.reason, 'downgrade-held');
  await h.event('turn.complete', { turnId: 't3' });
  const trace = traceOf(h);
  const switchOp = trace.events
    .flatMap((event) => event.operations ?? [])
    .filter((op) => op.kind === 'choose')
    .at(-1);
  assert.ok(switchOp);
  assert.equal(switchOp.replacedHistory, undefined);
  assert.equal(usableTrace(trace), true);
  const replay = evaluateReplay([{ version: 1, sessions: { [`${TRACE_PREFIX}s1`]: trace } }]);
  assert.deepEqual(replay.fidelity.mismatches, []);
  const auto = replayAuto(trace, replayTable(trace).rows);
  assert.equal(auto.at(-1).pair.model, auto[1].pair.model);
  assert.equal(auto.at(-1).reason, 'downgrade-held');
});
