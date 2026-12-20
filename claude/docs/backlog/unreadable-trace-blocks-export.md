---
worth: yes
where: lib/replay-trace.mjs:689
added: 2026-12-14
---
# one unreadable trace fails every export

`mergeTraceExport` throws on a record `readTrace` cannot decode, so one bad session makes `/router trace export` fail
for all of them. In the session that owns the record, `mergeHeld` (`hooks/native-router.mjs:676`) throws `conflict` on
each flush, so its trace is never written again.

Export the readable sessions and name what was skipped. For the writes, decide between replacing the bad record and
leaving it.
