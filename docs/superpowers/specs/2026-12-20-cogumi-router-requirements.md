# cogumi-router — Requirements

**Status:** Implemented — automated acceptance checks pass; host/version and live limits are in §6

**Date:** 2026-12-20

**Adapters:** Codex CLI — `codex/` (Go, codex-router v0.14.1 + Auto); Claude Code — `claude/` (JavaScript, claude-router 2.0.0 + the cogumi `allowedModels` bridge)

**Companion documents:** [shared Auto contract](../../cogumi-auto.md) · [two-host design](2026-12-20-cogumi-two-hosts-design.md) · [Codex Auto plan](../../../codex/docs/superpowers/plans/2026-12-20-cogumi-router-auto.md) · [two-host plan](../plans/2026-12-20-cogumi-two-hosts.md)

This is the requirements baseline for both adapters. Sections 1–3 are shared.
Section 4 is the Codex adapter (rules R1–R14); section 5 is the Claude
Code adapter (rules L1–L14); section 6 states cross-host verification;
section 7 lists future work. *Must* is normative. A rule scoped to one host
applies only to that host; everything a host already did before cogumi
remains required unless a rule below changes it. "Desktop" means Claude
Desktop/VS Code for the Claude Code adapter and the Codex surface in the
ChatGPT macOS app for the Codex adapter.

## 1. Intent

Codex and Claude Code normally run the session's selected model. Users want
to select the smallest active model in the picker, and let a local router use
stronger models only when the work requires them. Users also need control
over which models the router is allowed to select, and they need to see
which model is actually working.

cogumi-router serves this need in one repository with two adapters:

- **Codex CLI** is routed by a Go proxy that rewrites the request and syncs
  the footer through the app-server. Codex adds a catalog-driven Auto engine
  that chooses a tier ladder from the allowed pairs and the active catalog.
- **Claude Code** is routed by a Claude Code plugin that returns a model and
  effort from its events. Claude Code keeps claude-router's native Auto
  demand engine; `allowedModels` seeds its per-model capabilities and limits
  the models it may use.

The shared product idea is that **the user picks a small active allowed
model and the router chooses an allowed model and effort for the work.**
Codex follows its capability ladder (R1); Claude Code follows
claude-router's native, price-aware Auto selection over the allowed pairs
(S3). The adapters share the `allowedModels` contract below and its rules;
they do not share runtime code.

For v1 that rule applies to **automatically created subagents as well as to
the main thread**: a subagent starts at the smallest active allowed pair,
escalates only when its own work requires it, never leaves `allowedModels`,
and never exceeds its model's allowed effort ceiling (§3 S8). A subagent is
not required to use its parent's current model.

Both routers remain local and fail-open. They do not replace the agent loop
and do not require a hosted gateway. The allow-list and active-candidate
filtering use only catalog/model metadata and user configuration. The
existing demand classifier still receives prompt-derived input; Auto adds
no classifier or alternate provider.

## 2. Repository and source posture

- **R0.1 — One repository, two sibling adapters.** `codex/` holds the Go
  codex-router and `claude/` holds the JavaScript claude-router plugin.
  Neither adapter depends on the other at runtime; the root
  [README](../../../README.md) and [shared contract](../../cogumi-auto.md)
  are the common front door.
- **R0.2 — Keep upstream identity and attribution.** Codex keeps its Go
  module path and codex-router plugin identity; Claude keeps the
  claude-router plugin identity. Both keep their upstream MIT licence and
  attribution. The root LICENSE and attribution cover the combined work.
- **R0.3 — Share the contract, not the runtime.** The Go and JavaScript
  engines stay separate. What is shared is the `allowedModels` contract, its
  rules, its documentation and the [shared conformance
  fixture](../../../shared/auto-contract.json); no shared policy/catalog
  runtime is required.
- **R0.4 — Shared contract conformance.** Both hosts must run the shared
  fixture's allowedModels accept/reject cases, and each host must test its
  own mapping and routing integration. A change that adds a shared case
  changes the fixture and both suites.
- **R0.5 — One top-level CI gate.** CI runs the Go tests, vet and
  architecture dependency test in `codex/`, and the Claude test suite,
  formatting check, type check and plugin checks in `claude/`. Neither host
  may be omitted from the repository gate.
- **R0.6 — No new hosted dependency.** This work adds no gateway, network
  service, credential store or network endpoint. Existing local,
  token/permission-checked and fail-open behaviour stays in force.

## 3. Shared `allowedModels` contract

Both hosts accept this block in their own router profile — the Codex
`codex-router` JSON config and the Claude Code `router.json`:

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

The model names above are Codex catalog slugs. Claude accepts Claude model
ids or `models` aliases (for example `claude-haiku-5-5` or `haiku`).
`routingEngine` defaults to `"table"` in both hosts. Codex accepts `table`
and `auto`; Claude also accepts its native `shadow` engine.

### S1 — Shape and ordering

`allowedModels` is an ordered JSON array. An entry is an object with the
fields `model`, `effort` and `capability`; unknown keys are errors:

- `model` is a non-empty string: the host's model slug (Codex) or a model id
  or alias (Claude).
- `effort` is one of the efforts the model accepts. Codex uses `low`,
  `medium`, `high`, `xhigh`; Claude Code accepts the same plus `max`.
- `capability` is a finite number from 0 through 3 in 0.5 steps. It is the
  user's capability rating for that exact model/effort pair, not a price.
- A duplicate `(model, effort)` pair is an error.
- Entries must be in non-decreasing capability order, and all entries for
  one model must be contiguous; the array must not be silently reordered.
  Equal capabilities are allowed. On Codex, array order is the
  equal-capability tie-break (R1); Claude validates the order but its
  native Auto ranking does not use array order to break ties (S3).
