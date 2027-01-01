import type { MemberDocumentCopyPlace } from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";

export interface MemberDocumentInput {
  taskId: string;
  path: string;
}

export interface MemberDocumentLoadOptions {
  signal?: AbortSignal | undefined;
}

export interface MemberDocumentsLoaded {
  loaded: number;
  failed: string[];
}

export interface MemberDocumentKeeping {
  orgId: string;
  taskId: string;
  document: MemberDocumentFacts;
  isAsked: boolean;
}

export interface HeldCopy {
  documentId: string;
  orgId: string;
  taskId: string;
  path: string;
  lastOpenedAt: Date;
  archivedAt: Date | null;
}

export type LoadOutcome = "held" | "loaded" | "failed";

export type MemberDocumentKeepOutcome =
  | "kept"
  | "skipped"
  | "no-room"
  | "write-failed";

export interface CopyHome {
  place: MemberDocumentCopyPlace;
  path: string;
  contentHash: string;
  keeps: boolean;
  copied: string | null;
}

export interface CopyWriting {
  document: MemberDocumentFacts;
  home: CopyHome;
  bytes: Uint8Array;
}

export interface ObtainedBytes {
  bytes: Uint8Array;
  copy: MemberDocumentKeepOutcome;
}
