// Shared evaluated evidence for report presentation. Acquisition and native
// geometry validation remain with the browser or terminal adapter.
export type ReviewOutcome = "pass" | "violation" | "unassessed" | "excepted";
export type CoordinateUnit = "css-px" | "cell";
export interface EvidenceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface InspectionFinding {
  id?: string;
  identity?: string;
  requirementId?: string;
  rule: string;
  outcome?: ReviewOutcome;
  message: string;
  severity?: "error" | "warning";
  target?: string;
  element?: string;
  role?: string;
  actual?: unknown;
  expected?: unknown;
  box?: EvidenceBox | null;
  boxes?: EvidenceBox[];
  designRules?: string[];
  evidenceKind?: string;
  authority?: string;
  diagnostic?: { exception?: string; authority?: string } | null;
}
