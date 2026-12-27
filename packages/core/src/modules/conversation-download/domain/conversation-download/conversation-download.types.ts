export type NoServerCopy =
  | "not-kept"
  | "not-shared"
  | "pruned"
  | "server-away"
  | "server-outdated"
  | "too-large";

export type ConversationAvailability =
  | { kind: "available"; bytes: number; updatedAt: Date }
  | { kind: NoServerCopy };

export type ConversationDownload =
  | "downloaded"
  | "corrupted"
  | "interrupted"
  | NoServerCopy;
