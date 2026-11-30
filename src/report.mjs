import { readFileSync } from "node:fs";
import Mustache from "mustache";
import { documentSource } from "./project-documents.mjs";

/** @param {string} name */
const template = (name) =>
  readFileSync(new URL(`./templates/${name}.html`, import.meta.url), "utf8");
const reportTemplate = template("report");
const pageTemplate = template("page");
const annotationInspectorTemplate = template("annotation-inspector");
const policyTemplate = template("design-rules");
const documentsTemplate = template("project-documents");

/** @param {import("./types.js").DesignPolicy} policy */
export function renderDesignPolicy(policy) {
  const rules = policy.rules.map((rule) => ({
    ...rule,
    bodyHtml: Mustache.escape(rule.body)
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n\n/g, "</p><p>"),
  }));
  return Mustache.render(policyTemplate, { ...policy, rules });
}

/** Preserve literal source text. Markdown, HTML, and YAML are never executed.
 * @param {import("./types.js").ProjectDocument[]} documents */
export function renderProjectDocuments(documents) {
  return Mustache.render(documentsTemplate, {
    hasDocuments: documents.length > 0,
    documents: documents.map((document, index) => ({
      ...document,
      anchor: `document-${index + 1}`,
      lines: document.content.split(/\r?\n/).map((text, line) => ({
        text,
        number: line + 1,
        id: `document-${index + 1}-L${line + 1}`,
      })),
    })),
  });
}

function stateName(entry) {
  return `${entry.page}${entry.checkpoint ? ` · ${entry.checkpoint}` : ""}${entry.viewport ? ` · ${entry.viewport.name} (${entry.viewport.width}×${entry.viewport.height})` : ""}`;
}

/** @param {import("./types.js").FindingChange} entry */
function changeView(entry) {
  return {
    ...entry,
    state: stateName(entry),
    rule: entry.finding.rule,
    severity: entry.finding.severity,
    message: entry.finding.message,
    selector: [entry.finding.selector, entry.finding.element]
      .filter(Boolean)
      .join(" · "),
    authority: entry.finding.sourceCheck?.authority ?? "rendered",
    semanticFindingId: entry.finding.observationId
      ? entry.finding.identity
      : null,
  };
}

