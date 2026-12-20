# Agent guide

Router is a Claude Code Mod with zero runtime dependencies: `hooks/native-router.mjs` holds the engine calls, `lib/` the pure logic. The hook is over 5,000 lines: search it with grep and read line ranges. [CONTRIBUTING.md](CONTRIBUTING.md) has the layering, test conventions and lessons from review; read the section your change touches.

- Run `npm run setup` once per clone. Worktrees install their own tools. Never run `npm install` at the root.
- Run `npm test` while you work. `git commit` fixes the format and checks lint and types; `git push` runs all of CI. Fix a failure rather than skip the hook.

When you find a bug or an improvement that the current task does not need, keep the task as it is and record the finding:

- Add `docs/backlog/<slug>.md` in the [backlog format](CONTRIBUTING.md#backlog), or update the item that already covers it. Write down what you saw and where, so that someone without your context can act on it.
- Commit it on its own, on the branch you are on, so that it is not lost with the worktree. Then go back to the task, and name the item in your final report.
- Fix it now only when it blocks the task or your change caused it. Report a security or data-loss risk to the person at once, as well as recording it.

What no tool checks:

- Functions that take the engine's `$` stay in the hook file, because the engine does not follow `$` across an import. `lib/` keeps no module state, so it is tested without the engine.
- `ui.render` writes no state. Renderers draw only the model they get, with colours from `lib/ui/tokens.mjs`.
- No engine API newer than `MIN_CLAUDE_CODE` (`lib/config.mjs`). CI tests on that build; a local pass on a newer `claude` proves nothing.
- A bug fix starts with a failing regression test built on `test/harness.mjs`, whose stubs refuse what the engine refuses.
- Regenerate goldens (`UPDATE_GOLDEN=1`) only for an intended change, and name them in the PR.
- Write CHANGELOG lines in the user's words.
- Errors and logs name a setting, never its value.
