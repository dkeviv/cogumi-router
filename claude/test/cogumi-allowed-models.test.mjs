import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  aliasFor,
  allowedModelsEffort,
  allowedModelsSource,
  allowedSubagentEffort,
  allowedSubagentPairs,
  applyAllowedModels,
  chooseAllowedSubagentPair,
  validateAllowedModels,
} from '../lib/allowed-models.mjs';
import { assessCandidates } from '../lib/auto-engine.mjs';
import { loadConfig } from '../lib/config.mjs';

const contract = JSON.parse(readFileSync(new URL('../../shared/auto-contract.json', import.meta.url), 'utf8'));

const claudeAllowed = [
  { model: 'haiku', effort: 'medium', capability: 0 },
  { model: 'haiku', effort: 'high', capability: 1 },
  { model: 'sonnet', effort: 'medium', capability: 2 },
  { model: 'opus', effort: 'high', capability: 3 },
];

test('the shared allowedModels contract cases agree with the Claude validator', () => {
  assert.ok(contract.allowedModelsCases.length > 0);
  for (const item of contract.allowedModelsCases) {
    test(item.name, () => {
      if (item.valid) assert.doesNotThrow(() => validateAllowedModels(item.allowedModels));
      else assert.throws(() => validateAllowedModels(item.allowedModels));
    });
  }
});

test('validateAllowedModels accepts a valid Claude list and copies it', () => {
  const given = structuredClone(claudeAllowed);
  const got = validateAllowedModels(given);
  assert.deepEqual(got, claudeAllowed);
  assert.notEqual(got, given);
});

test('applyAllowedModels seeds capability from allowed pairs only', () => {
  const config = loadConfig();
  applyAllowedModels(config, claudeAllowed);
  assert.deepEqual(config.models.haiku.capability, { medium: 0, high: 1 });
  assert.deepEqual(config.models.sonnet.capability, { medium: 2 });
  assert.deepEqual(config.models.opus.capability, { high: 3 });
});

test('applyAllowedModels excludes models outside the list in every mode', () => {
  const config = loadConfig();
  applyAllowedModels(config, claudeAllowed);
  for (const alias of ['fable']) {
    assert.deepEqual(config.models[alias].autoUse, { cost: 'never', balanced: 'never', quality: 'never' });
  }
  assert.equal(config.models.haiku.autoUse, undefined);
});

test('applyAllowedModels accepts a model id and reports the alias', () => {
  const config = loadConfig();
  assert.equal(aliasFor(config, 'claude-haiku-5-5'), 'haiku');
  assert.equal(aliasFor(config, 'haiku'), 'haiku');
  assert.equal(aliasFor(config, 'no-such-model'), null);
  applyAllowedModels(config, [{ model: 'claude-haiku-5-5', effort: 'medium', capability: 0 }]);
  assert.deepEqual(config.models.haiku.capability, { medium: 0 });
  assert.deepEqual(config.models.haiku.autoUse, undefined);
});

test('applyAllowedModels refuses an unknown model', () => {
  assert.throws(() => applyAllowedModels(loadConfig(), [{ model: 'nope-1', effort: 'medium', capability: 0 }]), {
    message: /allowedModels\[0\]\.model is not a models key or a model id/,
  });
});

test('applyAllowedModels refuses an effort the model does not accept', () => {
  const config = loadConfig();
  config.models.haiku.efforts = ['medium'];
  assert.throws(() => applyAllowedModels(config, [{ model: 'haiku', effort: 'high', capability: 0 }]), {
    message: /is not accepted by its model/,
  });
});

test('allowedModelsSource gates a session model outside the list', () => {
  const config = loadConfig();
  assert.equal(allowedModelsSource(config, 'claude-opus-5-5'), true, 'no list: no gate');
  applyAllowedModels(config, claudeAllowed);
  assert.equal(allowedModelsSource(config, 'claude-haiku-5-5'), true);
  assert.equal(allowedModelsSource(config, 'haiku'), true);
  assert.equal(allowedModelsSource(config, 'claude-sonnet-5-5'), true);
  assert.equal(allowedModelsSource(config, 'claude-fable-5-2'), false);
});

