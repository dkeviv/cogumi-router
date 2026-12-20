// Research probe, never shipped. /fp [effort] runs one $.model.fork and prints the result.
// PROBE_EFFORTS (JSON array) sets the effort of each turn.step in order, as Router's own turn.step rewrite does;
// a null entry leaves the step alone.
export function register(on) {
  let step = 0;
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'fp', description: 'fork probe' });
    return next(e);
  });
  on('command.run', async ($, e, next) => {
    if (e.command !== 'fp') return next(e);
    const effort = e.args?.trim() || undefined;
    const result = await $.model.fork({ prompt: 'PROBE-FORK-PROMPT', ...(effort ? { effort } : {}) });
    return { text: JSON.stringify(result) };
  });
  on('turn.step', async function* ($, e, next) {
    const plan = JSON.parse((await $.env.get('PROBE_EFFORTS')) ?? '[]');
    const effort = plan[step++];
    return yield* next(effort ? { ...e, effort } : e);
  });
}
