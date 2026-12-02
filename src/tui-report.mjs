import { readFile } from "node:fs/promises";
import Mustache from "mustache";

// Only split ASCII runs, where string offsets equal cell offsets.
function capturedLabel(rows, box) {
  if (!box) return "";
  let cursor = 0;
  let label = "";
  for (const run of rows[box.y]) {
    const start = cursor;
    cursor += run.width;
    const left = Math.max(start, box.x);
    const right = Math.min(cursor, box.x + box.width);
    if (left >= right) continue;
    if (start === left && right === cursor) label += run.text;
    else if (/^[ -~]+$/.test(run.text))
      label += run.text.slice(left - start, right - start);
    else return "";
  }
  return label.trim();
}

export async function renderTuiReport(report) {
  const { source, viewport, rows } = report.capture;
  const formatName = (name) => name.replace(/[-_]+/g, " ");
  const present = (observation) => ({
    ...observation,
    ruleLabel: formatName(observation.rule),
  });
  const counts = new Map();
  for (const { outcome } of report.observations)
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  const summary = [
    ["violation", "violation", "violations"],
    ["unassessed", "unassessed", "unassessed"],
    ["excepted", "exception", "exceptions"],
    ["pass", "pass", "passes"],
  ]
    .filter(([key]) => counts.has(key))
    .map(([key, singular, plural]) => {
      const count = counts.get(key);
      return count + " " + (count === 1 ? singular : plural);
    })
    .join(" · ");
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
    replay: source.render === "diagnostic-replay",
    revision: source.revision.slice(0, 12),
    rows: rows.map((runs, index) => {
      let cursor = 0;
      return {
        index,
        runs: runs.map((run) => {
          const x = cursor;
          cursor += run.width;
          return { ...run, x };
        }),
      };
    }),
    columns: Array.from(
      { length: Math.ceil(viewport.columns / columnInterval) },
      (_, i) => ({ x: i * columnInterval }),
    ),
    findings,
    observations: report.observations.map(present),
    summary,
    json: JSON.stringify(report),
  });
}
