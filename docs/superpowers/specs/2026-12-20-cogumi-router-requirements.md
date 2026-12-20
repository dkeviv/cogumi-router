# Cogumi Router — Requirements

**Status:** Draft for implementation  
**Date:** 2026-12-20  
**Codebase:** fork of `alexei-led/codex-router` v0.14.1  
**Reference implementation:** `alexei-led/claude-router` 2.0.0 (`Auto` engine)

## 1. Intent

Codex always runs the session's selected model. Users want to select the
smallest active model in the picker, and let a local router use stronger
models only when the work requires them. Users also need control over which
models the router is allowed to select, and they need to see which model is
actually working.

The router remains a local, fail-open layer around Codex. It does not replace
Codex's agent loop and does not require a hosted gateway. The existing
`codex-router` implementation already supplies the hard parts: the Responses
proxy, the per-turn settings/footer sync, the classifier, the policy, context
and compatibility guards, and the control socket. The work here adds a
catalog-driven selection layer from `claude-router` and closes two routing
state races found during review.

## 2. Source-code posture

- Start from `codex-router` v0.14.1. Keep its Go packages, plugin manifest,
  app-server/proxy architecture, and MIT license.
- Port the catalog/capability idea and naming conventions from
  `claude-router`, not its Node runtime.
- Keep attribution: retain the upstream LICENSE and note derived work in the
  project documentation.
- Do not add a JavaScript runtime, a new network service, or a new dependency
  for this milestone.

## 3. Users and the primary workflow

1. The user installs the plugin and runs `codex-router setup` for a Codex home.
2. The user starts a Codex session on the smallest active model (for example
   `gpt-6-luna`). The model picker initially shows that model.
3. The router classifies each turn, selects an allowed active model at the
   required capability tier, and rewrites the request and the Codex footer.
4. The Codex footer shows the router's selected route. A transcript hook line
   explains a route change.
5. The user can disable routing with `/model` or pause it from the panel.
6. If the session has subagents, the transcript shows each subagent's type,
   identifier, and model when it starts.

The user selects the smallest active model. The router does not silently change
the session's initial picker selection. This matches `claude-router`'s
`--model` quick start.

## 4. Goals

- **G1 — Catalog-driven automatic route selection.** Add a `routingEngine:
  "auto"` mode that chooses target models from the active Codex catalog using
  a user-controlled allowed model list.
- **G2 — Smallest active model as the lowest rung.** The lowest-capability
  allowed active pair is the micro route. Low-demand work can run on it; the
  router moves up only as the classifier and policy demand.
- **G3 — User-controlled allowed models.** The user can declare exactly which
  models are allowed, with a capability level for each seed model/effort
  pair. Built-in preferences may use another supported effort of an allowed
  model.
- **G4 — Active-model filtering.** Auto never selects a model that is missing
  from the catalog or hidden from the picker, and never keeps a candidate
  whose declared effort is unsupported.
- **G5 — Source-model eligibility.** Auto routes only when the session's
  selected model is allowed. A deliberate model outside the allowed list stays
  manual.
- **G6 — Table compatibility.** Existing table routing, modes, activities,
  pins, manual holds, cache accounting, and defaults continue to work.
- **G7 — Visible working model.** The Codex footer and the existing router
  panel show the selected route; the panel's route preview uses the auto plan.
- **G8 — Subagent visibility.** A SubagentStart hook displays the subagent
  type, identifier, and model in the transcript.
- **G9 — Install-time default.** A newly set-up home gets a starter router
  config that enables Auto when no router config exists.
- **G10 — Reliability.** Fix the two high-severity routing-state bugs found in
  review (history replacement and delayed settings echo) with regression tests.

## 5. Non-goals for this milestone

- Replacing `codex-router`'s classifier with the selected coding model.
- Porting the complete `claude-router` Auto demand engine, per-mode auto-use
  restrictions, fallback chains, or account/quota policies. This milestone
  ports the catalog and capability selection needed for the user's workflow.
