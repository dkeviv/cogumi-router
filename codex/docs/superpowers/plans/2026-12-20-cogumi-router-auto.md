# Cogumi Router Auto Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add catalog-driven Auto model selection, active-model filtering, a setup-created Auto starter, subagent model visibility, and the two routing-state fixes to a codex-router v0.14.1 fork.

**Architecture:** Keep the existing Go proxy/app-server engine. Add an `internal/auto` package that derives a tier ladder from the user's `allowedModels`, the current Codex catalog, and visibility. The route engine uses that effective config per request; table mode remains unchanged. The plugin's existing hooks gain a `SubagentStart` line.

**Tech Stack:** Go 1.27.5, existing codex-router packages, Codex plugin hooks/manifest, JSON config, Bubble Tea panel.

**Spec:** `docs/superpowers/specs/2026-12-20-cogumi-router-requirements.md`

## Global Constraints

- Run the repository tests with the workspace caches: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ...`.
- Do not add dependencies or a Node runtime. Preserve the upstream MIT license and attribution.
- `routingEngine` is `"table"` by default; only `"auto"` changes selection. Existing table decisions and snapshots must remain unchanged apart from the two stated reliability fixes.
- `allowedModels` is an ordered array of exact `model`/`effort` seed pairs. A target is allowed by model slug. Capability is 0–3 in 0.5 steps. Capabilities and model blocks must be non-decreasing/contiguous and duplicate pairs are invalid.
- Auto only builds candidates from models present in the current catalog with visibility not `"hide"` and with the declared effort supported. Auto never selects a model outside `allowedModels`; no active candidate means pass-through.
- Auto only routes when the request's model is in `allowedModels`. Auto ignores explicit table routes/activities and mode route targets; mode policy patches remain.
- Routine appends and new turns that extend the same prefix must not reset learned state.
- The writer and engine must preserve a user `/model` pick against a queued router settings write.
- Never log request text, credentials, or hidden model names.
- Keep commits small and green. Use TDD for every production change.

## Review Focus

- A catalog entry whose visibility is `"hide"` is still explicitly in `allowedModels`: Auto must skip it, not select it.
- A model entry whose declared effort is absent from its catalog `reasoning_levels`: Auto must skip that pair and use the next eligible one.
- A user `/model` pick while a router settings write is queued: the queued write must not be sent after the pick.
- A same-size history replacement: old votes/cache/measured state must not survive.
- A missing `SubagentStart` input field: the hook must emit `{}` and exit promptly without a router.

---

### Task 1: Config schema, defaults, validation, and catalog visibility

**Files:**
- Modify: `internal/config/config.go`
- Modify: `internal/config/default.go`
- Modify: `internal/config/validate.go`
- Modify: `internal/config/config_test.go`
- Update: `internal/config/testdata/default.json`
- Modify: `internal/catalog/catalog.go`
- Test: `internal/catalog/catalog_test.go`

**Interfaces:**
- Produces `config.RoutingEngineTable = "table"` and `config.RoutingEngineAuto = "auto"`.
- Produces `config.AllowedModel{Model string, Effort Effort, Capability float64}` with JSON keys `model`, `effort`, `capability`.
- Produces `Config.RoutingEngine string` and `Config.AllowedModels []AllowedModel`.
- Produces `func Default() Config` with `RoutingEngine: RoutingEngineTable` and the four default allowed pairs.
- Produces `func (c Catalog) Active(slug string) bool` and `func (c Catalog) SupportsEffort(slug string, effort config.Effort) bool`.

- [ ] **Step 1: Write the failing config tests.**

Add `TestDefaultAllowedModelsMatchDefaultRoutes` asserting the default array
is exactly the four default route pairs in tier order. Add the load/error tests
below. The default array must be:

```json
[
  {"model":"gpt-6-luna","effort":"medium","capability":0},
  {"model":"gpt-6-luna","effort":"high","capability":1},
  {"model":"gpt-6.1-terra","effort":"medium","capability":2},
  {"model":"gpt-6.2-sol","effort":"high","capability":3}
]
```

Add tests that reload configs containing `routingEngine: "auto"` and a custom allowed list, and error cases named:

- unknown `routingEngine`;
- auto with an empty `allowedModels`;
- duplicate `(model, effort)`;
- invalid effort;
- capability below 0, above 3, or off the 0.5 grid;
- capability decreasing across the array;
- a model appearing in two separate blocks.

Error text must name the field path, e.g. `allowedModels[2].capability` or `allowedModels[1].model`.

- [ ] **Step 2: Run the config tests and watch the new tests fail.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/config`
Expected: compile/assertion failure because the schema and validation are not implemented.

