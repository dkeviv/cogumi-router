---
worth: yes
where: .agents/skills/live-check/SKILL.md:25
added: 2026-12-16
---

# live-check offers `routingEngine: "shadow"`, but shadow still moves the model

The skill's settings line says `{"routingEngine":"shadow"}` sets the engine, next to the other overrides a check uses to hold Router still. With shadow, Router still routes every turn: the table engine applies its route and the Auto engine only records a proposal. In the 2026-12-16 joint check with claude-proxy, a session started with shadow to keep Sonnet moved two turns to Haiku, and the run had to start again with `/router off` ("Routing off: Claude's model is kept").

The skill should say how to keep Claude's model for a check, by sending `/router off` after `start`, and that shadow does not do it. Keep the shadow line for checks of the proposal itself.
