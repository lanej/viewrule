import { Ajv } from "ajv";
import { designIdsFor, readDesignPolicy } from "./design.mjs";
import { digest, engineFingerprint, engineVersion } from "./fingerprints.mjs";
import { readCharmedCapture } from "./tui-charmed.mjs";

const text = { type: "string", minLength: 1, maxLength: 4096, pattern: "\\S" };
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const identity = { id: text, region: text };
const schema = object({
  version: { const: 2 },
  scope: object({
    application: text,
    fixture: text,
    state: text,
    theme: text,
    viewport: object({
      columns: { type: "integer", minimum: 1, maximum: 4096 },
      rows: { type: "integer", minimum: 1, maximum: 4096 },
    }),
  }),
  requirements: {
    type: "array",
    minItems: 1,
    maxItems: 10000,
    items: {
      oneOf: [
        object(
          {
            ...identity,
            type: { const: "no-clip" },
            allowHidden: { type: "boolean" },
            exception: text,
          },
          ["id", "type", "region"],
        ),
        object({
          ...identity,
          type: { const: "semantic-treatment" },
          role: text,
          expected: { type: "string", pattern: "^#[0-9a-f]{6}$" },
        }),
      ],
    },
  },
});
const ajv = new Ajv({ allErrors: true });
const validateContract = ajv.compile(schema);
const ascii = /^[ -~]+$/;

/** @param {unknown} input @returns {import("./tui-types.js").TerminalContract} */
function contractInput(input) {
  const contract = /** @type {import("./tui-types.js").TerminalContract} */ (
    input
  );
  if (!validateContract(contract))
    throw new Error(
      "Invalid TUI contract (at least one required check is necessary): " +
        ajv.errorsText(validateContract.errors),
    );
  const ids = new Set();
  for (const requirement of contract.requirements) {
    if (ids.has(requirement.id))
      throw new Error("Duplicate terminal requirement: " + requirement.id);
    ids.add(requirement.id);
  }
  return contract;
}

/** @param {import("./tui-types.js").TerminalRequirement} requirement */
function observation(requirement) {
  return {
    requirementId: requirement.id,
    rule:
      requirement.type === "no-clip" ? "content-clipped" : "semantic-treatment",
    target: requirement.region,
    severity: /** @type {const} */ ("error"),
    authority: "project-contract",
    evidenceKind:
      requirement.type === "no-clip" ? "native-diagnostic" : "terminal-cells",
    designRules: designIdsFor({ type: requirement.type }),
  };
}

/** @param {import("./tui-types.js").TerminalRequirement} requirement @param {string} message */
function unassessed(requirement, message) {
  return {
    ...observation(requirement),
    outcome: /** @type {const} */ ("unassessed"),
    message,
    expected:
      requirement.expected ?? "Required visible region with measured content",
    actual: null,
    boxes: [],
  };
}

/** @param {import("./tui-types.js").TerminalRequirement} requirement
 * @param {import("./tui-types.js").TerminalRegion} region
 * @param {import("./tui-types.js").NativeDiagnostic} [diagnostic] */
function clippingObservation(requirement, region, diagnostic) {
  const { x, y, width, height, contentSize } = region;
  const clipped = contentSize.width > width || contentSize.height > height;
  /** @type {import("./inspection-types.js").ReviewOutcome} */
  let outcome = "pass";
  let message = "Measured content fits its terminal allocation.";
  if (clipped && diagnostic) {
    const permitted =
      diagnostic.exception.trim() &&
      requirement.exception === diagnostic.exception;
    outcome = permitted ? "excepted" : "violation";
    message = permitted
      ? diagnostic.message +
        " The project contract explicitly permits this native exception."
      : diagnostic.message;
  } else if (clipped || diagnostic) {
    outcome = "unassessed";
    message =
      "Native clipping diagnostics and measured content do not establish a consistent result.";
  }
  return {
    ...observation(requirement),
    outcome,
    message,
    expected: { width, height },
    actual: contentSize,
    diagnostic: diagnostic ?? null,
    boxes: [{ x, y, width, height }],
  };
}

/** @param {import("./inspection-types.js").EvidenceBox[]} boxes */
function mergeBoxes(boxes) {
  const merged = [];
  for (const box of boxes) {
    const last = merged.at(-1);
    if (
      last &&
      last.y === box.y &&
      last.height === box.height &&
      last.x + last.width === box.x
    )
      last.width += box.width;
    else merged.push({ ...box });
  }
  return merged;
}

