# Routed Subagents and Desktop Surfaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route automatically created subagents under the same `allowedModels` list and effort ceilings as the main thread, for Codex and Claude Code, including their desktop surfaces.

**Architecture:** Codex gets a separate `KindSubagentStep` from `thread_spawn` metadata and uses its existing per-thread Auto ladder with the smallest active allowed pair as a fresh subagent's baseline. Claude builds a small allowed-pair ladder for `agent.spawn`, then applies the selected allowed effort on that subagent's `turn.step` requests. Routing state stays per thread or per agent; main-thread state is never changed.

**Tech Stack:** Go 1.27.5 (Codex), Node 22 + `node:test` + Biome + tsc (Claude), canonical requirements and Markdown docs.

**Spec:** [routed subagents design](../specs/2026-12-20-routed-subagents-design.md)

## Global Constraints

- `allowedModels` is the single source of allowed targets; no unlisted model or effort may be selected.
- The smallest active allowed pair is the starting point; escalation is only within the allowed pairs.
- Subagent routing must not change the main thread's model, tier, pin/pause/manual state, votes, context, cache, reply count or cost tally.
- Internal side work (Codex review/compaction/guardian/memory/title, Claude fork/teammate/workflow model/pinned agent) keeps its existing pass-through behavior.
- Fail open: no classifier call and no rewrite when identity is missing, no active allowed pair exists, or the host is table/manual/not ready.
- Desktop support is verified through the same plugin/home-config paths the desktop apps use, without a terminal-only dependency.
- Do not merge the Go and JS runtimes.

## File map

- `codex/internal/responses/responses.go`, `meta.go`: new metadata fields and `KindSubagentStep`.
- `codex/internal/route/engine.go`, `sessions.go`, `snapshot.go`: subagent eligibility, start baseline, thread isolation, sessions list.
- `codex/internal/route/*_test.go`, `codex/internal/responses/meta_test.go`: boundary and end-to-end tests.
- `claude/lib/allowed-models.mjs`: pure allowed-pair ladder and effort-limit helpers.
- `claude/hooks/native-router.mjs`: spawn selection, effort application and router state.
- `claude/test/cogumi-allowed-models.test.mjs`, `claude/test/hook-subagents.test.mjs`: pure and hook tests.
- `docs/cogumi-auto.md`, per-host config/user docs, requirements §6, root README: document the contract and limits.
- `docs/superpowers/specs/2026-12-20-cogumi-router-requirements.md`, this plan's design: already updated as Task 1.

---

### Task 1: Capture the v1 contract and design (already started)

**Files:** requirements and design paths above.

- [x] Add S8 (routed subagents), S9 (desktop surfaces), G11, R14, L14 and their acceptance criteria to the canonical requirements.
- [x] Write the design, including the Codex metadata decision and the Claude spawn+step split.
- [x] Run the fresh builder check. Apply only "answered already"/minor findings; record any real user decision; commit:
  `git add docs/superpowers/specs docs/superpowers/plans && git commit -m "docs: specify routed subagents and desktop surfaces"`

### Task 2: Recognize Codex subagent turns without opening the boundary

**Interfaces:** `responses.Meta` gains `SubagentKind string` and `ParentThreadID string`; `responses.KindSubagentStep Kind = "subagent-step"`. `Classify` returns it only for the exact routable subagent shape; every other subagent-shaped request is still passthrough.

**Files:** `codex/internal/responses/responses.go`, `codex/internal/responses/meta.go`, `codex/internal/responses/meta_test.go`.

- [x] Write failing tests in `meta_test.go`: parse `subagent_kind`/`parent_thread_id`; `Classify` accepts `request_kind=turn`, `thread_source=subagent`, `subagent_kind=thread_spawn`, nonempty distinct `thread_id`/`parent_thread_id` and `x-openai-subagent=collab_spawn`; rejects missing any one, equal ids, `review`/`guardian`/`compaction`/memory/title and old subagent headers.
- [x] Run `go test ./internal/responses` and confirm the new tests fail for the missing kind/fields.
- [x] Add the fields and the `KindSubagentStep` branch. Keep the existing comment strong: an `x-openai-subagent` header alone is not enough.
- [x] Run `go test ./internal/responses` — pass.
- [x] Commit: `git add codex/internal/responses && git commit -m "feat(codex): identify thread_spawn subagents in request metadata"`

### Task 3: Route Codex subagents through Auto, with their own state

