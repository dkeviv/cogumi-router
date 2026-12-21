package tui

import (
	"slices"
	"strings"
	"testing"

	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/route"
)

func allowedFixture() route.Snapshot {
	all := []config.Effort{config.EffortLow, config.EffortMedium, config.EffortHigh, config.EffortXHigh}
	return route.Snapshot{
		ThreadID: "th",
		ModelOptions: []route.ModelOption{
			{Model: "gpt-6-luna", Efforts: all},
			{Model: "gpt-6.1-terra", Efforts: all},
			{Model: "gpt-6.2-sol", Efforts: all},
		},
		AllowedModels: []config.AllowedModel{
			{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0},
			{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 1},
			{Model: "gpt-6.1-terra", Effort: config.EffortMedium, Capability: 2},
			{Model: "gpt-6.2-sol", Effort: config.EffortHigh, Capability: 3},
		},
	}
}

func TestAllowedModelRowsShowCeilingAndEligibleRatings(t *testing.T) {
	rows := allowedModelRows(allowedFixture())
	if len(rows) != 3 {
		t.Fatalf("rows = %d, want 3", len(rows))
	}
	luna := rows[0]
	if luna.Max != config.EffortHigh {
		t.Fatalf("luna max = %q, want high", luna.Max)
	}
	if got := len(luna.Ratings); got != 3 {
		t.Fatalf("luna eligible ratings = %d, want low, medium and high", got)
	}
	if luna.Ratings[0].Rated || luna.Ratings[0].Effort != config.EffortLow {
		t.Fatalf("low rating = %+v, want an unrated low row", luna.Ratings[0])
	}
	if !luna.Ratings[1].Rated || luna.Ratings[1].Capability != 0 {
		t.Fatalf("medium rating = %+v, want rated 0", luna.Ratings[1])
	}
}

func TestCycleAllowedMaxAddsEveryEffortBelowTheNewCeiling(t *testing.T) {
	s := allowedFixture()
	got := cycleAllowedMax(s, "gpt-6-luna")
	var luna []config.AllowedModel
	for _, entry := range got {
		if entry.Model == "gpt-6-luna" {
			luna = append(luna, entry)
		}
	}
	want := []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortLow, Capability: 0},
		{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0},
		{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 1},
		{Model: "gpt-6-luna", Effort: config.EffortXHigh, Capability: 1},
	}
	if !slices.Equal(luna, want) {
		t.Fatalf("luna block = %+v, want %+v", luna, want)
	}
	if !validAllowedModels(got) {
		t.Fatalf("cycled list does not validate: %+v", got)
	}
}

func TestCycleAllowedMaxCanAllowAModelAndDisallowIt(t *testing.T) {
	s := allowedFixture()
	s.AllowedModels = slices.DeleteFunc(s.AllowedModels, func(m config.AllowedModel) bool { return m.Model == "gpt-6.1-terra" })
	got := cycleAllowedMax(s, "gpt-6.1-terra")
	if allowedMaxEffort(got, "gpt-6.1-terra") != config.EffortLow {
		t.Fatalf("new model max = %q, want low", allowedMaxEffort(got, "gpt-6.1-terra"))
	}
	for i := 0; i < 4; i++ {
		got = cycleAllowedMax(route.Snapshot{ModelOptions: s.ModelOptions, AllowedModels: got}, "gpt-6.1-terra")
	}
	if allowedMaxEffort(got, "gpt-6.1-terra") != "" {
		t.Fatal("max at xhigh should cycle back to not allowed")
	}
}

func TestCycleAllowedCapabilityStepsAndNeverCrossesTheCeiling(t *testing.T) {
	s := allowedFixture()
	got := cycleAllowedCapability(s, "gpt-6-luna", config.EffortLow)
	at := slices.IndexFunc(got, func(e config.AllowedModel) bool {
		return e.Model == "gpt-6-luna" && e.Effort == config.EffortLow
	})
	if at < 0 || got[at].Capability != 0 {
		t.Fatalf("low rating = %+v, want rated 0", got)
	}
	if !validAllowedModels(got) {
		t.Fatalf("rated list does not validate: %+v", got)
	}
	if same := cycleAllowedCapability(s, "gpt-6-luna", config.EffortXHigh); !slices.Equal(same, s.AllowedModels) {
		t.Fatal("above the ceiling rating was accepted")
	}
}

func TestAllowedModelsPolicyShowsCeilingAndRatings(t *testing.T) {
	got := renderPlain(allowedFixture(), TabPolicy, 120)
	if !strings.Contains(got, "gpt-6-luna  max high") {
		t.Fatalf("policy screen lacks the luna ceiling:\n%s", got)
	}
	if !strings.Contains(got, "low=—") {
		t.Fatalf("policy screen hides the unrated eligible effort:\n%s", got)
	}
	if !strings.Contains(got, "high=1") {
		t.Fatalf("policy screen hides the rated effort:\n%s", got)
	}
}

func TestAllowedModelsClickSendsTheReplacementList(t *testing.T) {
	s := allowedFixture()
	m, f := connected(t, s)
	m.tab = TabPolicy
	run(m, clickOn(t, m, action{kind: actAllowedMax, model: "gpt-6-luna"}))
	got := f.sentCmds()
	if len(got) != 1 || got[0].Op != route.OpAllowedModels {
		t.Fatalf("sent %+v, want one allowed-models command", got)
	}
	if allowedMaxEffort(got[0].AllowedModels, "gpt-6-luna") != config.EffortXHigh {
		t.Fatalf("new luna max = %q, want xhigh", allowedMaxEffort(got[0].AllowedModels, "gpt-6-luna"))
	}
}
