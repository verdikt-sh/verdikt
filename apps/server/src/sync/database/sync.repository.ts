import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";
import {
  SYNC_MUTATION_NAMES,
  type SyncedChange,
  type SyncedTableName,
} from "@repo/server-contract/sync.contract";
import type { Expression, ExpressionBuilder, SqlBool } from "kysely";

import { taskLabelsOf } from "~/sync/database/label-write.repository";
import {
  SyncRowMapper,
  type SyncedRow,
  type SyncedWrite,
  writtenRow,
} from "~/sync/database/sync-row.mapper";
import {
  notifyReached,
  takeSequence,
} from "~/sync/database/sync-sequence.repository";
import {
  SYNC_DB,
  type SyncDb,
  type SyncTables,
  type SyncTransaction,
} from "~/sync/database/sync.tables";
import { writeSynced } from "~/sync/database/synced-write.repository";
import type { Mutation } from "~/sync/domain/mutation/mutation";
import {
  ClientNotYoursException,
  MutationOutOfOrderException,
} from "~/sync/domain/sync.exceptions";

export type Applied =
  | { status: "applied"; reached: number; prunedHash: string | null }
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
  keep: boolean;
  managesLabels: boolean;
  hasBlob(hash: string): Promise<boolean>;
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
  storage: number | null;
}

type Counted = Pick<ChangePage, "reached" | "directory" | "storage">;

type Bounded = ChangeWindow & { reached: number };

function changedIn(
  eb: ExpressionBuilder<SyncTables, SyncedTableName>,
  window: Bounded,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", window.organizationId),
    eb("sync_seq", ">", String(window.after)),
    eb("sync_seq", "<=", String(window.reached)),
  ]);
}

function visibleIn(
  eb: ExpressionBuilder<SyncTables, SyncedTableName>,
  window: Bounded,
): Expression<SqlBool> {
  return eb.and([
    changedIn(eb, window),
    eb.or([
      eb("owner", "=", window.memberId),
      eb("visibility", "=", "organization"),
    ]),
  ]);
}

const NEW_CLIENT_LAST_MUTATION = "0";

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
      const rightRefusal = await this.rightRefusal(trx, toApply);
      if (rightRefusal !== null) {
        return this.refuse(trx, { ...toApply, code: rightRefusal });
      }
      const write = this.#rows.toWrite(toApply.mutation, {
        organizationId: toApply.organizationId,
        owner: toApply.memberId,
      });
      const written = await writeSynced(trx, { ...toApply, write });
      if (written.status === "refused") {
        return this.refuse(trx, { ...toApply, code: written.code });
      }
      const { organizationId } = toApply;
      const reached = await takeSequence(trx, { organizationId, count: 1 });
      await this.number(trx, { write, reached });
      await this.advance(trx, toApply);
      await notifyReached(trx, { organizationId, seq: reached });
      return { status: "applied", reached, prunedHash: written.prunedHash };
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
        const { reached, ...numbers } = await this.counted(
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
          ? { changes, cursor: last.seq, reached, more: true, ...numbers }
          : { changes, cursor: reached, reached, more: false, ...numbers };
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
    return this.moved(organizationId, "directory_seq");
  }

  public storageChanged(organizationId: string): Promise<number> {
    return this.moved(organizationId, "storage_seq");
  }

  private moved(
    organizationId: string,
    number: "directory_seq" | "storage_seq",
  ): Promise<number> {
    return this.db.transaction().execute(async (trx): Promise<number> => {
      const reached = await takeSequence(trx, { organizationId, count: 1 });
      await trx
        .updateTable("sync_counter")
        .set({ [number]: String(reached) })
        .where("org_id", "=", organizationId)
        .execute();
      await notifyReached(trx, { organizationId, seq: reached });
      return reached;
    });
  }

  private async counted(
    db: SyncDb | SyncTransaction,
    organizationId: string,
  ): Promise<Counted> {
    const counter = await db
      .selectFrom("sync_counter")
      .select(["sync_seq", "directory_seq", "storage_seq"])
      .where("org_id", "=", organizationId)
      .executeTakeFirst();
    const storage = counter?.storage_seq ?? null;
    return {
      reached: Number(counter?.sync_seq ?? 0),
      directory: Number(counter?.directory_seq ?? 0),
      storage: storage === null ? null : Number(storage),
    };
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
    const activities = await trx
      .selectFrom("task_activity")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const automations = await trx
      .selectFrom("automation_copy")
      .selectAll()
      .where((eb) => changedIn(eb, window))
      .where("owner", "=", window.memberId)
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const names = await trx
      .selectFrom("label_name")
      .selectAll()
      .where((eb) => visibleIn(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const labels = await taskLabelsOf(
      trx,
      tasks.map(({ id }) => id),
    );
    return [
      ...tasks.map((row) => ({
        table: "task" as const,
        row,
        labels: labels.get(row.id) ?? [],
      })),
      ...names.map((row) => ({ table: "label_name" as const, row })),
      ...activities.map((row) => ({ table: "task_activity" as const, row })),
      ...threads.map((row) => ({ table: "comment_thread" as const, row })),
      ...comments.map((row) => ({ table: "comment" as const, row })),
      ...documents.map((row) => ({ table: "document" as const, row })),
      ...automations.map((row) => ({ table: "automation_copy" as const, row })),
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

  private async rightRefusal(
    trx: SyncTransaction,
    toApply: MutationToApply,
  ): Promise<SyncRefusalCode | null> {
    const { name, parent } = toApply.mutation;
    if (name === SYNC_MUTATION_NAMES.LABEL_NAME_SAVE) {
      return toApply.managesLabels ? null : SYNC_REFUSAL_CODES.NOT_OWNER;
    }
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
    const attaches =
      parent.attach === "reader" ||
      found.owner === toApply.memberId ||
      (parent.attach === "owner-or-label-manager" && toApply.managesLabels);
    return attaches ? null : SYNC_REFUSAL_CODES.NOT_OWNER;
  }

  private async number(
    trx: SyncTransaction,
    numbered: { write: SyncedWrite; reached: number },
  ): Promise<void> {
    const { table, key } = writtenRow(numbered.write);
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
