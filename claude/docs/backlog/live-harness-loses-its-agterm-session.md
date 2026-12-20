---
worth: yes
where: scripts/live.mjs:54
added: 2026-12-16
---

# `npm run live -- say` can fail with `no such session` for a session that `start` just made

On 2026-12-16 `npm run live -- start` created the `router-live` session and wrote its id, and the next `say` failed with `no such session: <id>`. `agtermctl session text --target <id> --socket "$AGTERM_SOCKET"` read the same session at once, and the check went on with direct `agtermctl` calls.

The `agterm` helper at the cited line passes neither `--socket` nor `--window`. The agterm skill says to pass `--socket "$AGTERM_SOCKET"` on every call when it is set, because `agtermctl` never reads it, and session commands look in the frontmost window's tree unless `--window` names one. Here `AGTERM_SOCKET` named the default socket file, so the cause is not confirmed: the likeliest is that another window came to the front between `start` and `say`.

A fix passes `--socket` when `AGTERM_SOCKET` is set and keeps the window the session was made in (`AGTERM_WINDOW_ID`, or the window `tree --json` shows for it) for every later call. Check it by bringing another agterm window to the front between `start` and `say`.
