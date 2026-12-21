package auto

import (
	"reflect"
	"testing"

	"github.com/alexei-led/codex-router/internal/catalog"
	"github.com/alexei-led/codex-router/internal/config"
)

const planCatalog = `{"models":[
	{"slug":"gpt-6-luna","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"medium"},{"effort":"high"},{"effort":"xhigh"}]},
	{"slug":"gpt-6.1-terra","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"medium"},{"effort":"high"},{"effort":"xhigh"}]},
	{"slug":"gpt-6.2-sol","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"medium"},{"effort":"high"},{"effort":"xhigh"}]}
]}`

func parsePlanCatalog(t *testing.T, body string) catalog.Catalog {
	t.Helper()
	c, err := catalog.Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func visiblePlanCatalog(t *testing.T) catalog.Catalog {
	t.Helper()
	return parsePlanCatalog(t, planCatalog)
}

func autoPlanConfig() config.Config {
	c := config.Default()
	c.RoutingEngine = config.RoutingEngineAuto
	return c
}

func TestPlanUsesSmallestActivePair(t *testing.T) {
	cfg := autoPlanConfig()
	got, ok := Effective(cfg, visiblePlanCatalog(t))
	if !ok {
		t.Fatal("no plan")
	}
	want := cfg.Routes
	if !reflect.DeepEqual(got.Routes, want) {
		t.Fatalf("routes = %+v, want %+v", got.Routes, want)
	}
	if got.Routes[config.TierMicro] != (config.Route{Model: "gpt-6-luna", Effort: config.EffortMedium}) {
		t.Fatalf("micro = %+v, want the smallest active pair", got.Routes[config.TierMicro])
	}
}

func TestPlanSkipsHiddenAndUnsupported(t *testing.T) {
	t.Run("hidden model", func(t *testing.T) {
		cat := visiblePlanCatalog(t)
		m := cat.Models["gpt-6.1-terra"]
		m.Visibility = "hide"
		cat.Models["gpt-6.1-terra"] = m
		got, ok := Effective(autoPlanConfig(), cat)
		if !ok {
			t.Fatal("no plan")
		}
		want := map[config.Tier]config.Route{
			config.TierMicro:  {Model: "gpt-6-luna", Effort: config.EffortMedium},
			config.TierLow:    {Model: "gpt-6-luna", Effort: config.EffortHigh},
			config.TierMedium: {Model: "gpt-6.2-sol", Effort: config.EffortHigh},
			config.TierHigh:   {Model: "gpt-6.2-sol", Effort: config.EffortHigh},
		}
		if !reflect.DeepEqual(got.Routes, want) {
			t.Fatalf("routes = %+v, want %+v", got.Routes, want)
		}
	})

	t.Run("unsupported effort", func(t *testing.T) {
		cat := visiblePlanCatalog(t)
		m := cat.Models["gpt-6-luna"]
		m.ReasoningLevels = m.ReasoningLevels[:2]
		cat.Models["gpt-6-luna"] = m
		got, ok := Effective(autoPlanConfig(), cat)
		if !ok {
			t.Fatal("no plan")
		}
		want := map[config.Tier]config.Route{
			config.TierMicro:  {Model: "gpt-6-luna", Effort: config.EffortMedium},
			config.TierLow:    {Model: "gpt-6.1-terra", Effort: config.EffortMedium},
			config.TierMedium: {Model: "gpt-6.2-sol", Effort: config.EffortHigh},
			config.TierHigh:   {Model: "gpt-6.2-sol", Effort: config.EffortHigh},
		}
		if !reflect.DeepEqual(got.Routes, want) {
			t.Fatalf("routes = %+v, want %+v", got.Routes, want)
		}
	})
}

func TestPlanTieOrderAndDuplicateTop(t *testing.T) {
	t.Run("tie uses array order", func(t *testing.T) {
		cfg := autoPlanConfig()
		cfg.AllowedModels = []config.AllowedModel{
			{Model: "gpt-6-luna", Effort: config.EffortLow, Capability: 1},
			{Model: "gpt-6.1-terra", Effort: config.EffortLow, Capability: 1},
		}
		got, ok := Effective(cfg, visiblePlanCatalog(t))
		if !ok {
			t.Fatal("no plan")
		}
		if got.Routes[config.TierMicro].Model != "gpt-6-luna" || got.Routes[config.TierLow].Model != "gpt-6.1-terra" {
			t.Fatalf("routes = %+v, want the array order for equal capabilities", got.Routes)
		}
	})

	t.Run("few candidates duplicate the strongest at the top", func(t *testing.T) {
		cfg := autoPlanConfig()
		cfg.AllowedModels = []config.AllowedModel{
			{Model: "gpt-6-luna", Effort: config.EffortLow, Capability: 0},
			{Model: "gpt-6.1-terra", Effort: config.EffortHigh, Capability: 1},
		}
		got, ok := Effective(cfg, visiblePlanCatalog(t))
		if !ok {
			t.Fatal("no plan")
		}
		if got.Routes[config.TierMedium].Model != "gpt-6.1-terra" || got.Routes[config.TierHigh].Model != "gpt-6.1-terra" {
			t.Fatalf("routes = %+v, want the strongest pair reused at medium/high", got.Routes)
		}
	})
}

func TestEffectiveStripsOnlyAutoTargets(t *testing.T) {
	cfg := autoPlanConfig()
	cfg.Activities = map[config.Activity]map[config.Tier]config.Route{
		config.ActivityCode: {config.TierLow: {Model: "gpt-6.2-sol", Effort: config.EffortHigh}},
	}
	upgradeVotes := 2
	cfg.Modes[config.ModeQuality] = config.ModeConfig{
		Policy: config.PolicyPatch{UpgradeVotes: &upgradeVotes},
		Routes: map[config.Tier]*config.Route{
			config.TierHigh: {Model: "gpt-6.2-sol", Effort: config.EffortXHigh},
		},
		Activities: map[config.Activity]map[config.Tier]*config.Route{
			config.ActivityCode: {config.TierHigh: {Model: "gpt-6.2-sol", Effort: config.EffortXHigh}},
		},
	}
	got, ok := Effective(cfg, visiblePlanCatalog(t))
	if !ok {
		t.Fatal("no plan")
	}
	if got.Activities == nil || len(got.Activities) != 0 {
		t.Fatalf("activities = %#v, want a non-nil empty map", got.Activities)
	}
	quality := got.Modes[config.ModeQuality]
	if quality.Routes != nil || quality.Activities != nil {
		t.Fatalf("mode targets survived: %+v", quality)
	}
	if quality.Policy.UpgradeVotes == nil || *quality.Policy.UpgradeVotes != upgradeVotes {
		t.Fatalf("mode policy patch was lost: %+v", quality.Policy)
	}
	if len(cfg.Activities) != 1 || cfg.Modes[config.ModeQuality].Routes == nil {
		t.Fatalf("Effective mutated the caller's config: %+v", cfg)
	}
}

func TestTableConfigUnchanged(t *testing.T) {
	cfg := config.Default()
	want := cfg
	got, ok := Effective(cfg, visiblePlanCatalog(t))
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("Effective(table) = %+v, %v; want the original config", got, ok)
	}
}

