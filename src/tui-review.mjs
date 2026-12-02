import { createHash } from "node:crypto";
import { Ajv } from "ajv";
import { designIdsFor } from "./design.mjs";

const text = { type: "string", minLength: 1, maxLength: 4096 };
const dimension = { type: "integer", minimum: 1, maximum: 10000 };
const offset = { type: "integer", minimum: 0, maximum: 1000000 };
const color = { type: "string", pattern: "^#[0-9a-f]{6}$" };
const ascii = /^[ -~]+$/;
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const array = (items, maxItems = 10000) => ({
  type: "array",
  items,
  maxItems,
});
const size = object({ width: offset, height: offset });
const captureSchema = object({
  version: { const: 1 },
  source: object({
    framework: { const: "charmed" },
    fixture: text,
    state: text,
    variant: text,
    revision: { type: "string", pattern: "^[0-9a-f]{40}$" },
    render: { enum: ["native", "diagnostic-replay"] },
  }),
  viewport: object({ columns: dimension, rows: dimension }),
  regions: array(
    object({
      id: text,
      x: offset,
      y: offset,
      width: dimension,
      height: dimension,
      contentSize: size,
    }),
  ),
  diagnostics: array(
    object({
      rule: { const: "content-clipped" },
      scope: text,
      regions: { ...array(text, 1), minItems: 1 },
      message: text,
      exception: { type: "string", maxLength: 4096 },
    }),
  ),
  rows: array(
    array(
      object(
        {
          text: {
            type: "string",
            minLength: 1,
            maxLength: 1000000,
            pattern: "^[^\\u0000-\\u001f\\u007f-\\u009f]*$",
          },
          width: dimension,
          fg: color,
        },
        ["text", "width"],
      ),
    ),
  ),
});
const contractSchema = object({
  version: { const: 1 },
  foreground: array(object({ region: text, role: text, expected: color })),
});
const ajv = new Ajv({ allErrors: true });
const validateCapture = ajv.compile(captureSchema);
const validateContract = ajv.compile(contractSchema);

function indexUnique(items, key, label) {
  const result = new Map();
  for (const item of items) {
    const id = item[key];
    if (result.has(id)) throw new Error("Duplicate " + label + ": " + id);
    result.set(id, item);
  }
  return result;
}

function exceedsAllocation({ width, height, contentSize }) {
  return contentSize.width > width || contentSize.height > height;
}

function validate(capture, contract) {
  if (!validateCapture(capture))
    throw new Error(
      "Invalid TUI capture: " + ajv.errorsText(validateCapture.errors),
    );
  if (!validateContract(contract))
    throw new Error(
      "Invalid TUI contract: " + ajv.errorsText(validateContract.errors),
    );
  const { columns, rows } = capture.viewport;
  if (columns * rows > 1_000_000)
    throw new Error("Terminal viewport exceeds one million cells");
  if (capture.rows.length !== rows)
    throw new Error("Grid row count differs from viewport");
  for (const [index, row] of capture.rows.entries()) {
    let width = 0;
    for (const run of row) {
      if (ascii.test(run.text) && run.width !== run.text.length)
        throw new Error("ASCII width differs from text length in row " + index);
      width += run.width;
    }
    if (width !== columns)
      throw new Error("Grid row " + index + " differs from viewport width");
  }
  const regions = indexUnique(capture.regions, "id", "region");
  for (const { id, x, y, width, height } of regions.values()) {
    if (x > columns - width || y > rows - height)
      throw new Error(
        "Region " + id + " extends outside the terminal viewport",
      );
  }
  const diagnostics = indexUnique(
    capture.diagnostics,
    "scope",
    "clipping diagnostic for",
  );
  for (const { scope, regions: targets } of diagnostics.values()) {
    if (!regions.has(scope) || targets[0] !== scope)
      throw new Error(
        "Clipping diagnostic scope " +
          scope +
          " must match its captured region",
      );
  }
  const blocked = capture.diagnostics.some((d) => !d.exception.trim());
  if (capture.source.render === "native" && blocked)
    throw new Error(
      "An unexcepted native clipping diagnostic blocks the Charmed frame; capture it as a diagnostic replay",
    );
  if (
    capture.source.render === "diagnostic-replay" &&
    !blocked &&
    !capture.regions.some(
      (region) => exceedsAllocation(region) && !diagnostics.has(region.id),
    )
  )
    throw new Error(
      "A diagnostic replay requires evidence of a rejected native frame",
    );
  indexUnique(contract.foreground, "region", "foreground contract for");
  return { regions, diagnostics };
}

