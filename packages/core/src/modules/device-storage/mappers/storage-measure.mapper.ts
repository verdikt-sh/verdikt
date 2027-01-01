import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { DEVICE_KINDS } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { StorageMeasureAggregate } from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.aggregate";
import type { StorageMeasureTable } from "@repo/db/sqlite/tables/storage-measure.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const SIZE = { bytes: z.number(), count: z.number() };

const VALUE_JSON = versionedJson(
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("kind"),
      kind: z.enum(DEVICE_KINDS),
      size: z.object({
        ...SIZE,
        byScope: z.array(z.object({ ...SIZE, scope: z.string() })),
      }),
    }),
    z.object({
      type: z.literal("agent"),
      agent: z.string(),
      path: z.string(),
      bytes: z.number(),
    }),
    z.object({
      type: z.literal("items"),
      kind: z.enum(DEVICE_KINDS),
      items: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          bytes: z.number(),
          taskId: z.string().nullable(),
          taskTitle: z.string().nullable(),
          person: z.string().nullable(),
          repository: z.string().nullable(),
          organisationId: z.string().nullable(),
          lastOpenedAt: z.number().nullable(),
          where: z.enum(["device", "both", "server"]),
          comesBack: z.enum(["server", "rebuilt", "no"]),
          writtenAt: z.number().nullable(),
          isHeldOpen: z.boolean(),
        }),
      ),
    }),
  ]),
);

export class StorageMeasureMapper implements PersistenceMapper<
  StorageMeasureAggregate,
  StorageMeasureTable
> {
  public toDomain(
    row: Selectable<StorageMeasureTable>,
  ): StorageMeasureAggregate {
    return new StorageMeasureAggregate({
      id: row.subject,
      props: { value: VALUE_JSON.parse(row.value_json) },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    measure: StorageMeasureAggregate,
  ): Insertable<StorageMeasureTable> {
    return {
      subject: measure.id,
      value_json: VALUE_JSON.stringify(measure.value),
      created_at: measure.createdAt,
      updated_at: measure.updatedAt,
    };
  }
}
