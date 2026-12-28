import type { QuoteAnchor } from "@repo/passage/quote-anchor";
import type { Placement } from "@repo/passage/resolve";

import type { AnchorCapture, AnchoredThread } from "~/lib/comment-anchor";

export type ReaderComments = {
  threads: readonly { id: string; anchor: QuoteAnchor }[];
  selected: string | null;
  unread: ReadonlySet<string>;
  draft: AnchorCapture | null;
  sent: { threadId: string; placement: Placement } | null;
  onSelect: (threadId: string | null) => void;
  onAnchored: (placed: ReadonlyMap<string, AnchoredThread | null>) => void;
  onPlaced: (threadId: string) => void;
  onCapture: ((capture: AnchorCapture | null) => void) | null;
  onHost: (under: HTMLElement | null) => void;
  outdated: boolean;
  onEnd: (end: HTMLElement | null) => void;
  selectedOutdated: boolean;
};
