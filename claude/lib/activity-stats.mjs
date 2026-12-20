// Activity statistics: counts only, never text. The session reducer feeds the Usage tab; the store reducers feed the
// counts kept across sessions, per session under STORE_PREFIX and METRICS_PREFIX. Pure: state and a turn in, new state
// out.

import { acceptActivity } from './activity.mjs';
import { ACTIVITIES, ACTIVITY_VALUES, TIERS } from './config.mjs';
import { KEYWORDS, keywordRaises } from './keywords.mjs';
import { afterResetOf, earlierSince, isRecord } from './records.mjs';

// A turn's bucket from its tools (observedActivity in facts.mjs). `shell` and `check` came in 1.16: a version before
// reads a store that holds them as empty.
export const OBSERVED = ['code', 'docs', 'shell', 'ops', 'check', 'read', 'talk'];
// Goal labels must not pool with the old turn-activity contract. Legacy records remain until Delete history.
export const ACTIVITY_CONTRACT = 'goal-phase-v1';
export const LEGACY_STORE_PREFIX = 'activity:stats:v1';
export const STORE_KEY = 'activity:goals:v1';
// Each session keeps its own stats under this prefix and its session id, as the metrics do.
export const STORE_PREFIX = 'activity:goals:v1:';
// Each session keeps its own metrics under this prefix and its session id, as savings does (SAVINGS_PREFIX): sessions
// finishing turns at the same moment do not overwrite each other. The readout is their sum (mergeMetrics).
export const METRICS_PREFIX = 'activity:metrics:v1:';

// The observed buckets each predicted activity allows. A weak oracle: it tells code from ops and explore, and cannot
// separate plan from review. That is enough to catch a cheap route on a coding turn. A `shell` write is a candidate
// for code, docs or routine work, so each of them allows it; a `check` run fits a review, a debug session or ops.
export const ALLOWED = {
  code: ['code', 'shell'],
  debug: ['code', 'shell', 'ops', 'check', 'read'],
  explore: ['read', 'talk'],
  plan: ['talk', 'read', 'docs'],
  review: ['read', 'talk', 'check'],
  // git status or a test listing is still running commands: a read-only Bash turn is ops too.
  ops: ['ops', 'shell', 'check', 'read'],
  docs: ['docs', 'shell'],
};

// An answer without an allowed set (uncertain, none) never agrees; callers count agreement only for activities.
export function agrees(predicted, observed) {
  return Boolean(ALLOWED[predicted]?.includes(observed));
}

const RUN_BUCKETS = 5;
const CONFUSION_ROWS = [...ACTIVITY_VALUES, 'none'];

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

function addRoutes(before, added) {
  const next = { ...before };
  for (const [route, n] of Object.entries(added ?? {})) if (count(n)) next[route] = (next[route] ?? 0) + count(n);
  return next;
}

