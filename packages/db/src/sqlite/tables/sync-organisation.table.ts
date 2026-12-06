import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const SYNC_STAGES = ["restamping", "uploading", "live"] as const;

export type SyncStage = (typeof SYNC_STAGES)[number];

export interface SyncOrganisationTable {
  org_id: string;
  owner: string;
  client_id: string;
  attached: boolean;
  stage: SyncStage;
  upload_phase: string | null;
  upload_updated_at: Date | null;
  upload_id: string | null;
  upload_json: string | null;
  last_mutation_id: number;
  cursor: number;
  last_synced_at: Date | null;
  detached_at: Date | null;
  leaving_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const SYNC_ORGANISATION_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  client_id: { kind: "text", nullable: false, optional: false },
  attached: { kind: "boolean", nullable: false, optional: false },
  stage: { kind: "text", nullable: false, optional: false },
  upload_phase: { kind: "text", nullable: true, optional: true },
  upload_updated_at: { kind: "timestamp", nullable: true, optional: true },
  upload_id: { kind: "text", nullable: true, optional: true },
  upload_json: { kind: "text", nullable: true, optional: true },
  last_mutation_id: { kind: "number", nullable: false, optional: false },
  cursor: { kind: "number", nullable: false, optional: false },
  last_synced_at: { kind: "timestamp", nullable: true, optional: true },
  detached_at: { kind: "timestamp", nullable: true, optional: true },
  leaving_at: { kind: "timestamp", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SyncOrganisationTable>;
