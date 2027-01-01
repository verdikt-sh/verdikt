import { Inject, Injectable } from "@nestjs/common";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { sql } from "kysely";

export interface MemberTaskRows {
  orgId: string;
  taskId: string;
  title: string | null;
  owner: string | null;
  repoName: string | null;
  archivedAt: Date | null;
  bytes: number;
  rows: number;
}

const TASK_FRAME_BYTES = 450;

const DOCUMENT_FRAME_BYTES = 300;

@Injectable()
export class MemberRowsSizeService {
  public constructor(
    @Inject(TEAM_DB) private readonly db: TeamDb,
    private readonly comments: CommentService,
  ) {}

  public async byTask(): Promise<MemberTaskRows[]> {
    const [tasks, documents, comments] = await Promise.all([
      this.db
        .selectFrom("member_task")
        .select([
          "id",
          "org_id",
          "owner",
          "title",
          "repo_name",
          "archived_at",
          sql<number>`octet_length(title)`.as("bytes"),
        ])
        .execute(),
      this.db
        .selectFrom("member_document")
        .select([
          "task_id",
          sql<number>`sum(octet_length(path))`.as("bytes"),
          sql<number>`count(*)`.as("kept"),
        ])
        .groupBy("task_id")
        .execute(),
      this.comments.memberSizes(),
    ]);
    const byTask = new Map(
      tasks.map((task): [string, MemberTaskRows] => [
        task.id,
        {
          orgId: task.org_id,
          taskId: task.id,
          title: task.title,
          owner: task.owner,
          repoName: task.repo_name,
          archivedAt: task.archived_at,
          bytes: task.bytes + TASK_FRAME_BYTES,
          rows: 1,
        },
      ]),
    );
    for (const { task_id, bytes, kept } of documents) {
      const task = byTask.get(task_id);
      if (task !== undefined) {
        task.bytes += bytes + kept * DOCUMENT_FRAME_BYTES;
        task.rows += kept;
      }
    }
    for (const { orgId, taskId, bytes, rows } of comments) {
      const task = byTask.get(taskId) ?? {
        orgId,
        taskId,
        title: null,
        owner: null,
        repoName: null,
        archivedAt: null,
        bytes: 0,
        rows: 0,
      };
      byTask.set(taskId, {
        ...task,
        bytes: task.bytes + bytes,
        rows: task.rows + rows,
      });
    }
    return [...byTask.values()];
  }
}
