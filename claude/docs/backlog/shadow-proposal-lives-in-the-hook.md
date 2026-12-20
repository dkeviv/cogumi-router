---
worth: later
where: hooks/native-router.mjs:2053
added: 2026-12-13
---
# `shadowProposal` could move to `lib/`

The hook is 5,312 lines. A call-graph scan on 2026-12-13 found about 2.5% that can move, because almost every function
takes `$` or router state. `shadowProposal` is the one candidate: about 120 lines built from `lib/` calls, covered by
about 60 hook tests.

Unknown: whether moving 120 lines is worth the churn. Measure again before proposing a wider split.
