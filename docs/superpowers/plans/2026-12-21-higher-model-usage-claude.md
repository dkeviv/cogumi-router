# Higher-model usage comparison — Claude implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Claude's `/router` Usage view, show the estimated cost incurred, the estimated cost if the same tokens had run on one comparison model, the signed difference and percentage, and the input/cache-read/output tokens used by each model.

**Architecture:** Derive the comparison from the existing recorded What-if data (`summary.whatIf`) and actual routed cost (`summary.routedUsd`). Keep the choice in the Usage view state; do not change stored usage, routing configuration, or engine calls. Put pure selection/calculation in a small UI-model module and draw one compact block with the existing terminal and graphical renderers.

**Tech Stack:** Node.js ESM (Node ≥22), `node:test`, the existing UI-model/renderer split and golden fixtures.

**Spec:** [2026-12-21-higher-model-usage-design.md](../specs/2026-12-21-higher-model-usage-design.md)

## Global constraints

- Work in `claude/`. Zero runtime dependencies; `lib/` has no module state; renderers only draw what the UI model gives them.
- Do not use engine APIs newer than `MIN_CLAUDE_CODE`.
- The comparison is main-thread, dated, **compared** replies only. Its actual side is `summary.routedUsd`; never use `periodCost(...).totalUsd` (it includes subagents and legacy totals). No dollar total or percentage when What-if coverage is incomplete.
- Token counts cover `summary.observed`, including unpriced replies, and must not be presented as the dollar comparison's reply count.
- Existing "vs no routing" and existing What-if rows stay.
- Test first: add the failing test, run it and confirm the failure, implement the smallest change, rerun. Commit each task. Update only deliberately changed goldens with `UPDATE_GOLDEN=1`; inspect the diff and rerun unfiltered.
- Run from `claude/`: targeted `node --test`, then `npm test`, `npm run check`, `npm run typecheck`. Before integration run `npm run test:plugin` against the pinned Claude Code.
- Update the user guide, evaluation notes, changelog and relevant types with the behavior they describe rather than after the fact.

## Files and interfaces

- New `lib/ui/model/usage-higher.mjs` — **pure** selection/calculation, no imports from renderers.
  - `higherModelOf(summary, selected)` returns `null` unless there are compared replies, no `observed.uncomparedReplies`, and at least one candidate with `whatIf[id][0] === summary.replies`. Candidate records hold `{id, usd}`. It returns `{model, automatic, costliest, actualUsd, higherUsd, differenceUsd, candidates}`. Default is the largest `usd`, ties by `id` ascending; a valid explicit `selected` wins; a missing/uncovered selection falls back to default. `differenceUsd = actualUsd - higherUsd`. Candidates include `whatIf` rows with full coverage from recorded history, even if a model is no longer configured.
  - `higherViewOf(view, summary, actions, billing)` wraps that result in display strings (`costText`, `modelName`, `diffText`) and the choice control. Options contain auto and each candidate; picking auto writes `null`, picking a model writes its id. Its note says same tokens, list-price estimate, main thread.
- `lib/ui/model/usage.mjs` — add `higher` to `UsageModel`, built from `higherModelOf`, `modelName`, `costText`, `diffText`; expose the token-by-model detail on the model-grouped breakdown rows.
- `lib/ui/model/usage-breakdown.mjs` — `breakdownOf(..., 'model')` adds the actual token counts; do not change cost/diff arithmetic.
- `lib/view.mjs`, `hooks/native-router.mjs`, `types/index.d.ts` — view-only `usageBaseline` (null = auto), set by `actions.usageBaseline(idOrNull)`; invalid/stale values never mutate state in render and fall back to auto in the model.
- `lib/ui/terminal/usage.mjs`, `lib/ui/graphical/usage.mjs` — draw the compact comparison block near the top of Usage and its selector. Terminal uses `ui.Select` when present and its existing button/cycle placeholder otherwise; graphical uses `ui.select`/existing choice pattern. Add the visible `Change`/`Compare with` control; no new global setting.
- Tests: new `test/usage-higher.test.mjs`; extend `test/usage-view.test.mjs`, `test/ui-usage-graphical.test.mjs`, `test/ui-golden.test.mjs`, `test/hook-usage.test.mjs`, `test/ui-usage.test.ts` as appropriate; update `test/usage-fixtures.mjs` and only intended golden files.

### Task 1: Pure higher-model comparison

**Files:** `lib/ui/model/usage-higher.mjs` (new), `test/usage-higher.test.mjs` (new)

