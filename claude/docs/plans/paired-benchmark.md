# Paired benchmark plan

**Status: open proposal. It has not run and is not authorized.** No engineering benchmark result or held-out outcome exists. No full paired run may start without isolation (see [below](#full-paired-run-isolation)), a new budget and lead approval. [Evaluation](../evaluation.md#what-is-measured) lists what is measured today.

## Goal

Auto needs a quality gate before it can become the default. The gate is a paired benchmark:

- 20 to 30 tasks, each with an automatic pass check. Some tasks come from shadow disagreements.
- A held-out subset, fixed before any capability or margin tuning and not read while tuning.
- Each task runs headless under `table` and `auto`, in all three modes, with two repeats.
- The report gives paired pass/fail flips per task, not only the pass rate. It also gives the actual total cost including retries, and wall time. The harness prints a cost estimate first.

At that size the benchmark is a smoke gate for clear regressions. It cannot prove non-inferiority. The [cutover rule](#cutover-rule) says what `auto` must show.

## What exists

The [benchmark harness](../evaluation.md#benchmark-harness) runs 24 synthetic tasks: 16 are `development` and 8 are `heldout`. They test the harness, not engineering work, and none comes from a shadow disagreement yet. Its only live path is a three-task smoke run of the installed release.

The full matrix is 24 tasks × 2 engines × 3 modes × 2 repeats, which is 288 runs. These are toy tasks. An engineering run can make many inference calls, tool calls and retries, so it needs new token, request, effort and provider budgets before any run.

## Engineering task set

A **separate** evaluation set is proposed. None of it exists as fixtures. Difficulty and activity are author hypotheses, not classifier references, and difficulty does not set a capability value.

Each row needs three things before use:

- A self-contained repository fixture.
- An automatic oracle that the model cannot influence.
- Independent review of the prompt, tool-history presentation, permissions and expected output.

Freeze the fixture and manifest hash and the split before capability or margin tuning. Do not run or read held-out outcomes while tuning.

| ID  | Split   | Activity / demand | Task                                                                  | Oracle                                                  |
| --- | ------- | ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------- |
| E01 | dev     | code / low        | Add integer clamping to a small library                               | Boundary and type tests                                 |
| E02 | dev     | debug / medium    | Repair a parser that mishandles escaped delimiters                    | Existing tests plus hidden escaped and empty cases      |
| E03 | dev     | code / medium     | Add pagination to a small service across handler and storage modules  | Fixture API and deterministic pagination tests          |
| E04 | heldout | code / medium     | Implement stable deduplication across a CLI and helper                | Output and duplicate-order tests                        |
| E05 | dev     | security / high   | Reject traversal and symlink escapes in an archive extractor          | Traversal, symlink and valid-path tests                 |
| E06 | dev     | debug / high      | Fix a cross-module stale cache invalidation defect                    | Concurrent update and expiry regression tests           |
| E07 | heldout | debug / medium    | Fix time boundary logic for expiry at the exact deadline              | Fake-clock boundary tests                               |
| E08 | dev     | ops / medium      | Repair a CI script so test and lint failures reach the exit status    | Controlled subprocess exit-code matrix                  |
| E09 | dev     | review / medium   | Identify seeded unsafe defaults in a short configuration              | Exact structured findings against injected defects      |
| E10 | heldout | debug / high      | Repair nondeterministic retry handling after partial network failures | Deterministic mocked-service request and retry tests    |
| E11 | dev     | code / high       | Add idempotent transaction handling across API and persistence        | Duplicate, concurrent and rollback tests                |
| E12 | dev     | debug / medium    | Fix an off-by-one token budget after a tool continuation              | Transcript fixture and boundary tests                   |
| E13 | heldout | code / low        | Add case-insensitive header lookup that keeps original values         | Mixed-case and missing-header tests                     |
| E14 | dev     | code / medium     | Migrate a versioned configuration and keep unknown fields             | Old and new config round-trip and rejection tests       |
| E15 | dev     | debug / high      | Fix matching failure signatures after an edit and repeated failure    | Scripted transcript: failure, edit, check fails again   |
| E16 | heldout | security / high   | Correct authorization checks across two endpoints sharing a store     | Cross-user read and write and allowed-access tests      |
| E17 | dev     | refactor / medium | Replace duplicate parsing in two modules without changing behavior    | Characterization and randomized input tests             |
| E18 | dev     | ops / low         | Correct shell quoting for filenames with spaces                       | Subprocess tests on spaces and metacharacters           |
| E19 | heldout | code / high       | Implement bounded parallel workers with cancellation and cleanup      | Deterministic concurrency and child-cleanup tests       |
| E20 | dev     | debug / medium    | Fix a multi-file regression after two failed attempts and an edit     | Scripted tool history plus external final tests         |
| E21 | dev     | docs / low        | Correct a documented CLI example for a real edge-case flag            | Run the example against a fixture CLI                   |
| E22 | heldout | ops / medium      | Repair a build pipeline that masks errors in a chained command        | Failure-injection exit-code tests                       |
| E23 | dev     | review / high     | Find a seeded race and a missing transaction rollback                 | Machine-readable findings with location and defect      |
| E24 | heldout | debug / medium    | Fix Unicode normalization inconsistency across reader and index       | Composed and decomposed matching and preservation tests |

All rows are authored examples. 16 are `dev` and 8 are `heldout`.

## Cutover rule

These values were fixed before any data was collected. Changing one needs a recorded reason. Cutover has not happened.

`auto` becomes the default when all of these hold:

- The engine invariant tests pass.
- Replay has no unexplained mismatch, and at least 80% of sessions are usable.
- Shadow has run for at least 30 complete sessions and 1,000 main turns, with at least 200 turns in each evaluated mode.
- In the paired benchmark, no task fails both repeats with `auto` while it passes both with `table`, in any mode. Held-out discordances are reported.
- The benchmark's actual total cost for `balanced` is at most 5% above `table`. This is a tolerance, not a savings claim.
- Replay shows no more reversals per 100 turns than `table`.

After cutover `table` stays selectable. Compare rates per 100 main turns, from at least 1,000 turns on `auto`, with the shadow period. Event rates are observed upward moves, escalations, manual pins and reversals.

| Action           | When                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| Remove the table and `applyMode` | Every event rate is within the larger of +20% of baseline or +0.5 events per 100 turns, and priced cost per turn is at most 120% of baseline |
| Roll back to `table`             | After at least 300 turns on `auto`, the rate of escalations, observed upward moves or manual pins is above the larger of +50% of baseline or +1 event per 100 turns, with at least 5 such events |
| Roll back at once                | An invariant breaks in production                                                                                     |

The replay thresholds in [Read the report](../evaluation.md#read-the-report) (30 sessions, 1,000 turns, 200 per mode) are the same exposure numbers as this rule.

## Full paired-run isolation

The full paired adapter is disabled. A native pass-through or `table` run must never be relabeled `auto`.

The hook reads `routingEngine` from the selected profile file, from a hand-edited `.claude/router.local.json` (or `.claude/<provider>-router.local.json`), and from a stored project override. See [project routing settings](../configuration.md#project-routing-settings). No run-scoped environment or settings override exists. The shared `.claude/router.json` can set the mode only.

Before a real run, choose and build one code-provenance path:

| Path                                                                                       | Gain                                       | Cost                                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------- |
| Add a supplied-router option to `ce`'s model-proxy path, matching its normal launch        | Keeps implicit authentication              | Wrapper maintenance. Must disable the marketplace copy                    |
| Launch `claude-proxy` directly with per-run settings that disable the marketplace router and add a checkout `--plugin-dir` | Exact code provenance | Must reuse an approved authentication interface. Never copy credentials or bypass account policy |
| Run after a release that includes the evaluated code                                       | One plugin copy                            | Does not isolate engine selection or prove checkout provenance            |

Every path also needs a separately approved run-scoped engine override, or an isolated profile that keeps implicit authentication without copying secrets. Only then can each child select `table` or `auto` without editing the user's real router file. None of these changes exists: no wrapper change, engine override, authentication method, live Auto wiring or cutover.

## Second design: twelve tasks, four arms

[`experiments/adaptive/paired-design.md`](../../experiments/adaptive/paired-design.md) holds a second proposal. It has its own manifest, [`paired-manifest.json`](../../experiments/adaptive/paired-manifest.json), and `test/adaptive-paired.test.mjs` checks it. Its status is `design-only-not-authorized`.

| Item        | This plan                                           | Adaptive design                                                          |
| ----------- | --------------------------------------------------- | ------------------------------------------------------------------------ |
| Question    | Can `auto` replace `table`?                         | Compare four arms: `fixed-efficient`, `fixed-capable`, `baseline-auto`, `candidate` |
| Tasks       | 24 toy tasks now, 24 engineering tasks proposed     | 12 synthetic scenarios, T01 to T12                                       |
| Cells       | 2 engines × 3 modes × 2 repeats                     | 4 arms × 12 tasks = 48 arm-runs, at most 2 attempts and 30 minutes each  |
| Order       | Not specified                                       | Seeded SHA-256 order per task, recorded before any run                   |
| Spend       | The harness estimate and a $1.20 smoke reservation  | Illustrative ceiling of $9.34 from example rates, with 20% contingency   |
| Code        | `scripts/benchmark-routing.mjs`                     | None. The manifest and tests only                                        |

The two designs share one idea: hidden acceptance checks and paired pass/fail flips per task. They do not share tasks, arms or code, and neither imports the other. The adaptive design's seed is `adaptive-139-synthetic-v1`, and its `candidate` arm is not defined in the manifest. Do not merge their results. Neither has run.

Neither design is authorized. The adaptive design needs a separate operator approval and an isolation review. It must replace its example rates with an approved catalog and an operator-set spend ceiling, and an unpriced route blocks it.
