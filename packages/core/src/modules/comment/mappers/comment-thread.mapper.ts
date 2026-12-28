import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { writtenWithOf } from "@repo/core/libs/text/written-with";
import type {
  PulledCommentThreads,
  StrayComment,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_ANCHOR_UNITS,
  type CommentAnchorProps,
  CommentAnchorVO,
} from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import type { CommentThreadResponseDto } from "@repo/core/modules/comment/mappers/comment-thread.response.dto";
import type { CommentNaming } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import type { MemberCommentThreadTable } from "@repo/db/sqlite/tables/member-comment-thread.table";
import type { MemberCommentTable } from "@repo/db/sqlite/tables/member-comment.table";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import type { CommentTable } from "@repo/db/synced/tables/comment.table";
import type { Selectable } from "kysely";
import { z } from "zod";

const UNKNOWN_AUTHOR = "Unknown";

const ANCHOR_PROPS = z.object({
  unit: z.enum(COMMENT_ANCHOR_UNITS),
  exact: z.string().min(1),
  prefix: z.string().nullable(),
  suffix: z.string().nullable(),
}) satisfies z.ZodType<CommentAnchorProps>;

export const ANCHOR = versionedJson(ANCHOR_PROPS);

const instant = z.iso.datetime().transform((value) => new Date(value));

const REMOTE_ROW = {
  id: z.string().min(1),
  owner: z.string().min(1),
  visibility: z.string().min(1),
  createdAt: instant,
  updatedAt: instant,
  deletedAt: instant.nullable(),
};

const REMOTE_THREAD = z.object({
  ...REMOTE_ROW,
  taskId: z.string().min(1),
  path: z.string().min(1),
  anchor: ANCHOR_PROPS,
  resolvedAt: instant.nullable(),
  resolvedBy: z.string().min(1).nullable(),
});

const REMOTE_COMMENT = z.object({
  ...REMOTE_ROW,
  threadId: z.string().min(1),
  body: z.string(),
  editedAt: instant.nullable(),
  writtenWith: z.string().nullish().transform(writtenWithOf),
});

export interface RemoteComment {
  threadId: string;
  comment: CommentEntity;
}

export interface RemoteCommentRow {
  orgId: string;
  row: Readonly<Record<string, unknown>>;
}

export interface StoredCommentThread {
  thread: Selectable<CommentThreadTable>;
  comments: readonly Selectable<CommentTable>[];
}

export interface PulledInput extends Omit<PulledCommentThreads, "threads"> {
  stored: readonly StoredCommentThread[];
  waiting: ReadonlySet<string>;
  kept: readonly Pick<Selectable<CommentTable>, "id" | "org_id">[];
}

export interface PulledRows {
  freeThreads: Selectable<CommentThreadTable>[];
  freeComments: Selectable<CommentTable>[];
  theirThreads: Selectable<MemberCommentThreadTable>[];
  theirComments: Selectable<MemberCommentTable>[];
  gone: string[];
}

export class CommentThreadMapper implements PersistenceMapper<
  CommentThreadAggregate,
  StoredCommentThread
