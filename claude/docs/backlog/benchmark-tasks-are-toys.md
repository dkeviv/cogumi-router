---
worth: later
where: test/fixtures/benchmark-routing.json:3
added: 2026-12-15
---
# the benchmark has no engineering tasks

The harness holds 24 synthetic `json-equal` tasks that only test the harness. The
[paired benchmark plan](../plans/paired-benchmark.md#engineering-task-set) proposes 24 engineering tasks, E01 to E24, and
none exists as a fixture. Tasks taken from shadow disagreements are missing too.

Each task needs a self-contained repository fixture, an oracle the model cannot influence, and an independent review.
Freeze the manifest hash and the held-out split before any tuning.

Unknown: whether the maintainer will authorize a full run. Without one, the fixtures have no use.
