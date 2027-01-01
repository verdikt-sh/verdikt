import type {
  DatabaseColumns,
  TableColumns,
} from "@repo/db/table-columns/table-columns";

export interface MemberDocumentCopyTable {
  task_id: string;
  path: string;
  org_id: string;
  content_hash: string;
  copied_at: Date;
  last_opened_at: Date | null;
  size: number | null;
}

const MEMBER_DOCUMENT_COPY_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  content_hash: { kind: "text", nullable: false, optional: false },
  copied_at: { kind: "timestamp", nullable: false, optional: false },
  last_opened_at: { kind: "timestamp", nullable: true, optional: true },
  size: { kind: "number", nullable: true, optional: true },
} as const satisfies TableColumns<MemberDocumentCopyTable>;

interface MemberDocumentReleasedTable {
  document_id: string;
  org_id: string;
  released_at: Date;
}

const MEMBER_DOCUMENT_RELEASED_COLUMNS = {
  document_id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  released_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberDocumentReleasedTable>;

export interface MemberDocumentCopyTables {
  member_document_copy: MemberDocumentCopyTable;
  member_document_released: MemberDocumentReleasedTable;
}

export const MEMBER_DOCUMENT_COPIES_COLUMNS = {
  member_document_copy: MEMBER_DOCUMENT_COPY_COLUMNS,
  member_document_released: MEMBER_DOCUMENT_RELEASED_COLUMNS,
} as const satisfies DatabaseColumns<MemberDocumentCopyTables>;
