package route

import (
	"encoding/json"
	"testing"

	"github.com/alexei-led/codex-router/internal/classifier"
	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/responses"
)

func historyRequest(t *testing.T, route config.Route, texts ...string) *responses.Request {
	t.Helper()
	items := make([]any, 0, len(texts))
	for _, text := range texts {
		items = append(items, map[string]any{
			"type": "message", "role": "user", "content": text,
		})
	}
	body, err := json.Marshal(map[string]any{
		"model":     route.Model,
		"reasoning": map[string]any{"effort": string(route.Effort)},
		"input":     items,
	})
	if err != nil {
		t.Fatal(err)
	}
	r, err := responses.Parse(body)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestReplacedHistoryResetsLearnedState(t *testing.T) {
	cfg := testConfig()
	cfg.Policy.UpgradeVotes = 3
	h := newHarness(t, cfg)
	if err := h.engine.Apply(Command{Op: OpPin, Session: "th", Tier: config.TierMedium}); err != nil {
		t.Fatal(err)
	}

	pinned := meta("th", "t1")
	h.decide(historyRequest(t, high, "one"), pinned)
	h.reply(pinned, medium.Model, 1_000, 0)
	h.asker.script(answer(tier(config.TierHigh, 0.99)), answer(tier(config.TierHigh, 0.99)))
	h.decide(historyRequest(t, high, "one", "two"), meta("th", "t2"))
	h.decide(historyRequest(t, high, "one", "two", "three"), meta("th", "t3"))

	th := h.engine.thread("th")
	if len(th.state.Votes) != 2 {
		t.Fatalf("votes before replacement = %+v, want two high votes", th.state.Votes)
	}
	if !th.measured {
		t.Fatal("thread was not measured before replacement")
	}
	st, _, _, _ := h.engine.begin(th, historyRequest(t, high, "changed", "two", "three"), meta("th", "t4"), projectRead{})
	if st == nil {
		t.Fatal("replaced-history request did not produce a step")
	}
	if len(th.state.Votes) != 0 {
		t.Fatalf("votes after replacement = %+v, want none", th.state.Votes)
	}
	if th.measured || th.lastTotal != 0 {
		t.Fatalf("measurement after replacement = measured %v total %d, want clear", th.measured, th.lastTotal)
	}
}

func TestReplacedHistoryKeepsANewPrefixAnchorWithoutAFinishedStep(t *testing.T) {
	h := newHarness(t, testConfig())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	first := meta("th", "t1")
	h.decide(historyRequest(t, high, "one"), first)

	th := h.engine.thread("th")
	if th.goalContext == (responses.Context{}) {
		t.Fatal("first decision did not record a goal prefix")
	}
	if th.approx == 0 {
		t.Fatal("first decision did not record an approximate input size")
	}

	// The replacement resets history, then the classifier fails, so this step
	// produces no decision record to seed the prefix and size anchors again.
	h.asker.script(fail(classifier.ErrUnreachable))
	replacement := historyRequest(t, high, "a new task", "two", "three")
	h.decide(replacement, meta("th", "t2"))

	if th.goalContext != replacement.Context() {
		t.Fatal("goalContext after replacement is not the new request's prefix")
	}
	if th.approx != 0 {
		t.Fatalf("approximate input size after replacement = %d, want 0", th.approx)
	}
	// The replacement prefix, not an empty anchor, is now the detection base.
	extended := historyRequest(t, high, "a new task", "two", "three", "four")
	if _, ok := extended.AddedTokens(th.goalContext); !ok {
		t.Fatal("an ordinary append after the reset is not recognised as a prefix extension")
	}
	changed := historyRequest(t, high, "other", "two", "three")
	if _, ok := changed.AddedTokens(th.goalContext); ok {
		t.Fatal("a changed same-size prefix matches the reset request's anchor")
	}
}

func TestReplacedHistoryDropsStaleCache(t *testing.T) {
	h := newHarness(t, testConfig())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	first := meta("th", "t1")
	h.decide(historyRequest(t, high, "one"), first)
	h.reply(first, high.Model, 100_000, 0)

	if err := h.engine.Apply(Command{Op: OpPin, Session: "th", Tier: config.TierMedium}); err != nil {
		t.Fatal(err)
	}
	second := meta("th", "t2")
	h.decide(historyRequest(t, high, "two"), second)
	h.reply(second, medium.Model, 100_000, 0)

	if got := h.engine.ledger.SwitchTax("th", high.Model, 100_000, h.clock.Now()); got != 100_000 {
		t.Fatalf("high model switch tax after replacement = %d, want the uncached 100k prefix", got)
	}
}