- Unknown keys, non-object entries and an empty array in Auto mode are
  errors. (The explicit-empty rule differs by host — see S2.)

The array replaces the host's seed data: for Codex it replaces the shipped
four-pair default list; for Claude it replaces the capability ratings of
the listed models (S3, L3).

One shape detail is not consistent today: Codex's Go decoder accepts an
entry with no `capability` field, or `capability: null`, as capability 0.
Claude requires the field and rejects null. The shared fixture does not
cover these inputs. This is a known gap (§6).

### S2 — Where validation applies

- Both hosts validate the `allowedModels` shape when the key is a non-null
  value, even when `routingEngine` is not `auto`. Codex also treats an
  explicit `null` as an empty list — valid in Table, rejected in Auto by
  its empty-list rule. Claude rejects `null` because it is not an array.
- **Codex** requires a non-empty list only in Auto mode; an empty
  `allowedModels` is accepted in Table mode. **Claude Code** rejects an
  explicitly empty `allowedModels` in every engine. Claude Code also
  resolves model ids/aliases and accepted efforts at load in Auto, and
  reports an unknown model or unsupported effort as a config error; Codex
  treats an unknown or inactive model/effort as inactive and skips it.
- **Codex** builds the effective Auto config on every decision. **Claude
  Code** applies the list at config load and after every routing-config
  patch (`applyAllowedModelsTo`), so switching from Table to Auto with
  `/router engine auto` still seeds the list. Loading a Table or Shadow
  config validates the list without changing model settings; a routing
  patch that switches an already-seeded Auto config to Table or Shadow
  does not restore the pre-Auto capability and `autoUse` maps (L4, §6).
- With no `allowedModels` block, Codex keeps its shipped default list and
  Claude keeps claude-router's native capability and `autoUse` settings.
  Only Auto consults the list for routing, subject to the retained-settings
  caveat above.

### S3 — Capability and selection semantics

Capability is the common language: a higher value means a more capable
pair.

- **Codex** uses the fixed tier ladder in R1: micro, low, medium and high
  map to capability levels 0, 1, 2 and 3. It chooses the first unused
  active allowed pair at or above the tier and never lets a higher tier
  have lower capability than a lower one.
- **Claude Code** does not reproduce that ladder. It maps each allowed pair
  into claude-router's native Auto capability map and keeps claude-router's
  demand engine, capability thresholds and price-aware target selection.
  It first applies its native demand, eligibility, mode, plan/credit and
  quality-headroom filters to narrow the candidates, then ranks the
  survivors by estimated cost, then incumbent, then capability. It neither
  uses array order to break equal-capability ties nor guarantees the
  smallest active allowed pair at demand 0: a higher-capability pair can
  be cheaper.

### S4 — Active candidates

An allowed pair is a target only while the host currently offers the model
and accepts that effort. A pair the host blocks is never a target.

- **Codex** reads the model catalog on every decision: the model slug must
  be present, its `visibility` must not be `"hide"`, and its supported
  reasoning levels must include the declared effort. A catalog update
  applies on the next request with no router restart.
- **Claude Code** does not receive a catalog list from Claude Code. Its
  model list from Claude Code settings (`availableModels`) and each model's
  declared `efforts` are the active filter, checked by claude-router's Auto
  engine on every decision.

### S5 — Source-model eligibility

When Auto is active, the session's selected (native) model must itself be
in `allowedModels` — any allowed effort of that model counts. If it is not,
the request is forwarded unchanged and no classifier is called. This
respects the user's explicit model choice.

- **Codex** enforces this in `Engine.begin`, on ordinary user main-thread
  steps and before any classification.
- **Claude Code** enforces it when the session's routing mode is decided
  (`startMode`, including overriding a saved Auto preference for a thread
  whose model is outside the list) and again at every main step
  (`mainStep`). `/router on` therefore cannot route a model outside the
  list: that step goes out as Claude Code built it, with no classifier
  call. Claude matches the model by id or alias, ignoring a trailing
  `[1m]` suffix.
- In Table (and Claude Shadow) the list does not gate the source model:
  the list is validated but only Auto uses it.

### S6 — Targets inside the list

In Auto, a rewritten target must never be a model outside `allowedModels`,
including after a fallback. If no allowed target fits, the request keeps
its original model.

- **Codex** ignores explicit table `activities` routes and mode route/activity
  targets for target selection (their policy patches remain) and replaces
  `routes` with the R1 plan.
- **Claude Code** sets every model outside the list to
  `autoUse: {cost: "never", balanced: "never", quality: "never"}`. Models
  in the list keep their own `autoUse` settings. `autoModelAllowed` then
  refuses an unlisted target in Auto.

### S7 — Shared fixture and documentation

- `shared/auto-contract.json` is the cross-host fixture of accepted and
  rejected `allowedModels` shapes. The Go config test and the Claude
  validator test must each run every case.
- `docs/cogumi-auto.md` is the user-facing description of the shared
  contract. Each adapter's own configuration reference describes its host's
  mapping, validation details and differences.

### S8 — Automatically created subagents are routed work

In Auto, an automatically created subagent is a routed work item in its own
right. The key rule above applies to it directly:

> A subagent starts at the smallest active allowed pair. It uses a stronger
> allowed pair only when its own work needs it, and never selects a model or
> an effort outside `allowedModels` or above that model's ceiling.

- This covers the normal automatic delegation path: Codex's `thread_spawn`
  subagent thread and Claude Code's Agent-tool subagent. It does not turn
  internal maintenance work (compaction, memory consolidation, guardian or
  review, title generation) into routing targets. Claude Code keeps its
  existing exclusions for forks, teammates, workflow-script models, and
  agents that pin a model; those keep the host's explicit model.
