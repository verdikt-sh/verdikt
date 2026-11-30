import type { CommentAnchor } from "@repo/sdk";

export type Placement = {
  block: number;
  unit: number;
  start: number;
  end: number;
};

export type SourceLine = {
  line: number;
  columns: readonly [start: number, end: number] | null;
};

export type AnchoredThread = { placement: Placement; source: SourceLine };

export type AnchorCapture = { anchor: CommentAnchor; placement: Placement };
