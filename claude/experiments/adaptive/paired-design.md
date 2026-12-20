# Paired-task dry-run design

**Status: offline proposal. It has not run and is not authorized.** It makes no provider call, reads no credential and has no live runner. Execution needs a separate operator approval and an isolation review.

## Relation to the benchmark plan

[`docs/plans/paired-benchmark.md`](../../docs/plans/paired-benchmark.md) is the other open proposal. It plans a `table` against `auto` benchmark on the harness `scripts/benchmark-routing.mjs`. This design is separate:

- It has its own manifest, [`paired-manifest.json`](paired-manifest.json), with 12 synthetic scenarios (T01 to T12), four arms and seed `adaptive-139-synthetic-v1`.
- It shares no task, arm or code with that plan. Neither file imports the other. Do not merge their results.
- It shares one idea: hidden acceptance checks and paired pass/fail flips per task.
- The manifest does not define what the `candidate` arm is.

`test/adaptive-paired.test.mjs` checks the manifest: 12 tasks, arms × tasks equals the arm-run cap, the cost ceiling, and the seeded order.

## Design

- Arms: `fixed-efficient`, `fixed-capable`, `baseline-auto`, `candidate`.
- Use isolated, identical fixtures. A hidden-check author works apart from the arm prompts.
- Per task, sort the arms by SHA-256(`seed:taskId:arm`) and record the order before any run.
- Cap each arm at two attempts and 30 minutes. The total is 48 arm-runs, with a hard spend stop.
- Hidden checks assess task acceptance, not the status of the test command. A missing result is not measured and never counts as a pass.

## Spend ceiling

The estimate per attempt is the maximum input price × input tokens + the maximum output price × output tokens + the cache-write upper bound. Multiply by attempts and arm-runs, add 20%, and round up to cents.

For the manifest's example catalog: 48 runs × 2 attempts × ($0.006 input + $0.015 output + $0.06 cache write) = $7.776. With contingency the ceiling is $9.34.

This is a design estimate. It is not an authorization or an invoice forecast. An unknown or unpriced route blocks execution. Replace the synthetic rates with an approved catalog and an operator-set ceiling.

## Report

- Paired pass/fail flips by task against baseline Auto and against each control.
- Requests, switches and reversals, cache counters, payment pools and unknowns, each separate.
- No pooling across catalogs. No quality or invoice claim from replay.
