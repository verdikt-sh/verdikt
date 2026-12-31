import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import type {
  HoldToOpen,
  StorageHold,
  StorageHoldRepositoryPort,
} from "~/storage/database/storage-hold.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";

@Injectable()
export class StorageHoldRepository implements StorageHoldRepositoryPort {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async find(organizationId: string): Promise<StorageHold> {
    const row = await this.db
      .selectFrom("storage_hold")
      .select(["mark", "held_until"])
      .where("org_id", "=", organizationId)
      .executeTakeFirst();
    return { mark: Number(row?.mark ?? 0), heldUntil: row?.held_until ?? null };
  }

  public async nextMark(organizationId: string): Promise<number> {
    const { mark } = await this.db
      .insertInto("storage_hold")
      .values({ org_id: organizationId, mark: "1" })
      .onConflict((conflict) =>
        conflict
          .column("org_id")
          .doUpdateSet({ mark: sql<string>`storage_hold.mark + 1` }),
      )
      .returning("mark")
      .executeTakeFirstOrThrow();
    return Number(mark);
  }

  public async raiseMark(organizationId: string, mark: number): Promise<void> {
    await this.db
      .insertInto("storage_hold")
      .values({ org_id: organizationId, mark: String(mark) })
      .onConflict((conflict) =>
        conflict.column("org_id").doUpdateSet({
          mark: sql<string>`greatest(storage_hold.mark, excluded.mark)`,
        }),
      )
      .execute();
  }

  public async open({
    organizationId,
    since,
    until,
    unlessHeldSince,
  }: HoldToOpen): Promise<boolean> {
    const opened = await this.db
      .insertInto("storage_hold")
      .values({
        org_id: organizationId,
        mark: "0",
        held_since: since,
        held_until: until,
      })
      .onConflict((conflict) =>
        conflict
          .column("org_id")
          .doUpdateSet({ held_since: since, held_until: until })
          .where((eb) =>
            unlessHeldSince === null
              ? eb.val(true)
              : eb.or([
                  eb("storage_hold.held_since", "is", null),
                  eb("storage_hold.held_since", "<", unlessHeldSince),
                ]),
          ),
      )
      .returning("org_id")
      .executeTakeFirst();
    return opened !== undefined;
  }
}
