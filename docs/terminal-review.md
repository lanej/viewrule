# Terminal review

`viewrule charmed --capture FILE --rules FILE --output DIR` evaluates an experimental, independently scoped terminal contract and writes a standalone `index.html` and `report.json`. The output directory must be new. Exit codes are 0 for satisfied or explicitly excepted requirements, 1 for violations or unassessed requirements, and 2 for invalid input or command failure.

The [Charmed example](../examples/charmed-tui/README.md) includes a rejected/repaired calibration pair and a capture of Charmed's actual Git browser. Its exporter uses `tui.Screen.InspectFrame` or `story.Inspect`; it does not reinterpret screenshots or emulate a terminal.

## Ownership

Charmed owns native rendering, grapheme widths, allocated regions, measured content sizes, hidden-region reasons, and layout diagnostics. Its inspection API shares the measurement and composition path used by strict rendering. A rejected attempt retains the original diagnostic and a separately identified preview without changing exceptions or approving a frame.

`src/tui-charmed.mjs` validates and normalizes that producer's facts. `src/tui-review.mjs` evaluates independent requirements. Browser and terminal findings share `InspectionFinding` and the `inspectionEvidence`/`inspectionOutcome` report model; each surface retains its own geometry and capture renderer. The HTML inspector presents saved evidence and never recomputes the verdict or measures the replay's DOM.

The command imports evidence files. Applications do not depend on Node or Viewrule at runtime. Browser contracts, reports, `.ui-review/latest.json`, feedback, and verification remain unchanged; a terminal report cannot satisfy a browser obligation or reuse a browser approval.

## Capture and capabilities

The version 2 input envelope contains `source`, `profile`, and a native `inspection` with format `charmed-inspection/v1`. Source records identify the application, fixture/state, application revision, Charmed revision, and exporter name/version/source revision separately. The profile names the theme and may record its terminal foreground/background defaults for presentation.

Native inspection records a viewport, registered and visible regions, explicit omissions, original diagnostics, accepted/blocked status, and saved cell runs. Bounds use zero-based, half-open terminal cells. Runs preserve native grapheme widths, opaque RGB, style attributes, and inert hyperlink metadata. Default and palette-dependent colors remain explicitly unresolved. A blocked attempt's rows are a diagnostic preview, never an accepted native frame.

The producer declares its width, foreground, background, attribute, and hyperlink capabilities. This adapter accepts Unicode grapheme measurements and RGB-or-unresolved paint. It rejects invalid bounds, duplicate identities, contradictory native render status, and unsafe control text. It does not infer widths from JavaScript string offsets for non-ASCII runs.

## Independent required coverage

A terminal contract has version 2, a required scope, and at least one authored requirement. The scope binds application, fixture, state, theme, and viewport. A different scope leaves its requirements unassessed. An empty requirement list is invalid; an omitted required region is unassessed even when no foreground check mentions it. Requirements are not derived from whatever regions happen to appear in the capture.

```json
{
  "version": 2,
  "scope": {
    "application": "viewrule-calibration",
    "fixture": "failed-refresh",
    "state": "failed-refresh",
    "theme": "sage-midnight",
    "viewport": { "columns": 56, "rows": 7 }
  },
  "requirements": [
    { "id": "evidence-fits", "type": "no-clip", "region": "evidence" },
    {
      "id": "failure-foreground",
      "type": "semantic-treatment",
      "region": "status",
      "role": "failure",
      "expected": "#f18c96"
    }
  ]
}
```

`no-clip` compares measured content with the allocated region and requires consistent native clipping evidence. `allowHidden: true` permits an explicitly hidden region with a recorded reason; it never permits an absent region. An `exception` string permits a native clipping exception only when the independent contract contains that exact reason. A native exception alone does not satisfy the requirement. Unexcepted native blocking diagnostics remain failures even if the contract omits a matching layout check.

`semantic-treatment` checks the foreground on visible ink in the declared region. Its role and expected color come from the contract. Missing paint, unsupported faint/concealed/blinking ink, missing visible text, or unresolved partial grapheme boundaries remain unassessed. Reverse uses the captured background as the visible foreground when that paint is resolved. A known mismatch remains a violation even if other cells are unresolved.

These checks cite DR-006/DR-007 for clipping and DR-021 for the declared foreground contract. A passing assertion does not prove that the intended role, visual scope, emphasis, grouping, keyboard behavior, or contrast is appropriate. Required observations and native blockers remain distinct from broader design-policy coverage.

## Review result and provenance

`viewrule-tui-report/v2` contains the normalized capture, exact contract, all observations, actionable findings, and required/assessed/passed/violated/unassessed/excepted counts. The HTML shows every check's target, outcome, and observed/expected evidence by default. Permitted omissions and exceptions include their native reason beside the result; they are not presented as passes. Actionable findings appear separately when present. The local inspector and downloaded JSON retain the same finding identity, requirement, outcome, expected/actual values, and cell bounds. Native exception reasons and their authority remain visible.

Finding identity depends on the scoped requirement, target, and authority, so a repaired observation retains its identity and a native diagnostic cannot collide with a project requirement. Evidence identity separately hashes the capture, contract, evaluator files/version, and design policy; the result retains the applicable policy text. Changing expected values changes the contract/evidence hashes without disguising the target as a new finding. These hashes identify the reviewed inputs; they are not cryptographic attestation of the application's runtime or permission to reuse an approval.

The HTML preserves cell allocation and projects recorded styles into a dark preview. Browser fonts, default paint, and faint intensity are approximations; hyperlinks and blink remain inert. The report does not certify physical glyph metrics or run interactive keyboard/resize scenarios. See the example for reproducible native capture and the installed regression scenario.