// The route most of an activity's routed replies went out with, `model@effort`; ties go to the first in name order,
// so the readout is stable. Null without routed replies.
export function mostlyOn(counts) {
  const [top] = Object.entries(counts?.routes ?? {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return top?.[0] ?? null;
}

export function emptySession() {
  return {
    byActivity: {},
    switches: { tier: 0, activity: 0 },
    lateral: { taken: 0, refused: 0 },
    agreement: { matched: 0, total: 0 },
  };
}

// One finished turn. `activity` is the turn's label (null: none), `answer` the classifier's accepted activity, which
// agreement compares with the tools (null: not counted), `lateral` the turn's lateral outcome (turnActivity).
// `routedUsd` is the list price of the turn's priced replies (null: none had a price), `pricedRequests` how many of its replies had one, and `routes` counts
// its routed replies by the `model@effort` they went out with.
export function recordTurn(
  session,
  {
    activity,
    answer,
    observed,
    requests,
    inputTokens,
    outputTokens,
    routedUsd = null,
    pricedRequests = 0,
    routes = {},
    tierSwitches,
    activitySwitches,
    lateral,
  },
) {
  const key = activity ?? 'none';
  const before = session.byActivity[key] ?? { turns: 0, requests: 0, inputTokens: 0, outputTokens: 0 };
  // A view saved by 1.7.0 has no lateral counts.
  const moves = { taken: 0, refused: 0, ...session.lateral };
  return {
    byActivity: {
      ...session.byActivity,
      [key]: {
        turns: before.turns + 1,
        requests: before.requests + count(requests),
        inputTokens: before.inputTokens + count(inputTokens),
        outputTokens: before.outputTokens + count(outputTokens),
        // Counts saved by 1.7.0 have no cost, priced replies or routes: their replies stay unpriced.
        routedUsd: Number.isFinite(routedUsd) ? (before.routedUsd ?? 0) + routedUsd : (before.routedUsd ?? null),
        pricedRequests: (before.pricedRequests ?? 0) + count(pricedRequests),
        routes: addRoutes(before.routes ?? {}, routes),
      },
    },
    switches: {
      tier: session.switches.tier + count(tierSwitches),
      activity: session.switches.activity + count(activitySwitches),
    },
    lateral: lateral === 'taken' || lateral === 'refused' ? { ...moves, [lateral]: moves[lateral] + 1 } : moves,
    agreement: answer
      ? {
          matched: session.agreement.matched + (agrees(answer, observed) ? 1 : 0),
          total: session.agreement.total + 1,
        }
      : session.agreement,
  };
}

// Classifier wait per turn, bucketed by these upper bounds in ms, plus one bucket above the last; kept per classifier
// id for at most LATENCY_CLASSIFIERS ids, so the store stays bounded.
export const LATENCY_BOUNDS = [
  100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000,
];
const LATENCY_BUCKETS = LATENCY_BOUNDS.length + 1;
const LATENCY_CLASSIFIERS = 8;

// `since` (ms) is the first count after a reset; null in a record from before 1.10.3.
export function emptyStore() {
  return {
    version: 1,
    since: /** @type {number | null} */ (null),
    confusion: {},
    runs: {},
    lateral: { taken: 0, refused: 0 },
  };
}

// The p95 of a latency histogram: the upper bound of its bucket in ms, `over` when it lies above the last bound, and
// the turns counted. Null without turns.
export function latencyP95(buckets) {
  const turns = (buckets ?? []).reduce((sum, n) => sum + n, 0);
  if (!turns) return null;
  let seen = 0;
  const at = buckets.findIndex((n) => {
    seen += n;
    return seen >= 0.95 * turns;
  });
  return at < LATENCY_BOUNDS.length
    ? { ms: LATENCY_BOUNDS[at], over: false, turns }
    : { ms: LATENCY_BOUNDS.at(-1), over: true, turns };
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const onlyKeys = (v, keys) => isRecord(v) && Object.keys(v).every((k) => keys.includes(k));
const countsOf = (v, keys) => onlyKeys(v, keys) && Object.values(v).every(isCount);
const exactCountsOf = (v, keys) =>
  isRecord(v) && Object.keys(v).length === keys.length && keys.every((k) => isCount(v[k]));

// The stored value if it has a known shape, else an empty store: a hand-edited or unknown file must not break stats.
// Any other key is rejected: a new count goes under its own key, such as METRICS_PREFIX. A store saved before 1.10.1
// also holds the shadow readout, which reads as dropped; a release before 1.10.1 resets a store saved without it.
export function readStore(value) {
  const ok =
    onlyKeys(value, ['version', 'since', 'confusion', 'runs', 'lateral', 'shadow']) &&
    value.version === 1 &&
    (value.since === undefined || value.since === null || Number.isFinite(value.since)) &&
    onlyKeys(value.confusion, CONFUSION_ROWS) &&
    Object.values(value.confusion).every((row) => countsOf(row, OBSERVED)) &&
    onlyKeys(value.runs, ACTIVITIES) &&
    Object.values(value.runs).every(
      (lengths) => Array.isArray(lengths) && lengths.length === RUN_BUCKETS && lengths.every(isCount),
    ) &&
    exactCountsOf(value.lateral, ['taken', 'refused']);
  if (!ok) return emptyStore();
  const { shadow: _retired, ...store } = value;
  return { ...store, since: store.since ?? null };
}

// One finished turn at `now`. `predicted` is the classifier's answer (null: none), `runEnded` a run that closed this
// turn and `lateral` the outcome of a lateral switch decision. Unknown labels are dropped, so the store keeps a fixed
// set of keys. A turn that adds nothing returns `store` itself.
export function recordStore(store, { predicted, observed, runEnded, lateral }, now = null) {
  const row = predicted ?? 'none';
  const next = {
    version: 1,
    since: store.since ?? now,
    confusion: { ...store.confusion },
    runs: { ...store.runs },
    lateral: { ...store.lateral },
  };
  let counted = false;
  if (CONFUSION_ROWS.includes(row) && OBSERVED.includes(observed)) {
    next.confusion[row] = { ...next.confusion[row], [observed]: (next.confusion[row]?.[observed] ?? 0) + 1 };
    counted = true;
  }
  if (runEnded && ACTIVITIES.includes(runEnded.activity) && runEnded.length >= 1) {
    const lengths = [...(next.runs[runEnded.activity] ?? Array(RUN_BUCKETS).fill(0))];
    lengths[Math.min(Math.floor(runEnded.length), RUN_BUCKETS) - 1] += 1;
    next.runs[runEnded.activity] = lengths;
    counted = true;
  }
  if (lateral === 'taken' || lateral === 'refused') {
    next.lateral[lateral] += 1;
    counted = true;
  }
  return counted ? next : store;
}

// A record whose first count came before the last reset at `resetAt` (ms) reads as empty.
export const storeAfterReset = (record, resetAt) => afterResetOf(record, resetAt, emptyStore);

// The stats kept across sessions: every session's record since the last reset added up, since the earliest.
export function mergeStores(values, resetAt = null) {
  const merged = emptyStore();
  for (const one of values.map((value) => storeAfterReset(readStore(value), resetAt))) {
    merged.since = earlierSince(merged.since, one.since);
    for (const [row, counts] of Object.entries(one.confusion)) {
      const into = { ...merged.confusion[row] };
      for (const [observed, n] of Object.entries(counts)) into[observed] = (into[observed] ?? 0) + n;
      merged.confusion[row] = into;
    }
    for (const [activity, lengths] of Object.entries(one.runs))
      merged.runs[activity] = lengths.map((n, i) => n + (merged.runs[activity]?.[i] ?? 0));
    merged.lateral = {
      taken: merged.lateral.taken + one.lateral.taken,
      refused: merged.lateral.refused + one.lateral.refused,
    };
  }
  return merged;
}

// The readings kept across sessions beside the stats store, one session's or their sum: the classifier wait per
// classifier id, cheaper moves and their outcomes, since `since`
// (ms), the first reading after a reset.
export function emptyMetrics() {
  return {
    version: 1,
    since: /** @type {number | null} */ (null),
    latency: {},
    afterDown: { moves: 0, escalated: 0, overridden: 0, interrupted: 0 },
    unpriced: emptyUnpriced(),
  };
}

// Why a routed main reply was left out of the usage record (unpricedCause in savings.mjs): its usage did not read
// (`usage`), a model in the comparison had no price (`model`), the cache lifetime could not be read (`ttl`), or the
// comparison failed (`error`), or its observed cost is known but the counterfactual is not (`comparison`).
// Kept beside the stats from 1.16; older records have no missing comparisons.
export const UNPRICED_CAUSES = ['usage', 'model', 'ttl', 'error', 'comparison'];
const emptyUnpriced = () => Object.fromEntries(UNPRICED_CAUSES.map((cause) => [cause, 0]));

const OUTCOMES = ['escalated', 'overridden', 'interrupted'];

const isLatency = (v) =>
  isRecord(v) &&
  Object.keys(v).length <= LATENCY_CLASSIFIERS &&
  Object.values(v).every((b) => Array.isArray(b) && b.length === LATENCY_BUCKETS && b.every(isCount));

const settledMoves = (afterDown) => OUTCOMES.reduce((sum, key) => sum + afterDown[key], 0);

// Each part read on its own: a bad or outdated one, such as latency after LATENCY_BOUNDS changes, reads as empty and
// leaves the others. So do more outcomes than moves, which 1.40 could write (see recordMetrics).
export function readMetrics(value) {
  const empty = emptyMetrics();
  if (!isRecord(value) || value.version !== 1) return empty;
  const unpriced = isRecord(value.unpriced) ? { comparison: 0, ...value.unpriced } : null;
  const { afterDown } = value;
  const sound = exactCountsOf(afterDown, ['moves', ...OUTCOMES]) && settledMoves(afterDown) <= afterDown.moves;
  return {
    version: 1,
    since: Number.isFinite(value.since) ? value.since : null,
    latency: isLatency(value.latency) ? value.latency : empty.latency,
    afterDown: sound ? afterDown : empty.afterDown,
    unpriced: exactCountsOf(unpriced, UNPRICED_CAUSES) ? unpriced : empty.unpriced,
  };
}

// Readings at `now`: classifier wait, a cheaper move and/or its outcome (advanceDown), and unpriced replies by
// cause. A turn that adds nothing returns the original record.
export function recordMetrics(
  metrics,
  {
    classifier = /** @type {string | null} */ (null),
    adviceMs = /** @type {number | null} */ (null),
    moved = false,
    event = /** @type {string | null} */ (null),
    unpriced = {},
    now = /** @type {number | null} */ (null),
  },
) {
  const next = {
    version: 1,
    since: metrics.since ?? now,
    latency: { ...metrics.latency },
    afterDown: { ...metrics.afterDown },
    unpriced: { ...emptyUnpriced(), ...metrics.unpriced },
  };
  if (moved) next.afterDown.moves += 1;
  // A move has at most one outcome. Delete history in another session can empty this record between the two: an outcome
  // whose move went with it is left out, or the share of moves that went back up could pass 100%.
  const outcome =
    settledMoves(next.afterDown) < next.afterDown.moves ? OUTCOMES.find((key) => key === event) : undefined;
  if (outcome) next.afterDown[outcome] += 1;
  let counted = moved || Boolean(outcome);
  for (const cause of UNPRICED_CAUSES) {
    const n = count(unpriced?.[cause]);
    if (!n) continue;
    next.unpriced[cause] += n;
    counted = true;
  }
  const known = typeof classifier === 'string' && Object.hasOwn(next.latency, classifier);
  if (
    typeof classifier === 'string' &&
    typeof adviceMs === 'number' &&
    Number.isFinite(adviceMs) &&
    adviceMs >= 0 &&
    (known || Object.keys(next.latency).length < LATENCY_CLASSIFIERS)
  ) {
    const buckets = known ? [...next.latency[classifier]] : Array(LATENCY_BUCKETS).fill(0);
    const at = LATENCY_BOUNDS.findIndex((bound) => adviceMs <= bound);
    buckets[at === -1 ? LATENCY_BOUNDS.length : at] += 1;
    next.latency[classifier] = buckets;
    counted = true;
  }
  return counted ? next : metrics;
}

// A record whose first reading came before the last reset at `resetAt` (ms) reads as empty.
export const metricsAfterReset = (record, resetAt) => afterResetOf(record, resetAt, emptyMetrics);

// The metrics kept across sessions: every session's record since the last reset added up, since the earliest. Latency
// keeps the first LATENCY_CLASSIFIERS classifier ids in the order given, so the sum still reads back (readMetrics).
export function mergeMetrics(values, resetAt = null) {
  const merged = emptyMetrics();
  for (const one of values.map((value) => metricsAfterReset(readMetrics(value), resetAt))) {
    merged.since = earlierSince(merged.since, one.since);
    for (const [id, buckets] of Object.entries(one.latency)) {
      // Own keys only: a classifier id such as `toString` must not read Object.prototype.
      const known = Object.hasOwn(merged.latency, id) ? merged.latency[id] : null;
      if (known) merged.latency[id] = known.map((n, i) => n + buckets[i]);
      else if (Object.keys(merged.latency).length < LATENCY_CLASSIFIERS) merged.latency[id] = [...buckets];
    }
    merged.afterDown.moves += one.afterDown.moves;
    for (const outcome of OUTCOMES) merged.afterDown[outcome] += one.afterDown[outcome];
    for (const cause of UNPRICED_CAUSES) merged.unpriced[cause] += one.unpriced[cause];
  }
  return merged;
}

const DOWN_REASONS = ['downgrade', 'cheaper', 'activity-down'];

// Only the first decision can start a watch. A later dispatch can leave it, but cannot undo an override or
// failure escalation decided at the start. A move and an interruption can count together.
export function advanceDown(
  after,
  {
    reason = null,
    lateral = null,
    route = null,
    tier = null,
    lastRoute = route,
    pinned = false,
    keyword = null,
    fallback = false,
    escalated = false,
    interrupted = false,
    off = false,
    modelSwitch = false,
  },
) {
  const moved = Boolean(
    route &&
      tier &&
      !pinned &&
      !keyword &&
      !fallback &&
      !off &&
      lastRoute === route &&
      DOWN_REASONS.includes(reason ?? '') &&
      (reason !== 'activity-down' || lateral === 'taken'),
  );
  const watch = moved ? { route, tier } : after;
  if (off || !watch) return { after: null, event: null, moved };
  if (
    modelSwitch ||
    (pinned && TIERS.indexOf(tier ?? '') > TIERS.indexOf(watch.tier)) ||
    reason === 'effort-up' ||
    (keyword && Object.hasOwn(KEYWORDS, keyword) && keywordRaises(keyword))
  )
    return { after: null, event: 'overridden', moved };
  if (escalated) return { after: null, event: 'escalated', moved };
  if (lastRoute === watch.route && interrupted) return { after: null, event: 'interrupted', moved };
  return { after: pinned || lastRoute === watch.route ? watch : null, event: moved ? 'moved' : null, moved };
}

// A run is consecutive turns with the same predicted activity. Given the run so far ({ activity, length } or null)
// and this turn's predicted activity (null or 'uncertain' end it), returns the run now and the run that just ended.
export function advanceRun(run, predicted) {
  const activity = ACTIVITIES.includes(predicted) ? predicted : null;
  if (run && run.activity === activity) return { run: { activity, length: run.length + 1 }, ended: null };
  return { run: activity ? { activity, length: 1 } : null, ended: run };
}

const differs = (a, b) => a.model !== b.model || (a.effort ?? null) !== (b.effort ?? null);
// A decision's lateral outcome: 'taken', 'refused' (not worth it, a hold, the cash gate), or null for none.
const lateralOf = (decision) =>
  decision?.lateral === 'taken' || decision?.lateral === 'refused' ? decision.lateral : null;

// What one routed turn adds to the stats, from its config, the classifier's advice, and the decisions before and
// after it. `label` is the activity applied in `on`; `answer` is the accepted answer, which the tools are checked
// against and runs follow. `switched` names what moved the route from the previous turn's: 'activity' for a lateral
// move, 'tier' for any other, null for none or a pin.
export function turnActivity(config, advice, previous, decision) {
  const mode = config.activityRouting;
  const on = mode === 'on';
  const switched =
    previous?.model && !decision.pinned && differs(previous, decision)
      ? lateralOf(decision) === 'taken'
        ? 'activity'
        : 'tier'
      : null;
  return {
    mode,
    answer: on ? acceptActivity(config, advice) : null,
    label: on ? (decision.activity ?? null) : null,
    predicted: advice?.activity?.choice ?? null,
    switched,
    lateral: on ? lateralOf(decision) : null,
  };
}

// The activities whose agreement the Classifier verdict tracks: the costly mistake is a cheap route on a coding turn.
const FOCUS = ['code', 'ops', 'explore'];

// The counts kept across sessions as the Classifier tab and /router show them. Agreement covers the rows that name an
// activity: the store holds the raw answer, and `uncertain` or no answer never agrees; `focus` is the same over the
// FOCUS rows only. The two largest disagreements come first; ties keep the matrix order, so the readout is stable.
export function storeSummary(store) {
  let labelled = 0;
  let matched = 0;
  let total = 0;
  const focus = { matched: 0, total: 0 };
  const misses = [];
  for (const predicted of CONFUSION_ROWS)
    for (const observed of OBSERVED) {
      const n = store.confusion[predicted]?.[observed] ?? 0;
      labelled += n;
      if (!n || !ALLOWED[predicted]) continue;
      total += n;
      const agreed = agrees(predicted, observed);
      if (agreed) matched += n;
      else misses.push({ predicted, observed, n });
      if (FOCUS.includes(predicted)) {
        focus.total += n;
        if (agreed) focus.matched += n;
      }
    }
  return {
    labelled,
    agreement: { matched, total },
    focus,
    disagreements: misses.sort((a, b) => b.n - a.n).slice(0, 2),
  };
}
