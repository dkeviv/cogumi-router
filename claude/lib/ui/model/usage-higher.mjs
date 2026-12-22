// The Usage view's "what if every token ran on one model" comparison: pure arithmetic over
// the recorded What-if totals (summary.whatIf). It does not change usage records or routing.

/**
 * Pick a comparison model and compare its recorded all-on-one-model cost with
 * the routed cost of the same replies.
 *
 * @param {any} summary a summarize() result
 * @param {string | null} [selected] an explicit model id; null or unknown means auto
 * @returns {null | {
 *   model: string, costliest: string, automatic: boolean,
 *   actualUsd: number, higherUsd: number, differenceUsd: number,
 *   differencePct: number | null,
 *   candidates: { id: string, usd: number }[],
 * }} null when the compared replies have no complete candidate
 */
export function higherModelOf(summary, selected = null) {
  if (!summary || !(summary.replies > 0) || summary.observed?.uncomparedReplies) return null;
  const rows = summary.whatIf && typeof summary.whatIf === 'object' ? Object.entries(summary.whatIf) : [];
  const candidates = [];
  for (const [id, row] of rows) {
    if (!Array.isArray(row)) continue;
    const [replies, usd] = row;
    if (replies === summary.replies && Number.isFinite(usd)) candidates.push({ id, usd });
  }
  if (!candidates.length || !Number.isFinite(summary.routedUsd)) return null;
  candidates.sort((a, b) => b.usd - a.usd || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const costliest = candidates[0].id;
  const requested = candidates.find((candidate) => candidate.id === selected);
  const chosen = requested ?? candidates[0];
  const actualUsd = summary.routedUsd;
  const differenceUsd = actualUsd - chosen.usd;
  return {
    model: chosen.id,
    costliest,
    automatic: !requested,
    actualUsd,
    higherUsd: chosen.usd,
    differenceUsd,
    differencePct: chosen.usd > 0 ? (differenceUsd / chosen.usd) * 100 : null,
    candidates,
  };
}
