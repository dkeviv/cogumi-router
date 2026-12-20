---
worth: later
where: hooks/native-router.mjs:4474
added: 2026-12-15
---
# a model switch between the decision and the request still sends the old route

With Table or Shadow, a person's model switch that lands after the route is chosen and before the request goes out turns
routing off, but that one request still runs on the route chosen before. Only Auto reads the mode again before
`sendRouted`. Found by review, not seen in use: the window is the few milliseconds of state writes between the two, and
the next request runs on the person's model.

A fix reads the mode again for every engine right before the request goes out and sends the original request when routing
went off. It must keep a pinned turn's route. `beforeRequest` in `test/hook-activity.test.mjs` already switches in this
window; extend that test to check the model of the request. Do it when a change touches `sendRouted`.
