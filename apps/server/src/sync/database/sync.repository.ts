import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";
import type {
  SyncedChange,
  SyncedTableName,
} from "@repo/server-contract/sync.contract";
import {
  type Expression,
  type ExpressionBuilder,
  type SqlBool,
  sql,
} from "kysely";

import {
  SyncRowMapper,
  type SyncedRow,
  type SyncedResolution,
  type SyncedUpsert,
  type SyncedWrite,
} from "~/sync/database/sync-row.mapper";
import {
  SYNC_CHANNEL,
  SYNC_DB,
  type SyncDb,
  type SyncNotification,
  type SyncTables,
  type SyncTransaction,
} from "~/sync/database/sync.tables";
import type { Mutation } from "~/sync/domain/mutation/mutation";
import {
  ClientNotYoursException,
  MutationOutOfOrderException,
} from "~/sync/domain/sync.exceptions";

export type Applied =
  | { status: "applied"; reached: number }
  | { status: "already-applied" }
  | { status: "refused"; code: SyncRefusalCode };

export interface ClientMutation {
  memberId: string;
  clientId: string;
  mutationId: number;
  at: Date;
}

export interface MutationToApply extends ClientMutation {
  organizationId: string;
  mutation: Mutation;
}

export interface RefusalToRecord extends ClientMutation {
  code: SyncRefusalCode;
}

export interface ChangeWindow {
  memberId: string;
  organizationId: string;
  after: number;
  limit: number;
}

export interface ChangePage {
  changes: SyncedChange[];
  cursor: number;
  reached: number;
  more: boolean;
  directory: number;
}

type Counted = Pick<ChangePage, "reached" | "directory">;

type Bounded = ChangeWindow & { reached: number };

function visibleIn(
  eb: ExpressionBuilder<SyncTables, SyncedTableName>,
  window: Bounded,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", window.organizationId),
    eb("sync_seq", ">", String(window.after)),
    eb("sync_seq", "<=", String(window.reached)),
    eb.or([
      eb("owner", "=", window.memberId),
      eb("visibility", "=", "organization"),
    ]),
  ]);
}

const NEW_CLIENT_LAST_MUTATION = "0";

const UNNUMBERED = "0";

const REFUSAL_CODES: ReadonlySet<string> = new Set(
  Object.values(SYNC_REFUSAL_CODES),
);

function isRefusalCode(code: string): code is SyncRefusalCode {
  return REFUSAL_CODES.has(code);
}

