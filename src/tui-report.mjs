import { readFile } from "node:fs/promises";
import Mustache from "mustache";
import { inspectionEvidence, inspectionOutcome } from "./inspection.mjs";

// Only split ASCII runs, where string offsets equal cell offsets.
function capturedLabel(rows, box) {
  if (!box) return "";
  let cursor = 0;
  let label = "";
  for (const run of rows[box.y] ?? []) {
    const start = cursor;
    cursor += run.width;
    const left = Math.max(start, box.x);
    const right = Math.min(cursor, box.x + box.width);
    if (left >= right || run.attributes?.includes("conceal")) continue;
    if (start === left && right === cursor) label += run.text;
    else if (/^[ -~]+$/.test(run.text))
      label += run.text.slice(left - start, right - start);
    else return "";
  }
  return label.trim();
}

// Project saved style declarations only. Terminal font rasterization and faint
// intensity remain presentation limits; they never feed the rule evaluator.
function runStyle(run, profile) {
  const attributes = new Set(run.attributes ?? []);
  let foreground = run.fg;
  let background = run.bg;
  if (attributes.has("reverse")) {
    foreground = run.bg ?? profile?.background;
    background = run.fg ?? profile?.foreground;
  }
  const css = [];
  if (foreground) css.push(`color:${foreground}`);
  if (background) css.push(`background-color:${background}`);
  if (attributes.has("bold")) css.push("font-weight:700");
  if (attributes.has("faint")) css.push("opacity:.65");
  if (attributes.has("italic")) css.push("font-style:italic");
  if (attributes.has("conceal")) css.push("visibility:hidden");
  const decorations = [];
  const underlineStyles = {
    underline: "solid",
    "double-underline": "double",
    "curly-underline": "wavy",
    "dotted-underline": "dotted",
    "dashed-underline": "dashed",
  };
  const underline = Object.keys(underlineStyles).find((style) =>
    attributes.has(style),
  );
  if (underline) {
    decorations.push("underline");
    css.push(`text-decoration-style:${underlineStyles[underline]}`);
    if (run.underlineColor)
      css.push(`text-decoration-color:${run.underlineColor}`);
  }
  if (attributes.has("strikethrough")) decorations.push("line-through");
  if (decorations.length)
    css.push(`text-decoration-line:${decorations.join(" ")}`);
  return css.join(";");
}

export async function renderTuiReport(report) {
  const { source, viewport, rows, profile } = report.capture;
  const formatName = (name) => name.replace(/[-_]+/g, " ");
  const present = (observation) => {
    const evidence = inspectionEvidence(observation, "cell");
    const hidden = observation.actual?.hidden === true;
    return {
      ...evidence,
      ruleLabel: formatName(observation.rule),
      observed: hidden ? "Hidden" : evidence.observed,
      outcomeLabel:
        observation.outcome === "excepted"
          ? hidden
            ? "Permitted omission"
            : "Permitted exception"
          : inspectionOutcome([observation]).shortOutcome,
    };
  };
  const { summary } = inspectionOutcome(report.observations);
  const findings = report.findings.map((finding) => ({
    ...present(finding),
    label: capturedLabel(rows, finding.boxes[0]),
  }));
  const columnInterval = Math.max(1, Math.ceil(viewport.columns / 1000)) * 10;
  const template = await readFile(
    new URL("./templates/tui-report.html", import.meta.url),
    "utf8",
  );
  return Mustache.render(template, {
    source,
    viewport,
    title: formatName(source.state),
    preview: report.capture.render?.status === "blocked",
    revision: source.revision?.slice(0, 12),
    frameStyle: [
      profile?.foreground ? `color:${profile.foreground}` : null,
      profile?.background ? `background-color:${profile.background}` : null,
    ]
      .filter(Boolean)
      .join(";"),
    rows: rows.map((runs, index) => {
      let cursor = 0;
      return {
        index,
        runs: runs.map((run) => {
          const x = cursor;
          cursor += run.width;
          return { ...run, x, style: runStyle(run, profile) };
        }),
      };
    }),
    columns: Array.from(
      { length: Math.ceil(viewport.columns / columnInterval) },
      (_, i) => ({ x: i * columnInterval }),
    ),
    findings,
    hasFindings: findings.length > 0,
    findingsSummary: inspectionOutcome(report.findings).summary,
    observations: report.observations.map(present),
    hasNativeDiagnostics: report.capture.diagnostics.length > 0,
    nativeDiagnostics: report.capture.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      regionsLabel: JSON.stringify(diagnostic.regions),
    })),
    summary,
    coverage: report.coverage,
    provenance: report.provenance,
    limitations: report.limitations,
    profile: JSON.stringify(profile),
    capabilities: JSON.stringify(report.capture.capabilities),
    hidden: report.capture.hidden,
    json: JSON.stringify(report),
  });
}
