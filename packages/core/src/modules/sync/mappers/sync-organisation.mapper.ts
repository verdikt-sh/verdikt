import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  SYNC_RESEND_PHASES,
  SYNC_UPLOAD_PHASES,
  type SyncResendHistory,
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

const uploadV2Schema = uploadV1Schema.extend({ documents: sentSchema });

const unansweredSchema = z.object({
  id: z.number().int().positive(),
  write: z.string().nullable(),
});

const seenSchema = z.object({
  id: z.string(),
  seq: z.number().int().nonnegative(),
});

const resendSchema = z.object({
  phase: z.enum(SYNC_RESEND_PHASES),
  total: z.object({
    tasks: z.number().int().nonnegative(),
    documents: z.number().int().nonnegative(),
  }),
});

const resendsSchema = z.object({
  inARow: z.number().int().nonnegative(),
  startedAt: z.iso.datetime().nullable(),
  owedAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
});

const progressSchema = uploadV2Schema.extend({
  unanswered: z.array(unansweredSchema).optional(),
  provenFrom: z.number().int().nonnegative().optional(),
  seen: seenSchema.optional(),
  resend: resendSchema.optional(),
  resends: resendsSchema.optional(),
});

type Progress = z.infer<typeof progressSchema>;

const NEVER_RESENT: z.infer<typeof resendsSchema> = {
  inARow: 0,
  startedAt: null,
  owedAt: null,
  endedAt: null,
};

const PROGRESS = versionedJson(uploadV1Schema).nextVersion<Progress>(
  progressSchema,
  (upload) => ({ ...upload, documents: { sent: 0, total: 0 } }),
);

const NOTHING_COUNTED = { sent: 0, total: 0 };

const PHASE = z.enum(SYNC_UPLOAD_PHASES);

type UploadColumns = Pick<
  SyncOrganisationTable,
  "upload_phase" | "upload_updated_at" | "upload_id" | "upload_json"
>;

function progressOf({ upload_json }: UploadColumns): Progress | null {
  return upload_json === null ? null : PROGRESS.parse(upload_json);
}

function uploadOf(
  row: UploadColumns,
  progress: Progress | null,
): SyncUploadState | null {
  if (row.upload_phase === null || progress === null) {
    return null;
  }
  const { since, tasks, documents } = progress;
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

function dateOf(text: string | null): Date | null {
  return text === null ? null : new Date(text);
}

function resendsOf(progress: Progress | null): SyncResendHistory {
  const { inARow, startedAt, owedAt, endedAt } =
    progress?.resends ?? NEVER_RESENT;
  return {
    inARow,
    startedAt: dateOf(startedAt),
    owedAt: dateOf(owedAt),
    endedAt: dateOf(endedAt),
  };
}

function textOf(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

function resendsColumnOf({
  inARow,
  startedAt,
  owedAt,
  endedAt,
}: SyncResendHistory): Pick<Progress, "resends"> {
  if (startedAt === null && owedAt === null && endedAt === null) {
    return {};
  }
  const resends = {
    inARow,
    startedAt: textOf(startedAt),
    owedAt: textOf(owedAt),
    endedAt: textOf(endedAt),
  };
  return { resends };
}

function uploadColumnsOf({
  upload,
  unanswered,
  provenFrom,
  seen,
  resend,
  resends,
}: SyncOrganisationAggregate): UploadColumns {
  return {
    upload_phase: upload?.phase ?? null,
    upload_updated_at: upload?.after?.updatedAt ?? null,
    upload_id: upload?.after?.id ?? null,
    upload_json: PROGRESS.stringify({
      since: textOf(upload?.since ?? null),
      tasks: upload?.tasks ?? NOTHING_COUNTED,
      documents: upload?.documents ?? NOTHING_COUNTED,
      ...(unanswered === null
        ? {}
        : { unanswered: unanswered.map((number) => ({ ...number })) }),
      ...(provenFrom === null ? {} : { provenFrom }),
      ...(seen === null ? {} : { seen }),
      ...(resend === null ? {} : { resend }),
      ...resendsColumnOf(resends),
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
    const progress = progressOf(row);
    return new SyncOrganisationAggregate({
      id: row.client_id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        attached: row.attached,
        stage: row.stage,
        upload: uploadOf(row, progress),
        lastMutationId: row.last_mutation_id,
        unanswered: progress?.unanswered ?? null,
        provenFrom: progress?.provenFrom ?? null,
        cursor: row.cursor,
        seen: progress?.seen ?? null,
        resend: progress?.resend ?? null,
        resends: resendsOf(progress),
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
      ...uploadColumnsOf(organisation),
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
