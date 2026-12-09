import { Inject, Injectable } from "@nestjs/common";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import type {
  DocumentOutboxEntry,
  DocumentPageInput,
  DocumentSaveArgs,
  DocumentSent,
  DocumentUploadKind,
  DocumentUploadScope,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import type { DocumentTable } from "@repo/db/synced/tables/document.table";
import {
  SYNC_DOCUMENT_EXTENSIONS,
  type SyncDocumentKind,
} from "@repo/server-contract/document-path";
import type { Selectable } from "kysely";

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

function extensionPattern(kind: SyncDocumentKind): string {
  return `%${SYNC_DOCUMENT_EXTENSIONS[kind]}`;
}

@Injectable()
export class DocumentOutboxService {
  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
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

  public async waiting(orgId: string): Promise<number> {
    const row = await this.db
      .selectFrom("document_outbox")
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .where("org_id", "=", orgId)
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
    const rows = await this.ofKind(this.inScope(scope), { kind, watched })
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

  public async uploadCount(
    scope: DocumentUploadScope,
    filter: DocumentKindFilter | null = null,
  ): Promise<number> {
    if (filter?.kind === "displayed" && filter.watched.length === 0) {
      return 0;
    }
    const inScope = this.inScope(scope);
    const row = await (filter === null ? inScope : this.ofKind(inScope, filter))
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async outboxPage(
    orgId: string,
    limit: number,
  ): Promise<DocumentOutboxEntry[]> {
    const rows = await this.db
      .selectFrom("document_outbox")
      .innerJoin("document", "document.id", "document_outbox.document_id")
      .select([...DOCUMENT_FIELDS, "document_outbox.revision"])
      .where("document_outbox.org_id", "=", orgId)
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
    orgId: string,
    sent: readonly DocumentSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("document_outbox")
      .where("org_id", "=", orgId)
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

  public async drop(orgId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("document_outbox")
      .where("org_id", "=", orgId)
      .where("document_id", "in", ids)
      .execute();
  }

  private ofKind(
    query: ReturnType<DocumentOutboxService["inScope"]>,
    { kind, watched }: DocumentKindFilter,
  ) {
    return kind === "displayed"
      ? query.where("document.task_id", "in", watched)
      : query.where("document.path", "like", extensionPattern(kind));
  }

  private inScope({ orgId, since }: DocumentUploadScope) {
    return this.db
      .selectFrom("document")
      .where("document.org_id", "=", orgId)
      .$if(since === null, (query) =>
        query.where("document.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("document.updated_at", ">", since ?? new Date(0)),
      );
  }
}
