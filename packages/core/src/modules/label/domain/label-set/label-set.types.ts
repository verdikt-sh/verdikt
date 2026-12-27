import type { Label, LabelOrigin } from "@repo/sdk/label";

export interface WrittenLabel extends Label {
  origin: LabelOrigin;
  originName: string | null;
  runId: string | null;
  setBy: string;
  setAt: Date;
}

export interface LabelChange {
  set: readonly Label[];
  remove: readonly string[];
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