- The same `allowedModels` block, active-candidate filter, capability
  ratings, source gate and hard effort ceiling apply to a subagent. There
  is no separate subagent allow list. No classifier answer, agent type,
  legacy per-type model mapping or fallback may select an unlisted model or
  an unlisted effort.
- A subagent has its own route and its own routing state. Its demand input
  is its own task, not the main thread's latest prompt. Routing it must not
  change the main thread's model, tier, pin, pause/manual state, classifier
  votes, context measurement, cache, reply count or cost tally.
- Claude Code keeps its current one-model-per-subagent lifetime: the model
  and allowed effort are chosen when the agent spawns. The effort must be
  applied to that subagent's requests, not only to main-thread requests.
  Codex routes each subagent thread through its existing Auto policy and
  per-thread state.
- If there is no active allowed pair, or a host request does not carry
  unambiguous subagent identity, the request passes through unchanged. An
  old host that cannot identify the subagent and an internal helper thread
  are treated the same way: no classifier call and no rewrite.

### S9 — Supported surfaces, including desktop apps

The requirements apply to each host's normal user surfaces, not just a
terminal launched by the router command.

- **Claude Code.** The same plugin and hooks run in the terminal, Claude
  Desktop and VS Code. Allowed-model editing, main-thread routing and
  subagent routing must work there. Nothing may require a terminal-only
  surface or a CLI-only environment variable.
- **Codex.** Both the `codex-router` wrapper and the whole-home
  `codex-router setup` path are supported. A Codex session in the ChatGPT
  desktop app uses the same home configuration and router provider; it
  must route main and automatic subagent requests without being launched by
  the CLI wrapper.
- The desktop path must not make model selection depend on observing a
  particular app-server object. If the host does not expose the shared
  daemon socket, request-level routing must still select and enforce the
  allowed pair. A turn that starts on a model other than the route the
  router last wrote for that thread is a manual pick and passes through;
  request-model comparison is the evidence when settings notifications are
  unavailable. A pick naming the model already on the wire changes no
  routing result. Footer settings display still requires an observable
  app-server.
- Settings edited in an existing pane are written to the same per-home
  config read by the desktop app. There is no desktop-only config file or
  second allow list. Surface-specific UI may differ, but the routing result
  and its limits must not.

### Intentional host differences

These differences are normative, not accidental:

| Area | Codex | Claude Code |
| --- | --- | --- |
| Efforts | `low`–`xhigh` | adds `max` |
| Explicit empty `allowedModels` | invalid in Auto | invalid in every engine |
| Unknown model / unsupported effort | inactive, skipped | Auto config error |
| Engines | `table`, `auto` | `table`, `shadow`, `auto` |
| Target selection | fixed capability ladder (R1) | native Auto demand engine with seeded capabilities |
| Source gate | `Engine.begin` | `startMode` and every `mainStep` |

A list that resolves in one host need not resolve in the other: the models
come from each host's own catalogue.

## 4. Codex CLI adapter requirements

The Codex adapter is the Go codex-router v0.14.1 fork. This section keeps
the original Codex Auto milestone requirements; the shared parts they refer
to are in §3. Existing table routing, modes, activities, pins, manual
holds, cache accounting, defaults, panel and hooks remain as they were
unless a rule below changes them.

### 4.1 Goals

- **G1 — Catalog-driven automatic route selection.** Add a
  `routingEngine: "auto"` mode that chooses target models from the active
  Codex catalog using a user-controlled allowed model list.
- **G2 — Smallest active model as the lowest rung.** The lowest-capability
  allowed active pair is the micro route. Low-demand work can run on it;
  the router moves up only as the classifier and policy demand.
- **G3 — User-controlled allowed models.** The user can declare exactly
  which models are allowed, with a capability level for each seed
  model/effort pair. Built-in preferences may use another supported effort
  of an allowed model.
- **G4 — Active-model filtering.** Auto never selects a model that is
  missing from the catalog or hidden from the picker, and never keeps a
  candidate whose declared effort is unsupported.
- **G5 — Source-model eligibility.** Auto routes only when the session's
  selected model is allowed. A deliberate model outside the allowed list
  stays manual.
- **G6 — Table compatibility.** Existing table routing, modes, activities,
  pins, manual holds, cache accounting, and defaults continue to work.
- **G7 — Visible working model.** The Codex footer and the existing router
  panel show the selected route; the panel's route preview uses the auto
  plan.
- **G8 — Subagent visibility.** A SubagentStart hook displays the subagent
  type, identifier, and model in the transcript.
- **G9 — Install-time default.** A newly set-up home gets a starter router
  config that enables Auto when no router config exists.
- **G10 — Reliability.** Fix the two high-severity routing-state bugs found
  in review (history replacement and delayed settings echo) with regression
  tests.
- **G11 — Routed automatic subagents.** Automatically created `thread_spawn`
  subagents obey the same `allowedModels`, capability and effort ceiling in
  Auto as the main thread, with per-thread routing state and the smallest
  active allowed pair as their baseline.

### 4.2 Non-goals for the Codex Auto milestone

- Replacing codex-router's classifier with the selected coding model.
- Porting the complete claude-router Auto demand engine, per-mode auto-use
  restrictions, fallback chains, or account/quota policies. This milestone
  ports the catalog and capability selection needed for the user's workflow.
- Routing internal side threads (compaction, review, guardian,
  memory-consolidation, title generation) or older hosts that do not provide
  unambiguous subagent thread metadata. Those pass through unchanged.
- Cross-provider model switching. Cross-harness support is the separate
  Claude Code adapter in §5; only the `allowedModels` contract is shared.
