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
    const { task, member, activity, documents, next } = read;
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
      activity,
      documents: documents.map((document) => ({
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
      next,
    };
  }

  private card(card: Card): CardView {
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
      activity: card.activity,
    };
  }
}
