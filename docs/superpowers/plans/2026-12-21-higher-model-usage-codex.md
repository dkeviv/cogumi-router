# Higher-model usage comparison — Codex implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Codex's `codex-router tui` Usage view, show main-thread token usage per model, and the estimated incurred cost versus the cost if the same tokens had run on one comparison model, with a selectable comparison defaulting to the costliest configured priced model.

**Architecture:** The engine retains accumulated token counts by accounting model and builds a sorted list of hypothetical costs from its current price map. The TUI is read-only over the snapshot: it picks a valid comparison model from that list, keeps the user's choice locally, and formats the block with the existing cost helpers. There is no new control command, config write, storage schema or period selector.

**Tech Stack:** Go (module in `codex/`), Bubble Tea TUI, `go test` and existing golden tests.

**Spec:** [2026-12-21-higher-model-usage-design.md](../specs/2026-12-21-higher-model-usage-design.md)

## Global constraints

- Work in `codex/`. The Usage view is the focused session only. Existing "vs no routing", subagent handling, and the control protocol 2 remain.
- `RoutedUSD` is the actual cost; the new comparison's baseline is a separate `ModelCost`. Do not mix in `BaselineUSD`.
- Dollar and percentage blocks require the existing `pricingComplete` coverage. Per-model token rows count every routed main-thread reply, including unpriced replies. Never show a partial dollar subtotal or percentage with zero baseline.
- New snapshot fields are additive and `omitempty`; old payloads must still render the old Usage screen. Existing wire fixtures stay byte-identical.
- Under `e.mu`, make copies with `maps.Clone`/`slices.Clone`; data published in snapshots must not share mutable state with the thread.
- Test first: add the failing test, run it and see the failure, implement the smallest change, rerun. Commit each task. Rerun relevant suites and `gofmt`/`go vet`.
- No routing/accounting decisions change. The candidate pool is all complete-priced entries in `Config.Prices`, not only allowed or observed models. Prices do not hot-reload; restarting starts fresh stats.

## Files and interfaces

- `internal/route/route.go` — append to `Stats`:
  - `ModelUsage map[string]ModelUsage` with `Replies`, `InputTokens` (cached included), `CachedInputTokens`, `OutputTokens`;
  - `ModelCosts []ModelCost` with `Model` and `USD` (the list-price cost of the whole observed mix at that candidate).
  Both JSON names match the Go names and use `omitempty`.
- `internal/route/snapshot.go` — initialize and populate `ModelUsage` in `tally.reply` for every routed reply before the price gate, using the accounting model already selected in `Engine.observe` (`d.Route.Model` after served-model fallback). Normalize per reply: input = max(0, u.InputTokens), cached = min(max(0, u.CachedInputTokens), input), output = max(0, u.OutputTokens). `newTally` initializes the map; `tally.copy` clones it and the costs slice.
  Add a pure `modelCosts(usage map[string]ModelUsage, prices map[string]config.Price) []ModelCost`: use only `completePrice` models, sum normalized token counts across models into one `responses.Usage`, price with `cost.USD`, sort by USD descending then model id ascending; return nil without usage or complete candidates. Build it in `snapshot()` from `e.cfg.Prices` after copying thread stats. Never expose `e.cfg.Prices` itself.
- `internal/tui/screens.go` — add the compact **Higher model** block and a **By model** token block. Reuse `dollars`, `signedUSD`, `signedPercent`, the roles and `fmtTokens`. Existing pricing-complete gate controls the dollar block. No new storage.
- `internal/tui/model.go` — local `compareModel` (empty = auto costliest), copied into `view`; a Usage-only cycle action and binding. Reset the local choice on a real focused-session change (in `focusOn`). If a slug disappears, treat it as auto/default; do not mutate render.
- `internal/tui/render.go`, `keys.go` — pass the choice into `view`; add a `Compare` binding, e.g. key `c`, help `compare model`, and expose it in the footer only on Usage when there are comparison candidates (click follows the existing `hint` route). `cycleCompare` cycles Auto then the sorted candidates, so the user can pin a candidate or return to automatic. Tests define the exact sequence.
- Tests: `internal/route/snapshot_test.go`/`engine_test.go` for accounting, copies and candidate arithmetic; `internal/control` additive-field wire/round-trip test without editing the protocol fixtures; `internal/tui/tui_test.go`, `keys_test.go`, `mouse_test.go` and goldens for rendering and selection; update fixture only where the new block should appear.
- Docs: `docs/user-guide.md` Usage section, `docs/evaluation.md` estimate caveat, and architecture notes if they describe snapshot stats.

