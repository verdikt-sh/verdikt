import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";

export type StepChange = "same" | "added" | "changed" | "removed";

export type LinkChange = "same" | "added" | "removed";

export interface ChangedEdge {
  answer: string | null;
  to: string | null;
  change: LinkChange;
}

export interface ComparedStep {
  id: string;
  step: Step;
  change: StepChange;
  linkChanged: boolean;
  before: number | null;
  after: number | null;
  next: ChangedEdge[];
}

export interface ChangeCount {
  added: number;
  changed: number;
  removed: number;
  linksChanged: number;
}

export interface FlowComparison {
  steps: ComparedStep[];
  count: ChangeCount;
}
