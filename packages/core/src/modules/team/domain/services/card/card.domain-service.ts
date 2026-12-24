import { Injectable } from "@nestjs/common";
import type {
  Card,
  CardActivity,
} from "@repo/core/modules/team/domain/board/board.types";

export interface CardSource {
  taskId: string;
  memberId: string;
  title: string;
  createdAt: Date;
  documentsUpdatedAt: readonly Date[];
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
      documents: documentsUpdatedAt.length,
      changedAt: changedAt ?? createdAt,
      activity,
    };
  }
}
