// The allowedModels editor's pure data: one row per configured model, the
// highest allowed effort, and the capability rows at or below it. The stored
// form stays the shared ordered {model, effort, capability} list.

import { aliasFor } from '../../allowed-models.mjs';

export const CAPABILITY_VALUES = [0, 0.5, 1, 1.5, 2, 2.5, 3];

const alias = (config, model) => aliasFor(config, model) ?? model;

function block(list, config, name) {
  return list.filter((entry) => alias(config, entry.model) === name);
}

function replaceBlock(list, config, name, entries) {
  const out = [];
  let placed = false;
  for (const entry of list) {
    if (alias(config, entry.model) === name) {
      if (!placed) out.push(...entries);
      placed = true;
    } else out.push(entry);
  }
  if (!placed) out.push(...entries);
  return out;
}

/** The named model's allowed efforts, in the model's effort order. */
export function allowedEfforts(config, list, name) {
  const spec = config.models[name];
  const entries = block(list, config, name);
  if (!spec) return [];
  return spec.efforts.filter((effort) => entries.some((entry) => entry.effort === effort));
}

/** The highest allowed effort of an allowed model, else null. */
export function allowedMax(config, list, name) {
  const efforts = allowedEfforts(config, list, name);
  return efforts.at(-1) ?? null;
}

/**
 * Rows for the editor: every configured model, whether it is allowed, its
 * highest allowed effort, and every supported effort at or below that max
 * with its configured rating (null when the stored list has no entry yet).
 */
export function allowedModelRows(config, list) {
  return Object.entries(config.models).map(([name, spec]) => {
    const max = allowedMax(config, list, name);
    const entries = block(list, config, name);
    const eligible = max === null ? [] : spec.efforts.slice(0, spec.efforts.indexOf(max) + 1);
    return {
      name,
      title: spec.id ?? name,
      allowed: max !== null,
      max,
      efforts: eligible.map((effort) => ({
        effort,
        capability: entries.find((entry) => entry.effort === effort)?.capability ?? null,
      })),
    };
  });
}

// Choosing a max effort (or null for not allowed) creates every supported
// effort below it. Existing ratings stay; a new effort takes the nearest
// existing rating (before it, else after it, else 0), keeping a block's
// capability order valid. The caller's validator still decides whether the
// resulting order is valid.
export function setAllowedMax(config, list, name, max) {
  const spec = config.models[name];
  if (!spec) return list;
  if (max === null) return replaceBlock(list, config, name, []);
  const at = spec.efforts.indexOf(max);
  if (at < 0) return list;
  const old = block(list, config, name);
  const range = spec.efforts.slice(0, at + 1);
  const ratings = range.map((effort) => old.find((entry) => entry.effort === effort)?.capability ?? null);
  for (let i = 0; i < ratings.length; i += 1) {
    if (ratings[i] !== null) continue;
    let fill = 0;
    if (i > 0) fill = ratings[i - 1];
    else {
      const next = ratings.find((rating) => rating !== null);
      if (typeof next === 'number') fill = next;
    }
    ratings[i] = fill;
  }
  const entries = range.map((effort, i) => ({ model: name, effort, capability: ratings[i] }));
  return replaceBlock(list, config, name, entries);
}

// A rating edit needs an entry: the editor only offers efforts at or below
// the ceiling, so an unrated legacy gap gets its first entry here.
export function setAllowedCapability(config, list, name, effort, value) {
  const spec = config.models[name];
  if (!spec?.efforts.includes(effort)) return list;
  if (allowedMax(config, list, name) === null) return list;
  const entries = block(list, config, name).map((entry) =>
    entry.effort === effort ? { ...entry, model: name, capability: value } : entry,
  );
  if (!entries.some((entry) => entry.effort === effort)) {
    entries.push({ model: name, effort, capability: value });
    entries.sort((a, b) => spec.efforts.indexOf(a.effort) - spec.efforts.indexOf(b.effort));
  }
  return replaceBlock(list, config, name, entries);
}
