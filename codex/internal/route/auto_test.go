package route

import (
	"slices"
	"strings"
	"testing"

	"github.com/alexei-led/codex-router/internal/catalog"
	"github.com/alexei-led/codex-router/internal/classifier"
	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/policy"
)

func autoRouteConfig() config.Config {
	c := config.Default()
	c.RoutingEngine = config.RoutingEngineAuto
	return c
}

func hideInCatalog(t *testing.T, h *harness, slug string) {
	t.Helper()
	cat := h.cat.Current()
	m, ok := cat.Models[slug]
	if !ok {
		t.Fatalf("model %q not in test catalog", slug)
	}
	m.Visibility = "hide"
	cat.Models[slug] = m
	h.cat.Set(cat)
}

func autoLunaHigh() config.Route {
	return config.Route{Model: "gpt-6-luna", Effort: config.EffortHigh}
}

func terraMedium() config.Route {
	return config.Route{Model: "gpt-6.1-terra", Effort: config.EffortMedium}
}

func removeEffortInCatalog(t *testing.T, h *harness, slug string, effort config.Effort) {
	t.Helper()
	cat := h.cat.Current()
	m, ok := cat.Models[slug]
	if !ok {
		t.Fatalf("model %q not in test catalog", slug)
	}
	m.ReasoningLevels = slices.DeleteFunc(m.ReasoningLevels, func(l catalog.ReasoningLevel) bool {
		return l.Effort == effort
	})
	cat.Models[slug] = m
	h.cat.Set(cat)
}

func TestAutoRoutesToActivePlan(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	hideInCatalog(t, h, "gpt-6.2-sol")
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1"))

	wantRoute(t, rw, ok, terraMedium())
}

func TestAutoSkipsDisallowedSource(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(medium, userMsg(secretPrompt)), meta("th", "t1"))

	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0", h.asker.Calls())
	}
}

func TestAutoWithoutCandidatesPasses(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.AllowedModels = []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 0},
	}
	h := newHarness(t, cfg)
	hideInCatalog(t, h, "gpt-6-luna")

	rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1"))

	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0", h.asker.Calls())
	}
}

func TestAutoPlanTracksCatalogChanges(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	if got := h.engine.Snapshot().Routes[config.TierMedium]; got != terraMedium() {
		t.Fatalf("medium route = %+v, want %+v", got, terraMedium())
	}
	hideInCatalog(t, h, "gpt-6.1-terra")

	if got := h.engine.Snapshot().Routes[config.TierMedium]; got != (config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh}) {
		t.Fatalf("medium route after hiding Terra = %+v, want Sol", got)
	}
}

func TestAutoLeavesRemovedIncumbent(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.Policy.UpgradeVotes = 5
	h := newHarness(t, cfg)
	h.asker.script(answer(tier(config.TierMedium, 0.99)), answer(tier(config.TierMedium, 0.99)))

	firstMeta := meta("th", "t1")
	_, _ = h.decide(req(terraMedium(), userMsg(secretPrompt)), firstMeta)
	if got := h.last().Route; got != terraMedium() {
		t.Fatalf("first route = %+v, want %+v", got, terraMedium())
	}
	h.reply(firstMeta, terraMedium().Model, 1_000, 0)
	hideInCatalog(t, h, "gpt-6.1-terra")

	rw, ok := h.decide(req(terraMedium(), userMsg("continue")), meta("th", "t2"))

	wantRoute(t, rw, ok, config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh})
}

func TestAutoPreviewUsesPlan(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	hideInCatalog(t, h, "gpt-6.2-sol")
	h.asker.script(answer(tier(config.TierHigh, 0.99)))
	if _, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1")); !ok {
		t.Fatal("request not routed")
	}

	s := h.engine.SnapshotFor("th")
	for _, cell := range s.RouteCells {
		if cell.Tier == config.TierHigh && cell.Activity == "" {
			if cell.Route != terraMedium() {
				t.Fatalf("high preview = %+v, want %+v", cell.Route, terraMedium())
			}
			return
		}
	}
	t.Fatal("high route cell not found")
}