- A synthetic "Auto" model in the picker. The picker stays a real model
  selector; the router acts behind it.
- Adding a custom Codex status-line widget or per-message model badge.
  Codex owns that rendering; the router uses the footer, hooks, and its
  panel.
- Forcing the session's initial model. The user selects the smallest active
  model, as with `claude-router`.
- Changing the session's cost mode to a new automatic costing policy.

### 4.3 Configuration

`routingEngine` is an optional string:

- absent or `"table"`: existing route/activity/mode routing, unchanged;
- `"auto"`: use the catalog-driven plan in this document.

Any other value is a configuration error. The config default is `"table"`
so existing configs and the table engine are stable. `codex-router setup`
creates the starter Auto config described in R9.

`allowedModels` is an ordered JSON array. Its shape and ordering rules are
S1; on Codex `effort` is one of `low`, `medium`, `high`, `xhigh`. A
duplicate `(model, effort)` pair, non-monotonic capability, interleaved
model entries, or an unknown key is a config error. The array replaces the
shipped default list; an empty array is invalid in Auto mode because Auto
would have no selectable pair. The default list is the four pairs that
produce the existing default route ladder:

| Tier | Pair | Capability |
| --- | --- | --- |
| micro | Luna · medium | 0 |
| low | Luna · high | 1 |
| medium | Terra · medium | 2 |
| high | Sol · high | 3 |

`allowedModels` is validated in Table mode too, but only Auto uses it.

A model is active when all of the following hold:

1. the model slug is present in the current Codex catalog;
2. its catalog `visibility` is not `"hide"` (empty visibility is active);
3. if the catalog lists supported reasoning levels, the declared effort is
   one of them.

The active set is read from the catalog on every decision. A model cache
update takes effect on the next request; no router restart is needed.

### 4.4 Routing behavior

#### R1 — Auto plan

When `routingEngine` is `"auto"`, build an effective route plan from
`allowedModels`, the current catalog, and the fixed tier order `micro`,
`low`, `medium`, `high`:

1. Convert every allowed entry that is active into a candidate pair
   `(model, effort, capability)`.
2. Sort candidates by capability ascending, then original array order.
3. For each tier 0 through 3:

   - choose the first unused candidate whose capability is at least the
     tier number;
   - if none exists, reuse the highest-capability candidate so far, rather
     than a weaker unused one, so the ladder never falls in capability when
     the capability values have gaps;
   - if all candidates are already used, this repeats the
     highest-capability pair.

   Tiers are `micro`=0, `low`=1, `medium`=2, `high`=3.
4. Use the chosen pairs as the effective `routes` map. This preserves the
   existing tier-based policy, classifier, context-fit, compatibility,
   cache, and mode machinery.

The micro route therefore uses the lowest-capability allowed active pair.
Stronger tiers use the smallest candidate that meets their demand.

If Terra is inactive, medium uses the next active candidate (Sol · high)
and high also uses Sol · high. The smallest active model remains micro.

#### R2 — Source-model eligibility

The session's request model is the native/selected model. Auto is active
for a request only when:

- the request model appears in `allowedModels` (any effort for that model);
  and
- the request is a user main-thread step, as classified by the existing
  pass-through rules.

If the selected model is not allowed, the request is forwarded unchanged
with no classifier call. The user's explicit model choice is respected.

A request whose model is allowed but whose pair is not in the chosen ladder
is still eligible; the router may route it to an allowed target. The native
tier mapping uses the existing exact/fallback matching rules.

#### R3 — Auto effective semantics

In Auto mode:

- `routes` and any explicit `activities` routes are ignored for target
  selection; the computed plan supplies the routes. Explicit `activities`
  therefore do not suppress built-in preferences in Auto.
- explicit `modes.<mode>.routes` and `modes.<mode>.activities` targets are
  ignored for target selection; their policy patches remain.
- the existing built-in mode/activity preferences apply when the computed
  route map exactly matches the shipped default route map. They may change
  the effort or, as quality mode's medium tier does, the model, but every
  chosen model/effort pair must already be in `allowedModels`; an unlisted
  pair is unavailable and the chosen tier's plan route is used.
- `mode`, `policy`, `prices`, `cache`, `classifier`, context, and the
  existing pause/pin/manual/resume semantics remain unchanged.
- the effective routes are used by the classifier input, the route plan,
  the snapshot's route cells, and the panel's previews.

In Table mode, none of these changes apply.

#### R4 — Auto fallback

- If no active allowed candidate exists, Auto does not route the request
  and does not call the classifier.
- If the computed target pair later fails the existing compatibility,
  supported-effort, or context-fit guards, the existing fallback behavior
  applies: another tier that fits, else the original request.
- The router must never select a model outside `allowedModels` as a
  rewritten target. If no allowed target fits, it keeps the original
  request unchanged.
- A source model outside `allowedModels` is never rewritten.

#### R4a — A removed incumbent cannot keep running silently

If the thread's running (sent) model is no longer active or is no longer
in `allowedModels`, the next decision must leave it, bypassing the normal
same-tier move gates. The target is the active Auto plan's route for the
chosen tier. If no active allowed target exists, the request is forwarded
unchanged and the classifier is not called. A newly active candidate that
does not invalidate the incumbent still passes the normal move gates;
active filtering is not a mandate to switch.

#### R5 — Manual and picker behavior

- A session starts on the model the user selected. That model is eligible
  for Auto only if it is in `allowedModels`.
- `/model` remains a manual hold, exactly as today. The selected model and
  effort are not overridden while manual.
- Pause, resume, pins, and routing modes behave as today.
- The router does not add a picker entry, fake an `auto` model, or force
  the initial picker selection.

