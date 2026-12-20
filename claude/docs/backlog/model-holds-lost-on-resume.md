---
worth: later
where: lib/failover.mjs:257
added: 2026-11-22
---
# model holds do not survive a resume

An account hold outlives the session, but a model hold lives only in the session's loop, so `claude --continue`
sends the next turn to the model that just failed. A resumed agent also keeps the model of its first spawn; a hook
can only refuse that resume, not change it.

Unknown: whether a model outage often outlasts a restart. If it does, persist model holds the way account holds are
stored; if not, one failed request after a resume is cheaper than another store record.