> {
  public toDomain(stored: StoredCommentThread): CommentThreadAggregate {
    const { thread, comments } = stored;
    return new CommentThreadAggregate({
      id: thread.id,
      props: {
        orgId: thread.org_id,
        owner: thread.owner,
        visibility: thread.visibility,
        taskId: thread.task_id,
        path: thread.path,
        anchor: new CommentAnchorVO(ANCHOR.parse(thread.anchor_json)),
        resolvedAt: thread.resolved_at,
        resolvedBy: thread.resolved_by,
        deletedAt: thread.deleted_at,
        comments: comments.map(
          (comment) =>
            new CommentEntity({
              id: comment.id,
              props: {
                orgId: comment.org_id,
                owner: comment.owner,
                visibility: comment.visibility,
                body: comment.body,
                writtenWith: comment.written_with,
                editedAt: comment.edited_at,
                deletedAt: comment.deleted_at,
              },
              createdAt: comment.created_at,
              updatedAt: comment.updated_at,
            }),
        ),
      },
      createdAt: thread.created_at,
      updatedAt: thread.updated_at,
    });
  }

  public toPersistence(thread: CommentThreadAggregate): StoredCommentThread {
    return {
      thread: {
        id: thread.id,
        org_id: thread.orgId,
        owner: thread.owner,
        visibility: thread.storedVisibility,
        created_at: thread.createdAt,
        updated_at: thread.updatedAt,
        deleted_at: thread.deletedAt,
        task_id: thread.taskId,
        path: thread.path,
        anchor_json: ANCHOR.stringify({
          unit: thread.anchor.unit,
          exact: thread.anchor.exact,
          prefix: thread.anchor.prefix,
          suffix: thread.anchor.suffix,
        }),
        resolved_at: thread.resolvedAt,
        resolved_by: thread.resolvedBy,
      },
      comments: thread.comments.map((comment) =>
        this.commentRow({ threadId: thread.id, comment }),
      ),
    };
  }

  public withComments(
    thread: CommentThreadAggregate,
    comments: readonly CommentEntity[],
  ): CommentThreadAggregate {
    return new CommentThreadAggregate({
      id: thread.id,
      props: {
        orgId: thread.orgId,
        owner: thread.owner,
        visibility: thread.storedVisibility,
        taskId: thread.taskId,
        path: thread.path,
        anchor: thread.anchor,
        resolvedAt: thread.resolvedAt,
        resolvedBy: thread.resolvedBy,
        deletedAt: thread.deletedAt,
        comments: [...comments],
      },
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
    });
  }

  public threadFromRemote({
    orgId,
    row,
  }: RemoteCommentRow): CommentThreadAggregate | null {
    const parsed = REMOTE_THREAD.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { id, createdAt, updatedAt, anchor, ...props } = parsed.data;
    return new CommentThreadAggregate({
      id,
      props: {
        ...props,
        orgId,
        anchor: new CommentAnchorVO(anchor),
        comments: [],
      },
      createdAt,
      updatedAt,
    });
  }

  public commentFromRemote({
    orgId,
    row,
  }: RemoteCommentRow): RemoteComment | null {
    const parsed = REMOTE_COMMENT.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { id, createdAt, updatedAt, threadId, ...props } = parsed.data;
    return {
      threadId,
      comment: new CommentEntity({
        id,
        props: { ...props, orgId },
        createdAt,
        updatedAt,
      }),
    };
  }

  public toResponse(
    thread: CommentThreadAggregate,
    { author, memberNames }: CommentNaming,
  ): CommentThreadResponseDto {
    return {
      id: thread.id,
      taskId: thread.taskId,
      path: thread.path,
      anchor: {
        unit: thread.anchor.unit,
        exact: thread.anchor.exact,
        prefix: thread.anchor.prefix,
        suffix: thread.anchor.suffix,
      },
      createdAt: thread.createdAt,
      resolvedAt: thread.resolvedAt,
      comments: thread.shownComments.map((comment) => ({
        id: comment.id,
        author: {
          id: comment.owner,
          name:
            comment.owner === author.id
              ? author.name
              : (memberNames.get(comment.owner) ?? UNKNOWN_AUTHOR),
        },
        body: comment.body,
        writtenWith: comment.writtenWith,
        createdAt: comment.createdAt,
        editedAt: comment.editedAt,
        deleted: comment.deleted,
      })),
    };
  }

  public fromMemberThread(
    row: Selectable<MemberCommentThreadTable>,
  ): Selectable<CommentThreadTable> {
    return { ...row, visibility: "organization", deleted_at: null };
  }

  public fromMemberComment(
    row: Selectable<MemberCommentTable>,
  ): Selectable<CommentTable> {
    return { ...row, visibility: "organization" };
  }

  public splitPulled({
    stored,
    owner,
    waiting,
    strays,
    away,
    threadsOnMyTasks,
    kept,
  }: PulledInput): PulledRows {
    const threads = stored.map(({ thread }) => thread);
    const comments = stored.flatMap((one) => one.comments);
    const keptIn = new Map(kept.map(({ id, org_id }) => [id, org_id]));
    const theirs = threads.filter(
      (row) => row.owner !== owner && !keptIn.has(row.id),
    );
    const writable = (
      row: Pick<Selectable<CommentThreadTable>, "id" | "org_id" | "owner">,
      threadId: string,
    ): boolean =>
      row.owner === owner &&
      !waiting.has(row.id) &&
      (!threadsOnMyTasks.has(threadId) ||
        (keptIn.get(row.id) ?? row.org_id) === row.org_id);
    return {
      freeThreads: threads.filter((row) => writable(row, row.id)),
      freeComments: comments.filter((row) => writable(row, row.thread_id)),
      theirThreads: theirs
        .filter((row) => row.deleted_at === null && !waiting.has(row.id))
        .map((row) => this.toMemberThread(row)),
      theirComments: [
        ...comments
          .filter((row) => row.owner !== owner)
          .map((row) => this.toMemberComment(row)),
        ...strays.map((stray) => this.strayRow(stray)),
      ],
      gone: [
        "",
        ...theirs.filter((row) => row.deleted_at !== null).map(({ id }) => id),
        ...away,
      ],
    };
  }

  private toMemberThread(
    row: Selectable<CommentThreadTable>,
  ): Selectable<MemberCommentThreadTable> {
    return {
      id: row.id,
      org_id: row.org_id,
      owner: row.owner,
      task_id: row.task_id,
      path: row.path,
      anchor_json: row.anchor_json,
      resolved_at: row.resolved_at,
      resolved_by: row.resolved_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public toStray({ threadId, comment }: RemoteComment): StrayComment {
    return {
      id: comment.id,
      orgId: comment.orgId,
      owner: comment.owner,
      threadId,
      body: comment.body,
      writtenWith: comment.writtenWith,
      editedAt: comment.editedAt,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
      deletedAt: comment.deletedAt,
    };
  }

  private strayRow(stray: StrayComment): Selectable<MemberCommentTable> {
    return {
      id: stray.id,
      org_id: stray.orgId,
      owner: stray.owner,
      thread_id: stray.threadId,
      body: stray.body,
      written_with: stray.writtenWith,
      edited_at: stray.editedAt,
      created_at: stray.createdAt,
      updated_at: stray.updatedAt,
      deleted_at: stray.deletedAt,
    };
  }

  private toMemberComment(
    row: Selectable<CommentTable>,
  ): Selectable<MemberCommentTable> {
    return {
      id: row.id,
      org_id: row.org_id,
      owner: row.owner,
      thread_id: row.thread_id,
      body: row.body,
      written_with: row.written_with,
      edited_at: row.edited_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
    };
  }

  private commentRow({
    threadId,
    comment,
  }: RemoteComment): Selectable<CommentTable> {
    return {
      id: comment.id,
      org_id: comment.orgId,
      owner: comment.owner,
      visibility: comment.storedVisibility,
      created_at: comment.createdAt,
      updated_at: comment.updatedAt,
      deleted_at: comment.deletedAt,
      thread_id: threadId,
      body: comment.body,
      written_with: comment.writtenWith,
      edited_at: comment.editedAt,
    };
  }
}