- Routing subagent requests. Subagents are shown, not changed. Their request
  identity is not reliable enough in the tested Codex metadata to route them
  safely; that needs a separate design.
- Cross-harness adapters (Claude Code, IDE, desktop app) or cross-provider
  model switching. The shared core can be extracted later.
- A synthetic "Auto" model in the picker. The picker stays a real model
  selector; the router acts behind it.
- Adding a custom Codex status-line widget or per-message model badge. Codex
  owns that rendering; the router uses the footer, hooks, and its panel.
- Forcing the session's initial model. The user selects the smallest active
  model, as with `claude-router`.
- Changing the session's cost mode to a new automatic costing policy.

## 6. Configuration

### 6.1 Engine selection

`routingEngine` is an optional string:

- absent or `"table"`: existing route/activity/mode routing, unchanged;
- `"auto"`: use the catalog-driven plan in this document.

Any other value is a configuration error. The config default is `"table"` so
existing configs and the table engine are stable. `codex-router setup` creates
the starter Auto config described in R9 below.

### 6.2 Allowed model list

`allowedModels` is an ordered JSON array. Each entry is one selectable
model/effort pair:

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

Requirements:

- `model` is the Codex catalog slug and must be non-empty.
- `effort` is one of `low`, `medium`, `high`, `xhigh`.
- `capability` is a number from 0 through 3 in 0.5 steps. It is the user's
  capability rating for that exact model/effort pair, not a price.
- A duplicate `(model, effort)` pair is an error.
- The order of entries is the tie-break when capability is equal. The array
  must already be ordered by capability, and all entries for one model must
  be contiguous. This keeps the existing model-rank comparison used by the
  policy consistent with the configured capability order. Users sort the
  array; the router does not silently reorder an interleaved list.
- The array replaces the shipped default list. An empty array is invalid in
  Auto mode because Auto would have no selectable pair.
- The default list is the four pairs that produce the existing default route
  ladder: Luna medium (0), Luna high (1), Terra medium (2), Sol high (3).

### 6.3 Active catalog

A model is active when all of the following hold:

1. the model slug is present in the current Codex catalog;
2. its catalog `visibility` is not `"hide"` (an empty visibility is treated as
   active);
3. if the catalog lists supported reasoning levels, the declared effort is one
   of them.

The active set is read from the catalog on every decision. A model cache
update takes effect on the next request; no router restart is needed.

## 7. Routing behavior

### R1 — Auto plan

When `routingEngine` is `"auto"`, build an effective route plan from
`allowedModels`, the current catalog, and the fixed tier order `micro`, `low`,
`medium`, `high`:

1. Convert every allowed entry that is active into a candidate pair
   `(model, effort, capability)`.
2. Sort candidates by capability ascending, then original array order.
3. For each tier 0 through 3:

   - choose the first unused candidate whose capability is at least the tier
     number;
   - if none exists, reuse the highest-capability candidate so far, rather
     than a weaker unused one, so the ladder never falls in capability when
     the capability values have gaps;
   - if all candidates are already used, this repeats the highest-capability
     pair.

   Tiers are `micro`=0, `low`=1, `medium`=2, `high`=3.
4. Use the chosen pairs as the effective `routes` map. This preserves the
   existing tier-based policy, classifier, context-fit, compatibility, cache,
   and mode machinery.

The micro route therefore uses the lowest-capability allowed active pair.
Stronger tiers use the smallest candidate that meets their demand.

Example with the default list:

| Tier | Pair | Capability |
| --- | --- | --- |
| micro | Luna · medium | 0 |
| low | Luna · high | 1 |
| medium | Terra · medium | 2 |
| high | Sol · high | 3 |

If Terra is inactive, medium uses the next active candidate (Sol · high) and
high also uses Sol · high. The smallest active model remains micro.

### R2 — Source-model eligibility

The session's request model is the native/selected model. Auto is active for a
request only when:

