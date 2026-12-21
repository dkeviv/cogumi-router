package route

import (
	"errors"
	"reflect"
	"testing"

	"github.com/alexei-led/codex-router/internal/config"
)

func TestAllowedModelsCommandAppliesAndSnapshots(t *testing.T) {
	var saved []config.AllowedModel
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.SaveAllowedModels = func(list []config.AllowedModel) error {
			saved = append([]config.AllowedModel(nil), list...)
			return nil
		}
	})
	list := []config.AllowedModel{{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0}}
	if err := h.engine.Apply(Command{Op: OpAllowedModels, AllowedModels: list}); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(saved, list) {
		t.Fatalf("saved = %+v, want %+v", saved, list)
	}
	s := h.engine.Snapshot()
	if !reflect.DeepEqual(s.AllowedModels, list) {
		t.Fatalf("snapshot allowedModels = %+v, want %+v", s.AllowedModels, list)
	}
	want := config.Route{Model: "gpt-6-luna", Effort: config.EffortMedium}
	for _, tier := range config.Tiers {
		if got := s.Routes[tier]; got != want {
			t.Fatalf("route %s = %+v, want %+v", tier, got, want)
		}
	}
}

func TestAllowedModelsCommandRejectsInvalidWithoutSaving(t *testing.T) {
	saved := 0
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.SaveAllowedModels = func([]config.AllowedModel) error {
			saved++
			return nil
		}
	})
	before := h.engine.Snapshot().AllowedModels
	list := []config.AllowedModel{{Model: "gpt-6-luna", Effort: config.EffortHigh, Capability: 4}}
	if err := h.engine.Apply(Command{Op: OpAllowedModels, AllowedModels: list}); err == nil {
		t.Fatal("invalid allowedModels accepted")
	}
	if saved != 0 {
		t.Fatalf("saver called %d times after invalid list", saved)
	}
	if got := h.engine.Snapshot().AllowedModels; !reflect.DeepEqual(got, before) {
		t.Fatalf("allowedModels changed after invalid command: %+v", got)
	}
}

func TestAllowedModelsCommandKeepsConfigWhenSaveFails(t *testing.T) {
	h := newHarness(t, autoRouteConfig(), func(d *Deps) {
		d.SaveAllowedModels = func([]config.AllowedModel) error { return errors.New("disk full") }
	})
	before := h.engine.Snapshot().AllowedModels
	list := []config.AllowedModel{{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0}}
	if err := h.engine.Apply(Command{Op: OpAllowedModels, AllowedModels: list}); err == nil {
		t.Fatal("failed save reported success")
	}
	if got := h.engine.Snapshot().AllowedModels; !reflect.DeepEqual(got, before) {
		t.Fatalf("allowedModels changed after failed save: %+v", got)
	}
}

func TestAllowedModelsCommandNeedsASaver(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	list := []config.AllowedModel{{Model: "gpt-6-luna", Effort: config.EffortMedium, Capability: 0}}
	if err := h.engine.Apply(Command{Op: OpAllowedModels, AllowedModels: list}); err == nil {
		t.Fatal("edit without a config path reported success")
	}
}

func TestSnapshotCarriesModelOptions(t *testing.T) {
	h := newHarness(t, autoRouteConfig())
	var luna []config.Effort
	for _, option := range h.engine.Snapshot().ModelOptions {
		if option.Model == "gpt-6-luna" {
			luna = option.Efforts
		}
	}
	if !reflect.DeepEqual(luna, []config.Effort{
		config.EffortLow, config.EffortMedium, config.EffortHigh, config.EffortXHigh,
	}) {
		t.Fatalf("gpt-6-luna efforts = %v", luna)
	}
}
