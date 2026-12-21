package tui

import (
	"slices"

	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/route"
)

// allowedRating is one eligible effort's capability in the Models section.
type allowedRating struct {
	Effort     config.Effort
	Capability float64
	Rated      bool
}

// allowedRow is one model in the Models section: allowed up to its max effort,
// with every supported effort at or below the max and its rating.
type allowedRow struct {
	Model     string
	Supported []config.Effort
	Max       config.Effort
	Ratings   []allowedRating
}

func effortIndex(e config.Effort) int { return slices.Index(config.Efforts, e) }

// allowedMaxEffort is the highest allowed effort for model, "" when not allowed.
func allowedMaxEffort(list []config.AllowedModel, model string) config.Effort {
	max := config.Effort("")
	for _, m := range list {
		if m.Model == model && effortIndex(m.Effort) > effortIndex(max) {
			max = m.Effort
		}
	}
	return max
}

// allowedModelRows puts the active catalog models first, then any allowed
// model the catalog no longer lists (so its row can still be edited).
func allowedModelRows(s route.Snapshot) []allowedRow {
	supported := make(map[string][]config.Effort, len(s.ModelOptions))
	order := make([]string, 0, len(s.ModelOptions)+len(s.AllowedModels))
	for _, option := range s.ModelOptions {
		if _, seen := supported[option.Model]; seen {
			continue
		}
		supported[option.Model] = option.Efforts
		order = append(order, option.Model)
	}
	for _, entry := range s.AllowedModels {
		if _, seen := supported[entry.Model]; seen {
			continue
		}
		var efforts []config.Effort
		for _, e := range s.AllowedModels {
			if e.Model == entry.Model && !slices.Contains(efforts, e.Effort) {
				efforts = append(efforts, e.Effort)
			}
		}
		slices.SortFunc(efforts, func(a, b config.Effort) int { return effortIndex(a) - effortIndex(b) })
		supported[entry.Model] = efforts
		order = append(order, entry.Model)
	}
	rows := make([]allowedRow, 0, len(order))
	for _, model := range order {
		efforts := supported[model]
		max := allowedMaxEffort(s.AllowedModels, model)
		at := slices.Index(efforts, max)
		if max != "" && at < 0 {
			at = len(efforts) - 1
		}
		var ratings []allowedRating
		if max != "" {
			for _, effort := range efforts[:at+1] {
				r := allowedRating{Effort: effort}
				for _, entry := range s.AllowedModels {
					if entry.Model == model && entry.Effort == effort {
						r.Capability, r.Rated = entry.Capability, true
						break
					}
				}
				ratings = append(ratings, r)
			}
		}
		rows = append(rows, allowedRow{Model: model, Supported: efforts, Max: max, Ratings: ratings})
	}
	return rows
}

func withoutAllowedModel(list []config.AllowedModel, model string) []config.AllowedModel {
	out := make([]config.AllowedModel, 0, len(list))
	for _, entry := range list {
		if entry.Model != model {
			out = append(out, entry)
		}
	}
	return out
}

// placedAllowedBlock inserts block at the first block boundary where the
// whole list validates. It returns false when no placement is valid.
func placedAllowedBlock(rest, block []config.AllowedModel) ([]config.AllowedModel, bool) {
	for i := 0; i <= len(rest); i++ {
		candidate := make([]config.AllowedModel, 0, len(rest)+len(block))
		candidate = append(candidate, rest[:i]...)
		candidate = append(candidate, block...)
		candidate = append(candidate, rest[i:]...)
		if validAllowedModels(candidate) {
			return candidate, true
		}
	}
	return nil, false
}

