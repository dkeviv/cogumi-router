package route

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/responses"
)

func subagentMeta(thread, parent, turn string) responses.Meta {
	m := meta(thread, turn)
	m.ThreadSource = "subagent"
	m.Subagent = "collab_spawn"
	m.SubagentKind = "thread_spawn"
	m.ParentThreadID = parent
	return m
}

func TestSubagentStartsAtSmallestAllowedPair(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierMicro, 0.99)))

	rw, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))

	wantRoute(t, rw, ok, low)
}

func TestSubagentUsesAllowedPlanNotUnlistedPreference(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.Mode = config.ModeQuality
	h := newHarness(t, cfg)
	h.asker.script(answer(tier(config.TierMedium, 0.99)))

	rw, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))

	wantRoute(t, rw, ok, terraMedium())
}

func TestSubagentEscalatesOnItsOwnClassifierAdvice(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(autoLunaHigh(), userMsg("Review this independent subagent task")), subagentMeta("child", "parent", "s1"))

	wantRoute(t, rw, ok, high)
}

func TestSubagentSourceMustBeAllowed(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.AllowedModels = []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0},
	}
	h := newHarness(t, cfg)
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))

	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0 for an unlisted source", h.asker.Calls())
	}
}

func TestSubagentBaselineSurvivesAPassedThroughFirstTurn(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.apply(Command{Op: OpPause})
	h.asker.script(answer(tier(config.TierMicro, 0.99)))

	rw, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))
	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d during a home pause, want 0", h.asker.Calls())
	}

	h.apply(Command{Op: OpResume})
	rw, ok = h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s2"))
	wantRoute(t, rw, ok, low)
	if th := h.engine.lookup("child"); th == nil || th.native != high {
		t.Fatalf("subagent native = %+v, want the original request %+v", th, high)
	}
}

func TestSubagentWithoutActiveAllowedPairPasses(t *testing.T) {
	cfg := autoRouteConfig()
	cfg.AllowedModels = []config.AllowedModel{
		{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 0},
	}
	h := newHarness(t, cfg)
	hideInCatalog(t, h, "gpt-6-luna")
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))

	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0 without an active allowed pair", h.asker.Calls())
	}
	if th := h.engine.lookup("child"); th == nil || th.native != autoLunaHigh() {
		t.Fatalf("subagent native baseline = %+v, want the untouched request %+v", th, autoLunaHigh())
	}
}

func TestSubagentStepIsNotRoutedInTableMode(t *testing.T) {
	h := newHarness(t, config.Default())
	h.asker.script(answer(tier(config.TierHigh, 0.99)))

	rw, ok := h.decide(req(low, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1"))

	wantUnchanged(t, rw, ok)
	if h.asker.Calls() != 0 {
		t.Fatalf("classifier calls = %d, want 0 in table mode", h.asker.Calls())
	}
	if th := h.engine.lookup("child"); th != nil {
		t.Fatalf("table-mode subagent created thread state: %+v", th)
	}
}

func TestSubagentDecisionDoesNotRaceAllowedModelsUpdate(t *testing.T) {
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.SaveAllowedModels = func([]config.AllowedModel) error { return nil }
	})
	h.engine.log = slog.New(slog.NewTextHandler(io.Discard, nil))

	var wg sync.WaitGroup
	start := make(chan struct{})
	wg.Add(2)
	go func() {
		defer wg.Done()
		<-start
		for range 200 {
			if err := h.engine.Apply(Command{Op: OpAllowedModels, AllowedModels: autoRouteConfig().AllowedModels}); err != nil {
				t.Errorf("Apply(OpAllowedModels): %v", err)
			}
		}
	}()
	go func() {
		defer wg.Done()
		<-start
		for range 200 {
			_, _ = h.engine.Decide(context.Background(), req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "t1"))
		}
	}()
	close(start)
	wg.Wait()
}

func TestSubagentRouteLeavesMainStateAndSessionsAlone(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	mainAdvice := tier(config.TierHigh, 0.99)
	mainAdvice.Latency = 10 * time.Millisecond
	subagentAdvice := tier(config.TierMicro, 0.99)
	subagentAdvice.Latency = 20 * time.Millisecond
	h.asker.script(answer(mainAdvice), answer(subagentAdvice))
	if _, ok := h.decide(req(autoLunaHigh(), userMsg(secretPrompt)), meta("main", "m1")); !ok {
		t.Fatal("main request was not routed")
	}
	before := h.engine.SnapshotFor("main")
	beforeSessions := h.engine.Sessions()
	if len(beforeSessions) != 1 || beforeSessions[0].ThreadID != "main" {
		t.Fatalf("sessions before subagent = %+v, want only main", beforeSessions)
	}

	rw, ok := h.decide(req(autoLunaHigh(), userMsg("Do a small independent task")), subagentMeta("child", "main", "s1"))
	wantRoute(t, rw, ok, low)

	after := h.engine.SnapshotFor("main")
	before.Seq, after.Seq = 0, 0
	if !reflect.DeepEqual(before, after) {
		t.Errorf("main snapshot changed after subagent route:\nbefore=%#v\nafter=%#v", before, after)
	}
	afterSessions := h.engine.Sessions()
	if len(afterSessions) != 1 || afterSessions[0].ThreadID != "main" {
		t.Fatalf("sessions after subagent = %+v, want only main", afterSessions)
	}
	if got := h.engine.latest(); got == nil || got.id != "main" {
		t.Fatalf("latest thread = %+v, want main", got)
	}
}