/** @param {import("./tui-types.js").TerminalRequirement} requirement
 * @param {import("./tui-types.js").TerminalRegion} region
 * @param {import("./tui-types.js").TerminalCapture} capture */
function foregroundObservation(requirement, region, capture) {
  const colors = new Set();
  const mismatch = [],
    unknown = [],
    measured = [];
  const mark = (x, y, width, run) => {
    const box = { x, y, width, height: 1 };
    const attributes = new Set(run.attributes ?? []);
    const reversed = attributes.has("reverse");
    const paint = reversed ? run.bg : run.fg;
    const field = reversed ? "background:" : "foreground:";
    const unsupported = ["faint", "conceal", "blink", "rapid-blink"].some(
      (value) => attributes.has(value),
    );
    if (
      !paint ||
      unsupported ||
      run.unresolved?.some((value) => value.startsWith(field))
    ) {
      unknown.push(box);
      return;
    }
    measured.push(box);
    colors.add(paint);
    if (paint !== requirement.expected) mismatch.push(box);
  };
  for (let y = region.y; y < region.y + region.height; y++) {
    let cursor = 0;
    for (const run of capture.rows[y]) {
      const start = cursor;
      cursor += run.width;
      const left = Math.max(start, region.x),
        right = Math.min(cursor, region.x + region.width);
      if (left >= right || !run.text.trim()) continue;
      if (ascii.test(run.text)) {
        const slice = run.text.slice(left - start, right - start);
        for (const match of slice.matchAll(/[^ ]+/g))
          mark(left + match.index, y, match[0].length, run);
      } else if (
        left === start &&
        right === cursor &&
        !/\s/u.test(run.text) &&
        /[^\p{Mark}\p{Format}]/u.test(run.text)
      ) {
        mark(left, y, right - left, run);
      } else unknown.push({ x: left, y, width: right - left, height: 1 });
    }
  }
  /** @type {import("./inspection-types.js").ReviewOutcome} */
  let outcome = "pass";
  let message =
    "The measured foreground matches the declared role in this profile.";
  let boxes = measured;
  if (mismatch.length) {
    outcome = "violation";
    message = "Measured foreground differs from the declared role.";
    boxes = mismatch;
  } else if (unknown.length || !measured.length) {
    outcome = "unassessed";
    message = "The captured cells do not establish the declared foreground.";
    boxes = unknown.length
      ? unknown
      : [
          {
            x: region.x,
            y: region.y,
            width: region.width,
            height: region.height,
          },
        ];
  }
  return {
    ...observation(requirement),
    role: requirement.role,
    outcome,
    message,
    expected: requirement.expected,
    actual: {
      colors: [...colors].sort(),
      unresolved: unknown.length > 0 || !measured.length,
    },
    boxes: mergeBoxes(boxes),
  };
}

/** Required targets are independent of the captured inventory. Stable keys follow
 * the contract; separate content hashes identify this particular evidence.
 * @param {unknown} input @param {unknown} contractData */
