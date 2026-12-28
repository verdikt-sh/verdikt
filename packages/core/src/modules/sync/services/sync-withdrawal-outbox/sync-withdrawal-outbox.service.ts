import { Inject, Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  type SyncOutbox,
  type SyncOutboxEntry,
  type SyncOutboxPageInput,
  type SyncRow,
  type SyncSent,
  type SyncWriter,
  WITHDRAWN_REVISION,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import {
  SYNC_MUTATION_NAMES,
  type SyncMutationName,
} from "@repo/server-contract/sync.contract";
import { z } from "zod";

const KEPT_AT_ONCE = 200;

const WITHDRAWN_ROW = versionedJson(
  z.looseObject({ id: z.string(), updatedAt: z.string() }),
);

export interface WithdrawnRows {
  name: SyncMutationName;
  rows: readonly SyncRow[];
  at: Date;
}

interface WithdrawnPage {
  name: SyncMutationName;
  limit: number;
}

function isWithdrawn({ revision }: SyncSent): boolean {
  return revision === WITHDRAWN_REVISION;
}

@Injectable()
export class SyncWithdrawalOutboxService {
  private pending: Promise<Set<string>> | null = null;

  public constructor(
    @Inject(SYNC_DB) private readonly db: SyncDb,
    private readonly server: ServerService,
    private readonly clock: ClockService,
  ) {}

  public async keep(
    { orgId, owner }: SyncWriter,
    { name, rows, at }: WithdrawnRows,
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    for (let from = 0; from < rows.length; from += KEPT_AT_ONCE) {
      await this.db
        .insertInto("sync_withdrawal")
        .values(
          rows.slice(from, from + KEPT_AT_ONCE).map((row) => ({
            org_id: orgId,
            name,
            row_id: row.id,
            owner,
            args_json: WITHDRAWN_ROW.stringify(row),
            created_at: at,
            sent_at: null,
          })),
        )
        .onConflict((conflict) =>
          conflict
            .columns(["org_id", "name", "row_id"])
            .doUpdateSet((update) => ({
              owner: update.ref("excluded.owner"),
              args_json: update.ref("excluded.args_json"),
              created_at: update.ref("excluded.created_at"),
              sent_at: null,
            })),
        )
        .execute();
    }
    (await this.organisations()).add(orgId);
  }

  public async remove(
    { orgId, owner }: SyncWriter,
    { name, ids }: { name: SyncMutationName; ids: readonly string[] },
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("sync_withdrawal")
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("name", "=", name)
      .where("row_id", "in", ids)
      .execute();
    await this.noteLeft(orgId);
  }

  public async sendAgain({ orgId, owner }: SyncWriter): Promise<void> {
    const queued = await this.db
      .updateTable("sync_withdrawal")
      .set({ sent_at: null })
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("sent_at", "is not", null)
      .executeTakeFirst();
    if (queued.numUpdatedRows > 0n) {
      (await this.organisations()).add(orgId);
    }
  }

  public async forget(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("sync_withdrawal")
      .where("org_id", "=", orgId)
      .execute();
    (await this.organisations()).delete(orgId);
  }

  public before(outbox: SyncOutbox): SyncOutbox {
    const { name } = outbox;
    return {
      name,
      pageMax: outbox.pageMax,
      open: (orgId) => outbox.open(orgId),
      close: (orgId) => outbox.close(orgId),
      uploadPage: (input) => outbox.uploadPage(input),
      uploadCount: (scope) => outbox.uploadCount(scope),
      waiting: async (writer) =>
        (await this.waiting(writer, name)) + (await outbox.waiting(writer)),
      outboxPage: async (input, limit) => {
        const withdrawn = await this.page(input, { name, limit });
        const left = limit - withdrawn.length;
        return left > 0
          ? [...withdrawn, ...(await outbox.outboxPage(input, left))]
          : withdrawn;
      },
      acknowledge: async (writer, sent) => {
        await outbox.acknowledge(
          writer,
          await this.settled(writer, { name, sent }),
        );
      },
      drop: (writer, ids) => outbox.drop(writer, ids),
      requeue: (writer, ids) => outbox.requeue(writer, ids),
    };
  }

  public async settled(
    writer: SyncWriter,
    { name, sent }: { name: SyncMutationName; sent: readonly SyncSent[] },
  ): Promise<SyncSent[]> {
    const ids = sent.filter(isWithdrawn).map(({ id }) => id);
    if (ids.length > 0) {
      await this.markSent(writer, { name, ids });
    }
    return sent.filter((each) => !isWithdrawn(each));
  }

  private async markSent(
    writer: SyncWriter,
    { name, ids }: { name: SyncMutationName; ids: readonly string[] },
  ): Promise<void> {
    await this.db
      .updateTable("sync_withdrawal")
      .set({ sent_at: this.clock.now() })
      .where("org_id", "=", writer.orgId)
      .where("owner", "=", writer.owner)
      .where("name", "=", name)
      .where("row_id", "in", ids)
      .where("sent_at", "is", null)
      .execute();
    await this.noteLeft(writer.orgId);
  }

  private async noteLeft(orgId: string): Promise<void> {
    const left = await this.db
      .selectFrom("sync_withdrawal")
      .select("org_id")
      .where("org_id", "=", orgId)
      .where("sent_at", "is", null)
      .limit(1)
      .executeTakeFirst();
    if (left === undefined) {
      (await this.organisations()).delete(orgId);
    }
  }

  private async page(
    { ids, ...writer }: SyncOutboxPageInput,
    { name, limit }: WithdrawnPage,
  ): Promise<SyncOutboxEntry[]> {
    if (!(await this.sendable(writer.orgId, name))) {
      return [];
    }
    const rows = await this.of(writer, name)
      .select("args_json")
      .$if(ids !== undefined, (query) => query.where("row_id", "in", ids ?? []))
      .orderBy("row_id")
      .limit(limit)
      .execute();
    return rows.map(({ args_json: text }) => ({
      args: WITHDRAWN_ROW.parse(text),
      revision: WITHDRAWN_REVISION,
    }));
  }

  private async waiting(
    writer: SyncWriter,
    name: SyncMutationName,
  ): Promise<number> {
    if (!(await this.sendable(writer.orgId, name))) {
      return 0;
    }
    const row = await this.of(writer, name)
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  private async sendable(
    orgId: string,
    name: SyncMutationName,
  ): Promise<boolean> {
    return (
      (await this.organisations()).has(orgId) &&
      (name !== SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE ||
        this.server.offers(orgId, TASK_ACTIVITY_FEATURE))
    );
  }

  private organisations(): Promise<Set<string>> {
    this.pending ??= this.stored().catch((error: unknown) => {
      this.pending = null;
      throw error;
    });
    return this.pending;
  }

  private async stored(): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom("sync_withdrawal")
      .select("org_id")
      .where("sent_at", "is", null)
      .distinct()
      .execute();
    return new Set(rows.map(({ org_id: orgId }) => orgId));
  }

  private of({ orgId, owner }: SyncWriter, name: SyncMutationName) {
    return this.db
      .selectFrom("sync_withdrawal")
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("name", "=", name)
      .where("sent_at", "is", null);
  }
}