### Task 1: Per-model tokens and candidate costs in route stats

**Files:** `internal/route/route.go`, `internal/route/snapshot.go`, route tests.

- [ ] Add failing tests: two replies on different accounting models accumulate replies/total-input/cached-input/output exactly (including cached greater than input clamped once); an unpriced routed reply is still in `ModelUsage`; candidate list contains an unused fully priced model; incomplete/zero-rate prices are excluded; prices that change the ranking with the token mix are ranked by this mix (e.g. lower input but higher output wins); ties break by model id; a chosen candidate can cost less than the mixed actual (positive difference); a copy returned in a snapshot can be changed without changing the tally; a fresh stats snapshot has no invented candidates. Assert the JSON names for the additive fields.
- [ ] Run the focused route tests and confirm the new cases fail for the missing fields/helper.
- [ ] Add the additive types, tally accumulation (before the dollar price gate), map initialization/cloning, `modelCosts` and snapshot population. Use `completePrice` from `snapshot.go`; do not create a second definition of a valid price. Verify no accounting uses `d.Original.Model` for this tally.
- [ ] Run the route package tests, then `go test ./internal/control`; add or extend an additive wire/round-trip test proving old protocol fixtures stay unchanged and unknown/optional fields survive. Run `gofmt` and `go vet ./internal/route ./internal/control`. Commit: `feat(codex): retain per-model usage and higher-model costs`.

### Task 2: TUI comparison, selector and token block

**Files:** `internal/tui/screens.go`, `internal/tui/model.go`, `internal/tui/render.go`, `internal/tui/keys.go`, tests/goldens.

- [ ] Add failing rendering tests for `screens.usage` with `ModelCosts`/`ModelUsage`: the block labels **Est. cost incurred** and **Cost with higher model**, shows the selected model, actual/higher amounts and signed difference with percentage, and names the default as the costliest. Assert a chosen candidate overrides; stale/unknown choice falls back to costliest; incomplete pricing hides dollar comparison but still shows tokens; zero higher cost omits the percentage; empty model rows remain old-engine output unchanged.
- [ ] Add failing interaction tests: the Usage-only Compare binding cycles Auto then every candidate and wraps, starting from the costliest default; clicking the footer control follows the same path; a focused-session change resets to Auto; a chosen model that disappears falls back safely. Add the binding, view field and handlers; only show the hint when candidates exist; do not add global persistence or control commands.
- [ ] Draw a compact token table (`By model`) from every `ModelUsage` row, sorted deterministically (e.g. total tokens descending then model), showing replies, input with cached subset and output. It appears even when dollar coverage is incomplete and is labelled main thread. Format tokens with `fmtTokens`; use `map` copies only. Avoid adding a new table style; use the existing count rows.
- [ ] With the repo's golden updater (`go test ./internal/tui -update` or the exact flag the tests document), update only intended Usage goldens. Inspect the diff, run unfiltered `go test ./internal/tui`, `go vet ./...`, and the full `go test ./... -count=1`. Add tests for the bottom/scroll and true-height paths if the new rows make the Usage screen taller. Commit: `feat(codex): show higher-model usage in the panel`.

### Task 3: Documentation, compatibility and integration checks

**Files:** `docs/user-guide.md`, `docs/evaluation.md`, `docs/architecture.md` (if needed).

- [ ] Describe the new Usage block and selector in the Codex user guide: actual versus all-on-one-model, default costliest, how to cycle/return to auto, same-observation-tokens caveat, main-thread scope, and that this is an estimate, not a bill or a prediction of cache/token use. Add the same caveat to evaluation. Update architecture wording for optional stats fields if it lists protocol details.
- [ ] Re-run `go test ./... -count=1`, the touched race packages used by the repo's CI, `go vet ./...`, and a formatting check. Confirm existing no-routing output, old snapshots, and control protocol fixtures are unchanged except for the intended new lines. Commit: `docs(codex): document higher-model usage`.

## Review Focus

- `PricedReplies` and `EligibleReplies` coverage: token rows can contain more replies than the dollar comparison; a partial `RoutedUSD` must never be shown as a total.
- The candidate list is sorted and includes unused models; the default can change with the token mix while an explicit valid choice remains selected.
- A missing new field means an old engine, not zero-cost usage. `omitempty` plus cloned maps/slices protects compatibility and callers.
- A key/click selection is local UI state; it must not write config, issue a control command, or persist across a new focused session.
- Rounding must match the existing helpers so the displayed higher amount, actual amount, difference and percentage are mutually consistent.
