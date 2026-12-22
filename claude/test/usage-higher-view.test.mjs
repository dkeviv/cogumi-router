import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS } from '../lib/config.mjs';
import { renderPanel } from '../lib/panel.mjs';
import { usageOf } from '../lib/ui/model/usage.mjs';
import { higherViewOf } from '../lib/ui/model/usage-higher.mjs';
import { initialView } from '../lib/view.mjs';
import { controls, ELEMENTS, recorder, screen } from './harness.mjs';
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
const modelOf = (props = {}, actions = recorder().actions) =>
  usageOf({ config: DEFAULTS, view: view(props), usage: null, actions, now: NOW });
const render = (props = {}, { columns = 100, actions = recorder().actions } = {}) =>
  renderPanel(ELEMENTS, DEFAULTS, view(props), null, actions, { columns, now: NOW });
const allText = (tree) => screen(tree).join('\n');

test('Usage exposes the costliest higher-model comparison by default', () => {
  const higher = modelOf().higher;
  assert.equal(higher.title, 'Higher model');
  assert.equal(higher.model, 'Opus 5.5');
  assert.equal(higher.automatic, true);
  assert.deepEqual(higher.amounts, [
    { label: 'Est. cost incurred', value: '≈$4.30' },
    { label: 'Cost with higher model', value: '≈$9.00' },
  ]);
  assert.deepEqual(higher.difference, { text: '−$4.70 (−52%) vs higher model', tone: 'success' });
  assert.equal(higher.note, 'same tokens · list-price estimate · main thread');
  assert.equal(higher.choice.label, 'Compare with');
  assert.equal(higher.choice.value, '');
  assert.deepEqual(
    higher.choice.options.map((option) => [option.value, option.label]),
    [
      ['', 'Auto — costliest (Opus 5.5)'],
      ['claude-opus-5-5', 'Opus 5.5'],
      ['claude-sonnet-5-5', 'Sonnet 5.5'],
      ['claude-haiku-5-5', 'Haiku 5.5'],
    ],
  );
});

test('an explicit baseline is used, an invalid one is auto, and picking edits only the view action', () => {
  const chosen = modelOf({ usageBaseline: 'claude-sonnet-5-5' }).higher;
  assert.equal(chosen.model, 'Sonnet 5.5');
  assert.equal(chosen.automatic, false);
  assert.equal(chosen.choice.value, 'claude-sonnet-5-5');
  assert.equal(chosen.difference.text, '−$1.10 (−20%) vs higher model');

  const stale = modelOf({ usageBaseline: 'removed-model' }).higher;
  assert.equal(stale.model, 'Opus 5.5');
  assert.equal(stale.automatic, true);
  assert.equal(stale.choice.value, '');

  const { calls, actions } = recorder();
  const choice = modelOf({}, actions).higher.choice;
  choice.pick('claude-sonnet-5-5');
  choice.pick('');
  assert.deepEqual(calls, [
    ['usageBaseline', 'claude-sonnet-5-5'],
    ['usageBaseline', null],
  ]);
});

test('an incomplete comparison does not show a higher-model block', () => {
  const partial = structuredClone(SESSION);
  for (const day of Object.values(partial.days)) for (const pair of Object.values(day.whatIf)) pair[0] = 19;
  assert.equal(modelOf({ usageSession: partial }).higher, null);

  const zero = structuredClone(SESSION);
  for (const day of Object.values(zero.days)) for (const pair of Object.values(day.whatIf)) pair[1] = 0;
  const free = modelOf({ usageSession: zero }).higher;
  assert.equal(free.difference.text, '+$4.30 vs higher model');
  assert.equal(free.difference.text.includes('%'), false);
});

test('terminal Usage shows the amounts, difference, model and selector at wide and narrow widths', () => {
  for (const columns of [100, 60]) {
    const text = allText(render({}, { columns }));
    for (const words of [
      'Higher model',
      'Est. cost incurred',
      '≈$4.30',
      'Cost with higher model',
      '≈$9.00',
      'Opus 5.5',
      '−$4.70 (−52%) vs higher model',
      'same tokens · list-price estimate · main thread',
      'Auto — costliest (Opus 5.5)',
    ])
      assert.ok(text.includes(words), `${columns} cols missing ${JSON.stringify(words)} in\n${text}`);
  }
});

test('without Select, terminal offers the next comparison and wraps back to auto', () => {
  const { Select: _select, ...withoutSelect } = ELEMENTS;
  const { calls, actions } = recorder();
  const tree = renderPanel(withoutSelect, DEFAULTS, view(), null, actions, { columns: 100, now: NOW });
  const next = controls(tree).find((control) => control.key === 'usage-baseline-next');
  assert.ok(next, 'no fallback comparison button');
  assert.equal(next.label, 'Next: Opus 5.5');
  next.onPress();
  assert.deepEqual(calls, [['usageBaseline', 'claude-opus-5-5']]);
  assert.equal(
    controls(tree).some((control) => control.key === 'usage-baseline'),
    false,
  );

  const last = renderPanel(withoutSelect, DEFAULTS, view({ usageBaseline: 'claude-haiku-5-5' }), null, actions, {
    columns: 100,
    now: NOW,
  });
  const wrap = controls(last).find((control) => control.key === 'usage-baseline-next');
  assert.ok(wrap, 'no wrap comparison button');
  assert.equal(wrap.label, 'Next: Auto — costliest (Opus 5.5)');
  wrap.onPress();
  assert.deepEqual(calls.at(-1), ['usageBaseline', null]);
});

test('the view starts with an automatic baseline', () => {
  assert.equal(initialView('claude-opus-5-5').usageBaseline, null);
});

test('displayed amounts and percentage are derived from rounded cents', () => {
  const actions = recorder().actions;
  const summary = (actual, higher) => ({
    replies: 1,
    routedUsd: actual,
    whatIf: { candidate: [1, higher] },
    observed: { uncomparedReplies: 0 },
  });
  const shown = (actual, higher) => higherViewOf({}, summary(actual, higher), actions, 'api');

  const rounded = shown(1.004, 2.006);
  assert.deepEqual(
    rounded.amounts.map((amount) => amount.value),
    ['≈$1.00', '≈$2.01'],
  );
  assert.equal(rounded.difference.text, '−$1.01 (−50%) vs higher model');

  const tiny = shown(1, 1.004);
  assert.deepEqual(
    tiny.amounts.map((amount) => amount.value),
    ['≈$1.00', '≈$1.00'],
  );
  assert.equal(tiny.difference.text, '$0.00 vs higher model');
});
