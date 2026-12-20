# Recorded evidence

This directory holds probes, drivers and sanitized results from checks of the router. It is not part of the shipped plugin. The production Mod is [hooks/native-router.mjs](../../hooks/native-router.mjs). [Evaluation](../../docs/evaluation.md) says what the results show and do not show.

Every result uses synthetic prompts and fixtures. None measures savings or answer quality. Each ran on one Claude Code version, and a newer build may behave differently.

## Provider checks

All ran on 2026-10-31. The native runs used Claude Code 2.1.316. The estimated list price of every run together was about $0.0625 ([spend record](results/provider-experiment-spend.json)). That is an estimate, not an invoice.

| Provider | Check                                         | Result                           | Artifact                                                                |
| -------- | --------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------- |
| All      | Raw controls: adaptive thinking plus effort   | 20 of 20 requests returned 200   | [provider-controls.json](results/provider-controls.json)                 |
| MiniMax  | One JSON task per activity and route         | 28 of 28 exact checks passed     | [provider-routes-minimax.json](results/provider-routes-minimax.json)     |
| MiMo     | One JSON task per activity and route         | 12 of 14 passed                  | [provider-routes-mimo.json](results/provider-routes-mimo.json)           |
| Kimi     | One JSON task per activity and route         | 21 of 21 passed                  | [provider-routes-kimi.json](results/provider-routes-kimi.json)           |
| MiniMax  | Native Mod: streaming and Read continuation  | Passed. Effort max to low        | [provider-native-minimax.json](results/provider-native-minimax.json)     |
| MiMo     | Native Mod: streaming and Read continuation  | Passed. Pro to Flash             | [provider-native-mimo.json](results/provider-native-mimo.json)           |
| Kimi     | Native Mod: streaming and Read continuation  | Passed. Effort max to low        | [provider-native-kimi.json](results/provider-native-kimi.json)           |

All three native runs showed positive cache reads on tool continuations.

Limits:

- The MiniMax rows ran on M3.1 Flash. They are no evidence for the current MiniMax preset model.
- MiMo Flash returned objects instead of module names for `explore`, and added prose to a correct `plan` array. Pro passed both. The failures are kept, with no retry.
- HTTP 200 cannot tell a used field from an ignored one. A MiMo request with effort that succeeds does not show different reasoning depth.
- The route checks use small code-contract tasks, not repository work. Low effort also passed them, so they do not show that high or max effort is needed.
- The spend record also holds the console totals of a first native pass. Stricter assertions replaced that pass.
- Not tested: images and video, near-1M context, compaction or rewind with provider thinking signatures, forced tool choice, sustained rate limits, subscription eligibility, per-activity task quality.

Repeat a check only with a fresh spend approval. Both commands bill, and each enforces a ceiling per invocation only:

```sh
node scripts/probe-provider-routes.mjs <minimax|mimo|kimi> <budget-usd>
node experiments/mod-router/scripts/provider-live.mjs <minimax|mimo|kimi> <budget-usd>
```

`provider-live.mjs` is a temporary forwarder for this experiment. The shipped router never proxies requests. `npm run test:providers` ([provider-acceptance.mjs](scripts/provider-acceptance.mjs)) runs the production Mod against a loopback API and bills nothing.

## Router checks

The persistent and engine rows ran on Claude Code 2.1.289 with an early prototype and the Team package of that time.