- [ ] **Step 3: Implement the schema and validation.**

Accept `""`, `"table"`, and `"auto"`. Validate every allowed entry whenever present; require at least one entry only for Auto. Use a single pass for duplicate, range, grid, monotonic, and contiguous-model checks. Update `internal/config/testdata/default.json` with `go test ./internal/config -update-default` only after the behavior tests are green.

- [ ] **Step 4: Add catalog tests and methods.**

Add `TestActiveAndSupportsEffort` covering missing, `visibility: "hide"`, empty visibility, a listed reasoning level, an unlisted effort, and a model with no `reasoning_levels`. Then implement `Active` as “present and visibility is not hide” and `SupportsEffort` as “no levels means true; otherwise the effort must be listed.” Run `go test ./internal/config ./internal/catalog`.

- [ ] **Step 5: Commit.**

```bash
git add internal/config internal/catalog
git commit -m "feat: add auto routing config and active catalog checks"
```

### Task 2: Auto plan builder

**Files:**
- Create: `internal/auto/auto.go`
- Create: `internal/auto/auto_test.go`
- Modify: `cmd/codex-router/architecture_test.go`
- Modify: `docs/architecture.md`
- Test: `internal/auto/auto_test.go`

**Interfaces:**
- Consumes the Task 1 types and catalog methods.
- Produces:

```go
package auto

type Plan struct{ Routes map[config.Tier]config.Route }

func Build(cfg config.Config, cat catalog.Catalog) (Plan, bool)
func Effective(cfg config.Config, cat catalog.Catalog) (config.Config, bool)
func IsAllowed(cfg config.Config, model string) bool
func IsActiveAllowed(cfg config.Config, cat catalog.Catalog, model string) bool
```

- `Effective` returns the original config unchanged for Table mode. For Auto, it returns the config with the plan in `Routes`, a non-nil empty `Activities` map, and explicit mode route/activity targets removed while mode policy patches remain. It returns `(cfg, false)` when no active candidate exists.
- `Build` filters to active entries whose declared effort is supported, preserves the ordered candidates, assigns the four tiers by capability as specified in R1, and returns false with no candidates.

- [ ] **Step 1: Write the auto package tests.**

Use a fixture catalog with visible Luna/Terra/Sol and hidden/effort-limited variants. Tests must assert:

1. the default allowed list + visible catalog produces the shipped default four-tier ladder;
2. hiding Terra makes medium fall to Sol and high reuse Sol;
3. an unsupported effort is skipped;
4. a hidden model is skipped even if explicitly allowed;
5. two equal capabilities use the array order;
6. fewer than four candidates duplicate the strongest pair at the top;
7. `IsAllowed` is model-level and `IsActiveAllowed` also requires catalog active;
8. `Effective` strips explicit activities and mode route targets but preserves mode policy patches;
9. Table mode returns the config unchanged.

Name the tests `TestPlanUsesSmallestActivePair`, `TestPlanSkipsHiddenAndUnsupported`, `TestPlanTieOrderAndDuplicateTop`, `TestEffectiveStripsOnlyAutoTargets`, and `TestTableConfigUnchanged`.

