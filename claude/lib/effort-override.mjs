import { EFFORTS } from './config.mjs';
import { cachePolicy, effortSharesCache } from './cost.mjs';
import { steppedEffort } from './modes.mjs';
import { isSameModel } from './route.mjs';

// Bind only an observed, unambiguous physical model and an exact supported named effort.
export function bindEffort(config, served, direction) {
  if (!served || typeof served.model !== 'string' || typeof served.effort !== 'string') return null;
  if (direction !== 'up' && direction !== 'down') return null;
  const matches = Object.entries(config.models).filter(
    ([, spec]) => isSameModel(spec.id, served.model) || isSameModel(served.model, spec.id),
  );
  if (matches.length !== 1 || !matches[0]) return null;
  const [alias, model] = matches[0];
  if (!EFFORTS.includes(served.effort) || !model.efforts.includes(served.effort)) return null;
  const effort = steppedEffort(config, { model: alias, effort: served.effort }, direction === 'up' ? 1 : -1);
  if (!effort) return null;
  const policy = cachePolicy(config, served.model);
  const cache =
    policy.mode === 'disabled'
      ? 'disabled'
      : policy.effortScope === 'separate'
        ? 'separate'
        : policy.effortScope === 'unknown'
          ? 'unknown'
          : effortSharesCache(config, served.model)
            ? 'shared'
            : config.effortSplitsCache
              ? 'separate'
              : 'unknown';
  return { model: alias, id: served.model, from: served.effort, effort, cache };
}
