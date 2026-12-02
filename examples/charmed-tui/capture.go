// Command capture exports two calibration cases and the real Charmed Git browser.
package main

import (
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"image/color"
	"os"
	"os/exec"
	"runtime"
	"sort"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/lanej/charmed/examples/operations/fixture"
	"github.com/lanej/charmed/layout"
	"github.com/lanej/charmed/story"
	"github.com/lanej/charmed/theme"
	"github.com/lanej/charmed/tui"
)

// This small screen is a deliberate calibration pair. Application coverage comes
// from story.Inspect below, which shares the Git browser's own rendering path.
func calibration(variant string, t theme.Theme) (tui.Inspection, error) {
	clipped := variant == "clipped"
	span := 3
	if clipped {
		span = 2
	}
	root := &layout.Grid{
		Columns: []layout.Track{layout.Fixed(14), layout.Fixed(6), layout.Fixed(17), layout.Grow(1)},
		Rows:    []layout.Track{layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1)},
		Cells: []layout.Cell{
			{Node: &layout.Region{ID: "title"}, Row: 0, ColumnSpan: 4},
			{Node: &layout.Region{ID: "context"}, Row: 1, ColumnSpan: 4},
			{Node: &layout.Region{ID: "status-label"}, Row: 3},
			{Node: &layout.Region{ID: "status"}, Row: 3, Column: 1},
			{Node: &layout.Region{ID: "evidence-label"}, Row: 4},
			{Node: &layout.Region{ID: "evidence"}, Row: 4, Column: 1, ColumnSpan: span},
			{Node: &layout.Region{ID: "quota"}, Row: 6, ColumnSpan: 4},
		},
	}
	snapshot := fixture.Snapshot("error", t)
	retained, ok := strings.CutPrefix(snapshot.Status, "Refresh failed / ")
	if !ok || len(snapshot.Meters) == 0 {
		return tui.Inspection{}, fmt.Errorf("operations fixture lacks the expected failed refresh and meter")
	}
	ink := t.Danger
	if clipped {
		ink = t.Muted
	}
	meter := snapshot.Meters[0]
	views := map[string]string{
		"title":          t.Heading().Render(snapshot.Title),
		"context":        t.Subtle().Render(snapshot.Context),
		"status-label":   "Refresh",
		"status":         lipgloss.NewStyle().Foreground(ink).Render("Failed"),
		"evidence-label": "Evidence",
		"evidence":       retained,
		"quota":          fmt.Sprintf("%s   %v / %v %s", meter.Label, meter.Value, meter.Total, meter.Unit),
	}
	ids := make([]string, 0, len(views))
	for id := range views {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	screen, err := tui.NewScreen(ids...)
	if err != nil {
		return tui.Inspection{}, err
	}
	if err := screen.Arrange(root, layout.Size{Width: 56, Height: 7}); err != nil {
		return tui.Inspection{}, err
	}
	return screen.InspectFrame(views)
}

func rgb(value color.Color) (string, error) {
	if c, ok := value.(color.RGBA); ok && c.A == 255 {
		return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B), nil
	}
	return "", fmt.Errorf("fixture profile requires opaque RGB, got %T", value)
}

func capture(variant string) error {
	if variant != "clipped" && variant != "fits" && variant != "git-browser" {
		return fmt.Errorf("unknown variant %q; use clipped, fits, or git-browser", variant)
	}
	revision, err := exec.Command("git", "rev-parse", "HEAD").Output()
	if err != nil {
		return fmt.Errorf("read Charmed revision: %w", err)
	}
	changes, err := exec.Command("git", "status", "--porcelain").Output()
	if err != nil || len(changes) != 0 {
		return fmt.Errorf("capture from a clean committed Charmed checkout so source provenance identifies the rendered code")
	}
	_, sourceFile, _, ok := runtime.Caller(0)
	if !ok {
		return fmt.Errorf("capture source path unavailable")
	}
	source, err := os.ReadFile(sourceFile)
	if err != nil {
		return err
	}
	adapterRevision := fmt.Sprintf("sha256:%x", sha256.Sum256(source))
	t := theme.New(theme.Dark)
	foreground, err := rgb(t.Foreground)
	if err != nil {
		return err
	}
	background, err := rgb(t.Background)
	if err != nil {
		return err
	}
	application, fixtureID, state := "viewrule-calibration", "failed-refresh", "failed-refresh"
	applicationRevision := adapterRevision
	var inspection tui.Inspection
	if variant == "git-browser" {
		config := story.DefaultConfig()
		config.Columns, config.Rows = 80, 24
		inspection, err = story.Inspect("git/browser", config)
		application, fixtureID, state = "charmed", "git/browser", config.State
		applicationRevision = strings.TrimSpace(string(revision))
	} else {
		inspection, err = calibration(variant, t)
	}
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(map[string]any{
		"version": 2,
		"source": map[string]any{
			"framework": "charmed", "frameworkRevision": strings.TrimSpace(string(revision)),
			"application": application, "revision": applicationRevision,
			"fixture": fixtureID, "state": state, "variant": variant,
			"adapter": map[string]string{"name": "viewrule-charmed-example", "version": "2", "revision": adapterRevision},
		},
		"profile":    map[string]string{"theme": "sage-midnight", "foreground": foreground, "background": background},
		"inspection": inspection,
	})
}

func main() {
	variant := flag.String("variant", "fits", "clipped, fits, or git-browser")
	flag.Parse()
	if err := capture(*variant); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