- [ ] **Step 2: Run the auto tests and watch them fail.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/auto`
Expected: package/function not found.

- [ ] **Step 3: Implement `internal/auto`.**

Implement the candidate filter, tier assignment, copy helpers, and mode-target stripping. Use stable candidate order; do not mutate the caller's maps. `Plan.Routes` must contain all four tiers.

- [ ] **Step 4: Add the architecture rule.**

Add an `auto` guarded package to `TestArchitectureDependencies`: it may import only `catalog` and `config` and is pure. Update the package table in `docs/architecture.md`. Run `go test ./cmd/codex-router -run '^TestArchitectureDependencies$'`.

- [ ] **Step 5: Commit.**

```bash
git add internal/auto cmd/codex-router/architecture_test.go docs/architecture.md
git commit -m "feat: build auto route plan from active allowed models"
```

### Task 3: Route engine integration

**Files:**
- Modify: `internal/route/engine.go`
- Modify: `internal/route/snapshot.go`
- Modify: `internal/route/choose.go` only if the finish guard needs a helper
- Create: `internal/route/auto_test.go`
- Modify: `cmd/codex-router/architecture_test.go` (route may import `auto`)
- Test: `internal/route/auto_test.go`

**Interfaces:**
- Consumes `auto.Effective`, `auto.IsAllowed`, and `auto.IsActiveAllowed`.
- Produces an unexported `func (e *Engine) effectiveConfig(cat catalog.Catalog) (config.Config, bool)`.
- The effective config is used for the step, classifier input, native tier mapping, snapshot previews, and resume mapping.

- [ ] **Step 1: Add failing engine tests.**

Use `config.Default()` with `RoutingEngine = RoutingEngineAuto` and a test catalog. Tests:

- `TestAutoRoutesToActivePlan`: source model is allowed; classifier high; decision route uses the Auto plan.
- `TestAutoSkipsDisallowedSource`: source model is absent from `allowedModels`; `asker.Calls() == 0` and no rewrite.
- `TestAutoWithoutCandidatesPasses`: allowed model is hidden/missing; no classifier call and no rewrite.
- `TestAutoPlanTracksCatalogChanges`: hide Terra in the store; the next snapshot's routes show the new plan.
- `TestAutoLeavesRemovedIncumbent`: a running Terra route is made hidden; the next request must leave Terra even though a same-tier lateral gate would otherwise hold.
- `TestAutoPreviewUsesPlan`: `SnapshotFor` route cells use the plan.

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/route -run 'Auto'`
Expected: failures showing the current table routes/source gate.

- [ ] **Step 2: Implement the effective config and source gate in `begin`.**

Read the catalog before computing the step config. Derive `cfg, ok := e.effectiveConfig(cat)`. After native initialization and the pause/manual checks, if the engine is Auto and either `!ok` or `!auto.IsAllowed(cfg, original.Model)`, clear the goal anchor/awaiting state and return pass-through with no classifier. Use the effective `cfg` for `cellForModel`, the step, and the rest of the decision. Table mode must use the original path exactly.

- [ ] **Step 3: Implement the removed-incumbent guard in `finish`.**

In Auto, if the chosen route's model is not active/allowed, replace it with the target for the chosen tier from the effective plan before the existing fit/compatibility guard. This must bypass the lateral/model-move gates. A newly active candidate that leaves the incumbent valid must still go through normal gates.

- [ ] **Step 4: Update snapshots and resumed mapping.**

Use the effective config for `Snapshot.Baseline`, `Routes`, route cells, and `Resumed`'s `cellForModel`; fall back to the table config when no Auto plan exists. Run the targeted tests, then the full route package.

- [ ] **Step 5: Update the architecture allowlist if needed and run the full route tests.**

Add `auto` to the route package's allowed imports if not already present. Run:
`GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/route ./cmd/codex-router -run 'Auto|Architecture'`.

- [ ] **Step 6: Commit.**

```bash
git add internal/route cmd/codex-router/architecture_test.go
git commit -m "feat: route through active auto plan"
```

### Task 4: History replacement reset

**Files:**
- Modify: `internal/route/engine.go`
- Create or modify: `internal/route/history_test.go`
- Test: `internal/route/history_test.go`

**Interfaces:**
- Produces an unexported helper used under `e.mu` to reset learned state: votes, measured/last-total, context anchor, cache ledger, goal anchor, failure baseline, observed/switch item cursors, and pending review/retry state.
- The trigger is either `len(req.Input) < th.lastItems` or `Request.AddedTokens(th.goalContext)` returning false for a non-zero previous context.

- [ ] **Step 1: Write the failing same-size replacement test.**

