# DR-021 — Rule of Color Scope

**Principle:** Color and containment follow the scope of the meaning.

**Requirement:** Apply color and containment at the narrowest semantic scope
that preserves recognition, grouping, interaction, and task-relevant emphasis.
Decide independently what color means, whether containment improves the
relationship, and how much attention the treatment deserves. Justify added
visual weight against a simpler alternative; do not minimize it at the expense
of recognition, grouping, or interaction.
A value, entity, relationship, control, or region may warrant a different
treatment. Do not introduce a boundary merely to add color, or use a larger
colored surface when a smaller treatment communicates the same information
equally well.

**Why:** Color draws attention; containment implies membership, separation, or
interaction. Repeated, indiscriminate fills and pills compete with more
important distinctions. DR-016 governs which color encoding represents the data;
DR-013 governs the intended attention order; DR-008 governs whether decoration
earns its weight. This rule governs the visual scope of those encodings.

**Default:** Use the least emphatic treatment that satisfies the task. Color and
containment are independent: a neutral pill can be useful without color, and
colored text can be useful without a pill.

**Application:** Choose the treatment by semantic role, not by the data type or
the availability of a component.

**Plain text:** Use for ordinary values and categories, especially when a table
column, label, or alignment already establishes their role.

**Colored text:** Use when the meaning belongs to the value itself, such as a
late deviation or an exceptional state. Preserve readable contrast and a label
or other non-color distinction.

**Colored marker:** Use when identity must correspond across views, such as a
route in a map, legend, and detail list. Keep the text neutral if coloring the
label adds no value; retain the identity in text.

**Neutral pill:** Use when a discrete boundary is meaningful: a removable
filter, a bounded token, or a category that must be distinguished from surrounding
prose. A table column already establishes the category; it does not inherently
need pills. Color is not a prerequisite for containment. A noninteractive badge
must not imply an action.

**Tinted pill:** Use when a discrete boundary and a semantic color are both
necessary, such as an independently scanned warning state. Foreground and
background can be tonal variants of the same semantic hue; they are not two
independent encodings. Compare against equally legible colored text, not only
uncolored text. Ordinary states need not receive equal emphasis to exceptions.

**Compound pill:** Join two segments only when each conveys a distinct part of
one meaningful unit and the boundary between them is informative. For example,
a blue route identifier linked to its plotted identity and an amber risk state.
A neutral key and colored value are sufficient if only the value carries a
semantic color. Use two semantic hues only if both mappings are useful and
remain intelligible without color. Do not join unrelated fields or imply a single
control when there are separate actions.

**Solid fill:** Reserve stronger treatment for a task-priority state, selected
control, or primary action whose additional salience is justified. A fill
should not turn a passive state into something that appears actionable.

**Colored region:** Use a tinted background or accent edge when the condition
applies to the enclosed content as a whole, such as an error with its recovery
instructions. Do not color a card or row merely because one descendant has an
exception. Row treatment is particularly useful when the task requires
tracking an affected record across columns; status-only lookup may need less.

**Exception:** Dense categorical comparison, cross-view identity, selection,
interactive controls, critical warnings, and accessibility needs may justify
repeated or stronger treatments. A small marker is not sufficient if users
cannot distinguish it reliably. Preserve readable contrast, text and control
affordances; reducing visual weight must not hide essential information.

**Review:** Ask independently whether semantic color and a discrete boundary
are useful. If neither is needed, use plain text. If only color is needed, use
colored text or a marker. If only a boundary is needed, use a neutral token.
If both are needed, use a semantic token. Join segments only when their
relationship must remain visually intact; choose one or two hues according to
the independently meaningful mappings. Evaluate regional scope and salience
separately; a stronger fill is not an automatic escalation. Inspect the rendered
interface in context. Identify the meaning and scope of each colored element
and the relationship each boundary expresses.
Check whether weaker treatment preserves the same utility, whether ordinary
states compete with actionable exceptions, and whether compound segments express
independently meaningful roles. Essential distinctions must survive removal of
color. Explicit project-specific `style`, `consistent`, and contrast checks can
support review of a declared implementation; they do not determine meaningful
scope or perceived salience. No universal color-area, saturation, or pill-count
threshold is implied.

**Computationally falsifiable:** The opt-in `semantic-treatment` check compares
visible elements' declared roles and treatment names with a project-authored
permission map, then checks actual computed CSS on each element and its declared
parts. Missing declarations or evidence are unassessed, not passes. The check
cannot decide whether the declared role or treatment is appropriate, whether an
undeclared surface extends the encoding, or whether the result has useful
salience. See the [semantic treatment contract](https://github.com/lanej/viewrule/blob/main/docs/ui-review.md#semantic-treatment-dr-021).
[Good/bad example](../examples/composition.html?rule=DR-021). The gallery
includes nineteen paired treatments spanning ordinary categories, value and
identity color, removable filters, warning tokens, compound tokens with one or
two semantic hues, primary and selected controls, local and regional conditions,
shared context, and dense category comparison. Each pair declares its task;
the same treatment may be appropriate or inappropriate in different contexts.
A treatment spectrum holds the information constant across eight alternatives,
and a decision reference separates color, containment, regional scope, and
salience.
