import { Inject, Injectable } from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import type {
  CopyAges,
  KeptDocument,
} from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";
import { openedAtOf } from "@repo/core/modules/team/mappers/member-document-copy.mapper";

export interface HeldMemberDocument extends KeptDocument, CopyAges {
  path: string;
  size: number;
  taskTitle: string;
  copiedAt: Date;
}

const READ_AT_ONCE = 200;

@Injectable()
export class HeldMemberDocumentsService {
  public constructor(@Inject(TEAM_DB) private readonly db: TeamDb) {}

  public async findHeld(): Promise<HeldMemberDocument[]> {
    const held: HeldMemberDocument[] = [];
    let page = await this.pageAfter(null);
    while (page.length > 0) {
      held.push(...page);
      await eventLoopTurn();
      page =
        page.length < READ_AT_ONCE
          ? []
          : await this.pageAfter(page.at(-1) ?? null);
    }
    return held;
  }

  private async pageAfter(
    last: Pick<HeldMemberDocument, "taskId" | "path"> | null,
  ): Promise<HeldMemberDocument[]> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .innerJoin("member_document", (join) =>
        join
          .onRef("member_document.task_id", "=", "member_document_copy.task_id")
          .onRef("member_document.org_id", "=", "member_document_copy.org_id")
          .onRef("member_document.path", "=", "member_document_copy.path"),
      )
      .innerJoin("member_task", (join) =>
        join
          .onRef("member_task.id", "=", "member_document_copy.task_id")
          .onRef("member_task.org_id", "=", "member_document_copy.org_id"),
      )
      .select([
        "member_document.id",
        "member_document_copy.org_id",
        "member_document_copy.task_id",
        "member_document_copy.path",
        "member_document_copy.copied_at",
        "member_document_copy.last_opened_at",
        "member_document_copy.size as copied_size",
        "member_document.size",
        "member_task.owner",
        "member_task.title",
        "member_task.repo_name",
        "member_task.repo_remote",
        "member_task.archived_at",
      ])
      .orderBy("member_document_copy.task_id")
      .orderBy("member_document_copy.path")
      .limit(READ_AT_ONCE)
      .$if(last !== null, (query) =>
        query.where((eb) =>
          eb(
            eb.refTuple(
              "member_document_copy.task_id",
              "member_document_copy.path",
            ),
            ">",
            eb.tuple(last?.taskId ?? "", last?.path ?? ""),
          ),
        ),
      )
      .execute();
    return rows.map((row) => ({
      orgId: row.org_id,
      taskId: row.task_id,
      documentId: row.id,
      owner: row.owner,
      repoName: row.repo_name,
      repoRemote: row.repo_remote,
      path: row.path,
      size: row.copied_size ?? row.size,
      taskTitle: row.title,
      lastOpenedAt: openedAtOf(row),
      copiedAt: row.copied_at,
      archivedAt: row.archived_at,
    }));
  }
}