Construct a thread with `upgradeVotes: 3` starting at low and two hard classifier votes; replace the history with the same number of input items before the third hard answer. Assert the third answer stays pending (only one post-reset vote) rather than upgrading. Add a second test that populates the cache ledger from a measured reply on the old history, replaces the history with the same item count, and asserts the old model is not considered warm. Use a temporary test-only check of the engine's ledger/state only where the public decision cannot expose the value.

Run: `... go test ./internal/route -run 'ReplacedHistory'`
Expected: both fail with the old votes/cache still present.

- [ ] **Step 2: Implement the reset.**

Consolidate the shrink reset and the prefix-mismatch reset into one helper. Call it once when either condition holds, before setting `lastItems`. Do not reset when `goalContext` is zero or when `AddedTokens` succeeds. Keep the existing returned-review cancellation behavior.

- [ ] **Step 3: Run the route package tests.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/route`
Expected: pass. Run with `-race` for this package before committing.

- [ ] **Step 4: Commit.**

```bash
git add internal/route/engine.go internal/route/history_test.go
git commit -m "fix: reset routing state on replaced history"
```

### Task 5: Discard queued settings writes on a manual pick

**Files:**
- Modify: `internal/appserver/writer.go`
- Modify: `internal/appserver/writer_test.go`
- Modify: `internal/route/engine.go`
- Modify: `internal/route/route.go` if an optional interface is needed there
- Modify: `internal/launcher/launcher.go`
- Modify: `internal/brain/brain.go`
- Modify: `internal/route/engine_test.go` (recording sink)
- Test: `internal/appserver/writer_test.go`, `internal/route/engine_test.go`

**Interfaces:**
- Produces `func (w *SettingsWriter) Discard(thread string)` which removes that thread's queued route, queue order entry, and wanted/resync entry.
- Produces an optional engine-facing interface, e.g. `DiscardWrites(thread string)`, implemented by the launcher sink and brain. The engine calls it from `pick` before clearing `pending`.

- [ ] **Step 1: Write the failing writer test.**

Use the existing gated fake API. Enqueue a route, let the write finish, enqueue another route while the API is held, call `Discard(thread)`, release the current write, and then call `Resync(thread, reported)`. Assert no second update is sent and no stale wanted entry is retried. Add a test that Discard while idle followed by Resync does not write the discarded wanted route.

- [ ] **Step 2: Write the failing engine test.**

Add a fake/counting sink implementing `DiscardWrites`. Drive one router decision that leaves a pending footer write, then send a foreign settings update (the pick). Assert the sink's discard was called and the engine's manual baseline is the pick, with `pending` cleared. Name it `TestManualPickDiscardsQueuedSettingsWrites`.

- [ ] **Step 3: Implement and wire.**

Implement `Discard`, wire `DiscardWrites` into the launcher sink and brain, and call it in `pick`. Do not retain a queued expectation for a write that Discard removed. Ensure the real writer's `Run` cannot write the removed route after the discard.

- [ ] **Step 4: Run the affected tests and race tests.**

Run:
`GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/appserver ./internal/route ./internal/launcher ./internal/brain`
Then the same with `-race`.

- [ ] **Step 5: Commit.**

```bash
git add internal/appserver internal/route internal/launcher internal/brain
git commit -m "fix: discard stale queued settings writes on model pick"
```

### Task 6: Auto starter config in setup

**Files:**
- Modify: `internal/setup/setup.go`
- Modify: `internal/setup/setup_test.go`
- Test: `internal/setup/setup_test.go`

**Interfaces:**
- Consumes `setup.Options.Config`, the absolute router config path the CLI already passes.
- Produces an install-time write of `{"routingEngine":"auto"}\n` only when that path is non-empty and absent.

- [ ] **Step 1: Write the failing setup tests.**

Set `fixture.options().Config` to a temporary path. Assert (a) setup creates the file with mode 0600 and exact JSON; (b) a preexisting file is not changed; (c) dry-run writes nothing but prints the would-write line; (d) an empty config path does nothing; (e) undo leaves an existing starter in place. Use the existing fake service runner.

- [ ] **Step 2: Run the setup tests and watch them fail.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/setup -run 'AutoStarter'`
Expected: no file written.

- [ ] **Step 3: Implement the starter.**

