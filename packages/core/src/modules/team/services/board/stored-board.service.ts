import { Inject, Injectable } from "@nestjs/common";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import type {
  BoardMember,
  BoardViewer,
  Card,
  MemberDocumentCopyState,
  MemberTaskDetail,
} from "@repo/core/modules/team/domain/board/board.types";
import { CardDomainService } from "@repo/core/modules/team/domain/services/card/card.domain-service";
import type {
  BoardCardsQuery,
  BoardPort,
  BoardTaskQuery,
} from "@repo/core/modules/team/services/board/board.port";
import { MemberDocumentStatesService } from "@repo/core/modules/team/services/member-document-states/member-document-states.service";
import { documentKindOf } from "@repo/server-contract/document-path";

const YOU = "You";

const NOT_HERE: MemberDocumentCopyState = {
  isAway: true,
  isLoading: false,
  keptUntil: null,
  isPinned: false,
};

@Injectable()
export class StoredBoardService implements BoardPort {
  public constructor(
    @Inject(TEAM_DB) private readonly db: TeamDb,
    @Inject(MEMBER_TASK_REPOSITORY)
    private readonly memberTasks: MemberTaskRepositoryPort,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly documents: ShareableDocumentService,
    private readonly comments: CommentService,
    private readonly activities: TaskActivityService,
    private readonly cardRule: CardDomainService,
    private readonly states: MemberDocumentStatesService,
  ) {}

  public async members(viewer: BoardViewer): Promise<BoardMember[]> {
    const listed = await this.server.members(viewer.orgId);
    const me = listed.find(({ id }) => id === viewer.memberId) ?? null;
    return [
      { id: viewer.memberId, name: me?.name ?? YOU, you: true },
      ...listed
        .filter(({ id }) => id !== viewer.memberId)
        .map(({ id, name }) => ({ id, name, you: false })),
    ];
  }

  public async cards({ viewer, taskIds }: BoardCardsQuery): Promise<Card[]> {
    if (taskIds?.length === 0) {
      return [];
    }
    const [mine, theirs] = await Promise.all([
      this.myCards({ viewer, taskIds }),
      this.theirCards({ viewer, taskIds }),
    ]);
    return [...mine, ...theirs];
  }

  public async task({
    viewer,
    taskId,
  }: BoardTaskQuery): Promise<MemberTaskDetail | null> {
    const [task] = await this.memberTasks.findByIds(viewer.orgId, [taskId]);
    if (task === undefined) {
      return null;
    }
    const [names, counts, activities, copyStates] = await Promise.all([
      this.server.memberNames(viewer.orgId),
      this.comments.openThreadCounts([taskId]),
      this.activities.ofMemberTasks(viewer.orgId, [taskId]),
      this.states.copyStates({
        orgId: viewer.orgId,
        taskIds: [taskId],
        tasks: [
          {
            orgId: task.orgId,
            taskId: task.id,
            owner: task.owner,
            repoName: task.repoName,
            repoRemote: task.repoRemote,
            archivedAt: task.archivedAt,
          },
        ],
        documents: task.documents.map(({ id, path, contentHash, size }) => ({
          id,
          taskId: task.id,
          path,
          contentHash,
          size,
        })),
      }),
    ]);
    const name = names.get(task.owner) ?? null;
    if (name === null) {
      return null;
    }
    return {
      task: {
        taskId: task.id,
        title: task.title,
        repoName: task.repoName,
        repoRemote: task.repoRemote,
        branch: task.branch,
        state: task.state,
        createdAt: task.createdAt,
        archivedAt: task.archivedAt,
      },
      member: { id: task.owner, name },
      activity: activities.get(taskId) ?? null,
      documents: task.documents
        .map((document) => ({
          id: document.id,
          path: document.path,
          kind: documentKindOf(document.path) ?? "other-file",
          size: document.size,
          updatedAt: document.updatedAt,
          openComments: counts.get(taskId)?.get(document.path) ?? 0,
          contentHash: document.contentHash,
          title: null,
          excerpt: null,
          keeping: copyStates.get(document.id) ?? NOT_HERE,
        }))
        .toSorted((left, right) => left.path.localeCompare(right.path)),
    };
  }

  private async myCards({ viewer, taskIds }: BoardCardsQuery): Promise<Card[]> {
    const asked = taskIds === null ? null : new Set(taskIds);
    const tasks = (await this.tasks.summaries()).filter(
      ({ taskId, orgId, archived }) =>
        orgId === viewer.orgId &&
        !archived &&
        (asked === null || asked.has(taskId)),
    );
    const ids = tasks.map(({ taskId }) => taskId);
    const [updatedAts, activities] = await Promise.all([
      this.documents.updatedAts(ids),
      this.activities.ofTasks(ids),
    ]);
    return tasks.map((task) =>
      this.cardRule.card({
        taskId: task.taskId,
        memberId: viewer.memberId,
        title: task.title,
        createdAt: task.createdAt,
        documentsUpdatedAt: updatedAts.get(task.taskId) ?? [],
        documents: null,
        activity: activities.get(task.taskId) ?? null,
      }),
    );
  }

  private async theirCards({
    viewer,
    taskIds,
  }: BoardCardsQuery): Promise<Card[]> {
    const listed = (await this.server.members(viewer.orgId))
      .map(({ id }) => id)
      .filter((id) => id !== viewer.memberId);
    if (listed.length === 0) {
      return [];
    }
    const tasks = await this.db
      .selectFrom("member_task")
      .select([
        "id",
        "owner",
        "title",
        "repo_name",
        "repo_remote",
        "created_at",
      ])
      .where("org_id", "=", viewer.orgId)
      .where("archived_at", "is", null)
      .where("owner", "in", listed)
      .$if(taskIds !== null, (query) => query.where("id", "in", taskIds ?? []))
      .orderBy("id")
      .execute();
    if (tasks.length === 0) {
      return [];
    }
    const documents = await this.db
      .selectFrom("member_document")
      .select(["id", "task_id", "path", "content_hash", "size", "updated_at"])
      .where("org_id", "=", viewer.orgId)
      .$if(taskIds !== null, (query) =>
        query.where("task_id", "in", taskIds ?? []),
      )
      .execute();
    const updatedAts = new Map<string, Date[]>();
    for (const document of documents) {
      const dates = updatedAts.get(document.task_id) ?? [];
      dates.push(document.updated_at);
      updatedAts.set(document.task_id, dates);
    }
    const [activities, shown] = await Promise.all([
      this.activities.ofMemberTasks(viewer.orgId, taskIds),
      this.states.onCards({
        orgId: viewer.orgId,
        taskIds,
        tasks: tasks.map((task) => ({
          orgId: viewer.orgId,
          taskId: task.id,
          owner: task.owner,
          repoName: task.repo_name,
          repoRemote: task.repo_remote,
          archivedAt: null,
        })),
        documents: documents.map((document) => ({
          id: document.id,
          taskId: document.task_id,
          path: document.path,
          contentHash: document.content_hash,
          size: document.size,
        })),
      }),
    ]);
    return tasks.map((task) =>
      this.cardRule.card({
        taskId: task.id,
        memberId: task.owner,
        title: task.title,
        createdAt: task.created_at,
        documentsUpdatedAt: updatedAts.get(task.id) ?? [],
        documents: shown.get(task.id) ?? null,
        activity: activities.get(task.id) ?? null,
      }),
    );
  }
}