- the request model appears in `allowedModels` (any effort for that model); and
- the request is a user main-thread step, as classified by the existing
  pass-through rules.

If the selected model is not allowed, the request is forwarded unchanged with
no classifier call. The user's explicit model choice is respected. This is the
same protective rule as `claude-router`'s "routing on when the session model
is in the catalog".

A request whose model is allowed but whose pair is not in the chosen ladder is
still eligible; the router may route it to an allowed target. The native
tier mapping uses the existing exact/fallback matching rules.

### R3 — Auto effective semantics

In Auto mode:

- `routes` and any explicit `activities` routes are ignored for target
  selection; the computed plan supplies the routes. Explicit `activities`
  therefore do not suppress built-in preferences in Auto.
- explicit `modes.<mode>.routes` and `modes.<mode>.activities` targets are
  ignored for target selection; their policy patches remain.
- the existing built-in mode/activity preferences apply when the computed
  route map exactly matches the shipped default route map. They may change
  the effort of an allowed model, but not its model slug. Any model they use
  is already in the allowed list in that case.
- `mode`, `policy`, `prices`, `cache`, `classifier`, context, and the existing
  pause/pin/manual/resume semantics remain unchanged.
- the effective routes are used by the classifier input, the route plan, the
  snapshot's route cells, and the panel's previews.

In Table mode, none of these changes apply.

### R4 — Auto fallback

- If no active allowed candidate exists, Auto does not route the request and
  does not call the classifier.
- If the computed target pair later fails the existing compatibility,
  supported-effort, or context-fit guards, the existing fallback behavior
  applies: another tier that fits, else the original request.
- The router must never select a model outside `allowedModels` as a rewritten
  target. If no allowed target fits, it keeps the original request unchanged.
- A source model outside `allowedModels` is never rewritten.

### R4a — A removed incumbent cannot keep running silently

If the thread's running (sent) model is no longer active or is no longer in
`allowedModels`, the next decision must leave it, bypassing the normal
same-tier move gates. The target is the active Auto plan's route for the
chosen tier. If no active allowed target exists, the request is forwarded
unchanged and the classifier is not called. A newly active candidate that
does not invalidate the incumbent still passes the normal move gates; active
filtering is not a mandate to switch.

### R5 — Manual and picker behavior

- A session starts on the model the user selected. That model is eligible for
  Auto only if it is in `allowedModels`.
- `/model` remains a manual hold, exactly as today. The selected model and
  effort are not overridden while manual.
- Pause, resume, pins, and routing modes behave as today.
- The router does not add a picker entry, fake an `auto` model, or force the
  initial picker selection.

### R6 — Table engine compatibility

- Configs with no `routingEngine` or `"table"` must produce the same decisions
  and snapshots as v0.14.1, after the two reliability fixes.
- The default config's golden JSON may gain the new optional fields; existing
  table behavior and route values must not change.
- The architecture dependency guard must include any new package.

## 8. User-visible behavior

### R7 — Main-thread model display

- Codex's native footer continues to show the selected route via
  `thread/settings/update`.
- The router panel's route cells and preview must show the Auto plan.
- A route-change hook line continues to show tier, activity, target model,
  effort, and reason.
- The panel must identify the routing mode as today. The engine choice does not
  require a new native Codex control.

### R8 — Subagent display

Add a `SubagentStart` hook to the plugin. On that event, print one
`systemMessage` line containing:

- the subagent type (`agent_type`) and identifier (`agent_id`), when present;
- the active model (`model`), when present.

If neither an identifier/type nor a model is present, print `{}`. The hook must
remain fail-open and bounded by its existing 200 ms budget. It must not change
or route the subagent's request.

This is observability, not subagent routing. Routing each subagent to a model
is deferred because Codex's `x-openai-subagent` header names a role, not a
stable identity, and the current engine keys state by thread.

### R9 — Install-time Auto starter

When `codex-router setup` is about to install a home and the resolved router
config path does not exist:

