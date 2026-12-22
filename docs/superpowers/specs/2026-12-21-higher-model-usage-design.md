# Higher-model cost and token usage by model — design

**Status:** Draft for user approval
**Date:** 2026-12-21
**Applies to:** Claude Code `/router` pane and Codex `codex-router tui` Usage view

## Intent

In the Usage view, answer two questions without changing routing:

- What did the observed tokens cost, and what would they have cost if
  everything had run on one higher-cost model?
- Which models supplied those tokens?

The default comparison is the costliest priced model for the Usage scope's
observed token mix: the selected period on Claude, or the focused session
on Codex. The user can select another comparison model after opening the
comparison control. The existing estimate against no routing stays as it
is; this is a second, clearly labelled question.

This is an estimate from observed tokens and configured list prices, not an
invoice, a quota measurement, or a claim about answer quality.

## Terms and arithmetic

- **Est. cost incurred** is the existing routed cost for the comparison's
  scope: the observed input, cached-input and output tokens at the models
  that actually ran.
- **Cost with higher model** is what the same observed tokens would cost,
  all priced at one comparison model. It is not a prediction that a model
  would have used the same tokens or cache behaviour.
- **Candidate** means a model the selected period can price completely for
  the comparison's scope.
- **Default comparison** is the candidate whose higher-model cost is
  largest. Ties use the model id, ascending, so the result is stable.
  The automatic choice follows the scope's token mix and may change as
  usage accumulates.
- The difference is `higher-model cost - incurred cost`. The percentage is
  that difference divided by the higher-model cost, the same baseline used
  by the existing comparison. A positive result is "N% lower"; a negative
  result is "N% higher". With a zero higher-model cost, show the dollar
  difference and no percentage. Use the existing display rounding so the
  displayed figures add up.

## Scope and pricing

- **Claude Code.** Use only the dated, compared main-thread replies already
  counted by What-if. Do not include subagents or undated legacy totals.
  Reuse What-if's recorded per-model cost for the same tokens; it already
  accounts for cache rules, cache writes, time-of-day rates and effort.
  The actual side must be the same `routedUsd` that What-if shows, not the
  all-in headline that also contains subagents.
- **Codex.** Usage is the focused session only. This change does not add a
  period selector or dated history. Use the main-thread routed replies
  already counted in `RoutedUSD`; subagents and pass-through work stay
  outside this figure.
  Add per-model token totals for those replies and price the summed,
  normalized tokens for every completely priced configured model. Include
  priced models that this session did not run, because they are valid
  counterfactuals. Do not restrict the candidate set by `allowedModels`.
- **Price snapshot.** Claude uses the per-reply What-if costs recorded with
  the reply. Codex uses the engine's configured price map; editing prices
  needs a restart, which starts fresh usage stats. Do not reprice earlier
  replies against configuration introduced later. A model added later has
  no complete coverage for earlier replies and is not a candidate for
  them.
- **Token-table scope.** The per-model token table covers every observed
  main-thread routed reply in the Usage scope, including replies that
  could not be priced. The higher-model comparison covers only the fully
  priced, comparable replies used by the existing cost comparison. Label
  that difference; do not imply that unpriced replies are in the dollar
  saving. Token counts must add up to the observed main-thread totals for
  the scope, not to the comparison's reply count when coverage is partial.
- Keep the existing pricing-coverage rules. If the actual or candidate
  amount cannot be priced completely, do not show a partial dollar total
  or percentage. If there are no complete candidates, show no comparison.
  Token counts can still appear where they are observed. Older engines
  that send no new fields must keep their current Usage view.

## UI

In both adapters the Usage view gets one compact block above the detailed
breakdown, using the existing type and colour hierarchy. It shows:

- `Est. cost incurred` and the amount;
- `Cost with higher model` and the amount, with the model name;
- the dollar difference and percentage against that model;
- a short qualifier: same tokens, list-price estimate, main thread.

A comparison control offers **Auto — costliest** and the other eligible
models for the current scope. Auto is the initial state. An explicit choice
is a UI preference only: it is not written to router configuration and does
not change routing. It stays with the model id for the view's lifetime,
resets for a new session, and falls back to Auto when that model is not a
complete candidate for the selected period. The control uses the host's
existing accessible control pattern. In the Codex terminal panel, add a
visible Usage-only key/click action (not a new persistent setting). The
Claude terminal and graphical renderers must both expose the same choices;
the graphical surfaces may use a native selector while the terminal uses
the existing choice/button pattern.

The existing **BY Model** breakdown is the home for token usage by model.
Claude already has that grouping and the underlying input/cache-read/output
counts: show the three counts for each model, using input as total prompt
tokens and avoiding double counting cache reads or writes. Codex gets a
compact model table in its Usage view with the same counts plus replies.
Keep the table's main-thread scope visible. Do not invent per-model token
counts where a record never held them.

Do not add the comparison to the always-visible band or Now summary. It
belongs in Usage, where the figures are read, and should not compete with
the live route.

## Non-goals

- Changing route choice, allowed models, prices, classifier behaviour or
  auto-routing.
- Fetching provider prices, estimating plan credit or presenting dollars
  as an invoice.
- Comparing answer quality, predicting a different token count, or
  simulating a different future cache.
- Reworking the existing "vs no routing" comparison or its definition.
- Adding subagent token comparison. The existing subagent cost sections
  stay separate.

## Success checks

- Both adapters show the same two amounts, difference and percentage for the
  same usage scope; the default picks the costliest complete candidate.
- Selecting a candidate changes the comparison without changing any
  routing/config state; reverting to Auto restores costliest; an invalid
  selection falls back to Auto.
- Token counts by model add up to the observed main-thread input,
  cache-read and output tokens for the Usage scope (which can include
  unpriced replies) and do not double count.
- Missing prices, missing candidate coverage, an older payload, zero
  baseline, equal costs, ties, a cheaper selected candidate and mixed
  routed models all have explicit rendering tests. No percentage is shown
  with a zero higher-model cost.
- Existing "vs no routing", Codex protocol compatibility and empty/old
  Usage views keep their current behaviour. Update only intended visual
  fixtures, plus both user guides, evaluation notes and changelogs.
