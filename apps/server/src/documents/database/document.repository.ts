import { Inject, Injectable } from "@nestjs/common";
import type { Expression, ExpressionBuilder, SqlBool } from "kysely";

import type {
  MemberInOrganization,
  VisibleDocument,
  DocumentRepositoryPort,
} from "~/documents/database/document.repository.port";
import {
  DOCUMENTS_DB,
  type DocumentsDb,
  type DocumentsTables,
} from "~/documents/database/document.tables";

function visibleTo(
  eb: ExpressionBuilder<DocumentsTables, "document">,
  member: MemberInOrganization,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", member.organizationId),
    eb("deleted_at", "is", null),
    eb.or([
      eb("owner", "=", member.memberId),
      eb("visibility", "=", "organization"),
    ]),
  ]);
}

const COLUMNS = ["id", "path", "content_hash", "size", "updated_at"] as const;

function toVisible(row: {
  id: string;
  path: string;
  content_hash: string;
  size: number;
  updated_at: Date;
}): VisibleDocument {
  return {
    id: row.id,
    path: row.path,
    contentHash: row.content_hash,
    size: row.size,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class DocumentRepository implements DocumentRepositoryPort {
  public constructor(@Inject(DOCUMENTS_DB) private readonly db: DocumentsDb) {}

  public async ofTask(
    member: MemberInOrganization & { taskId: string },
  ): Promise<VisibleDocument[]> {
    const rows = await this.db
      .selectFrom("document")
      .select(COLUMNS)
      .where((eb) => visibleTo(eb, member))
      .where("task_id", "=", member.taskId)
      .orderBy("path")
      .orderBy("id")
      .execute();
    return rows.map(toVisible);
  }

  public async visible(
    member: MemberInOrganization & { id: string },
  ): Promise<VisibleDocument | null> {
    const row = await this.db
      .selectFrom("document")
      .select(COLUMNS)
      .where((eb) => visibleTo(eb, member))
      .where("id", "=", member.id)
      .executeTakeFirst();
    return row === undefined ? null : toVisible(row);
  }
}