#### R6 — Table engine compatibility

- Configs with no `routingEngine` or `"table"` must produce the same
  decisions and snapshots as v0.14.1, after the two reliability fixes.
- The default config's golden JSON may gain the new optional fields;
  existing table behavior and route values must not change.
- The architecture dependency guard must include any new package.

### 4.5 User-visible behavior

#### R7 — Main-thread model display

- Codex's native footer continues to show the selected route via
  `thread/settings/update`.
- The router panel's route cells and preview must show the Auto plan.
- A route-change hook line continues to show tier, activity, target model,
  effort, and reason.
- The panel must identify the routing mode as today. The engine choice does
  not require a new native Codex control.

#### R8 — Subagent display

Add a `SubagentStart` hook to the plugin. On that event, print one
`systemMessage` line containing:

- the subagent type (`agent_type`) and identifier (`agent_id`), when
  present;
- the active model (`model`), when present.

If neither an identifier/type nor a model is present, print `{}`. The hook
must remain fail-open and bounded by its existing 200 ms budget. It must
not change the subagent's request. This hook is observability only; R14 is
the separate subagent-routing requirement.

#### R14 — Automatic subagent threads in Auto

An automatically created Codex subagent has a thread of its own. Route it
under the same shared rule as the main thread:

- **Identity.** A routable automatic subagent request is a `request_kind:
  "turn"` with `subagent_kind: "thread_spawn"`, `thread_source: "subagent"`,
  a nonempty `thread_id` and `parent_thread_id`, and the
  `x-openai-subagent: collab_spawn` header. Both metadata fields are
  required; `x-openai-subagent` alone is insufficient because review and
  guardian requests also carry it. If any field is missing, or the thread
  id equals its parent's, pass through unchanged.
- **Eligibility.** The normal Auto source gate still applies: Auto must be
  on and the request's model must be in `allowedModels`. A subagent does not
  bypass the source gate, its own thread's pause or manual hold, or
  table-mode rules. It does not inherit the parent thread's per-thread
  pause, manual hold, pin, votes or tier.
- **Selection.** A subagent thread uses its own thread key and the same
  effective Auto plan from R1. Its classifier input is the subagent's own
  work, not the main thread's prompt or tier. It starts on the active plan's
  smallest allowed pair and may move up through that plan only as its own
  work requires it; it never selects an unlisted model/effort pair. It does
  not inherit the parent's current model as its incumbent or initial tier.
- **Isolation.** Its decisions, classifier votes, context measurement,
  cache ledger, switches, reply count and cost tally belong to its own
  thread and must not change the main thread's state. Routing a subagent
  must not write or impose a pin, pause, manual hold or `/model` choice.
- **Visibility.** The existing transcript `SubagentStart` line stays. A
  routed subagent thread must not become a top-level row in the sessions
  list; the main session remains the row a user controls.
- **Pass-through.** Requests that fail the identity or eligibility checks,
  and internal review/compaction/guardian/memory/title threads, are never
  classified or rewritten. R8's hook remains unchanged.

#### R9 — Install-time Auto starter

When `codex-router setup` is about to install a home and the resolved
router config path does not exist:

- write a minimal JSON file containing `{"routingEngine":"auto"}` (newline
  terminated, mode 0600, parent directories created);
- print the path and what it means;
- do not modify or overwrite an existing config file;
- leave the file in place on `setup --undo`, because the router config is
  shared across homes.

With no file, the default remains table; the starter is what makes a newly
set-up plugin installation use Auto. If the user already has a config, they
control it and setup does not change it. A dry run reports that it would
write the file.

#### R10 — Diagnostics

- A startup/decision log records that Auto is active, how many candidates
  are active, and the chosen tier routes. It must not log request text or
  secrets.
- `doctor` continues to work. A config error in Auto mode is reported as a
  config error, not silently ignored.
- The config reference explains `routingEngine`, `allowedModels`, active
  filtering, source eligibility, and the table default.

### 4.6 Reliability fixes

#### R11 — History replacement

A clear, rewind, branch, or compaction that replaces the input prefix must
reset all learned state, even when the new history has the same or more
input items:

- classifier vote streak;
- measured context and input-size anchor;
- cache ledger entries for the thread;
- goal anchor and pending retries/review state.

The existing prefix comparison (`Request.AddedTokens`) already detects a
changed prefix without relying on item count. Use it as the trigger and the
existing shrink reset path as the state reset. Do not reset on an ordinary
append or a new turn that extends the same prefix.

The reset replaces the old prefix context (`goalContext`) with the current
request's prefix and clears the approximate input-size anchor (`approx`).
This keeps the next extended request recognisable as an ordinary append
and still detects a changed prefix, even when the reset step ends without
a recorded decision — for example after a classifier failure.

#### R12 — Delayed settings echo

A user `/model` pick must not be undone by a router-authored settings write
that was queued before the pick:

- When the engine records a manual pick, it must discard any settings
  writes still queued for that thread before they are sent.
- The writer's discard must remove both the queued route and its
  wanted/resync entry, so a reconnect cannot re-send the stale route.
- The engine must not let a later echo of a discarded write replace the
  picked model. Clearing the pending-write expectation at pick time is
  allowed only together with the writer discard.

Regression tests must cover both the writer queue and the engine's manual
baseline.

#### R13 — Allowed-models editor and effort ceilings

The Codex panel's Policy screen must let a user select allowed models, set
each allowed model's maximum effort, and give every eligible effort a
capability rating, without editing JSON.

- An active catalog model has a control that cycles through its supported
  efforts and "not allowed". A model's maximum effort is its highest
  allowed effort; every supported effort at or below it is shown with its
  capability rating. A rating control cycles 0 through 3 in 0.5 steps.
