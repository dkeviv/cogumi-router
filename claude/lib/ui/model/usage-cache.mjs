// The Usage tab's cache writes: what the period's cache writes cost by cause, and each model's reads. Draws the readings
// of `cacheLossSummary` (lib/cache-loss.mjs); the words and tones are decided here once, for the terminal and the cards.
// A later section for the keep-warm ping (its cost and what it saved) goes beside `models`, as another list in this
// model, so both layouts pick it up in one place.
import { cacheLossSummary, NORMAL } from '../../cache-loss.mjs';
import { costText, formatTokens, modelName, percent } from '../../display.mjs';
import { sentence } from './format.mjs';

/** @typedef {import('../tokens.mjs').Tone} Tone */

// What each cause says in a row. Only `growth` is the normal tail; the others are writes a live cache would have read.
const CAUSE_LABEL = {
  growth: 'new context',
  first: 'first request on a model',
  lookback: 'return beyond lookback',
  ttl: 'return after TTL',
  compaction: 'compaction',
  effort: 'effort change',
  unexplained: 'unexplained',
};
const HINT = 'cost of each write beyond a cache read of the same tokens · only new context is normal';

/**
 * @param {any} summary a usage summary (`summarize`)
 * @param {string} billing
 */
export function cacheOf(summary, billing) {
  const losses = cacheLossSummary(summary);
  if (!losses) return null;
  const rate = (value) => (value === null ? '—' : percent(value));
  const total = `${costText(losses.totalUsd, billing)} above cache reads · ${costText(losses.lostUsd, billing)} of it a hit would have saved`;
  return {
    head: 'CACHE WRITES',
    title: 'Cache writes',
    hint: { terminal: HINT, graphical: sentence(HINT) },
    total: { terminal: total, graphical: sentence(total) },
    causes: {
      header: { cause: '', replies: 'replies', tokens: 'tokens', cost: 'cost' },
      labels: { cause: '', replies: 'Replies', tokens: 'Tokens', cost: 'Cost' },
      rows: losses.causes.map((one) => ({
        label: CAUSE_LABEL[one.cause] ?? one.cause,
        graphical: sentence(CAUSE_LABEL[one.cause] ?? one.cause),
        replies: String(one.replies),
        tokens: formatTokens(one.tokens),
        cost: costText(one.usd, billing),
        tone: /** @type {Tone} */ (one.cause === NORMAL ? 'muted' : 'warning'),
      })),
      columns: [{ key: 'cause' }, { key: 'replies' }, { key: 'tokens' }, { key: 'cost' }],
    },
    models: {
      header: { model: '', replies: 'replies', read: 'read', hit: 'hit', writes: 'writes' },
      hint: {
        terminal: 'read = cache reads of read + written tokens · hit = replies that read the cache',
        graphical: 'Read is cache reads of read and written tokens; hit is replies that read the cache',
      },
      labels: { model: '', replies: 'Replies', read: 'Read', hit: 'Hit', writes: 'Writes' },
      rows: losses.models.map((one) => ({
        name: modelName(one.model),
        replies: String(one.replies),
        read: rate(one.readShare),
        hit: rate(one.hitRate),
        writes: costText(one.writeUsd, billing),
      })),
      columns: [{ key: 'model' }, { key: 'replies' }, { key: 'read' }, { key: 'hit' }, { key: 'writes' }],
    },
  };
}
