# Model routing for coding tasks

Research report | 17 December 2026 | Router 1.42.0 | Claude Code

In two 60-turn sessions, the tuned Router used Opus for both hard tasks. In both sessions, the solutions passed all the tests for those tasks. In each session, two other turns cost more than the hard turns together. Opus wrote a document. Sonnet then counted comments.

Compare the cost of a successful task, not only the price of the next request. Keep one main model for related work. Change effort when the same model can do the work. If an error can cause costly rework, compare a stronger model with more effort on the current model. Include the cost of a possible return.

This report gives a proposal for experiments. It does not change the [routing rules](../routing.md) or recommend a change to the default engine.

[Two costly turns](#two-costly-turns) · [Results](#results) · [Cache reuse](#cache-reuse) · [Proposed policy](#proposed-policy) · [Data and experiments](#data-and-experiments) · [Sources](#sources-and-method)

## Two costly turns

A turn starts with a user message. One turn can include many requests to a model. A route is a model and an effort level. Effort controls how much reasoning the model can use.

On turn 40, the user requested a description of the existing ledger in 60 lines or less. The description had to explain data storage, locks, and the time complexity of functions. The user prohibited code changes. On turn 41, the user requested a count and the locations of `TODO` and `FIXME` comments.

Both tuned configurations changed from Sonnet to Opus on turn 40. Both returned to Sonnet on turn 41. A cache write stores part of the prompt for later use.

![Cache writes cost $4.05 of $4.84 and $3.72 of $4.31 on turns 40 and 41. Each of the three single-model configurations cost at most $1.04 for the same turns.](turn-cost.svg)

| Stage 4 configuration | Turn 40 | Turn 41 | Total for both turns | Cache writes in total | Share of session cost for both turns |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tuned Router 1.41.0 | $3.31 | $1.54 | $4.84 | $4.05 | 29.8% |
| Tuned Router 1.42.0 | $2.99 | $1.33 | $4.31 | $3.72 | 27.5% |
| Fixed Opus `xhigh` | $0.89 | $0.14 | $1.04 | $0.15 | 4.8% |
| Fixed Sonnet `xhigh` | $0.71 | $0.07 | $0.78 | $0.12 | 7.1% |
| Sonnet with variable effort | $0.34 | $0.08 | $0.43 | $0.09 | 6.3% |

The [calculation](#sources-and-method) uses the original values before rounding. The totals include cache writes for new text and for earlier text. They do not show the extra cost of the model change alone.

The two hard turns together cost $3.91 in the first tuned session and $3.34 in the second. Neither session had a separate grade for the document. The data cannot show if Opus gave a better description.

This example gives a useful pair of questions for the classifier. Does the user want a new locking design? Or does the user want a description of the locks in the code? The technical terms can be the same, but the decisions are different. The data do not show which words caused the model change.

## Results

The experiments used a Go ledger project. The agent cannot see the hidden tests. The tests changed between stages. Compare results only within a stage.

Costs are estimates in US dollars at list prices. A price equivalent for a subscription is not a bill. Some totals exclude the classifier. The time includes the work that each agent did, which was different between sessions.

### Stages 1 and 2: limits of the tests

In Stage 1, nine of ten configurations passed all 17 tests after nine turns. In Stage 2, all eight completed sessions passed all 24 final tests after 40 turns. Two other sessions stopped early.

In Stage 2, fixed Sonnet cost $4.92. Sonnet with variable effort cost $22.48 and used approximately 958,000 output tokens instead of 200,000. A variable effort level does not guarantee a lower cost, even without a model change.

### Stage 3: ordinary coding tasks

Stage 3 used the same 40 user messages as Stage 2. The final set had 45 tests. The table gives selected results from 51 completed sessions. The Claude models in this report are Haiku 5.5, Sonnet 5.5, and Opus 5.5.

| Configuration | Cost | Tests passed | Minutes | Model changes |
| --- | ---: | ---: | ---: | ---: |
| Sonnet, default effort | $5.75 | 42/45 | 32.8 | 0 |
| Sonnet, variable effort | $9.36 | 44/45 | 49.5 | 0 |
| Sonnet `xhigh`, first trial | $14.02 | 44/45 | 87.5 | 0 |
| Sonnet `xhigh`, second trial | $14.12 | 45/45 | 91.5 | 0 |
| Sonnet `xhigh`, third trial | $14.38 | 44/45 | 106.9 | 0 |
| Sonnet and Opus, tuned | $15.87 | 44/45 | 30.2 | 8 |
| Three Claude models, balanced | $18.25 | 43/45 | 83.5 | 4 |
| Sonnet and Opus, original | $20.63 | 43/45 | 65.5 | 3 |
| Opus `xhigh` | $22.01 | 44/45 | 80.6 | 0 |

The first fixed Sonnet `xhigh` trial and the fixed Opus trial continued after a timeout on turn 31. The Sonnet trial with variable effort continued after an error on turn 39. The three fixed Sonnet trials differed by one test without a change of policy.

The tuned configuration used Sonnet for turns 1 to 21. The first change to Opus was on turn 22. The estimate for the eight changes was $7.64 of $15.87. The tuned solution passed the same number of tests as two of the three fixed Sonnet solutions.

### Stage 4: hard tasks in a long session

Each session had 60 turns. The grader examined the code after turns 15, 30, 45, and 55. A hard task passed only if all its tests passed. The hard tasks were concurrency on turn 15 and a change to improve performance on turn 55.

The scripted configuration used Opus only on turns 15 and 55. The experimenters knew the positions of the hard tasks in advance. This configuration is a reference, not a classifier.

| Configuration | Cost | Hard tasks passed | Minutes | Code review out of 5 |
| --- | ---: | ---: | ---: | ---: |
| Sonnet, variable effort | $6.77 | 1/2 | 25.2 | 3.63 |
| Sonnet `xhigh` | $10.96 | 1/2 | 51.9 | 2.75 |
| Three Claude models, balanced | $14.46 | 2/2 | 38.6 | 3.50 |
| Sonnet and Opus, scripted | $14.77 | 2/2 | 69.7 | 3.25 |
| Tuned Router 1.42.0 | $15.69 | 2/2 | 32.5 | 4.00 |
| Tuned Router 1.41.0 | $16.26 | 2/2 | 40.4 | 3.50 |
| Opus `xhigh` | $21.71 | 2/2 | 72.4 | 3.75 |
| GPT 6.1 Terra `xhigh` | $1.93 | 2/2 | 35.8 | 4.38 |

The fixed Sonnet solution failed the concurrency task. The solution with variable effort failed the performance task. Both used `xhigh` on the task that failed. The code review used two blind readings of the changes at turn 55, not two independent model families.

Opus gave the final reply on four turns in each tuned session. Router 1.41.0 changed the model six times and the effort 47 times. Router 1.42.0 changed the model eight times and the effort 43 times. On turn 45 of the second session, both models supplied replies.

The experimenters used the same prompts to tune and measure the policy. In both trials, `shadow` let Table select the route. Auto only recorded proposals. The minimum stay before a downgrade was two requests. The limit for a cold write on credit was $5.

The second trial also changed Claude Code from 2.1.347 to 2.1.351, the access method, and the permissions. These results do not isolate the effect of the Router version. The Terra result gives a reason to compare providers, not a reason to select a new default.

### Stage 5: pilot with separate tasks

The pilot used a fresh copy of the project for each trial. The table gives all 14 valid trials at `xhigh`. A pass required all hidden tests for the task. The costs and times are arithmetic means per trial, also for solutions that failed a test.

| Task | Sonnet passes | Opus passes | Mean cost, Sonnet / Opus | Mean seconds, Sonnet / Opus |
| --- | ---: | ---: | ---: | ---: |
| Concurrency (T1) | 0/2 | 3/3 | $0.66 / $0.58 | 334 / 261 |
| Streaming (T2) | 2/2 | 2/2 | $0.60 / $0.44 | 250 / 86 |
| Index (T4) | 2/2 | 2/3 | $0.54 / $0.55 | 231 / 118 |

The pilot used one earlier Opus trial once. The procedure omitted four trials because all possible results gave the same classification. Only concurrency met the rule for a hard task. The plan for the next comparison specifies two new variants of that one task family.

On concurrency, one separate Sonnet `max` trial passed in 1,751 seconds for $2.58. The first Opus `xhigh` trial passed in 123 seconds for $0.58. The pilot excluded `max` from the comparison. These trials do not support a rule that requires `max` before a model change.

A model with a higher price per token can cost less per task. But Opus also failed one index trial that Sonnet passed in both trials. The pilot did not compare routing policies in long sessions.

## Cache reuse

A prefix is the initial part of a prompt. A warm cache contains a prefix that the provider can use again. With a cold cache, the provider must process that part again.

### A return to the previous model

The table gives all seven returns in the tuned Stage 3 session. The first request on Opus was not a return. It cost $1.24 for the write and new input. The time interval starts at the last reply from the model in the second column.

| Turn | Return to | Requests on the other model | Seconds away | Cache reads as a share of the new prompt | Cost attributed to the change |
| ---: | --- | ---: | ---: | ---: | ---: |
| 24 | Sonnet | 10 | 324 | 13.6% | $0.68 |
| 25 | Opus | 1 | 9 | 94.9% | $0.08 |
| 28 | Sonnet | 12 | 316 | 11.2% | $0.85 |
| 30 | Opus | 4 | 15 | 93.1% | $0.14 |
| 33 | Sonnet | 15 | 249 | 9.4% | $1.03 |
| 35 | Opus | 13 | 138 | 8.2% | $2.37 |
| 37 | Sonnet | 9 | 176 | 7.7% | $1.27 |

On turn 35, only 138 seconds elapsed. But 13 requests on Sonnet separated the two Opus requests. The cache supplied only 8.2% of the new prompt. A time limit alone cannot explain cache reuse.

```mermaid
sequenceDiagram
    participant O as Opus
    participant R as Claude Code
    participant S as Sonnet
    Note over O,S: Stage 3, short absence
    R->>O: Turns 22 and 23
    R->>S: Turn 24, one request
    R->>O: Turn 25, after 9 seconds
    Note over O,R: Cache read share 94.9%
    Note over O,S: Same session, longer absence
    R->>O: Turns 30 to 32
    R->>S: Turns 33 and 34, 13 requests
    R->>O: Turn 35, after 138 seconds
    Note over O,R: Cache read share 8.2%
```

The provider searches a limited number of content blocks for an earlier prefix. Router uses six requests as an estimate for the search limit of the explicit Claude cache. The [configuration source](../../lib/config.mjs) gives separate observations from real sessions: 118 hits in 125 returns after at most six requests. After seven or more requests within an hour, the count was 9 in 84.

These counts are not a guarantee. The [cache experiment](../../experiments/cache-economics/README.md) compares reads with the previous prompt on that model. The Stage 3 table uses the new prompt as the denominator. A small read can be a common system prefix, not the full history.

### The size of the prompt

The table gives an example for two full writes at the same prompt size. It uses the [list prices](../../lib/prices.mjs) and the one-hour write multiplier of 2. The calculation excludes reads, output, and new text between requests.

| Prompt tokens | Write on Sonnet | Write on Opus | Two cold writes |
| ---: | ---: | ---: | ---: |
| 25,000 | $0.10 | $0.20 | $0.30 |
| 50,000 | $0.20 | $0.40 | $0.60 |
| 100,000 | $0.40 | $0.80 | $1.20 |
| 200,000 | $0.80 | $1.60 | $2.40 |
| 350,000 | $1.40 | $2.80 | $4.20 |
| 500,000 | $2.00 | $4.00 | $6.00 |

Use the size of the next prompt, not the turn number. A large tool result can increase the cost early in a session. Compaction replaces older messages with a summary. It can decrease the cost late in a session.

### Effort changes on one model

In the tuned Stage 3 session, the effort changed 13 times without a model change. The cache read share was 97% to 98% on each of those requests. An earlier proxy trial with Sonnet changed effort 20 times at the request level. Eight of those requests wrote almost all the history again.

The [Claude Code experiment](../../experiments/fork-effort-check/README.md) examined the requests that version 2.1.348 sent to a local API. With per-message effort on Claude 5.x, a tool result kept the effort of the first request of the turn. The [wire rules](../../lib/wire-effort.mjs) account for this limit. The proxy records do not establish that the API received the per-message header.

## Proposed policy

A checkpoint gives evidence of completed work. An episode is the work to the next checkpoint. An escalation is a change to a more capable route. A downgrade is a change to a less costly route.

### Select the first model

For the next comparison in balanced mode, use Sonnet `high` as the main route for ordinary coding. Compare it with a start on Haiku and a start on Opus. The experiments did not isolate the first model as a cause of cost or quality.

| First request or change of task | Route to examine |
| --- | --- |
| One lookup or an independent command | Haiku or Sonnet `low` |
| Small change with a known solution | Sonnet `medium` |
| Ordinary implementation and tests | Sonnet `high` |
| Many related changes with a clear plan | Sonnet `high` or `xhigh` |
| Defect with several possible causes | Sonnet `xhigh` or Opus `medium` |
| New design with a risk of data loss or a race condition | Opus `high` or `xhigh` from the first request |
| Continuation of an existing task | Current model, with the effort necessary for the next step |
| Status or final report | Current model at a lower effort if possible |

A request to read code can be the first part of a difficult change. Use the known goal to select the first route. If the goal is unknown, do not assume that a long task will follow.

### Compare the cost to the next checkpoint

First exclude routes that do not obey the [hard constraints](../auto-engine.md#hard-constraints) or user instructions. Keep the minimum capability necessary for the task. Compare the remaining routes on the same basis.

```mermaid
flowchart TD
  A["Goal, step and progress"] --> C["Routes that meet<br/>the requirements"]
  D["Prefix, age and<br/>requests away"] --> E["Cost to the checkpoint"]
  C --> E
  F["Expected work,<br/>return and rework"] --> E
  E --> G{"Can the current<br/>model do the task?"}
  G -->|No| H["Escalate"]
  G -->|Yes| I{"Net savings from<br/>a model change?"}
  I -->|Yes| J["Change model or return"]
  I -->|No or unknown| K["Keep the model<br/>and select effort"]
  classDef core fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef store fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef stay fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef up fill:#fef3c7,stroke:#d97706,color:#451a03
  classDef down fill:#e0f2fe,stroke:#0284c7,color:#082f49
  class A,C,E,G,I core
  class D,F store
  class K stay
  class H up
  class J down
```

The diagram assumes that a permitted route meets the requirement. If no route meets it, keep the existing [fallback rules](../auto-engine.md#target). A cost estimate must not cancel a required change.

| Part of the estimate | Quantity to calculate |
| --- | --- |
| Work | Expected cost of input, output, and tools to the checkpoint with normal prefix reuse |
| Entry | Extra cost of the initial cache miss relative to normal reuse |
| Return | Probability of return × probability of a miss on return × extra cost of that miss |
| Rework | Probability of an incorrect result × expected cost to correct it |
| Classifier | Cost of the decisions for the episode |

Add the five parts once. For a partial miss, count only the part of the old prefix that the provider must process again. If the estimate for work already includes the first write, do not add that write again. Keep elapsed time, subscription use, and cash cost separate.

For example, a change costs an extra $0.60. The expected cost of a return is $0.30. If each later request saves $0.05, 18 later requests repay the two costs. Four requests save only $0.20. A high probability that the next request is easy does not change this calculation.

### Decide when to return

| Condition | Proposed action |
| --- | --- |
| The context is small or neither route has a usable prefix | Compare eligible models again. |
| The current model can do the work with more effort | Compare that effort with a stronger model. Do not require `max` first. |
| A new error occurs after an attempted correction | Examine progress and the cause. Distinguish a code error from a service limit. |
| A short difficult step ends with a successful test | Compare an immediate return with a lower effort on the current model. |
| The old prefix is cold and little work remains | Keep the current model unless a change repays its cost. |
| Another difficult step is probable | Include the cost of the next escalation before a downgrade. |
| Compaction is near | Delay an optional change if the current route is sufficient. |
| Compaction ends or both caches expire | Calculate the costs again with the new prefix sizes. |

A previous write is not a reason to keep a model. Only the part of the prefix that the next request can use has value for the decision. A return to a previous model is an option, not an objective.

## Data and experiments

Router already separates the required capability, the target route, and the decision to change routes. The [Auto engine](../auto-engine.md) estimates the next request. The proposal changes the period of the estimate, not the authority of the classifier.

### Questions for the classifier

The [classifier contract](../../lib/classifier-contract.mjs) already asks about difficulty, the goal, the current phase, and continuation. For a trial, ask for one structured reply to the first three questions and the question about remaining work. Compare the other questions separately if their answers can change a decision.

| Question | Example answers | Decision |
| --- | --- | --- |
| What must the agent do with the information? | Describe existing behavior, apply a known solution, design a solution | Minimum capability |
| What evidence can show an error? | Direct test, indirect evidence, no known test | Need for independent review |
| Is the difficult part temporary? | One step, several steps, unknown | Probability of return |
| Which constraints interact? | One local rule, several components, concurrent changes | Effort or escalation |
| What is the effect of an error? | Local correction, data loss, unknown | Minimum capability and user controls |
| How much work remains to the next checkpoint? | One action, short sequence, long sequence, unknown | Time available to repay a change |
| What prevented progress? | Missing input, service limit, incorrect solution, unknown | Ask the user, use a fallback, or escalate |
| Can another agent do this part with less context? | Independent task, shared history necessary, unknown | Possible delegation |

Use observed tool results in preference to a prediction about progress. Keep prices, cache state, permissions, and the final decision in Router. An unknown answer is not evidence for a downgrade.

### Measurements

Record numeric values and categories, not prompts, source code, or tool output. Distinguish an unknown value from zero. Compare each prediction with the result at the next checkpoint.

| Unit | Data to retain or add |
| --- | --- |
| Request | Requested route, selected route, model that supplied the reply, effort sent, evidence for each value |
| Cache | Prompt size, reusable prefix per route, elapsed time, requests and content blocks away, reads, writes, compaction or changes to the prefix |
| Decision | Estimated cost for each action, confidence, reason, classifier time and cost, actual action |
| Episode | Predicted and actual requests to the checkpoint, return, new errors, corrections, tests passed, cost of retries and subagents |
| Session | Cost per accepted task, time, interruptions, subscription limits, missed escalations and unnecessary changes |

A request for an effort level does not prove that the provider used it. A final model for a turn does not identify all requests in that turn. Report missing classifier costs separately.

### Relation to Router 1.42.0

| Existing mechanism | Limit | Comparison to make |
| --- | --- | --- |
| [Switch costs](../../lib/cost.mjs) | The default value of `downgradeHorizonTurns` is 5. | Use the expected number of requests to the next checkpoint. |
| [Return rule](../backlog/return-rule-needs-real-traces.md) | The estimate uses a 40% chance of return and a 45% share of late returns. The default is `shadow`. | Measure both probabilities by task and route. |
| [Minimum stay](../../lib/config.mjs) | Eight requests before a downgrade exceed the estimate of six for cache reuse. | Compare a return after a successful short step with the normal delay. Keep other safeguards. |
| [Cache model](../../lib/cache-model.mjs) | The automatic cache estimate uses time and request counts. Explicit Claude caches use separate rules. | Compare content blocks and partial reads with request counts. |
| [Move decision](../../lib/auto-engine.mjs) | A decrease in demand can permit a costly downgrade if confidence is high. | Require a net cost reduction for an optional downgrade. |
| [Model evidence](../evidence.md#where-a-capability-comes-from) | The built-in capability table has no Sonnet rating. | Make sure that the comparison has ratings for the Sonnet routes. |

The engine mode `shadow` and the configuration field `policy.returnRule` are separate controls. The first records an Auto proposal while Table supplies the route. The second can record the effect of the return rule without a change to the decision.

### Order of experiments

1. Compare Sonnet `medium`, `high`, and `xhigh` with Opus `medium`, `high`, and `xhigh` on identical tasks.
2. Compare the first model on fresh sessions with the same first message and the same later tasks.
3. Measure returns after 1, 3, 6, 10, and 20 requests at different prompt sizes and time intervals.
4. Compare a return with a decrease in effort on the current model before and after compaction.
5. Give the classifier pairs of tasks with the same technical terms but different actions.
6. Compare Table, Auto, and the proposed policy with fixed models and one model with variable effort.
7. Compare a change of the main model with an independent subagent for a task that requires little history.

For the fifth experiment, compare a description of a lock with a new locking design. Compare a request to report a performance result with a request to improve it. Include the document from [turn 40](#two-costly-turns) and give the document a separate grade.

For the last experiment, keep the main history on Sonnet. Give a stronger subagent only the necessary code and task description. Include the cost of preparation and review. Router can select a model for an existing [subagent request](../architecture.md#subagents). This proposal does not give Router permission to create a subagent.

Use the same starting files, provider access, permissions, and client version for each pair. Use new tasks outside the set for policy selection. Change the order across trials. Give the number of attempts and the reason for each interruption.

The Stage 5 plan measures a return within two turns. Keep that measure of behavior separate from the cost comparison. A quick return can cost more than a lower effort on the current model.

[Replay](../evaluation.md#traces-and-replay) can compare decisions with a fixed history. It cannot predict the code, tool calls, or corrections from a different model. The [paired benchmark](../plans/paired-benchmark.md#cutover-rule) remains necessary before a change to the default engine.

Related open items cover [real return traces](../backlog/return-rule-needs-real-traces.md), [random assignment](../backlog/no-randomized-holdout.md), and the [comparison of engines](../backlog/paired-benchmark-not-run.md). The [default engine decision](../backlog/auto-is-not-the-default.md) remains open.

## Sources and method

The source report is `Coding agent routing benchmark.md`. The table gives paths in the separate `router-experiment` project. This repository does not contain the raw sessions. The cutoff is the Stage 5 pilot decision on 17 December 2026. This report excludes the Stage 5 trials with 60 turns.

| Evidence | Source in `router-experiment` |
| --- | --- |
| Stages 1 to 3 | `report4/out/data.json`, fields `runs[].id`, `status_note`, and `m` |
| Stage 3 changes | `results3/X-s1op-tuned.requests.jsonl` and the `moves` rows in the report |
| Stage 4 prompts and original trials | `stage4/scenario/turns.tsv` and `results4/runs4/S4-*.run.json` |
| Stage 4 second tuned trial | `results3/released-routers-20261217/S4-4-router-tuned-v1420.public.json` |
| Stage 4 reviews | `results4/blind-code-review-20261217/aggregate-scores.json`, group for turn 55 |
| Stage 5 rules and pilot | `stage5/ACCEPTANCE.md`, `stage5/results/pilot-xhigh/pilot.jsonl` and `verdict.md` |

For Stage 3, use successful main requests in order. Count the requests between two uses of the same model. Divide `cost.tokens.cache_read` by `cost.context_tokens` on the first request after the change. The amount in `cold_usd` includes the write and uncached input, not the cost difference from a stay.

For the chart, select rows with `t` equal to 40 or 41 in each Stage 4 file. Add `turns[].usd` for these rows. Add `turns[].cost.cache_write` separately. Divide the first sum by `m.total_usd` for the share of session cost.

For Stage 5, use the rows with `status` equal to `ok`. Group the rows by `task` and `role`. Count `step_pass` values of `true` and calculate the means of `usd_equiv` and `wall_sec`.

Most configurations had only one session. A comparison of these sessions cannot establish savings or a general difference in quality. The [evaluation guide](../evaluation.md) describes the other measurements in this repository.
