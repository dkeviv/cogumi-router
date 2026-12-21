package tui

import (
	"fmt"
	"strings"
)

// allowedModelsRows draws the Models section on the Policy screen. Every
// control is a click target: a max effort cycles through the supported
// efforts and then not allowed; a rating cycles by 0.5 and wraps at 3.
func (c *canvas) allowedModelsRows(v view) {
	if v.snap.AllowedModels == nil && v.snap.ModelOptions == nil {
		// An engine that predates the editor sends neither field.
		return
	}
	rows := allowedModelRows(v.snap)
	c.flow(kv("Allowed"), []seg{dim("click a max effort or a rating to change it")})
	if len(rows) == 0 {
		c.add(blankKV(), dim("no model catalog entries yet"))
		return
	}
	for _, row := range rows {
		maxText := "not allowed"
		if row.Max != "" {
			maxText = "max " + string(row.Max)
		}
		line := []seg{
			blankKV(),
			clickable(seg{text: " " + row.Model + "  " + maxText + "  ", role: roleAccent, bold: row.Max != ""}, action{kind: actAllowedMax, model: row.Model}),
		}
		for _, rating := range row.Ratings {
			text := "—"
			if rating.Rated {
				text = strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", rating.Capability), "0"), ".")
			}
			line = append(line, dim(" · "), clickable(seg{text: string(rating.Effort) + "=" + text, role: roleMuted}, action{kind: actAllowedCapability, model: row.Model, effort: rating.Effort}))
		}
		c.add(line...)
	}
	if v.snap.ClassifierOff {
		c.add(blankKV(), dim("saved locally; Auto uses these only while its classifier is on"))
	}
}