- [ ] Add a focused test table for `higherModelOf`: maximum candidate wins; a higher output price can change the ranking after the token mix is priced; equal costs pick the lexically smaller model id; an explicit covered model wins; a stale/unknown selection falls back to the costliest; missing `whatIf`, non-full coverage, zero replied rows, and `observed.uncomparedReplies` return null. Include actual zero, higher zero, a chosen model far cheaper than actual (the percentage must not switch to a multiplier), and mixed `yours` replies, checking the raw fields rather than formatting.
- [ ] Run `node --test test/usage-higher.test.mjs`; confirm the new import/test fails before the module exists.
- [ ] Implement the pure helper with exactly the return contract above. Use `Number.isFinite` guards for recorded USD; do not coerce missing values to zero. Do not change `lib/usage.mjs` or the record schema.
- [ ] Run the new test and the related `test/savings.test.mjs` and `test/usage.test.mjs`; make them pass. Commit: `feat(claude): calculate higher-model usage cost`.

### Task 2: View state, action and comparison UI

**Files:** `lib/view.mjs`, `hooks/native-router.mjs`, `types/index.d.ts`, `lib/ui/model/usage.mjs`, `lib/ui/model/usage-higher.mjs`, terminal/graphical Usage renderers, tests and goldens.

- [ ] Add failing model/action tests: `usageOf` exposes `higher` with the costliest default; an explicit valid `view.usageBaseline` selects that model; an invalid one exposes auto again; zero higher cost yields a dollar difference with no percentage; no full coverage yields no comparison block. Check `usageBaseline` is only view state and the action changes only that field.
- [ ] Add `usageBaseline: null` to `initialView`, its action beside `usageGroup`/`usageCompare`, and the shared type. Pass the view value through `usageOf` to `higherViewOf`. Do not write router.json, use the usage store, or add a classifier/engine call.
- [ ] Give the higher block this data for both renderers: the literal labels **Est. cost incurred** and **Cost with higher model**, the selected model name, the signed dollar/percentage difference and the existing saving tone, and the main-thread/same-tokens/list-price note. Format the percentage from `differenceUsd / higherUsd` in the new UI helper whenever `higherUsd > 0` (so a result past 100% still reads as a percentage, unlike `diffText`'s multiplier branch); omit it only when the base is zero. Put **Higher model** as its section label. When auto is active, identify the choice as **Auto — costliest**; when chosen, name the chosen model.
- [ ] Build the selector from the candidates. The options include Auto and every candidate; choosing sets model id or null. On terminal use `ui.Select` if the kit supplies it; otherwise one button advances to the next valid choice (wrap to auto). Make the control visible without requiring `What if` to be open, and keep `What if` unchanged.
- [ ] Add renderer assertions for terminal and graphical surfaces: labels, both amounts, model name, signed difference/percentage and choice are present; narrow layout still contains them; no `%` for a zero higher cost. Update intended Usage goldens only, inspect that only intended rows changed, and rerun the unfiltered golden suite. Run `npm test`, `npm run check`, `npm run typecheck`. Commit: `feat(claude): show higher-model usage comparison`.

### Task 3: Token usage by model

**Files:** `lib/ui/model/usage-breakdown.mjs`, `lib/ui/terminal/usage.mjs`, `lib/ui/graphical/usage.mjs`, Usage tests/goldens.

- [ ] Add failing tests for the model grouping: each model row exposes input (total prompt tokens), cache-read and output tokens from the existing observed cells; expanded and graphical output shows all three; rows still add up to `summary.observed`'s totals; unpriced/uncompared replies remain in the token counts while the dollar comparison stays unavailable. A missing historical token field is shown as unavailable, not zero.
- [ ] Add `tokens` (the three numeric counts and a formatted text form) to model-grouped rows only; keep the grouping's existing `input` meaning and do not add cache reads to input a second time. Draw them in the model row's expanded note and in the graphical row where the layout has room. Do not alter routing or usage records.
- [ ] Update intended Usage goldens, run the focused usage-view/graphical/golden suites, then `npm test`, `npm run check`, `npm run typecheck`. Commit: `feat(claude): expose tokens by model`.

### Task 4: Documentation and integration checks

**Files:** `claude/docs/user-guide.md`, `claude/docs/evaluation.md`, `claude/CHANGELOG.md`, plus implementation-specific docs.

- [ ] Document the new block where users read Usage: what the two amounts mean, default costliest, how to change the comparison, main-thread scope, and that the percentage is list-price arithmetic rather than measured savings. Add a short evaluation caveat: same observed tokens, not alternative token/cache use or quality. Add a changelog bullet in the user's words.
- [ ] Run the complete Node suite, check, typecheck, and the pinned plugin tests (`npm run test:plugin`). Re-run golden tests unfiltered. Review the diff for no routing/config/schema changes. Commit: `docs(claude): explain the higher-model comparison`.

## Review Focus

- A period containing both compared and uncompared replies or mixed `yours` models must not mix the higher comparison's scope with the headline total.
- An auto choice must follow the period's token mix; a stale explicit choice must fall back rather than paint an empty/unpriced amount.
- All displayed amounts must use the shared cents/format helpers so the printed rows add up; zero and sub-cent amounts must not show a bogus percentage.
- Terminal, graphical, `/clear` and new-session behavior must agree on when the choice resets.
- No UI/model change may write state while rendering, change routing, or read a newer engine API than the supported Claude Code floor.
