import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type {
  SyncOutbox,
  SyncOutboxEntry,
  SyncSent,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  LABEL_DB,
  type LabelDb,
  type LabelTables,
} from "@repo/core/modules/label/database/label.tables";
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

  readonly #sentFills = new Map<string, ReadonlySet<string>>();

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
    const row = await this.db
      .selectFrom("task_label_outbox")
      .select((eb) =>
        eb.fn.count<number | string>("task_id").distinct().as("waiting"),
      )
      .where("org_id", "=", orgId)
      .where("member_id", "=", owner)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public uploadPage(): Promise<TaskLabelArgs[]> {
    return Promise.resolve([]);
  }

  public uploadCount(): Promise<number> {
    return Promise.resolve(0);
  }

  public async outboxPage(
    { orgId, owner }: SyncWriter,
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
    await this.remembersFills(
      { orgId, owner },
      settled.map(({ id }) => id),
    );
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

  public answeredFills(taskId: string): ReadonlySet<string> {
    const keys = this.#sentFills.get(taskId) ?? new Set<string>();
    this.#sentFills.delete(taskId);
    return keys;
  }

  private async remembersFills(
    writer: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    const [sent, labels] = await Promise.all([
      this.keysOf(writer, ids),
      this.labelsOf(ids),
    ]);
    for (const id of ids) {
      const keys = new Set(sent.get(id)?.map(({ key }) => key));
      const fills = (labels.get(id) ?? []).filter(
        (row) => keys.has(row.key) && row.origin_kind !== "hand",
      );
      if (fills.length > 0) {
        this.#sentFills.set(id, new Set(fills.map(({ key }) => key)));
      }
    }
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
