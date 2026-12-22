package tui

import (
	"strings"
	"testing"

	"github.com/alexei-led/codex-router/internal/route"
)

func higherUsage(s route.Snapshot, chosen string) string {
	return render(view{snap: s, tab: TabUsage, width: 120, compareModel: chosen})
}

func usageLine(t *testing.T, out, needle string) string {
	t.Helper()
	for _, line := range strings.Split(out, "\n") {
		if strings.Contains(line, needle) {
			return line
		}
	}
	t.Fatalf("no Usage line contains %q:\n%s", needle, out)
	return ""
}

func TestUsageShowsHigherModelComparison(t *testing.T) {
	out := higherUsage(fixture(), "")
	for _, want := range []string{
		"Higher model",
		"gpt-6.2-sol (costliest)",
		"Est. cost incurred",
		"Cost with higher model",
		"−$0.53 (−22%) vs higher model",
		"same tokens",
		"main thread",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("Usage missing %q:\n%s", want, out)
		}
	}
	if line := usageLine(t, out, "Est. cost incurred"); !strings.Contains(line, "≈ $1.87") {
		t.Errorf("incurred amount missing: %q", line)
	}
	if line := usageLine(t, out, "Cost with higher model"); !strings.Contains(line, "≈ $2.40") {
		t.Errorf("higher-model amount missing: %q", line)
	}
}

func TestUsageComparisonCanChooseAnotherModel(t *testing.T) {
	out := higherUsage(fixture(), "gpt-6-sol")
	if !strings.Contains(out, "gpt-6-sol (selected)") {
		t.Errorf("chosen model is not named:\n%s", out)
	}
	if line := usageLine(t, out, "Cost with higher model"); !strings.Contains(line, "≈ $1.55") {
		t.Errorf("chosen higher-model amount missing: %q", line)
	}
	if !strings.Contains(out, "+$0.32 (+21%) vs higher model") {
		t.Errorf("signed chosen difference missing:\n%s", out)
	}
	for _, chosen := range []string{"removed-model", "gpt-6-luna-not-present"} {
		stale := higherUsage(fixture(), chosen)
		if !strings.Contains(stale, "gpt-6.2-sol (costliest)") {
			t.Errorf("stale choice %q did not fall back:\n%s", chosen, stale)
		}
	}

	removed := fixture()
	removed.Stats.ModelCosts = removed.Stats.ModelCosts[1:]
	fallback := higherUsage(removed, "gpt-6.2-sol")
	if !strings.Contains(fallback, "gpt-6-sol (costliest)") {
		t.Errorf("a disappeared candidate did not fall back to the new costliest:\n%s", fallback)
	}
}

func TestUsageComparisonNeedsCompletePricingButTokensDoNot(t *testing.T) {
	noHigher := fixture()
	noHigher.Stats.ModelCosts[0].USD = 0
	out := higherUsage(noHigher, "")
	line := usageLine(t, out, "vs higher model")
	if !strings.Contains(line, "+$1.87") || strings.Contains(line, "%") {
		t.Errorf("zero higher cost should show the dollar difference without a percentage: %q", line)
	}

	incomplete := fixture()
	incomplete.Stats.PricedReplies = 47
	out = higherUsage(incomplete, "")
	if strings.Contains(out, "Higher model") || strings.Contains(out, "Cost with higher model") {
		t.Errorf("incomplete pricing showed the dollar comparison:\n%s", out)
	}
	if !strings.Contains(out, "By model") || !strings.Contains(out, "gpt-6-sol · 22 replies") {
		t.Errorf("token rows disappeared with incomplete pricing:\n%s", out)
	}
	if !strings.Contains(out, "main thread") {
		t.Errorf("token rows lost their main-thread scope qualifier:\n%s", out)
	}

	old := fixture()
	old.Stats.ModelUsage, old.Stats.ModelCosts = nil, nil
	out = higherUsage(old, "")
	if strings.Contains(out, "Higher model") || strings.Contains(out, "By model") {
		t.Errorf("old-engine snapshot invented model rows:\n%s", out)
	}
}

func TestUsageTokenRowsByModel(t *testing.T) {
	out := higherUsage(fixture(), "")
	if !strings.Contains(out, "By model") {
		t.Fatalf("no By model rows:\n%s", out)
	}
	want := []string{
		"gpt-6-sol · 22 replies · input 2.5M (2.2M cached) · output 18K",
		"gpt-6.2-sol · 6 replies · input 1.5M (1.3M cached) · output 12K",
		"gpt-6-luna · 20 replies · input 900K (800K cached) · output 7K",
	}
	last := -1
	for _, row := range want {
		at := strings.Index(out, row)
		if at < 0 {
			t.Errorf("missing model row %q:\n%s", row, out)
			continue
		}
		if at <= last {
			t.Errorf("model rows are not ordered by total tokens: %q", row)
		}
		last = at
	}
}

