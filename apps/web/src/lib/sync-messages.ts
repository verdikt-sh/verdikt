export type SyncCode = "SYNC.REFUSED_ONE" | "SYNC.REFUSED_MANY";

export const SYNC_MESSAGES = {
  "SYNC.REFUSED_ONE": {
    text: "{organisation} refused “{title}”",
    detail:
      "It belongs to another member on {server}, so it stays on this device only.",
    action: "Report a problem",
  },
  "SYNC.REFUSED_MANY": {
    text: "{organisation} refused {changes}",
    detail:
      "They belong to another member on {server}, so they stay on this device only.",
    action: "Report a problem",
  },
} as const satisfies Record<
  SyncCode,
  { text: string; detail?: string; action: string }
>;
