import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SendingStateAggregate } from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";
import type { SendingStateTable } from "@repo/db/sqlite/tables/sending-state.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const KINDS_JSON = versionedJson(
  z.partialRecord(
    z.enum([
      "documents",
      "costs",
      "conversations",
      "side",
      "usage",
      "frictions",
      "load",
    ]),
    z.object({
      sends: z.boolean(),
      rule: z.enum(["required", "choice", "never"]),
      isFull: z.boolean(),
      since: z.iso.datetime().nullable(),
      pastAsked: z.number().int().nonnegative(),
      pastSent: z.number().int().nonnegative(),
    }),
  ),
);

export class SendingStateMapper implements PersistenceMapper<
  SendingStateAggregate,
  SendingStateTable
> {
  public toDomain(row: Selectable<SendingStateTable>): SendingStateAggregate {
    return new SendingStateAggregate({
      id: row.org_id,
      props: {
        memberId: row.member_id,
        kinds: Object.fromEntries(
          Object.entries(KINDS_JSON.parse(row.kinds_json)).map(
            ([kind, held]) => [
              kind,
              {
                ...held,
                since: held.since === null ? null : new Date(held.since),
              },
            ],
          ),
        ),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    state: SendingStateAggregate,
  ): Insertable<SendingStateTable> {
    return {
      org_id: state.orgId,
      member_id: state.memberId,
      kinds_json: KINDS_JSON.stringify(
        Object.fromEntries(
          Object.entries(state.kinds).map(([kind, held]) => [
            kind,
            { ...held, since: held.since?.toISOString() ?? null },
          ]),
        ),
      ),
      created_at: state.createdAt,
      updated_at: state.updatedAt,
    };
  }
}
