import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../lib/config.mjs';
import { allowedMax, allowedModelRows, setAllowedCapability, setAllowedMax } from '../lib/ui/model/allowed.mjs';
import { routeDraftOf, routingChanges } from '../lib/ui/model/draft.mjs';

test('allowed model rows carry max and every eligible effort', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'haiku', effort: 'high', capability: 1 },
      ],
    },
  });
  const haiku = allowedModelRows(config, config.allowedModels).find((row) => row.name === 'haiku');
  assert.equal(haiku.max, 'high');
  assert.deepEqual(
    haiku.efforts.map((row) => row.effort),
    ['low', 'medium', 'high'],
  );
  assert.equal(haiku.efforts[0].capability, null, 'the legacy gap is visible, not invented');
  assert.equal(haiku.efforts[1].capability, 0);
  assert.equal(haiku.efforts[2].capability, 1);
  const sonnet = allowedModelRows(config, config.allowedModels).find((row) => row.name === 'sonnet');
  assert.equal(sonnet.allowed, false);
  assert.deepEqual(sonnet.efforts, []);
});

test('setting a max adds every lower supported effort and keeps existing ratings', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 1 },
        { model: 'haiku', effort: 'high', capability: 2 },
      ],
    },
  });
  const next = setAllowedMax(config, config.allowedModels, 'haiku', 'xhigh');
  assert.deepEqual(
    next.map(({ effort, capability }) => ({ effort, capability })),
    [
      { effort: 'low', capability: 1 },
      { effort: 'medium', capability: 1 },
      { effort: 'high', capability: 2 },
      { effort: 'xhigh', capability: 2 },
    ],
  );
  assert.equal(allowedMax(config, next, 'haiku'), 'xhigh');
});

test('choosing not allowed removes the model block; a lower max removes efforts above it', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'haiku', effort: 'high', capability: 1 },
        { model: 'sonnet', effort: 'high', capability: 2 },
      ],
    },
  });
  const lower = setAllowedMax(config, config.allowedModels, 'haiku', 'medium');
  assert.deepEqual(lower, [
    { model: 'haiku', effort: 'low', capability: 0 },
    { model: 'haiku', effort: 'medium', capability: 0 },
    { model: 'sonnet', effort: 'high', capability: 2 },
  ]);
  const gone = setAllowedMax(config, config.allowedModels, 'haiku', null);
  assert.deepEqual(gone, [{ model: 'sonnet', effort: 'high', capability: 2 }]);
});

test('a capability edit updates or adds one eligible effort', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'haiku', effort: 'high', capability: 1 },
      ],
    },
  });
  const updated = setAllowedCapability(config, config.allowedModels, 'haiku', 'high', 2.5);
  assert.deepEqual(
    updated.map(({ effort, capability }) => ({ effort, capability })),
    [
      { effort: 'medium', capability: 0 },
      { effort: 'high', capability: 2.5 },
    ],
  );
  const added = setAllowedCapability(config, config.allowedModels, 'haiku', 'low', 0.5);
  assert.equal(added.find((entry) => entry.effort === 'low')?.capability, 0.5);
});

test('allowedModels belongs to the shared routing draft and counts as an unsaved change', () => {
  const config = loadConfig({
    userFile: {
      routingEngine: 'auto',
      allowedModels: [
        { model: 'haiku', effort: 'medium', capability: 0 },
        { model: 'haiku', effort: 'high', capability: 1 },
      ],
    },
  });
  const draft = routeDraftOf(config, {});
  assert.deepEqual(draft.allowedModels, config.allowedModels);
  assert.deepEqual(draft.base.allowedModels, config.allowedModels);
  assert.equal(routingChanges(config, { routeDraft: draft }).models, false);
  draft.allowedModels = setAllowedMax(config, draft.allowedModels, 'haiku', 'xhigh');
  const changes = routingChanges(config, { routeDraft: draft });
  assert.equal(changes.models, true);
  assert.ok(changes.count > 0);
});
