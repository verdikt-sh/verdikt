import type { DocumentKind } from "@repo/core/libs/document-kind/document-kind";

export type DocumentSaveArgs = {
  id: string;
  visibility: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  taskId: string;
  path: string;
  contentHash: string;
  size: number;
};

export type DocumentUploadKind = "displayed" | DocumentKind;

export type DocumentWriter = { orgId: string; owner: string };

export type DocumentUploadScope = DocumentWriter & { since: Date | null };

export type DocumentPageInput = DocumentUploadScope & {
  kind: DocumentUploadKind;
  after: { updatedAt: Date; id: string } | null;
  limit: number;
};

export type DocumentOutboxEntry = { args: DocumentSaveArgs; revision: number };

export type DocumentSent = { id: string; revision: number };

export interface DocumentReadInput {
  taskId: string;
  path: string;
}

export interface NotShared {
  name: string;
  kind: DocumentKind;
  notShared: "kind" | "size";
  maxBytes: number;
}

export type DocumentRefusal = DocumentReadInput & Pick<NotShared, "notShared">;

export interface TooLargeDocument extends DocumentReadInput {
  size: number;
  maxBytes: number | null;
  since: Date;
}
