import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxEntry,
  SyncOutboxPageInput,
  SyncSent,
  SyncUploadPageInput,
  SyncUploadScope,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  TASK_ACTIVITY_DB,
  type TaskActivityDb,
} from "@repo/core/modules/task-activity/database/task-activity.tables";
import {
  ACTIVITY_KEYS,
  argsOf,
  type TaskActivitySaveArgs,
} from "@repo/core/modules/task-activity/mappers/task-activity.mapper";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { sql } from "kysely";

const ACTIVITY_FIELDS = [
  "task_activity.id",
  "task_activity.visibility",
  "task_activity.created_at",
  "task_activity.updated_at",
  "task_activity.deleted_at",
  ...ACTIVITY_KEYS.map((key) => `task_activity.${key}` as const),
] as const;

type Gate = "sent" | "held" | "refused";

@Injectable()
export class TaskActivityOutboxService implements SyncOutbox<TaskActivitySaveArgs> {
  public readonly name = "taskActivity.save";

  public readonly pageMax = null;
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_ACTIVITY_DB) private readonly db: TaskActivityDb,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("task_activity_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public async close(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("task_activity_outbox_target")
      .where("org_id", "=", orgId)
      .execute();
  }

  public async waiting({ orgId, owner }: SyncWriter): Promise<number> {
    const row = await this.db
      .selectFrom("task_activity_outbox")
      .innerJoin(
        "task_activity",
        "task_activity.id",
        "task_activity_outbox.task_id",
      )
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("task_activity_outbox.org_id", "=", orgId)
      .where("task_activity.owner", "=", owner)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async uploadPage({
    after,
    limit,
    ...scope
  }: SyncUploadPageInput): Promise<TaskActivitySaveArgs[]> {
    const gate = this.gateOf(scope.orgId);
    if (gate === "held" && after === null) {
      await this.hold(scope);
    }
    if (gate !== "sent") {
      return [];
    }
    const rows = await this.inScope(scope)
      .select(ACTIVITY_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where(
              "task_activity.updated_at",
              ">",
              after?.updatedAt ?? new Date(0),
            ),
            where.and([
              where(
                "task_activity.updated_at",
                "=",
                after?.updatedAt ?? new Date(0),
              ),
              where("task_activity.id", ">", after?.id ?? ""),
            ]),
          ]),
        ),
      )
      .orderBy("task_activity.updated_at")
      .orderBy("task_activity.id")
      .limit(limit)
      .execute();
    return rows.map(argsOf);
  }

  public async uploadCount(scope: SyncUploadScope): Promise<number> {
    if (this.gateOf(scope.orgId) !== "sent") {
      return 0;
    }
    const row = await this.inScope(scope)
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async outboxPage(
    { ids, ...writer }: SyncOutboxPageInput,
    limit: number,
  ): Promise<SyncOutboxEntry<TaskActivitySaveArgs>[]> {
    const gate = this.gateOf(writer.orgId);
    if (gate === "refused") {
      await this.dropAll(writer);
    }
    if (gate !== "sent") {
      return [];
    }
    const rows = await this.db
      .selectFrom("task_activity_outbox")
      .innerJoin(
        "task_activity",
        "task_activity.id",
        "task_activity_outbox.task_id",
      )
      .select([...ACTIVITY_FIELDS, "task_activity_outbox.revision"])
      .where("task_activity_outbox.org_id", "=", writer.orgId)
      .where("task_activity.owner", "=", writer.owner)
      .$if(ids !== undefined, (query) =>
        query.where("task_activity_outbox.task_id", "in", ids ?? []),
      )
      .orderBy("task_activity.updated_at")
      .orderBy("task_activity.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: argsOf(row),
      revision,
    }));
  }

  public async acknowledge(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_activity_outbox")
      .where("org_id", "=", writer.orgId)
      .where("task_id", "in", this.activitiesOf(writer))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("task_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_activity_outbox")
      .where("org_id", "=", writer.orgId)
      .where("task_id", "in", ids)
      .where("task_id", "in", this.activitiesOf(writer))
      .execute();
  }

  public async requeue(
    writer: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .insertInto("task_activity_outbox")
      .columns(["org_id", "task_id", "revision"])
      .expression(
        this.activitiesOf(writer)
          .clearSelect()
          .select([
            "task_activity.org_id",
            "task_activity.id",
            sql.lit(1).as("revision"),
          ])
          .where("task_activity.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doNothing(),
      )
      .execute();
  }

  private gateOf(orgId: string): Gate {
    if (this.server.offers(orgId, TASK_ACTIVITY_FEATURE)) {
      return "sent";
    }
    return this.server.releaseOf(orgId) === null ? "held" : "refused";
  }

  private async hold(scope: SyncUploadScope): Promise<void> {
    await this.db
      .insertInto("task_activity_outbox")
      .columns(["org_id", "task_id", "revision"])
      .expression(
        this.inScope(scope).select([
          "task_activity.org_id",
          "task_activity.id",
          sql.lit(1).as("revision"),
        ]),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doUpdateSet({
          revision: sql`task_activity_outbox.revision + 1`,
        }),
      )
      .execute();
  }

  private async dropAll(writer: SyncWriter): Promise<void> {
    const { orgId } = writer;
    const dropped = await this.db
      .deleteFrom("task_activity_outbox")
      .where("org_id", "=", orgId)
      .where("task_id", "in", this.activitiesOf(writer))
      .executeTakeFirst();
    if (dropped.numDeletedRows > 0n) {
      this.logger.info(
        "the server does not take the activity of tasks, so it is not sent",
        { orgId },
      );
    }
  }

  private activitiesOf({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("task_activity")
      .select("task_activity.id")
      .where("task_activity.org_id", "=", orgId)
      .where("task_activity.owner", "=", owner);
  }

  private inScope({ orgId, owner, since }: SyncUploadScope) {
    return this.db
      .selectFrom("task_activity")
      .where("task_activity.org_id", "=", orgId)
      .where("task_activity.owner", "=", owner)
      .$if(since === null, (query) =>
        query.where("task_activity.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("task_activity.updated_at", ">=", since ?? new Date(0)),
      );
  }
}
