package route

import (
	"strings"
	"testing"

	"github.com/alexei-led/codex-router/internal/config"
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
