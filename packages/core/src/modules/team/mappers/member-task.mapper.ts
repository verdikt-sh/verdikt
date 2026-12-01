import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { MemberDocumentEntity } from "@repo/core/modules/team/domain/member-task/member-document/member-document.entity";
import {
  MemberTaskAggregate,
  type MemberTaskState,
} from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import type { StrayMemberDocument } from "@repo/core/modules/team/domain/member-task/member-task.types";
import type { MemberDocumentTable } from "@repo/db/sqlite/tables/member-document.table";
import type { MemberTaskTable } from "@repo/db/sqlite/tables/member-task.table";
import type { Selectable } from "kysely";
import { z } from "zod";

const instant = z.iso.datetime().transform((value) => new Date(value));

function stateOf(state: unknown): MemberTaskState {
  return state === "off" ? "off" : "on";
}

const REMOTE_ROW = {
  id: z.string().min(1),
  owner: z.string().min(1),
  createdAt: instant,
  updatedAt: instant,
  deletedAt: instant.nullable(),
};

const REMOTE_MEMBER_TASK = z.object({
  ...REMOTE_ROW,
  title: z.string().min(1),
  repoName: z.string().min(1),
  repoRemote: z
    .string()
    .min(1)
    .nullish()
    .transform((remote) => remote ?? null),
  branch: z.string().min(1).nullable(),
  state: z.unknown().optional().transform(stateOf),
  archivedAt: instant.nullable(),
});

const REMOTE_MEMBER_DOCUMENT = z.object({
  ...REMOTE_ROW,
  taskId: z.string().min(1),
  path: z.string().min(1),
  contentHash: z.string().min(1),
  size: z.number().int().min(0),
});

export interface RemoteMemberRow {
  orgId: string;
  row: Readonly<Record<string, unknown>>;
}

export interface RemoteMemberTask {
  task: MemberTaskAggregate;
  deleted: boolean;
}

export interface RemoteMemberDocument {
  document: MemberDocumentEntity;
  deleted: boolean;
}

export interface StoredMemberTask {
  task: Selectable<MemberTaskTable>;
  documents: readonly Selectable<MemberDocumentTable>[];
}

export class MemberTaskMapper implements PersistenceMapper<
  MemberTaskAggregate,
  StoredMemberTask
> {
  public toDomain({ task, documents }: StoredMemberTask): MemberTaskAggregate {
    return new MemberTaskAggregate({
      id: task.id,
      props: {
        orgId: task.org_id,
        owner: task.owner,
        title: task.title,
        repoName: task.repo_name,
        repoRemote: task.repo_remote,
        branch: task.branch,
        state: stateOf(task.state),
        archivedAt: task.archived_at,
        documents: documents.map(
          (document) =>
            new MemberDocumentEntity({
              id: document.id,
              props: {
                orgId: document.org_id,
                owner: document.owner,
                taskId: document.task_id,
                path: document.path,
                contentHash: document.content_hash,
                size: document.size,
              },
              createdAt: document.created_at,
              updatedAt: document.updated_at,
            }),
        ),
      },
      createdAt: task.created_at,
      updatedAt: task.updated_at,
    });
  }

  public toPersistence(task: MemberTaskAggregate): StoredMemberTask {
    return {
      task: {
        id: task.id,
        org_id: task.orgId,
        owner: task.owner,
        title: task.title,
        repo_name: task.repoName,
        repo_remote: task.repoRemote,
        branch: task.branch,
        state: task.state,
        archived_at: task.archivedAt,
        created_at: task.createdAt,
        updated_at: task.updatedAt,
      },
      documents: task.receivedDocuments.map((document) =>
        this.documentToPersistence(document),
      ),
    };
  }

  public toStray(document: MemberDocumentEntity): StrayMemberDocument {
    return {
      id: document.id,
      orgId: document.orgId,
      owner: document.owner,
      taskId: document.taskId,
      path: document.path,
      contentHash: document.contentHash,
      size: document.size,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  public documentToPersistence(
    document: StrayMemberDocument,
  ): Selectable<MemberDocumentTable> {
    return {
      id: document.id,
      org_id: document.orgId,
      owner: document.owner,
      task_id: document.taskId,
      path: document.path,
      content_hash: document.contentHash,
      size: document.size,
      created_at: document.createdAt,
      updated_at: document.updatedAt,
    };
  }

  public taskFromRemote({
    orgId,
    row,
  }: RemoteMemberRow): RemoteMemberTask | null {
    const parsed = REMOTE_MEMBER_TASK.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { id, createdAt, updatedAt, deletedAt, ...props } = parsed.data;
    return {
      task: new MemberTaskAggregate({
        id,
        props: { ...props, orgId, documents: [] },
        createdAt,
        updatedAt,
      }),
      deleted: deletedAt !== null,
    };
  }

  public documentFromRemote({
    orgId,
    row,
  }: RemoteMemberRow): RemoteMemberDocument | null {
    const parsed = REMOTE_MEMBER_DOCUMENT.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { id, createdAt, updatedAt, deletedAt, ...props } = parsed.data;
    return {
      document: new MemberDocumentEntity({
        id,
        props: { ...props, orgId },
        createdAt,
        updatedAt,
      }),
      deleted: deletedAt !== null,
    };
  }
}
