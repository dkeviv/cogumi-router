# codex-router

> Part of [cogumi-router](../README.md), the two-host project for Codex and Claude Code. This directory is the Codex adapter (Go); the shared Auto contract is in [docs/cogumi-auto.md](../docs/cogumi-auto.md).

[![CI](https://github.com/alexei-led/codex-router/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alexei-led/codex-router/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/alexei-led/codex-router?sort=semver&display_name=tag)](https://github.com/alexei-led/codex-router/releases)
[![Go Reference](https://pkg.go.dev/badge/github.com/alexei-led/codex-router.svg)](https://pkg.go.dev/github.com/alexei-led/codex-router)
[![Go version](https://img.shields.io/github/go-mod/go-version/alexei-led/codex-router)](go.mod)
[![License: MIT](https://img.shields.io/github/license/alexei-led/codex-router)](LICENSE)

**Automatic model and reasoning effort selection for Codex CLI.**

A Codex session can start with a small edit and end with a stubborn bug. Keeping the strongest model on for everything uses more of your plan. Switching by hand means watching the model picker while you work.

codex-router picks a route for each turn. It uses lighter models for simple work and moves up when the work needs it. Codex's own footer shows the choice.

![Codex beside the router panel. Two failed checks with an edit between them trigger a move to high effort. The image is labeled sample data.](docs/images/codex-router-split.svg)

The panel is optional. This illustration uses sample data, including its savings figures.

## What you get

- **Less model picking.** A classifier scores the prompt, a bounded task-goal anchor and recent dialogue. The router uses that score, cache state and tool results to decide whether to switch.
- **A reason for each choice.** The panel shows the route and why it changed. One panel covers multiple sessions and Codex homes.
- **Cost or quality, your call.** A [routing mode](docs/user-guide.md#choose-a-routing-mode), `cost`, `balanced` or `quality`, chooses cheaper or stronger model/effort pairs. The default ladder uses Luna, Terra and Sol. Set it per profile, per repository or per session.
- **Your own allowed models.** [Auto routing](docs/user-guide.md#let-the-router-choose-from-allowed-models) builds the tier ladder from an ordered list of model/effort pairs you allow, skipping models the current catalog hides or cannot run at the declared effort. Start on the smallest active model; the router stays inside your list.
- **Manual control.** Use `/model` to keep your own choice. Pin the next turn or pause routing from the panel.
- **A way back.** Routing errors forward the request unchanged. Launcher startup errors fall back to plain Codex. The wrapper does not edit your Codex config.

## How it works

A classifier is a small model that rates the work. It does not answer your coding request. Hosted options include Jev, from [Typesafe](https://typesafe.ai), and Cloudflare's Clef. [Ollama](https://ollama.com) runs the classifier locally.

```mermaid
flowchart LR
  codex["Codex CLI"] --> router["codex-router on your machine"]
  router <-->|"clipped prompt and dialogue"| classifier["Hosted or local classifier"]
  router -->|"model and effort"| openai["OpenAI ChatGPT backend"]
  router -.->|"route in footer"| codex
```

The router starts a private Codex app-server and a local proxy. It changes the model and effort in supported requests. In Auto, automatic `thread_spawn` subagents use the same allowed-model ladder as the main thread; review, compaction and other side work pass through unchanged. [Architecture details](docs/architecture.md).

## Try it

You need macOS or Linux, Codex CLI on `PATH`, and a ChatGPT sign-in. API-key sign-in is not supported.

**Recommended:** install the latest stable release with Homebrew (macOS or Linux):

```sh
brew install alexei-led/tap/codex-router
```

See [Install](docs/user-guide.md#install) for Homebrew trust setup and [Update or uninstall](docs/user-guide.md#update-or-uninstall) for upgrades. The formula follows stable releases; no version pin is needed.

Or download the latest binary directly on an Apple silicon Mac:

```sh
curl -fsSL -o codex-router \
  https://github.com/alexei-led/codex-router/releases/latest/download/codex-router-darwin-arm64
sudo install -m 0755 codex-router /usr/local/bin/codex-router
codex-router version
```

[Linux, Intel Mac and Go installation](docs/user-guide.md#install).

Choose where classification runs **before you start**. Your coding requests still go to OpenAI in both cases. Codex credentials are never sent to the classifier.

**Hosted classifier:** Jev is the default. Get a Typesafe API key, then run:

```sh
export TYPESAFE_API_KEY=your-key
cd your-repo
codex-router
```

Jev receives the clipped prompt, recent dialogue and a bounded active-goal anchor. The anchor is held in memory, not saved in router state. If the key is missing, automatic classification is off. Pins and the context guard still work.

**Local classifier:** install and start Ollama, then run:

```sh
ollama pull qwen3.5:9b
mkdir -p ~/.config/codex-router
# Use a separate file so this example does not replace an existing config.
printf '%s\n' '{"classifier":"ollama"}' > ~/.config/codex-router/ollama.json
cd your-repo
codex-router --config ~/.config/codex-router/ollama.json
```

The default Ollama endpoint keeps classifier text on your machine. See [classifier setup and privacy](docs/user-guide.md#choose-a-classifier) for other options.

Run `codex-router tui` in a second terminal to see decisions and controls. Arguments pass through, for example `codex-router resume --last`.

## Limits

Early software. Live checks covered Codex 0.162.1 and 0.163.0 on macOS, including model and effort changes in the bottom status line. Linux service files have unit tests, but no recorded live run. Footer sync uses experimental Codex interfaces, so updates can break it.

Switching models can lose prompt-cache reuse. The policy accounts for this, but routing does not guarantee lower usage or better answers. The panel's dollar figures are list-price estimates, not ChatGPT plan billing.

Auto routing keeps codex-router's classifier and policy and builds its ladder only from the models you allow; it is not the complete claude-router demand engine. Automatic `thread_spawn` subagents are routed under the same allowed list and effort ceiling, with their own thread state; internal review, compaction and side threads pass through unchanged.

The local proxy carries your ChatGPT credentials. If its process is killed, close the affected Codex session before restarting. Close a home's sessions before undoing setup. [Recovery and security limits](docs/user-guide.md#if-the-router-is-killed).

## Documentation

- [User guide](docs/user-guide.md): install, choose a classifier, use the panel, update and troubleshoot.
- [Configuration](docs/configuration.md): fields, defaults and what the classifier receives.
- [Architecture](docs/architecture.md): request flow, routing policy and security boundaries.
- [Evaluation](docs/evaluation.md): small benchmark results and their limits.
- [Contributing](CONTRIBUTING.md): build, tests and release process.

## Related projects

[pi-model-router](https://github.com/alexei-led/pi-model-router) routes models in the Pi coding agent. [claude-router](https://github.com/alexei-led/claude-router) routes Claude Code sessions and was built with Claude Mods. They started the same experiment: let the task influence the model choice. Each has its own integration and limits.

[MIT license](LICENSE).

cogumi-router is a fork of [codex-router](https://github.com/alexei-led/codex-router) v0.14.1. Auto routing is derived from [claude-router](https://github.com/alexei-led/claude-router) 2.0.0. Both projects are MIT-licensed.