function clippingObservation(region, diagnostic) {
  const { x, y, width, height, contentSize } = region;
  let outcome = "pass";
  let message = "Measured content fits its terminal allocation.";
  if (diagnostic && exceedsAllocation(region)) {
    outcome = diagnostic.exception.trim() ? "excepted" : "violation";
    message = diagnostic.message;
  } else if (diagnostic) {
    outcome = "unassessed";
    message =
      "The native clipping diagnostic conflicts with the measured content size.";
  } else if (exceedsAllocation(region)) {
    outcome = "unassessed";
    message =
      "Measured content exceeds its allocation, but the capture has no native clipping diagnostic.";
  }
  return {
    target: region.id,
    rule: "content-clipped",
    outcome,
    message,
    designRules: designIdsFor({ type: "no-clip" }),
    expected: { width, height },
    actual: contentSize,
    diagnostic: diagnostic ?? null,
    boxes: [{ x, y, width, height }],
  };
}

function foregroundObservation(declaration, region, rows) {
  const target = declaration.region;
  const { role, expected } = declaration;
  const colors = new Set();
  const mismatch = [];
  const unknown = [];
  const measured = [];
  const mark = (x, y, width, fg) => {
    const box = { x, y, width, height: 1 };
    if (!fg) {
      unknown.push(box);
      return;
    }
    measured.push(box);
    colors.add(fg);
    if (fg !== expected) mismatch.push(box);
  };
  if (region) {
    for (let y = region.y; y < region.y + region.height; y++) {
      let cursor = 0;
      for (const run of rows[y]) {
        const start = cursor;
        cursor += run.width;
        const left = Math.max(start, region.x);
        const right = Math.min(cursor, region.x + region.width);
        if (left >= right || !run.text.trim()) continue;
        if (ascii.test(run.text)) {
          const slice = run.text.slice(left - start, right - start);
          for (const match of slice.matchAll(/[^ ]+/g))
            mark(left + match.index, y, match[0].length, run.fg);
        } else if (left === start && right === cursor) {
          mark(left, y, right - left, run.fg);
        } else {
          unknown.push({ x: left, y, width: right - left, height: 1 });
        }
      }
    }
  }
  let outcome = "pass";
  let message = "The visible foreground matches the declared role.";
  let boxes = measured;
  if (mismatch.length) {
    outcome = "violation";
    message = "Visible foreground differs from the declared role.";
    boxes = mismatch;
  } else if (!region || unknown.length || !measured.length) {
    outcome = "unassessed";
    message = !region
      ? "The declared region is absent from the capture."
      : "The captured cells do not establish the declared foreground.";
    boxes = unknown;
  }
  return {
    rule: "semantic-treatment",
    target,
    role,
    outcome,
    message,
    designRules: designIdsFor({ type: "semantic-treatment" }),
    expected,
    actual: { colors: [...colors].sort(), unresolved: unknown.length > 0 },
    boxes,
  };
}

export function evaluateTuiCapture(capture, contract) {
  const { regions, diagnostics } = validate(capture, contract);
  const results = [
    ...capture.regions.map((region) =>
      clippingObservation(region, diagnostics.get(region.id)),
    ),
    ...contract.foreground.map((declaration) =>
      foregroundObservation(
        declaration,
        regions.get(declaration.region),
        capture.rows,
      ),
    ),
  ];
  const observations = results.map((result) => {
    const parts = [
      capture.source.fixture,
      capture.source.state,
      capture.viewport.columns,
      capture.viewport.rows,
      result.rule,
      result.target,
      "role" in result ? result.role : null,
    ];
    const id =
      "tui-" +
      createHash("sha256")
        .update(JSON.stringify(parts))
        .digest("hex")
        .slice(0, 16);
    return { id, identity: id, ...result };
  });
  const findings = observations.filter(
    (item) => item.outcome === "violation" || item.outcome === "unassessed",
  );
  return {
    format: "viewrule-tui-report/v1",
    status: findings.length ? "fail" : "pass",
    coordinates: {
      unit: "cell",
      origin: "top-left",
      indexBase: 0,
      extent: "half-open",
    },
    contract,
    capture,
    observations,
    findings,
  };
}
