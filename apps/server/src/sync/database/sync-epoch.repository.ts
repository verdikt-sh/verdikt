import { Inject, Injectable } from "@nestjs/common";
import type { SyncHistory } from "@repo/server-contract/sync.contract";

import type {
  EpochToOpen,
  HistoryAsked,
  SyncEpochRepositoryPort,
} from "~/sync/database/sync-epoch.repository.port";
import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

@Injectable()
export class SyncEpochRepository implements SyncEpochRepositoryPort {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public open({ organizationId, id, at }: EpochToOpen): Promise<void> {
    return this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("sync_counter")
        .values({ org_id: organizationId, sync_seq: "0" })
        .onConflict((conflict) => conflict.column("org_id").doNothing())
        .execute();
      const counter = await trx
        .selectFrom("sync_counter")
        .select("sync_seq")
        .where("org_id", "=", organizationId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const latest = await trx
        .selectFrom("sync_epoch")
        .select("ordinal")
        .where("org_id", "=", organizationId)
        .orderBy("ordinal", "desc")
        .limit(1)
        .executeTakeFirst();
      await trx
        .insertInto("sync_epoch")
        .values({
          id,
          org_id: organizationId,
          ordinal: (latest?.ordinal ?? 0) + 1,
          started_seq: counter.sync_seq,
          started_at: at,
        })
        .execute();
    });
  }

  public async history({
    organizationId,
    memberId,
    seen,
  }: HistoryAsked): Promise<SyncHistory | null> {
    const row = await this.db
      .selectFrom("sync_epoch as written")
      .innerJoin("sync_counter as counter", "counter.org_id", "written.org_id")
      .leftJoin("sync_epoch as known", (join) =>
        join
          .onRef("known.org_id", "=", "written.org_id")
          .on("known.id", "=", seen.epoch?.id ?? null),
      )
      .leftJoin("sync_epoch as next", (join) =>
        join
          .onRef("next.org_id", "=", "known.org_id")
          .on((eb) =>
            eb("next.ordinal", "=", eb("known.ordinal", "+", eb.lit(1))),
          ),
      )
      .leftJoin("sync_client as client", (join) =>
        join
          .on("client.id", "=", seen.clientId)
          .on("client.member_id", "=", memberId),
      )
      .select([
        "written.id",
        "counter.sync_seq",
        "known.id as known_id",
        "next.started_seq as next_started_seq",
        "client.last_mutation_id",
      ])
      .where("written.org_id", "=", organizationId)
      .orderBy(
        (eb) => eb("written.started_seq", "<", eb.ref("counter.sync_seq")),
        "desc",
      )
      .orderBy("written.ordinal", "desc")
      .limit(1)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const seq = Number(row.sync_seq);
    const keptUpTo = Number(row.next_started_seq ?? row.sync_seq);
    return {
      epoch: { id: row.id, seq },
      follows:
        seen.epoch === null ||
        seen.epoch.seq === 0 ||
        (row.known_id !== null && keptUpTo >= seen.epoch.seq),
      lastMutationId: Number(row.last_mutation_id ?? 0),
    };
  }
}
