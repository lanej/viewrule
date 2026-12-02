# Review Charmed terminal evidence

This example evaluates an independent terminal contract against native Charmed inspection. It includes a small failed-refresh calibration pair and a capture from the real `git/browser` scene. Both use Charmed's shared rendering/inspection boundary; the application capture uses its existing region composition rather than recreating its screen in this repository.

| Capture | Native evidence | Expected review |
| --- | --- | --- |
| `clipped.json` | 39 cells allocated 23; failure foreground muted; original render blocked | Two violations across eight required checks |
| `fits.json` | 39 cells allocated 42; expected failure foreground; native render accepted | Eight passing checks |
| `git-browser.json` | Actual 80 × 24 Git browser, four visible regions and two explicitly hidden regions | Four passing checks and two contract-permitted omissions |

The blocked capture is a diagnostic preview from the original measured attempt. No capture-only exception is added. Native exception reasons are evidence; they only satisfy a clipping requirement when the independent contract explicitly permits that exact reason.

## Review

From the Viewrule checkout after installing dependencies:

```sh
example=examples/charmed-tui
node bin/viewrule.mjs charmed --capture "$example/clipped.json" --rules "$example/rules.json" --output dist/tui-clipped
node bin/viewrule.mjs charmed --capture "$example/fits.json" --rules "$example/rules.json" --output dist/tui-fits
node bin/viewrule.mjs charmed --capture "$example/git-browser.json" --rules "$example/git-browser-rules.json" --output dist/tui-git-browser
```

The rejected capture exits 1. The other commands exit 0. Output directories must be new. Open `index.html` to select a mark or finding and inspect its exact evidence. Download JSON exposes the same report saved as `report.json`. Coordinates are terminal cells, not pixels. Coverage and native exceptions remain visible even when no actionable findings remain.

## Regenerate native captures

The captures record their Charmed source revision and the SHA-256 of `capture.go`. Use the committed native revision and its Go toolchain/dependencies. Keep output outside the clean Charmed checkout so every capture can verify its source revision.

```sh
example_dir="$PWD/examples/charmed-tui"
charmed_revision="$(node -p 'JSON.parse(require("fs").readFileSync("examples/charmed-tui/clipped.json", "utf8")).source.frameworkRevision')"
charmed_dir="$(mktemp -d)"
captures_dir="$(mktemp -d)"
git clone https://github.com/lanej/charmed.git "$charmed_dir"
git -C "$charmed_dir" checkout --detach "$charmed_revision"
for variant in clipped fits git-browser; do
  (cd "$charmed_dir" && go run "$example_dir/capture.go" -variant "$variant") > "$captures_dir/$variant.json" || exit 1
  diff -u "$example_dir/$variant.json" "$captures_dir/$variant.json" || exit 1
done
```

The native API is also available through Charmed's `workbench capture git/browser --inspect --columns 80 --rows 24` command. It exports producer evidence; `capture.go` adds the application/exporter/profile envelope expected by this experimental Viewrule adapter.

## Scope

The version 2 contracts explicitly declare required regions and bind the application, state, theme, and viewport. Missing required evidence is unassessed; an empty contract is invalid. Default/palette paint and unsupported foreground effects cannot establish a pass. The Git browser's hidden `context` and `details` regions are permitted explicitly by its contract, with their actual native reasons retained.

The two calibration variants are intentionally constructed examples, not coverage of the operations application from which they borrow data. `git-browser.json` demonstrates the real application integration. This prototype does not test arbitrary terminal applications, interactive focus/keyboard behavior, contrast, or complete DR-021 compliance. Read [terminal review](../../docs/terminal-review.md) for the schema, ownership boundaries, provenance, and limits.
