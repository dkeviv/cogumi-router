# Cache economics

One CLI that measures how the prompt cache behaves in your real Claude Code sessions. It reads the transcripts
(`*.jsonl`) and prints aggregate rows only: no path, session ID or prompt text. Zero dependencies, Node stdlib only.

```sh
node experiments/cache-economics/cache-economics.mjs <providers|returns|ttl|waits> [--days N] [projects dir ...]
```

The default is `--days 30` and `~/.claude/projects`. Pass several directories to add profiles, for example
`~/.claude/projects ~/.claude-other/projects`. Only transcripts changed in the last N days are read. Keep the output
to yourself: it describes your own usage. Run `npm test` for the tests.

## Definitions

- **Request**: one assistant message, counted once by its message ID. The prompt is `input + cache read + cache write`
  tokens. Synthetic messages are skipped.
- **Chain**: the main conversation, or one subagent (sidechain).
- **Continuation**: the next request of a chain on the same model as the one before it, with a previous prompt over
  2000 tokens and a prompt at least 90% of the previous one.
- **Hit**: a continuation (or return) that reads at least 80% of the previous prompt from the cache.
- **Miss**: one that reads less than 20% of it. A read in between is neither, so `hits + misses <= total`.
- **Return**: a main-chain request on a model after requests on other models, compared with that model's last request.
  It counts when the prompt is at least 90% of the old one.
- **Requests away**: how many requests ran on other models between the old request and the return. The API looks back
  a limited number of blocks, so a return far away misses even inside the TTL.
- **Gap buckets**: the time from the previous request, `<1m`, `1-5m`, `5-15m`, `15-60m`, `1-3h`, `>3h` for
  continuations; `<5m`, `5-60m`, `>60m` for returns. Away buckets are `<=6`, `7-20`, `>20`.

## Subcommands

### providers

Per model with at least 30 requests; profiles are numbered `p1`, `p2` in the order of the directories.

1. Totals: `requests`, `MTok` of prompt, `read%`, `write%` and `uncached%` of the prompt, and `input==write`, the share
   of requests whose uncached input equals the cache write (the cache was not used for that request).
2. Continuations by gap. Each cell is `hits/total`, with `mN` when there are `N` misses.
3. Returns by requests away and gap, in the same cell format.

### returns

Every main-chain return, compared with the old prompt.

- First line: sessions read, model switches, returns counted. Second line: returns per model.
- Rows `gap ... | away ...`: `n` returns, split by what the return read: `old prefix read` (at least 90% of the old
  prompt), `partial read`, `no read`. `rewrittenMTok` is the old prompt that had to be written again.
- `lookback (within TTL)` and `expired`: the lost prefix of non-hit returns, split by whether the return came before
  the old write's TTL ended (5m or 1h). `MTok` is the lost prefix, `usd` its extra cost at list price, `byTtl` the
  returns by the TTL of the model that was left.
- `partial read tokens p25/p50/p75`, the TTL of the left model, and how returns after 5-60 minutes and within 6 requests
  split by TTL and result.

Prices are public list prices in the source, for the models named there. Other models are counted but not priced.

### ttl

Replays the main chain of every transcript per model chain and prices only cache reads and writes. It prints one line:
the cost with every request written at the 1h TTL, the cost when the TTL is chosen for each request with the future
known (the oracle, a lower bound that no real policy reaches), their difference, and how many requests the oracle writes
at 5m and at 1h. A chain breaks, and the next request writes its whole prompt, when the prompt shrinks below 90% of the
previous one, more than 6 requests ran away, or the gap exceeds the TTL.

### waits

Main-chain pauses over 5 minutes, split into `5-60m` and `>60m`, by what came before them: `sub` (a subagent of the
same session ended within 3 minutes before the request, so the main agent waited on it), `tool` (the last request
stopped for a tool call), `human` (it ended the turn) and `unknown`. Each shows the pauses and the MTok of the prompt
that sat in the cache across the pause.
