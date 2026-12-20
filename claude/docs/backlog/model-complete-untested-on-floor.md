---
worth: yes
where: lib/config.mjs:492
added: 2026-12-14
---
# `$.model.complete` has no engine test on the floor build

Router could classify with the session's own credentials if `$.model.complete` works on `MIN_CLAUDE_CODE`. The 1.40
spike found `$.model.complete`, `model.classify` and `timeoutMs` in the 2.1.332 binary with `strings`, but never ran it.
The contract and the behavior there are unknown, and the symbols alone do not justify a higher floor.

The documentation is from 2.1.346, in the files the `/plugin-authoring` skill extracts. It is not a contract for the
floor:

- `reference.md:305`: the call runs on the session's own client and is billed to the session's credentials.
- `types/claude-code.d.ts:3613`: `timeoutMs`, an abort `signal` and a JSON `schema`. The reference says that a provider
  without schema support receives no schema.
- `types/claude-code.d.ts:3704`: `$.model.classify` returns one label, not the structured advice Router needs, so test
  `complete` first.

What the 2026-12-16 fork spike (`experiments/fork-effort-check/README.md`) found on 2.1.348: the test kit's `$` has no `model`
noun, so a test cannot call `$.model.complete` or `$.model.fork`; only a plugin hook can. A test then stubs the call with
`on('model.complete', () => ({ value: { isAnswered: true, text, model, usage } }))`: nothing is sent or billed, and an unstubbed call fails
with `no implementation for model.complete`. The stub stands for the engine, so such a test checks how Router handles a result, not what
`complete` does on the floor build. Router has no caller yet, so the test needs the product code first (the probe mod's
`mod/test/fork.test.ts` shows the shape). What the floor build does can only be seen by running that test on exactly `MIN_CLAUDE_CODE`,
or a real `claude -p` against the loopback fake API (`capture.mjs`).

Add a `test/*.test.ts` engine test for a plain call, `timeoutMs` and an abort. CI runs `npm run test:plugin` on exactly
`MIN_CLAUDE_CODE`, so a green run there settles it; a local pass on a newer `claude` does not. The engine test can stub the model, so no call is billed.

Blocks `session-credential-classifier`.
