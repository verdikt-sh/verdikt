import type { Label, LabelOrigin } from "@repo/sdk/label";

export interface WrittenLabel extends Label {
  origin: LabelOrigin;
  originName: string | null;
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

export type LabelAuthor =
  | { origin: "hand"; name: null }
  | { origin: Exclude<LabelOrigin, "hand">; name: string };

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
