import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  SYNC_UPLOAD_PHASES,
  type SyncUploadState,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import type { SyncOrganisationTable } from "@repo/db/sqlite/tables/sync-organisation.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const sentSchema = z.object({
  sent: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

const uploadV1Schema = z.object({
  since: z.iso.datetime().nullable(),
  tasks: sentSchema,
});

const UPLOAD = versionedJson(uploadV1Schema).nextVersion(
  uploadV1Schema.extend({ documents: sentSchema }),
  (upload) => ({ ...upload, documents: { sent: 0, total: 0 } }),
);

const PHASE = z.enum(SYNC_UPLOAD_PHASES);

type UploadColumns = Pick<
  SyncOrganisationTable,
  "upload_phase" | "upload_updated_at" | "upload_id" | "upload_json"
>;

function uploadOf(row: UploadColumns): SyncUploadState | null {
  if (row.upload_phase === null || row.upload_json === null) {
    return null;
  }
  const { since, tasks, documents } = UPLOAD.parse(row.upload_json);
  return {
    since: since === null ? null : new Date(since),
    phase: PHASE.parse(row.upload_phase),
    after:
      row.upload_updated_at === null || row.upload_id === null
        ? null
        : { updatedAt: row.upload_updated_at, id: row.upload_id },
    tasks,
    documents,
  };
}

function uploadColumnsOf(upload: SyncUploadState | null): UploadColumns {
  if (upload === null) {
    return {
      upload_phase: null,
      upload_updated_at: null,
      upload_id: null,
      upload_json: null,
    };
  }
  return {
    upload_phase: upload.phase,
    upload_updated_at: upload.after?.updatedAt ?? null,
    upload_id: upload.after?.id ?? null,
    upload_json: UPLOAD.stringify({
      since: upload.since?.toISOString() ?? null,
      tasks: upload.tasks,
      documents: upload.documents,
    }),
  };
}

export class SyncOrganisationMapper implements PersistenceMapper<
  SyncOrganisationAggregate,
  SyncOrganisationTable
> {
  public toDomain(
    row: Selectable<SyncOrganisationTable>,
  ): SyncOrganisationAggregate {
    return new SyncOrganisationAggregate({
      id: row.client_id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        attached: row.attached,
        stage: row.stage,
        upload: uploadOf(row),
        lastMutationId: row.last_mutation_id,
        cursor: row.cursor,
        lastSyncedAt: row.last_synced_at,
        detachedAt: row.detached_at,
        leavingAt: row.leaving_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    organisation: SyncOrganisationAggregate,
  ): Insertable<SyncOrganisationTable> {
    return {
      org_id: organisation.orgId,
      owner: organisation.owner,
      client_id: organisation.clientId,
      attached: organisation.attached,
      stage: organisation.stage,
      ...uploadColumnsOf(organisation.upload),
      last_mutation_id: organisation.lastMutationId,
      cursor: organisation.cursor,
      last_synced_at: organisation.lastSyncedAt,
      detached_at: organisation.detachedAt,
      leaving_at: organisation.leavingAt,
      created_at: organisation.createdAt,
      updated_at: organisation.updatedAt,
    };
  }
}