func TestUsageComparisonRoundsCentsBeforeTheDifference(t *testing.T) {
	s := fixture()
	s.Stats.RoutedUSD = 1.004
	s.Stats.ModelCosts[0].USD = 2.006
	out := higherUsage(s, "")
	if line := usageLine(t, out, "Est. cost incurred"); !strings.Contains(line, "≈ $1.00") {
		t.Errorf("incurred amount not rounded to cents: %q", line)
	}
	if line := usageLine(t, out, "Cost with higher model"); !strings.Contains(line, "≈ $2.01") {
		t.Errorf("higher amount not rounded to cents: %q", line)
	}
	if !strings.Contains(out, "−$1.01 (−50%) vs higher model") {
		t.Errorf("displayed difference does not follow the rounded amounts:\n%s", out)
	}

	tiny := fixture()
	tiny.Stats.RoutedUSD = 1
	tiny.Stats.ModelCosts[0].USD = 1.004
	out = higherUsage(tiny, "")
	if line := usageLine(t, out, "vs higher model"); !strings.Contains(line, "$0.00") || strings.Contains(line, "%") {
		t.Errorf("sub-cent rounding should show a zero dollar difference without a percentage: %q", line)
	}
}

func TestUsageComparisonCyclesAndFooterClick(t *testing.T) {
	m, _ := connected(t, fixture())
	m.tab = TabUsage
	if m.compareModel != "" {
		t.Fatalf("initial comparison = %q, want auto", m.compareModel)
	}
	for _, want := range []string{"gpt-6.2-sol", "gpt-6-sol", "gpt-6-luna", ""} {
		press(m, "c")
		if m.compareModel != want {
			t.Fatalf("after c compareModel = %q, want %q", m.compareModel, want)
		}
	}

	view := m.view()
	if got := footerText(view); !strings.Contains(got, "c compare model") {
		t.Errorf("Usage footer lacks the compare key: %s", got)
	}
	run(m, clickOn(t, m, action{kind: actKey, key: handle(keys.Compare)}))
	if m.compareModel != "gpt-6.2-sol" {
		t.Fatalf("footer click set comparison = %q", m.compareModel)
	}

	old := fixture()
	old.Stats.ModelUsage, old.Stats.ModelCosts = nil, nil
	if got := footerText(viewWithSnapshot(m, old)); strings.Contains(got, "compare model") {
		t.Errorf("old snapshot showed a comparison key: %s", got)
	}

	m.tab = TabPolicy
	before := m.compareModel
	press(m, "c")
	if m.compareModel != before {
		t.Errorf("c changed comparison outside Usage: %q", m.compareModel)
	}
}

func viewWithSnapshot(m *model, s route.Snapshot) view {
	v := m.view()
	v.snap = s
	v.tab = TabUsage
	return v
}

func TestUsageComparisonActionRequiresCompletePricing(t *testing.T) {
	m, _ := connected(t, fixture())
	m.tab = TabUsage
	incomplete := fixture()
	incomplete.Stats.PricedReplies = 47

	if got := footerText(viewWithSnapshot(m, incomplete)); strings.Contains(got, "compare model") {
		t.Errorf("footer offers compare model without a visible comparison: %s", got)
	}

	m.st.snap = &incomplete
	m.compareModel = "gpt-6-sol"
	press(m, "c")
	if m.compareModel != "gpt-6-sol" {
		t.Fatalf("c changed hidden comparison from %q to %q", "gpt-6-sol", m.compareModel)
	}
}

func TestUsageComparisonResetsWhenTheFocusedSessionChanges(t *testing.T) {
	m, _, _ := fleetPanel(t)
	s := fixture()
	m.st.snap = &s
	m.tab = TabUsage
	m.compareModel = "gpt-6-sol"
	press(m, "]")
	if m.compareModel != "" {
		t.Fatalf("changing focused session kept comparison %q", m.compareModel)
	}
}

func TestFleetRefocusResetsTheComparison(t *testing.T) {
	m, e, ss := fleetPanel(t)
	s := fixture()
	m.st.snap = &s
	m.tab = TabUsage
	m.compareModel = "gpt-6-sol"
	e.sessions <- ss[1:]
	refresh(t, m, func(st fleetState) bool { return st.focus != ss[0].ID })
	if m.compareModel != "" {
		t.Fatalf("fleet refocus kept comparison %q for a new session", m.compareModel)
	}
}
