import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Exercise the installed CLI using the two native captures shipped in its archive.
export async function runTuiScenario(cli, engine, output, page) {
  const example = path.join(engine, "examples/charmed-tui");
  const rules = path.join(example, "rules.json");
  const review = (capture, contract, name) =>
    cli([
      "tui",
      "--capture",
      capture,
      "--rules",
      contract,
      "--output",
      path.join(output, name),
    ]);
  const failedFile = path.join(example, "clipped.json");
  const fitFile = path.join(example, "fits.json");
  const failed = await review(failedFile, rules, "tui-clipped");
  assert.equal(failed.code, 1, failed.stderr);
  const paths = JSON.parse(failed.stdout);
  const report = JSON.parse(await readFile(paths.report, "utf8"));
  assert.equal(report.capture.source.render, "diagnostic-replay");
  assert.equal(report.findings.length, 2);
  const clipping = report.findings.find(
    (item) => item.rule === "content-clipped",
  );
  const treatment = report.findings.find(
    (item) => item.rule === "semantic-treatment",
  );
  assert.equal(clipping.target, "evidence");
  assert.equal(clipping.actual.width, 39);
  assert.equal(clipping.expected.width, 23);
  assert.deepEqual(clipping.boxes, [{ x: 14, y: 4, width: 23, height: 1 }]);
  assert.deepEqual(treatment.boxes, [{ x: 14, y: 3, width: 6, height: 1 }]);
  assert.deepEqual(treatment.actual.colors, ["#a3b1a7"]);
  assert.equal(treatment.expected, "#f18c96");
  assert.deepEqual(treatment.designRules, ["DR-021"]);
  await page.goto(pathToFileURL(paths.html).href);
  const embedded = await page
    .locator("#report-data")
    .evaluate((template) => template.content.textContent);
  assert.deepEqual(JSON.parse(embedded), report);
  for (const finding of report.findings) {
    const key = '[data-finding-id="' + finding.id + '"]';
    const row = page.locator(".finding-select" + key);
    await row.focus();
    assert.equal(
      await page.locator("#tui-inspector").getAttribute("data-finding-id"),
      finding.id,
    );
    assert.equal(
      await page.locator(".terminal-mark" + key).getAttribute("aria-pressed"),
      "true",
    );
  }
  const fit = await review(fitFile, rules, "tui-fits");
  assert.equal(fit.code, 0, fit.stderr);
  const fitReport = JSON.parse(
    await readFile(JSON.parse(fit.stdout).report, "utf8"),
  );
  assert.equal(fitReport.capture.source.render, "native");
  assert.deepEqual(fitReport.findings, []);
  assert.ok(fitReport.observations.every((item) => item.outcome === "pass"));
  for (const finding of report.findings)
    assert.ok(fitReport.observations.some((item) => item.id === finding.id));
  const missingRules = path.join(output, "tui-unknown-region.json");
  await writeFile(
    missingRules,
    JSON.stringify({
      version: 1,
      foreground: [
        {
          region: "absent-status",
          role: "failure",
          expected: treatment.expected,
        },
      ],
    }),
  );
  const missing = await review(fitFile, missingRules, "tui-unassessed");
  assert.equal(missing.code, 1, missing.stderr);
  const gap = JSON.parse(
    await readFile(JSON.parse(missing.stdout).report, "utf8"),
  );
  assert.deepEqual(
    gap.findings.map(({ outcome, boxes }) => ({ outcome, boxes })),
    [{ outcome: "unassessed", boxes: [] }],
  );
}