func TestSubagentIntentRestartsHidden(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierMicro, 0.99)))
	if _, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "main", "s1")); !ok {
		t.Fatal("subagent request was not routed")
	}
	h.apply(Command{Op: OpPause, Session: "child"})
	saved := h.engine.Intent()
	if !saved.Threads["child"].Subagent {
		t.Fatalf("saved subagent intent = %+v, want the subagent role", saved.Threads["child"])
	}

	restarted := newHarness(t, autoRouteConfig(), func(d *Deps) { d.Intent = saved })
	for _, session := range restarted.engine.Sessions() {
		if session.ThreadID == "child" {
			t.Fatalf("restored subagent is a top-level session: %+v", session)
		}
	}
}

func TestSubagentThreadsDoNotEvictMainState(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	h.asker.script(answer(tier(config.TierMicro, 0.99)))
	if _, ok := h.decide(req(high, userMsg(secretPrompt)), meta("main", "m1")); !ok {
		t.Fatal("main request was not routed")
	}
	before := h.engine.SnapshotFor("main")

	for i := 0; i < MaxThreads; i++ {
		h.asker.script(answer(tier(config.TierMicro, 0.99)))
		if _, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta(fmt.Sprintf("child-%d", i), "main", "s1")); !ok {
			t.Fatalf("subagent %d was not routed", i)
		}
	}

	if h.engine.lookup("main") == nil {
		t.Fatal("subagent load evicted the main thread")
	}
	after := h.engine.SnapshotFor("main")
	before.Seq, after.Seq = 0, 0
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("subagent load changed the main snapshot:\nbefore=%+v\nafter=%+v", before, after)
	}
}

func TestSubagentReadsItsParentsProjectMode(t *testing.T) {
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.ProjectMode = func(thread string) (config.RoutingMode, error) {
			if thread == "parent" {
				return config.ModeCost, nil
			}
			return "", nil
		}
	})
	h.asker.script(answer(tier(config.TierMicro, 0.99)))

	if _, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "parent", "s1")); !ok {
		t.Fatal("subagent request was not routed")
	}
	if d := h.last(); d.RoutingMode != config.ModeCost || d.RoutingModeSource != SourceProject {
		t.Fatalf("subagent mode = %s (%s), want the parent's project mode", d.RoutingMode, d.RoutingModeSource)
	}
}

func TestSubagentClassificationUsesItsOwnClient(t *testing.T) {
	mainAsk := &fakeAsker{}
	subAsk := &fakeAsker{}
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.Classifier = mainAsk
		d.SubagentClassifier = subAsk
	})
	subAsk.script(answer(tier(config.TierMicro, 0.99)))

	if _, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta("child", "main", "s1")); !ok {
		t.Fatal("subagent request was not routed")
	}
	if subAsk.Calls() != 1 || mainAsk.Calls() != 0 {
		t.Fatalf("classifier calls: subagent=%d main=%d, want 1/0", subAsk.Calls(), mainAsk.Calls())
	}

	mainAsk.script(answer(tier(config.TierMedium, 0.99)))
	if _, ok := h.decide(req(high, userMsg(secretPrompt)), meta("main", "m1")); !ok {
		t.Fatal("main request was not routed")
	}
	if subAsk.Calls() != 1 || mainAsk.Calls() != 1 {
		t.Fatalf("classifier calls: subagent=%d main=%d, want 1/1", subAsk.Calls(), mainAsk.Calls())
	}
}

func TestSubagentEvictionReleasesSettingsWriterState(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	for i := 0; i < MaxThreads+1; i++ {
		h.asker.script(answer(tier(config.TierMicro, 0.99)))
		if _, ok := h.decide(req(high, userMsg(secretPrompt)), subagentMeta(fmt.Sprintf("child-%d", i), "parent", "s1")); !ok {
			t.Fatalf("subagent %d was not routed", i)
		}
	}

	if got := h.sink.Forgotten(); len(got) == 0 || got[0] != "child-0" {
		t.Fatalf("settings-writer state was not released on eviction: %v", got)
	}
}
