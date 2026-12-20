---
worth: yes
where: lib/ui/model/format.mjs:26
added: 2026-12-13
---
# tests set `process.env.TZ` because formatters take no zone

`clockText`, `lib/costs.mjs:168`, `lib/usage.mjs:165`, `lib/decisions.mjs:495` and `lib/holds.mjs:39` use the process
zone, so more than a dozen test files set `process.env.TZ`. Pass the zone in.
