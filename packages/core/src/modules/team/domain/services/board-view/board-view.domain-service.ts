import { Injectable } from "@nestjs/common";
import type {
  BoardChange,
  BoardChangeView,
  Card,
  CardView,
  MemberTaskRead,
  MemberTaskView,
} from "@repo/core/modules/team/domain/board/board.types";

@Injectable()
export class BoardViewDomainService {
  public change({
    members,
    cards,
    removed,
    next,
  }: BoardChange): BoardChangeView {
    return {
      members:
        members === null
          ? null
          : members.map(({ id, name, you }) => ({ id, name, you })),
      cards: cards.map((card) => this.card(card)),
      removed: [...removed],
      next,
    };
  }

  public task(read: MemberTaskRead | null): MemberTaskView | null {
    if (read === null) {
      return null;
    }
    const { task, member, documents, next } = read;
    return {
      task: {
        taskId: task.taskId,
        title: task.title,
        repoName: task.repoName,
        repoRemote: task.repoRemote,
        branch: task.branch,
        createdAt: task.createdAt.toISOString(),
        archivedAt: task.archivedAt?.toISOString() ?? null,
      },
      member: { id: member.id, name: member.name },
      documents: documents.map((document) => ({
        id: document.id,
        path: document.path,
        kind: document.kind,
        size: document.size,
        updatedAt: document.updatedAt.toISOString(),
        openComments: document.openComments,
        title: document.title,
        excerpt: document.excerpt,
      })),
      next,
    };
  }

  private card(card: Card): CardView {
    return {
      taskId: card.taskId,
      memberId: card.memberId,
      title: card.title,
      documents: card.documents,
      openComments: card.openComments,
      changedAt: card.changedAt.toISOString(),
      activity: card.activity,
    };
  }
}
