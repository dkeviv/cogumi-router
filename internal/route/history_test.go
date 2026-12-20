package route

import (
	"encoding/json"
	"testing"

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
