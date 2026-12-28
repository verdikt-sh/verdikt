import { Inject, Injectable } from "@nestjs/common";
import type { SyncOutboxPageInput } from "@repo/core/libs/sync/sync-outbox";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import type {
  DocumentOutboxEntry,
  DocumentPageInput,
  DocumentReadInput,
  DocumentSaveArgs,
  DocumentSent,
  DocumentUploadKind,
  DocumentUploadScope,
  DocumentWriter,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import type { DocumentTable } from "@repo/db/synced/tables/document.table";
import {
  DOCUMENT_EXTENSIONS,
  type DocumentKind,
  type DocumentSettings,
} from "@repo/server-contract/document-path";
import {
  type ExpressionBuilder,
  type Expression,
  type Selectable,
  sql,
  type SqlBool,
} from "kysely";

const DOCUMENT_FIELDS = [
  "document.id",
  "document.visibility",
  "document.created_at",
  "document.updated_at",
  "document.deleted_at",
  "document.task_id",
  "document.path",
  "document.content_hash",
  "document.size",
] as const;

type DocumentFields = Omit<Selectable<DocumentTable>, "org_id" | "owner">;

export interface DocumentKindFilter {
  kind: DocumentUploadKind;
  watched: readonly string[];
}

export type DocumentPageFilter = DocumentPageInput & DocumentKindFilter;

function argsOf(row: DocumentFields): DocumentSaveArgs {
  return {
    id: row.id,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    taskId: row.task_id,
    path: row.path,
    contentHash: row.content_hash,
    size: row.size,
  };
}

type DocumentWhere = ExpressionBuilder<{ document: DocumentTable }, "document">;

function extensionsOf(kind: DocumentKind | null): string[] {
  return [...DOCUMENT_EXTENSIONS]
    .filter(([, facts]) => kind === null || facts.kind === kind)
    .map(([extension]) => `%${extension}`);
}

function ofDocumentKind(
  where: DocumentWhere,
  kind: DocumentKind,
): Expression<SqlBool> {
  const named = (patterns: readonly string[]) =>
    where.or(
      patterns.map((pattern) =>
        where(where.fn("lower", ["document.path"]), "like", pattern),
      ),
    );
  return kind === "other-file"
    ? where.not(named(extensionsOf(null)))
    : named(extensionsOf(kind));
}

function keptBy(
  where: DocumentWhere,
  { keptKinds, maxBytes }: DocumentSettings,
): Expression<SqlBool> {
  return where.or([
    where("document.deleted_at", "is not", null),
    where.and([
      where("document.size", "<=", maxBytes),
      where.or(keptKinds.map((kind) => ofDocumentKind(where, kind))),
    ]),
  ]);
}

@Injectable()
export class DocumentOutboxService {
  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
    private readonly settings: DocumentSettingsService,
  ) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("document_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public async close(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("document_outbox_target")
      .where("org_id", "=", orgId)
      .execute();
  }

  public async targets(orgId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom("document_outbox_target")
      .select("org_id")
      .where("org_id", "=", orgId)
      .executeTakeFirst();
    return row !== undefined;
  }

  public async waiting({ orgId, owner }: DocumentWriter): Promise<number> {
    const row = await this.db
      .selectFrom("document_outbox")
      .innerJoin("document", "document.id", "document_outbox.document_id")
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .where("document_outbox.org_id", "=", orgId)
      .where("document.owner", "=", owner)
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async uploadPage({
    kind,
    watched,
    after,
    limit,
    ...scope
  }: DocumentPageFilter): Promise<DocumentSaveArgs[]> {
    if (kind === "displayed" && watched.length === 0) {
      return [];
    }
    const rows = await this.ofKind(scope, { kind, watched })
      .select(DOCUMENT_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where("document.updated_at", ">", after?.updatedAt ?? new Date(0)),
            where.and([
              where(
                "document.updated_at",
                "=",
                after?.updatedAt ?? new Date(0),
              ),
              where("document.id", ">", after?.id ?? ""),
            ]),
          ]),
        ),
      )
      .orderBy("document.updated_at")
      .orderBy("document.id")
      .limit(limit)
      .execute();
    return rows.map(argsOf);
  }

  public async ofTasks(
    { orgId, owner }: DocumentWriter,
    taskIds: readonly string[],
  ): Promise<DocumentSaveArgs[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("document")
      .select(DOCUMENT_FIELDS)
      .where("document.org_id", "=", orgId)
      .where("document.owner", "=", owner)
      .where("document.task_id", "in", taskIds)
      .orderBy("document.id")
      .execute();
    return rows.map(argsOf);
  }

  public async uploadCount(
    scope: DocumentUploadScope,
    filter: DocumentKindFilter | null = null,
  ): Promise<number> {
    if (filter?.kind === "displayed" && filter.watched.length === 0) {
      return 0;
    }
    const row = await (
      filter === null ? this.inScope(scope) : this.ofKind(scope, filter)
    )
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public tooLarge(scope: DocumentUploadScope): Promise<DocumentReadInput[]> {
    const { keptKinds, maxBytes } = this.settings.of(scope.orgId);
    return this.inScope(scope)
      .select(["document.task_id as taskId", "document.path"])
      .where("document.deleted_at", "is", null)
      .where("document.size", ">", maxBytes)
      .where((where) =>
        where.or(keptKinds.map((kind) => ofDocumentKind(where, kind))),
      )
      .execute();
  }

  public async outboxPage(
    { orgId, owner, ids }: SyncOutboxPageInput,
    limit: number,
  ): Promise<DocumentOutboxEntry[]> {
    const rows = await this.db
      .selectFrom("document_outbox")
      .innerJoin("document", "document.id", "document_outbox.document_id")
      .select([...DOCUMENT_FIELDS, "document_outbox.revision"])
      .where("document_outbox.org_id", "=", orgId)
      .where("document.owner", "=", owner)
      .$if(ids !== undefined, (query) =>
        query.where("document_outbox.document_id", "in", ids ?? []),
      )
      .orderBy("document.updated_at")
      .orderBy("document.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: argsOf(row),
      revision,
    }));
  }

  public async acknowledge(
    writer: DocumentWriter,
    sent: readonly DocumentSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("document_outbox")
      .where("org_id", "=", writer.orgId)
      .where("document_id", "in", this.documentsOf(writer))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("document_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(
    writer: DocumentWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("document_outbox")
      .where("org_id", "=", writer.orgId)
      .where("document_id", "in", ids)
      .where("document_id", "in", this.documentsOf(writer))
      .execute();
  }

  public async requeue(
    writer: DocumentWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .insertInto("document_outbox")
      .columns(["org_id", "document_id", "revision"])
      .expression(
        this.documentsOf(writer)
          .clearSelect()
          .select(["document.org_id", "document.id", sql.lit(1).as("revision")])
          .where("document.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "document_id"]).doNothing(),
      )
      .execute();
  }

  private documentsOf({ orgId, owner }: DocumentWriter) {
    return this.db
      .selectFrom("document")
      .select("document.id")
      .where("document.org_id", "=", orgId)
      .where("document.owner", "=", owner);
  }

  private ofKind(
    scope: DocumentUploadScope,
    { kind, watched }: DocumentKindFilter,
  ) {
    const settings = this.settings.of(scope.orgId);
    const kept = this.inScope(scope).where((where) => keptBy(where, settings));
    return kind === "displayed"
      ? kept.where("document.task_id", "in", watched)
      : kept.where((where) => ofDocumentKind(where, kind));
  }

  private inScope({ orgId, owner, since }: DocumentUploadScope) {
    return this.db
      .selectFrom("document")
      .where("document.org_id", "=", orgId)
      .where("document.owner", "=", owner)
      .$if(since === null, (query) =>
        query.where("document.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("document.updated_at", ">=", since ?? new Date(0)),
      );
  }
}