// Group the saved findings by observation and target geometry. Several CSS
// properties can disagree on the same box. Each retains its JSON identity.
function semanticReview(page, pageNumber, findings, boxStyle, width, height) {
  const observations = new Map(
    (page.metrics?.semanticTreatments ?? [])
      .filter((entry) => entry.observationId)
      .map((entry) => [entry.observationId, entry]),
  );
  if (!observations.size) return null;
  const groups = new Map();
  let violationCount = 0;
  let findingCount = 0;
  for (const finding of findings) {
    const observation = observations.get(finding.observationId);
    if (!observation || !finding.outcome) continue;
    const { box, actual, expected, outcome } = finding;
    const key = JSON.stringify([observation.observationId, box]);
    if (!groups.has(key)) {
      const hasArea = box?.width > 0 && box.height > 0;
      const inCapture =
        hasArea &&
        box.x < width &&
        box.y < height &&
        box.x + box.width > 0 &&
        box.y + box.height > 0;
      groups.set(key, {
        observation,
        firstFinding: finding,
        anchor: `semantic-${pageNumber}-${groups.size + 1}`,
        style:
          page.screenshot && inCapture
            ? [
                boxStyle(box),
                `--page-x:${(100 * box.x) / width}cqw`,
                `--page-center-y:${(100 * (box.y + box.height / 2)) / height}cqh`,
              ].join(";")
            : null,
        locationNote: !page.screenshot
          ? "Screenshot unavailable."
          : !hasArea
            ? "No target box was recorded."
            : !inCapture
              ? "Target lies outside the capture."
              : null,
        rows: [],
      });
    }
    const group = groups.get(key);
    findingCount++;
    if (outcome === "violation") violationCount++;
    group.rows.push({
      ...finding,
      label:
        actual?.property && actual?.value !== undefined
          ? actual.property
          : finding.message,
      observed: actual?.value ?? JSON.stringify(actual),
      expectedLabel: Array.isArray(expected)
        ? expected.join(" or ")
        : JSON.stringify(expected),
    });
  }
  const displayName = (value, fallback) => {
    if (!value) return fallback;
    const label = value.replace(/[-_]+/g, " ");
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  const targets = [...groups.values()].map((group) => {
    const outcomes = new Set(group.rows.map((row) => row.outcome));
    const outcome = outcomes.size > 1 ? "mixed" : group.rows[0].outcome;
    const labels = [
      ...new Set(group.rows.map((row) => row.targetLabel).filter(Boolean)),
    ];
    const names = [
      ...new Set(group.rows.map((row) => row.element).filter(Boolean)),
    ];
    return {
      ...group,
      targetLabel: labels.join(" / "),
      targetNames: names.join(", "),
      hasMultipleNames: names.length > 1,
      roleLabel: displayName(group.observation.role, "Undeclared"),
      treatmentLabel: displayName(group.observation.treatment, "Undeclared"),
      rowCount: group.rows.length,
      shortOutcome:
        outcome === "mixed"
          ? "Both"
          : outcome === "unassessed"
            ? "Unassessed"
            : "Violation",
      rowCountLabel: `${group.rows.length} finding${group.rows.length === 1 ? "" : "s"}`,
      outcome,
      outcomeLabel:
        outcome === "mixed"
          ? "Violation and unassessed evidence"
          : outcome === "unassessed"
            ? "Unassessed"
            : "Violation",
    };
  });
  const outcomeSet = new Set(targets.map((target) => target.outcome));
  const hasDifferentOutcomes = outcomeSet.size > 1 || outcomeSet.has("mixed");
  const countHeading = hasDifferentOutcomes
    ? "Findings"
    : outcomeSet.has("unassessed")
      ? "Unassessed"
      : "Violations";
  const markers = targets.filter((target) => target.style);
  return {
    hasTargets: targets.length > 0,
    hasDifferentOutcomes,
    countHeading,
    hasViolationMarks: markers.some((target) => target.outcome === "violation"),
    hasUnassessedMarks: markers.some(
      (target) => target.outcome === "unassessed",
    ),
    passed: [...observations.values()].filter((o) => o.passed === true).length,
    violationCount,
    unassessedCount: findingCount - violationCount,
    hasMixedMarks: targets.some(
      (target) => target.style && target.outcome === "mixed",
    ),
    targets,
    markers,
  };
}

/** @param {import("./types.js").PageResult} page
 * @param {import("./types.js").Reference} reference
 * @param {import("./types.js").ProjectDocument[]} documents
 * @param {number} pageNumber */
function pageView(page, reference, documents, pageNumber) {
  const approved = reference?.report.pages.find(
    (candidate) =>
      candidate.name === page.name &&
      candidate.checkpoint === page.checkpoint &&
      candidate.viewport.name === page.viewport.name &&
      candidate.viewport.width === page.viewport.width &&
      candidate.viewport.height === page.viewport.height,
  );
  const density = (page.metrics?.density ?? []).map((region) => ({
    ...region,
    coveragePercent: (region.coverage * 100).toFixed(1),
    elementRate: region.elementsPer100kPixels.toFixed(1),
    verticalGap: region.largestVerticalGap.toFixed(1),
  }));
  const composition = (page.metrics?.composition ?? []).map((measurement) => ({
    ...measurement,
    evidence: JSON.stringify(measurement, null, 2),
  }));
  const growth = (page.metrics?.growth ?? []).map((measurement) => ({
    ...measurement,
    count: measurement.keys.length,
    areaLabel: measurement.area.toFixed(0),
    comparisonStatus: measurement.comparison?.status ?? "unassessed",
    yieldLabel:
      measurement.comparison?.yield == null
        ? "—"
        : measurement.comparison.yield.toFixed(3),
    evidence: JSON.stringify(measurement, null, 2),
  }));
  const textLegibility = (page.metrics?.textLegibility ?? []).map(
    (measurement) => ({
      ...measurement,
      evidence: JSON.stringify(measurement, null, 2),
    }),
  );
  // Full-page captures can extend beyond the viewport when a page overflows.
  // Use the capture extents retained by detail planning for overlay coordinates.
  const imageWidth =
    page.details?.width ?? page.metrics?.viewportWidth ?? page.viewport.width;
  const imageHeight =
    page.details?.height ?? page.metrics?.pageHeight ?? page.viewport.height;
  // Preserve measured origins and sizes; the picture clips the overlay.
  const percent = (value, total) => `${((value / total) * 100).toFixed(4)}%`;
  const boxStyle = (box) =>
    [
      `left:${percent(box.x, imageWidth)}`,
      `top:${percent(box.y, imageHeight)}`,
      `width:${percent(box.width, imageWidth)}`,
      `height:${percent(box.height, imageHeight)}`,
    ].join(";");
  const densityObservation = page.metrics?.viewportDensity;
  const viewportDensity = densityObservation
    ? {
        ...densityObservation,
        textLabel:
          densityObservation.textCoverage == null
            ? "unassessed"
            : `${(densityObservation.textCoverage * 100).toFixed(1)}%`,
        combinedLabel:
          densityObservation.combinedCoverage == null
            ? "unassessed"
            : `${(densityObservation.combinedCoverage * 100).toFixed(1)}%`,
        thresholdLabel: `${(densityObservation.discoveryThreshold * 100).toFixed(1)}%`,
        viewportStyle: boxStyle(densityObservation.viewport),
        belowFoldStyle: densityObservation.firstBelowFold
          ? boxStyle(densityObservation.firstBelowFold.box)
          : null,
        evidence: JSON.stringify(densityObservation, null, 2),
      }
    : null;
  const peerInference = (page.metrics?.peerInference ?? []).map(
    (candidate, index) => {
      const padding = 8;
      const left = Math.max(
          0,
          Math.min(...candidate.controls.map((control) => control.box.x)) -
            padding,
        ),
        top = Math.max(
          0,
          Math.min(...candidate.controls.map((control) => control.box.y)) -
            padding,
        ),
        right = Math.min(
          imageWidth,
          Math.max(
            ...candidate.controls.map(
              (control) => control.box.x + control.box.width,
            ),
          ) + padding,
        ),
        bottom = Math.min(
          imageHeight,
          Math.max(
            ...candidate.controls.map(
              (control) => control.box.y + control.box.height,
            ),
          ) + padding,
        ),
        group = {
          x: left,
          y: top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      return {
        ...candidate,
        number: index + 1,
        residualLabel: candidate.maxResidual.toFixed(1),
        thresholdLabel: candidate.discoveryThreshold.toFixed(1),
        groupStyle: boxStyle(group),
        guideStyle: [
          `left:${percent(group.x, imageWidth)}`,
          `top:${percent(candidate.median, imageHeight)}`,
          `width:${percent(group.width, imageWidth)}`,
        ].join(";"),
        controls: candidate.controls.map((control) => {
          const delta = control.box.y - candidate.median;
          return {
            ...control,
            style: boxStyle(control.box),
            deltaLabel: `${delta > 0 ? "+" : ""}${delta.toFixed(1)}px`,
            deltaClass:
              Math.abs(delta) > candidate.discoveryThreshold
                ? "peer-delta peer-delta-outlier"
                : "peer-delta",
          };
        }),
        evidence: JSON.stringify(candidate, null, 2),
      };
    },
  );
  const findings = page.findings.map((finding) => ({
    ...finding,
    citations: (finding.designRules ?? []).map((id, index, ids) => ({
      id,
      separator: index < ids.length - 1 ? ", " : "",
    })),
    sourceCitations: (finding.sources ?? []).map((source) =>
      documentSource(source, documents),
    ),
    evidence: JSON.stringify({
      actual: finding.actual,
      expected: finding.expected,
    }),
  }));
  const semantic = semanticReview(
    page,
    pageNumber,
    findings,
    boxStyle,
    imageWidth,
    imageHeight,
  );
  const semanticIds = new Set(
    semantic?.targets.map(({ observation }) => observation.observationId),
  );
  const otherFindings = findings.filter(
    (finding) => !finding.outcome || !semanticIds.has(finding.observationId),
  );
  return {
    ...page,
    viewportDensity,
    hasDensityAdvisory: Boolean(densityObservation?.candidate),
    captureLabel:
      page.evidence?.kind === "reused" ? "Reused capture" : "Current capture",
    stateName: page.checkpoint
      ? `${page.name} · ${page.checkpoint}`
      : page.name,
    approved: approved?.screenshot
      ? { ...approved, note: reference.note }
      : null,
    hasDesignCoverage: Boolean(page.designCoverage),
    unassessedCount: page.designCoverage?.filter(
      (rule) => rule.status === "unassessed",
    ).length,
    designCoverage: page.designCoverage?.map((rule) => ({
      ...rule,
      checkNames: rule.checks.join(", "),
    })),
    hasDensity: density.length > 0,
    density,
    hasComposition: composition.length > 0,
    composition,
    hasGrowth: growth.length > 0,
    growth,
    hasTextLegibility: textLegibility.length > 0,
    textLegibility,
    hasPeerInference: peerInference.length > 0,
    peerInferenceCount: peerInference.length,
    peerInference,
    hasFindings: page.findings.length > 0,
    hasOtherFindings: otherFindings.length > 0,
    findings: otherFindings,
    semanticReview: semantic,
    hasSemanticMarkers: Boolean(semantic?.markers.length),
  };
}

/** @param {import("./types.js").ReviewReport} report
 * @param {(string | { note: string })[]} preferences
 * @param {import("./types.js").Reference} [reference] */
export function renderReport(report, preferences, reference) {
  const documents = report.contract?.projectDocuments ?? [];
  const changes = report.changes;
  const contract =
    changes?.comparison === "available"
      ? {
          ...report.contract,
          ...changes.contract,
          previousReportId: changes.baselineId,
        }
      : report.contract;
  return Mustache.render(
    reportTemplate,
    {
      ...report,
      contract,
      captureCount: report.pages.length,
      evidenceChanges:
        changes?.evidence?.map((entry) => ({
          ...entry,
          state: stateName(entry),
        })) ?? [],
      hasEvidenceChanges: Boolean(changes?.evidence?.length),
      changedCaptureCount:
        changes?.evidence?.filter((entry) => entry.status === "changed")
          .length ?? 0,
      hasChangeBaseline: changes?.comparison === "available",
      noChangeBaseline: changes?.comparison !== "available",
      newFindingCount: changes?.newFindings.length ?? 0,
      persistentFindingCount: changes?.persistentFindings.length ?? 0,
      resolvedFindingCount: changes?.resolvedFindings.length ?? 0,
      newlyUnassessedCount: changes?.newlyUnassessed.length ?? 0,
      notComparedCount: changes?.notComparedFindings.length ?? 0,
      hasNotComparedFindings: Boolean(changes?.notComparedFindings.length),
      notComparedFindings: changes?.notComparedFindings.map(changeView) ?? [],
      hasNewFindings: Boolean(changes?.newFindings.length),
      hasPersistentFindings: Boolean(changes?.persistentFindings.length),
      persistentFindings: changes?.persistentFindings.map(changeView) ?? [],
      hasResolvedFindings: Boolean(changes?.resolvedFindings.length),
      hasNewlyUnassessed: Boolean(changes?.newlyUnassessed.length),
      newFindings: changes?.newFindings.map(changeView) ?? [],
      resolvedFindings: changes?.resolvedFindings.map(changeView) ?? [],
      newlyUnassessed:
        changes?.newlyUnassessed.map((entry) => ({
          ...entry,
          state: stateName(entry),
        })) ?? [],
      hasContract: Boolean(report.contract),
      contractBaselineAvailable: contract?.comparison === "available",
      contractChanges: contract?.changes.map((change) => ({
        ...change,
        beforeJSON: JSON.stringify(change.before),
        afterJSON: JSON.stringify(change.after),
      })),
      hasContractChanges: Boolean(contract?.changes.length),
      configurationChangeJSON: contract?.configurationChange
        ? JSON.stringify(contract.configurationChange)
        : "",
      hasProjectDocuments: documents.length > 0,
      projectDocuments: documents.map((document, index) => ({
        ...document,
        href: `project-documents.html#document-${index + 1}`,
      })),
      documentBaselineUnavailable:
        contract?.documentComparison === "unavailable",
      documentChanges: contract?.documentChanges ?? [],
      hasDocumentChanges: Boolean(contract?.documentChanges?.length),
      hasPreferences: preferences.length > 0,
      preferences: preferences.map((entry) =>
        typeof entry === "string" ? entry : entry.note,
      ),
      pages: report.pages.map((page, index) =>
        pageView(page, reference, documents, index + 1),
      ),
    },
    { page: pageTemplate, annotationInspector: annotationInspectorTemplate },
  );
}