export async function evaluateTuiCapture(input, contractData) {
  const capture = readCharmedCapture(input);
  const contract = contractInput(contractData);
  const regions = new Map(capture.regions.map((region) => [region.id, region]));
  const hidden = new Map(capture.hidden.map((region) => [region.id, region]));
  const scope = {
    application: capture.source.application,
    fixture: capture.source.fixture,
    state: capture.source.state,
    theme: capture.profile.theme,
    viewport: capture.viewport,
  };
  const scopeMatches = digest(scope) === digest(contract.scope);
  const usedDiagnostics = new Set();
  /** @type {(Omit<import("./tui-types.js").TerminalObservation, "id" | "identity">)[]} */
  const results = contract.requirements.map((requirement) => {
    if (!scopeMatches)
      return unassessed(
        requirement,
        "The capture does not match the required application, state, theme, or viewport.",
      );
    const region = regions.get(requirement.region);
    if (!region) {
      const omission = hidden.get(requirement.region);
      if (omission && requirement.type === "no-clip" && requirement.allowHidden)
        return {
          ...observation(requirement),
          outcome: /** @type {const} */ ("excepted"),
          message:
            "The project contract permits this explicitly hidden region.",
          expected: "Visible or explicitly hidden with a reason",
          actual: { hidden: true, reason: omission.reason },
          boxes: [],
          diagnostic: {
            rule: "region-hidden",
            scope: requirement.region,
            regions: [requirement.region],
            message: omission.reason,
            exception: omission.reason,
            authority: "charmed",
          },
        };
      return unassessed(
        requirement,
        omission
          ? "The required visible region is hidden: " + omission.reason
          : "The required region is absent from the capture.",
      );
    }
    if (requirement.type === "semantic-treatment")
      return foregroundObservation(requirement, region, capture);
    const diagnostic = capture.diagnostics.find(
      (item) => item.rule === "content-clipped" && item.scope === region.id,
    );
    if (diagnostic) usedDiagnostics.add(diagnostic);
    return clippingObservation(requirement, region, diagnostic);
  });
  // Native rejection remains a failure if a project omitted a matching check.
  // Accepted native exceptions remain recorded facts, not implicit approvals.
  for (const diagnostic of capture.diagnostics) {
    if (diagnostic.exception.trim() || usedDiagnostics.has(diagnostic))
      continue;
    results.push({
      requirementId: `native:${diagnostic.rule}:${diagnostic.scope}`,
      rule: diagnostic.rule,
      target: diagnostic.scope,
      severity: "error",
      authority: "native-enforcement",
      evidenceKind: "native-diagnostic",
      outcome: "violation",
      message: diagnostic.message,
      expected: "Accepted native render",
      actual: "Blocked native render",
      diagnostic,
      designRules:
        diagnostic.rule === "content-clipped"
          ? designIdsFor({ type: "no-clip" })
          : [],
      boxes: diagnostic.regions.flatMap((id) => {
        const region = regions.get(id);
        return region
          ? [
              {
                x: region.x,
                y: region.y,
                width: region.width,
                height: region.height,
              },
            ]
          : [];
      }),
    });
  }
  const observations = results.map((result) => {
    const id =
      "tui-" +
      digest([
        "terminal",
        contract.scope,
        result.authority,
        result.requirementId,
        result.target,
        result.authority === "native-enforcement"
          ? [...result.diagnostic.regions].sort()
          : null,
      ]).slice(0, 16);
    return { id, identity: id, ...result };
  });
  const required = observations.slice(0, contract.requirements.length);
  const count = (outcome) =>
    required.filter((item) => item.outcome === outcome).length;
  const findings = observations.filter(
    (item) => item.outcome === "violation" || item.outcome === "unassessed",
  );
  const [version, sha256, policy] = await Promise.all([
    engineVersion(),
    engineFingerprint(),
    readDesignPolicy(),
  ]);
  const provenance = {
    captureSHA256: digest(input),
    contractSHA256: digest(contract),
    evaluator: { name: "viewrule", version, sha256 },
    policySHA256: policy.sha256,
  };
  return {
    format: "viewrule-tui-report/v2",
    status: findings.length ? "fail" : "pass",
    coordinates: {
      unit: "cell",
      origin: "top-left",
      indexBase: 0,
      extent: "half-open",
    },
    coverage: {
      required: required.length,
      assessed: required.length - count("unassessed"),
      passed: count("pass"),
      violations: count("violation"),
      unassessed: count("unassessed"),
      excepted: count("excepted"),
    },
    provenance: { ...provenance, evidenceId: digest(provenance) },
    limitations: [
      "Only the declared checks in this application state and terminal profile are assessed.",
      "Foreground checks do not establish appropriate semantic roles, color scope, contrast, keyboard behavior, or physical glyph metrics.",
      "Default and palette-dependent paint, faint or concealed ink, and unresolved cell boundaries do not establish a foreground pass.",
      "The HTML projects recorded cell geometry; browser fonts, default paint, and faint intensity are presentation approximations. Blink and terminal hyperlinks remain inert.",
      "Native exceptions are application policy evidence, not human Viewrule approvals. This report does not update browser verification state.",
    ],
    designPolicy: {
      sha256: policy.sha256,
      rules: policy.rules.filter((rule) =>
        observations.some((item) => item.designRules.includes(rule.id)),
      ),
    },
    contract,
    capture,
    observations,
    findings,
  };
}
