---
worth: later
added: 2026-12-16
---

# A fresh session's second turn writes the first system-role message to the cache again

In Claude Code 2.1.348 the first system-role message in `messages` goes out on turn 1 as a content array with a `cache_control` mark, and on turn 2 as a plain string without one, when the mark moves to the previous reply and the new user message. The API then misses the turn-1 entry for that block. In real `claude -p` calls on Sonnet 5.5, turn 2 read only the tools and system prompt, about 25.5K tokens, and wrote about 27K again: about $0.10 a session at list prices, all on 1h writes five seconds apart. It happens with the plugin off too, and a local capture of both requests showed the same `thinking` and `output_config`, so neither Router nor the effort causes it.

An interactive session does not show it: on 2026-12-16 a fresh interactive session (Claude Code 2.1.348, Router on, through claude-proxy) read the whole turn-1 prefix on turn 2, 45,091 tokens, and wrote 4,738. So the loss is seen only with `-p` and stream-json input, which Router rarely routes.

What settles it: a capture of a `-p` session with plain text input, to tell whether stream-json input is the cause. Then report the change of serialization to Claude Code. Router needs no change while interactive sessions are not affected.