func TestAutoLogsActivePlan(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))
	h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1"))

	var line string
	for l := range strings.SplitSeq(h.logs.String(), "\n") {
		if strings.Contains(l, `msg="route auto"`) {
			line = l
			break
		}
	}
	if line == "" {
		t.Fatalf("no route auto log line:\n%s", h.logs.String())
	}
	for _, want := range []string{
		"candidates=4",
		`routes="micro=gpt-6-luna/medium low=gpt-6-luna/high medium=gpt-6.1-terra/medium high=gpt-6.2-sol/high"`,
	} {
		if !strings.Contains(line, want) {
			t.Errorf("route auto log lacks %q: %s", want, line)
		}
	}
	if strings.Contains(line, secretPrompt) {
		t.Errorf("route auto log carries request text: %s", line)
	}
}

func TestAutoPinKeepsPinnedReason(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.apply(Command{Op: OpPin, Session: "th", Tier: config.TierHigh})

	rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1"))

	wantRoute(t, rw, ok, config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh})
	if d := h.last(); d.Reason != policy.ReasonPinned || d.Preferred != nil {
		t.Fatalf("pinned Auto decision = %+v, want reason pinned and no preferred route", d)
	}
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0 during a pinned Auto turn", h.asker.Calls())
	}
}

func TestAutoClassifierFailureUpwardFixKeepsReasonFit(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.Baseline = config.TierHigh
	h := newHarness(t, cfg)
	h.asker.script(fail(classifier.ErrTimeout))
	r := req(low, userMsg(secretPrompt))
	r.Bytes = 4 * 250_000

	rw, ok := h.decide(r, meta("th", "t1"))

	wantRoute(t, rw, ok, config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh})
	if d := h.last(); d.Reason != policy.ReasonFit || d.Preferred != nil {
		t.Fatalf("Auto classifier-failure decision = %+v, want reason fit and no preferred route", d)
	}
}

func TestAutoLeavesIncumbentWhoseEffortBecomesUnsupported(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.AllowedModels = []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0},
		{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 1},
		{Model: "gpt-6.1-terra", Effort: config.EffortMedium, Capability: 2},
		{Model: "gpt-6.1-terra", Effort: config.EffortHigh, Capability: 2.5},
		{Model: "gpt-6.2-sol", Effort: config.EffortHigh, Capability: 3},
	}
	h := newHarness(t, cfg)
	h.asker.script(answer(tier(config.TierMedium, 0.99)), answer(tier(config.TierMedium, 0.99)))

	first := meta("th", "t1")
	rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), first)
	wantRoute(t, rw, ok, terraMedium())

	removeEffortInCatalog(t, h, "gpt-6.1-terra", config.EffortMedium)
	rw, ok = h.decide(req(autoLunaHigh(), userMsg(secretPrompt), userMsg("continue")), first)

	wantRoute(t, rw, ok, config.Route{Model: "gpt-6.1-terra", Effort: config.EffortHigh})
}

func TestAutoBuiltInPreferenceStaysInsideAllowedPairs(t *testing.T) {
	for _, tc := range []struct {
		name   string
		mode   config.RoutingMode
		advice classifier.Advice
	}{
		{"quality medium", config.ModeQuality, tier(config.TierMedium, 0.99)},
		{"balanced code activity", "", withActivity(tier(config.TierMedium, 0.99), config.ActivityCode, 0.99)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := autoRouteConfig()
			cfg.Mode = tc.mode
			h := newHarness(t, cfg)
			h.asker.script(answer(tc.advice))

			snap := h.engine.Snapshot()
			if got := snap.Routes[config.TierMedium]; got != terraMedium() {
				t.Fatalf("home preview = %+v, want only the active allowed plan route %+v", got, terraMedium())
			}
			explained := false
			for _, cell := range snap.RouteCells {
				if cell.Preferred != nil && cell.Route == terraMedium() && *cell.Preferred != cell.Route {
					explained = true
				}
			}
			if !explained {
				t.Fatal("home preview hides the unavailable preferred route")
			}
			rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("th", "t1"))

			wantRoute(t, rw, ok, terraMedium())
			if d := h.last(); d.Reason != ReasonUnavailable || d.Preferred == nil {
				t.Fatalf("decision = %+v, want the unavailable preference recorded", d)
			}
			if got := h.engine.SnapshotFor("th").Routes[config.TierMedium]; got != terraMedium() {
				t.Fatalf("medium preview = %+v, want only the active allowed plan route %+v", got, terraMedium())
			}
		})
	}
}
