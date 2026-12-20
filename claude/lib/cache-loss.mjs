// Why a routed main reply wrote to the prompt cache, and what the period's writes cost by cause and by model. Pure:
// the hook calls `cacheLossOf` with the loop as it was before the reply, and the usage record keeps the result as sums
// (lib/usage.mjs, `cache`). Counts and dollars only.

import { cacheKey, cachePolicy, ratesAt } from './cost.mjs';
import { canonicalModel } from './providers.mjs';
import { HISTORY_SHRINK, isSameModel } from './route.mjs';
import { modelSpec, writeMultiplierOf } from './savings.mjs';

// The cause no loss is blamed for: the normal tail, new turns on top of a cache that was read. Every other cause
// (writeCause) is a loss, tokens written again that a live cache would have read.
export const NORMAL = 'growth';
// A reply that read less than this share of the model's last prefix lost part of it for a reason the router cannot see
// (another session's edit, a changed system prompt): it is `unexplained` instead of growth.
const READ_SHARE = 0.9;

// Why the reply wrote `usage.cache_creation_input_tokens`, from the loop before it (`loop`: models, lastRequest, the
// main request count). Null for a reply that wrote nothing.
//   compaction  the prompt shrank below HISTORY_SHRINK of the last request's, so the history was rewritten
//   first       no cache state for this model yet
//   effort      the model has state, but under another effort, which splits its cache here
//   growth      new context on top of a cache that was read, however old it was and whatever came between
//   ttl         the model's last reply is older than its cache lifetime (an explicit cache)
//   lookback    more than `cache.lookbackRequests` requests on other models since its last reply (an explicit cache
//               with a limit)
//   unexplained a live cache that read much less than the last prefix
// A reply served by a model other than the requested one (`requested`) has no cause but compaction: the effort and the
// state in the loop are the requested model's, so they say nothing about the served model's cache.
export function writeCause(config, loop, { usage, effort = null, now, requested = usage?.model }) {
  if (!(usage?.cache_creation_input_tokens > 0)) return null;
  const tokens = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
  if (loop.lastRequest && tokens < loop.lastRequest.tokens * HISTORY_SHRINK) return 'compaction';
  if (!isSameModel(requested, usage.model)) return null;
  const models = loop.models ?? {};
  const state = models[cacheKey(config, usage.model, effort)];
  if (!state) {
    const id = canonicalModel(usage.model);
    return Object.keys(models).some((key) => key === id || key.startsWith(`${id}@`)) ? 'effort' : 'first';
  }
  if (usage.cache_read_input_tokens >= state.prefixTokens * READ_SHARE) return NORMAL;
  const cache = cachePolicy(config, usage.model);
  if (cache.mode === 'explicit') {
    if (now >= state.lastAt + (cache.ttlMs[state.ttl] ?? cache.ttlMs['5m'])) return 'ttl';
    const away = Number.isFinite(loop.requests) && Number.isFinite(state.requests) ? loop.requests - state.requests : 0;
    if (away > (cache.lookbackRequests ?? Number.POSITIVE_INFINITY)) return 'lookback';
  }
  return 'unexplained';
}

// One routed main reply's cache record, or null where nothing is to be counted: a model without a price, a cache
// without a write price at this lifetime (`ttl` unread), or a model that caches nothing.
// `{ model, hit, cause, tokens, read, usd }`: the served model's id, whether the reply read its cache, the write's
// cause (null without a write or for a substitute's), the tokens written and read, and what the write cost beyond a
// cache read of the same tokens (what a hit would have saved).
export function cacheLossOf(config, loop, { usage, effort = null, ttl, now, requested = usage?.model }) {
  const model = modelSpec(config, usage?.model);
  if (!model) return null;
  const cache = cachePolicy(config, model.id);
  const multiplier = writeMultiplierOf(cache, ttl);
  if (cache.mode === 'disabled' || !Number.isFinite(multiplier)) return null;
  const counts = [usage.input_tokens, usage.cache_read_input_tokens, usage.cache_creation_input_tokens];
  if (!counts.every((n) => Number.isFinite(n) && n >= 0)) return null;
  const written = usage.cache_creation_input_tokens;
  const rates = ratesAt(model, counts[0] + counts[1] + counts[2], now);
  return {
    model: model.id,
    hit: usage.cache_read_input_tokens > 0,
    cause: writeCause(config, loop, { usage, effort, now, requested }),
    tokens: written,
    read: usage.cache_read_input_tokens,
    usd: (Math.max(0, rates.input * multiplier - rates.cacheRead) * written) / 1e6,
  };
}

const share = (part, whole) => (whole > 0 ? part / whole : null);

// The period's losses from a usage summary (`summarize`): the writes by cause, costliest first, with the part that was
// not growth, and each model's reads. Null when no reply in the period kept a cache record, so older periods show
// nothing. Hit rate is replies that read their cache of all replies on the model; read share is cache-read tokens of
// read plus written ones, over the same replies.
export function cacheLossSummary(summary) {
  const { causes, models } = summary.cache;
  if (!Object.keys(models).length) return null;
  const byCause = Object.entries(causes)
    .map(([cause, [replies, tokens, usd]]) => ({ cause, replies, tokens, usd }))
    .sort((a, b) => b.usd - a.usd || (a.cause < b.cause ? -1 : 1));
  const byModel = Object.entries(models)
    .map(([model, [replies, hits, tokens, usd, read]]) => ({
      model,
      replies,
      hitRate: share(hits, replies),
      readShare: share(read, read + tokens),
      writeTokens: tokens,
      writeUsd: usd,
    }))
    .sort((a, b) => b.writeUsd - a.writeUsd || (a.model < b.model ? -1 : 1));
  const totalUsd = byCause.reduce((sum, one) => sum + one.usd, 0);
  const lostUsd = byCause.filter((one) => one.cause !== NORMAL).reduce((sum, one) => sum + one.usd, 0);
  return { causes: byCause, models: byModel, totalUsd, lostUsd };
}