**Interfaces:** `Engine.Decide` accepts both `KindUserStep` and `KindSubagentStep`; a thread record gets a `subagent bool`. On its first routed step a subagent uses the active plan's `micro` route as the incumbent baseline, without overwriting `th.native` (which remains what Codex actually sent). `Engine.sessions()` and `latest()` skip subagent threads. Source-model eligibility and the Auto plan stay unchanged.

**Files:** `codex/internal/route/engine.go`, `codex/internal/route/sessions.go`, `codex/internal/route/snapshot.go`, new `codex/internal/route/subagent_test.go`.

- [x] Write failing tests with a `subagentMeta(thread, parent, turn)` helper: a fresh subagent on an allowed source with `micro` advice takes the smallest active allowed pair even when its source request is a stronger allowed pair; a `high` advice takes the corresponding allowed plan route; a source outside `allowedModels` passes without a classifier call; no active pair passes; table mode passes; a routed subagent leaves `SnapshotFor("main")` stats, votes and route untouched and is absent from `Sessions()`; `latest()` is still the main thread; no `SubagentStart` or internal side-thread behavior changes.
- [x] Run `go test ./internal/route` and confirm the new tests fail (currently every subagent request is passthrough).
- [x] In `Decide`, branch on the classification: passthrough and table-mode subagent pass; otherwise admit `KindUserStep` and `KindSubagentStep`. Mark `th.subagent` in `begin`. On the first routed step of a subagent, make the effective plan's micro route the incumbent baseline in `decideFirst` (leaving `th.native` as the host's original), after the ordinary source gate; do not change the main-thread initialisation. Exclude `subagent` from `sessions()` and `latest()`.
- [x] Re-run `go test ./internal/route` — pass. Run the package's existing race tests if touched.
- [x] Commit: `git add codex/internal/route && git commit -m "feat(codex): route subagent threads under the allowed-model ladder"`

### Task 4: Build Claude's allowed-pair subagent ladder

**Interfaces (exported from `claude/lib/allowed-models.mjs`):**
- `allowedSubagentPairs(config, allowed = config?.allowedModels)` → `{alias, model, effort, capability}[]`, alias/model resolved from the config; preserves list order. Returns `[]` without a list.
- `chooseAllowedSubagentPair(pairs, advice)` → a pair or `null`. Map `micro/low/medium/high` to demand 0/1/2/3; take the lowest-capability pair at or above demand (first wins but original order wins ties); if none, reuse the first strongest pair. With no valid advice, use demand 0.
- `allowedSubagentEffort(config, model, current)` → `null` when the list/model has no allowed effort; otherwise `current` when it is an allowed effort, else the highest allowed effort for that model. Used when no per-agent choice is known.

**Files:** `claude/lib/allowed-models.mjs`, `claude/test/cogumi-allowed-models.test.mjs`.

- [x] Write pure tests: list order, gap fallback, missing advice baseline, all allowed pairs active vs an availability filter at the caller, capability limits, aliases/ids, and no-list behavior.
- [x] Run the new tests; watch them fail before the exports exist.
- [x] Implement the helpers without importing `config.mjs` (that module imports this one). Keep `ALLOWED_MODEL_EFFORTS` as the effort order.
- [x] Run `node --test test/cogumi-allowed-models.test.mjs` — pass; format the two files if needed.
- [x] Commit: `git add claude/lib/allowed-models.mjs claude/test/cogumi-allowed-models.test.mjs && git commit -m "feat(claude): add the allowed-pair subagent ladder"`

### Task 5: Use that ladder at `agent.spawn` and apply its effort at `turn.step`

**Interfaces:** `router.agentEfforts` is a `Map<agentId, effort>`. `decideSpawn` returns `{choice, model, effort, failed}` when a pair was selected. `spawnAgent` records `effort` after `next` returns an `agentId`. `stepAgent` sets that effort for the agent's every step; for an unknown/legacy routed agent it calls `allowedSubagentEffort` so no request can exceed the allowed ceiling. Without `allowedModels`, behavior is byte-for-byte the existing path.

**Files:** `claude/hooks/native-router.mjs`, `claude/test/hook-subagents.test.mjs`.

