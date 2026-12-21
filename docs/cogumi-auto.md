# The shared cogumi Auto contract

cogumi-router routes model and effort for two hosts with one idea: **you
allow the models and rate them; the host's router chooses one for the
work.**
This page is the part both hosts share: the `allowedModels` block and what
it means. Each host has its own configuration reference for everything
else.

| Host | Implementation | Config reference |
| --- | --- | --- |
| Codex CLI | `codex/` (Go, codex-router + Auto) | [codex/docs/configuration.md](../codex/docs/configuration.md#auto-routing) |
| Claude Code | `claude/` (JavaScript plugin, claude-router 2.0.0) | [claude/docs/configuration.md](../claude/docs/configuration.md) |

## The block

```json
{
  "routingEngine": "auto",
  "allowedModels": [
    { "model": "gpt-6-luna", "effort": "medium", "capability": 0 },
    { "model": "gpt-6-luna", "effort": "high", "capability": 1 },
    { "model": "gpt-6.1-terra", "effort": "medium", "capability": 2 },
    { "model": "gpt-6.2-sol", "effort": "high", "capability": 3 }
  ]
}
```

`model` is a Codex catalog slug (above) or a Claude Code model id or
models alias, for example `claude-haiku-5-5` or `haiku`. The rest of the
block is the same in both hosts:

- `allowedModels` is a non-empty array in Auto mode. It replaces the
  host's shipped list.
- Each entry names `model`, `effort`, `capability`. Claude requires all
  three; Codex currently accepts an omitted or null `capability` as 0.
- `effort` is one of the efforts the model accepts. Codex:
  `low`, `medium`, `high`, `xhigh`. Claude Code adds `max`.
- `capability` rates that exact model/effort pair: a number from 0 to 3
  in 0.5 steps. It is your rating, not a price.
- A duplicate `(model, effort)` pair is an error.
- Entries are sorted by capability, non-decreasing, and all entries for
  one model must be contiguous. Equal capabilities are allowed. Codex
  uses array order as the tie-break; Claude's native Auto ranking does not.
- The list is validated in every engine, but only Auto uses it for routing.

The block lives in each host's own router profile: the `codex-router`
JSON config (see [its configuration reference](../codex/docs/configuration.md#auto-routing))
and the Claude Code `router.json` (see [Claude configuration](../claude/docs/configuration.md)).
`shared/auto-contract.json` holds the acceptance cases both hosts' tests
run against these rules.

Both existing panes can edit this block without JSON: Claude Code's
`/router` pane on its **Policy** tab, and the Codex panel's **Policy**
screen (`codex-router tui`). Each exposed model control sets its highest
allowed effort or "not allowed"; every supported effort at or below that
maximum is shown with its capability rating. Raising the maximum adds
the missing lower entries, and a rating can be stepped from 0 through 3
in 0.5 steps. The maximum allowed effort is a hard ceiling: an effort
not in the model's allowed pairs is never an Auto target.

## The ladder (Codex reference)

Codex builds its effective `routes` map on every decision from the allowed
pairs that are active now. Tiers are micro=0, low=1, medium=2, high=3.

1. Sort active candidates by capability, then array order.
2. For each tier take the first unused candidate whose capability is at
   least the tier number.
3. If no unused candidate reaches it, reuse the strongest candidate so
   far (a higher tier is never weaker).
4. Once every candidate is used, the strongest pair repeats.

With the four-pair default above the ladder is micro = Luna medium,
low = Luna high, medium = Terra medium, high = Sol high. If Terra is not
active, medium and high both use Sol high and micro stays the smallest
active pair.

## Active candidates

An allowed pair is a target only while the host offers its model and
accepts its effort.

- **Codex** reads the model catalog on every decision: the slug must be
  present, its `visibility` must not be `"hide"`, and the effort must be
  in its reasoning levels. A catalog change applies on the next request.
- **Claude Code** does not publish a catalog to a plugin. Its model list
  (`availableModels` in Claude Code settings) and each model's declared
  `efforts` are the active filter; claude-router's Auto engine checks
  both on every decision.

## Source-model eligibility

If the session's selected model is not in `allowedModels`, no classifier
is called and the request is not rewritten.

- Codex checks this before classification in `Engine.begin`.
- Claude Code checks it when the session's routing mode is decided
  (`startMode`, including a thread with a saved Auto preference) and again at
  every main step (`mainStep`), so `/router on` cannot route a model outside
  the list either: that step goes out as Claude Code built it, with no
  classifier call. It also sets `autoUse: never` on models outside the list,
  so they cannot be target candidates.

## Automatically created subagents

In Auto, an automatically created subagent follows the same rule as the main
thread: start from the smallest active allowed pair, escalate only for the
subagent's own work, and never select an unlisted model or effort. It has its
own route and state; it does not inherit the main thread's current tier or
change the main thread's route, votes, context or tally.

- **Codex** routes a `thread_spawn` subagent thread through the same Auto
  plan as its main thread. The `x-codex-turn-metadata` fields `subagent_kind:
  "thread_spawn"`, `thread_source: "subagent"`, `thread_id`,
  `parent_thread_id` and the `x-openai-subagent: collab_spawn` header
  identify it. Review, guardian, compaction, memory-consolidation and title
  threads pass through unchanged, as do old metadata without the full
  identity. A subagent thread is not a top-level row in the router panel.
- **Claude Code** chooses a pair from the allowed-pair ladder at
  `agent.spawn` and applies the chosen allowed effort to every `turn.step`
  of that subagent. Its existing one-model-per-agent lifetime and
  pass-through decisions (fork, teammate, workflow's own model, an explicit
  or pinned model, an unreadable or unlisted type) remain. Without
  `allowedModels`, claude-router's native subagent routing is unchanged.

With no active allowed pair, the subagent request passes through with no
classifier call and no rewrite. Both the CLI and desktop surfaces use the
same per-home config; on Codex the whole-home `codex-router setup` path is
the desktop entry point.

## What differs between the hosts

Only the selection arithmetic is shared as a rule; the engines are not
the same code.

- **Codex** uses the ladder above with its existing classifier, policy,
  cache, context and compatibility gates. An incumbent that becomes
  inactive or disallowed is left for the chosen tier's route in the same
  decision.
- **Claude Code** maps `allowedModels` into claude-router's own Auto
  engine: each allowed model's `capability` is replaced by the allowed
  effort ratings, and models outside the list get `autoUse: never` in
  every mode. The native engine first narrows the candidates by its
  demand, eligibility, mode, plan/credit and quality-headroom rules, then
  ranks the survivors by estimated cost, then incumbent, then capability.
  A higher-capability allowed pair can be cheaper even at demand 0, and
  array order does not break ties. Existing claude-router capability
  settings are the alternative when no `allowedModels` list is used.

Everything else each host already does — modes, pins, pause, `/model`
manual holds, public tables, cache accounting, events, panel — is
unchanged by this contract. The subagent additions above are the exception
for the Claude subagent ladder and for Codex subagent routing.

Validation details differ. Claude Code rejects an explicitly empty
`allowedModels` in every engine, while Codex rejects it only in Auto; and
Claude Code can resolve a model and its efforts only in Auto (the list is
shape-checked elsewhere), because the model catalogue it resolves against is
also built in Auto. Codex also currently accepts an omitted or null
`capability` as 0 (Claude rejects it), and a routing-patch switch from
Auto to Table or Shadow does not restore the capability and `autoUse`
maps that Auto seeded. The
[requirements](superpowers/specs/2026-12-20-cogumi-router-requirements.md)
are the full baseline. A list that resolves in one host need not resolve
in the other: the models come from each host's own catalogue.

## Not in this milestone

- Shared runtime code across Go and JavaScript.
- Cross-provider routing or a synthetic "auto" model in a picker.