test('loadConfig applies allowedModels to auto routing', () => {
  const config = loadConfig({ userFile: { routingEngine: 'auto', allowedModels: claudeAllowed } });
  assert.equal(config.routingEngine, 'auto');
  assert.deepEqual(config.models.haiku.capability, { medium: 0, high: 1 });
  assert.deepEqual(config.models.fable.autoUse, { cost: 'never', balanced: 'never', quality: 'never' });
  assert.deepEqual(config.allowedModels, claudeAllowed);
});

test('loadConfig validates allowedModels in table mode but does not change the models', () => {
  const base = loadConfig();
  const config = loadConfig({ userFile: { routingEngine: 'table', allowedModels: claudeAllowed } });
  assert.deepEqual(config.models, base.models);
  assert.deepEqual(config.allowedModels, claudeAllowed);
});

test('loadConfig rejects an invalid allowedModels list', () => {
  assert.throws(
    () =>
      loadConfig({
        userFile: { routingEngine: 'auto', allowedModels: [{ model: 'haiku', effort: 'high', capability: 4 }] },
      }),
    /allowedModels\[0\]\.capability/,
  );
});

test('loadConfig rejects a model the router does not know and out-of-order capabilities', () => {
  assert.throws(
    () =>
      loadConfig({
        userFile: { routingEngine: 'auto', allowedModels: [{ model: 'nope-1', effort: 'medium', capability: 0 }] },
      }),
    /not a models key or a model id/,
  );
  assert.throws(
    () =>
      loadConfig({
        userFile: {
          routingEngine: 'auto',
          allowedModels: [
            { model: 'haiku', effort: 'medium', capability: 2 },
            { model: 'haiku', effort: 'high', capability: 1 },
          ],
        },
      }),
    /allowedModels\[1\]\.capability/,
  );
});

test('loadConfig keeps native auto routing when allowedModels is absent', () => {
  const config = loadConfig({ userFile: { routingEngine: 'auto' } });
  assert.deepEqual(config.allowedModels, []);
  assert.equal(config.models.haiku.capability.medium, 0);
});

test('autoModelAllowed refuses a model outside allowedModels in every routing mode', async () => {
  const { autoModelAllowed } = await import('../lib/route.mjs');
  const config = loadConfig({ userFile: { routingEngine: 'auto', allowedModels: claudeAllowed } });
  assert.equal(autoModelAllowed(config, 'claude-opus-5-5', 'balanced'), true);
  assert.equal(autoModelAllowed(config, 'haiku', 'balanced'), true);
  for (const mode of ['cost', 'balanced', 'quality'])
    assert.equal(autoModelAllowed(config, 'claude-fable-5-2', mode), false);
});

import { CONFIG, drain, harness, start, step } from './harness.mjs';

const startConfig = JSON.stringify({
  routingEngine: 'auto',
  allowedModels: [
    { model: 'haiku', effort: 'medium', capability: 0 },
    { model: 'sonnet', effort: 'high', capability: 2 },
  ],
});

test('a session on a model outside allowedModels starts manual at session start', async () => {
  const h = harness();
  h.files.set(CONFIG, startConfig);
  h.model('claude-opus-5-5');
  await start(h);
  assert.equal(h.view().mode, 'manual');
});

test('a session on an allowed model starts auto', async () => {
  const h = harness();
  h.files.set(CONFIG, startConfig);
  h.model('claude-haiku-5-5');
  await start(h);
  assert.equal(h.view().mode, 'auto');
});

test('a saved auto mode on a model outside allowedModels starts manual', async () => {
  const preferences = new Map([['mode:s1', 'auto']]);
  const h = harness({}, preferences);
  h.files.set(CONFIG, startConfig);
  h.model('claude-opus-5-5');
  await start(h);
  assert.equal(h.view().mode, 'manual');
});

import { answering, JEV_KEY } from './harness.mjs';
import { jevResponse } from './helpers.mjs';