- Changing the max adds missing eligible entries and preserves existing
  ratings; a new entry takes its nearest existing rating. A change that
  would make `allowedModels` invalid is refused and leaves both the live
  config and the file unchanged.
- A valid change is sent over the control connection as
  `OpAllowedModels`. The engine validates it, atomically writes only
  `allowedModels` to its config path, then swaps the live config and
  republishes the snapshot. The snapshot carries the allowed list and the
  active catalog's model choices for the editor.
- The editor sits in the Policy screen's scroll area. An older snapshot
  that carries neither new field shows no editor.

### 4.7 Security and privacy constraints

- No new credential storage or network endpoints.
- Auto's allow-list and active-candidate filtering use only catalog/model
  metadata and user config. The existing demand classifier still receives
  prompt-derived input. Auto adds no classifier, provider or endpoint of
  its own.
- The active filter must not leak hidden model names into logs at debug
  level unless they came from the user's allow list or existing catalog
  diagnostics.
- Existing fail-open behavior and token/permission checks remain in force.

### 4.8 Codex acceptance criteria

1. Config validation accepts `routingEngine` `"table"`/`"auto"` and the
   `allowedModels` shape, rejects unknown values, duplicates, invalid
   efforts, out-of-range capabilities, non-monotonic capability order, and
   interleaved model entries.
2. With an active catalog and the default allowed list, Auto produces the
   default ladder and the smallest active pair as micro.
3. The auto plan skips a missing, hidden, or effort-unsupported candidate
   and chooses the next eligible one on the next request. A running model
   removed from the active allowed set is left on the next request.
4. A source model outside `allowedModels` is forwarded unchanged and does
   not call the classifier.
5. In Auto, rewritten target models never come from outside
   `allowedModels`; when none fits, the original request is forwarded.
6. Table-mode tests from v0.14.1 still pass unchanged in behavior.
7. `codex-router setup` writes the starter config only when absent, does
   not overwrite, and reports it in dry-run.
8. The plugin's `SubagentStart` hook emits the required one-line model
   attribution and remains bounded/fail-open.
9. The history-replacement and delayed-echo regression tests fail on
   v0.14.1 and pass with the fixes. The replacement regression also covers
   a reset step that ends without a recorded decision.
10. All Go tests, race tests, vet, and the architecture dependency test pass.
11. The router panel's route preview shows the Auto plan.
12. Documentation covers configuration, semantics, limitations, and the
    table default, and both host configs validate the shared contract.
13. The Codex Policy screen shows each active catalog model's allowed max
    effort and every eligible capability rating; changing either sends an
    allowed-models command, and an invalid change changes nothing.
14. A `thread_spawn` subagent request with the required metadata is routed
    under the same active allowed plan. Its first turn starts from the
    smallest active allowed pair, a higher allowed pair is used only when
    its own demand requires it, and no unlisted model/effort is selected.
15. A subagent has independent state: routing it does not change the main
    thread's model, tier, classifier votes, context, tally, pin or hold,
    and the subagent thread does not become a top-level sessions-list row.
16. Review, compaction, guardian, memory and title threads, malformed or
    missing subagent identity, and the old metadata shape pass through with
    no classifier call and no rewrite.
17. A subagent route is enforced through the whole-home (desktop) path from
    request metadata alone; it does not rely on the CLI wrapper or a shared
    daemon socket.

## 5. Claude Code adapter requirements

The Claude Code adapter is the claude-router 2.0.0 JavaScript plugin with
the cogumi `allowedModels` bridge. claude-router's existing behaviour is
required unless a rule below changes it: its native `table`, `shadow` and
`auto` engines, Auto demand engine, modes, classifiers, commands, panel
and subagent routing all stay in place. The bridge adds only the shared
config contract, its mapping into native config, and the source gate.

### 5.1 Goals

- **LG1 — Accept the shared contract.** A Claude Code `router.json` may
  contain `routingEngine: "auto"` with the shared `allowedModels` list.
- **LG2 — Allowed models carry the capability ratings.** The list seeds
  claude-router's native capability ratings; models outside the list are
  not Auto targets.
- **LG3 — Same source protection.** A session whose selected model is not
  in the list is not routed by Auto.
- **LG4 — Preserve claude-router.** Existing configs and native Auto,
  Table and Shadow behaviour stay unchanged without the list; the native
  demand engine is kept instead of porting Codex's fixed ladder.
- **LG5 — Shared conformance.** Claude tests run the common fixture and
  cover mapping, gating, config patching and an end-to-end pinned Auto
  route.
- **LG6 — Subagents obey the allowed list and ceiling.** Automatically
  created Claude Code subagents choose model and effort from the active
  allowed pairs, start at the smallest pair and keep their effort within the
  selected model's ceiling.

### 5.2 Configuration and mapping

#### L1 — Validation applies in every engine

The shape and ordering rules are S1, with the Claude effort vocabulary
`low`, `medium`, `high`, `xhigh`, `max`. An `allowedModels` key present in
router.json is shape-validated whenever the config is loaded, including
Table and Shadow configs, and an explicitly empty array is an error in
every engine. Invalid shape never applies partially.

#### L2 — Model resolution in Auto

In Auto, each `model` must resolve to a claude-router `models` key by
alias or model id (for example `haiku` or `claude-haiku-5-5`); a trailing
`[1m]` suffix is ignored for matching. An unresolved model is a config
error naming the entry. The entry's `effort` must be accepted by that
model's `efforts` list; otherwise it is a config error.

The duplicate-pair and contiguous-model-block rules are rechecked after
resolution: spellings that identify the same model cannot duplicate a
pair or split one model into two blocks.

