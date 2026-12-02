# Review a Charmed terminal frame

This prototype imports a deterministic 56-column, seven-row failed-refresh screen composed from Charmed's API operations fixture. It does not drive an interactive terminal or infer semantics from screenshots. The capture preserves actual cell runs, foreground colors, the region plan, measured content sizes, and native clipping diagnostics. The contract independently declares the required foreground for the failure role.

| Capture | Evidence allocation | Failure foreground | Expected result |
| --- | --- | --- | --- |
| `clipped.json` | 39 cells into 23 | Muted `#a3b1a7` | Two violations |
| `fits.json` | 39 cells into 42 | Danger `#f18c96` | Eight passing observations |

Charmed rejects the clipped native frame. To display the rejected allocation, the generator renders a diagnostic replay with a capture-only exception; its recorded diagnostic is from the original strict attempt. It is not an approved exception or a successful native render. The two findings retain the same identities in the repaired capture's passing observations.

## Review

From the Viewrule checkout after installing dependencies:

```sh
example=examples/charmed-tui
node bin/viewrule.mjs tui --capture "$example/clipped.json" --rules "$example/rules.json" --output dist/tui-clipped
node bin/viewrule.mjs tui --capture "$example/fits.json" --rules "$example/rules.json" --output dist/tui-fits
```

The command exits 1 for violations or unassessed evidence, 0 for a passing review, and 2 for invalid input or another command error. Output directories must be new. Open each `index.html` to inspect the terminal marks or findings index. The standalone HTML embeds the same report as `report.json`; the Download JSON button exposes that evidence directly. Coordinates are zero-based, half-open terminal cells, not pixels.

## Regenerate captures

The original snapshots were produced using Charmed revision `e697f24e126fc627bc983c9806d613297485a8ce`. Use its Go toolchain and dependency versions.

```sh
example_dir="$PWD/examples/charmed-tui"
charmed_dir="$(mktemp -d)"
git clone https://github.com/lanej/charmed.git "$charmed_dir"
git -C "$charmed_dir" checkout --detach e697f24e126fc627bc983c9806d613297485a8ce
for variant in clipped fits; do
  (cd "$charmed_dir" && go run "$example_dir/capture.go" -variant "$variant") > "$charmed_dir/$variant.json" || exit 1
  diff -u "$example_dir/$variant.json" "$charmed_dir/$variant.json"
done
```

## Scope

The adapter is intentionally foreground-only. It does not evaluate arbitrary ANSI effects, terminal backgrounds, physical glyph metrics, theme mappings, contrast, or input behavior. Unsupported or unresolved paint does not establish a foreground pass. Non-ASCII runs are not split at inferred string offsets. Native diagnostics and declared roles are evidence, not independent proof that the underlying application state is correct. The rule IDs are shared with Viewrule; the terminal-cell measurements and report schema are separate from DOM and CSS pixel measurements.

The committed captures are retained from the original prototype. The source in this draft was recovered from that work and those artifacts after the unpushed checkout became unavailable; the regeneration procedure and installed tests must be rerun before treating this draft as equivalent to that tested commit.
