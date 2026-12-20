# cogumi-router two-host implementation plan

**Goal:** One repository serves both Codex and Claude Code from the
existing codex-router and claude-router codebases; both accept the same
`allowedModels` Auto contract; Codex uses its capability ladder while
Claude keeps its native price-aware Auto selection over the allowed pairs.

**Design:** `docs/superpowers/specs/2026-12-20-cogumi-two-hosts-design.md`

**Tech stack:** Go 1.27.5 (Codex), Node ≥22 (Claude Code plugin, no runtime
dependencies).

## Global constraints

- Do not change Codex table-mode behaviour. Its Auto ladder stays the
  reference for `docs/cogumi-auto.md`.
- Do not change claude-router's behaviour when `allowedModels` is absent.
- Run Go tests from `codex/` with the workspace caches:
  `GOPATH=$PWD/../.cache/go-path GOMODCACHE=$PWD/../.cache/go-mod GOCACHE=$PWD/../.cache/go-build GOTOOLCHAIN=auto go test ./...`
- Run Claude tests from `claude/`: `node --test --test-timeout=8000 test/*.test.mjs ...`.
- TDD for every production change.
- Keep both upstream LICENSE files and attribution.

---

### Task 1: Monorepo restructure (done in this session)

- Move the Go module to `codex/`; import path `github.com/alexei-led/codex-router` unchanged.
- Copy claude-router 2.0.0 to `claude/` (no `.git`, no `.github`).
- Root `.gitignore` un-ignores the plugin's tracked `.claude/` files.
- Root CI: Go jobs run in `codex/` (set working-directory and go-version-file),
  add a Claude Node job in `claude/`.
- Verify `(cd codex && go test ./...)` and a Claude test both pass.

### Task 2: Shared contract fixture and Go conformance test

**Files:** `shared/auto-contract.json`, `codex/internal/config/contract_test.go`

- Fixture: `{"version":1,"allowedModelsCases":[{"name","allowedModels","valid","error"}]}`.
  Cases: default ladder accepted; empty list invalid in auto; duplicate pair;
  lower capability after a higher one; same model in two blocks; capability
  out of range; capability off the half-step grid; unknown effort; missing
  model; extra key; non-object item; non-array.
- Go test walks the cases, builds `config.Default()` with
  `RoutingEngine = "auto"` + `AllowedModels`, calls Validate, compares
  `valid`. It should fail first because the fixture does not exist.
- Run `go test ./internal/config -run Contract`.

### Task 3: Claude allowedModels module (validation + mapping)

**Files:** `claude/lib/allowed-models.mjs`, `claude/test/cogumi-allowed-models.test.mjs`

Exports:
- `validateAllowedModels(list)` — the shared shape rules, throwing on the
  first failure with an `allowedModels[i].field` path.
- `applyAllowedModels(config, list)` — validate; resolve model by id or
  alias; require the model accepts the effort; replace each allowed
  model's `capability` map with the allowed pairs; set `autoUse: {cost:
  'never', balanced: 'never', quality: 'never'}` on models not listed;
  return config. Throws for an unknown model.
- `allowedModelsSource(config, model)` — whether a model id/alias is in
  the allowed list.

Tests: valid mapping; autoUse for excluded models; effort support error;
unknown model error; alias/id both accepted; invalid capability, order,
duplicate and block rules; absent allowedModels leaves config untouched.

### Task 4: Wire allowedModels into claude-router config loading

**Files:** `claude/lib/config.mjs`, `claude/test/cogumi-allowed-models.test.mjs`

- `allowedModels: []` in `DEFAULTS` so `checkShape` accepts the key, and
  `checkShape` rejects non-array/malformed entries early.
- `loadConfig`: after merge, when `allowedModels` is non-empty, call
  `applyAllowedModels` before `validateConfig`.
- Only Auto uses it for selection. In table/shadow it is validated only.
- Add a test: `loadConfig({userFile:{routingEngine:'auto', allowedModels:[...]}})` yields
  the capability map and autoUse; invalid list throws.
- Run existing Claude test suite to catch regressions from adding the
  DEFAULTS key (e.g. config snapshot tests).

### Task 5: Claude source gate

**Files:** `claude/lib/route.mjs` (autoModelAllowed), `claude/hooks/native-router.mjs` (startMode),
`claude/test/cogumi-allowed-models.test.mjs`

- When `allowedModels` is set, `autoModelAllowed` returns false for a model
  outside the list (all modes).
- `startMode`'s auto `listed` check excludes models outside the list, so a
  session on a non-allowed model starts manual.
- Test the pure gate, and add a harness-level test if the existing harness
  makes it cheap; otherwise a direct `startMode`-equivalent helper test.

### Task 6: Shared docs and README

**Files:** `README.md` (root), `docs/cogumi-auto.md`, small pointers from
`codex/README.md` and `claude/README.md`.

- Root README: what cogumi is, the layout, the shared Auto block, how to
  use each host, attribution.
- docs/cogumi-auto.md: the shared contract, active filtering, source
  eligibility, mapping to each host, what is not shared.
- Keep claims accurate: Claude keeps claude-router's demand engine; the
  Codex ladder is the reference algorithm.

### Task 7: CI, verification, commit, push

- Root `.github/workflows/ci.yml`: codex Go jobs with working-directory
  `codex` and `go-version-file: codex/go.mod`; a claude job running its test
  command on Node 22; a shared-contract check if cheap.
- Run full Go suite, `-race`, `go vet`, and the full Claude Node suite.
- Commit and merge to `main`, push to `dknviv/cogumi-router`.
