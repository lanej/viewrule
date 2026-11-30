const compositionRoot = document.getElementById("composition-examples");
const compositionPicker = /** @type {HTMLSelectElement} */ (
  document.getElementById("rule-picker")
);
const compositionParams = new URLSearchParams(location.search);
const compositionCopy = {
  "DR-017": [
    "Compare three carrier pickup windows using the same left anchor.",
    "The carrier names share one intentional left anchor.",
    "The middle carrier name drifts 24 CSS pixels from its peers.",
  ],
  "DR-018": [
    "Review three equally related steps in one handoff checklist.",
    "Equal 12-pixel gaps preserve the declared peer rhythm.",
    "An extra 24-pixel gap implies a group boundary that this checklist does not have.",
  ],
  "DR-019": [
    "Use a wider release queue to compare more distinct shipments without losing the first three.",
    "At 1280 pixels, a second column exposes all six readable shipment identities.",
    "At 1280 pixels, the same three shipment cards only stretch across the larger region.",
  ],
  "DR-020": [
    "Inspect three carrier plans with equal declared task priority.",
    "The peers receive comparable card areas without requiring page symmetry.",
    "The middle peer receives 1.8 times its neighbors’ width despite equal priority.",
  ],
  "DR-021": [
    "Nineteen paired examples: choose the treatment that fits each task.",
    "Use the smallest effective scope.",
    "Avoid unnecessary or insufficient visual emphasis.",
  ],
};
function renderComposition() {
  const selected = compositionRoot.dataset.fixedRule || compositionPicker.value;
  const id = Object.hasOwn(compositionCopy, selected) ? selected : "DR-017";
  compositionPicker.value = id;
  document.getElementById("composition-task").textContent =
    compositionCopy[id][0];
  const quality = compositionParams.get("quality");
  if (["good", "bad"].includes(quality))
    compositionRoot.dataset.quality = quality;
  const scope = id === "DR-021";
  const gallery = /** @type {HTMLElement} */ (
    compositionRoot.querySelector(".scope-gallery")
  );
  const standardPair = /** @type {HTMLElement} */ (
    compositionRoot.querySelector(".composition-pair")
  );
  gallery.hidden = !scope;
  standardPair.hidden = scope;
  if (scope) renderScopeGallery(quality);
  else gallery.replaceChildren();
  compositionRoot.dataset.mode = compositionParams.get("mode") || "queue";
  for (const variant of scope ? [] : ["good", "bad"]) {
    const panel = /** @type {HTMLElement} */ (document.getElementById(variant));
    panel.hidden = Boolean(quality && quality !== variant);
    panel.querySelector(".explanation").textContent =
      compositionCopy[id][variant === "good" ? 1 : 2];
    panel
      .querySelector(".sample")
      .replaceChildren(
        /** @type {HTMLTemplateElement} */ (
          document.getElementById(`scene-${id}`)
        ).content.cloneNode(true),
      );
    if (id === "DR-019" && compositionRoot.dataset.mode === "finite") {
      panel
        .querySelectorAll(".queue li:nth-child(n + 4)")
        .forEach((item) => item.remove());
      panel.querySelector(".economy-surface header p").textContent =
        "Compare this complete three-record handoff. Every relevant shipment identity is already visible.";
      panel.querySelector(".economy-surface footer").textContent =
        "Complete three-record queue · all relevant shipments visible";
      panel.querySelector(".explanation").textContent =
        "The complete finite task stays readable at both widths; additional whitespace is allowed.";
    }
  }
  if (!compositionRoot.dataset.fixedRule) {
    const url = new URL(location.href);
    url.searchParams.set("rule", id);
    history.replaceState(null, "", url);
  }
  compositionRoot.dataset.rule = id;
  compositionRoot.dataset.ready = "true";
}

// Color scope compares treatments case by case. Each pair is cloned from one
// source of content, so styling can change without silently changing the facts.
function renderScopeGallery(quality) {
  const gallery = /** @type {HTMLElement} */ (
    compositionRoot.querySelector(".scope-gallery")
  );
  const template = /** @type {HTMLTemplateElement} */ (
    document.getElementById("scene-DR-021")
  );
  gallery.replaceChildren(template.content.cloneNode(true));
  if (compositionParams.get("mode") === "semantic-treatment") {
    gallery.querySelector(".scope-supplement")?.remove();
    for (const item of gallery.querySelectorAll(".scope-case"))
      if (!item.querySelector("[data-semantic-role]")) item.remove();
  }
  for (const item of gallery.querySelectorAll(".scope-case")) {
    const article = /** @type {HTMLElement} */ (item);
    const sample = article.querySelector(".scope-preview");
    const pair = document.createElement("div");
    pair.className = "scope-pair";
    for (const variant of ["good", "bad"]) {
      const panel = document.createElement("section");
      panel.className = `scope-variant scope-${variant}`;
      panel.hidden = Boolean(quality && quality !== variant);
      const heading = document.createElement("h4");
      heading.textContent =
        variant === "good" ? "Good for this task" : "Bad for this task";
      const explanation = document.createElement("p");
      explanation.textContent = article.dataset[variant];
      panel.append(heading, sample.cloneNode(true), explanation);
      pair.append(panel);
    }
    sample.replaceWith(pair);
  }
}

compositionRoot.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const button = /** @type {HTMLButtonElement | null} */ (
    event.target.closest("button[data-scope-action]")
  );
  if (!button) return;
  const sample = button.closest(".scope-preview");
  if (!sample) return;
  const output = sample.querySelector("[data-scope-output]");
  const action = button.dataset.scopeAction;
  if (action === "remove" || action === "restore") {
    for (const filter of sample.querySelectorAll(".scope-filter")) {
      const control = /** @type {HTMLButtonElement} */ (filter);
      if (action === "restore" || control === button)
        control.hidden = action === "remove";
    }
    const count = sample.querySelectorAll(".scope-filter:not([hidden])").length;
    output.textContent = `${count} active filter${count === 1 ? "" : "s"}`;
    if (action === "remove")
      /** @type {HTMLButtonElement} */ (
        sample.querySelector(
          ".scope-filter:not([hidden]), [data-scope-action='restore']",
        )
      ).focus();
  } else if (action === "range") {
    for (const control of sample.querySelectorAll(
      "[data-scope-action='range']",
    ))
      control.setAttribute("aria-pressed", String(control === button));
    output.textContent = `Selected range: ${button.textContent}`;
  } else {
    output.textContent =
      action === "apply"
        ? "View applied"
        : action === "preview"
          ? "Preview shown; not applied"
          : "Preview not applied";
  }
});

compositionPicker.value = compositionParams.get("rule") || "DR-017";
compositionPicker.addEventListener("change", renderComposition);
renderComposition();
