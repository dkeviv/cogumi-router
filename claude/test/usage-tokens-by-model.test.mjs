import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS } from '../lib/config.mjs';
import { usageOf } from '../lib/ui/model/usage.mjs';
import { breakdownOf } from '../lib/ui/model/usage-breakdown.mjs';
import { emptyUsage, periodRange, recordUsage, replyEntry, summarize } from '../lib/usage.mjs';
import { recorder } from './harness.mjs';
import { NOW, SESSION, STORE } from './usage-fixtures.mjs';

const view = (props = {}) => ({
  mode: 'auto',
  phase: 'routed',
  credentials: { jev: null },
  tab: 'usage',
  nativeModel: 'claude-opus-5-5',
  nativeEffort: 'xhigh',
  usageSession: SESSION,
  usageStore: STORE,
  usagePeriod: 'session',
  ...props,
});
const modelOf = (props = {}) =>
  usageOf({ config: DEFAULTS, view: view(props), usage: null, actions: recorder().actions, now: NOW });
const summary = () => summarize(SESSION, periodRange('session', NOW));
const SHORT = 'input 4.4K · cache read 3.2K · output 40';

test('every model row carries the observed input, cache-read and output token counts', () => {
  const got = modelOf({ usageGroup: 'model' });
  const opus = got.breakdown.rows.find((row) => row.name.text === 'Opus 5.5');
  assert.deepEqual(opus.tokens, {
    input: 4400,
    cacheRead: 3200,
    output: 40,
    text: SHORT,
  });
  const totals = got.breakdown.rows.reduce(
    (sum, row) => ({
      input: sum.input + row.tokens.input,
      cacheRead: sum.cacheRead + row.tokens.cacheRead,
      output: sum.output + row.tokens.output,
    }),
    { input: 0, cacheRead: 0, output: 0 },
  );
  assert.deepEqual(totals, {
    input: summary().observed.inputTokens,
    cacheRead: summary().observed.cacheReadTokens,
    output: summary().observed.outputTokens,
  });
  assert.equal(modelOf().breakdown.rows[0].tokens, undefined);
});

test('opening a model row shows all three counts without counting cache reads twice', () => {
  const opened = modelOf({ usageGroup: 'model', usageOpen: 'model:claude-opus-5-5' });
  const row = opened.breakdown.rows.find((one) => one.name.text === 'Opus 5.5');
  assert.equal(row.note.text.includes(SHORT), true);
  assert.equal(row.tokens.input, 4400);
  assert.equal(row.tokens.cacheRead, 3200);
  assert.equal(row.tokens.output, 40);
  assert.equal(row.tokens.input, row.tokens.cacheRead + 1200);
});

test('an unpaired reply keeps its observed tokens while its dollar comparison is unavailable', () => {
  const unpaired = recordUsage(
    emptyUsage(),
    [
      replyEntry({
        at: NOW,
        mode: 'cost',
        activity: 'code',
        tier: 'low',
        route: 'claude-haiku-5-5@high',
        yours: 'claude-sonnet-5-5',
        reply: null,
        replies: {},
        observedUsd: 0.42,
        usage: { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 200, output_tokens: 10 },
      }),
    ],
    { now: NOW },
  );
  const got = modelOf({ usageGroup: 'model', usageSession: unpaired });
  const row = got.breakdown.rows.find((one) => one.name.text === 'Haiku 5.5');
  assert.deepEqual(row.tokens, {
    input: 1100,
    cacheRead: 800,
    output: 10,
    text: 'input 1.1K · cache read 800 · output 10',
  });
  assert.deepEqual(row.diff, { text: '—', tone: 'muted' });
});

test('a historical row without token counts says unavailable instead of showing zero', () => {
  const full = summary();
  const cells = structuredClone(full.observed.cells);
  const key = Object.keys(cells).find((one) => one.includes('|claude-opus-5-5@'));
  assert.ok(key);
  cells[key][7] = undefined;
  const without = { ...full, observed: { ...full.observed, cells } };
  const actions = recorder().actions;
  const got = breakdownOf(view({ usageGroup: 'model' }), actions, without, true, 'api');
  const row = got.rows.find((one) => one.name.text === 'Opus 5.5');
  assert.equal(row.tokens, null);
  const opened = breakdownOf(
    view({ usageGroup: 'model', usageOpen: 'model:claude-opus-5-5' }),
    actions,
    without,
    true,
    'api',
  );
  assert.match(opened.rows.find((one) => one.name.text === 'Opus 5.5').note.text, /token usage unavailable/);
});
