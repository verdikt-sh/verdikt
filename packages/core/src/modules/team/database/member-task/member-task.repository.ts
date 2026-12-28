import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { MemberTaskRepositoryPort } from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import type {
  MemberTaskPage,
  SharedTaskNames,
} from "@repo/core/modules/team/domain/member-task/member-task.types";
import { MemberTaskMapper } from "@repo/core/modules/team/mappers/member-task.mapper";
import type { MemberDocumentTable } from "@repo/db/sqlite/tables/member-document.table";
import type { MemberTaskTable } from "@repo/db/sqlite/tables/member-task.table";
import type { Selectable } from "kysely";

const BATCH = 200;

function batches<Item>(items: readonly Item[]): Item[][] {
  const found: Item[][] = [];
  for (let start = 0; start < items.length; start += BATCH) {
    found.push(items.slice(start, start + BATCH));
  }
  return found;
}

@Injectable()
export class MemberTaskRepository implements MemberTaskRepositoryPort {
  readonly #mapper = new MemberTaskMapper();

  public constructor(@Inject(TEAM_DB) private readonly db: TeamDb) {}

  public async findAll(): Promise<MemberTaskAggregate[]> {
    const tasks = await this.db
      .selectFrom("member_task")
      .selectAll()
      .orderBy("id")
      .execute();
    return this.withDocuments(tasks);
  }

  public async getById(id: AggregateID): Promise<MemberTaskAggregate | null> {
    const [task] = await this.findTasks([id]);
    return task ?? null;
  }

