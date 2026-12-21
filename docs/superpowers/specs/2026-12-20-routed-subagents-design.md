# Routed subagents and desktop surfaces — v1 design

**Date:** 2026-12-20
**Requires:** [canonical requirements](2026-12-20-cogumi-router-requirements.md) §3 S8–S9

## What this adds

The allowed-models rule now covers work the host starts for the user without
the user selecting that work's model: automatic subagents. A subagent is not
a reason to leave the allow list, the per-model effort ceiling, or the
capability ratings.

The same rule applies as on the main thread:

> Start at the smallest active allowed pair. Escalate within `allowedModels`
> only when the subagent's own work needs it. Never select a pair the user
> did not allow.

The other change is support, not a new UI: the Claude Code adapter already
has terminal and graphical surfaces, and Codex is used through both the CLI
wrapper and the ChatGPT desktop app's Codex surface. The desktop route must
not depend on a terminal panel or on the CLI wrapper being the parent of the
host process.

## Shared decisions

- **One allow list.** The existing `allowedModels` block is the only source
  of subagent targets. There is no separate subagent allow list and no
  host-specific escape hatch.
- **Own route and state.** Each subagent has its own route, classifier
  evidence, context, cache and counts. It does not inherit the parent's
  current tier as its starting tier. Its prompt — not the main prompt —
  supplies the demand signal.
- **No allow-list bypass.** A type mapping, mode preference, fallback or
  effort default may not select a model outside the list or an effort not in
  its allowed pairs. A candidate whose capability is missing is not used to
  bypass the list.
- **Fail open.** No active allowed pair, no unambiguous host identity, an
  old host, or an internal side task means the original request goes out
  unchanged with no classifier call.
- **Explicit choices win.** A Claude fork, teammate, workflow script model
  or model pinned by the agent definition; a Codex source model outside the
  list; and a manual `/model` pick keep the host's model. Existing routing
  exclusions remain.

## Decisions after the builder check

- **No settings observation is not a gate for desktop Auto.** A request's
  model is the available evidence. When a turn starts on a model that is
  not the route the router last wrote for that thread, treat it as a manual
  pick and pass the turn through; this is the existing `begin` comparison.
  A pick that names the same model the thread is already running changes
  nothing on the wire, so no outcome depends on observing its notification.
  A missing daemon/app-server observation therefore does not disable Auto
  and does not authorize an overriding write to a visible different pick.
  Settings-derived footer display is still unavailable where the host does
  not expose settings.
- **Subagent state is independent, including its mode.** A subagent owns
  its pause/manual/pin state and resolves its routing mode from its own
  project/session/config path; it does not copy the parent's tier, votes or
  controls. A global/home pause still covers it. The Claude spawn gate that
  skips subagents when the main view is manual remains as today. This is
  deliberately narrower than inventing a live parent/subagent control
  relationship in this milestone.
- **Equal-capability ties use list order for the new subagent ladder.**
  Both hosts take the earlier `allowedModels` entry when capability is
  equal. The no-order tie rule in S1/S3 applies to Claude's native Auto
  ranking (its price and cost rules), not to this capability-demand ladder; L14 records the
  exception. This matches Codex's R1 and is deterministic.
- **An explicit model that is not in the list is untouched.** It has no
  allowed pairs and therefore no allowed effort ceiling to enforce. Only
  agents spawned through the allowed ladder, or a pass-through agent whose
  model does have allowed pairs, have their effort constrained. This keeps
  the explicit-model exemption real.

## Codex: `thread_spawn` subagent threads

Codex starts an automatic subagent in its own thread. The host metadata
needed to identify that work is present in both the installed 0.146 CLI and
the ChatGPT desktop build:

- `x-codex-turn-metadata` has `subagent_kind`, `thread_source`, `thread_id`
  and `parent_thread_id`;
- `x-openai-subagent` is `collab_spawn` for a task subagent.

`x-openai-subagent` alone is not sufficient: review and guardian requests
also carry an `x-openai-subagent` value. The implementation therefore
accepts only a `request_kind: "turn"` with `subagent_kind: "thread_spawn"`,
`thread_source: "subagent"`, a nonempty `thread_id` and `parent_thread_id`,
and `x-openai-subagent: collab_spawn`. A missing field, an old shape, or a
`thread_id` equal to its parent's passes through. Compaction, review,
guardian, memory-consolidation and title threads keep their existing
pass-through behavior.

