---
worth: yes
where: lib/evidence.mjs:12
added: 2026-12-14
---
# no bundled benchmark rates review directly

P1. Every bundled rating is low confidence, and review has no direct suite (`docs/evidence.md`). Add, in this order:
[ReviewBench](https://github.com/review-bench/ReviewBench) and [harnesseval](https://github.com/dsifry/harnesseval) for
review, then [tau2-bench](https://github.com/sierra-research/tau2-bench) as a weak signal for ops and plan.

All three were MIT with machine-readable rows on 2026-11-22; check the license and the model coverage again first. They
rate an agent with its configuration, not a raw model.
