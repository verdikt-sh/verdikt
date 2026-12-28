import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type {
  SyncOutbox,
  SyncOutboxEntry,
  SyncOutboxPageInput,
  SyncSent,
  SyncUploadPageInput,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  LABEL_DB,
  type LabelDb,
  type LabelTables,
} from "@repo/core/modules/label/database/label.tables";
import type { LabelledTaskRow } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { LABELS_FEATURE } from "@repo/server-contract/protocol";
import type { TaskLabelArgs } from "@repo/server-contract/sync.contract";
import type { Selectable } from "kysely";

function pushedLabel(
  row: Selectable<LabelTables["task_label"]>,
): TaskLabelArgs["set"][number] {
  return {
    key: row.key,
    value: row.value,
    originKind: row.origin_kind,
    originName: row.origin_name,
    setAt: row.set_at.toISOString(),
  };
}

@Injectable()
export class TaskLabelOutboxService implements SyncOutbox<TaskLabelArgs> {
  public readonly name = "task.label";

  public readonly pageMax = null;

  public constructor(
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
  ) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("label_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public close(_orgId: string): Promise<void> {
    return Promise.resolve();
  }

  public async waiting({ orgId, owner }: SyncWriter): Promise<number> {
    if (!this.isTaken(orgId) && this.server.releaseOf(orgId) !== null) {
      return 0;
    }
    const unsent = await this.tasks.waitingForServerIn(orgId);
    const row = await this.db
      .selectFrom("task_label_outbox")
      .select((eb) =>
        eb.fn.count<number | string>("task_id").distinct().as("waiting"),
      )
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .$if(unsent.length > 0, (query) =>
        query.where("task_id", "not in", unsent),
      )
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async uploadPage({
    again = false,
    after,
    limit,
    ...writer
  }: SyncUploadPageInput): Promise<TaskLabelArgs[]> {
    if (!again) {
      return [];
    }
    const tasks = await this.setBy(writer)
      .select("task_id")
      .select((eb) => eb.fn.max("set_at").as("set_at"))
      .$if(after !== null, (query) =>
        query.where("task_id", ">", after?.id ?? ""),
      )
      .groupBy("task_id")
      .orderBy("task_id")
      .limit(limit)
      .execute();
    const labels = await this.labelsOf(
      tasks.map(({ task_id: taskId }) => taskId),
    );
    return tasks.map(({ task_id: taskId, set_at: setAt }) => ({
      id: taskId,
      updatedAt: new Date(setAt).toISOString(),
      set: (labels.get(taskId) ?? [])
        .filter(({ set_by: setBy }) => setBy === writer.owner)
        .map(pushedLabel),
      remove: [],
    }));
  }

  public uploadCount(): Promise<number> {
    return Promise.resolve(0);
  }

  public async outboxPage(
    { orgId, owner, ids: asked }: SyncOutboxPageInput,
    limit: number,
  ): Promise<SyncOutboxEntry<TaskLabelArgs>[]> {
    if (!this.isTaken(orgId)) {
      return [];
    }
    const unsent = await this.tasks.waitingForServerIn(orgId);
    const queued = await this.db
      .selectFrom("task_label_outbox")
      .select(["task_id"])
      .select((eb) => [
        eb.fn.max("revision").as("revision"),
        eb.fn.max("changed_at").as("changed_at"),
      ])
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .$if(asked !== undefined, (query) =>
        query.where("task_id", "in", asked ?? []),
      )
      .$if(unsent.length > 0, (query) =>
        query.where("task_id", "not in", unsent),
      )
      .groupBy("task_id")
      .orderBy("changed_at")
      .orderBy("task_id")
      .limit(limit)
      .execute();
    const ids = queued.map(({ task_id: taskId }) => taskId);
    const [keys, labels] = await Promise.all([
      this.keysOf({ orgId, owner }, ids),
      this.labelsOf(ids),
    ]);
    return queued.map(
      ({ task_id: taskId, revision, changed_at: changedAt }) => {
        const held = new Map(
          (labels.get(taskId) ?? []).map((row) => [row.key, row]),
        );
        const changed = keys.get(taskId) ?? [];
        return {
          revision,
          args: {
            id: taskId,
            updatedAt: new Date(changedAt).toISOString(),
            set: changed.flatMap(({ key }) => {
              const row = held.get(key);
              return row === undefined ? [] : [pushedLabel(row)];
            }),
            remove: changed
              .map(({ key }) => key)
              .filter((key) => !held.has(key)),
          },
        };
      },
    );
  }

  public async waitingKeys(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, ReadonlySet<string>>> {
    const rows = await readList(taskIds, (asked) =>
      this.db
        .selectFrom("task_label_outbox")
        .select(["task_id", "key"])
        .where("org_id", "=", orgId)
        .where("task_id", "in", asked)
        .execute(),
    );
    return new Map(
      [...Map.groupBy(rows, ({ task_id: taskId }) => taskId)].map(
        ([taskId, waiting]) => [taskId, new Set(waiting.map(({ key }) => key))],
      ),
    );
  }

  public async acknowledge(
    { orgId, owner }: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    const current = await this.db
      .selectFrom("task_label_outbox")
      .select("task_id")
      .select((eb) => eb.fn.max("revision").as("revision"))
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .where(
        "task_id",
        "in",
        sent.map(({ id }) => id),
      )
      .groupBy("task_id")
      .execute();
    const revisions = new Map(
      current.map((row) => [row.task_id, row.revision]),
    );
    const settled = sent.filter(
      ({ id, revision }) => revisions.get(id) === revision,
    );
    if (settled.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_label_outbox")
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .where((where) =>
        where.or(
          settled.map(({ id, revision }) =>
            where.and([
              where("task_id", "=", id),
              where("revision", "<=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(
    { orgId, owner }: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_label_outbox")
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .where("task_id", "in", ids)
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
      .insertInto("task_label_outbox")
      .columns([
        "org_id",
        "task_id",
        "key",
        "member_id",
        "changed_at",
        "revision",
      ])
      .expression(
        this.setBy(writer)
          .select(["org_id", "task_id", "key", "set_by", "set_at"])
          .select((eb) =>
            eb(
              eb.fn.coalesce(
                eb
                  .selectFrom("task_label_outbox")
                  .select((queued) => queued.fn.max("revision").as("revision"))
                  .whereRef(
                    "task_label_outbox.org_id",
                    "=",
                    "task_label.org_id",
                  )
                  .whereRef(
                    "task_label_outbox.task_id",
                    "=",
                    "task_label.task_id",
                  ),
                eb.lit(0),
              ),
              "+",
              1,
            ).as("revision"),
          )
          .where("task_id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id", "key"]).doNothing(),
      )
      .execute();
  }

  public async dropHeld(
    orgId: string,
    tasks: readonly LabelledTaskRow[],
  ): Promise<void> {
    const waiting = await readList(
      tasks.map(({ taskId }) => taskId),
      (asked) =>
        this.db
          .selectFrom("task_label_outbox")
          .selectAll()
          .where("org_id", "=", orgId)
          .where("task_id", "in", asked)
          .execute(),
    );
    const served = new Map(
      tasks.map(({ taskId, labels }) => [
        taskId,
        new Map(labels.map(({ key, setAt }) => [key, setAt.getTime()])),
      ]),
    );
    const held = waiting.filter(
      ({ task_id: taskId, key, changed_at: changedAt }) =>
        (served.get(taskId)?.get(key) ?? Number.NaN) >= changedAt.getTime(),
    );
    for (const { task_id: taskId, key, revision } of held) {
      await this.db
        .deleteFrom("task_label_outbox")
        .where("org_id", "=", orgId)
        .where("task_id", "=", taskId)
        .where("key", "=", key)
        .where("revision", "=", revision)
        .execute();
    }
  }

  private setBy({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("task_label")
      .where("org_id", "=", orgId)
      .where("set_by", "=", owner);
  }

  private isTaken(orgId: string): boolean {
    return this.server.offers(orgId, LABELS_FEATURE);
  }

  private async keysOf({ orgId, owner }: SyncWriter, ids: readonly string[]) {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("task_label_outbox")
        .select(["task_id", "key"])
        .where("org_id", "=", orgId)
        .where("member_id", "=", owner)
        .where("task_id", "in", asked)
        .orderBy("key")
        .execute(),
    );
    return Map.groupBy(rows, ({ task_id: taskId }) => taskId);
  }

  private async labelsOf(ids: readonly string[]) {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("task_label")
        .selectAll()
        .where("task_id", "in", asked)
        .execute(),
    );
    return Map.groupBy(rows, ({ task_id: taskId }) => taskId);
  }
}
