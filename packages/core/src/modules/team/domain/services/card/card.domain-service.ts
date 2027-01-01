import { Injectable } from "@nestjs/common";
import type {
  Card,
  CardActivity,
  CardDocuments,
} from "@repo/core/modules/team/domain/board/board.types";

export interface CardSource {
  taskId: string;
  memberId: string;
  title: string;
  createdAt: Date;
  documentsUpdatedAt: readonly Date[];
  documents: CardDocuments | null;
  activity: CardActivity | null;
}

@Injectable()
export class CardDomainService {
  public card({
    taskId,
    memberId,
    title,
    createdAt,
    documentsUpdatedAt,
    documents,
    activity,
  }: CardSource): Card {
    let changedAt: Date | null = null;
    for (const updatedAt of documentsUpdatedAt) {
      if (changedAt === null || updatedAt.getTime() > changedAt.getTime()) {
        changedAt = updatedAt;
      }
    }
    return {
      taskId,
      memberId,
      title,
      documents: documents ?? {
        count: documentsUpdatedAt.length,
        awayBytes: 0,
        isLoading: false,
        keptUntil: null,
        isPinned: false,
      },
      changedAt: changedAt ?? createdAt,
      activity,
    };
  }
}