// fillAllowedBlock builds the model's full range below target, keeping any
// existing ratings and taking the nearest existing rating for a new effort.
func fillAllowedBlock(old []config.AllowedModel, model string, efforts []config.Effort, target config.Effort) []config.AllowedModel {
	at := slices.Index(efforts, target)
	if at < 0 {
		return nil
	}
	rangeEfforts := efforts[:at+1]
	ratings := make([]*float64, len(rangeEfforts))
	for i, effort := range rangeEfforts {
		for _, entry := range old {
			if entry.Model == model && entry.Effort == effort {
				v := entry.Capability
				ratings[i] = &v
				break
			}
		}
	}
	for i := range ratings {
		if ratings[i] != nil {
			continue
		}
		v := 0.0
		if i > 0 {
			v = *ratings[i-1]
		} else {
			for j := 1; j < len(ratings); j++ {
				if ratings[j] != nil {
					v = *ratings[j]
					break
				}
			}
		}
		ratings[i] = &v
	}
	block := make([]config.AllowedModel, 0, len(rangeEfforts))
	for i, effort := range rangeEfforts {
		block = append(block, config.AllowedModel{Model: model, Effort: effort, Capability: *ratings[i]})
	}
	return block
}

func allowedWithMax(list []config.AllowedModel, model string, supported []config.Effort, max config.Effort) []config.AllowedModel {
	rest := withoutAllowedModel(list, model)
	if max == "" {
		return rest
	}
	block := fillAllowedBlock(list, model, supported, max)
	out, ok := placedAllowedBlock(rest, block)
	if !ok {
		return list
	}
	return out
}

// cycleAllowedMax moves to the next supported effort, wrapping through not
// allowed. It returns the old list when the new one would be invalid.
func cycleAllowedMax(s route.Snapshot, model string) []config.AllowedModel {
	row := allowedRow{}
	for _, r := range allowedModelRows(s) {
		if r.Model == model {
			row = r
			break
		}
	}
	if len(row.Supported) == 0 {
		return s.AllowedModels
	}
	at := slices.Index(row.Supported, row.Max)
	next := config.Effort("")
	if at < 0 {
		next = row.Supported[0]
	} else if at+1 < len(row.Supported) {
		next = row.Supported[at+1]
	}
	list := allowedWithMax(s.AllowedModels, model, row.Supported, next)
	if !validAllowedModels(list) {
		return s.AllowedModels
	}
	return list
}

func validAllowedModels(list []config.AllowedModel) bool {
	cfg := config.Default()
	cfg.RoutingEngine = config.RoutingEngineAuto
	cfg.AllowedModels = list
	return cfg.Validate() == nil
}

// cycleAllowedCapability adds or steps one eligible effort's rating by 0.5
// and wraps from 3 back to 0.
func cycleAllowedCapability(s route.Snapshot, model string, effort config.Effort) []config.AllowedModel {
	row := allowedRow{}
	for _, r := range allowedModelRows(s) {
		if r.Model == model {
			row = r
			break
		}
	}
	if row.Max == "" || !slices.Contains(row.Supported, effort) || effortIndex(effort) > effortIndex(row.Max) {
		return s.AllowedModels
	}
	next := 0.0
	for _, rating := range row.Ratings {
		if rating.Effort == effort {
			if rating.Rated {
				next = rating.Capability + 0.5
				if next > 3 {
					next = 0
				}
			}
			break
		}
	}
	block := make([]config.AllowedModel, 0, len(s.AllowedModels))
	found := false
	for _, entry := range s.AllowedModels {
		if entry.Model != model {
			continue
		}
		if entry.Model == model && entry.Effort == effort {
			entry.Capability, found = next, true
		}
		block = append(block, entry)
	}
	if !found {
		block = append(block, config.AllowedModel{Model: model, Effort: effort, Capability: next})
		slices.SortFunc(block, func(a, b config.AllowedModel) int { return effortIndex(a.Effort) - effortIndex(b.Effort) })
	}
	out, ok := placedAllowedBlock(withoutAllowedModel(s.AllowedModels, model), block)
	if !ok {
		return s.AllowedModels
	}
	return out
}
