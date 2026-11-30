import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

// Compare the report overlay against the original PNG in page coordinates.
function assertScaledBox(box, imageBox, rawBox, width, height, label) {
  const scaleX = imageBox.width / width,
    scaleY = imageBox.height / height;
  const expected = {
    x: imageBox.x + rawBox.x * scaleX,
    y: imageBox.y + rawBox.y * scaleY,
    width: rawBox.width * scaleX,
    height: rawBox.height * scaleY,
  };
  for (const [dimension, value] of Object.entries(expected))
    assert.ok(
      Math.abs(box[dimension] - value) < 1,
      `${label} ${dimension}: ${box[dimension]} vs ${value}`,
    );
}

// The installed regression and focused source check share these exact assertions.
export async function runCompositionScenario({
  cli,
  baseURL,
  project,
  rulesPath,
  exampleDirectory,
  repository,
  env,
  evidenceDirectory = path.join(repository, "dist/composition-evidence"),
}) {
  // Four declared composition relationships share one baseline and one
  // controlled counterexample each, exercised through the supplied CLI.
  const compositionRules = JSON.parse(
    await readFile(
      path.join(exampleDirectory, "composition-rules.json"),
      "utf8",
    ),
  );
  const compositionConfig = JSON.parse(
    await readFile(
      path.join(exampleDirectory, "composition-config.json"),
      "utf8",
    ),
  );
  Object.assign(compositionConfig, { baseURL, sourcePaths: ["src"] });
  await writeFile(rulesPath, JSON.stringify(compositionRules));
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify(compositionConfig),
  );
  const compositionCheck = await cli(["check"]);
  assert.equal(
    compositionCheck.code,
    1,
    compositionCheck.stderr || compositionCheck.stdout,
  );
  const compositionReportFile = JSON.parse(compositionCheck.stdout).report;
  const compositionReport = JSON.parse(
    await readFile(compositionReportFile, "utf8"),
  );
  const compositionEvidence = evidenceDirectory;
  await mkdir(compositionEvidence, { recursive: true });
  await cp(
    path.dirname(compositionReportFile),
    path.join(compositionEvidence, "report"),
    { recursive: true },
  );
  for (const capture of compositionReport.pages) {
    const [family, quality] = capture.name.split("-");
    const expected =
      quality === "bad" &&
      (family !== "economy" || capture.viewport.name === "wide")
        ? [`composition-${family === "economy" ? "growth" : family}`]
        : [];
    assert.deepEqual(
      [...new Set(capture.findings.map((finding) => finding.rule))],
      expected,
      JSON.stringify(capture.findings),
    );
    const measured = capture.metrics.composition;
    if (family === "alignment") {
      assert.equal(
        measured.find((entry) => entry.rule === "composition-alignment")
          .maxResidual,
        quality === "good" ? 0 : 24,
      );
    } else if (family === "rhythm") {
      const rhythm = measured.find(
        (entry) => entry.rule === "composition-rhythm",
      );
      assert.deepEqual(rhythm.gaps, quality === "good" ? [12, 12] : [12, 36]);
      assert.equal(rhythm.coefficientOfVariation, quality === "good" ? 0 : 0.5);
    } else if (family === "balance") {
      const balance = measured.find(
        (entry) => entry.rule === "composition-balance",
      );
      assert.ok(
        quality === "good"
          ? balance.coefficientOfVariation < 0.001
          : balance.coefficientOfVariation > 0.29,
      );
      assert.equal(
        measured.find((entry) => entry.rule === "composition-peer-type")
          .coefficientOfVariation,
        0,
      );
    } else {
      const growth = capture.metrics.growth[0];
      assert.deepEqual(growth.keys.slice(0, 3), ["AL-104", "BI-208", "CE-312"]);
      assert.equal(
        growth.keys.length,
        quality === "good" && capture.viewport.name === "wide" ? 6 : 3,
      );
      if (capture.viewport.name === "wide") {
        assert.equal(growth.comparison.referenceCount, 3);
        assert.deepEqual(growth.comparison.lostKeys, []);
        assert.equal(growth.comparison.referenceArea, 686 * 336);
        assert.equal(growth.area, 1166 * 336);
        assert.equal(growth.comparison.areaGrowth, 480 / 686);
        assert.equal(
          growth.comparison.yield,
          quality === "good" ? 686 / 480 : 0,
        );
      }
      const chrome = measured.find(
        (entry) => entry.rule === "composition-chrome",
      );
      assert.ok(chrome.valid && chrome.ratio < 0.45);
    }
  }
  // The DR-021 gallery carries the same metadata on accepted and rejected
  // treatments. The authored role policy and measured CSS are separate.
  const semanticRules = JSON.parse(
    await readFile(
      path.join(exampleDirectory, "semantic-treatment-rules.json"),
      "utf8",
    ),
  );
  // A required target that vanished still needs an addressable finding.
  semanticRules.push({
    ...semanticRules[0],
    id: "absent-semantic-target",
    pages: ["semantic-missing"],
    selector: ".missing-semantic-target",
  });
  await writeFile(rulesPath, JSON.stringify(semanticRules));
  await writeFile(
    path.join(project, "semantic-missing-checkpoint.mjs"),
    `export default async function ({ page }) {
      await page.evaluate(() => {
        const carriers = document.querySelectorAll('.scope-good .scope-carrier');
        carriers[0].removeAttribute('data-semantic-role');
        carriers[1].setAttribute('data-treatment', 'unknown');
        carriers[2].setAttribute('data-treatment', 'tinted-pill');
        Object.assign(carriers[2].style, {
          color: 'rgb(237, 191, 132)',
          backgroundColor: 'rgb(73, 52, 38)',
          borderRadius: '5px',
          paddingLeft: '7px',
          paddingRight: '7px'
        });
        document.querySelector('[data-case="compound-one-hue"] .scope-good .scope-value').style.display = 'none';
      });
    }`,
  );
  const semanticPath =
    "/examples/composition.html?rule=DR-021&mode=semantic-treatment&quality=";
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      accessibility: false,
      pages: [
        {
          name: "semantic-good",
          path: semanticPath + "good",
          ready: "#composition-examples[data-ready]",
        },
        {
          name: "semantic-bad",
          path: semanticPath + "bad",
          ready: "#composition-examples[data-ready]",
        },
        {
          name: "semantic-missing",
          path: semanticPath + "good",
          ready: "#composition-examples[data-ready]",
          checkpoints: [
            {
              name: "missing-declaration",
              setup: "semantic-missing-checkpoint.mjs",
            },
          ],
        },
      ],
      viewports: [compositionConfig.viewports[1]],
    }),
  );
  const semanticCheck = await cli(["check"]);
  assert.equal(
    semanticCheck.code,
    1,
    semanticCheck.stderr || semanticCheck.stdout,
  );
  const semanticReportFile = JSON.parse(semanticCheck.stdout).report;
  const semanticReport = JSON.parse(await readFile(semanticReportFile, "utf8"));
  const semanticDirectory = path.join(
    compositionEvidence,
    "semantic-treatment-report",
  );
  await cp(path.dirname(semanticReportFile), semanticDirectory, {
    recursive: true,
  });
  for (const capture of semanticReport.pages) {
    const measurements = capture.metrics.semanticTreatments;
    const evaluation = capture.metrics.evaluations.find(
      (entry) => entry.rule === "composition-semantic-treatment",
    );
    assert.equal(
      measurements.length,
      capture.name === "semantic-missing" ? 7 : 6,
    );
    assert.equal(
      new Set(measurements.map((entry) => entry.observationId)).size,
      measurements.length,
    );
    const coverage = capture.designCoverage.find(
      (entry) => entry.id === "DR-021",
    );
    assert.equal(coverage.enforcement, "review");
    if (capture.name === "semantic-good") {
      assert.deepEqual(capture.findings, []);
      assert.equal(evaluation.status, "checked");
      assert.ok(measurements.every((entry) => entry.passed && entry.permitted));
      assert.equal(coverage.status, "checks-passed");
    } else {
      assert.ok(capture.findings.length);
      assert.ok(
        capture.findings.every(
          (entry) =>
            measurements.some(
              (measurement) =>
                measurement.observationId === entry.observationId &&
                measurement.rule === entry.rule,
            ) &&
            entry.identity &&
            entry.designRules.includes("DR-021"),
        ),
      );
      assert.equal(coverage.status, "findings");
      if (capture.name === "semantic-bad") {
        assert.equal(evaluation.status, "checked");
        assert.ok(
          capture.findings.every((entry) => entry.outcome === "violation"),
        );
        assert.ok(
          measurements.every(
            (entry) => entry.permitted && entry.passed === false,
          ),
        );
        assert.ok(
          measurements.some((entry) =>
            entry.styles.some(
              (style) =>
                style.property === "background-color" &&
                !style.allowed.includes(style.actual),
            ),
          ),
        );
        assert.ok(
          measurements
            .find((entry) => entry.treatment === "compound-pill")
            .styles.some(
              (style) =>
                style.element.includes("scope-key") &&
                style.property === "color" &&
                !style.allowed.includes(style.actual),
            ),
        );
      } else {
        assert.equal(evaluation.status, "unassessed");
        assert.ok(
          measurements.some(
            (entry) => entry.role === null && entry.status === "unassessed",
          ),
        );
        assert.ok(
          measurements.some(
            (entry) =>
              entry.treatment === "unknown" && entry.status === "unassessed",
          ),
        );
        const disallowed = measurements.find(
          (entry) => entry.permitted === false,
        );
        assert.equal(disallowed.passed, false);
        assert.ok(
          disallowed.styles.every((style) =>
            style.allowed.includes(style.actual),
          ),
          "Even correctly rendered styling must fail if the role forbids it",
        );
        const compound = measurements.find(
          (entry) => entry.treatment === "compound-pill",
        );
        assert.ok(compound.parts.some((part) => part.matched === 0));
        const compoundFindings = capture.findings.filter(
          (entry) => entry.observationId === compound.observationId,
        );
        // The same owner has the wrong child count and a missing required part.
        assert.deepEqual(
          new Set(compoundFindings.map((entry) => entry.outcome)),
          new Set(["violation", "unassessed"]),
        );
        assert.ok(
          compoundFindings.every((entry) => entry.element === compound.element),
        );
        const absent = capture.findings.find(
          (entry) => entry.rule === "absent-semantic-target",
        );
        assert.equal(absent.outcome, "unassessed");
        assert.equal(absent.box, null);
      }
    }
  }

  // Peer inference is advisory discovery, not an implicit rule. The rejected
  // form exposes a same-row control offset without any authored selector; the
  // accepted counterpart aligns the same three controls.
  await writeFile(rulesPath, "[]");
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      pages: [
        {
          name: "peer-inference-good",
          path: "/examples/peer-inference.html?quality=good",
          ready: "#peer-inference-example[data-ready]",
        },
        {
          name: "peer-inference-bad",
          path: "/examples/peer-inference.html?quality=bad",
          ready: "#peer-inference-example[data-ready]",
        },
      ],
      viewports: [compositionConfig.viewports[0]],
    }),
  );
  const peerInferenceCheck = await cli(["check"]);
  assert.equal(
    peerInferenceCheck.code,
    0,
    peerInferenceCheck.stderr || peerInferenceCheck.stdout,
  );
  const peerInferenceReportFile = JSON.parse(peerInferenceCheck.stdout).report;
  const peerInferenceReport = JSON.parse(
    await readFile(peerInferenceReportFile, "utf8"),
  );
  await cp(
    path.dirname(peerInferenceReportFile),
    path.join(compositionEvidence, "peer-inference-report"),
    { recursive: true },
  );
  const peerInferenceHTML = await readFile(
    path.join(path.dirname(peerInferenceReportFile), "index.html"),
    "utf8",
  );
  assert.match(peerInferenceHTML, /Show\s+inferred structure/);
  assert.match(peerInferenceHTML, /Inferred 1 · DR-017/);
  assert.match(peerInferenceHTML, /peer-anchor-guide/);
  assert.match(peerInferenceHTML, /peer-member-outline/);
  assert.match(peerInferenceHTML, /Δ [-+]?\d+\.\dpx/);
  assert.match(peerInferenceHTML, /href="capture-2\.png"/);
  for (const capture of peerInferenceReport.pages) {
    assert.deepEqual(capture.findings, []);
    const candidates = capture.metrics.peerInference;
    if (capture.name === "peer-inference-bad") {
      assert.equal(candidates.length, 1, JSON.stringify(candidates));
      const [candidate] = candidates;
      assert.equal(candidate.kind, "form-control-alignment");
      assert.equal(candidate.controls.length, 3);
      assert.ok(candidate.maxResidual > 10);
      assert.deepEqual(candidate.designRules, ["DR-017"]);
      assert.match(candidate.suggestion, /materialize a scoped DR-017 rule/);
    } else {
      assert.deepEqual(candidates, []);
    }
  }

  // An overflowing page has a wider full-page PNG than its CSS viewport.
  // Reproduce the escaped overlay-coordinate mismatch without changing the
  // inferred relationship or concealing the independent overflow finding.
  await writeFile(
    path.join(project, "peer-overflow-checkpoint.mjs"),
    `export default async function ({ page }) {
      await page.evaluate(() => { document.documentElement.style.minWidth = '1200px'; });
    }`,
  );
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      pages: [
        {
          name: "peer-inference-overflow",
          path: "/examples/peer-inference.html?quality=bad",
          ready: "#peer-inference-example[data-ready]",
          checkpoints: [
            { name: "overflow", setup: "peer-overflow-checkpoint.mjs" },
          ],
        },
      ],
      viewports: [compositionConfig.viewports[0]],
    }),
  );
  const overflowCheck = await cli(["check"]);
  assert.equal(
    overflowCheck.code,
    1,
    overflowCheck.stderr || overflowCheck.stdout,
  );
  const overflowReportFile = JSON.parse(overflowCheck.stdout).report;
  const overflowReport = JSON.parse(await readFile(overflowReportFile, "utf8"));
  const [overflowCapture] = overflowReport.pages;
  assert.deepEqual(
    overflowCapture.findings.map((finding) => finding.rule),
    ["page-overflow"],
  );
  assert.equal(overflowCapture.metrics.peerInference.length, 1);
  assert.ok(overflowCapture.details.width > overflowCapture.viewport.width);
  const overflowEvidence = path.join(
    compositionEvidence,
    "peer-overflow-report",
  );
  await cp(path.dirname(overflowReportFile), overflowEvidence, {
    recursive: true,
  });

  // A control partly left of the capture must retain its negative origin.
  // Clamping only the origin shifts the outline's visible right edge.
  await writeFile(
    path.join(project, "peer-clipped-checkpoint.mjs"),
    `export default async function ({ page }) {
      await page.evaluate(() => {
        document.body.innerHTML = '<main style="display:grid;grid-template-columns:150px 150px;gap:20px;position:relative;left:-20px;width:320px;margin-top:50px"><input id="clipped-first" aria-label="First" style="width:150px;margin-top:20px"><input id="clipped-second" aria-label="Second" style="width:150px"></main>';
      });
    }`,
  );
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      pages: [
        {
          name: "peer-inference-clipped",
          path: "/examples/peer-inference.html?quality=bad",
          ready: "#peer-inference-example[data-ready]",
          checkpoints: [
            { name: "clipped", setup: "peer-clipped-checkpoint.mjs" },
          ],
        },
      ],
      viewports: [compositionConfig.viewports[0]],
    }),
  );
  const clippedCheck = await cli(["check"]);
  assert.equal(
    clippedCheck.code,
    0,
    clippedCheck.stderr || clippedCheck.stdout,
  );
  const clippedReportFile = JSON.parse(clippedCheck.stdout).report;
  const clippedReport = JSON.parse(await readFile(clippedReportFile, "utf8"));
  const [clippedCapture] = clippedReport.pages;
  assert.deepEqual(clippedCapture.findings, []);
  assert.equal(clippedCapture.metrics.peerInference.length, 1);
  const clippedControl = clippedCapture.metrics.peerInference[0].controls[0];
  assert.equal(clippedControl.box.x, -20);
  assert.equal(clippedControl.box.width, 150);
  await cp(
    path.dirname(clippedReportFile),
    path.join(compositionEvidence, "peer-clipped-report"),
    { recursive: true },
  );

  const browser = await chromium.launch({
    executablePath:
      env.VIEWRULE_BROWSER_PATH || env.UI_REVIEW_BROWSER_PATH || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 848, height: 1000 },
    });
    await page.goto(
      pathToFileURL(path.join(semanticDirectory, "index.html")).href,
    );
    for (const [index, capture] of semanticReport.pages.entries()) {
      const figure = page.locator(".capture-figure").nth(index);
      const section = figure.locator("xpath=ancestor::section[1]");
      const rows = section.locator(".semantic-finding");
      const markers = figure.locator(".semantic-marker");
      const evidence = await rows.evaluateAll((elements) =>
        elements.map((el) => ({
          identity: el.getAttribute("data-finding-id"),
          observationId: el.getAttribute("data-observation-id"),
          outcome: el.getAttribute("data-outcome"),
          text: el.textContent,
        })),
      );
      assert.deepEqual(
        evidence.map((row) => row.identity).sort(),
        capture.findings.map((finding) => finding.identity).sort(),
      );
      for (const row of evidence) {
        const finding = capture.findings.find(
          (entry) => entry.identity === row.identity,
        );
        assert.equal(row.observationId, finding.observationId);
        assert.equal(row.outcome, finding.outcome);
        if (finding.actual?.property && finding.actual.value) {
          for (const value of [
            finding.actual.property,
            finding.actual.value,
            ...finding.expected,
          ])
            assert.ok(
              row.text.includes(value),
              `Missing ${value} in ${row.identity}`,
            );
        }
      }
      if (!capture.findings.length) {
        assert.equal(await section.locator(".semantic-index-row").count(), 0);
        assert.equal(await markers.count(), 0);
        assert.equal(
          await figure.locator(".semantic-overlay-toggle").count(),
          0,
        );
        continue;
      }
      const indexRows = section.locator(".semantic-index-row");
      assert.equal(
        await indexRows.count(),
        await section.locator(".semantic-target").count(),
      );
      assert.equal(
        await section.locator(".semantic-index-row code").count(),
        0,
        "Raw selectors belong in the expanded evidence",
      );
      for (const row of await indexRows.all()) {
        const group = row.locator("xpath=parent::details");
        const count = Number(
          await row
            .locator(".semantic-index-count")
            .evaluate((el) => el.lastChild.textContent.trim()),
        );
        assert.equal(count, await group.locator(".semantic-finding").count());
        const id = await row
          .locator(".semantic-index-mark strong")
          .textContent();
        const matching = capture.findings.filter(
          (finding) => finding.observationId === id,
        );
        const label = await row
          .locator(".semantic-index-element")
          .textContent();
        assert.ok(matching.length);
        if (matching.some((finding) => finding.targetLabel))
          assert.ok(
            matching.some(
              (finding) =>
                finding.targetLabel && label.includes(finding.targetLabel),
            ),
          );
      }
      if (capture.name === "semantic-bad") {
        assert.equal(
          await section.locator(".semantic-index-outcome").count(),
          0,
          "Uniform violations share one heading",
        );
        assert.equal(
          await section
            .locator(".semantic-index-head > :last-child")
            .textContent(),
          "Violations",
        );
        assert.equal(await indexRows.count(), 6);
        const labels = await section
          .locator(".semantic-index-element")
          .allTextContents();
        assert.deepEqual(
          labels.map((label) => label.trim()),
          ["Alder", "Birch", "Delayed", "Cedar", "At risk", "Risk"],
        );
      } else {
        assert.equal(
          await section.locator(".semantic-index-outcome").count(),
          await indexRows.count(),
        );
        assert.ok(
          await section.locator(".semantic-index-element small").count(),
        );
      }
      const image = figure.locator("img");
      const dimensions = await image.evaluate(async (el) => {
        if (!(el instanceof globalThis.HTMLImageElement))
          throw new Error("Missing capture");
        await el.decode();
        return { width: el.naturalWidth, height: el.naturalHeight };
      });
      const imageBox = await image.boundingBox();
      const marked = [];
      for (const marker of await markers.all()) {
        const href = await marker.locator("a").getAttribute("href");
        const target = page.locator(`.semantic-target[id="${href.slice(1)}"]`);
        assert.equal(await target.count(), 1);
        const ids = await target
          .locator(".semantic-finding")
          .evaluateAll((elements) =>
            elements.map((el) => el.getAttribute("data-finding-id")),
          );
        assert.ok(ids.length > 0);
        marked.push(...ids);
        const findings = ids.map((id) =>
          capture.findings.find((entry) => entry.identity === id),
        );
        const [first] = findings;
        assert.equal(
          await marker.getAttribute("data-observation-id"),
          first.observationId,
        );
        for (const finding of findings) {
          assert.equal(finding.observationId, first.observationId);
          assert.deepEqual(finding.box, first.box);
        }
        const outcomes = new Set(findings.map((finding) => finding.outcome));
        assert.equal(
          await marker.getAttribute("data-outcome"),
          outcomes.size > 1 ? "mixed" : first.outcome,
        );
        assertScaledBox(
          await marker.boundingBox(),
          imageBox,
          first.box,
          dimensions.width,
          dimensions.height,
          first.identity,
        );
      }
      assert.deepEqual(
        marked.sort(),
        capture.findings
          .filter((entry) => entry.box)
          .map((entry) => entry.identity)
          .sort(),
      );
      // Multiple style failures on one target use one outline; the same class on
      // different rows and a failing compound child each retain their own bounds.
      if (capture.name === "semantic-bad") {
        assert.ok((await markers.count()) < marked.length);
        const child = capture.findings.find((f) =>
          f.element.includes("scope-key"),
        );
        assert.notDeepEqual(
          child.box,
          capture.metrics.semanticTreatments.find(
            (m) => m.observationId === child.observationId,
          ).box,
        );
      }
      await figure.screenshot({
        path: path.join(compositionEvidence, `${capture.name}-overlay.png`),
      });
      const badge =
        capture.name === "semantic-bad"
          ? markers
              .locator('xpath=self::*[@data-observation-id="T6"]')
              .locator("a")
          : figure.locator('.semantic-marker[data-outcome="mixed"] a');
      const targetId = (await badge.getAttribute("href")).slice(1);
      const target = section.locator(`[id="${targetId}"]`);
      const inspector = page.locator("#annotation-inspector");
      await badge.hover();
      await inspector.waitFor({ state: "visible" });
      assert.equal(await badge.getAttribute("aria-expanded"), "true");
      assert.equal(await inspector.getAttribute("data-pinned"), "false");
      assert.equal(
        await inspector.getAttribute("data-anchor"),
        await badge.getAttribute("id"),
      );
      const indexed = await target
        .locator(".semantic-finding")
        .evaluateAll((elements) =>
          elements.map((el) => ({
            identity: el.getAttribute("data-finding-id"),
            observationId: el.getAttribute("data-observation-id"),
            outcome: el.getAttribute("data-outcome"),
            values: [...el.querySelectorAll("td")]
              .slice(1)
              .map((cell) => cell.textContent.trim()),
          })),
        );
      const local = await inspector
        .locator(".annotation-finding")
        .evaluateAll((elements) =>
          elements.map((el) => ({
            identity: el.getAttribute("data-finding-id"),
            observationId: el.getAttribute("data-observation-id"),
            outcome: el.getAttribute("data-outcome"),
            values: [...el.querySelectorAll("dd")].map((cell) =>
              cell.textContent.trim(),
            ),
          })),
        );
      assert.deepEqual(
        local,
        indexed,
        "Local panel and finding index retain the same evidence",
      );
      const bounds = await inspector.boundingBox();
      const viewport = page.viewportSize();
      assert.ok(
        bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= viewport.width &&
          bounds.y + bounds.height <= viewport.height,
      );
      const beforeURL = page.url();
      const beforeScroll = await page.evaluate(() => globalThis.scrollY);
      await badge.click();
      assert.equal(await inspector.getAttribute("data-pinned"), "true");
      assert.equal(
        page.url(),
        beforeURL,
        "Inspecting locally must not navigate",
      );
      assert.equal(await page.evaluate(() => globalThis.scrollY), beforeScroll);
      await page.mouse.move(2, 2);
      assert.ok(await inspector.isVisible(), "Pinned evidence stays open");
      await page.keyboard.press("Escape");
      await inspector.waitFor({ state: "hidden" });
      assert.equal(await badge.getAttribute("aria-expanded"), "false");
      assert.ok(
        await badge.evaluate((el) => el === globalThis.document.activeElement),
      );
      await badge.press("Enter");
      assert.equal(await inspector.getAttribute("data-pinned"), "true");
      await inspector.getByRole("link", { name: "View in findings" }).click();
      assert.ok(
        await target.isVisible(),
        "Explicit index navigation remains available",
      );
      assert.equal(new URL(page.url()).hash.slice(1), targetId);
      await target.getByRole("link", { name: "Locate in capture" }).click();
      assert.equal(
        new URL(page.url()).hash.slice(1),
        await badge.getAttribute("id"),
      );
      await badge.hover();
      await inspector.waitFor({ state: "visible" });
      await figure.locator(".semantic-overlay-toggle").uncheck();
      assert.equal(await inspector.isVisible(), false);
      assert.equal(
        await figure.locator(".semantic-overlay-layer").isVisible(),
        false,
      );
      assert.ok(await image.isVisible());
      assert.equal(
        await figure.locator(".capture-picture > a").getAttribute("href"),
        capture.screenshot,
      );
    }
    for (const [reportFile, capture, index, prefix] of [
      [peerInferenceReportFile, peerInferenceReport.pages[1], 1, "peer"],
      [overflowReportFile, overflowCapture, 0, "peer-overflow"],
      [clippedReportFile, clippedCapture, 0, "peer-clipped"],
    ]) {
      await page.goto(
        pathToFileURL(path.join(path.dirname(reportFile), "index.html")).href,
      );
      await page.evaluate(() => globalThis.document.fonts.ready);
      const figure = page.locator(".capture-figure").nth(index);
      const image = figure.locator("img");
      await image.evaluate((element) => {
        if (!(element instanceof globalThis.HTMLImageElement))
          throw new Error("Capture image is unavailable");
        return element.decode();
      });
      const imageBox = await image.boundingBox();
      assert.equal(
        await figure
          .locator(".capture-picture")
          .evaluate((element) => globalThis.getComputedStyle(element).overflow),
        "hidden",
      );
      const png = await readFile(
        path.join(path.dirname(reportFile), capture.screenshot),
      );
      const width = png.readUInt32BE(16),
        height = png.readUInt32BE(20);
      const candidate = capture.metrics.peerInference[0];
      for (let member = 0; member < candidate.controls.length; member++) {
        const box = await figure
          .locator(".peer-member-outline")
          .nth(member)
          .boundingBox();
        assertScaledBox(
          box,
          imageBox,
          candidate.controls[member].box,
          width,
          height,
          `${prefix} member ${member}`,
        );
      }
      const guide = await figure.locator(".peer-anchor-guide").boundingBox();
      assert.ok(
        Math.abs(
          guide.y - imageBox.y - (candidate.median / height) * imageBox.height,
        ) < 1,
      );
      const toggle = figure.locator(".peer-overlay-toggle");
      const layer = figure.locator(".peer-overlay-layer");
      assert.ok(await layer.isVisible());
      await figure.screenshot({
        path: path.join(compositionEvidence, `${prefix}-overlay.png`),
      });
      await toggle.uncheck();
      assert.equal(await layer.isVisible(), false);
      assert.ok(await image.isVisible());
      assert.equal(
        await figure.locator(".capture-picture > a").getAttribute("href"),
        capture.screenshot,
      );
      if (prefix === "peer") {
        await figure.screenshot({
          path: path.join(compositionEvidence, "peer-original.png"),
        });
        await page
          .locator(".capture-figure")
          .first()
          .screenshot({
            path: path.join(compositionEvidence, "peer-aligned.png"),
          });
      }
    }
  } finally {
    await browser.close();
  }

  const savedGlobalDirectory = env.VIEWRULE_CONFIG_DIR;
  env.VIEWRULE_CONFIG_DIR = path.join(project, "composition-global");
  await mkdir(env.VIEWRULE_CONFIG_DIR);
  await writeFile(
    path.join(env.VIEWRULE_CONFIG_DIR, "rules.json"),
    JSON.stringify([
      {
        ...compositionRules.find((rule) => rule.id === "composition-growth"),
        id: "global-growth",
        pages: ["economy-good"],
      },
    ]),
  );
  await writeFile(rulesPath, "[]");
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      pages: [
        compositionConfig.pages.find((page) => page.name === "economy-good"),
      ],
      viewports: [compositionConfig.viewports[0]],
    }),
  );
  const referenceOnly = await cli(["contract"]);
  assert.equal(referenceOnly.code, 2);
  assert.match(
    referenceOnly.stderr,
    /global-growth.*at least two captured viewports/,
  );
  env.VIEWRULE_CONFIG_DIR = savedGlobalDirectory;
  // The same workflow records useful finite whitespace, nested chrome union,
  // a concrete prominence regression, and missing evidence isolated by checkpoint.
  await writeFile(
    path.join(project, "composition-checkpoint.mjs"),
    `export default async function ({ page, checkpoint }) {
    if (checkpoint.name.startsWith('group-'))
      await page.locator('#good .steps').evaluate((list, state) => {
        const container = document.createElement('div');
        container.className = 'step-groups';
        container.style.cssText = 'display:flex;flex-direction:column;gap:32px;margin:0 24px 24px';
        list.replaceWith(container);
        list.style.cssText = 'padding:0;margin:0;gap:' + (state === 'group-expanded' ? 24 : state === 'group-touching' ? 0 : 8) + 'px';
        list.lastElementChild.remove();
        const second = list.cloneNode(true);
        container.append(list, second);
        // Two internally regular groups can lose their separation hierarchy
        // without either gap-variance or a fixed 32px inter-group bound failing.
        if (state === 'group-unassigned') {
          const extra = document.createElement('ol');
          extra.style.cssText = 'padding:0;margin:0';
          extra.append(list.firstElementChild.cloneNode(true));
          container.append(extra);
        }
        if (state === 'group-wrapped')
          second.lastElementChild.style.cssText = 'transform:translateX(700px)';
      }, checkpoint.name);
    // A checkpoint is a separate data state, not just another viewport.
    if (['comparison-preserved', 'comparison-lost'].includes(checkpoint.name))
      await page.locator('#good .queue li').first().evaluate((el, replacement) => {
        el.setAttribute('data-shipment', replacement);
        el.querySelector('strong').textContent = replacement;
      }, checkpoint.name === 'comparison-lost' && page.viewportSize().width > 1000 ? 'AL-104' : 'AL-999');
    if (checkpoint.name === 'missing-identity' && page.viewportSize().width < 1000)
      await page.locator('.queue li').first().evaluate((el) => el.removeAttribute('data-shipment'));
    if (checkpoint.name === 'lost-identity' && page.viewportSize().width > 1000)
      await page.locator('.queue li').first().evaluate((el) => {
        el.setAttribute('data-shipment', 'AL-999');
        el.querySelector('strong').textContent = 'AL-999';
      });
    if (checkpoint.name === 'oversized-chrome')
      await page.locator('#good .economy-surface > header').evaluate((el) => { el.style.minHeight = '600px'; });
    if (['unequal-type', 'equal-contents-type'].includes(checkpoint.name))
      await page.locator('.coverage-peers h4').nth(1).evaluate((el, unequal) => {
        el.style.display = 'contents';
        el.style.fontSize = unequal ? '24px' : '16px';
        const hidden = el.cloneNode(true);
        hidden.style.display = 'none';
        hidden.style.fontSize = '80px';
        el.parentElement.append(hidden);
      }, checkpoint.name === 'unequal-type');
    if (checkpoint.name === 'rendered-evidence')
      await page.locator('#good .queue').evaluate((queue) => {
        const rows = [...queue.querySelectorAll('li')];
        const items = rows.map((row) => {
          const item = document.createElement('div');
          item.className = 'rendered-item';
          item.setAttribute('data-shipment', row.getAttribute('data-shipment'));
          item.style.cssText = 'display:flex;flex-direction:column';
          item.append(...row.childNodes);
          row.removeAttribute('data-shipment');
          row.append(item);
          return item;
        });
        queue.style.position = 'relative';
        const readable = items[0].querySelector('span');
        readable.style.display = 'contents';
        readable.style.fontSize = '14px';
        const gutterStyle = document.createElement('style');
        gutterStyle.textContent = '.queue .gutter-regression::-webkit-scrollbar { width:16px; height:16px; }';
        document.head.append(gutterStyle);
        rows[0].classList.add('gutter-regression');
        rows[0].tabIndex = 0;
        rows[0].style.cssText = 'position:relative;box-sizing:border-box;width:200px;height:88px;padding:0;border:1px solid;overflow:scroll;scrollbar-gutter:stable';
        Object.assign(items[0].style, { position:'absolute', left:'0', top:'0', width:'198px', height:'86px' });
        if (rows[0].clientWidth !== 182 || items[0].getBoundingClientRect().width !== 198)
          throw new Error('The gutter fixture must reserve 16px while its evidence fills the painted padding box.');
        const hiddenNote = document.createElement('span');
        hiddenNote.hidden = true;
        hiddenNote.style.fontSize = '8px';
        hiddenNote.textContent = 'Hidden operational note';
        items[0].append(hiddenNote);
        const unreadable = items[3].querySelector('span');
        unreadable.style.display = 'contents';
        unreadable.style.fontSize = '8px';
        rows[1].style.cssText = 'width:200.333px;height:88px;padding:0;border:1px solid;box-sizing:content-box;overflow:hidden';
        items[1].style.width = '100%';
        items[1].style.height = '88px';
        rows[2].style.cssText = 'width:20px;height:20px;padding:0;border:0;overflow:hidden;position:static';
        items[2].style.cssText = 'display:flex;flex-direction:column;position:absolute;top:200px;left:0;width:200px;height:88px';
        rows[4].style.cssText = 'width:20px;height:20px;padding:0;border:0;overflow:hidden;position:relative';
        items[4].style.cssText = 'display:flex;flex-direction:column;position:absolute;top:0;left:0;width:200px;height:88px';
      });
  }`,
  );
  const finiteRule = {
    ...compositionRules.find((rule) => rule.id === "composition-growth"),
    id: "composition-finite",
    pages: ["economy-finite"],
    finiteKeys: ["AL-104", "BI-208", "CE-312"],
  };
  await writeFile(
    rulesPath,
    JSON.stringify([
      ...compositionRules.flatMap((rule) => {
        if (!rule.pages) return [rule];
        const pages = rule.pages.filter((name) =>
          ["economy-good", "balance-good"].includes(name),
        );
        if (rule.id === "composition-chrome") pages.push("chrome-regression");
        return pages.length ? [{ ...rule, pages }] : [];
      }),
      finiteRule,
      {
        id: "composition-group-separation",
        type: "group-separation",
        selector: ".step-groups",
        items: ":scope > ol > li",
        groupSelector: ":scope > .steps",
        axis: "y",
        minRatio: 2,
        pages: ["group-separation"],
        severity: "error",
        reason:
          "Keep distinct handoff groups separated by twice their largest internal gap.",
      },
      {
        id: "checkpoint-comparisons",
        type: "comparison-set",
        selector: "#good .queue li",
        keyAttribute: "data-shipment",
        requiredKeys: [],
        minVisibleByViewport: { compact: 3, wide: 6 },
        preserveFrom: "compact",
        minFontSize: 14,
        pages: ["comparison-checkpoints"],
        severity: "error",
        reason:
          "Preserve comparison identities within the same checkpoint data state.",
      },
      {
        ...compositionRules.find((rule) => rule.id === "composition-growth"),
        id: "composition-rendered-evidence",
        pages: ["rendered-evidence"],
        items: ".rendered-item",
      },
    ]),
  );
  await writeFile(
    path.join(project, ".ui-review/config.json"),
    JSON.stringify({
      ...compositionConfig,
      pages: [
        {
          name: "group-separation",
          path: "/examples/composition.html?rule=DR-018&quality=good",
          ready: "#composition-examples[data-ready]",
          viewports: ["compact"],
          checkpoints: [
            "group-intact",
            "group-expanded",
            "group-touching",
            "group-unassigned",
            "group-wrapped",
          ].map((name) => ({ name, setup: "composition-checkpoint.mjs" })),
        },
        {
          name: "comparison-checkpoints",
          path: "/examples/composition.html?rule=DR-019&quality=good",
          ready: "#composition-examples[data-ready]",
          checkpoints: [
            { name: "intact", setup: "composition-checkpoint.mjs" },
            {
              name: "comparison-preserved",
              setup: "composition-checkpoint.mjs",
            },
            { name: "comparison-lost", setup: "composition-checkpoint.mjs" },
          ],
        },
        {
          ...compositionConfig.pages.find(
            (page) => page.name === "economy-good",
          ),
          checkpoints: [
            { name: "intact", setup: "composition-checkpoint.mjs" },
            { name: "missing-identity", setup: "composition-checkpoint.mjs" },
            { name: "lost-identity", setup: "composition-checkpoint.mjs" },
          ],
        },
        {
          ...compositionConfig.pages.find(
            (page) => page.name === "balance-good",
          ),
          checkpoints: [
            {
              name: "equal-contents-type",
              setup: "composition-checkpoint.mjs",
            },
            { name: "unequal-type", setup: "composition-checkpoint.mjs" },
          ],
        },
        {
          name: "economy-finite",
          path: "/examples/composition.html?rule=DR-019&quality=good&mode=finite",
          ready: "#composition-examples[data-ready]",
        },
        {
          name: "rendered-evidence",
          path: "/examples/composition.html?rule=DR-019&quality=good",
          ready: "#composition-examples[data-ready]",
          checkpoints: [
            {
              name: "rendered-evidence",
              setup: "composition-checkpoint.mjs",
            },
          ],
        },
        {
          name: "chrome-regression",
          path: "/examples/composition.html?rule=DR-019&quality=good",
          ready: "#composition-examples[data-ready]",
          checkpoints: [
            { name: "oversized-chrome", setup: "composition-checkpoint.mjs" },
          ],
        },
      ],
    }),
  );
  const compositionRegressionCheck = await cli(["check"]);
  assert.equal(
    compositionRegressionCheck.code,
    1,
    compositionRegressionCheck.stderr || compositionRegressionCheck.stdout,
  );
  const compositionRegressionFile = JSON.parse(
    compositionRegressionCheck.stdout,
  ).report;
  const compositionRegression = JSON.parse(
    await readFile(compositionRegressionFile, "utf8"),
  );
  await cp(
    path.dirname(compositionRegressionFile),
    path.join(compositionEvidence, "regression-report"),
    { recursive: true },
  );
  for (const capture of compositionRegression.pages) {
    if (capture.name === "group-separation") {
      const groups = capture.metrics.composition.find(
        (entry) => entry.rule === "composition-group-separation",
      );
      const rejected = ["group-unassigned", "group-wrapped"].includes(
        capture.checkpoint,
      );
      assert.equal(groups.valid, !rejected);
      assert.equal(groups.status, rejected ? "unassessed" : "measured");
      const findings = capture.findings.filter(
        (finding) => finding.rule === groups.rule,
      );
      if (rejected) {
        assert.equal(findings.length, 1);
        assert.match(findings[0].message, /unassessed/);
        assert.ok(groups.problems.length);
      } else {
        const within =
          capture.checkpoint === "group-expanded"
            ? 24
            : capture.checkpoint === "group-touching"
              ? 0
              : 8;
        assert.deepEqual(groups.withinGaps, [[within], [within]]);
        assert.deepEqual(groups.betweenGaps, [32]);
        assert.equal(groups.maxWithin, within);
        assert.equal(groups.minBetween, 32);
        assert.equal(groups.ratio, within ? 32 / within : null);
        assert.equal(
          findings.length,
          capture.checkpoint === "group-expanded" ? 1 : 0,
        );
        if (findings.length) {
          assert.deepEqual(findings[0].expected, {
            minRatio: 2,
            positiveSeparation: true,
          });
          assert.ok(findings[0].designRules.includes("DR-006"));
          assert.ok(findings[0].designRules.includes("DR-018"));
        }
      }
    } else if (capture.name === "comparison-checkpoints") {
      const comparisons = capture.metrics.comparisons.find(
        (entry) => entry.rule === "checkpoint-comparisons",
      );
      assert.equal(
        comparisons.keys.length,
        capture.viewport.name === "compact" ? 3 : 6,
      );
      if (
        capture.checkpoint === "comparison-lost" &&
        capture.viewport.name === "wide"
      ) {
        assert.equal(capture.findings.length, 1);
        assert.equal(capture.findings[0].rule, "checkpoint-comparisons");
        assert.match(
          capture.findings[0].message,
          /lost previously visible comparisons/,
        );
        assert.deepEqual(capture.findings[0].actual, ["AL-999"]);
      } else {
        assert.deepEqual(
          capture.findings,
          [],
          "Another checkpoint's identities must not cause a false loss",
        );
      }
    } else if (capture.name === "rendered-evidence") {
      const growth = capture.metrics.growth[0];
      assert.equal(growth.valid, true);
      assert.deepEqual(
        growth.keys,
        capture.viewport.name === "compact"
          ? ["AL-104", "BI-208", "CE-312"]
          : ["AL-104", "BI-208", "CE-312", "CE-324"],
      );
      const readable = growth.items.find((item) => item.key === "AL-104");
      assert.equal(
        readable.minFontSize,
        14,
        "Rendered display:contents text counts, while the hidden 8px note does not",
      );
      assert.equal(
        readable.eligible,
        true,
        "Readable evidence painted into a reserved, hidden scrollbar gutter remains eligible",
      );
      const fractional = growth.items.find((item) => item.key === "BI-208");
      assert.equal(
        fractional.eligible,
        true,
        "The fully fitting percentage-width child must not be clipped by rounded clientWidth or serialized CSSOM dimensions",
      );
      assert.deepEqual(fractional.reasons, []);
      const escaped = growth.items.find((item) => item.key === "CE-312");
      assert.equal(
        escaped.eligible,
        true,
        "An absolute item escapes an intervening static overflow wrapper when the queue establishes its containing block",
      );
      assert.deepEqual(escaped.reasons, []);
      if (capture.viewport.name === "wide") {
        const unreadable = growth.items.find((item) => item.key === "AL-116");
        assert.equal(unreadable.minFontSize, 8);
        assert.equal(unreadable.eligible, false);
        assert.ok(unreadable.reasons.includes("below readable type size"));
        const clipped = growth.items.find((item) => item.key === "BI-220");
        assert.equal(clipped.eligible, false);
        assert.ok(clipped.reasons.includes("clipped by ancestor overflow"));
        assert.deepEqual(growth.comparison.lostKeys, []);
        assert.equal(growth.comparison.referenceCount, 3);
        assert.equal(growth.comparison.yield, 1 / 3 / (480 / 686));
        assert.deepEqual(
          capture.findings.map((finding) => finding.rule),
          ["composition-rendered-evidence"],
        );
      } else {
        assert.deepEqual(capture.findings, []);
      }
    } else if (capture.name === "economy-finite") {
      assert.deepEqual(capture.findings, []);
      const growth = capture.metrics.growth[0];
      assert.equal(growth.keys.length, 3);
      if (capture.viewport.name === "wide") {
        assert.equal(growth.comparison.yield, 0);
        assert.equal(growth.comparison.status, "saturated");
      }
    } else if (capture.name === "economy-good") {
      const growth = capture.metrics.growth[0];
      if (capture.checkpoint === "missing-identity") {
        assert.equal(growth.valid, capture.viewport.name === "wide");
        assert.equal(growth.comparison.status, "unassessed");
        assert.ok(
          capture.findings.some(
            (finding) => finding.rule === "composition-growth",
          ),
        );
        assert.equal(
          capture.metrics.evaluations.find(
            (entry) => entry.rule === "composition-growth",
          ).status,
          "unassessed",
        );
        if (capture.viewport.name === "wide")
          assert.match(
            growth.comparison.reason,
            /reference evidence is missing or invalid/,
          );
      } else if (
        capture.checkpoint === "lost-identity" &&
        capture.viewport.name === "wide"
      ) {
        assert.equal(growth.valid, true);
        assert.equal(growth.keys.length, 6);
        assert.equal(growth.comparison.yield, 686 / 480);
        assert.deepEqual(growth.comparison.lostKeys, ["AL-104"]);
        assert.ok(
          capture.findings.some(
            (finding) =>
              finding.rule === "composition-growth" &&
              /lost previously visible task evidence/.test(finding.message),
          ),
        );
      } else {
        assert.deepEqual(capture.findings, []);
        if (capture.viewport.name === "wide")
          assert.equal(
            growth.comparison.yield,
            686 / 480,
            "A missing identity in another checkpoint must not contaminate this comparison",
          );
      }
    } else if (capture.name === "balance-good") {
      const peers = capture.metrics.composition.find(
        (entry) => entry.rule === "composition-peer-type",
      );
      assert.equal(
        peers.count,
        3,
        "Rendered boxless labels count; hidden labels do not",
      );
      if (capture.checkpoint === "equal-contents-type") {
        assert.deepEqual(capture.findings, []);
        assert.deepEqual(peers.values, [16, 16, 16]);
        assert.equal(peers.coefficientOfVariation, 0);
      } else {
        assert.ok(
          capture.findings.some(
            (finding) => finding.rule === "composition-peer-type",
          ),
        );
        assert.deepEqual(peers.values, [16, 24, 16]);
        assert.ok(peers.coefficientOfVariation > 0.2);
      }
    } else {
      const chrome = capture.metrics.composition.find(
        (entry) => entry.rule === "composition-chrome",
      );
      assert.ok(chrome.ratio > 0.45 && chrome.ratio <= 1);
      assert.ok(
        capture.findings.some(
          (finding) => finding.rule === "composition-chrome",
        ),
      );
    }
  }
  // The saved comparison retains raw gaps even when the ratio is undefined
  // (touching members) or geometry is explicitly unassessed.
  const comparisonDirectory = path.join(
    compositionEvidence,
    "group-comparison",
  );
  const comparison = await cli([
    "compare",
    "--before",
    compositionRegressionFile,
    "--after",
    compositionRegressionFile,
    "--output",
    comparisonDirectory,
  ]);
  assert.equal(comparison.code, 0, comparison.stderr || comparison.stdout);
  const savedComparison = JSON.parse(
    await readFile(path.join(comparisonDirectory, "comparison.json"), "utf8"),
  );
  const touching = savedComparison.states.find(
    (state) =>
      state.page === "group-separation" &&
      state.checkpoint === "group-touching",
  );
  assert.equal(touching.measurements.length, 3);
  assert.equal(
    touching.measurements.find((row) =>
      row.label.includes("Maximum within-group gap"),
    ).values.after,
    0,
  );
  assert.equal(
    touching.measurements.find((row) =>
      row.label.includes("Minimum between-group gap"),
    ).values.after,
    32,
  );
  assert.equal(
    touching.measurements.find((row) => row.label.endsWith("Group separation"))
      .values.after,
    null,
  );
  return compositionEvidence;
}
