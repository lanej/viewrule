import { Ajv } from "ajv";

// Decode native facts here; the review evaluator does not implement Charmed's
// render enforcement, glyph-width policy, or terminal color resolution.
const text = { type: "string", minLength: 1, maxLength: 4096 };
const dimension = { type: "integer", minimum: 1, maximum: 4096 };
const offset = { type: "integer", minimum: 0, maximum: 1_000_000 };
const color = { type: "string", pattern: "^#[0-9a-f]{6}$" };
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const array = (items, maxItems = 10000) => ({ type: "array", items, maxItems });
const size = object({ width: offset, height: offset });
const attributes = [
  "bold",
  "faint",
  "italic",
  "reverse",
  "blink",
  "rapid-blink",
  "conceal",
  "strikethrough",
  "underline",
  "double-underline",
  "curly-underline",
  "dotted-underline",
  "dashed-underline",
];
const schema = object({
  version: { const: 2 },
  source: object({
    framework: { const: "charmed" },
    application: text,
    fixture: text,
    state: text,
    variant: text,
    revision: text,
    frameworkRevision: text,
    adapter: object({ name: text, version: text, revision: text }),
  }),
  profile: object({ theme: text, foreground: color, background: color }, [
    "theme",
  ]),
  inspection: object({
    format: { const: "charmed-inspection/v1" },
    viewport: object({ columns: dimension, rows: dimension }),
    variant: { type: "string", maxLength: 4096 },
    registered: array(text),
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
    hidden: array(object({ id: text, reason: text })),
    diagnostics: array(
      object({
        rule: text,
        scope: text,
        regions: array(text),
        message: text,
        exception: { type: "string", maxLength: 4096 },
      }),
    ),
    render: object({
      status: { enum: ["accepted", "blocked"] },
      preview: { type: "boolean" },
    }),
    capabilities: object({
      width: { const: "grapheme" },
      foreground: { const: "rgb-or-unresolved" },
      background: { const: "rgb-or-unresolved" },
      attributes: { const: true },
      hyperlinks: { const: "recorded" },
    }),
    rows: array(
      array(
        object(
          {
            text: { type: "string", minLength: 1, maxLength: 4096 },
            width: dimension,
            fg: color,
            bg: color,
            underlineColor: color,
            attributes: {
              ...array({ enum: attributes }, attributes.length),
              uniqueItems: true,
            },
            link: object({
              url: { type: "string", maxLength: 4096 },
              params: { type: "string", maxLength: 4096 },
            }),
            unresolved: { ...array(text, 32), uniqueItems: true },
          },
          ["text", "width"],
        ),
        4096,
      ),
      4096,
    ),
  }),
});
const ajv = new Ajv({ allErrors: true });
const validateCapture = ajv.compile(schema);
const unsafe = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u;
const ascii = /^[ -~]+$/;

/** @template {{id:string}} T @param {T[]} items @param {string} label */
function unique(items, label) {
  const result = new Map();
  for (const item of items) {
    if (!item.id.trim() || unsafe.test(item.id) || result.has(item.id))
      throw new Error(`Invalid or duplicate ${label}: ${item.id}`);
    result.set(item.id, item);
  }
  return result;
}

/** Native acceptance is evidence, never a Viewrule approval.
 * @param {unknown} input @returns {import("./tui-types.js").TerminalCapture} */
export function readCharmedCapture(input) {
  const capture = /** @type {import("./tui-types.js").CharmedCapture} */ (
    input
  );
  if (!validateCapture(capture))
    throw new Error(
      "Invalid Charmed capture: " + ajv.errorsText(validateCapture.errors),
    );
  const native = capture.inspection;
  const { columns, rows } = native.viewport;
  if (columns * rows > 1_000_000)
    throw new Error("Terminal viewport exceeds one million cells");
  if (native.rows.length !== rows)
    throw new Error("Grid row count differs from viewport");
  for (const [y, row] of native.rows.entries()) {
    let width = 0;
    for (const run of row) {
      if (unsafe.test(run.text))
        throw new Error(`Unsafe terminal text in row ${y}`);
      if (ascii.test(run.text) && run.width !== run.text.length)
        throw new Error(`ASCII width differs from text length in row ${y}`);
      width += run.width;
    }
    if (width !== columns)
      throw new Error(`Grid row ${y} differs from viewport width`);
  }
  const registered = unique(
    native.registered.map((id) => ({ id })),
    "registered region",
  );
  const regions = unique(native.regions, "visible region");
  const hidden = unique(native.hidden, "hidden region");
  for (const { id, x, y, width, height } of regions.values()) {
    if (!registered.has(id) || hidden.has(id))
      throw new Error(`Region ${id} is unregistered or also hidden`);
    if (x > columns - width || y > rows - height)
      throw new Error(`Region ${id} extends outside the terminal viewport`);
  }
  for (const { id, reason } of hidden.values())
    if (!registered.has(id) || !reason.trim())
      throw new Error(`Invalid hidden region ${id}`);
  const diagnosticKeys = new Set();
  for (const diagnostic of native.diagnostics) {
    const key = JSON.stringify([
      diagnostic.rule,
      diagnostic.scope,
      diagnostic.regions,
    ]);
    if (diagnosticKeys.has(key)) throw new Error("Duplicate native diagnostic");
    diagnosticKeys.add(key);
    if (diagnostic.regions.some((id) => !registered.has(id)))
      throw new Error("Native diagnostic references an unregistered region");
    if (
      diagnostic.rule === "content-clipped" &&
      (!regions.has(diagnostic.scope) ||
        diagnostic.regions.length !== 1 ||
        diagnostic.regions[0] !== diagnostic.scope)
    )
      throw new Error("Clipping diagnostic must identify its captured region");
  }
  const blocked = native.diagnostics.some(({ exception }) => !exception.trim());
  if (
    blocked !== (native.render.status === "blocked") ||
    native.render.preview !== blocked
  )
    throw new Error(
      "Native render status contradicts its diagnostics or preview status",
    );
  return {
    source: {
      ...capture.source,
      render: blocked ? "diagnostic-preview" : "native",
    },
    profile: capture.profile,
    ...native,
    diagnostics: native.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      authority: "charmed",
    })),
  };
}
