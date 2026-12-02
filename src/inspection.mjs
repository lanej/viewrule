/** @param {unknown} value @param {import("./inspection-types.js").CoordinateUnit} unit */
function evidenceValue(value, unit) {
  if (value == null) return "Not recorded";
  if (typeof value === "string") return value;
  if (Array.isArray(value))
    return value.map((item) => evidenceValue(item, unit)).join(" or ");
  if (typeof value === "object") {
    if (
      "width" in value &&
      "height" in value &&
      typeof value.width === "number" &&
      typeof value.height === "number"
    )
      return `${value.width} × ${value.height} ${unit === "cell" ? "cells" : "CSS px"}`;
    if ("colors" in value && Array.isArray(value.colors)) {
      return (
        [
          ...value.colors,
          ...("unresolved" in value && value.unresolved
            ? ["unresolved foreground"]
            : []),
        ].join(", ") || "No measured foreground"
      );
    }
  }
  return JSON.stringify(value);
}

/** Project recorded evidence for both inspectors; never infer a new verdict or
 * convert geometry between coordinate systems.
 * @template {import("./inspection-types.js").InspectionFinding} T
 * @param {T} finding
 * @param {import("./inspection-types.js").CoordinateUnit} unit */
export function inspectionEvidence(finding, unit) {
  const { actual } = finding;
  const propertyValue =
    actual &&
    typeof actual === "object" &&
    "property" in actual &&
    "value" in actual;
  const boxes = finding.boxes ?? (finding.box ? [finding.box] : []);
  return {
    ...finding,
    identity: finding.identity ?? finding.id,
    requirementId: finding.requirementId ?? finding.rule,
    label: propertyValue ? String(actual.property) : finding.message,
    observed: evidenceValue(propertyValue ? actual.value : actual, unit),
    expectedLabel: evidenceValue(finding.expected, unit),
    locationLabel: boxes
      .map(
        ({ x, y, width, height }) =>
          `(${x}, ${y}) · ${width} × ${height} ${unit === "cell" ? "cells" : "CSS px"}`,
      )
      .join("\n"),
    authorityLabel:
      finding.diagnostic?.authority ??
      finding.authority ??
      finding.evidenceKind ??
      "rendered",
    exceptionReason: finding.diagnostic?.exception?.trim() || null,
  };
}

/** Aggregate recorded outcomes only. Coverage and enforcement are evaluated
 * before presentation; an empty list is not evidence of a pass.
 * @param {{outcome?: import("./inspection-types.js").ReviewOutcome}[]} entries */
export function inspectionOutcome(entries) {
  const counts = { pass: 0, violation: 0, unassessed: 0, excepted: 0 };
  for (const { outcome } of entries) if (outcome) counts[outcome]++;
  const present = Object.keys(counts).filter((key) => counts[key] > 0);
  const mixed = present.length > 1;
  const outcome = mixed ? "mixed" : (present[0] ?? null);
  const labels = {
    pass: ["Pass", "Passes"],
    violation: ["Violation", "Violations"],
    unassessed: ["Unassessed", "Unassessed"],
    excepted: ["Exception", "Exceptions"],
  };
  const violationAndUnknown =
    mixed &&
    present.length === 2 &&
    counts.violation > 0 &&
    counts.unassessed > 0;
  return {
    counts,
    outcome,
    hasDifferentOutcomes: mixed,
    shortOutcome: violationAndUnknown
      ? "Both"
      : mixed
        ? "Mixed"
        : (labels[outcome]?.[0] ?? "Unassessed"),
    outcomeLabel: violationAndUnknown
      ? "Violation and unassessed evidence"
      : mixed
        ? "Mixed outcomes"
        : (labels[outcome]?.[0] ?? "No assessed evidence"),
    countHeading: mixed || !outcome ? "Findings" : labels[outcome][1],
    rowCountLabel: `${entries.length} finding${entries.length === 1 ? "" : "s"}`,
    summary:
      ["violation", "unassessed", "excepted", "pass"]
        .filter((key) => counts[key] > 0)
        .map(
          (key) =>
            `${counts[key]} ${labels[key][counts[key] === 1 ? 0 : 1].toLowerCase()}`,
        )
        .join(" · ") || "No assessed evidence",
  };
}