| Check                                                        | Result                                                          | Artifact                                                                           |
| ------------------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| HTTP deadline, retry, slow body, burst admission             | 20 timeout samples, p95 1504 ms. One request stayed pending     | [native-http-acceptance.json](results/native-http-acceptance.json)                  |
| Clear, circuit expiry, reload, replacement, unload, resume   | All six passed                                                  | `results/persistent-<name>-acceptance.json`                                         |
| Interrupt during the main controller's classifier wait       | Late advice discarded. Socket closed in 4 ms                    | [native-interrupt-acceptance.json](results/native-interrupt-acceptance.json)        |
| Native engine fallback                                       | The next tool step kept the fallback model                      | [native-fallback-acceptance.json](results/native-fallback-acceptance.json)          |
| Deferred MCP tool with a 128,000 output-token setting, Haiku | Direct and rewritten requests both succeeded                    | [deferred-tool-output-gate.json](results/deferred-tool-output-gate.json)            |
| Request shape per routed model, loopback stub                | Real engine builds each request. Records names only             | [native-compat-acceptance.json](results/native-compat-acceptance.json)              |
| Billed pin chain, five turns, each with a Read call          | No request rejected                                             | [native-live-compat-acceptance.json](results/native-live-compat-acceptance.json)    |
| Installed package and authenticated classifier               | One router active. Native Sonnet replied                        | [team-canary.json](results/team-canary.json)                                        |
| Unload of the installed router                               | No router active. Native Sonnet replied                         | [team-rollback.json](results/team-rollback.json)                                    |
| Signed thinking across models and large inputs               | Accepted, up to 589,481 input tokens on Opus                    | [runtime-gates.json](results/runtime-gates.json)                                    |
| Fable 5.2 beside the 5.5 models (Claude Code 2.1.322)        | All 7 turns passed. Every effort level was accepted             | [fable-switch-acceptance.json](results/fable-switch-acceptance.json)                |

## Routing checks

| Check                                                    | Result                                                                | Artifact                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Activity routing live, Claude Code 2.1.296, 2026-10-10   | Pass, including reads of older stored counts                          | [activity-live-acceptance.json](results/activity-live-acceptance.json)                      |
| Mode routing live, 2.1.306, 2026-10-21, one run per mode | Pass for L1 to L7. Turn-1 classifier variance noted                   | [mode-live-acceptance.json](results/mode-live-acceptance.json) and `mode-live-*.png`        |
| Classifier on 20 mode prompts                            | 13 tier matches, 19 activity matches, no violations                   | [mode-probe-jev.json](results/mode-probe-jev.json)                                          |
| Activity probe, 70 prompts per classifier                | See [Evaluation](../../docs/evaluation.md#activity-probe-set)         | `results/activity-probe-<classifier>.json`                                                  |
| Which model a subagent runs on                           | The hook beats frontmatter and environment. Explore ignores the variable | [agent-spawn-probe.json](results/agent-spawn-probe.json)                                 |
| Subagent routing live, 2026-10-10                        | Explore ran on Haiku. Pinned and explicit models passed through       | [subagent-routing-live.json](results/subagent-routing-live.json)                            |
| Workflow subagent models in one session                  | 22 of 24 answered on Opus                                             | [workflow-subagent-models.json](results/workflow-subagent-models.json)                      |
| Benchmark harness on an installed release                | Three passing table-only checks. Harness mechanics only               | [benchmark-harness-smoke.json](results/benchmark-harness-smoke.json)                        |
| Historical decision replay, 2026-09-23 to 2026-10-04     | Coverage and bounds. No measured savings                              | [trace-evaluation.json](results/trace-evaluation.json)                                      |

`spawn-probe/` is the probe Mod behind `agent-spawn-probe.json`.

## Reproduce

From the repository root, with Team authentication:

```sh
node experiments/mod-router/scripts/launch-team-native.mjs
node experiments/mod-router/scripts/interrupt-acceptance.mjs
node experiments/mod-router/scripts/persistent-acceptance.mjs <clear|circuit|reload|replace|resume|unload>
node experiments/mod-router/scripts/team-canary.mjs
node experiments/mod-router/scripts/fallback-acceptance.mjs
node experiments/mod-router/scripts/compat-acceptance.mjs
node experiments/mod-router/scripts/live-compat-acceptance.mjs
```

The candidate launcher builds a temporary plugin and disables the installed router for that launch. The persistent drivers use `ce peer-team` and synthetic loopback classifier credentials. The canary uses the installed package and real provider requests. Circuit expiry takes at least 60 seconds. The drivers remove temporary plugins and close their child processes.

## Historical code

- `hooks/register.mjs` in this directory (not the root `hooks/`) is a prototype that picks a model from a `[router-mod:haiku|sonnet|opus]` prompt marker. `hooks/acceptance.mjs` is a classifier probe that `native-candidate.mjs` copies into its temporary plugin.
- `lib/legacy-*.mjs` keeps the gateway's v0.8 cost arithmetic, configuration and request rewriting for comparison. `trace-eval.mjs` and `messages-stub.mjs` import it.
- The production Mod imports no gateway code and no Node API.
