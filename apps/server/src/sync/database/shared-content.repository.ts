import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, type SqlBool, sql } from "kysely";

import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

export interface SharedTask {
  id: string;
  title: string;
  repoName: string;
}

export interface SharedTasks {
  organizationId: string;
  ids: readonly string[];
}

export interface SharedRepoNames {
  organizationId: string;
  memberId: string | null;
}

export interface CommentFilters {
  organizationId: string;
  since: Date;
  until: Date | null;
  repoName: string | null;
  memberId: string | null;
}

interface MemberOnDocument {
  memberId: string;
  task: SharedTask;
  path: string;
  lastAt: Date;
}

export interface StartedThreads extends MemberOnDocument {
  threads: number;
  open: number;
}

export interface WrittenComments extends MemberOnDocument {
  comments: number;
}

function shared(organizationId: string): RawBuilder<SqlBool> {
  return sql<SqlBool>`org_id = ${organizationId} and visibility = 'organization' and deleted_at is null`;
}

@Injectable()
export class SharedContentRepository {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async tasks({
    organizationId,
    ids,
  }: SharedTasks): Promise<SharedTask[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("task")
      .select(["id", "title", "repo_name"])
      .where(shared(organizationId))
      .where("id", "in", ids)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      repoName: row.repo_name,
    }));
  }

  public async repoNames({
    organizationId,
    memberId,
  }: SharedRepoNames): Promise<string[]> {
    const rows = await this.db
      .selectFrom("task")
      .select("repo_name")
      .distinct()
      .where(shared(organizationId))
      .$if(memberId !== null, (query) => query.where("owner", "=", memberId))
      .execute();
    return rows.map((row) => row.repo_name);
  }

  public async threads(filters: CommentFilters): Promise<StartedThreads[]> {
    const rows = await this.threadsOf(filters.organizationId)
      .select((eb) => [
        "thread.owner",
        "task.id as task_id",
        "task.title",
        "task.repo_name",
        "thread.path",
        eb.fn.countAll<string>().as("threads"),
        eb.fn
          .countAll<string>()
          .filterWhere("thread.resolved_at", "is", null)
          .as("open"),
        eb.fn.max("thread.created_at").as("last_at"),
      ])
      .where("thread.created_at", ">=", filters.since)
      .$if(filters.until !== null, (query) =>
        query.where("thread.created_at", "<", filters.until),
      )
      .$if(filters.memberId !== null, (query) =>
        query.where("thread.owner", "=", filters.memberId),
      )
      .$if(filters.repoName !== null, (query) =>
        query.where("task.repo_name", "=", filters.repoName),
      )
      .groupBy([
        "thread.owner",
        "task.id",
        "task.title",
        "task.repo_name",
        "thread.path",
      ])
      .execute();
    return rows.map((row) => ({
      memberId: row.owner,
      task: { id: row.task_id, title: row.title, repoName: row.repo_name },
      path: row.path,
      threads: Number(row.threads),
      open: Number(row.open),
      lastAt: row.last_at,
    }));
  }

  public async comments(filters: CommentFilters): Promise<WrittenComments[]> {
    const rows = await this.threadsOf(filters.organizationId)
      .innerJoin(
        (eb) =>
          eb
            .selectFrom("comment")
            .select(["thread_id", "owner", "created_at"])
            .where(shared(filters.organizationId))
            .as("comment"),
        (join) => join.onRef("comment.thread_id", "=", "thread.id"),
      )
      .select((eb) => [
        "comment.owner",
        "task.id as task_id",
        "task.title",
        "task.repo_name",
        "thread.path",
        eb.fn.countAll<string>().as("comments"),
        eb.fn.max("comment.created_at").as("last_at"),
      ])
      .where("comment.created_at", ">=", filters.since)
      .$if(filters.until !== null, (query) =>
        query.where("comment.created_at", "<", filters.until),
      )
      .$if(filters.memberId !== null, (query) =>
        query.where("comment.owner", "=", filters.memberId),
      )
      .$if(filters.repoName !== null, (query) =>
        query.where("task.repo_name", "=", filters.repoName),
      )
      .groupBy([
        "comment.owner",
        "task.id",
        "task.title",
        "task.repo_name",
        "thread.path",
      ])
      .execute();
    return rows.map((row) => ({
      memberId: row.owner,
      task: { id: row.task_id, title: row.title, repoName: row.repo_name },
      path: row.path,
      comments: Number(row.comments),
      lastAt: row.last_at,
    }));
  }

  private threadsOf(organizationId: string) {
    return this.db
      .selectFrom((eb) =>
        eb
          .selectFrom("comment_thread")
          .select([
            "id",
            "owner",
            "task_id",
            "path",
            "resolved_at",
            "created_at",
          ])
          .where(shared(organizationId))
          .as("thread"),
      )
      .innerJoin(
        (eb) =>
          eb
            .selectFrom("task")
            .select(["id", "title", "repo_name"])
            .where(shared(organizationId))
            .as("task"),
        (join) => join.onRef("task.id", "=", "thread.task_id"),
      );
  }
}