  public async findByIds(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<MemberTaskAggregate[]> {
    const tasks = await this.findTasks(taskIds);
    return tasks.filter((task) => task.orgId === orgId);
  }

  public async findByDocumentIds(
    documentIds: readonly string[],
  ): Promise<MemberTaskAggregate[]> {
    const taskIds = new Set<string>();
    for (const batch of batches(documentIds)) {
      const rows = await this.db
        .selectFrom("member_document")
        .select("task_id")
        .distinct()
        .where("id", "in", batch)
        .execute();
      for (const { task_id: taskId } of rows) {
        taskIds.add(taskId);
      }
    }
    return this.findTasks([...taskIds].toSorted());
  }

  public async findArchived(orgId: string): Promise<MemberTaskAggregate[]> {
    const tasks = await this.db
      .selectFrom("member_task")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("archived_at", "is not", null)
      .orderBy("id")
      .execute();
    return this.withDocuments(tasks);
  }

  public async save(
    tasks: MemberTaskAggregate | readonly MemberTaskAggregate[],
  ): Promise<void> {
    const all = tasks instanceof MemberTaskAggregate ? [tasks] : tasks;
    const orgIds = [...new Set(all.map((task) => task.orgId))];
    for (const orgId of orgIds) {
      await this.applyRemote({
        orgId,
        tasks: all.filter((task) => task.orgId === orgId),
        outside: [],
        gone: [],
        strays: [],
        removedStrays: [],
      });
    }
  }

  public async delete(task: MemberTaskAggregate): Promise<boolean> {
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("member_document")
        .where("task_id", "=", task.id)
        .execute();
      return trx
        .deleteFrom("member_task")
        .where("id", "=", task.id)
        .executeTakeFirst();
    });
    return result.numDeletedRows > 0n;
  }

  public async keepNames({
    orgId,
    named,
    gone,
  }: SharedTaskNames): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const batch of batches(named)) {
        await trx
          .replaceInto("shared_task_name")
          .values(
            batch.map(({ taskId, title, repoName }) => ({
              task_id: taskId,
              org_id: orgId,
              title,
              repo_name: repoName,
            })),
          )
          .execute();
      }
      for (const batch of batches(gone)) {
        await trx
          .deleteFrom("shared_task_name")
          .where("org_id", "=", orgId)
          .where("task_id", "in", batch)
          .execute();
      }
    });
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("member_document")
        .where("org_id", "=", orgId)
        .execute();
      await trx.deleteFrom("member_task").where("org_id", "=", orgId).execute();
      await trx
        .deleteFrom("shared_task_name")
        .where("org_id", "=", orgId)
        .execute();
      await trx
        .deleteFrom("member_task_outside")
        .where("org_id", "=", orgId)
        .execute();
    });
  }

  public async applyRemote(page: MemberTaskPage): Promise<void> {
    const stored = page.tasks.map((task) => this.#mapper.toPersistence(task));
    const left = [...page.outside, ...page.gone];
    const documents = [
      ...stored.flatMap((one) => one.documents),
      ...page.strays.map((stray) => this.#mapper.documentToPersistence(stray)),
    ];
    const removed = [
      ...page.tasks.flatMap((task) => task.removedDocuments),
      ...page.removedStrays,
    ];
    if (
      stored.length === 0 &&
      left.length === 0 &&
      documents.length === 0 &&
      removed.length === 0
    ) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const batch of batches(stored)) {
        await trx
          .insertInto("member_task")
          .values(batch.map(({ task }) => task))
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                title: update.ref("excluded.title"),
                repo_name: update.ref("excluded.repo_name"),
                repo_remote: update.ref("excluded.repo_remote"),
                branch: update.ref("excluded.branch"),
                state: update.ref("excluded.state"),
                archived_at: update.ref("excluded.archived_at"),
                updated_at: update.ref("excluded.updated_at"),
              }))
              .where((where) =>
                where.or([
                  where(
                    "member_task.updated_at",
                    "<>",
                    where.ref("excluded.updated_at"),
                  ),
                  where("member_task.state", "<>", where.ref("excluded.state")),
                ]),
              ),
          )
          .execute();
        await trx
          .deleteFrom("member_task_outside")
          .where("org_id", "=", page.orgId)
          .where(
            "task_id",
            "in",
            batch.map(({ task }) => task.id),
          )
          .execute();
      }
      for (const batch of batches(documents)) {
        await trx
          .insertInto("member_document")
          .values(batch)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                path: update.ref("excluded.path"),
                content_hash: update.ref("excluded.content_hash"),
                size: update.ref("excluded.size"),
                updated_at: update.ref("excluded.updated_at"),
              }))
              .whereRef(
                "member_document.updated_at",
                "<>",
                "excluded.updated_at",
              ),
          )
          .execute();
      }
      for (const batch of batches(removed)) {
        await trx
          .deleteFrom("member_document")
          .where("id", "in", batch)
          .execute();
      }
      for (const batch of batches(left)) {
        await trx
          .deleteFrom("member_document")
          .where("task_id", "in", batch)
          .execute();
        await trx.deleteFrom("member_task").where("id", "in", batch).execute();
        await trx
          .deleteFrom("member_task_outside")
          .where("org_id", "=", page.orgId)
          .where("task_id", "in", batch)
          .execute();
      }
      for (const batch of batches(page.outside)) {
        await trx
          .insertInto("member_task_outside")
          .values(
            batch.map((taskId) => ({ org_id: page.orgId, task_id: taskId })),
          )
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      }
    });
  }

  private async findTasks(
    taskIds: readonly string[],
  ): Promise<MemberTaskAggregate[]> {
    const found: MemberTaskAggregate[] = [];
    for (const batch of batches(taskIds)) {
      const tasks = await this.db
        .selectFrom("member_task")
        .selectAll()
        .where("id", "in", batch)
        .orderBy("id")
        .execute();
      found.push(...(await this.withDocuments(tasks)));
    }
    return found;
  }

  private async withDocuments(
    tasks: readonly Selectable<MemberTaskTable>[],
  ): Promise<MemberTaskAggregate[]> {
    const documents: Selectable<MemberDocumentTable>[] = [];
    for (const batch of batches(tasks.map(({ id }) => id))) {
      documents.push(
        ...(await this.db
          .selectFrom("member_document")
          .selectAll()
          .where("task_id", "in", batch)
          .orderBy("path")
          .execute()),
      );
    }
    return tasks.map((task) =>
      this.#mapper.toDomain({
        task,
        documents: documents.filter((document) => document.task_id === task.id),
      }),
    );
  }
}
