import type { Label, LabelOrigin } from "@repo/sdk/label";

export interface WrittenLabel extends Label {
  origin: LabelOrigin;
  originName: string | null;
  runId: string | null;
  setBy: string;
  setAt: Date;
}

export interface LabelledTaskRow {
  taskId: string;
  labels: readonly WrittenLabel[];
}

export interface LabelChange {
  set: readonly Label[];
  remove: readonly string[];
}

export interface LabelSource {
  origin: Exclude<LabelOrigin, "hand">;
  name: string;
  runId: string | null;
}

export type LabelFill =
  | { kind: "filled" }
  | { kind: "same" }
  | { kind: "removed" }
  | { kind: "kept"; label: Label };

export interface FoundLabel extends Label {
  by: string;
}

export interface LabelWriter {
  orgId: string;
  owner: string;
}

export interface LabelledTask extends LabelWriter {
  mine: boolean;
  takenBack: boolean;
}

export interface UsedLabel {
  label: Label;
  tasks: number;
}
