import { Ajv } from "ajv";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { designRuleIds } from "./policy-ids.mjs";
import { checkpointPath } from "./checkpoints.mjs";
import {
  pathSelection,
  validateNames,
  selected,
  reviewStates,
  ruleApplies,
} from "./scopes.mjs";
import {
  readProjectDocuments,
  validateDocumentSources,
} from "./project-documents.mjs";

import { validateReviewScopes } from "./review-scopes.mjs";

const text = { type: "string", minLength: 1 };
const names = { type: "array", minItems: 1, uniqueItems: true, items: text };
const positive = { type: "integer", minimum: 1 };
const designIds = {
  type: "array",
  uniqueItems: true,
  items: { enum: [...designRuleIds] },
};
const object = (properties, required) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required,
});
const scopeSchema = {
  anyOf: [
    names,
    object({ include: names, exclude: { ...names, minItems: 0 } }, ["include"]),
  ],
};
const documentNames = { ...names, minItems: 0, maxItems: 32 };
const documentScopeSchema = {
  anyOf: [
    documentNames,
    object({ include: documentNames, exclude: documentNames }, ["include"]),
  ],
};
const checkpointSchema = object({ name: text, setup: text }, ["name", "setup"]);
const sourceCheckSchema = object(
  {
    id: text,
    command: names,
    targets: names,
    noConfig: { type: "boolean" },
    authority: { enum: ["advisory", "blocking"] },
    enabled: { type: "boolean" },
    version: text,
    format: { enum: ["viewrule", "impeccable"] },
    cwd: text,
    severityMap: {
      type: "object",
      additionalProperties: { enum: ["error", "warning"] },
    },
  },
  ["id", "authority"],
);
// Keep arbitrary command providers compatible; the built-in detector instead
// accepts local targets and resolves its installed executable itself.
const sourceCheckChoice = {
  ...sourceCheckSchema,
  oneOf: [
    {
      required: ["command"],
      not: { anyOf: [{ required: ["targets"] }, { required: ["noConfig"] }] },
    },
    {
      required: ["format", "targets"],
      properties: { format: { const: "impeccable" } },
      not: { required: ["command"] },
    },
  ],
};
/** @type {import("ajv").Schema} */
export const configSchema = object(
  {
    version: { const: 1 },
    baseURL: text,
    enforceOnStop: { type: "boolean" },
    sourcePaths: scopeSchema,
    reviewScopes: {
      type: "array",
      minItems: 1,
      maxItems: 128,
      items: object(
        {
          name: text,
          sourcePaths: scopeSchema,
          dependsOn: { ...names, minItems: 0 },
          pages: scopeSchema,
          viewports: scopeSchema,
          documents: scopeSchema,
          requiredDocuments: { ...names, minItems: 0, maxItems: 32 },
          sourceChecks: { ...names, minItems: 0 },
        },
        ["name", "sourcePaths"],
      ),
    },
    evidenceReuse: object(
      {
        environmentKey: text,
        maxAgeMs: { type: "integer", minimum: 1000, maximum: 86400000 },
      },
      ["environmentKey", "maxAgeMs"],
    ),
    runRetention: object(
      {
        maxRuns: { type: "integer", minimum: 1, maximum: 1000 },
        maxAgeDays: { type: "integer", minimum: 1, maximum: 3650 },
        maxBytes: {
          type: "integer",
          minimum: 1,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      },
      [],
    ),
    accessibility: { type: "boolean" },
    projectDocuments: documentScopeSchema,
    requiredDesignRules: designIds,
    sourceChecks: {
      type: "array",
      uniqueItems: true,
      items: sourceCheckChoice,
    },
    storageState: text,
    timeoutMs: { type: "integer", minimum: 1000, maximum: 120000 },
    detailCapture: object(
      {
        width: { type: "integer", minimum: 256, maximum: 1280 },
        height: { type: "integer", minimum: 256, maximum: 1280 },
        overlap: { type: "integer", minimum: 0, maximum: 128 },
        maxTiles: { type: "integer", minimum: 1, maximum: 256 },
      },
      ["width", "height", "overlap", "maxTiles"],
    ),
    pages: {
      type: "array",
      minItems: 1,
      items: object(
        {
          name: text,
          path: text,
          ready: text,
          media: { enum: ["screen", "print"] },
          textScale: { type: "number", minimum: 1, maximum: 4 },
          captureRegions: {
            type: "array",
            maxItems: 32,
            items: object({ id: text, selector: text }, ["id", "selector"]),
          },
          viewports: scopeSchema,
          checkpoints: { type: "array", minItems: 1, items: checkpointSchema },
        },
        ["name", "path", "ready"],
      ),
    },
    viewports: {
      type: "array",
      minItems: 1,
      items: object({ name: text, width: positive, height: positive }, [
        "name",
        "width",
        "height",
      ]),
    },
  },
  ["version", "pages", "viewports", "sourcePaths", "accessibility"],
);
const common = {
  id: text,
  selector: text,
  severity: { enum: ["error", "warning"] },
  reason: text,
  pages: scopeSchema,
  viewports: scopeSchema,
  optional: { type: "boolean" },
  feedbackId: text,
  designRules: { ...designIds, minItems: 1 },
  sources: names,
};
const semanticName = { type: "string", pattern: "^[a-z][a-z0-9_-]*$" };
const semanticAttribute = { type: "string", pattern: "^data-[a-z][a-z0-9-]*$" };
const semanticStyles = {
  type: "object",
  minProperties: 1,
  propertyNames: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
  additionalProperties: names,
};
const semanticPart = object(
  { selector: text, styles: semanticStyles, count: positive },
  ["selector", "styles"],
);
const semanticTreatment = object(
  {
    self: semanticStyles,
    parts: { type: "array", minItems: 1, items: semanticPart },
  },
  ["self"],
);
const types = {
  "within-bounds": {
    container: text,
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  "required-elements": { required: names },
  "relative-position": {
    from: text,
    to: text,
    relation: { enum: ["left-of", "above"] },
    minGap: { type: "number", minimum: 0 },
    maxGap: { type: "number", minimum: 0 },
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  "reading-column": {
    container: text,
    maxWidth: { type: "number", exclusiveMinimum: 0 },
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  "vertical-order": {
    groups: {
      type: "array",
      minItems: 1,
      items: object({ selector: text, optional: { type: "boolean" } }, [
        "selector",
        "optional",
      ]),
    },
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  align: {
    edge: { enum: ["left", "right", "top", "bottom"] },
    tolerance: { type: "number", minimum: 0 },
  },
  "alignment-residual": {
    items: text,
    edge: { enum: ["left", "right", "top", "bottom", "center-x", "center-y"] },
    maxResidual: { type: "number", minimum: 0 },
  },
  "gap-variance": {
    items: text,
    axis: { enum: ["x", "y"] },
    maxCoefficientOfVariation: { type: "number", minimum: 0 },
  },
  "group-separation": {
    items: text,
    groupSelector: text,
    axis: { enum: ["x", "y"] },
    minRatio: { type: "number", exclusiveMinimum: 1 },
  },
  "peer-footprint": {
    items: text,
    measure: { enum: ["area", "font-size"] },
    maxCoefficientOfVariation: { type: "number", minimum: 0 },
  },
  "chrome-allocation": {
    items: text,
    maxRatio: { type: "number", minimum: 0, maximum: 1 },
  },
  "viewport-growth-yield": {
    items: text,
    keyAttribute: text,
    referenceViewport: text,
    minYield: { type: "number", minimum: 0 },
    minFontSize: { type: "number", exclusiveMinimum: 0 },
  },
  "no-overlap": {},
  "no-clip": {},
  "no-text-overlap": {
    items: text,
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  "select-label-space": {
    tolerance: { type: "number", minimum: 0, maximum: 4 },
  },
  "visible-count": { min: positive },
  "max-height": { max: { type: "number", exclusiveMinimum: 0 } },
  "min-size": {
    minWidth: { type: "number", exclusiveMinimum: 0 },
    minHeight: { type: "number", exclusiveMinimum: 0 },
  },
  "min-font-size": { min: { type: "number", exclusiveMinimum: 0 } },
  "max-text-gap": { items: text, max: { type: "number", minimum: 0 } },
  "repeated-metric": {
    items: text,
    keyAttribute: text,
    requiredKeys: names,
    maxOccurrences: positive,
  },
  "evidence-proximity": {
    evidence: text,
    decision: text,
    maxDistance: { type: "number", minimum: 0 },
  },
  "mark-contrast": {
    substrate: text,
    minRatio: { type: "number", minimum: 1, maximum: 21 },
  },
  "semantic-treatment": {
    roleAttribute: semanticAttribute,
    treatmentAttribute: semanticAttribute,
    roles: {
      type: "object",
      minProperties: 1,
      propertyNames: semanticName,
      additionalProperties: { ...names, items: semanticName },
    },
    treatments: {
      type: "object",
      minProperties: 1,
      propertyNames: semanticName,
      additionalProperties: semanticTreatment,
    },
  },
  style: { property: text, allowed: names },
  attribute: { attribute: text, allowed: names },
  consistent: {
    keyAttribute: text,
    properties: { type: "array", uniqueItems: true, items: text },
    attributes: { type: "array", uniqueItems: true, items: text },
  },
  "comparison-set": {
    keyAttribute: text,
    requiredKeys: { type: "array", uniqueItems: true, items: text },
    minVisibleByViewport: {
      type: "object",
      minProperties: 1,
      additionalProperties: positive,
    },
    preserveFrom: text,
    minFontSize: { type: "number", exclusiveMinimum: 0 },
  },
  context: { required: names },
  "region-density": {
    region: text,
    measure: { enum: ["boxes", "text"] },
    minCoverage: { type: "number", minimum: 0, maximum: 1 },
    maxVerticalGap: { type: "number", minimum: 0 },
  },
};
const optionalFields = {
  "viewport-growth-yield": {
    finiteKeys: names,
  },
  consistent: {
    acrossPages: { type: "boolean" },
    compareSVG: { type: "boolean" },
  },
};
export const ruleSchema = {
  oneOf: Object.entries(types).map(([type, extra]) =>
    object(
      { ...common, type: { const: type }, ...extra, ...optionalFields[type] },
      ["id", "type", "selector", "severity", "reason", ...Object.keys(extra)],
    ),
  ),
};
const ajv = new Ajv({ allErrors: true });
/** @type {import("ajv").ValidateFunction<import("./types.js").SourceCheckProvider[]>} */
const checkSources = ajv.compile({ type: "array", items: sourceCheckChoice });
/** @type {import("ajv").ValidateFunction<import("./types.js").ProjectConfig>} */
const checkConfig = ajv.compile(configSchema);
/** @type {import("ajv").ValidateFunction<import("./types.js").Rule[]>} */
const checkRules = ajv.compile({ type: "array", items: ruleSchema });
function unique(values, label) {
  if (new Set(values).size !== values.length)
    throw new Error(`Duplicate ${label}`);
}
export function validateConfig(config, project) {
  if (!checkConfig(config))
    throw new Error(`Invalid config: ${ajv.errorsText(checkConfig.errors)}`);
  let url;
  if (config.baseURL) {
    url = new URL(config.baseURL);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error("baseURL must be HTTP(S) without embedded credentials");
  } else {
    url = new URL("http://viewrule.invalid/");
  }
  unique(
    config.pages.map((p) => p.name),
    "page name",
  );
  unique(
    config.viewports.map((v) => v.name),
    "viewport name",
  );
  validateSourceChecks(config.sourceChecks ?? []);
  for (const p of config.pages) {
    unique(
      (p.captureRegions ?? []).map((region) => region.id),
      `capture region on page ${p.name}`,
    );
    if (new URL(p.path, url).origin !== url.origin)
      throw new Error(
        config.baseURL
          ? "Page paths must stay on baseURL origin"
          : "Page paths must be relative to the runtime application URL",
      );
    validateNames(
      p.viewports,
      config.viewports.map((v) => v.name),
      `Page ${p.name}: viewport`,
    );
    unique(
      (p.checkpoints ?? []).map((c) => c.name),
      `checkpoint name on page ${p.name}`,
    );
    if (project)
      for (const checkpoint of p.checkpoints ?? [])
        checkpointPath(project, checkpoint.setup);
  }
  pathSelection(config.sourcePaths);
  if (config.projectDocuments) pathSelection(config.projectDocuments);
  validateReviewScopes(config);
  return config;
}
export function validateSourceChecks(providers) {
  if (!checkSources(providers))
    throw new Error(
      `Invalid source checks: ${ajv.errorsText(checkSources.errors)}`,
    );
  unique(
    providers.map((provider) => provider.id),
    "source-check provider ID",
  );
  for (const provider of providers)
    if (
      provider.cwd &&
      (path.isAbsolute(provider.cwd) ||
        provider.cwd.split(/[\\/]/).includes(".."))
    )
      throw new Error("Source-check cwd must stay inside the project");
  for (const provider of providers)
    for (const target of provider.targets ?? [])
      if (
        path.isAbsolute(target) ||
        path.win32.isAbsolute(target) ||
        /^[a-z]+:/i.test(target) ||
        target.split(/[\\/]/).includes("..") ||
        target.includes("\0")
      )
        throw new Error(
          "Impeccable targets must be local paths inside the project; URL scans require viewrule check or an explicit external provider.",
        );
  return providers;
}
export function validateRules(rules) {
  if (!checkRules(rules))
    throw new Error(`Invalid rules: ${ajv.errorsText(checkRules.errors)}`);
  unique(
    rules.map((r) => r.id),
    "rule ID",
  );
  for (const rule of rules)
    if (
      rule.type === "consistent" &&
      !rule.properties.length &&
      !rule.attributes.length &&
      !rule.compareSVG
    )
      throw new Error(
        `Rule ${rule.id}: choose a property, attribute, or SVG content to compare`,
      );
    else if (rule.type === "relative-position" && rule.minGap > rule.maxGap)
      throw new Error(`Rule ${rule.id}: minGap must not exceed maxGap`);
    else if (
      rule.type === "viewport-growth-yield" &&
      rule.finiteKeys?.some((key) => key.trim() !== key || !key.trim())
    )
      throw new Error(
        `Rule ${rule.id}: finiteKeys must contain nonempty, trimmed identities`,
      );
    else if (rule.type === "semantic-treatment") {
      if (rule.roleAttribute === rule.treatmentAttribute)
        throw new Error(
          `Rule ${rule.id}: roleAttribute and treatmentAttribute must be distinct`,
        );
      for (const [role, permitted] of Object.entries(rule.roles))
        for (const treatment of permitted)
          if (!Object.hasOwn(rule.treatments, treatment))
            throw new Error(
              `Rule ${rule.id}: role ${role} references unknown treatment ${treatment}`,
            );
      for (const contract of Object.values(rule.treatments))
        for (const styles of [
          contract.self,
          ...(contract.parts ?? []).map((part) => part.styles),
        ])
          for (const values of Object.values(styles))
            if (values.some((value) => value.trim() !== value || !value.trim()))
              throw new Error(
                `Rule ${rule.id}: allowed computed styles must be nonempty and trimmed`,
              );
    } else if (rule.type === "attribute" && !rule.designRules)
      throw new Error(
        `Rule ${rule.id}: attribute checks must cite designRules`,
      );
  return rules;
}
/** @param {import("./types.js").Rule[]} global @param {import("./types.js").Rule[]} local */
export function mergeRules(global, local) {
  validateRules(global);
  validateRules(local);
  return [...new Map([...global, ...local].map((r) => [r.id, r])).values()];
}
export async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT" && fallback !== undefined) return fallback;
    throw err;
  }
}
export async function loadProject(project, globalDir) {
  const file = path.join(project, ".ui-review/config.json");
  let raw;
  try {
    raw = await readJSON(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    throw new Error(
      `No Viewrule configuration at ${file}. Run viewrule init in the application root, or restore its committed setup files. Git worktrees do not inherit uncommitted .ui-review files; see docs/worktrees.md.`,
      { cause: error },
    );
  }
  const config = validateConfig(raw, project);
  const local = await readJSON(path.join(project, ".ui-review/rules.json"), []);
  const rules = mergeRules(
    await readJSON(path.join(globalDir, "rules.json"), []),
    local,
  );
  validateRuleScopes(local, config);
  const projectDocuments = await readProjectDocuments(
    project,
    config.projectDocuments,
  );
  validateReviewScopes(config, projectDocuments);
  const states = [...reviewStates(config)];
  const active = rules.filter((rule) =>
    states.some(({ page, viewport }) =>
      ruleApplies(rule, page.name, viewport.name),
    ),
  );
  // Inactive global rules remain portable between projects, but an active
  // comparative measurement must have the same capture contract as a local one.
  for (const rule of active)
    if (rule.type === "viewport-growth-yield")
      validateGrowthScopes(rule, config);
  validateDocumentSources(active, projectDocuments);
  return { config, rules, projectDocuments };
}
/** @param {import("./types.js").Rule} rule @param {import("./types.js").ProjectConfig} config */
function validateGrowthScopes(rule, config) {
  for (const page of config.pages.filter((p) => selected(p.name, rule.pages))) {
    const active = config.viewports.filter(
      (v) =>
        selected(v.name, rule.viewports) && selected(v.name, page.viewports),
    );
    if (!active.length) continue;
    if (!active.some((v) => v.name === rule.referenceViewport))
      throw new Error(
        `Rule ${rule.id}: referenceViewport must be captured for page ${page.name}`,
      );
    if (active.length < 2)
      throw new Error(
        `Rule ${rule.id}: viewport-growth-yield needs at least two captured viewports for page ${page.name}`,
      );
  }
}
/** @param {import("./types.js").Rule[]} rules @param {import("./types.js").ProjectConfig} config */
export function validateRuleScopes(rules, config) {
  for (const r of rules) {
    validateNames(
      r.pages,
      config.pages.map((p) => p.name),
      `Rule ${r.id}: page`,
    );
    validateNames(
      r.viewports,
      config.viewports.map((v) => v.name),
      `Rule ${r.id}: viewport`,
    );
    if (r.type === "comparison-set") {
      const active = config.viewports.filter((v) =>
        selected(v.name, r.viewports),
      );
      if (!active.some((v) => v.name === r.preserveFrom))
        throw new Error(
          `Rule ${r.id}: preserveFrom must name an active viewport`,
        );
      for (const name of Object.keys(r.minVisibleByViewport))
        if (!active.some((v) => v.name === name))
          throw new Error(
            `Rule ${r.id}: count targets an inactive viewport ${name}`,
          );
      for (const v of active)
        if (!r.minVisibleByViewport[v.name])
          throw new Error(`Rule ${r.id}: missing visible count for ${v.name}`);
    }
    if (r.type === "viewport-growth-yield") validateGrowthScopes(r, config);
  }
}
