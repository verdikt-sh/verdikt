export type NoServerCopy =
  | "app-outdated"
  | "not-kept"
  | "not-shared"
  | "pruned"
  | "server-away"
  | "server-outdated"
  | "signed-out"
  | "too-large";

export type ConversationAvailability =
  | { kind: "available"; bytes: number; updatedAt: Date }
  | { kind: NoServerCopy };

export type ConversationDownload =
  | "downloaded"
  | "corrupted"
  | "interrupted"
  | NoServerCopy;
