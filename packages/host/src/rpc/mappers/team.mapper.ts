import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { WarmMemberTaskCommand } from "@repo/core/modules/team/commands/warm-member-task/warm-member-task.command";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import { MemberDocumentPathQuery } from "@repo/core/modules/team/queries/member-document-path/member-document-path.query";
import type { MemberDocumentPathResponseDto } from "@repo/core/modules/team/queries/member-document-path/member-document-path.response.dto";
import { PickUpRepoQuery } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.query";
import type { PickUpRepoResponseDto } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.response.dto";
import { ReadMemberDocumentBytesQuery } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.query";
import { ReadMemberDocumentQuery } from "@repo/core/modules/team/queries/read-member-document/read-member-document.query";
import type {
  CardActivity as CoreActivity,
  Card as CoreCard,
  MemberTaskRead,
} from "@repo/core/modules/team/team.service";
import type {
  ActivityFlow,
  Board,
  Card,
  MemberDocumentPath,
  MemberDocumentPathInput,
  MemberTaskInput,
  MemberTaskView,
  PickUpInput,
  PutDownInput,
  PickUpRepo,
  PickUpRepoInput,
  ReadMemberDocumentInput,
  TaskActivity,
  WarmedTask,
  WarmTaskInput,
} from "@repo/sdk";

export { toFileRead as toMemberDocumentRead } from "@repo/host/rpc/mappers/document.mapper";
export { toDocumentBytes as toMemberDocumentBytes } from "@repo/host/rpc/mappers/document.mapper";
export {
  toTask as toPickedUpTask,
  toTaskDone as toPutDown,
} from "@repo/host/rpc/mappers/task.mapper";

function toCard(card: CoreCard): Card {
  return {
    taskId: card.taskId,
    memberId: card.memberId,
    title: card.title,
    documents: {
      count: card.documents.count,
      awayBytes: card.documents.awayBytes,
      isLoading: card.documents.isLoading,
      keptUntil: card.documents.keptUntil?.toISOString() ?? null,
      isPinned: card.documents.isPinned,
    },
    changedAt: card.changedAt.toISOString(),
    activity: card.activity === null ? null : toTaskActivity(card.activity),
  };
}

function toActivityFlow(flow: NonNullable<CoreActivity["flow"]>): ActivityFlow {
  return {
    name: flow.name,
    personal: flow.personal,
    status: flow.status,
    step: flow.step,
    round: flow.round,
    index: flow.index,
    count: flow.count,
    paused: flow.paused,
  };
}

function toTaskActivity(activity: CoreActivity): TaskActivity {
  return {
    flow: activity.flow === null ? null : toActivityFlow(activity.flow),
    sessions: activity.sessions,
    working: activity.working,
    needsInput: activity.needsInput,
    failed: activity.failed,
    unread: activity.unread,
  };
}

export function toGetBoardQuery(): GetBoardQuery {
  return new GetBoardQuery();
}

export function toBoard({ members, cards, next }: GetBoardResponseDto): Board {
  return {
    members: members.map(({ id, name, you }) => ({ id, name, you })),
    cards: cards.map(toCard),
    next,
  };
}

export function toGetMemberTaskQuery({
  taskId,
}: MemberTaskInput): GetMemberTaskQuery {
  return new GetMemberTaskQuery({ taskId });
}

export function toReadMemberDocumentQuery({
  taskId,
  path,
}: ReadMemberDocumentInput): ReadMemberDocumentQuery {
  return new ReadMemberDocumentQuery({ taskId, path });
}

export function toReadMemberDocumentBytesQuery({
  taskId,
  path,
}: ReadMemberDocumentInput): ReadMemberDocumentBytesQuery {
  return new ReadMemberDocumentBytesQuery({ taskId, path });
}

export function toMemberDocumentPathQuery({
  taskId,
  path,
}: MemberDocumentPathInput): MemberDocumentPathQuery {
  return new MemberDocumentPathQuery({ taskId, path });
}

export function toMemberDocumentPath({
  path,
}: MemberDocumentPathResponseDto): MemberDocumentPath {
  return { path };
}

export function toPickUpRepoQuery({
  taskId,
}: PickUpRepoInput): PickUpRepoQuery {
  return new PickUpRepoQuery({ taskId });
}

export function toPickUpRepo({
  repo,
  settled,
}: PickUpRepoResponseDto): PickUpRepo {
  return {
    repo: repo === null ? null : { id: repo.id, name: repo.name },
    settled,
  };
}

export function toMemberTask(read: MemberTaskRead | null): MemberTaskView {
  if (read === null) return null;
  return {
    task: {
      taskId: read.task.taskId,
      title: read.task.title,
      repoName: read.task.repoName,
      repoRemote: read.task.repoRemote,
      branch: read.task.branch,
      createdAt: read.task.createdAt.toISOString(),
      archivedAt: read.task.archivedAt?.toISOString() ?? null,
    },
    member: { id: read.member.id, name: read.member.name },
    activity: read.activity === null ? null : toTaskActivity(read.activity),
    documents: read.documents.map((document) => ({
      id: document.id,
      path: document.path,
      kind: document.kind,
      size: document.size,
      updatedAt: document.updatedAt.toISOString(),
      openComments: document.openComments,
      title: document.title,
      excerpt: document.excerpt,
      keeping: {
        isAway: document.keeping.isAway,
        isLoading: document.keeping.isLoading,
        keptUntil: document.keeping.keptUntil?.toISOString() ?? null,
        isPinned: document.keeping.isPinned,
      },
    })),
    next: read.next,
  };
}

export function toPickUpMemberTaskCommand({
  taskId,
  repoId,
}: PickUpInput): PickUpMemberTaskCommand {
  return new PickUpMemberTaskCommand({ taskId, repoId });
}

export function toPutDownMemberTaskCommand({
  taskId,
}: PutDownInput): PutDownMemberTaskCommand {
  return new PutDownMemberTaskCommand({ taskId });
}

export function toWarmMemberTaskCommand({
  taskId,
}: WarmTaskInput): WarmMemberTaskCommand {
  return new WarmMemberTaskCommand({ taskId });
}

export function toWarmedTask({ downloaded, away }: WarmedTask): WarmedTask {
  return { downloaded, away };
}