- write a minimal JSON file containing `{"routingEngine":"auto"}` (newline
  terminated, mode 0600, parent directories created);
- print the path and what it means;
- do not modify or overwrite an existing config file;
- leave the file in place on `setup --undo`, because the router config is
  shared across homes.

With no file, the default remains table; the starter is what makes a newly
set-up plugin installation use Auto. If the user already has a config, they
control it and setup does not change it.

### R10 — Diagnostics

- A startup/decision log records that Auto is active, how many candidates are
  active, and the chosen tier routes. It must not log request text or secrets.
- `doctor` continues to work. A config error in Auto mode is reported as a
  config error, not silently ignored.
- The config reference explains `routingEngine`, `allowedModels`, active
  filtering, source eligibility, and the table default.

## 9. Reliability fixes

### R11 — History replacement

A clear, rewind, branch, or compaction that replaces the input prefix must
reset all learned state, even when the new history has the same or more input
items:

- classifier vote streak;
- measured context and input-size anchor;
- cache ledger entries for the thread;
- goal anchor and pending retries/review state.

The existing prefix comparison (`Request.AddedTokens`) already detects a
changed prefix without relying on item count. Use it as the trigger and the
existing shrink reset path as the state reset. Do not reset on an ordinary
append or a new turn that extends the same prefix.

### R12 — Delayed settings echo

A user `/model` pick must not be undone by a router-authored settings write
that was queued before the pick:

- When the engine records a manual pick, it must discard any settings writes
  still queued for that thread before they are sent.
- The writer's discard must remove both the queued route and its wanted/resync
  entry, so a reconnect cannot re-send the stale route.
- The engine must not let a later echo of a discarded write replace the
  picked model. Clearing the pending-write expectation at pick time is allowed
  only together with the writer discard.

Regression tests must cover both the writer queue and the engine's manual
baseline.

## 10. Security and privacy constraints

- No new credential storage or network endpoints.
- Auto selection uses only catalog metadata and user config. It does not send
  prompts to a different classifier or provider.
- The active filter must not leak hidden model names into logs at debug level
  unless they came from the user's allow list or existing catalog diagnostics.
- Existing fail-open behavior and token/permission checks remain in force.

## 11. Acceptance criteria

A solution is complete when all of the following pass:

1. Config validation accepts `routingEngine` `"table"`/`"auto"` and the
   `allowedModels` shape, rejects unknown values, duplicates, invalid efforts,
   out-of-range capabilities, non-monotonic capability order, and interleaved
   model entries.
2. With an active catalog and the default allowed list, Auto produces the
   default ladder and the smallest active pair as micro.
3. The auto plan skips a missing, hidden, or effort-unsupported candidate and
   chooses the next eligible one on the next request. A running model removed
   from the active allowed set is left on the next request.
4. A source model outside `allowedModels` is forwarded unchanged and does not
   call the classifier.
5. In Auto, rewritten target models never come from outside `allowedModels`;
   when none fits, the original request is forwarded.
6. Table-mode tests from v0.14.1 still pass unchanged in behavior.
7. `codex-router setup` writes the starter config only when absent, does not
   overwrite, and reports it in dry-run.
8. The plugin's `SubagentStart` hook emits the required one-line model
   attribution and remains bounded/fail-open.
9. The history-replacement and delayed-echo regression tests fail on v0.14.1
   and pass with the fixes.
10. All Go tests, race tests, vet, and the architecture dependency test pass.
11. The router panel's route preview shows the Auto plan.
12. Documentation covers configuration, semantics, limitations, and the
    table default.

## 12. Future work

- Port the remaining `claude-router` Auto demand engine and user controls
  (per-mode auto restrictions, capability/cost selection, fallback chains).
- Route subagents once a stable agent identity and thread ownership model is
  verified against a supported Codex build.
- Show the upstream-served model when it differs from the selected route.
- Share the policy/catalog core with a Claude Code adapter.
- Add a per-session Auto toggle in the panel if the model picker cannot carry
  the workflow cleanly.
