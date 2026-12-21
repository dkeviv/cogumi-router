package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestWriteAllowedModelsReplacesOnlyThatField(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	const original = `{
  "mode": "cost",
  "routingEngine": "auto",
  "allowedModels": [{"model":"gpt-6-luna","effort":"medium","capability":0}],
  "policy": {"downgradeVotes": 2}
}`
	if err := os.WriteFile(path, []byte(original), 0o640); err != nil {
		t.Fatal(err)
	}
	before, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	list := []AllowedModel{{Model: "gpt-6-luna", Effort: EffortHigh, Capability: 1}}
	if err := WriteAllowedModels(path, list); err != nil {
		t.Fatal(err)
	}
	after, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(after.AllowedModels, list) {
		t.Fatalf("allowedModels = %+v, want %+v", after.AllowedModels, list)
	}
	before.AllowedModels = list
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("other config fields changed:\nbefore %+v\nafter  %+v", before, after)
	}
	fi, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := fi.Mode().Perm(); got != 0o640 {
		t.Fatalf("mode = %o, want 640", got)
	}
	var raw map[string]json.RawMessage
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatalf("written file is not valid JSON: %v", err)
	}
	if _, ok := raw["policy"]; !ok {
		t.Fatal("policy field was lost")
	}
}

func TestWriteAllowedModelsRejectsInvalidListWithoutChangingFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	original := []byte(`{"routingEngine":"auto","allowedModels":[{"model":"gpt-6-luna","effort":"medium","capability":0}]}`)
	if err := os.WriteFile(path, original, 0o600); err != nil {
		t.Fatal(err)
	}
	err := WriteAllowedModels(path, []AllowedModel{{Model: "gpt-6-luna", Effort: EffortHigh, Capability: 4}})
	if err == nil {
		t.Fatal("invalid capability accepted")
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, original) {
		t.Fatal("invalid write changed the file")
	}
}

func TestWriteAllowedModelsCreatesMissingFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "config.json")
	list := []AllowedModel{{Model: "gpt-6-luna", Effort: EffortMedium, Capability: 0}}
	if err := WriteAllowedModels(path, list); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(cfg.AllowedModels, list) {
		t.Fatalf("allowedModels = %+v, want %+v", cfg.AllowedModels, list)
	}
	fi, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := fi.Mode().Perm(); got != 0o600 {
		t.Fatalf("mode = %o, want 600", got)
	}
}

func TestWriteAllowedModelsRejectsUnparseableFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	original := []byte(`{"routingEngine":`)
	if err := os.WriteFile(path, original, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := WriteAllowedModels(path, []AllowedModel{{Model: "gpt-6-luna", Effort: EffortMedium, Capability: 0}}); err == nil {
		t.Fatal("unparseable config was accepted")
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, original) {
		t.Fatal("failed write changed the file")
	}
}