Before `Service.Install`, if `Options.Config` is non-empty and absent, create parent directories mode 0700 and create the file with `O_CREATE|O_EXCL` mode 0600. On an existence race, leave the file alone. Print a clear line unless dry-run. Do not remove it on undo. Update the `Options.Config` doc comment.

- [ ] **Step 4: Run setup tests.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/setup`

- [ ] **Step 5: Commit.**

```bash
git add internal/setup
git commit -m "feat: enable auto routing for new setups"
```

### Task 7: SubagentStart model line

**Files:**
- Modify: `internal/hook/hook.go`
- Modify: `internal/hook/hook_test.go`
- Modify: `plugins/codex-router/hooks/hooks.json`
- Modify: `cmd/codex-router/plugin_test.go`
- Test: `internal/hook/hook_test.go`, `cmd/codex-router/plugin_test.go`

**Interfaces:**
- Extends `hook.Input` with `HookEventName`, `AgentID`, `AgentType`, and `Model`.
- Produces `func SubagentMessage(in Input) string`.
- Produces a `SubagentStart` handler using the existing wrapper with timeout 5.

- [ ] **Step 1: Write the failing hook tests.**

Add `TestSubagentMessage` with cases:

- type + id + model → `subagent Explore a1 · gpt-6-luna`;
- type + model → `subagent Explore · gpt-6-luna`;
- id + model → `subagent a1 · gpt-6-luna`;
- model only → `subagent · gpt-6-luna`;
- no model → the type/id portion only;
- no type/id/model → `{}`.

Add a `Run` test for a `SubagentStart` stdin that asserts the message is produced even when the control socket env is absent, and no socket lookup is needed.

- [ ] **Step 2: Run the hook tests and watch them fail.**

Run: `GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./internal/hook -run 'Subagent'`
Expected: missing fields/function.

- [ ] **Step 3: Implement the early output path.**

After decoding the stdin, if the event is `SubagentStart`, encode the message and return without fetching a snapshot. Otherwise keep the existing snapshot path. Missing fields must return an empty message and `{}`. Keep the timeout behavior.

- [ ] **Step 4: Add the plugin hook and manifest tests.**

Add `SubagentStart` to `hooks.json`. Update `TestPluginManifests` to require one command hook there and include the event in the fast/empty-output checks. Run `go test ./internal/hook ./cmd/codex-router -run 'Plugin|Subagent'`.

- [ ] **Step 5: Commit.**

```bash
git add internal/hook plugins/codex-router/hooks/hooks.json cmd/codex-router/plugin_test.go
git commit -m "feat: show subagent model on start"
```

### Task 8: Documentation and final verification

**Files:**
- Modify: `README.md`
- Modify: `docs/configuration.md`
- Modify: `docs/user-guide.md`
- Modify: `docs/architecture.md`
- Create: `docs/examples/auto.json`
- Maybe modify `plugins/codex-router/skills/router/SKILL.md` only for the new control/help text.

- [ ] **Step 1: Document the configuration and algorithm.**

Add `routingEngine` and `allowedModels` to the configuration reference with the exact shape, ordering restrictions, active filtering, source eligibility, setup starter, and the table default. Link the example. Add the Auto workflow and subagent line to the user guide. Update the package table and auto flow in the architecture doc. Add a source-attribution line to README. Do not claim subagent routing or full claude-router parity.

- [ ] **Step 2: Run the entire suite.**

Run:
`GOPATH="$PWD/.cache/go-path" GOMODCACHE="$PWD/.cache/go-mod" GOCACHE="$PWD/.cache/go-build" GOTOOLCHAIN=auto go test ./...`
Then the same with `-race`, then `go vet ./...`. Expected: all pass.

- [ ] **Step 3: Commit.**

```bash
git add README.md docs plugins/codex-router/skills/router/SKILL.md
git commit -m "docs: document auto routing and subagent visibility"
```

## Final verification

- [ ] Review the branch diff against the spec for uncovered requirements.
- [ ] Run `git status`; ensure `.cache/` and `.superpowers/` are not tracked.
- [ ] Confirm the table-mode tests still pass and the setup starter is not overwritten.
- [ ] Confirm no request text or credentials appear in new logs.
