package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// sharedContract is the cross-host allowedModels fixture: the same cases run
// by the Claude adapter's JS config tests.
type sharedContract struct {
	AllowedModelsCases []struct {
		Name          string          `json:"name"`
		Valid         bool            `json:"valid"`
		AllowedModels json.RawMessage `json:"allowedModels"`
	} `json:"allowedModelsCases"`
}

func TestAllowedModelsSharedContract(t *testing.T) {
	path := filepath.Join("..", "..", "..", "shared", "auto-contract.json")
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read shared contract: %v", err)
	}
	var contract sharedContract
	if err := json.Unmarshal(body, &contract); err != nil {
		t.Fatalf("parse shared contract: %v", err)
	}
	if len(contract.AllowedModelsCases) == 0 {
		t.Fatal("shared contract has no allowedModels cases")
	}
	for _, tc := range contract.AllowedModelsCases {
		t.Run(tc.Name, func(t *testing.T) {
			file := filepath.Join(t.TempDir(), "config.json")
			raw := []byte(`{"routingEngine":"auto","allowedModels":` + string(tc.AllowedModels) + "}")
			if err := os.WriteFile(file, raw, 0o600); err != nil {
				t.Fatal(err)
			}
			_, err := Load(file)
			switch {
			case tc.Valid && err != nil:
				t.Fatalf("Load rejected a valid list: %v", err)
			case !tc.Valid && err == nil:
				t.Fatalf("Load accepted an invalid list: %s", raw)
			}
		})
	}
}
