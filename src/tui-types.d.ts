import type {
  InspectionFinding,
  EvidenceBox,
  ReviewOutcome,
} from "./inspection-types.js";

export interface TerminalRun {
  text: string;
  width: number;
  fg?: string;
  bg?: string;
  attributes?: string[];
  underlineColor?: string;
  link?: { url: string; params: string };
  unresolved?: string[];
}
export interface TerminalRegion extends EvidenceBox {
  id: string;
  contentSize: { width: number; height: number };
}
export interface NativeDiagnostic {
  rule: string;
  scope: string;
  regions: string[];
  message: string;
  exception: string;
  authority?: string;
}
export interface CharmedInspection {
  format: "charmed-inspection/v1";
  viewport: { columns: number; rows: number };
  variant: string;
  registered: string[];
  regions: TerminalRegion[];
  hidden: { id: string; reason: string }[];
  diagnostics: NativeDiagnostic[];
  render: { status: "accepted" | "blocked"; preview: boolean };
  capabilities: {
    width: "grapheme";
    foreground: "rgb-or-unresolved";
    background: "rgb-or-unresolved";
    attributes: true;
    hyperlinks: "recorded";
  };
  rows: TerminalRun[][];
}
export interface CharmedCapture {
  version: 2;
  source: {
    framework: "charmed";
    application: string;
    fixture: string;
    state: string;
    variant: string;
    revision: string;
    frameworkRevision: string;
    adapter: { name: string; version: string; revision: string };
  };
  profile: { theme: string; foreground?: string; background?: string };
  inspection: CharmedInspection;
}
export interface TerminalCapture extends CharmedInspection {
  source: CharmedCapture["source"] & {
    render: "native" | "diagnostic-preview";
  };
  profile: CharmedCapture["profile"];
}
export interface TerminalRequirement {
  id: string;
  type: "no-clip" | "semantic-treatment";
  region: string;
  allowHidden?: boolean;
  exception?: string;
  role?: string;
  expected?: string;
}
export interface TerminalContract {
  version: 2;
  scope: {
    application: string;
    fixture: string;
    state: string;
    theme: string;
    viewport: { columns: number; rows: number };
  };
  requirements: TerminalRequirement[];
}
export interface TerminalObservation extends InspectionFinding {
  id: string;
  identity: string;
  requirementId: string;
  target: string;
  rule: string;
  outcome: ReviewOutcome;
  boxes: EvidenceBox[];
  designRules: string[];
  diagnostic?: NativeDiagnostic | null;
}
