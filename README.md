# <img src="docs/brand/viewrule-logo.png" alt="" width="64" height="64"> Viewrule

**Make design intent explicit. Verify it against the interface people actually use.**

Viewrule gives coding agents a design guide, project-owned constraints, and a local
review engine. It measures a running web UI in Chromium, explains failures with
evidence and design-rule references, and preserves human feedback across revisions.

The agent implements and repairs the UI. **Viewrule measures what can be measured;
people decide what good design means for the task.**

[Explore the live example](https://lanej.github.io/viewrule/) ·
[Browse the design rules](docs/design-rules.md) ·
[Read the design guide](skills/viewrule/guide/v1/index.md) ·
[See the CLI reference](docs/ui-review.md)

> **Status:** Experimental, current prerelease **v0.12.0** via
> [GitHub Releases](https://github.com/lanej/viewrule/releases/tag/v0.12.0).
> No npm registry publication. Requires Node.js 22.18+ and npm.
> Linux runs in CI; macOS and Windows are not yet validated.

## The problem

A screen can look polished and still make its primary task harder.

- A larger viewport shows more empty space, not more useful evidence.
- A comparison hides the alternatives, context, or units needed to decide.
- Related values drift apart; equal-priority items get unequal emphasis.
- Colors and containers suggest meanings that the underlying state does not support.
- A review screenshot looks acceptable when scaled down, concealing clipping and
  unreadable details at native resolution.

“Make it cleaner” is not a reproducible instruction. **“Keep eight complete carrier
rows visible at desktop width, with their labels and units intact”** is a testable
contract. Viewrule exists to make that distinction operational.

## The model: guidance, policy, contract, evidence

| Layer | What it establishes | Source of authority |
| --- | --- | --- |
| **Guide** | Patterns worth considering before implementation: decision context, disclosure, action lists, graphical perception | [Versioned design guide](skills/viewrule/guide/v1/index.md) |
| **Design policy** | Named principles for meaning, interaction, composition, and color scope (`DR-001–DR-021) | [Canonical rules](docs/design-rules.md) |
| **Application contract** | Which pages, states, viewports, elements, and measurable limits matter *here* | The application's `.ui-review/` configuration and rule files |
| **Evidence** | What the running interface actually rendered, what passed, what failed, and what was not assessed | Local Chromium captures, source diagnostics, and HTML/JSON reports |
| **Judgment** | Whether the result supports the real task and is approved | Explicit human review and feedback |

A theme defines semantic tokens; a component library implements controls and layouts;
Viewrule checks the resulting task-specific composition. It is **not** a theme, a
component library, a universal aesthetic score, or a substitute for user research.

### One review loop

```mermaid
flowchart TD
    A["Task and decision"] --> B["Consult relevant guidance"]
    B --> C["Inspect the effective contract"]
    C --> D["Implement in the app's own components and tokens"]
    D --> E["Capture real pages, states, and viewports"]
    E --> F["Measure rules and inspect native-resolution evidence"]
    F --> G{"Meets the task?"}
    G -- "No" --> H["Repair the UI"]
    H --> E
    G -- "Yes" --> I["Record human feedback or approval"]
```

Different layouts can satisfy the same contract. A green check does not establish
design quality outside the requirements actually tested.

## Explore the examples

**[Parcel desk — complete reference application](https://lanej.github.io/viewrule/app/)**

A synthetic shipping workspace with search, filters, charts, expandable details,
carrier comparisons, and a deliberate-violation Design lab. It demonstrates how
individual rules work together in a complete task. No live shipment data is used.

**[Good / bad pattern gallery](https://lanej.github.io/viewrule/examples/)**

Paired examples hold the task and data constant while changing a design property.
For deeper cases, inspect the [decision surface](docs/examples/decision.html),
[composition experiments](docs/examples/composition.html), and
[screenshot-informed pattern review](docs/examples/pattern-review.html).

The examples are references, **not** universal templates. Their expected findings,
fixture data, and verification limits are documented alongside them.

## Get started

Viewrule is designed for coding agents, but the **CLI is the supported execution
boundary**. Codex, Claude Code, other agents, and CI use the same engine and
`.ui-review/` contract. There is no Viewrule model service or API key.

### Codex and Agent Skills hosts

Install the **entire** [`skills/viewrule/`](skills/viewrule/SKILL.md) directory into
`~/.agents/skills/viewrule/` or your application's `.agents/skills/viewrule/`.
The portable skill includes the shared workflow, offline guide, and a pinned,
checksum-verified engine installer. It does not install anything merely by being
discovered.

Then ask the agent:

```text
$viewrule set up this application for UI review
$viewrule review the carrier comparison and preserve eight visible alternatives
```

[Full installation and setup instructions](docs/agents.md), including how the
launcher resolves the application root and requests explicit setup.

### Claude Code

Install the marketplace plugin, then initialize it in the application repository:

```text
/plugin marketplace add lanej/viewrule
/plugin install viewrule@viewrule
/reload-plugins
/viewrule:setup
```

Use `/viewrule:review` to inspect a screen, `/viewrule:add-rule` to add a scoped
constraint, and `/viewrule:feedback` to record an actual review. Claude's plugin
uses the shared workflows and CLI; it does not own independent measurement logic.
Conversational stops are not blocked.

[Claude plugin instructions](plugins/claude-code/README.md) ·
[Optional Git gates](docs/git-gates.md)

### Standalone CLI or CI

Download **`viewrule-0.12.0.tgz`** and **`SHA256SUMS`** from the
[v0.12.0 release](https://github.com/lanej/viewrule/releases/tag/v0.12.0).
Verify the archive before installation:

```sh
# Linux; on macOS use: shasum -a 256 -c SHA256SUMS
sha256sum -c SHA256SUMS
npm install --global ./viewrule-0.12.0.tgz
viewrule install-browser
viewrule --version
```

The browser install is explicit. Linux CI environments that need system
dependencies can run `viewrule install-browser --with-deps`. The package is not
published to npm. To exercise the fixtures from a source checkout, use
`npm ci && npm run browser:install && npm run demo`.

### First review in an application

Start your application's development server normally. In its repository:

```sh
viewrule init --preset analytical
# Edit .ui-review/config.json and .ui-review/rules.json for your app.
viewrule contract
# Use the actual URL printed by your running app (port shown here is an example).
export APP_URL="http://localhost:5173"
viewrule check --url "$APP_URL"
```

- `init` generates starter configuration without overwriting existing files.
  The **baseline** preset is less opinionated; **analytical** adds comparison
  constraints. Neither is a design certification.
- `contract` displays the effective rules **before** implementation or review.
- `check` captures the declared pages, states, and CSS-pixel viewports, evaluates
  configured requirements, and prints paths to the local HTML and JSON reports.
- Open the HTML report and inspect relevant **full-resolution detail tiles**, not
  only the scaled overview. The engine cannot prove they were examined.

Viewrule does **not** start the application server. Set `APP_URL` to the actual
running address or use `VIEWRULE_BASE_URL`. Commit calibrated configuration,
but keep local run artifacts and authentication state out of Git.

[Detailed setup and configuration](docs/ui-review.md) ·
[Worktree isolation](docs/worktrees.md)

## Write a rule that protects the task

Suppose the primary task is to compare carrier offers without scrolling. Add this
object to the array in `.ui-review/rules.json`, using your application's real
selectors, pages, and viewport names:

```json
{
  "id": "carrier-rows-visible",
  "type": "visible-count",
  "selector": "[data-testid=carrier-table] tbody tr",
  "min": 8,
  "pages": ["main"],
  "viewports": ["desktop"],
  "severity": "error",
  "reason": "Compare eight complete carriers together without scrolling.",
  "designRules": ["DR-006"]
}
```

The requirement is deliberately scoped: eight rows are not a global default.
The selector identifies the evidence, `min` defines a falsifiable boundary,
`severity` determines enforcement, and `designRules` explains *why* the rule
exists. Use a `comparison-set` rule when identities must survive across viewports.

Preview new rules before adding them:

```sh
viewrule schema --type visible-count
viewrule add-rule --rule rule.json --dry-run
```

New rules do not silently replace project rules with the same ID. Reports preserve
the evaluated contract so changing a threshold is distinguishable from repairing
the application.

[Rule authoring](docs/rule-authoring.md) ·
[Full schema and rule reference](docs/ui-review.md#rules)

## What gets checked

| Concern | Examples of evidence | Important limit |
| --- | --- | --- |
| **Layout & relationships** | Clipping, overlap, peer alignment, spacing rhythm, element presence | Requires the relevant elements and peer relationships to be declared |
| **Comparison & density** | Visible item counts and identities, text separation, viewport-growth yield, bounded empty space | Counts and occupied area do not establish useful information by themselves |
| **Visual semantics** | Declared style/attribute consistency, text and SVG geometry | Correct color and containment meaning still needs human assessment |
| **Interaction & resilience** | Configured page states/checkpoints, control bounds, content variation | Not every behavioral property is natively measurable |
| **Accessibility** | Automatically detectable axe findings | Automated accessibility tests do not replace manual review |
| **Source** | Optional Impeccable diagnostics via `viewrule lint` | Source diagnostics do not satisfy rendered-evidence review |
| **Capture integrity** | Native-resolution overview and detail coverage | A complete capture is not proof of human inspection |

A finding includes the rule, selector or location, observed versus expected value,
reason, and relevant DR IDs. Unassessed requirements remain explicit rather than
being treated as passes.

The design policy spans **graphical integrity (DR-001–008)**, **interaction and
resilience (DR-009–016)**, **measured composition (DR-017–020)**, and **color and
containment scope (DR-021)**. A policy principle is not automatically an executable
check; applications must declare measurable boundaries.

[Canonical design rules](docs/design-rules.md) ·
[Detection coverage and limitations](docs/ui-review-enforcement.md) ·
[Defaults and presets](docs/defaults.md)

## Review, compare, and retain evidence

The engine keeps a local HTML report, machine-readable JSON, captured screenshots,
and provenance tied to the policy and application inputs. Use the commands for
distinct jobs:

| Task | Command | Meaning |
| --- | --- | --- |
| Inspect a running UI | `viewrule check --url "$APP_URL"` | Full configured review |
| Reuse verified unchanged work | `viewrule check --incremental` | Opt-in, dependency-aware reuse; never silently invents fresh evidence |
| Recheck everything | `viewrule check --full` | Force fresh capture |
| Explain selective work | `viewrule plan --incremental` | Read-only planning and invalidation diagnostics |
| Compare saved reviews | `viewrule compare --before BEFORE/report.json --after AFTER/report.json --output comparison` | Portable before/after evidence and measured deltas |
| Inspect source only | `viewrule lint --target src` | Advisory source findings; no browser |
| Remove disposable history | `viewrule prune --dry-run` / `viewrule prune` | Preview or apply bounded cleanup |

Incremental reuse requires explicit dependency scopes, a nonsecret environment
identity, a maximum evidence age, and intact passing artifacts. Shared changes
invalidate dependents; a complete report must still cover required obligations.
The default retention policy bounds disposable history while preserving approved
references. Pass `--url` on incremental checks too, or set `VIEWRULE_BASE_URL`,
when the application does not configure a base URL.

[Incremental review](docs/incremental-review.md) ·
[Saved comparisons](docs/saved-comparisons.md) ·
[Evidence storage](docs/evidence-storage.md)

### Feedback is a separate authority

Review the actual report first. Then record feedback *against that report*:

```sh
viewrule feedback --report .ui-review/runs/RUN/report.json \
  --decision adjust --note 'Keep eight complete carrier rows visible on desktop.'
# After preparing the complete single-rule object in rule.json:
viewrule learn --feedback FEEDBACK_ID --rule rule.json
```

`learn` validates a supplied rule and connects it to the feedback; it **does not**
invent a threshold from prose. A human can instead approve a specific report with
`--decision approve`. Approval retains the reviewed evidence but does not excuse
failed automated checks. The agent must not self-approve or weaken requirements
merely to obtain a passing result.

[Feedback and approval lifecycle](docs/ui-review.md#feedback-loop)

### Delivery gates

| Exit | Meaning |
| --- | --- |
| `0` | Configured error checks passed; warnings and unassessed requirements may remain |
| `1` | A required check or capture failed |
| `2` | Invalid usage, setup, or configuration |

`viewrule verify` checks existing evidence without launching a browser.
Optional `pre-commit` and `pre-push` commands also verify saved evidence against
the relevant Git changes; they are **not** installed automatically.
For a required merge gate, run the full browser review in application CI.

[Git gates and verification](docs/git-gates.md)

## Architecture and boundaries

```text
Codex / Claude Code / other agent / CI
                │
           Viewrule CLI
                │
   Project contract + design policy
                │
     Chromium + source providers
                │
   Measurements, captures, reports
                │
       Human feedback / approval
```

The CLI is a local Node.js program using Playwright/Chromium, Ajv for contract
validation, axe for browser accessibility findings, and optional Impeccable source
checks. Reports and state are local files; no hosted Viewrule service, database,
model dependency, or telemetry is required. The reviewed application can make its
own network requests, and the agent host may use its normal model service.
`src/` is internal; **the CLI is the integration API**.

Viewrule owns its engine, design policy, rule schema, reports, and agent integrations.
Applications own route selection, data fixtures, selectors, thresholds, and approvals.
User-local preferences remain separate. See [architecture](docs/architecture.md)
and [security and artifact privacy](SECURITY.md).

## Limits worth keeping visible

- A **pass is scoped evidence**, not proof of usability, semantic accuracy, chart
  truth, task success, or WCAG conformance.
- Large-screen density is a **task-relative proxy**. Stretching boxes can increase
  coverage without increasing information; finite tasks may legitimately have space
  left over.
- Browser inspection preserves original-resolution detail but cannot infer whether
  an agent or person inspected it, or whether a status/message is substantively true.
- A rule can only enforce requirements represented in the configured pages, states,
  selectors, and measurements. Unknown dependencies and incomplete captures must
  not be presented as verified.

The [analytical benchmark](benchmarks/analytical/README.md) reports synthetic cases
and detector outcomes, not general agent efficacy. See the
[roadmap](ROADMAP.md) for unimplemented capabilities.

## Documentation

| Need | Start here |
| --- | --- |
| Design rationale and examples | [Design rules](docs/design-rules.md) · [Guide](skills/viewrule/guide/v1/index.md) · [Pattern gallery](docs/design-examples.md) |
| Installation and compatibility | [Agent integration](docs/agents.md) · [Claude Code](plugins/claude-code/README.md) · [Lifecycle](docs/lifecycle.md) |
| Configuration, rules, and checks | [Manual](docs/ui-review.md) · [Enforcement coverage](docs/ui-review-enforcement.md) · [Rule authoring](docs/rule-authoring.md) |
| Composition and UI relationships | [Component relationships](docs/component-relationships.md) · [Text legibility](docs/text-legibility.md) · [Design principles](docs/design-principles.md) |
| Evidence, feedback, and delivery | [Comparison](docs/saved-comparisons.md) · [Incremental review](docs/incremental-review.md) · [Git gates](docs/git-gates.md) |
| Context and adjacent tools | [Architecture](docs/architecture.md) · [Tool comparison](docs/comparison.md) · [Roadmap](ROADMAP.md) |

## Contributing

Use `npm ci`, `npm run format`, and `npm run check` for local preflight.
The repository's CI also runs the installed-package browser workflow,
analytical benchmark, and site build. Document observable behavior, evidence,
and unassessed boundaries without claiming agent judgment or human approval.

Read [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md), and
[REVIEW.md](REVIEW.md) before changing engine behavior or rule semantics.

MIT licensed. [Security policy](SECURITY.md).
