import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Exercise the installed CLI with native calibration and application captures.
export async function runTuiScenario(cli, engine, output, page) {
  const example = path.join(engine, "examples/charmed-tui");
  const rules = path.join(example, "rules.json");
  const contract = JSON.parse(await readFile(rules, "utf8"));
  const review = (capture, expectations, name) =>
    cli([
      "charmed",
      "--capture",
      capture,
      "--rules",
      expectations,
      "--output",
      path.join(output, name),
    ]);
  const readReport = async (result) =>
    JSON.parse(await readFile(JSON.parse(result.stdout).report, "utf8"));
  const writeInput = async (name, value) => {
    const file = path.join(output, name + ".json");
    await writeFile(file, JSON.stringify(value));
    return file;
  };
  const failedFile = path.join(example, "clipped.json");
  const fitFile = path.join(example, "fits.json");
  const failedCapture = JSON.parse(await readFile(failedFile, "utf8"));
  const fitCapture = JSON.parse(await readFile(fitFile, "utf8"));

  const failed = await review(failedFile, rules, "tui-clipped");
  assert.equal(failed.code, 1, failed.stderr);
  const paths = JSON.parse(failed.stdout);
  const report = await readReport(failed);
  assert.equal(report.format, "viewrule-tui-report/v2");
  assert.equal(report.capture.source.render, "diagnostic-preview");
  assert.deepEqual(report.capture.render, { status: "blocked", preview: true });
  assert.equal(report.capture.diagnostics[0].exception, "");
  assert.equal(report.coverage.required, 8);
  assert.equal(report.coverage.assessed, 8);
  assert.equal(report.coverage.passed, 6);
  assert.equal(report.coverage.violations, 2);
  assert.equal(report.coverage.unassessed, 0);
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
  for (const finding of report.findings)
    assert.ok(
      contract.requirements.some((item) => item.id === finding.requirementId),
      "Each contracted finding identifies its independently authored requirement",
    );
  for (const digest of [
    report.provenance.captureSHA256,
    report.provenance.contractSHA256,
    report.provenance.evaluator.sha256,
    report.provenance.policySHA256,
  ])
    assert.match(digest, /^[0-9a-f]{64}$/);

  await page.goto(pathToFileURL(paths.html).href);
  const embedded = await page
    .locator("#report-data")
    .evaluate((template) => template.content.textContent);
  assert.deepEqual(JSON.parse(embedded), report);
  for (const finding of report.findings) {
    const key = '[data-finding-id="' + finding.id + '"]';
    await page.locator(".finding-select" + key).focus();
    assert.equal(
      await page.locator("#tui-inspector").getAttribute("data-finding-id"),
      finding.id,
    );
    assert.equal(
      await page.locator(".terminal-mark" + key).getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await page.locator("#tui-inspector .coordinates").textContent(),
      finding.boxes
        .map(
          ({ x, y, width, height }) =>
            `(${x}, ${y}) · ${width} × ${height} cells`,
        )
        .join("\n"),
    );
    assert.equal(
      (await page.locator("#tui-inspector .policy").textContent()).trimEnd(),
      finding.designRules.join(" ") || "None cited",
    );
  }

  // A project rule may share a native diagnostic's name without sharing its identity.
  const collision = await review(
    failedFile,
    await writeInput("tui-native-name-contract", {
      ...contract,
      requirements: [
        {
          id: "native:content-clipped:evidence",
          type: "semantic-treatment",
          region: "evidence",
          role: "evidence",
          expected: "#eeeeee",
        },
      ],
    }),
    "tui-distinct-authorities",
  );
  assert.equal(collision.code, 1, collision.stderr);
  const collisionReport = await readReport(collision);
  assert.equal(collisionReport.observations.length, 2);
  assert.equal(
    new Set(collisionReport.observations.map(({ id }) => id)).size,
    2,
  );
  assert.deepEqual(
    collisionReport.observations.map(({ authority }) => authority),
    ["project-contract", "native-enforcement"],
  );
  await page.goto(pathToFileURL(JSON.parse(collision.stdout).html).href);
  for (const finding of collisionReport.findings) {
    await page
      .locator('.finding-select[data-finding-id="' + finding.id + '"]')
      .focus();
    assert.equal(
      await page.locator("#tui-inspector").getAttribute("data-finding-id"),
      finding.id,
    );
    assert.equal(
      await page.locator("#tui-inspector .message").textContent(),
      finding.message,
    );
  }

  const fit = await review(fitFile, rules, "tui-fits");
  assert.equal(fit.code, 0, fit.stderr);
  const fitReport = await readReport(fit);
  assert.equal(fitReport.capture.source.render, "native");
  assert.deepEqual(fitReport.capture.render, {
    status: "accepted",
    preview: false,
  });
  assert.deepEqual(fitReport.findings, []);
  assert.equal(fitReport.coverage.required, 8);
  assert.equal(fitReport.coverage.assessed, 8);
  assert.equal(fitReport.coverage.passed, 8);
  assert.ok(fitReport.observations.every((item) => item.outcome === "pass"));
  for (const finding of report.findings)
    assert.ok(fitReport.observations.some((item) => item.id === finding.id));
  assert.notEqual(
    fitReport.provenance.captureSHA256,
    report.provenance.captureSHA256,
  );
  assert.notEqual(
    fitReport.provenance.evidenceId,
    report.provenance.evidenceId,
  );
  assert.equal(
    fitReport.provenance.contractSHA256,
    report.provenance.contractSHA256,
  );
  assert.equal(
    fitReport.provenance.evaluator.sha256,
    report.provenance.evaluator.sha256,
  );
  assert.ok(
    fitReport.capture.rows
      .flat()
      .some((run) => run.attributes?.includes("bold")),
    "Native text attributes survive capture without rejecting the heading",
  );

  // Native link parameters are evidence even when there is no active URL.
  const linkedCapture = structuredClone(fitCapture);
  const linkRun = linkedCapture.inspection.rows[3].find(
    (run) => run.text === "Failed",
  );
  assert.ok(linkRun);
  linkRun.link = { url: "", params: "id=recorded-link" };
  const linked = await review(
    await writeInput("tui-inert-link", linkedCapture),
    rules,
    "tui-recorded-link",
  );
  assert.equal(linked.code, 0, linked.stderr);
  const linkedReport = await readReport(linked);
  assert.deepEqual(
    linkedReport.capture.rows[3].find((run) => run.text === "Failed").link,
    linkRun.link,
  );
  await page.goto(pathToFileURL(JSON.parse(linked.stdout).html).href);
  assert.equal(await page.locator("#terminal-grid a[href]").count(), 0);

  // An exporter omitting a required region cannot reduce the review's obligations.
  const omittedCapture = structuredClone(fitCapture);
  omittedCapture.inspection.registered =
    omittedCapture.inspection.registered.filter((id) => id !== "evidence");
  omittedCapture.inspection.regions = omittedCapture.inspection.regions.filter(
    ({ id }) => id !== "evidence",
  );
  const layoutContract = {
    ...contract,
    requirements: contract.requirements.filter(
      (item) => item.type === "no-clip",
    ),
  };
  const missing = await review(
    await writeInput("tui-omitted-region", omittedCapture),
    await writeInput("tui-layout-rules", layoutContract),
    "tui-unassessed",
  );
  assert.equal(missing.code, 1, missing.stderr);
  const gap = await readReport(missing);
  assert.equal(gap.coverage.required, 7);
  assert.equal(gap.coverage.assessed, 6);
  assert.equal(gap.coverage.unassessed, 1);
  assert.deepEqual(
    gap.findings.map(({ target, outcome, boxes }) => ({
      target,
      outcome,
      boxes,
    })),
    [{ target: "evidence", outcome: "unassessed", boxes: [] }],
  );
  const empty = await review(
    fitFile,
    await writeInput("tui-no-obligations", { ...contract, requirements: [] }),
    "tui-empty",
  );
  assert.equal(empty.code, 2, "Zero required checks must not produce a pass");

  // A default/palette foreground is unresolved evidence, not inferred RGB.
  const unresolvedCapture = structuredClone(fitCapture);
  let cursor = 0;
  for (const run of unresolvedCapture.inspection.rows[3]) {
    const start = cursor;
    cursor += run.width;
    if (start >= 20 || cursor <= 14 || !run.text.trim()) continue;
    delete run.fg;
    run.unresolved = [...(run.unresolved ?? []), "foreground:default"];
  }
  const unresolved = await review(
    await writeInput("tui-unresolved-foreground", unresolvedCapture),
    rules,
    "tui-unresolved",
  );
  assert.equal(unresolved.code, 1, unresolved.stderr);
  const unresolvedReport = await readReport(unresolved);
  assert.equal(unresolvedReport.coverage.unassessed, 1);
  assert.deepEqual(
    unresolvedReport.findings.map(({ id, outcome }) => ({ id, outcome })),
    [{ id: treatment.id, outcome: "unassessed" }],
  );

  // Native application exceptions do not authorize review-contract exceptions.
  const exceptedCapture = structuredClone(failedCapture);
  const reason = "Intentional clipping in the calibration fixture.";
  exceptedCapture.inspection.render = { status: "accepted", preview: false };
  exceptedCapture.inspection.diagnostics[0].exception = reason;
  const exceptionCapture = await writeInput(
    "tui-native-exception",
    exceptedCapture,
  );
  const clippingContract = {
    ...contract,
    requirements: contract.requirements.filter(
      (item) => item.type === "no-clip" && item.region === "evidence",
    ),
  };
  const unapproved = await review(
    exceptionCapture,
    await writeInput("tui-no-review-exception", clippingContract),
    "tui-native-only-exception",
  );
  assert.equal(unapproved.code, 1, unapproved.stderr);
  assert.equal((await readReport(unapproved)).findings[0].outcome, "violation");
  const authorized = await review(
    exceptionCapture,
    await writeInput("tui-review-exception", {
      ...clippingContract,
      requirements: clippingContract.requirements.map((item) => ({
        ...item,
        exception: reason,
      })),
    }),
    "tui-explicit-exception",
  );
  assert.equal(authorized.code, 0, authorized.stderr);
  const authorizedReport = await readReport(authorized);
  assert.equal(authorizedReport.coverage.required, 1);
  assert.equal(authorizedReport.coverage.excepted, 1);
  assert.equal(authorizedReport.observations[0].outcome, "excepted");
  assert.equal(authorizedReport.observations[0].diagnostic.exception, reason);
  assert.deepEqual(authorizedReport.findings, []);
  await page.goto(pathToFileURL(JSON.parse(authorized.stdout).html).href);
  assert.equal(
    await page.locator(".observations .exception-reason").isVisible(),
    true,
    "A permitted exception's reason is visible without opening a disclosure",
  );
  assert.ok(
    (await page.locator(".observations").textContent()).includes(reason),
  );

  // Uncontracted native exceptions remain visible facts without a review verdict.
  const uncontracted = await review(
    exceptionCapture,
    await writeInput("tui-uncontracted-exception-rules", {
      ...contract,
      requirements: contract.requirements.filter(
        (item) => item.type === "no-clip" && item.region === "title",
      ),
    }),
    "tui-uncontracted-native-exception",
  );
  assert.equal(uncontracted.code, 0, uncontracted.stderr);
  const uncontractedReport = await readReport(uncontracted);
  assert.equal(uncontractedReport.coverage.required, 1);
  assert.equal(uncontractedReport.coverage.passed, 1);
  assert.equal(uncontractedReport.coverage.excepted, 0);
  assert.deepEqual(
    uncontractedReport.observations.map(
      ({ requirementId, target, outcome }) => ({
        requirementId,
        target,
        outcome,
      }),
    ),
    [{ requirementId: "title-fits", target: "title", outcome: "pass" }],
  );
  assert.deepEqual(uncontractedReport.findings, []);
  const nativeDiagnostic = exceptedCapture.inspection.diagnostics[0];
  assert.deepEqual(uncontractedReport.capture.diagnostics, [
    { ...nativeDiagnostic, authority: "charmed" },
  ]);
  await page.goto(pathToFileURL(JSON.parse(uncontracted.stdout).html).href);
  const nativeFacts = page.locator("#native-diagnostics");
  await nativeFacts.locator("summary").click();
  assert.equal(
    await nativeFacts.locator(".native-rule").textContent(),
    nativeDiagnostic.rule,
  );
  assert.equal(
    await nativeFacts.locator(".native-scope").textContent(),
    nativeDiagnostic.scope,
  );
  assert.equal(
    await nativeFacts.locator(".native-regions").textContent(),
    JSON.stringify(nativeDiagnostic.regions),
  );
  assert.equal(
    await nativeFacts.locator(".native-message").textContent(),
    nativeDiagnostic.message,
  );
  assert.equal(
    await nativeFacts.locator(".native-exception").textContent(),
    reason,
  );
  assert.equal(
    await nativeFacts.locator(".native-authority").textContent(),
    "charmed",
  );

  // Capture a real native Screen consumer, not a reconstruction in the adapter.
  const nativeFile = path.join(example, "git-browser.json");
  const nativeCapture = JSON.parse(await readFile(nativeFile, "utf8"));
  assert.equal(nativeCapture.inspection.format, "charmed-inspection/v1");
  const native = await review(
    nativeFile,
    path.join(example, "git-browser-rules.json"),
    "tui-git-browser",
  );
  assert.equal(native.code, 0, native.stderr);
  const nativeReport = await readReport(native);
  assert.match(nativeReport.capture.source.fixture, /git\/browser$/);
  assert.equal(nativeReport.capture.render.status, "accepted");
  assert.equal(nativeReport.coverage.required, 6);
  assert.equal(nativeReport.coverage.assessed, 6);
  assert.equal(nativeReport.coverage.passed, 4);
  assert.equal(nativeReport.coverage.excepted, 2);
  assert.equal(nativeReport.coverage.unassessed, 0);
  assert.deepEqual(
    nativeReport.capture.hidden,
    nativeCapture.inspection.hidden,
  );
  assert.deepEqual(nativeReport.findings, []);
  await page.goto(pathToFileURL(JSON.parse(native.stdout).html).href);
  const results = page.locator(".observations > li");
  assert.equal(await results.count(), nativeReport.observations.length);
  assert.equal(
    await page.getByRole("heading", { name: "Findings", exact: true }).count(),
    0,
  );
  for (const observation of nativeReport.observations) {
    const row = page.locator(
      '.observations > li[data-observation-id="' + observation.id + '"]',
    );
    assert.equal(await row.isVisible(), true, observation.target);
    assert.equal(
      await row.locator(".target").textContent(),
      observation.target,
    );
    assert.equal(await row.locator(".observed").isVisible(), true);
    assert.equal(await row.locator(".expected").isVisible(), true);
    if (observation.outcome === "excepted") {
      assert.equal(
        await row.locator(".outcome").textContent(),
        "Permitted omission",
      );
      assert.equal(await row.locator(".exception-reason").isVisible(), true);
      assert.equal(
        await row.locator(".exception-reason").textContent(),
        observation.diagnostic.exception,
      );
      assert.equal(await row.locator(".observed").textContent(), "Hidden");
      assert.equal(
        await row.locator(".expected").textContent(),
        observation.expected,
      );
    } else {
      assert.equal(await row.locator(".outcome").textContent(), "Pass");
      for (const [selector, value] of [
        [".observed", observation.actual],
        [".expected", observation.expected],
      ]) {
        assert.equal(
          await row.locator(selector).textContent(),
          `${value.width} × ${value.height} cells`,
        );
      }
    }
  }

  // An explicitly hidden native pane still needs a contract permitting its absence.
  const nativeContract = JSON.parse(
    await readFile(path.join(example, "git-browser-rules.json"), "utf8"),
  );
  const requiredVisible = await review(
    nativeFile,
    await writeInput("tui-required-visible-panes", {
      ...nativeContract,
      requirements: nativeContract.requirements.map((requirement) => {
        const visible = { ...requirement };
        delete visible.allowHidden;
        return visible;
      }),
    }),
    "tui-hidden-without-permission",
  );
  assert.equal(requiredVisible.code, 1, requiredVisible.stderr);
  const hiddenGap = await readReport(requiredVisible);
  assert.equal(hiddenGap.coverage.required, 6);
  assert.equal(hiddenGap.coverage.assessed, 4);
  assert.equal(hiddenGap.coverage.unassessed, 2);
  assert.equal(hiddenGap.coverage.excepted, 0);
  assert.deepEqual(
    hiddenGap.findings.map(({ target, outcome, boxes }) => ({
      target,
      outcome,
      boxes,
    })),
    [
      { target: "context", outcome: "unassessed", boxes: [] },
      { target: "details", outcome: "unassessed", boxes: [] },
    ],
  );
}