test('a pinned Auto turn routes through the allowedModels capability ladder', async () => {
  const h = harness(JEV_KEY);
  h.files.set(
    CONFIG,
    JSON.stringify({
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'haiku', effort: 'high', capability: 1 },
        { model: 'sonnet', effort: 'high', capability: 2 },
        { model: 'opus', effort: 'high', capability: 3 },
      ],
      policy: { reviewEveryRequests: 0 },
    }),
  );
  answering(h, jevResponse('high', { high: 1 }));
  h.model('claude-haiku-5-5');
  await start(h);
  await h.event('command.run', { command: 'router', args: 'pin high' });
  await drain(h.step({ ...step, turnId: 't2' }));

  assert.equal(h.view().mode, 'auto');
  assert.equal(h.requests[0].model, 'claude-opus-5-5');
  assert.equal(h.requests[0].effort, 'high');
});

import { applyRoutingPatch } from '../lib/project-routing.mjs';

test('a routing patch that turns on Auto seeds allowedModels', () => {
  const base = loadConfig({ userFile: { routingEngine: 'table', allowedModels: claudeAllowed } });
  const next = applyRoutingPatch(base, { routingEngine: 'auto' });
  assert.deepEqual(next.models.haiku.capability, { medium: 0, high: 1 });
  assert.deepEqual(next.models.fable.autoUse, { cost: 'never', balanced: 'never', quality: 'never' });
});

test('a routing patch can replace allowedModels and its ratings', () => {
  const base = loadConfig({ userFile: { routingEngine: 'auto', allowedModels: claudeAllowed } });
  const next = applyRoutingPatch(base, {
    allowedModels: [{ model: 'haiku', effort: 'medium', capability: 0 }],
  });
  assert.deepEqual(next.allowedModels, [{ model: 'haiku', effort: 'medium', capability: 0 }]);
  assert.deepEqual(next.models.haiku.capability, { medium: 0 });
  assert.deepEqual(next.models.sonnet.autoUse, { cost: 'never', balanced: 'never', quality: 'never' });
});

test('/router on does not route a session model outside allowedModels', async () => {
  const h = harness(JEV_KEY);
  h.files.set(
    CONFIG,
    JSON.stringify({
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'sonnet', effort: 'high', capability: 2 },
      ],
      policy: { reviewEveryRequests: 0 },
    }),
  );
  h.model('claude-opus-5-5');
  await start(h);
  assert.equal(h.view().mode, 'manual');
  await h.event('command.run', { command: 'router', args: 'on' });
  assert.equal(h.view().mode, 'auto');
  const answers = answering(h, jevResponse('high', { high: 1 }));
  await drain(h.step({ ...step, model: 'claude-opus-5-5', turnId: 't2' }));
  assert.equal(h.requests.at(-1).model, 'claude-opus-5-5');
  assert.equal(answers.length, 0);
});

test('a saved auto mode on a table engine is left alone despite allowedModels', async () => {
  const preferences = new Map([['mode:s1', 'auto']]);
  const h = harness({}, preferences);
  h.files.set(CONFIG, JSON.stringify({ routingEngine: 'table', allowedModels: claudeAllowed }));
  h.model('claude-opus-5-5');
  await start(h);
  assert.equal(h.view().mode, 'auto');
});

test('alias and id duplicates of the same model/effort are refused', () => {
  assert.throws(
    () =>
      applyAllowedModels(loadConfig(), [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'claude-haiku-5-5', effort: 'medium', capability: 2 },
      ]),
    /duplicate allowed model\/effort pair/,
  );
  assert.throws(
    () =>
      applyAllowedModels(loadConfig(), [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'sonnet', effort: 'high', capability: 1 },
        { model: 'claude-haiku-5-5', effort: 'high', capability: 2 },
      ]),
    /more than one block/,
  );
});

