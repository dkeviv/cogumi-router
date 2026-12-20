---
worth: yes
where: lib/costs.mjs:36
added: 2026-12-15
---
# plan pressure reads only Claude's windows; other plan accounts are blind

`planPressure` is true only when a Claude 5h or 7d window is at 85% or more and every `billing: "plan"` model is a Claude model on the plan account. A profile with another plan account (Codex, or Synthetic on its own `synthetic` account) never gets pressure, and no account other than Claude's is read at all. Holds start only after a failure, often without a reset time (see the StopFailure notes in the user's memory).

## What providers expose (researched 2026-12-15)

No standard exists. The IETF `RateLimit` / `RateLimit-Policy` header draft (draft-ietf-httpapi-ratelimit-headers-12) is not an RFC, and no provider in use sends it.

| Provider | Mechanism | Unit, window |
| --- | --- | --- |
| Anthropic API key | headers `anthropic-ratelimit-{requests,tokens}-{limit,remaining,reset}` | per-minute bucket |
| Claude Max (OAuth) | Claude Code's `rateLimits` (5h, 7d), already read by `planLimits`; undocumented `anthropic-ratelimit-unified-*` headers | % of rolling window |
| Codex (ChatGPT plan) | headers `x-codex-{primary,secondary}-{used-percent,window-minutes,reset-at}`; a usage poll in the Codex CLI | % of 5h and weekly windows |
| Synthetic | `GET /v2/quotas`, free; `planWeeklyLimit.percentRemaining` regains 2% about every 3.4h | % of a weekly credit budget, spent by tokens |
| DeepSeek, Kimi | `GET /user/balance`, `GET /v1/users/me/balance` | money, prepaid |
| Z.ai, MiniMax | unofficial quota endpoints only | % or requests per window |
| OpenRouter | `GET /api/v1/key` | money, calendar reset |

On Synthetic the 5-hour request counter in `/v2/quotas` did not move during tests; only the weekly budget did, and its meter does not follow Synthetic's list prices (Kimi K3.1 Pro spent about 13x DeepSeek per token).

## A shape that fits them

A per-account snapshot: `{ account, meter: window | credits | balance, unit, used or remaining, windowSec, resetsAt, regenPerHour, source: header | poll | failure, observedAt }`.

- `lib/`: the type, one pure parser per provider (headers or JSON in, snapshots out) and a `pressure(snapshots, now)` that replaces the boolean, with the current Claude path as one adapter so its output does not change. Fixture tests, no engine.
- claude-proxy sees every upstream reply and holds the keys, so it is the natural place to keep the last header values and to poll `/v2/quotas` for all sessions, behind a loopback endpoint. It does not do either today.
- Hook file: read that endpoint with a TTL off the turn path, feed per-account pressure to Auto, add pre-emptive holds near 100%, and show one pane row per account (bar, % used, resets in, source, age; stale greys out).
- A stale or missing reading is unknown, never zero pressure. Logs name the account, never a balance or key. Unofficial endpoints stay opt-in.

A regenerating budget (Synthetic) needs pacing, not a threshold: compare what is left with the regain rate and spend above a reserve.
