// Package auto builds the Auto routing engine's tier ladder from the user's
// allowed model pairs and the active Codex catalog.
package auto

import (
	"github.com/alexei-led/codex-router/internal/catalog"
	"github.com/alexei-led/codex-router/internal/config"
)

// Plan is the effective route ladder Auto selected for the four tiers.
type Plan struct {
	Routes     map[config.Tier]config.Route
	Candidates int // active allowed pairs the ladder was built from
}

type candidate struct {
	route      config.Route
	capability float64
	order      int
}

// Build resolves the active allowed pairs and assigns one to each tier.
// Candidates with equal capability keep their configured order. A pair is
// usable only when its model is active and accepts the declared effort.
func Build(cfg config.Config, cat catalog.Catalog) (Plan, bool) {
	candidates := make([]candidate, 0, len(cfg.AllowedModels))
	for i, m := range cfg.AllowedModels {
		if !cat.Active(m.Model) || !cat.SupportsEffort(m.Model, m.Effort) {
			continue
		}
		candidates = append(candidates, candidate{
			route:      config.Route{Model: m.Model, Effort: m.Effort},
			capability: m.Capability,
			order:      i,
		})
	}
	if len(candidates) == 0 {
		return Plan{}, false
	}

	used := make([]bool, len(candidates))
	routes := make(map[config.Tier]config.Route, len(config.Tiers))
	for rank, tier := range config.Tiers {
		pick, pickIndex := choose(candidates, used, float64(rank))
		routes[tier] = pick.route
		if pickIndex >= 0 {
			used[pickIndex] = true
		}
	}
	return Plan{Routes: routes, Candidates: len(candidates)}, true
}

// choose selects the smallest unused capability at least min, else the
// strongest unused pair, else the strongest pair overall. Equal capabilities
// keep the configured order. The returned index is -1 when the chosen pair was
// already in use.
func choose(candidates []candidate, used []bool, min float64) (candidate, int) {
	best, bestIndex := candidate{}, -1
	anyUnused := false
	for i, c := range candidates {
		if used[i] {
			continue
		}
		anyUnused = true
		if c.capability < min {
			continue
		}
		if bestIndex < 0 || c.capability < best.capability ||
			(c.capability == best.capability && c.order < best.order) {
			best, bestIndex = c, i
		}
	}
	if bestIndex < 0 && anyUnused {
		for i, c := range candidates {
			if used[i] {
				continue
			}
			if bestIndex < 0 || c.capability > best.capability ||
				(c.capability == best.capability && c.order < best.order) {
				best, bestIndex = c, i
			}
		}
	}
	if bestIndex < 0 {
		for i, c := range candidates {
			if bestIndex < 0 || c.capability > best.capability ||
				(c.capability == best.capability && c.order < best.order) {
				best, bestIndex = c, i
			}
		}
		return best, -1
	}
	return best, bestIndex
}

// IsAllowed reports whether model is in the user's allowed model set,
// regardless of effort.
func IsAllowed(cfg config.Config, model string) bool {
	for _, m := range cfg.AllowedModels {
		if m.Model == model {
			return true
		}
	}
	return false
}

// IsActiveAllowed reports whether model is both allowed and active in cat.
func IsActiveAllowed(cfg config.Config, cat catalog.Catalog, model string) bool {
	return IsAllowed(cfg, model) && cat.Active(model)
}

// Effective returns the config the engine should use for this decision. Table
// mode is returned unchanged. Auto replaces the routes with the active plan,
// clears explicit table activity targets, and removes explicit mode route
// targets while keeping their policy patches.
func Effective(cfg config.Config, cat catalog.Catalog) (config.Config, bool) {
	if cfg.RoutingEngine != config.RoutingEngineAuto {
		return cfg, true
	}
	plan, ok := Build(cfg, cat)
	if !ok {
		return cfg, false
	}
	out := cfg
	out.Routes = plan.Routes
	out.Activities = map[config.Activity]map[config.Tier]config.Route{}
	modes := make(config.Modes, len(cfg.Modes))
	for mode, m := range cfg.Modes {
		m.Routes = nil
		m.Activities = nil
		modes[mode] = m
	}
	out.Modes = modes
	return out, true
}
