import type { Label } from "@repo/sdk/label";

export interface LabelRedirect extends Label {
  toKey: string | null;
  toValue: string | null;
  hiddenBefore: Date | null;
  namedAt: Date;
  deleted: boolean;
}

export interface LabelName extends LabelRedirect {
  namedBy: string;
}

export interface RenamedLabel {
  label: Label;
  now: Label;
}

export interface LabelNameUndo {
  before: LabelRedirect;
  changedAt: Date;
}