test('an effort outside allowedModels is not an eligible Auto candidate', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [{ model: 'haiku', effort: 'medium', capability: 0 }],
    },
  });
  const facts = {
    contextTokens: 1000,
    historyMeasured: true,
    models: {},
    effort: null,
    downAllowed: true,
    dwellAllowed: true,
    lastRequest: { tokens: 1000, outputTokens: 0 },
  };
  const candidates = assessCandidates({
    config,
    incumbent: { model: 'haiku', effort: 'medium' },
    facts,
    now: new Date('2026-09-22T10:00:00Z'),
  });
  const high = candidates.find((candidate) => candidate.route.model === 'haiku' && candidate.route.effort === 'high');
  assert.ok(high);
  assert.equal(high.eligible, false);
  assert.equal(allowedModelsEffort(config, 'claude-haiku-5-5', 'high'), false);
  assert.equal(allowedModelsEffort(config, 'haiku', 'high'), false);
  assert.equal(allowedModelsEffort(config, 'haiku', 'medium'), true);
  assert.equal(allowedModelsEffort(loadConfig(), 'claude-haiku-5-5', 'max'), true, 'no list: no effort gate');
});

test('allowedSubagentPairs resolves the list to aliases and model ids', () => {
  const config = loadConfig();
  config.allowedModels = claudeAllowed;
  assert.deepEqual(
    allowedSubagentPairs(config).map(({ alias, model, effort, capability }) => [alias, model, effort, capability]),
    [
      ['haiku', 'claude-haiku-5-5', 'medium', 0],
      ['haiku', 'claude-haiku-5-5', 'high', 1],
      ['sonnet', 'claude-sonnet-5-5', 'medium', 2],
      ['opus', 'claude-opus-5-5', 'high', 3],
    ],
  );
  assert.deepEqual(allowedSubagentPairs(loadConfig()), []);
});

test('chooseAllowedSubagentPair picks the smallest pair meeting demand, then the strongest', () => {
  const pairs = [
    { alias: 'a', model: 'a', effort: 'low', capability: 0 },
    { alias: 'b', model: 'b', effort: 'low', capability: 2 },
    { alias: 'c', model: 'c', effort: 'high', capability: 2 },
    { alias: 'd', model: 'd', effort: 'high', capability: 3 },
  ];
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'micro' }).alias, 'a');
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'low' }).alias, 'b', 'a capability gap takes the next pair');
  assert.equal(
    chooseAllowedSubagentPair(pairs, { choice: 'medium' }).alias,
    'c',
    'the lower tier used the first equal pair',
  );
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'high' }).alias, 'd');
  assert.equal(chooseAllowedSubagentPair(pairs, null).alias, 'a');
  assert.equal(
    chooseAllowedSubagentPair(pairs.slice(0, 1), { choice: 'high' }).alias,
    'a',
    'no fitting pair reuses strongest',
  );
  assert.equal(chooseAllowedSubagentPair([], { choice: 'high' }), null);
});

test('chooseAllowedSubagentPair builds the full demand ladder before choosing a tier', () => {
  const pairs = [
    { alias: 'one', model: 'one', effort: 'low', capability: 1 },
    { alias: 'two', model: 'two', effort: 'low', capability: 2 },
  ];
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'micro' }).alias, 'one');
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'low' }).alias, 'two', 'micro already used the lower pair');
  assert.equal(chooseAllowedSubagentPair(pairs, { choice: 'high' }).alias, 'two', 'the strongest pair repeats');
  const tied = [
    { alias: 'first', model: 'first', effort: 'low', capability: 2 },
    { alias: 'second', model: 'second', effort: 'low', capability: 2 },
  ];
  assert.equal(
    chooseAllowedSubagentPair(tied, { choice: 'micro' }).alias,
    'first',
    'equal capability keeps list order',
  );
});

test('allowedSubagentEffort clamps to an allowed effort and ignores an unlisted model', () => {
  const config = loadConfig();
  config.allowedModels = claudeAllowed;
  assert.equal(allowedSubagentEffort(config, 'claude-haiku-5-5', 'high'), 'high');
  assert.equal(allowedSubagentEffort(config, 'haiku', 'low'), 'high', 'unlisted effort becomes the allowed ceiling');
  assert.equal(allowedSubagentEffort(config, 'claude-haiku-5-5', undefined), 'high');
  assert.equal(allowedSubagentEffort(config, 'claude-fable-5-2', 'high'), null, 'unlisted model has no ceiling');
  assert.equal(allowedSubagentEffort(loadConfig(), 'claude-haiku-5-5', 'low'), null, 'no list: leave effort alone');
});
