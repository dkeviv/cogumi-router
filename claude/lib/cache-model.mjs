// What Router has learned about a host's prompt cache from its own replies. Pure: the hook keeps the record and stores it.
//
// A reply on a model that replied before is one observation. Right after its own reply (no other main request between)
// it is a continuation: a hit or a miss by the gap since that reply. After other requests it is a return: a hit or a
// miss by how many requests came between, counted only while the cache should still have lived, so a miss there is the
// lookback's and not the lifetime's. A hit reads at least HIT_SHARE of the previous prompt. Counts decay, so a host that
// changes its cache shows within about twenty replies. One record holds every model, at most MAX_MODELS.

import { canonicalModel } from './providers.mjs';

export const HIT_SHARE = 0.8;
// Upper bounds, in ms, of the continuation buckets: up to 5 min, 15 min, 1 h, 3 h, and longer.
export const GAP_BOUNDS_MS = [300_000, 900_000, 3_600_000, 10_800_000];
// Upper bounds of the return buckets, in requests between: up to 6, 12, 20, and more.
export const AWAY_BOUNDS = [6, 12, 20];
const DECAY = 0.95;
// The weight, in observations, of the default when a bucket has few.
const PRIOR_WEIGHT = 2;
const LIKELY_HIT = 0.95;
const LIKELY_MISS = 0.05;
export const MAX_MODELS = 24;

export const emptyLearned = () => ({ models: {} });

const bucketOf = (bounds, value) => {
  const i = bounds.findIndex((bound) => value <= bound);
  return i === -1 ? bounds.length : i;
};
const blank = (bounds) => Array.from({ length: bounds.length + 1 }, () => [0, 0]);
// What was learned for one model id, or undefined. The host keeps its cache the same way at every effort, so an entry
// belongs to the model id without the `[1m]` suffix, not to the loop's cache key.
export const learnedKey = (modelId) => canonicalModel(modelId);
export const entryOf = (learned, modelId) => {
  const key = learnedKey(modelId);
  return learned?.models && Object.hasOwn(learned.models, key) ? learned.models[key] : undefined;
};

// How long the cache counts as alive: its lifetime less the safety margin. One rule for reading a chance and for
// deciding whether a miss on a return was the lookback's.
export const aliveMs = (cache) => (cache.lifetimeMs ?? 0) - (cache.warmMarginMs ?? 0);

// The probability that the next request reads the model's cache, from the gap since its last reply and the requests
// that came between. `entry` is what was learned for the model, if anything; the defaults are the prior.
export function hitChance(cache, entry, state, now, requests) {
  if (!(state?.prefixTokens > 0) || !(now >= state.lastAt)) return 0;
  const between = Number.isFinite(requests) && Number.isFinite(state.requests) ? requests - state.requests : 0;
  if (cache.lookbackRequests != null && between > cache.lookbackRequests) return 0;
  const gap = now - state.lastAt;
  const lives = gap < aliveMs(cache);
  const blended = ([hits, misses] = [0, 0], prior) => (hits + PRIOR_WEIGHT * prior) / (hits + misses + PRIOR_WEIGHT);
  const continued = blended(entry?.gap?.[bucketOf(GAP_BOUNDS_MS, gap)], lives ? LIKELY_HIT : LIKELY_MISS);
  return between > 0 ? continued * blended(entry?.away?.[bucketOf(AWAY_BOUNDS, between)], 1) : continued;
}

// `previous` is the model's state before this reply, `usage` the reply's, `requests` the main request count including
// this reply, `tokens` this reply's whole prompt, `lifetimeMs` how long the cache should have lived (aliveMs). Returns `learned` itself when nothing was observed.
export function learnReply(learned, modelId, { previous, usage, now, requests, lifetimeMs, tokens }) {
  if (!(previous?.prefixTokens > 0) || !(now >= previous.lastAt)) return learned;
  if (!Number.isFinite(previous.requests) || !Number.isFinite(requests)) return learned;
  const between = requests - 1 - previous.requests;
  const gap = now - previous.lastAt;
  if (between < 0) return learned;
  if (between > 0 && !(gap < lifetimeMs)) return learned;
  // A prompt that shrank a little (trimmed tool results) cannot read more than it holds.
  const expected = Number.isFinite(tokens) ? Math.min(previous.prefixTokens, tokens) : previous.prefixTokens;
  const hit = usage.cache_read_input_tokens >= HIT_SHARE * expected;
  const field = between === 0 ? 'gap' : 'away';
  const bounds = between === 0 ? GAP_BOUNDS_MS : AWAY_BOUNDS;
  const entry = entryOf(learned, modelId);
  const key = learnedKey(modelId);
  const buckets = (entry?.[field] ?? blank(bounds)).map((counts) => [...counts]);
  const bucket = buckets[bucketOf(bounds, between === 0 ? gap : between)];
  bucket[0] = bucket[0] * DECAY;
  bucket[1] = bucket[1] * DECAY;
  bucket[hit ? 0 : 1] += 1;
  const next = { ...(entry ?? { gap: blank(GAP_BOUNDS_MS), away: blank(AWAY_BOUNDS) }), [field]: buckets, at: now };
  const kept = Object.entries({ ...learned.models, [key]: next })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_MODELS);
  return { models: Object.fromEntries(kept) };
}

// The record as stored: counts rounded, so a record of 24 models stays under a few kilobytes.
export const storedLearned = (learned) => ({
  models: Object.fromEntries(
    Object.entries(learned.models).map(([key, entry]) => [
      key,
      {
        at: entry.at,
        gap: entry.gap.map(([h, m]) => [Math.round(h * 100) / 100, Math.round(m * 100) / 100]),
        away: entry.away.map(([h, m]) => [Math.round(h * 100) / 100, Math.round(m * 100) / 100]),
      },
    ]),
  ),
});

const isCounts = (value, length) =>
  Array.isArray(value) &&
  value.length === length &&
  value.every((c) => Array.isArray(c) && c.length === 2 && c.every((n) => Number.isFinite(n) && n >= 0));

// A stored record read back: entries that do not fit the shape are dropped, so a bad file never breaks routing. An
// entry of an earlier version, keyed by `id@effort`, is dropped too: the record is small and relearns in a few replies.
export function readLearned(value) {
  const models = Object.entries(value?.models && typeof value.models === 'object' ? value.models : {})
    .filter(
      ([key, e]) =>
        !key.includes('@') &&
        Number.isFinite(e?.at) &&
        isCounts(e.gap, GAP_BOUNDS_MS.length + 1) &&
        isCounts(e.away, AWAY_BOUNDS.length + 1),
    )
    .slice(0, MAX_MODELS);
  return { models: Object.fromEntries(models) };
}

// The newer entry of each model wins when two sessions both wrote.
export function mergeLearned(a, b) {
  const merged = { ...a.models };
  for (const [key, entry] of Object.entries(b.models)) if (!(merged[key]?.at >= entry.at)) merged[key] = entry;
  return readLearned({ models: Object.fromEntries(Object.entries(merged).sort(([, x], [, y]) => y.at - x.at)) });
}
