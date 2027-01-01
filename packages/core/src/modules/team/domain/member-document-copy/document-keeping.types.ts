export type DocumentsAhead = "none" | "small" | "all";

export type DocumentStanding = "always-keep" | "never-ahead";

export interface DocumentKeepRules {
  ahead: DocumentsAhead;
  documentDays: number | null;
  onArchive: number | null;
}

export interface DocumentException {
  subject: { type: "member" | "repository"; id: string };
  act: DocumentStanding;
}

export interface KeepingRules {
  loadOnHover: boolean;
  byOrganisation: ReadonlyMap<string, DocumentKeepRules>;
  exceptions: readonly DocumentException[];
  pinnedTasks: ReadonlySet<string>;
  pinnedDocuments: ReadonlySet<string>;
  pickedUp: ReadonlySet<string>;
}

export interface KeptTask {
  orgId: string;
  taskId: string;
  owner: string;
  repoName: string;
  repoRemote: string | null;
}

export interface KeptDocument extends KeptTask {
  documentId: string;
}

export interface DocumentKeeping extends DocumentKeepRules {
  standing: DocumentStanding | null;
  isPinned: boolean;
  isPickedUp: boolean;
}

export interface MissingCopy {
  size: number;
  isReleased: boolean;
}

export interface CopyAges {
  lastOpenedAt: Date;
  archivedAt: Date | null;
}
