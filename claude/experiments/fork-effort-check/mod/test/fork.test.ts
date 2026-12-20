// What an engine test can and cannot say about $.model.fork. Run: claude plugin test experiments/fork-effort-check/mod
// The test kit's `$` has no `model` noun: only a plugin's own `$` reaches $.model, so the probe mod's /fp command makes the call.
// A hook added with `on('model.fork', ...)` stands for the engine, so nothing is sent and nothing is billed.
import { expect, test } from 'claude-code/testing';

const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

async function runFp($: any, on: any, args = '') {
  on('command.register', () => ({ value: { command: 'fp' } }));
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }));
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  return $.command.run({ command: 'fp', args });
}

test('a stubbed fork answers nothing-to-fork and the plugin sees the request it sent', async ($, on) => {
  const seen: unknown[] = [];
  on('model.fork', (_$, e) => {
    seen.push(e);
    return { value: { isAnswered: false, reason: 'nothing-to-fork', usage } } as never;
  });
  const out = await runFp($, on, 'low');
  expect(JSON.parse(out.text.replace(/^fork-probe: /, '')).reason).toBe('nothing-to-fork');
  expect(seen).toEqual([{ prompt: 'PROBE-FORK-PROMPT', effort: 'low' }]);
});

test('an unstubbed fork is refused by the kit, never sent', async ($, on) => {
  await expect(runFp($, on)).rejects.toThrow(/no implementation for model.fork|no implementation for command.run/);
});
