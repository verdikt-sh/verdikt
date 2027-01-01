import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  MemberDocumentCopyOpening,
  MemberDocumentCopyRelease,
  MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { MemberDocumentCopyMapper } from "@repo/core/modules/team/mappers/member-document-copy.mapper";

@Injectable()
export class MemberDocumentCopyRepository implements MemberDocumentCopyRepositoryPort {
  readonly #mapper = new MemberDocumentCopyMapper();

  public constructor(@Inject(TEAM_DB) private readonly db: TeamDb) {}

  public async findAll(): Promise<MemberDocumentCopyAggregate[]> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .selectAll()
      .orderBy("task_id")
      .orderBy("path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<MemberDocumentCopyAggregate | null> {
    const key = MemberDocumentCopyAggregate.keyOf(id);
    if (key === null) {
      return null;
    }
    const row = await this.db
      .selectFrom("member_document_copy")
      .selectAll()
      .where("task_id", "=", key.taskId)
      .where("path", "=", key.path)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findByTask(
    taskId: string,
  ): Promise<MemberDocumentCopyAggregate[]> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .selectAll()
      .where("task_id", "=", taskId)
      .orderBy("path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findStale(): Promise<MemberDocumentCopyAggregate[]> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .leftJoin("member_task", (join) =>
        join
          .onRef("member_task.id", "=", "member_document_copy.task_id")
          .onRef("member_task.org_id", "=", "member_document_copy.org_id"),
      )
      .selectAll("member_document_copy")
      .where("member_task.id", "is", null)
      .orderBy("member_document_copy.task_id")
      .orderBy("member_document_copy.path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findDropped(): Promise<MemberDocumentCopyAggregate[]> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .innerJoin("member_task", (join) =>
        join
          .onRef("member_task.id", "=", "member_document_copy.task_id")
          .onRef("member_task.org_id", "=", "member_document_copy.org_id"),
      )
      .leftJoin("member_document", (join) =>
        join
          .onRef("member_document.task_id", "=", "member_document_copy.task_id")
          .onRef("member_document.org_id", "=", "member_document_copy.org_id")
          .onRef("member_document.path", "=", "member_document_copy.path"),
      )
      .selectAll("member_document_copy")
      .where("member_document.id", "is", null)
      .orderBy("member_document_copy.task_id")
      .orderBy("member_document_copy.path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    copies:
      | MemberDocumentCopyAggregate
      | readonly MemberDocumentCopyAggregate[],
  ): Promise<void> {
    const rows = (
      copies instanceof MemberDocumentCopyAggregate ? [copies] : copies
    ).map((copy) => this.#mapper.toPersistence(copy));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("member_document_copy")
        .values(rows)
        .onConflict((conflict) =>
          conflict.columns(["task_id", "path"]).doUpdateSet((update) => ({
            org_id: update.ref("excluded.org_id"),
            content_hash: update.ref("excluded.content_hash"),
            copied_at: update.ref("excluded.copied_at"),
            last_opened_at: update.ref("excluded.last_opened_at"),
            size: update.ref("excluded.size"),
          })),
        )
        .execute();
      await trx
        .deleteFrom("member_document_released")
        .where("document_id", "in", (query) =>
          query
            .selectFrom("member_document")
            .innerJoin("member_document_copy", (join) =>
              join
                .onRef(
                  "member_document_copy.task_id",
                  "=",
                  "member_document.task_id",
                )
                .onRef(
                  "member_document_copy.path",
                  "=",
                  "member_document.path",
                ),
            )
            .select("member_document.id")
            .where(
              "member_document.task_id",
              "in",
              rows.map(({ task_id }) => task_id),
            ),
        )
        .execute();
    });
  }

  public async open({
    taskId,
    path,
    at,
  }: MemberDocumentCopyOpening): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("member_document_copy")
        .set({ last_opened_at: at })
        .where("task_id", "=", taskId)
        .where("path", "=", path)
        .execute();
    });
  }

  public async release({
    copy,
    documentId,
    at,
  }: MemberDocumentCopyRelease): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("member_document_copy")
        .where("task_id", "=", copy.taskId)
        .where("path", "=", copy.path)
        .execute();
      await trx
        .insertInto("member_document_released")
        .values({
          document_id: documentId,
          org_id: copy.orgId,
          released_at: at,
        })
        .onConflict((conflict) =>
          conflict.column("document_id").doUpdateSet({ released_at: at }),
        )
        .execute();
    });
  }

  public async removeByTask(taskId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("member_document_copy")
        .where("task_id", "=", taskId)
        .execute();
    });
  }

  public async removeByOrganisation(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("member_document_copy")
        .where("org_id", "=", orgId)
        .execute();
      await trx
        .deleteFrom("member_document_released")
        .where("org_id", "=", orgId)
        .execute();
    });
  }

  public async delete(copy: MemberDocumentCopyAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("member_document_copy")
          .where("task_id", "=", copy.taskId)
          .where("path", "=", copy.path)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
