import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import type { TaskConversation } from "@repo/core/modules/session/domain/session/session.types";

@Injectable()
export class KeptConversationService {
  public constructor(
    @Inject(SESSION_DB) private readonly db: SessionDb,
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
  ) {}

  public ofTasks(taskIds: readonly string[]): Promise<TaskConversation[]> {
    return this.heldBy("task_id", taskIds);
  }

  public ofSessions(
    sessionIds: readonly string[],
  ): Promise<TaskConversation[]> {
    return this.heldBy("id", sessionIds);
  }

  public unpack(sessionId: string, to: ConversationPlace): Promise<boolean> {
    return this.store.unpack(sessionId, to);
  }

  private async heldBy(
    column: "id" | "task_id",
    ids: readonly string[],
  ): Promise<TaskConversation[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("session")
        .select([
          "id",
          "task_id",
          "conversation_id",
          "conversation_file",
          "updated_at",
        ])
        .where(column, "in", asked)
        .where("conversation_file", "is not", null)
        .execute(),
    );
    return rows
      .toSorted(
        (one, other) => Number(other.updated_at) - Number(one.updated_at),
      )
      .flatMap((row) =>
        row.conversation_file === null
          ? []
          : [
              {
                sessionId: row.id,
                taskId: row.task_id,
                conversationId: row.conversation_id,
                file: row.conversation_file,
              },
            ],
      );
  }
}
