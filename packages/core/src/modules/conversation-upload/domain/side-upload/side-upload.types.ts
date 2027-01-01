export type SideFileHeldBack =
  | "holds-secret"
  | "refused"
  | "secrets-lost"
  | "too-large"
  | "unreadable"
  | "unsure";

export type SideUploadState = "sending" | "sent" | SideFileHeldBack;

export interface SideFileVersion {
  uploadId: string;
  copyId: string;
  path: string;
  hash: string;
  bytes: number;
}

export type MissingOnServer =
  | Exclude<SideFileHeldBack, "too-large">
  | "never-sent"
  | "not-kept-here"
  | "not-sent-yet"
  | "pruned"
  | "secrets-hidden"
  | "secrets-unreadable"
  | "server-outdated";

export interface FileReadBack {
  path: string | null;
  bytes: number;
  hash: string;
  sentHash: string;
  isDatabase: boolean;
  source: { size: number; mtimeMs: number };
}

export type ConversationReadBack =
  | {
      kind: "equal";
      copyId: string;
      bytes: number;
      files: readonly FileReadBack[];
      isMasked: boolean;
    }
  | { kind: "differs"; path: string | null }
  | { kind: "missing"; path: string | null; why: MissingOnServer }
  | { kind: "too-large"; path: string | null }
  | { kind: "unreachable" };
