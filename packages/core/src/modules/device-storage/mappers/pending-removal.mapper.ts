import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { DEVICE_KINDS } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import { chosenKeepSchema } from "@repo/core/modules/device-storage/domain/storage-choices/chosen-keep.catalog";
import type { StoragePendingRemovalTable } from "@repo/db/sqlite/tables/storage-pending-removal.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const KIND = z.enum(DEVICE_KINDS);

const CONTENT_JSON = versionedJson(
  z.object({
    shown: z.array(z.object({ id: z.string(), bytes: z.number() })),
    restores: z.discriminatedUnion("type", [
      z.object({
        type: z.literal("choose"),
        keep: chosenKeepSchema,
      }),
      z.object({ type: z.literal("inherit") }),
      z.object({ type: z.literal("pin") }),
    ]),
  }),
);

export class PendingRemovalMapper implements PersistenceMapper<
  PendingRemovalAggregate,
  StoragePendingRemovalTable
> {
  public toDomain(
    row: Selectable<StoragePendingRemovalTable>,
  ): PendingRemovalAggregate {
    return new PendingRemovalAggregate({
      id: row.id,
      props: {
        ...CONTENT_JSON.parse(row.content_json),
        kind: KIND.parse(row.kind),
        scope: row.scope,
        leavesAt: row.leaves_at,
        waitedMs: row.waited_ms,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    removal: PendingRemovalAggregate,
  ): Insertable<StoragePendingRemovalTable> {
    return {
      id: removal.id,
      kind: removal.kind,
      scope: removal.scope,
      content_json: CONTENT_JSON.stringify({
        shown: [...removal.shown],
        restores: removal.restores,
      }),
      leaves_at: removal.leavesAt,
      waited_ms: removal.waitedMs,
      created_at: removal.createdAt,
      updated_at: removal.updatedAt,
    };
  }
}
