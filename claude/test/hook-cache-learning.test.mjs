// What the hook learns about an automatic cache from main replies: kept in memory, written once when the turn completes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG, drain, harness, start, step } from './harness.mjs';
import { assistant, user } from './helpers.mjs';

const MODEL = 'vendor-model';
const VENDOR = JSON.stringify({
  models: {
    vendor: {
      id: MODEL,
      input: 1,
      output: 5,
      cacheRead: 0.1,
      contextWindow: 200_000,
      billing: 'credits',
      efforts: [],
      cache: { mode: 'automatic', writeMultiplier: {}, ttlMs: {}, lifetimeMs: 3_600_000 },
    },
  },
});
const usage = (read) => ({
  model: MODEL,
  input_tokens: 10_000 - read,
  cache_read_input_tokens: read,
  cache_creation_input_tokens: 0,
  output_tokens: 20,
});

test('replies of an automatic cache are learned and stored once, when the turn completes', async () => {
  const store = new Map();
  const h = harness({}, store);
  h.files.set(CONFIG, VENDOR);
  await start(h);
  h.model(MODEL);
  await h.event('config.set', { key: 'model', origin: { kind: 'user' } });
  await h.event('turn.start', { turnId: 'learn', text: 'Next.' });
  h.messages(async () => [user('Next.')]);
  const turn = { ...step, turnId: 'learn', model: MODEL };
  await drain(h.step(turn, { usage: usage(0) }));
  await drain(h.step({ ...turn, index: 1 }, { usage: usage(10_000) }));
  assert.equal(store.has('cache:learned:v1'), false);
  h.messages(async () => [user('Next.'), assistant('done')]);
  await h.event('turn.complete', { turnId: 'learn' });
  const stored = store.get('cache:learned:v1');
  // The host's cache does not depend on effort: the record is keyed by the model id alone.
  assert.deepEqual(Object.keys(stored.models), [MODEL]);
  assert.deepEqual(stored.models[MODEL].gap[0], [1, 0]);
});
