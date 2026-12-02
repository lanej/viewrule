package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image/color"
	"os"
	"os/exec"
	"strings"

	"charm.land/lipgloss/v2"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/lanej/charmed/examples/operations/fixture"
	"github.com/lanej/charmed/layout"
	"github.com/lanej/charmed/theme"
	"github.com/lanej/charmed/tui"
)

type run struct {
	Text string `json:"text"`
	Width int `json:"width"`
	FG string `json:"fg,omitempty"`
}

type size struct {
	Width int `json:"width"`
	Height int `json:"height"`
}

type region struct {
	ID string `json:"id"`
	X int `json:"x"`
	Y int `json:"y"`
	size
	ContentSize size `json:"contentSize"`
}

func declaration(clipped, replay bool) *layout.Grid {
	evidence := &layout.Region{ID: "evidence"}
	span := 3
	if clipped {
		span = 2
	}
	if replay {
		evidence.Exceptions = []layout.Exception{{Rule: layout.ContentClipped, Reason: "Diagnostic replay of the rejected frame."}}
	}
	return &layout.Grid{
		Columns: []layout.Track{layout.Fixed(14), layout.Fixed(6), layout.Fixed(17), layout.Grow(1)},
		Rows: []layout.Track{layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1), layout.Fixed(1)},
		Cells: []layout.Cell{
			{Node: &layout.Region{ID: "title"}, Row: 0, ColumnSpan: 4},
			{Node: &layout.Region{ID: "context"}, Row: 1, ColumnSpan: 4},
			{Node: &layout.Region{ID: "status-label"}, Row: 3},
			{Node: &layout.Region{ID: "status"}, Row: 3, Column: 1},
			{Node: &layout.Region{ID: "evidence-label"}, Row: 4},
			{Node: evidence, Row: 4, Column: 1, ColumnSpan: span},
			{Node: &layout.Region{ID: "quota"}, Row: 6, ColumnSpan: 4},
		},
	}
}

func rgb(c color.Color) string {
	if c == nil {
		return ""
	}
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("#%02x%02x%02x", r>>8, g>>8, b>>8)
}

// Use the compositor's grapheme-width policy. Preserve region boundaries and
// do not claim to capture background, attributes, or hyperlinks.
func rows(content string, regions []region) ([][]run, error) {
	lines := uv.NewStyledString(content).Lines(ansi.GraphemeWidth)
	out := make([][]run, len(lines))
	for y, line := range lines {
		edges := map[int]bool{}
		for _, r := range regions {
			if y >= r.Y && y < r.Y+r.Height {
				edges[r.X], edges[r.X+r.Width] = true, true
			}
		}
		x := 0
		var runs []run
		for _, c := range line {
			if c.Style.Attrs != 0 || c.Style.Bg != nil || c.Style.Underline != 0 || c.Style.UnderlineColor != nil || c.Link.URL != "" {
				return nil, fmt.Errorf("unsupported style in foreground-only capture at (%d,%d)", x, y)
			}
			fg := rgb(c.Style.Fg)
			if n := len(runs); n > 0 && !edges[x] && len(c.Content) == 1 {
				last := &runs[n-1]
				sameInk := (strings.TrimSpace(last.Text) == "") == (strings.TrimSpace(c.Content) == "")
				if last.FG == fg && last.Width == len(last.Text) && sameInk {
					last.Text += c.Content
					last.Width += c.Width
					x += c.Width
					continue
				}
			}
			runs = append(runs, run{Text: c.Content, Width: c.Width, FG: fg})
			x += c.Width
		}
		out[y] = runs
	}
	return out, nil
}

func capture(variant string) error {
	if variant != "clipped" && variant != "fits" {
		return fmt.Errorf("unknown variant %q, use clipped or fits", variant)
	}
	revision, err := exec.Command("git", "rev-parse", "HEAD").Output()
	if err != nil {
		return fmt.Errorf("read Charmed revision: %w", err)
	}
	t := theme.New(theme.Dark)
	snapshot := fixture.Snapshot("error", t)
	retained, ok := strings.CutPrefix(snapshot.Status, "Refresh failed / ")
	if !ok || len(snapshot.Meters) == 0 {
		return fmt.Errorf("upstream operations fixture does not contain the expected failed refresh and meter")
	}
	clipped := variant == "clipped"
	ink := t.Danger
	if clipped {
		ink = t.Muted
	}
	meter := snapshot.Meters[0]
	views := map[string]string{
		"title": t.Heading().Render(snapshot.Title),
		"context": t.Subtle().Render(snapshot.Context),
		"status-label": "Refresh",
		"status": lipgloss.NewStyle().Foreground(ink).Render("Failed"),
		"evidence-label": "Evidence",
		"evidence": retained,
		"quota": fmt.Sprintf("%s   %v / %v %s", meter.Label, meter.Value, meter.Total, meter.Unit),
	}
	ids := make([]string, 0, len(views))
	for id := range views {
		ids = append(ids, id)
	}
	screen, err := tui.NewScreen(ids...)
	if err != nil {
		return err
	}
	viewport := layout.Size{Width: 56, Height: 7}
	root := declaration(clipped, false)
	if _, err := screen.CheckLayouts(root, viewport); err != nil {
		return err
	}
	if err := screen.Arrange(root, viewport); err != nil {
		return err
	}
	var regions []region
	for _, placed := range screen.Plan().Regions() {
		b := placed.Bounds
		view := views[placed.ID]
		regions = append(regions, region{
			placed.ID, b.Min.X, b.Min.Y,
			size{b.Dx(), b.Dy()},
			size{lipgloss.Width(view), lipgloss.Height(view)},
		})
	}
	frame, err := screen.Render(views)
	mode := "native"
	diagnostics := []map[string]any{}
	if err != nil {
		var rejected *layout.RuleError
		if !clipped || !errors.As(err, &rejected) || len(rejected.Diagnostics) != 1 {
			return err
		}
		d := rejected.Diagnostics[0]
		if d.Rule != layout.ContentClipped || d.Scope != "evidence" || d.Exception != "" {
			return err
		}
		diagnostics = append(diagnostics, map[string]any{
			"rule": d.Rule, "scope": d.Scope, "regions": d.Regions,
			"message": d.Message, "exception": d.Exception,
		})
		if err := screen.Arrange(declaration(true, true), viewport); err != nil {
			return err
		}
		frame, err = screen.Render(views)
		if err != nil {
			return err
		}
		mode = "diagnostic-replay"
	} else if clipped {
		return fmt.Errorf("strict clipped render unexpectedly succeeded")
	}
	capturedRows, err := rows(frame.Content, regions)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(map[string]any{
		"version": 1,
		"source": map[string]string{
			"framework": "charmed",
			"fixture": "examples/operations/fixture.Snapshot",
			"state": "failed-refresh",
			"variant": variant,
			"render": mode,
			"revision": strings.TrimSpace(string(revision)),
		},
		"viewport": map[string]int{"columns": viewport.Width, "rows": viewport.Height},
		"regions": regions,
		"diagnostics": diagnostics,
		"rows": capturedRows,
	})
}

func main() {
	variant := flag.String("variant", "fits", "fits or clipped")
	flag.Parse()
	if err := capture(*variant); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
