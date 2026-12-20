---
worth: later
where: scripts/benchmark-routing.mjs:477
added: 2026-12-15
---
# a benchmark run cannot choose the engine or the code under test

`--live` without `--smoke` always fails: no run-scoped override selects `table` or `auto`, and the smoke run uses the
installed release, not the checkout. The plan compares
[three code-provenance paths](../plans/paired-benchmark.md#full-paired-run-isolation); the choice is open. Each also
needs an approved engine override, or an isolated profile that copies no secrets.

Unknown: the same authorization as `benchmark-tasks-are-toys`, and which path.
