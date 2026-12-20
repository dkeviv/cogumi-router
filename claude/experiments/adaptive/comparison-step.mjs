// Offline intervention: the caller supplies fresh policy candidates and retains Auto's goal state.
// No classifier answers or cache observations are generated here.
export function stepOverride({
  state,
  goalId,
  goal,
  incumbent,
  candidates,
  config,
  facts,
  advice,
  pin,
  recovery,
  reset,
  effortSharesCache,
  acceptPhase,
}) {
  const next = state?.goalId === goalId ? { ...state } : { goalId, revoked: false, saved: null };
  if (goalId == null) return { state: next, route: null, action: 'policy' };
  const phase = acceptPhase(config, advice);
  const contrary =
    reset || facts.failure || facts.edit || facts.delegation || !['report', 'verify', 'execute'].includes(phase);
  const blocked =
    contrary ||
    pin != null ||
    recovery ||
    (!facts.progress && !(advice?.continuation >= config.policy.continuationMass)) ||
    !facts.dwellAllowed ||
    !facts.checkpoint;
  const find = (route) => candidates.find((c) => c.route.model === route?.model && c.route.effort === route?.effort);
  if (next.saved && blocked) {
    const saved = find(next.saved);
    const policyOnly = reset || pin != null || recovery;
    next.saved = null;
    next.revoked = true;
    // Never restore a route that has become ineligible. The ordinary policy decides instead.
    return {
      state: next,
      route: !policyOnly && saved?.eligible ? saved.route : null,
      action: !policyOnly && saved?.eligible ? 'restore' : 'policy',
    };
  }
  if (next.saved) {
    const current = find(incumbent);
    if (current?.eligible && find(next.saved)?.eligible) return { state: next, route: incumbent, action: 'hold-step' };
    next.saved = null;
    next.revoked = true;
    return { state: next, route: null, action: 'policy' };
  }
  if (blocked || next.revoked || !Number.isFinite(goal)) return { state: next, route: null, action: 'policy' };
  const current = find(incumbent);
  const model = config.models[incumbent?.model];
  if (!current?.eligible || !model || !effortSharesCache(config, model.id) || !Number.isFinite(current.capability))
    return { state: next, route: null, action: 'policy' };
  const lower = candidates.find(
    (c) =>
      c.eligible &&
      c.route.model === incumbent.model &&
      model.efforts.indexOf(c.route.effort) >= 0 &&
      model.efforts.indexOf(c.route.effort) < model.efforts.indexOf(incumbent.effort) &&
      Number.isFinite(c.capability) &&
      c.capability === current.capability - 0.5 &&
      c.capability >= goal - 0.5 &&
      c.estimate &&
      current.estimate &&
      c.estimate.maxUsd <= current.estimate.maxUsd,
  );
  if (!lower) return { state: next, route: null, action: 'policy' };
  next.saved = incumbent;
  return { state: next, route: lower.route, action: 'step' };
}