@Injectable()
export class SyncRepository {
  readonly #rows = new SyncRowMapper();

  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public apply(toApply: MutationToApply): Promise<Applied> {
    return this.db.transaction().execute(async (trx): Promise<Applied> => {
      const seen = await this.claim(trx, toApply);
      if (seen !== null) {
        return seen;
      }
      const parentRefusal = await this.parentRefusal(trx, toApply);
      if (parentRefusal !== null) {
        return this.refuse(trx, { ...toApply, code: parentRefusal });
      }
      const write = this.#rows.toWrite(toApply.mutation, {
        organizationId: toApply.organizationId,
        owner: toApply.memberId,
      });
      if (!(await this.write(trx, write))) {
        return this.refuse(trx, {
          ...toApply,
          code:
            write.kind === "resolve"
              ? SYNC_REFUSAL_CODES.PARENT_NOT_FOUND
              : SYNC_REFUSAL_CODES.NOT_OWNER,
        });
      }
      const reached = await this.take(trx, toApply.organizationId);
      await this.number(trx, { write, reached });
      await this.advance(trx, toApply);
      await this.notify(trx, {
        organizationId: toApply.organizationId,
        seq: reached,
      });
      return { status: "applied", reached };
    });
  }

  public recordRefusal(refusal: RefusalToRecord): Promise<Applied> {
    return this.db.transaction().execute(async (trx): Promise<Applied> => {
      const seen = await this.claim(trx, refusal);
      return seen ?? this.refuse(trx, refusal);
    });
  }

  public changesAfter(window: ChangeWindow): Promise<ChangePage> {
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx): Promise<ChangePage> => {
        const { reached, directory } = await this.counted(
          trx,
          window.organizationId,
        );
        const rows = await this.visibleAfter(trx, { ...window, reached });
        const changes = rows
          .map((row) => this.#rows.toChange(row))
          .toSorted((a, b) => a.seq - b.seq)
          .slice(0, window.limit);
        const last = changes.at(-1);
        return changes.length === window.limit && last !== undefined
          ? { changes, cursor: last.seq, reached, more: true, directory }
          : { changes, cursor: reached, reached, more: false, directory };
      });
  }

  public async lastMutationId(clientId: string): Promise<number> {
    const client = await this.db
      .selectFrom("sync_client")
      .select("last_mutation_id")
      .where("id", "=", clientId)
      .executeTakeFirstOrThrow();
    return Number(client.last_mutation_id);
  }

  public async reached(organizationId: string): Promise<number> {
    return (await this.counted(this.db, organizationId)).reached;
  }

  public directoryChanged(organizationId: string): Promise<number> {
    return this.db.transaction().execute(async (trx): Promise<number> => {
      const reached = await this.take(trx, organizationId);
      await trx
        .updateTable("sync_counter")
        .set({ directory_seq: String(reached) })
        .where("org_id", "=", organizationId)
        .execute();
      await this.notify(trx, { organizationId, seq: reached });
      return reached;
    });
  }

  private async counted(
    db: SyncDb | SyncTransaction,
    organizationId: string,
  ): Promise<Counted> {
    const counter = await db
      .selectFrom("sync_counter")
      .select(["sync_seq", "directory_seq"])
      .where("org_id", "=", organizationId)
      .executeTakeFirst();
    return {
      reached: Number(counter?.sync_seq ?? 0),
      directory: Number(counter?.directory_seq ?? 0),
    };
  }

  private async notify(
    trx: SyncTransaction,
    notification: SyncNotification,
  ): Promise<void> {
    await sql`select pg_notify(${SYNC_CHANNEL}, ${JSON.stringify(notification)})`.execute(
      trx,
    );
  }

  private async visibleAfter(
    trx: SyncTransaction,
    window: Bounded,
  ): Promise<SyncedRow[]> {
    const tasks = await trx
      .selectFrom("task")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const threads = await trx
      .selectFrom("comment_thread")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const comments = await trx
      .selectFrom("comment")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const documents = await trx
      .selectFrom("document")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    return [
      ...tasks.map((row) => ({ table: "task" as const, row })),
      ...threads.map((row) => ({ table: "comment_thread" as const, row })),
      ...comments.map((row) => ({ table: "comment" as const, row })),
      ...documents.map((row) => ({ table: "document" as const, row })),
    ];
  }

  private async claim(
    trx: SyncTransaction,
    mutation: ClientMutation,
  ): Promise<Applied | null> {
    await trx
      .insertInto("sync_client")
      .values({
        id: mutation.clientId,
        member_id: mutation.memberId,
        last_mutation_id: NEW_CLIENT_LAST_MUTATION,
        created_at: mutation.at,
        updated_at: mutation.at,
      })
      .onConflict((conflict) => conflict.column("id").doNothing())
      .execute();
    const client = await trx
      .selectFrom("sync_client")
      .select(["member_id", "last_mutation_id"])
      .where("id", "=", mutation.clientId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (client.member_id !== mutation.memberId) {
      throw new ClientNotYoursException();
    }
    const last = Number(client.last_mutation_id);
    if (mutation.mutationId <= last) {
      return this.kept(trx, mutation);
    }
    if (mutation.mutationId !== last + 1) {
      throw new MutationOutOfOrderException(last);
    }
    return null;
  }

  private async kept(
    trx: SyncTransaction,
    mutation: ClientMutation,
  ): Promise<Applied> {
    const refused = await trx
      .selectFrom("sync_refused_mutation")
      .select("code")
      .where("client_id", "=", mutation.clientId)
      .where("mutation_id", "=", String(mutation.mutationId))
      .executeTakeFirst();
    if (refused === undefined) {
      return { status: "already-applied" };
    }
    if (!isRefusalCode(refused.code)) {
      throw new Error(`sync_refused_mutation holds an unknown code`);
    }
    return { status: "refused", code: refused.code };
  }

  private async refuse(
    trx: SyncTransaction,
    refusal: RefusalToRecord,
  ): Promise<Applied> {
    await this.advance(trx, refusal);
    await trx
      .insertInto("sync_refused_mutation")
      .values({
        client_id: refusal.clientId,
        mutation_id: String(refusal.mutationId),
        code: refusal.code,
        refused_at: refusal.at,
      })
      .execute();
    return { status: "refused", code: refusal.code };
  }

  private async parentRefusal(
    trx: SyncTransaction,
    toApply: MutationToApply,
  ): Promise<SyncRefusalCode | null> {
    const { parent } = toApply.mutation;
    if (parent === null) {
      return null;
    }
    const found = await trx
      .selectFrom(parent.table)
      .select("owner")
      .where("id", "=", parent.id)
      .where("org_id", "=", toApply.organizationId)
      .where((eb) =>
        eb.or([
          eb("owner", "=", toApply.memberId),
          eb("visibility", "=", "organization"),
        ]),
      )
      .executeTakeFirst();
    if (found === undefined) {
      return SYNC_REFUSAL_CODES.PARENT_NOT_FOUND;
    }
    return parent.attach === "owner" && found.owner !== toApply.memberId
      ? SYNC_REFUSAL_CODES.NOT_OWNER
      : null;
  }

  private async take(
    trx: SyncTransaction,
    organizationId: string,
  ): Promise<number> {
    const counter = await trx
      .insertInto("sync_counter")
      .values({ org_id: organizationId, sync_seq: "1" })
      .onConflict((conflict) =>
        conflict.column("org_id").doUpdateSet({
          sync_seq: sql<string>`sync_counter.sync_seq + 1`,
        }),
      )
      .returning("sync_seq")
      .executeTakeFirstOrThrow();
    return Number(counter.sync_seq);
  }

  private async write(
    trx: SyncTransaction,
    write: SyncedWrite,
  ): Promise<boolean> {
    const written =
      write.kind === "resolve"
        ? await this.resolve(trx, write.resolution)
        : await this.upsert(trx, write.upsert);
    return written.length > 0;
  }

  private resolve(
    trx: SyncTransaction,
    resolution: SyncedResolution,
  ): Promise<{ id: string }[]> {
    return trx
      .updateTable("comment_thread")
      .set(resolution.resolution)
      .where("id", "=", resolution.key.id)
      .where("org_id", "=", resolution.key.org_id)
      .where("deleted_at", "is", null)
      .where((eb) =>
        eb.or([
          eb("owner", "=", resolution.key.owner),
          eb("visibility", "=", "organization"),
        ]),
      )
      .returning("id")
      .execute();
  }

  private upsert(
    trx: SyncTransaction,
    write: SyncedUpsert,
  ): Promise<{ id: string }[]> {
    const unnumbered = { sync_seq: UNNUMBERED };
    if (write.table === "task") {
      return trx
        .insertInto("task")
        .values({ ...write.key, ...write.fields, ...unnumbered })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet(write.fields)
            .whereRef("task.owner", "=", "excluded.owner")
            .whereRef("task.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    if (write.table === "comment_thread") {
      return trx
        .insertInto("comment_thread")
        .values({ ...write.key, ...write.fields, ...unnumbered })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet(write.fields)
            .whereRef("comment_thread.owner", "=", "excluded.owner")
            .whereRef("comment_thread.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    if (write.table === "comment") {
      return trx
        .insertInto("comment")
        .values({ ...write.key, ...write.fields, ...unnumbered })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet(write.fields)
            .whereRef("comment.owner", "=", "excluded.owner")
            .whereRef("comment.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    return trx
      .insertInto("document")
      .values({ ...write.key, ...write.fields, ...unnumbered })
      .onConflict((conflict) =>
        conflict
          .column("id")
          .doUpdateSet(write.fields)
          .whereRef("document.owner", "=", "excluded.owner")
          .whereRef("document.org_id", "=", "excluded.org_id"),
      )
      .returning("id")
      .execute();
  }

  private async number(
    trx: SyncTransaction,
    numbered: { write: SyncedWrite; reached: number },
  ): Promise<void> {
    const { table, key } =
      numbered.write.kind === "resolve"
        ? numbered.write.resolution
        : numbered.write.upsert;
    await trx
      .updateTable(table)
      .set({ sync_seq: String(numbered.reached) })
      .where("id", "=", key.id)
      .execute();
  }

  private async advance(
    trx: SyncTransaction,
    mutation: ClientMutation,
  ): Promise<void> {
    await trx
      .updateTable("sync_client")
      .set({
        last_mutation_id: String(mutation.mutationId),
        updated_at: mutation.at,
      })
      .where("id", "=", mutation.clientId)
      .execute();
  }
}
