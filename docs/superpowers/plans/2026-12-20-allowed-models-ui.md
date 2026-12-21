# Allowed Models UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Implementation note:** the editor is implemented as an **Allowed models** section of the existing Policy screen on both hosts, instead of a new Models tab. This keeps Claude's shared draft/Save flow and avoids changing Codex tab navigation. The helper, control and snapshot changes below are otherwise as planned.

**Goal:** Let users edit `allowedModels` in the existing Claude `/router` pane and Codex `codex-router tui` panel: select allowed models, set a hard per-model maximum effort, and rate every eligible model/effort pair.

**Architecture:** Keep `allowedModels` as the stored ordered pair list. A model's maximum effort is the highest allowed effort in its block; the editor makes every supported effort at or below it a rated row. Codex's Auto engine is tightened from model-level to pair-level eligibility so a built-in preference cannot exceed the ceiling. Claude adds `allowedModels` to its routing-patch draft and a Models pane tab. Codex gets a validated write operation and a Models panel tab.

**Tech Stack:** Go 1.27.5 and Bubble Tea (Codex); JavaScript, Node, React-less pane models/elements and TypeScript-checked JSDoc (Claude).

**Spec:** `docs/superpowers/specs/2026-12-20-allowed-models-ui-design.md` (with the shared contract in `docs/superpowers/specs/2026-12-20-cogumi-router-requirements.md`).

## Global Constraints

- Keep `allowedModels` JSON shape and validation unchanged: ordered pairs,
  non-decreasing capability in half steps, contiguous model blocks, exact
  allowed keys, host effort vocabulary.
- An effort above the highest allowed effort for its model is never a
  routed target.
- A host never invents a capability rating; the editor supplies one for
  every eligible effort before Save.
- Saving either pane must not write a partial or invalid config. The
  existing undo, draft, conflict and validation behavior stays.
- No new service or window. Claude's pane covers terminal and desktop;
  Codex's panel is its terminal panel and reads the config used by a
  desktop Codex session.
- Tests first for every behavior change. Use `GOPATH=$PWD/../.cache/go-path
  GOMODCACHE=$PWD/../.cache/go-mod GOCACHE=$PWD/../.cache/go-build
  GOTOOLCHAIN=auto` for Go, from `codex/`. From `claude/` use
  `node --test`; Biome and `npm run typecheck` must stay clean.

### Files

- `codex/internal/auto/auto.go`, `auto_test.go`: pair-level eligibility.
- `codex/internal/route/route.go`, `engine.go`, `control.go`,
  `control_test.go`, `engine_test.go`, `snapshot.go`: new command,
  snapshot data, validation and live config swap.
- `codex/internal/config/write.go`, `write_test.go`: atomic
  `allowedModels` field writer.
- `codex/cmd/codex-router/main.go`, `internal/launcher/router.go`,
  `internal/brain/brain.go`: carry the config path/save callback into the
  engine.
- `codex/internal/tui/*`: Models tab, draft and actions; tests in
  `tui_test.go` / `screens_test.go` as the existing pattern requires.
- `claude/lib/allowed-models.mjs`: pure editor transforms + ceiling check.
- `claude/lib/project-routing.mjs`: permit `allowedModels` in patches.
- `claude/lib/ui/model/models.mjs`, `terminal/models.mjs`,
  `graphical/models.mjs`, `lib/panel.mjs`, `lib/view.mjs`: Models tab.
- `claude/lib/ui/model/draft.mjs`, `hooks/native-router.mjs`: draft edits
  and actions; tests in `claude/test/cogumi-allowed-models-ui.test.mjs`
  (or an adjacent pane test if that is where the helpers live).
- `docs/cogumi-auto.md`, `docs/superpowers/specs/` requirements/design,
  `README.md`, per-host docs: describe the editor.

## Task 1 — Codex pair-level eligibility

**Files:** `codex/internal/auto/auto.go`, `auto_test.go`.

1. Add a failing test: with a default list whose Terra block has only
   `medium`, `IsActivePair` rejects `{gpt-6.1-terra, high}` although the
   model is active and the catalog supports high; a listed pair is still
   true. Change the existing
   `TestIsActivePairChecksTheEffort` expectation that accepts a
   non-listed high effort.
2. Run `go test -run TestIsActivePair -count=1 ./internal/auto`; confirm
   the failure is the expected accept/reject assertion.
