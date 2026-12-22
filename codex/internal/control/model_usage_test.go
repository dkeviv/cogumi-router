package control

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/alexei-led/codex-router/internal/route"
)

// ModelUsage and ModelCosts are additive protocol-v2 fields: an old
// snapshot decodes without them, and a current snapshot round-trips its
// statistics without changing any existing field.
func TestSnapshotModelUsageWireIsAdditive(t *testing.T) {
	snap := wireSnapshot()
	snap.Stats.ModelUsage = map[string]route.ModelUsage{
		"gpt-5-codex": {Replies: 2, InputTokens: 3000, CachedInputTokens: 1200, OutputTokens: 80},
	}
	snap.Stats.ModelCosts = []route.ModelCost{{Model: "gpt-5-codex", USD: .42}, {Model: "gpt-5-mini", USD: .12}}
	b, err := json.Marshal(snap)
	if err != nil {
		t.Fatal(err)
	}
	var back route.Snapshot
	if err := json.Unmarshal(b, &back); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(back.Stats.ModelUsage, snap.Stats.ModelUsage) {
		t.Errorf("ModelUsage = %+v, want %+v", back.Stats.ModelUsage, snap.Stats.ModelUsage)
	}
	if !reflect.DeepEqual(back.Stats.ModelCosts, snap.Stats.ModelCosts) {
		t.Errorf("ModelCosts = %+v, want %+v", back.Stats.ModelCosts, snap.Stats.ModelCosts)
	}
	if !reflect.DeepEqual(back.Stats.RoutedUSD, snap.Stats.RoutedUSD) || back.Stats.Since != snap.Stats.Since {
		t.Errorf("existing Stats fields changed in the round trip")
	}

	legacy := wireFixture(t, "snapshot-populated.json")
	if strings.Contains(legacy, "ModelUsage") || strings.Contains(legacy, "ModelCosts") {
		t.Fatal("the legacy fixture carries the new model fields")
	}
	var old route.Snapshot
	if err := json.Unmarshal([]byte(legacy), &old); err != nil {
		t.Fatal(err)
	}
	if old.Stats.ModelUsage != nil || old.Stats.ModelCosts != nil {
		t.Errorf("old snapshot invented model data: %+v", old.Stats)
	}
	again, err := json.MarshalIndent(old, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if string(again) != legacy {
		t.Fatalf("old snapshot re-encodes differently:\ngot:\n%s\nwant:\n%s", again, legacy)
	}
}