- [x] Write failing hook tests: with allowed list, a default Explore spawn goes to the allowed baseline, a general-purpose spawn with high classifier advice goes to the next allowed pair, a type mapped to an unlisted model never bypasses the list; a spawn with no allowed list keeps the existing model; a later subagent step carries the chosen effort even when the host input effort is higher/missing; an unknown agent's effort is clamped to an allowed effort; no active pair passes; the main loop state is unchanged.
- [x] Run the focused tests and confirm the new expectations fail for the right reasons.
- [x] At spawn, after the existing classifier/type eligibility step, filter `allowedSubagentPairs` by `availableModels` and choose a pair. Keep the existing pass reasons (fork/teammate/explicit/pinned/unknown/unlisted) untouched. In allowed-list mode the allowed ladder replaces legacy model-alias selection; fixed type aliases with no classifier fall back to the baseline. Save the chosen effort by `agentId` after `next`.
- [x] Add `agentEfforts` to the router state, clear it with the other per-agent state. In `stepAgent`, before `next`, use the saved effort; otherwise clamp via `allowedSubagentEffort`. Do not change a subagent's model between its steps.
- [x] Run focused hook-subagent tests, then the full Claude suite; run `npm run check` and `npm run typecheck`.
- [x] Commit: `git add claude/hooks/native-router.mjs claude/test/hook-subagents.test.mjs && git commit -m "feat(claude): apply allowed models and effort to subagents"`

### Task 6: Document the now-real behavior and close the desktop gap

**Files:** `docs/cogumi-auto.md`, `claude/README.md`, `claude/docs/configuration.md`, `codex/README.md`, `codex/docs/configuration.md`, `codex/docs/user-guide.md`, root `README.md`, requirements §6, plus any existing generated docs that quote the old limits.

- [x] Replace "Codex only displays subagents / Claude subagents are not allow-listed" statements with the concrete S8/R14/L14 behavior, including what passes through, the per-subagent baseline, effort application and desktop surfaces.
- [x] Document the Codex whole-home path for desktop and the stale manual-observation limit; do not promise what the live check did not show.
- [x] Update requirements status/§6 from implementation evidence: exact commands, counts, host versions, and any live desktop result. Keep unresolved limits explicit.
- [x] Commit: `git add README.md docs claude/README.md claude/docs codex/README.md codex/docs && git commit -m "docs: explain routed subagents and desktop support"`

### Task 7: Whole-branch verification, live/smoke attempts and review

- [x] Run the Codex full suite: `cd codex && go test -count=1 ./...`, `go test -count=1 -race ./...`, `go vet ./...`, the architecture test, and the formatter/linter available in `.cache`; run `make vuln` if available.
- [x] Run the Claude full suite: `cd claude && npm test`, `npm run check`, `npm run typecheck`; plugin validation at the supported Claude Code version if available (record the version instead of papering over a local old CLI).
- [x] Attempt a real Codex smoke test against an isolated home/session using the installed host version; if the desktop app can be pointed at the test home without disturbing the user, capture the provider/thread result. Record exact paths/version/outcome. Do not change the user's ~/.codex silently.
- [x] Dispatch a fresh reviewer on the whole diff against the requirements. Fix real findings, with a failing regression test first; re-run the affected suites and the full gate.
- [ ] Commit any review fixes and push. Final report gives the requirement summary, commit range, verification evidence and any remaining desktop/live limits.

## Execution notes

- The full-ladder review during execution found that selecting a demand route
  must build all four tiers first (lower tiers consume allowed pairs). Fixed
  in `5f7b27b` with pure tests; it matches Codex R1's "remaining pair" rule.
- The fresh reviewer's four Important findings were reproduced and fixed in
  `961ee9f` (Codex: `e.cfg` data race; lost baseline after a passed-through
  first turn) and `2abf65f` (Claude: effort rewrite ignored the
  subagentRouting/manual gate; a saved effort could exceed an edited list).
- The re-review noted that the race fix had moved the Table guard behind
  thread creation. `1491208` restores zero thread state for a subagent step
  in Table mode with a locked fast check before `e.thread` (plus the
  locked recheck in `begin`), and adds the regression assertion.
- Codex live smoke: isolated home, Codex CLI 0.146.0, local classifier, no
  daemon. The whole-home edge routed a real `codex exec` request (4 active
  allowed pairs, high → low), then upstream returned the account usage-limit
  429. No model reply or live subagent run followed. The isolated home and
  its temporary services were removed.
- Claude: full suite 4518 pass; `npm run check` and `npm run typecheck` pass.
  Desktop-bundled Claude Code 2.1.353 passed plugin validation and 50
  in-engine plugin tests. No live model conversation was run; the Homebrew
  CLI 2.1.267 is below the plugin's 2.1.332 minimum.
