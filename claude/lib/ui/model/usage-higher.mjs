// The Usage view's "what if every token ran on one model" comparison: pure arithmetic over
// the recorded What-if totals (summary.whatIf). It does not change usage records or routing.

import { costText, modelName, signedUsd } from '../../display.mjs';
import { savingTone } from '../tokens.mjs';
import { cents } from './usage-shared.mjs';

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

/**
 * The words, values and choice the Usage renderers draw for the automatic
 * or explicitly selected comparison model.
 *
 * @param {any} view the router view, including usageBaseline
 * @param {any} summary a summarize() result
 * @param {any} actions the pane actions
 * @param {any} billing the billing product, passed to costText
 */
export function higherViewOf(view, summary, actions, billing) {
  const higher = higherModelOf(summary, view?.usageBaseline ?? null);
  if (!higher) return null;
  const value = higher.automatic ? '' : higher.model;
  const options = [
    {
      value: '',
      label: `Auto — costliest (${modelName(higher.costliest)})`,
    },
    ...higher.candidates.map((candidate) => ({
      value: candidate.id,
      label: modelName(candidate.id),
    })),
  ];
  const at = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const next = options[(at + 1) % options.length];
  if (!next) return null;
  const pick = (id) => actions.usageBaseline(id === '' ? null : id);
  const actualUsd = cents(higher.actualUsd);
  const higherUsd = cents(higher.higherUsd);
  const differenceUsd = cents(actualUsd - higherUsd);
  const differencePct = higherUsd > 0 ? Math.round((differenceUsd / higherUsd) * 100) : null;
  return {
    title: 'Higher model',
    model: modelName(higher.model),
    automatic: higher.automatic,
    amounts: [
      { label: 'Est. cost incurred', value: costText(actualUsd, billing) },
      { label: 'Cost with higher model', value: costText(higherUsd, billing) },
    ],
    difference: {
      text: `${signedUsd(differenceUsd)}${
        differencePct ? ` (${differencePct < 0 ? '−' : '+'}${Math.abs(differencePct)}%)` : ''
      } vs higher model`,
      tone: savingTone(differenceUsd),
    },
    note: 'same tokens · list-price estimate · main thread',
    choice: {
      key: 'usage-baseline',
      label: 'Compare with',
      value,
      options,
      pick,
      cycle: {
        key: 'usage-baseline-next',
        label: `Next: ${next.label}`,
        press: () => pick(next.value),
      },
    },
  };
}
