# cogumi-router — one repository for Codex and Claude Code

**Status:** Design accepted by the user's request of 2026-12-20
("one repo for both claude code and codex ... with smallest active model
as the router")
**Date:** 2026-12-20

## Intent

cogumi-router is one project that routes model and effort in two coding
agents:

- **Codex CLI** — the Go `codex-router` implementation, with Auto routing
  (v0.14.1 fork). Already built on `feat/auto-router`, merged to `main`.
- **Claude Code** — the JavaScript `claude-router` 2.0.0 plugin, whose
  native Auto engine already chooses a capability-rated model per demand.

The product idea is the same in both hosts: **you pick a small active
allowed model and the router chooses an allowed pair for the work.** The
user controls which models are allowed and how capable each one is.

The two hosts have different extension points. Codex is a Go proxy that
rewrites the request and syncs the footer through its app-server; Claude
Code is a Claude Code Mod that returns a `model` and `effort` from events
inside Claude Code. The code cannot be the same binary. What can be
shared is the configuration contract, its rules, and the words a user
learns once.

## Goals

- One GitHub repository, `dkeviv/cogumi-router`, with both hosts:
  `codex/` and `claude/`.
- One shared `allowedModels` contract: the same JSON shape, validation
  rules, and capability ladder idea, accepted by both hosts.
- On Claude, `routingEngine: "auto"` with `allowedModels` restricts the
  router's Auto candidates to the allowed models and seeds their
  capability from the list.
- Codex's ladder starts at its lowest active allowed pair; Claude Code
  uses claude-router's native price-aware Auto ranking over the allowed
  pairs (see the requirements, §3 S3).
- Table/default behavior in both hosts stays what it was.
- Tests in each host cover the shared contract from a common fixture file.

## Non-goals

- Merging the Go and JavaScript engines into one runtime. They stay two
  adapters.
- Replacing claude-router's demand engine with the Codex fixed ladder
  algorithm. Claude keeps its engine (capability threshold, price-aware
  target); the contract keeps the same capability vocabulary.
- Rewriting the Claude UI, commands, or claude-router's native config.
- Claude Code routing of subagents is kept as claude-router implements it
  today; Codex subagent routing remains a future design (Codex only shows
  `SubagentStart` lines). **Superseded for v1:** see the
  [routed-subagents design](2026-12-20-routed-subagents-design.md) and its
  requirements S8/R14/L14.
- Publishing to package registries.

## Repository layout

```
README.md                 what cogumi is; how to use either host
LICENSE                   MIT
docs/
  cogumi-auto.md          shared Auto contract: allowedModels, capabilities, active
  superpowers/            this design and its plan
shared/
  auto-contract.json      conformance cases for allowedModels validation (Go + JS tests)
codex/                    Go codex-router + Auto (was the repo root)
  cmd/ internal/ plugins/ docs/ ... (import path unchanged)
claude/                   Claude Code plugin from claude-router 2.0.0
  hooks/native-router.mjs lib/ test/ ...
.github/workflows/ci.yml  Go tests in codex/, Node tests in claude/, shared contract
```

`codex/` keeps its own licence, docs and plugin; `claude/` keeps the
claude-router licence, docs, tests and plugin manifest. Root `README.md`
is the shared front door.

## The shared Auto contract

Both hosts accept this block in their router profile:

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

Rules (the shared contract, [requirements](2026-12-20-cogumi-router-requirements.md)
§3 S1–S3):

- `allowedModels` is a non-empty array in Auto mode.
- Each entry is an object with `model`, `effort`, `capability` (the
  requirements note Codex's current zero-value gap for a missing or null
  `capability`).
- `model` is the host's model slug (Codex) or model id / alias (Claude);
  Codex skips an unknown catalog slug and Claude Auto rejects an unknown
  model key.
- `effort` is one of `low`, `medium`, `high`, `xhigh` on Codex; Claude also
  accepts `max`. The model must accept the declared effort.
- `capability` is a number 0 through 3 in half steps: the user's rating
  of that exact model/effort pair.
- Duplicate `(model, effort)` pairs are invalid.
- Entries are ordered by capability, non-decreasing, and all entries for
  one model are contiguous. Equal capabilities are allowed; Codex uses
  declaration order as the tie-break, Claude's Auto ranking does not.
- The array replaces the shipped list. Omitting `allowedModels` keeps the
  host's existing behavior.
- `allowedModels` is validated even when `routingEngine` is not `auto`,
  but only Auto uses it.

The capability ladder (Codex reference algorithm, spec R1): sort
candidates by capability and array order; for tier micro/low/medium/high
(levels 0–3) choose the first unused candidate at or above the level;
if none reaches it, reuse the strongest candidate so far (so a higher
tier is never weaker); when all are used, repeat the strongest.

### Active candidates

An allowed pair is active when the host currently offers its model and
accepts its effort. In Codex that is the current model catalog (present,
not `visibility: "hide"`, effort listed). Claude Code does not publish a
catalog to a Mod; its model list (`availableModels` in Claude Code
settings) and each model's declared `efforts` play that part, checked by
claude-router's auto engine on every decision. A pair the host blocks is
never a target.

### Source eligibility

If the session's selected model is not in `allowedModels`, the host
forwards the request in its manual mode without calling a classifier.
Codex enforces this in `Engine.begin`. Claude enforces it where the
session decides whether Auto starts (`startMode`), including overriding a
saved Auto preference for a thread whose model is outside the list, and at
every main step (`mainStep`), so that `/router on` cannot silently route a
model outside the list after a manual start: that step goes out unchanged.
The allowed target models themselves are gated by `autoModelAllowed`,
which excludes every model whose `autoUse` is `never` (what the mapping
sets for models outside the list).

The list is applied after every routing-config patch as well as at load
(`applyAllowedModelsTo` in `config.mjs`, called by `applyRoutingPatch`), so
`/router engine auto` seeds the capability ratings even when the profile
was loaded as Table.

### Claude mapping

`claude/lib/allowed-models.mjs` turns `allowedModels` into claude-router
state after the config merge, before validation:

1. Resolve each `model` by model id or alias (for example `haiku` or
   `claude-haiku-5-5`); a value matching neither is a config error.
2. For every allowed model, replace its `capability` map with the allowed
   efforts and their ratings (the user's map replaces all ratings of
   that model, as claude-router's capability docs say).
3. For every model not in the list, set `autoUse` to `never` in all three
   modes. Models in the list keep their settings.
4. Keep `routingEngine: "auto"`; claude-router's demand engine then
   ranks qualified allowed pairs by its native cost, incumbent, capability
   ordering. A higher-capability allowed pair can be cheaper even at
   demand 0; array order does not break ties.

An `allowedModels` block is validated in every engine and changes model
settings only in Auto. A fresh `table` or `shadow` load leaves the native
model settings untouched; a routing patch from an already-seeded Auto
config does not restore them (requirements §5.2 L4). Existing
claude-router configs (no `allowedModels`, capability written the native
way) are unchanged.

## Verification

- `shared/auto-contract.json` holds allowedModels accept/reject cases.
  The Go config test and the Claude JS test both run every case.
- Each host's unit tests cover its mapping (Go: existing `internal/auto`
  and config tests; JS: `test/cogumi-allowed-models.test.mjs`).
- `go test ./...` in `codex/` and the Claude Node suite must both pass.
- No live Codex/Claude session is required for this milestone; the
  adapters' existing live requirements are unchanged.

## Calls made without asking

- Move the Go implementation into `codex/` so neither host looks like a
  subdirectory of the other; adjust CI to run each adapter from its
  directory.
- Keep each adapter's internal names (Go module path, claude-router
  plugin name) to avoid breaking packaged plugin identities; the repo
  is the shared unit.
- Use claude-router's native Auto engine rather than porting the Codex
  ladder loop into JavaScript. Capability is the common language.
