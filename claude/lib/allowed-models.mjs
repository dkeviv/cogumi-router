// The shared cogumi Auto contract: an ordered allowedModels list of
// {model, effort, capability} pairs. Codex validates and routes it directly
// (codex/internal/auto). On Claude Code the list seeds claude-router's Auto
// engine: each allowed pair becomes that model's capability rating for the
// effort, and models outside the list are excluded with autoUse.
//
// The same allowedModels shape checks run in both hosts from
// shared/auto-contract.json.

// A model's own valid effort list (lib/config.mjs EFFORTS) includes `max`,
// which Codex does not have. Kept local so this module does not import
// config.mjs while config.mjs imports it.
export const ALLOWED_MODEL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const KNOWN_KEYS = ['model', 'effort', 'capability'];

const isCapabilityLevel = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 3 && Number.isInteger(value * 2);

// validateAllowedModels checks the shared shape only; whether the model
// exists and accepts the effort is checked by applyAllowedModels against a
// config's models.
export function validateAllowedModels(allowedModels) {
  if (!Array.isArray(allowedModels) || allowedModels.length === 0)
    throw new Error('allowedModels must be a non-empty array');
  const seenPairs = new Set();
  const closedModels = new Set();
  /** @type {{model: string, capability: number} | null} */
  let previous = null;
  for (let i = 0; i < allowedModels.length; i++) {
    const at = `allowedModels[${i}]`;
    const entry = allowedModels[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error(`${at} must be an object`);
    for (const key of Object.keys(entry))
      if (!KNOWN_KEYS.includes(key)) throw new Error(`${at}.${key} is not a known key`);
    if (typeof entry.model !== 'string' || entry.model === '') throw new Error(`${at}.model is required`);
    if (!ALLOWED_MODEL_EFFORTS.includes(entry.effort))
      throw new Error(`${at}.effort must be one of ${ALLOWED_MODEL_EFFORTS.join(', ')}`);
    if (!isCapabilityLevel(entry.capability))
      throw new Error(`${at}.capability must be a number from 0 to 3 in half steps`);
    const pair = JSON.stringify([entry.model, entry.effort]);
    if (seenPairs.has(pair)) throw new Error(`${at} is a duplicate allowed model/effort pair`);
    seenPairs.add(pair);
    if (previous !== null) {
      if (entry.capability < previous.capability)
        throw new Error(`${at}.capability is below the previous capability; sort the list`);
      if (entry.model !== previous.model) {
        if (closedModels.has(entry.model))
          throw new Error(`${at}.model appears in more than one block; keep its entries contiguous`);
        closedModels.add(previous.model);
      }
    }
    previous = entry;
  }
  return allowedModels.map(({ model, effort, capability }) => ({ model, effort, capability }));
}

// aliasFor resolves a model id (what Claude Code requests) or a models alias
// to the models key. A snapshot suffix such as `[1m]` is ignored.
export function aliasFor(config, model) {
  const name = typeof model === 'string' ? model.replace(/\[1m\]$/, '') : model;
  for (const [alias, spec] of Object.entries(config.models ?? {})) {
    if (alias === name || spec.id === name) return alias;
  }
  return null;
}

// applyAllowedModels applies the contract to a merged config: an allowed
// model's capability becomes exactly the allowed effort ratings, and a model
// outside the list gets autoUse never in every mode. Returns the config for
// chaining. `allowedModels` must already have passed validateAllowedModels.
export function applyAllowedModels(config, allowedModels) {
  const list = validateAllowedModels(allowedModels);
  config.allowedModels = list;
  const byAlias = new Map();
  const seenPairs = new Set();
  const closedAliases = new Set();
  /** @type {{alias: string, capability: number} | null} */
  let previous = null;
  list.forEach((entry, i) => {
    const alias = aliasFor(config, entry.model);
    if (alias === null) throw new Error(`allowedModels[${i}].model is not a models key or a model id`);
    const model = config.models[alias];
    if (!model.efforts.includes(entry.effort))
      throw new Error(`allowedModels[${i}].effort is not accepted by its model`);
    // Alias and id name one model: the shared duplicate and contiguity rules
    // must hold for what they resolve to, not only for the spelling used.
    const pair = JSON.stringify([alias, entry.effort]);
    if (seenPairs.has(pair)) throw new Error(`allowedModels[${i}] is a duplicate allowed model/effort pair`);
    seenPairs.add(pair);
    if (previous !== null) {
      if (entry.capability < previous.capability)
        throw new Error(`allowedModels[${i}].capability is below the previous capability; sort the list`);
      if (alias !== previous.alias) {
        if (closedAliases.has(alias))
          throw new Error(`allowedModels[${i}].model appears in more than one block; keep its entries contiguous`);
        closedAliases.add(previous.alias);
      }
    }
    previous = { alias, capability: entry.capability };
    if (!byAlias.has(alias)) byAlias.set(alias, []);
    byAlias.get(alias).push({ effort: entry.effort, capability: entry.capability });
  });
  for (const [alias, spec] of Object.entries(config.models)) {
    const pairs = byAlias.get(alias);
    if (!pairs) {
      spec.autoUse = { cost: 'never', balanced: 'never', quality: 'never' };
      continue;
    }
    spec.capability = Object.fromEntries(pairs.map((p) => [p.effort, p.capability]));
  }
  return config;
}

// allowedModelsSource reports whether a model (id or alias) is in the allowed
// list. True when no allowedModels block is set. It is the source-model gate:
// a session on another model must not be routed by Auto.
export function allowedModelsSource(config, model) {
  const list = config?.allowedModels;
  if (!Array.isArray(list) || list.length === 0) return true;
  const name = typeof model === 'string' ? model.replace(/\[1m\]$/, '') : model;
  return list.some((entry) => {
    if (entry.model === name || entry.model === model) return true;
    const alias = aliasFor(config, entry.model);
    if (alias === null) return false;
    return alias === name || config.models[alias]?.id === name;
  });
}

// allowedModelsEffort reports whether effort is one of the listed efforts for
// this model. True when no allowedModels block is set. It is the Auto target
// ceiling: a model-level allow rule never admits an unlisted effort.
export function allowedModelsEffort(config, model, effort) {
  const list = config?.allowedModels;
  if (!Array.isArray(list) || list.length === 0) return true;
  const name = typeof model === 'string' ? model.replace(/\[1m\]$/, '') : model;
  return list.some((entry) => {
    if (entry.effort !== effort) return false;
    if (entry.model === name || entry.model === model) return true;
    const alias = aliasFor(config, entry.model);
    if (alias === null) return false;
    return alias === name || config.models[alias]?.id === name;
  });
}

// The Claude subagent ladder uses the same capability language as Codex's
// allowed-pair plan: demand 0..3 is the smallest capability that can serve
// the subagent's task. Unlike native Claude Auto's price ranking, equal
// capability takes the earlier allowedModels entry.
const SUBAGENT_DEMAND = ['micro', 'low', 'medium', 'high'];

/** @typedef {{ alias: string, model: string, effort: string, capability: number }} AllowedSubagentPair */

// allowedSubagentPairs resolves the shared list into the model ids Claude
// Code sends. It is [] without an allowedModels block.
/** @param {any} config @param {any[]} [allowed] @returns {AllowedSubagentPair[]} */
export function allowedSubagentPairs(config, allowed = config?.allowedModels) {
  if (!Array.isArray(allowed) || allowed.length === 0) return [];
  const out = [];
  for (const entry of allowed) {
    const alias = aliasFor(config, entry.model);
    const spec = alias === null ? null : config.models?.[alias];
    if (spec) out.push({ alias, model: spec.id, effort: entry.effort, capability: entry.capability });
  }
  return out;
}

// chooseAllowedSubagentPair builds the full demand ladder and returns the
// route for the classifier's tier. Each tier takes the first unused allowed
// pair whose capability reaches it; if none does, the strongest pair is
// reused so a gap in the ratings cannot make the chosen pair weaker. No
// advice uses demand zero; equal capabilities keep list order.
/** @param {AllowedSubagentPair[]} pairs @param {any} advice @returns {AllowedSubagentPair | null} */
export function chooseAllowedSubagentPair(pairs, advice) {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const choice = typeof advice === 'string' ? advice : advice?.choice;
  const demand = Math.max(0, SUBAGENT_DEMAND.indexOf(choice));
  /** @type {AllowedSubagentPair[]} */
  const routes = [];
  const used = new Array(pairs.length).fill(false);
  for (let tier = 0; tier < SUBAGENT_DEMAND.length; tier++) {
    /** @type {AllowedSubagentPair | null} */
    let best = null;
    for (const [i, candidate] of pairs.entries()) {
      if (used[i] || candidate.capability < tier) continue;
      if (best === null || candidate.capability < best.capability) best = candidate;
    }
    if (best === null) {
      for (const candidate of pairs) {
        if (best === null || candidate.capability > best.capability) best = candidate;
      }
    }
    if (best === null) return null;
    routes.push(best);
    const at = pairs.indexOf(best);
    if (at >= 0) used[at] = true;
  }
  return routes[demand] ?? null;
}

// allowedSubagentEffort is the ceiling helper for a subagent whose spawn did
// not come through the allowed ladder (or whose chosen effort is not known).
// An allowed effort is kept; any other effort becomes the highest allowed
// one. Null means there is no allowedModels ceiling for this model, so the
// caller must leave the explicit choice alone.
export function allowedSubagentEffort(config, model, effort) {
  const list = config?.allowedModels;
  if (!Array.isArray(list) || list.length === 0) return null;
  const allowed = ALLOWED_MODEL_EFFORTS.filter((level) => allowedModelsEffort(config, model, level));
  if (allowed.length === 0) return null;
  if (allowed.includes(effort)) return effort;
  return allowed.at(-1);
}