The response metadata parser gains these fields. Routing classification
gains a separate `KindSubagentStep`; it is not called a user step because it
has different visibility and session-list behavior. All callers that used
to test only `KindUserStep` decide explicitly:

- the proxy parses and can rewrite a subagent step;
- the engine admits it through the Auto path (same source gate, Auto plan,
  classifier and policy as a main step);
- the Codex brain does not treat it as a main thread to discover/resume;
- the engine marks the thread as a subagent so it is not a top-level row in
  the sessions list.

The engine's Auto plan already starts at the lowest active allowed pair and
uses effort ceilings. The subagent uses the same plan but its own `thread`
record. To make the start rule independent of what the parent happened to
be running, a fresh subagent thread initializes its Auto baseline from the
effective plan's smallest active allowed pair, not from the inherited
request model's tier. Its original request still supplies the source-model
gate and the rewrite comparison.

The foreground CLI path already has per-thread state. The whole-home brain
path receives the same request metadata through the edge; therefore it
routes subagent requests without a daemon subscription, and a desktop
app-server that exposes no daemon socket does not block routing. Features
that require observing that app-server (footer edits and explicit settings
notifications) still only operate where the host exposes them; missing
observation cannot authorize a rewrite of an evident manual pick.

## Claude Code: allowed-pair subagent ladder

Claude's existing `agent.spawn` path already chooses one model per subagent
and the host has no public `effort` field on that hook result. The design
therefore splits the work:

1. At `agent.spawn`, after the existing eligibility/pass-through checks,
   use the active allowed pairs as the subagent ladder. Map
   `micro/low/medium/high` advice to capability demand 0/1/2/3. Build the
   four demand routes in order like codex's ladder: each takes the smallest
   unused allowed pair at or above its demand; after every pair is used,
   reuse the strongest pair. Equal capability takes the earlier list
   entry. With no advice, use the smallest active allowed pair.
   The chosen model is sent as the spawn's model. The chosen effort is kept
   with the spawned agent id; the model remains the one model the subagent
   uses for its lifetime.
2. At every `turn.step` for that subagent, set the chosen allowed effort on
   the request. `turn.step` is the documented place to rewrite effort. For
   a pass-through agent whose model has allowed pairs, keep its model but
   clamp its effort to an allowed effort for that model so an explicit
   agent cannot run above its ceiling. An unlisted model has no allowed
   pair and is left completely untouched.

In allowed-list mode the legacy `subagents.light` / `standard` / `heavy`
model names are not the selection ladder. A configured type still decides
eligibility (and `null` still excludes a type), but its alias cannot choose
an unlisted target. A `classify` type, and every other routed spawn, uses
the allowed ladder; a fixed type with no advice uses the allowed baseline.
Without `allowedModels`, claude-router's existing subagent code path stays
in place unchanged.

The active filter uses Claude Code's current `availableModels` setting and
the model's `efforts` declaration. The allowed list has already been
validated and mapped by `applyAllowedModels`.

## Desktop surfaces

- **Claude Desktop / VS Code** load the same Claude Code plugin and invoke
  the same hooks. No new surface-specific state is introduced. Existing
  graphical Policy controls continue to edit the same `router.json` the
  hooks read.
- **Codex in ChatGPT desktop** reads the same Codex home. `codex-router
  setup` is the supported path: its edge holds the home's provider port,
  the router config supplies the Auto plan, and request metadata drives
  selection. It must not require `codex-router` to be the process that
  launched the app or that a shared daemon socket exists. We will exercise
  the home path in an isolated Codex home and confirm the provider/token
  route and a subagent thread. The CLI wrapper remains supported as before.

## Verification plan

- Codex unit tests for metadata parsing and the exact subagent kind
  boundary; tests that each excluded kind and malformed identity passes
  through.
- Codex end-to-end tests with fake app-server/upstream: a `thread_spawn`
  request gets its own Auto route from the allowed ladder; a subagent
  request from a parent on a stronger allowed model starts at the smallest
  allowed pair (unless its own classifier demands more); no rewrite outside
  the list; main-thread state and the sessions list are untouched; internal
  requests are unchanged.
- Claude pure tests for selecting an allowed pair from advice, active
  filtering, and the baseline. Hook tests for spawn → model, step → effort,
  unlisted legacy type, clamps, pass-through exclusions and unchanged
  pre-list behavior. Existing suite/format/type checks continue.
- Live/smoke checks on the supported desktop surfaces where the installed
  host versions allow it; record host/version and any remaining live limit
  in the requirements' §6.
