import { Inject, Injectable } from "@nestjs/common";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { documentKindOf } from "@repo/server-contract/document-path";

export interface DueMemberDocument {
  orgId: string;
  taskId: string;
  document: MemberDocumentFacts;
}

export interface DueMemberDocumentsQuery {
  maxSize: number;
}

@Injectable()
export class DueMemberDocumentsService {
  public constructor(@Inject(TEAM_DB) private readonly db: TeamDb) {}

  public async findDue({
    maxSize,
  }: DueMemberDocumentsQuery): Promise<DueMemberDocument[]> {
    const rows = await this.db
      .selectFrom("member_document")
      .innerJoin("member_task", (join) =>
        join
          .onRef("member_task.id", "=", "member_document.task_id")
          .onRef("member_task.org_id", "=", "member_document.org_id"),
      )
      .leftJoin("member_document_copy", (join) =>
        join
          .onRef("member_document_copy.task_id", "=", "member_document.task_id")
          .onRef("member_document_copy.path", "=", "member_document.path")
          .onRef(
            "member_document_copy.content_hash",
            "=",
            "member_document.content_hash",
          ),
      )
      .select([
        "member_document.id",
        "member_document.org_id",
        "member_document.task_id",
        "member_document.path",
        "member_document.content_hash",
        "member_document.size",
        "member_document.updated_at",
      ])
      .where("member_task.archived_at", "is", null)
      .where("member_document.size", "<=", maxSize)
      .where("member_document_copy.task_id", "is", null)
      .orderBy("member_document.updated_at", "desc")
      .orderBy("member_document.id")
      .execute();
    return rows.map((row) => ({
      orgId: row.org_id,
      taskId: row.task_id,
      document: {
        id: row.id,
        path: row.path,
        kind: documentKindOf(row.path) ?? "other-file",
        size: row.size,
        updatedAt: row.updated_at,
        openComments: 0,
        contentHash: row.content_hash,
        title: null,
        excerpt: null,
      },
    }));
  }
}