3. Implement `IsActivePair` as: pair `(Model, Effort)` exists in
   `cfg.AllowedModels`, the catalog is active for the model, and supports
   the effort. Keep `IsAllowed` model-level for the source gate.
4. Run `go test -count=1 ./internal/auto ./internal/route ./internal/config`.
5. Commit: `fix(auto): make allowed pairs the effort ceiling`.

## Task 2 — Codex config write path

**Files:** `codex/internal/config/write.go` (new) + test; `cmd/codex-router/main.go`;
`internal/launcher/router.go`, `internal/launcher/launcher.go`;
`internal/brain/brain.go`.

1. Write a failing test for `config.WriteAllowedModels(path, list)`:
   a config file with unrelated fields keeps them byte-for-byte in value,
   only `allowedModels` changes, the file keeps mode 0600, a malformed or
   invalid list leaves the file unchanged, and an atomic replacement
   leaves no partial file on a failed rename. Read the existing JSON as
   `map[string]json.RawMessage`; do not marshal a full config over it.
2. Add the writer and implement it with a same-directory temp file plus
   `os.Rename`, preserving the existing file mode. A missing file is
   written as a new config with the field (mode 0600) only after the
   candidate validates.
3. Pass the loaded config path to the two construction sites that build a
   `route.Deps`: `launcher.newRouter` (carry it in `launcher.Options` set by
   `main.go`'s `launch`) and `main.go`'s `brain` command. Add a
   `SaveAllowedModels func([]config.AllowedModel) error` dependency to
   `route.Deps`; `New` leaves it nil in tests unless supplied. The
   callback writes with the config helper and is only called after
   validation succeeds.
4. Run the config/launcher/brain tests.
5. Commit: `feat(config): persist allowedModels edits from a live engine`.

## Task 3 — Codex live engine command and snapshot data

**Files:** `codex/internal/route/route.go`, `engine.go`, `control.go`,
`snapshot.go`, tests.

1. Add failing tests for a new control command field
   `AllowedModels []config.AllowedModel` on `Command` (JSON field
   `allowedModels`, with `Op` `"allowed-models"`): an invalid list is
   rejected and leaves `e.cfg` unchanged; a valid list swaps the live
   config, is visible in the next snapshot, and calls the saver once; a
   saver error restores the old config.
2. Add a small `Engine.SetAllowedModels(list)` that validates a copy of
   `e.cfg` with the new list before saving and swapping. Call it from the
   control command handler while holding the engine lock. Commit only
   after the save succeeds.
3. Add `Snapshot.AllowedModels []config.AllowedModel` and
   `Snapshot.ModelOptions []route.ModelOption` (slug + supported efforts)
   so the panel can draw the editor without reading a catalog file. Read
   the same snapshot under the existing lock; missing catalog data shows
   no options rather than hiding the existing allowed list.
4. Run `go test ./internal/route ./internal/control ./internal/auto ./internal/config`.
5. Commit: `feat(route): edit allowed models through the control plane`.

## Task 4 — Codex panel Models tab

**Files:** `codex/internal/tui/tabs.go` (or the file that holds `Tabs`),
`model.go`, `screens.go`, `render.go`, `keys.go`, tests.

1. Add failing screen/action tests: the tab is reachable with the next
   key; with an allowed block it shows the model, max-effort value and
   one capability value per eligible effort; changing the max adds the
   missing lower efforts; changing a capability updates the draft; Save
   sends one `allowed-models` command and shows the command error without
   clearing the draft.
2. Add `TabModels` to `Tabs` in display order, and a small draft in the
   model (allowed list + saved copy). Reuse the existing tab cycling,
   zoom, scroll and click-zone code; do not add a new window.
3. Draw a block per model with: an allow/remove button, a max-effort
   selection over the snapshot's supported efforts, and one capability
   row (0–3 in half steps) for every supported effort at or below the
   max. A model not in the list appears as an "Add" row.
4. Use pure helpers in a new `codex/internal/tui/models.go` to derive the
   rows and apply toggle/max/rating edits, so the tests exercise no
   rendering. Saving serializes the draft to the existing wire shape and
   uses the new `allowed-models` command. The draft is discarded only
   after a successful command ack.
5. Run `go test -count=1 ./internal/tui ./internal/route ./internal/control`.
   Update golden screens only for the intended tab addition.
6. Commit: `feat(tui): add allowed models panel tab`.

## Task 5 — Claude ceiling check and patch boundary

**Files:** `claude/lib/allowed-models.mjs`, `lib/project-routing.mjs`,
`lib/config.mjs`, tests in `test/cogumi-allowed-models.test.mjs`.

1. Add failing tests: a non-listed effort for an allowed model cannot be a
   Claude Auto target; `applyRoutingPatch` accepts an `allowedModels`
   patch (in Table and Auto) and validates it; applying a patch that
   removes an effort also removes its capability rating from `models`.
2. Add the ceiling lookup helper to `allowed-models.mjs`: per resolved
   model, the highest allowed effort, using the model's `efforts` order.
   Use it at the Auto target qualification (`autoModelAllowed` callers or
   the candidate builder) to reject an effort above it. Keep model-level
   `autoUse` behavior.
3. Add `'allowedModels'` to `PATCH_FIELDS`. `applyAllowedModelsTo` already
   applies the mapping; add a test that the patch result has both the new
   capability map and `autoUse` exclusions. Keep the existing validation
   through `validateConfig`.
4. Run the allowed-models and project-routing Node tests, then `npm run
   typecheck`.
5. Commit: `feat(claude): enforce allowed-model effort ceilings in patches`.

## Task 6 — Claude Models tab

**Files:** `claude/lib/ui/model/models.mjs`, `terminal/models.mjs`,
`graphical/models.mjs`, `lib/panel.mjs`, `lib/view.mjs`,
`lib/ui/model/draft.mjs`, `hooks/native-router.mjs`, pane tests.

1. Write failing tests in the existing pane test style for
   `modelsOf`: current `allowedModels` becomes model rows, the max is the
   highest effort, and every effort ≤ max is shown with its rating. Add
   action tests for toggle/max/rating edits, invalid saves, and a save
   that passes the diffed `allowedModels` array through the existing
   draft/save path.
2. Add `allowedModels` to the cloned draft base and `routingChanges` /
   edits handling. The editor edits that draft; one Save writes it with
   Routes and Policy through the existing conflict/undo path. No second
   save mechanism.
3. Add a `models` tab to `panel.mjs` after Policy (keys shift accordingly),
   its model builder and both terminal and graphical renderers. Each model
   has allow/remove, a max-effort Select over its supported efforts, and
   capability Selects (0–3 in 0.5 steps) for its eligible efforts. An
   unlisted model has an Add button. Show the validator's error next to
   the unsaved draft; leave the saved config untouched.
4. Wire actions in `paneActions` and update `view.initialView` typed
   fields. Reuse the existing selection controls; no text input, no new
   window.
5. Run `npm run check`, `npm run typecheck`, the pane tests and the full
   Node suite. Update intended graphical goldens only.
6. Commit: `feat(claude-ui): add allowed models editor`.

## Task 7 — Requirements, docs and full verification

**Files:** `docs/superpowers/specs/2026-12-20-cogumi-router-requirements.md`,
`docs/superpowers/specs/2026-12-20-allowed-models-ui-design.md`,
`docs/cogumi-auto.md`, `README.md`, host READMEs/configuration references.

1. Update the requirements' R3/Claude rules for the strict pair ceiling
   and the two new Models surfaces. Add the UI acceptance criterion to
   both hosts: select models, set max effort, rate each eligible effort,
   save, see the new config survive a pane reopen.
2. Document the editor in both host guides and the shared contract:
   `allowedModels` remains the stored shape; max effort is derived from
   the highest allowed effort; unlisted efforts are not targets.
3. Run from `codex/`: `go test -count=1 ./...`, `go vet ./...`,
   `go test -count=1 -race ./...`, `golangci-lint run ./...` and
   `make vuln`; from `claude/`: `npm run check`, `npm run typecheck`,
   the full Node suite, and CI plugin checks. Confirm `git diff --check`.
4. Commit: `docs: document allowed-model UI and effort ceilings`; push and
   wait for the complete CI run to be green.

## Review Focus

- A listed model with `max` cap in Claude or `xhigh` cap in Codex: a
  built-in preference for a higher effort cannot escape the cap.
- Aliases resolve to one Claude model: toggle/remove/max edits behave on
  the canonical model and cannot leave duplicate alias/id rows.
- Save with a missing rating, lower max, or non-contiguous capability
  order shows an error and writes neither the engine nor the config.
- The Codex config writer preserves unrelated config fields, permissions
  and a failed write leaves both the file and live config unchanged.
- Closing and reopening either pane shows the saved list, max and ratings.
