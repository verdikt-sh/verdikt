import type { Placement } from "@repo/passage/resolve";
import type { SourceLine } from "@repo/passage/source-line";
import type { CommentAnchor } from "@repo/sdk";

export type AnchoredThread = { placement: Placement; source: SourceLine };

export type AnchorCapture = { anchor: CommentAnchor; placement: Placement };