#### L3 — Mapping allowed entries into capability settings

For Auto, after the config merge and before validation:

- for each allowed model, replace its `capability` map with exactly the
  allowed effort ratings (`effort` → `capability`);
- for every model not in the list, set
  `autoUse: {cost: "never", balanced: "never", quality: "never"}` so it
  cannot be an Auto target in any mode;
- leave listed models' own `autoUse` settings unchanged.

The native Auto engine then selects only qualified targets from this
capability map. It does not use the Codex tier ladder. It first narrows the
pool with claude-router's own demand, eligibility, mode, plan/credit and
quality-headroom filters, then ranks the survivors by estimated cost, then
incumbent, then capability. A higher-capability allowed pair can therefore
be chosen over a lower-capability one even at demand 0, and equal
capabilities are not resolved by array order. An allowed pair that Claude
Code does not make available (through `availableModels` or its declared
`efforts`) is not an active target. An effort not listed for an allowed
model is not an eligible Auto candidate even if the model supports it.

#### L4 — Apply at load and after every routing patch

`applyAllowedModelsTo` runs at config load and after every routing config
patch (`applyRoutingPatch`). When the effective engine becomes Auto through
a later patch, such as `/router engine auto`, the list's capabilities and
`autoUse` exclusions are applied then. Loading a Table or Shadow config
validates the list without changing model settings. However, a routing
patch that changes an already-seeded Auto config to Table or Shadow does
not restore the pre-Auto capability and `autoUse` maps; those seeded
settings remain in that in-memory config. This is a known limitation (§6).

#### L5 — Source gate at session start

In Auto, when the session's selected model is not in `allowedModels` (by
id or alias, ignoring a trailing `[1m]`), `startMode` must choose manual,
even if an earlier session saved Auto for that thread. A session on an
allowed model otherwise starts Auto as claude-router normally would. In
Table and Shadow the list does not gate the source model.

#### L6 — Source gate on every main step

Auto must recheck source eligibility at every main step, not only at
session start. If the session model is outside the list — even after
`/router on` has set the view's mode to Auto — the step goes out as Claude
Code built it: no classifier call and no rewrite.

#### L7 — Target restriction

With the list applied, an Auto target must never be a model outside
`allowedModels` or a pair Claude Code does not offer. `autoModelAllowed`
uses the mapped `autoUse` rules to refuse such targets. A source model
outside the list is never rewritten.

#### L8 — Keep claude-router's native behaviour

When no `allowedModels` is configured, claude-router's native capability
and `autoUse` settings apply exactly as before, including a native Auto
config without a list. With a list, L14 governs automatic subagents; the
cogumi bridge does not otherwise rewrite claude-router's UI, commands or
activity routing. Its existing display and `/router` controls continue to
report and control the chosen engine.

### 5.3 Compatibility, install and security

- **L9 — Claude Code version.** The adapter remains the claude-router
  2.0.0 plugin and keeps claude-router's minimum Claude Code version
  (2.1.332). Installation from this repository's marketplace is part of
  the adapter: the plugin identity and manifest stay usable under this
  fork.
- **L10 — No new network or credential path.** The bridge adds no service,
  endpoint or credential storage. Claude Code itself still performs the
  model calls; the plugin only returns model and effort from its events.
- **L11 — Fail-open and privacy are inherited.** Existing hook behaviour
  stays fail-open and token/permission-checking. The list's config error
  is reported as a config error; no request text or secret is logged.
- **L12 — Shared conformance and regression tests.** The Claude validator
  runs every case in `shared/auto-contract.json`. Claude's suite covers
  mapping (`capability`, `autoUse`), alias/id resolution, invalid configs,
  source gating at start and in the main step, config-patch application,
  and an end-to-end pinned Auto route through allowed models.
- **L13 — Allowed-models pane editor.** The Policy tab in the `/router`
  pane (terminal and graphical surfaces such as Claude Desktop) shows a
  max-effort control per configured model — "not allowed" or a supported
  effort — and a capability rating (0 through 3 in 0.5 steps) for every
  supported effort at or below the max. Choosing a max adds missing lower
  entries and keeps existing ratings. The edit is part of the existing
  draft, Save/Discard and conflict flow; an invalid save writes nothing and
  reports the validator's reason.

#### L14 — Allowed-model subagents and their effort

When `allowedModels` is present, Auto and the existing `subagentRouting: on`
path, a Claude Code Agent-tool subagent is routed from the allowed pairs:

- Use the active allowed pairs as the subagent's ladder. Map its own
  classifier advice (`micro`, `low`, `medium`, `high`) to capability demand
  0, 1, 2, 3 and choose the smallest remaining allowed pair whose capability
  meets that demand, reusing the strongest allowed pair when there is a
  gap. Equal capability takes the earlier allowed-list entry. With no
  advice, use the smallest active allowed pair. A type alias
  or the legacy `subagents.light`/`standard`/`heavy` model names must not
  select a model outside the list; if one names an unlisted model, use the
  allowed ladder instead.
- Choose at `agent.spawn` and keep the chosen model for the agent's
  lifetime, as today. The chosen allowed effort must be applied to every
  request of that subagent through the `turn.step` hook; `agent.spawn`
  alone cannot set effort. An effort above the model's ceiling, or an
  effort not in its allowed pairs, must never leave the hook. If an agent
  was not spawned through the routed path but its model has allowed pairs,
  preserve its model and apply the same ceiling before its request goes
  out. A model outside `allowedModels` is an explicit choice and is left
  completely untouched, with its effort as well.
- The spawn's own prompt/description is the classifier input. Existing
  pass-through decisions (fork, teammate, workflow's own model, explicit or
  pinned model, unreadable/unlisted type) stay unchanged. If there is no
  active allowed pair, or the session is not Auto-ready, pass the spawn
  through; never fall back to an unlisted legacy model.