func TestAllowedModelsAreModelLevel(t *testing.T) {
	cfg := autoPlanConfig()
	cat := visiblePlanCatalog(t)
	if !IsAllowed(cfg, "gpt-6-luna") {
		t.Fatal("allowed model rejected")
	}
	if IsAllowed(cfg, "gpt-6.2-sol-high") {
		t.Fatal("unknown model allowed")
	}
	if !IsActiveAllowed(cfg, cat, "gpt-6-luna") {
		t.Fatal("active allowed model rejected")
	}
	m := cat.Models["gpt-6-luna"]
	m.Visibility = "hide"
	cat.Models["gpt-6-luna"] = m
	if IsActiveAllowed(cfg, cat, "gpt-6-luna") {
		t.Fatal("hidden model counted active")
	}
}

func TestIsActivePairChecksTheEffort(t *testing.T) {
	cfg := autoPlanConfig()
	cat := visiblePlanCatalog(t)
	if !IsActivePair(cfg, cat, config.Route{Model: "gpt-6-luna", Effort: config.EffortMedium}) {
		t.Fatal("allowed, visible, supported pair rejected")
	}
	if !IsActivePair(cfg, cat, config.Route{Model: "gpt-6.1-terra", Effort: config.EffortMedium}) {
		t.Fatal("rated allowed pair rejected")
	}
	if IsActivePair(cfg, cat, config.Route{Model: "gpt-6-luna", Effort: "max"}) {
		t.Fatal("unsupported effort accepted")
	}
	if IsActivePair(cfg, cat, config.Route{Model: "gpt-6.1-terra", Effort: config.EffortHigh}) {
		t.Fatal("unrated effort of an allowed model accepted")
	}
	cfg.AllowedModels = []config.AllowedModel{{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0}}
	if IsActivePair(cfg, cat, config.Route{Model: "gpt-6.1-terra", Effort: config.EffortMedium}) {
		t.Fatal("a model outside allowedModels accepted")
	}
}

func TestPlanLadderNeverFallsInCapability(t *testing.T) {
	cfg := autoPlanConfig()
	cfg.AllowedModels = []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortLow, Capability: 0},
		{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 1},
		{Model: "gpt-6.1-terra", Effort: config.EffortMedium, Capability: 1.5},
		{Model: "gpt-6.2-sol", Effort: config.EffortHigh, Capability: 2.5},
	}
	got, ok := Effective(cfg, visiblePlanCatalog(t))
	if !ok {
		t.Fatal("no plan")
	}
	sol := config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh}
	if got.Routes[config.TierMedium] != sol || got.Routes[config.TierHigh] != sol {
		t.Fatalf("routes = %+v, want medium and high to keep the strongest pair", got.Routes)
	}
	capability := map[config.Route]float64{}
	for _, m := range cfg.AllowedModels {
		capability[config.Route{Model: m.Model, Effort: m.Effort}] = m.Capability
	}
	prev := -1.0
	for _, tier := range config.Tiers {
		cap := capability[got.Routes[tier]]
		if cap < prev {
			t.Fatalf("tier %s has capability %v below the previous tier's %v: %+v", tier, cap, prev, got.Routes)
		}
		prev = cap
	}
}

func TestNoActiveCandidates(t *testing.T) {
	cat := visiblePlanCatalog(t)
	for slug, m := range cat.Models {
		m.Visibility = "hide"
		cat.Models[slug] = m
	}
	if _, ok := Effective(autoPlanConfig(), cat); ok {
		t.Fatal("planned without active candidates")
	}
}
