# cogumi-router

**Automatic model and reasoning-effort routing for Codex CLI and Claude Code, in one repository.**

codex-router and claude-router both ask the same question: how hard is this
turn, and which model should run it? cogumi-router brings the two adapters
together under one repository and one idea: **you allow the models and
rate them; each host's router chooses one for the work.**

The hosts have different extension points. Codex is routed by a Go proxy
that rewrites the request and syncs the footer; Claude Code is routed by a
Claude Code plugin that returns a model and effort from its events. They
are two adapters in this repository, not one binary. They share the
`allowedModels` contract below and its rules.

The same paths are used on desktop surfaces: the Claude Code plugin in
Claude Desktop and VS Code, and Codex in the ChatGPT desktop app through
`codex-router setup` for its Codex home.

| Host | Directory | Language | Based on |
| --- | --- | --- | --- |
| Codex CLI | [`codex/`](codex/) | Go | alexei-led/codex-router v0.14.1 + Auto routing |
| Claude Code | [`claude/`](claude/) | JavaScript (Node ≥22) | alexei-led/claude-router 2.0.0 |

Read [the shared Auto contract](docs/cogumi-auto.md) for the one part both
hosts define the same way, and each adapter's README for installation and
all its other settings. The baseline for both adapters is the
[requirements](docs/superpowers/specs/2026-12-20-cogumi-router-requirements.md).

## You allow the models; the router picks one

Both hosts accept an ordered list of the model/effort pairs you allow, each
with your capability rating for that pair:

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

- For Codex, the **lowest active allowed pair** is the micro route. Claude
  Auto keeps its native price-aware ranking: the cheapest qualified target
  can be a higher-capability pair, even at zero demand.
- Both hosts enforce the same shape and ordering rules: capability in half
  steps from 0 to 3, entries sorted, one contiguous block per model, no
  duplicate pair, and a host-valid effort vocabulary. Claude Auto also
  checks that a model accepts the effort; Codex checks the current catalog
  at decision time and treats unsupported pairs as inactive.
  `shared/auto-contract.json` holds the cases both hosts' tests run.
- A model outside your list is never a target, and a session whose selected
  model is outside the list is not routed.
- A model the current Codex catalog hides, cannot run at that effort, or
  Claude Code does not offer is not active. Codex rebuilds the ladder from
  the catalog on every decision.

For Claude Code the same list is written with Claude model ids or aliases
(for example `haiku` or `claude-haiku-5-5`); it seeds claude-router's Auto
capability ratings and excludes every other model. The engines differ in
detail — see [what differs](docs/cogumi-auto.md#what-differs-between-the-hosts).

## Codex CLI

Build and set up the Codex adapter from `codex/`:

```sh
cd codex
go build ./cmd/codex-router
```

Then follow the [Codex README](codex/README.md): install the binary, choose
a classifier, and run `codex-router` or `codex-router setup` for a whole
Codex home. `setup` writes `{"routingEngine":"auto"}` to a missing router
config, which turns on the Auto ladder from `allowedModels`.

```sh
codex-router setup --home ~/.codex-work
codex-router --config ~/.config/codex-router/config.json
```

The [Codex configuration reference](codex/docs/configuration.md#auto-routing)
has `routingEngine`, `allowedModels`, the ladder and the active filter. The
Codex implementation keeps codex-router's app-server footer sync, panel,
plugins, classifier and reliability fixes.

## Claude Code

Install the Claude Code plugin from this repository:

```sh
git clone https://github.com/dkeviv/cogumi-router
claude plugin marketplace add ./cogumi-router/claude
claude plugin install router@cogumi-router
claude --model claude-haiku-5-5
```

Then follow the [Claude README](claude/README.md): configure a classifier,
choose a routing mode, and use `/router` to control it. Claude Code chooses
the model; the plugin is not a proxy. Its Auto engine, modes, subagent
routing, panel and commands are claude-router's, with the shared
`allowedModels` contract added. The plugin needs Claude Code 2.1.332 or
newer (claude-router's own minimum).

## Repository

```
codex/                Codex adapter: Go codex-router + Auto
claude/               Claude Code adapter: claude-router 2.0.0 plugin
shared/auto-contract.json   allowedModels cases both hosts test
docs/cogumi-auto.md   the shared Auto contract
docs/superpowers/     requirements, design and plans
```

`codex/` and `claude/` each keep their upstream LICENSE, documentation and
tests. Top-level CI runs the Go tests in `codex/` and the Node tests in
`claude/`.

### Status and limits

- The Codex Auto work has Go unit, integration and race tests; it has not
  been live-tested in a Codex session. Live checks upstream covered Codex
  0.162.1 and 0.163.0.
- The Claude adapter is claude-router 2.0.0 plus the `allowedModels` bridge;
  its Node test suite runs here. Live testing needs a Claude Code at the
  plugin's minimum version.
- Automatic subagents are routed in Auto on both hosts under the same
  `allowedModels` and effort ceiling, with independent route state. Codex
  routes its `thread_spawn` subagent threads and still shows the
  `SubagentStart` line; Claude Code chooses an allowed model/effort at spawn
  and applies it to that agent's steps. Internal review, compaction and
  other side work passes through. The two hosts do not share runtime code.
- Like the upstream projects, routing changes models can lose prompt-cache
  reuse and do not guarantee lower usage or better answers.

## Attribution

cogumi-router is a fork of [alexei-led/codex-router](https://github.com/alexei-led/codex-router)
v0.14.1. Its Codex Auto routing is derived from
[alexei-led/claude-router](https://github.com/alexei-led/claude-router) 2.0.0,
which is also the basis of the Claude Code adapter in `claude/`. Both
projects are MIT-licensed; their licenses are kept in `codex/LICENSE` and
`claude/LICENSE`. See [MIT license](LICENSE).