- The subagent's chosen route must not change the main thread's model,
  tier, votes, context, cache or tally. Its usage is recorded in the
  existing subagent store/band; it must not be counted as a main reply.
- No `allowedModels`: claude-router's native subagent routing and effort
  behaviour are unchanged.

### 5.4 Claude Code acceptance criteria

1. Every shared `allowedModels` fixture case has the same accept/reject
   result in the Go config test and the Claude validator.
2. In Auto, a valid list seeds each allowed model's `capability` map from
   exactly its allowed effort ratings and sets every model outside the
   list to `autoUse: never` in cost, balanced and quality; listed models'
   `autoUse` is unchanged. A config loaded as Table or Shadow validates
   the list without changing model settings (an Auto-to-Table/Shadow patch
   retains the seeded settings — L4, §6).
3. Invalid shape, an unknown model, an effort not accepted by its model,
   and alias/id duplicates or split model blocks are config errors.
4. A session on an allowed model starts Auto; a session on an unlisted
   model starts manual even with a saved Auto preference. After
   `/router on`, a main step on an unlisted source still passes through
   unchanged with no classifier call.
5. A pinned Auto turn routes through the allowed capability data to the
   expected allowed model/effort.
6. A routing patch that turns on Auto seeds the list's capabilities and
   exclusions.
7. Without `allowedModels`, native claude-router Auto settings and
   behaviour are unchanged.
8. The full Claude test suite, the formatting check, type check and plugin
   checks pass, and the documentation describes the Claude mapping and
   Claude-specific differences.
9. The Claude Policy tab exposes allowed-model max effort and eligible
   capability controls in terminal and graphical rendering; a save applies
   the new `allowedModels` list through the routing patch path.
10. With `allowedModels`, an automatically spawned Claude Code subagent
    receives a model and effort selected from the active allowed pairs. Its
    first/baseline target is the smallest allowed pair and a higher pair is
    used only when its own classifier demand requires it. A blank mapping
    or an unlisted legacy type target never selects an unlisted model.
11. The selected effort is applied to every step of that subagent; no
    subagent request leaves with an effort above the model ceiling or an
    effort absent from the allowed pairs. Locking the model at spawn, the
    main thread's state, and the existing subagent store/band remain
    unchanged.
12. Without `allowedModels`, claude-router's native subagent routing and
    effort behaviour are unchanged. With no active allowed pair, a spawn
    passes through without classification or rewrite.

## 6. Cross-host verification and current status

The automated verification for this baseline is:

- **Shared contract:** `shared/auto-contract.json` drives
  `TestAllowedModelsSharedContract` in
  `codex/internal/config/contract_test.go` and the corresponding
  `node:test` cases in `claude/test/cogumi-allowed-models.test.mjs`.
- **Codex:** `go test ./...`, `go test -race ./...`, `go vet ./...` and the
  architecture dependency test, all run in `codex/`.
- **Claude Code:** the full Node test suite, `npm run check`,
  `npm run typecheck`, plugin validation and `npm run test:plugin`, all run
  in `claude/`.

All of these pass for this baseline. Limits that remain are not hidden by
this document:

- **Codex live path.** The whole-home path was exercised in an isolated
  Codex home with Codex CLI 0.146.0, a local classifier and no shared
  daemon: the edge routed a real `codex exec` request with four active
  allowed pairs and rewrote `gpt-5.6-luna` high to low. Upstream then
  returned the account's usage-limit 429, so no model reply and no
  automatic subagent could be observed in that run. Source inspection and
  the host metadata tests confirm 0.146.0 has the subagent fields, but no
  live subagent session has run yet. Upstream live checks covered Codex
  0.162.1 and 0.163.0.
- **Claude Code surface checks.** The desktop-bundled Claude Code 2.1.353
  validated the plugin manifest and passed 50 in-engine plugin tests (45
  router, 3 experiment, 2 fork-effort); the full Node suite has 4518 passing
  tests. The Homebrew CLI on this machine is 2.1.267, below the plugin's
  2.1.332 minimum, and no live model conversation was run. The terminal
  and graphical `/router` surfaces use the same plugin and hook code.
- **Desktop apps were not driven as UI.** The checks used the same Claude
  Code 2.1.353 binary and hooks that Claude Desktop uses, and the Codex
  whole-home config/edge path with no daemon that a desktop app-server
  produces. No GUI click-through was recorded.
- **Host engines are distinct.** Claude keeps claude-router's Auto demand
  engine and Codex keeps its capability ladder. A shared requirement does
  not imply shared runtime code.
- **Codex optional capability.** Codex currently decodes an omitted or
  `null` `capability` as 0, and accepts `allowedModels: null` as an empty
  list in Table; Claude rejects both. The shared fixture does not cover
  these inputs, so the shared shape contract is not fully symmetric yet.
- **Claude settings after Auto → Table/Shadow.** The list's capability and
  `autoUse` mutations stay in an in-memory config after a routing patch
  changes Auto to Table or Shadow. A fresh Table/Shadow config load does
  not apply the list. This is a lifecycle limitation, not a second target
  selection path.

## 7. Future work

- Port the remaining claude-router Auto demand engine and user controls
  (per-mode auto restrictions, capability/cost selection, fallback chains).
- Show the upstream-served model when it differs from the selected route.
- Share more policy/catalog code between the Go and JavaScript adapters if
  it can be done without merging their runtimes.
- Add a per-session Auto toggle in the Codex panel if the model picker
  cannot carry the workflow cleanly.
- Live-test both hosts on their supported versions.
