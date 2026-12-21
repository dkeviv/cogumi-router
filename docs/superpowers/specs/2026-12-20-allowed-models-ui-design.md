# Allowed models and effort ceilings — UI design

**Status:** Direction set by the user on 2026-12-20
**Requires:** [requirements](2026-12-20-cogumi-router-requirements.md)

## Intent

Let a user choose, without editing JSON:

- which models the router may use;
- for each allowed model, the **maximum effort** it may use — a hard
  ceiling, with every lower supported effort eligible;
- the **capability rating** of each eligible model/effort pair.

The successful path is the existing pane on each host:

- Claude Code's `/router` pane, which renders in the terminal and Claude
  Desktop (and VS Code);
- the Codex `codex-router tui` panel in the terminal.

A Codex session in the ChatGPT desktop app uses the same home configuration
as Codex CLI; there is no separate in-app Codex router panel to build. UI
changes are persisted in the normal router config so both clients read
them.

## Data model

`allowedModels` stays the one stored form: an ordered array of
`{model, effort, capability}` pairs, with the existing validation and
ordering rules.

For a model present in `allowedModels`:

- its **maximum effort** is the highest effort in the host's effort order
  that has an allowed pair for it;
- legal efforts are the supported efforts at or below that maximum, and
  the editor renders every one of them with its own capability rating;
- an allowed pair is a **rated** pair. A host never invents a rating for
  an effort that has no allowed pair. When the editor raises a ceiling, it
  adds the missing eligible effort rows, each with an editable rating;
- no effort above the maximum is a target. This includes routes that a
  built-in mode or activity preference chooses, not only the Auto ladder.

Removing a model removes all its rows. Changing the ceiling removes rows
above it (after confirmation) and adds missing rows below it. A model's
existing ratings stay with its efforts.

The editor starts from the existing `allowedModels` entries. Saving is the
same draft-and-save operation as the pane's Routes/Policy settings; an
invalid draft (for example non-monotonic capability, a split model block,
or a missing rating) is rejected with the validator's reason instead of
being written.

## Host behavior

- **Codex.** Auto currently accepts any supported effort of an allowed
  model in `auto.IsActivePair` (a built-in preference can use another
  effort). That becomes pair membership: an effort must have an allowed
  entry as well as be active and supported. This makes the maximum allowed
  effort a real ceiling. `auto.Build` already builds only from allowed
  pairs.
- **Claude Code.** `applyAllowedModels` already replaces a model's
  capability map with the allowed effort ratings; make that the enforced
  effort set for Auto targets too (test an unlisted effort cannot be
  selected). The existing `autoUse: never` mapping for models outside the
  list stays.
- **Codex persistence.** The panel sends the new list to the engine over
  the existing control connection. The engine validates a candidate
  config, atomically writes only the `allowedModels` field of the config
  file (keeping its other fields and mode), then swaps its live config.
  A failed validation or write leaves the engine and file unchanged.
  The config path is carried from the command that loaded the config to
  the engine, so the panel cannot write a different home's config.

## Surfaces and controls

Both panes get an **Allowed models** section on the existing Policy screen
(the implementation did not add a tab). It lists configured models in the
host's order and exposes:

- allow or remove a model;
- a max-effort Select over that model's supported efforts;
- a capability Select (0 through 3 in 0.5 steps) for each supported effort
  at or below the ceiling;
- Save and Discard, with the existing unsaved-change and conflict handling.

The Claude controls are Selects in the shared Routes/Policy draft, drawn
through the existing terminal and graphical renderers and saved by the
existing Save. In the Codex panel a click cycles a model's max effort
through its supported efforts and "not allowed"; a click on a rating
cycles it by 0.5. Each Codex change is one `allowed-models` command and
the snapshot reports its success or validation failure. No new service
or window is required.

## Not part of this change

- A separate UI inside the ChatGPT desktop app (there is no Codex router
  panel there); it reads the same router configuration.
- Editing model catalog metadata, prices, routes, or provider definitions.
- A new `allowedModels` JSON shape. Existing configs stay valid.
