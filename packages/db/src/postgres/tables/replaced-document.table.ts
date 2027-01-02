import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ReplacedDocumentTable {
  org_id: string;
  content_hash: string;
  size: number;
  replaced_at: Date;
}

export const REPLACED_DOCUMENT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  content_hash: { kind: "text", nullable: false, optional: false },
  size: { kind: "number", nullable: false, optional: false },
  replaced_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<ReplacedDocumentTable>;
