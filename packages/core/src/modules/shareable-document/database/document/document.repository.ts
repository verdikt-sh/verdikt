import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  DocumentRepositoryPort,
  DocumentWriter,
  TaskWriter,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import { DocumentMapper } from "@repo/core/modules/shareable-document/mappers/document.mapper";
import { sql } from "kysely";

@Injectable()
export class DocumentRepository implements DocumentRepositoryPort {
  readonly #mapper = new DocumentMapper();

  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
    private readonly events: EventBus,
  ) {}

  public async findAll(): Promise<DocumentAggregate[]> {
    const rows = await this.db
      .selectFrom("document")
      .selectAll()
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByTask(taskId: string): Promise<DocumentAggregate[]> {
    const rows = await this.db
      .selectFrom("document")
      .selectAll()
      .where("task_id", "=", taskId)
      .orderBy("path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByIds(ids: readonly string[]): Promise<DocumentAggregate[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("document")
      .selectAll()
      .where("id", "in", ids)
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<DocumentAggregate | null> {
    const row = await this.db
      .selectFrom("document")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    documents: DocumentAggregate | readonly DocumentAggregate[],
  ): Promise<void> {
    const all =
      documents instanceof DocumentAggregate ? [documents] : documents;
    if (all.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("document")
        .values(all.map((document) => this.#mapper.toPersistence(document)))
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            org_id: update.ref("excluded.org_id"),
            owner: update.ref("excluded.owner"),
            updated_at: update.ref("excluded.updated_at"),
            deleted_at: update.ref("excluded.deleted_at"),
            content_hash: update.ref("excluded.content_hash"),
            size: update.ref("excluded.size"),
          })),
        )
        .execute();
      await trx
        .insertInto("document_outbox")
        .columns(["org_id", "document_id", "revision"])
        .expression(
          trx
            .selectFrom("document")
            .innerJoin(
              "document_outbox_target",
              "document_outbox_target.org_id",
              "document.org_id",
            )
            .select([
              "document_outbox_target.org_id",
              "document.id",
              sql.lit(1).as("revision"),
            ])
            .where(
              "document.id",
              "in",
              all.map((document) => document.id),
            ),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "document_id"]).doUpdateSet({
            revision: sql`document_outbox.revision + 1`,
          }),
        )
        .execute();
    });
  }

  public async saveUnqueued(
    documents: readonly DocumentAggregate[],
  ): Promise<void> {
    if (documents.length === 0) {
      return;
    }
    await this.db
      .insertInto("document")
      .values(documents.map((document) => this.#mapper.toPersistence(document)))
      .onConflict((conflict) =>
        conflict.column("id").doUpdateSet((update) => ({
          org_id: update.ref("excluded.org_id"),
          owner: update.ref("excluded.owner"),
          updated_at: update.ref("excluded.updated_at"),
          deleted_at: update.ref("excluded.deleted_at"),
          content_hash: update.ref("excluded.content_hash"),
          size: update.ref("excluded.size"),
        })),
      )
      .execute();
  }

  public async followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    const writers = new Map(tasks.map((task) => [task.taskId, task]));
    const moved: string[] = [];
    await this.db.transaction().execute(async (trx) => {
      const placed = await trx
        .selectFrom("document")
        .select(["task_id", "org_id", "owner"])
        .distinct()
        .execute();
      for (const { task_id: taskId, ...kept } of placed) {
        const writer = writers.get(taskId) ?? null;
        if (
          writer === null ||
          (writer.orgId === kept.org_id && writer.owner === kept.owner)
        ) {
          continue;
        }
        const { orgId, owner } = writer;
        const documents = await trx
          .updateTable("document")
          .set({ org_id: orgId, owner })
          .where("task_id", "=", taskId)
          .where((where) =>
            where.or([
              where("org_id", "<>", orgId),
              where("owner", "<>", owner),
            ]),
          )
          .returning("id")
          .execute();
        await trx
          .insertInto("document_outbox")
          .columns(["org_id", "document_id", "revision"])
          .expression(
            trx
              .selectFrom("document")
              .innerJoin(
                "document_outbox_target",
                "document_outbox_target.org_id",
                "document.org_id",
              )
              .select([
                "document_outbox_target.org_id",
                "document.id",
                sql.lit(1).as("revision"),
              ])
              .where("document.id", "in", [
                "",
                ...documents.map(({ id }) => id),
              ]),
          )
          .onConflict((conflict) =>
            conflict.columns(["org_id", "document_id"]).doUpdateSet({
              revision: sql`document_outbox.revision + 1`,
            }),
          )
          .execute();
        if (documents.length > 0) {
          moved.push(taskId);
        }
      }
    });
    this.events.publishAll(
      moved.map((taskId) => new DocumentSavedEvent(taskId)),
    );
  }

  public async leaveOrganisation(
    orgId: string,
    to: DocumentWriter,
  ): Promise<void> {
    const returned = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("document_outbox")
        .where("org_id", "=", orgId)
        .execute();
      return trx
        .updateTable("document")
        .set({ org_id: to.orgId, owner: to.owner })
        .where("org_id", "=", orgId)
        .returning("task_id")
        .execute();
    });
    const taskIds = new Set(returned.map(({ task_id }) => task_id));
    this.events.publishAll(
      [...taskIds].map((taskId) => new DocumentSavedEvent(taskId)),
    );
  }

  public async delete(document: DocumentAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("document")
          .where("id", "=", document.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
