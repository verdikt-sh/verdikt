import { StartMemberSessionCommand } from "@repo/core/modules/team/commands/start-member-session/start-member-session.command";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import { ListSharedFoldersQuery } from "@repo/core/modules/team/queries/list-shared-folders/list-shared-folders.query";
import type { ListSharedFoldersResponseDto } from "@repo/core/modules/team/queries/list-shared-folders/list-shared-folders.response.dto";
import { MemberDocumentPathQuery } from "@repo/core/modules/team/queries/member-document-path/member-document-path.query";
import type { MemberDocumentPathResponseDto } from "@repo/core/modules/team/queries/member-document-path/member-document-path.response.dto";
import { ReadMemberDocumentQuery } from "@repo/core/modules/team/queries/read-member-document/read-member-document.query";
import type {
  Card as CoreCard,
  MemberTaskRead,
} from "@repo/core/modules/team/team.service";
import { toCreateTaskCommand } from "@repo/host/rpc/mappers/task.mapper";
import type {
  Board,
  Card,
  MemberDocumentPath,
  MemberDocumentPathInput,
  MemberTaskInput,
  MemberTaskView,
  ReadMemberDocumentInput,
  SharedFolders,
  StartMemberSessionInput,
} from "@repo/sdk";

export { toFileRead as toMemberDocumentRead } from "@repo/host/rpc/mappers/document.mapper";
export { toTask as toStartedTask } from "@repo/host/rpc/mappers/task.mapper";

function toCard(card: CoreCard): Card {
  return {
    taskId: card.taskId,
    memberId: card.memberId,
    title: card.title,
    documents: card.documents,
    openComments: card.openComments,
    changedAt: card.changedAt.toISOString(),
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
    documents: read.documents.map((document) => ({
      id: document.id,
      path: document.path,
      size: document.size,
      updatedAt: document.updatedAt.toISOString(),
      openComments: document.openComments,
      title: document.title,
      excerpt: document.excerpt,
    })),
    next: read.next,
  };
}

export function toStartMemberSessionCommand(
  input: StartMemberSessionInput,
): StartMemberSessionCommand {
  return new StartMemberSessionCommand({
    task: toCreateTaskCommand(input).props,
    memberTaskId: input.memberTaskId,
  });
}

export function toListSharedFoldersQuery(): ListSharedFoldersQuery {
  return new ListSharedFoldersQuery();
}

export function toSharedFolders({
  folders,
}: ListSharedFoldersResponseDto): SharedFolders {
  return {
    folders: folders.map(({ taskId, memberTaskId, memberName }) => ({
      taskId,
      memberTaskId,
      memberName,
    })),
  };
}
