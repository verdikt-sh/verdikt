import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { hookFactsOf } from "@repo/core/modules/session/adapters/hook-receiver/hook-body.mapper";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  type ChangedConversation,
  REPLY_EVENTS,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionEventMapper } from "@repo/core/modules/session/mappers/session-event.mapper";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";

@Injectable()
export class EarlierConversationService {
  readonly #mapper = new SessionEventMapper();

  public constructor(
    @Inject(SESSION_DB) private readonly db: SessionDb,
    private readonly homes: ConversationHomeService,
  ) {}

  public async repliedSince(since: Date): Promise<ChangedConversation[]> {
    const last = await this.db
      .selectFrom("session_event")
      .innerJoin("session", "session.id", "session_event.session_id")
      .select(({ fn }) => [
        "session.task_id",
        "session_event.conversation_id",
        fn.max("session_event.id").as("event_id"),
      ])
      .where("session.started", "=", true)
      .where("session.updated_at", ">=", since)
      .where("session_event.event", "in", REPLY_EVENTS)
      .whereRef(
        "session_event.conversation_id",
        "!=",
        "session.conversation_id",
      )
      .groupBy(["session_event.session_id", "session_event.conversation_id"])
      .execute();
    const events = new Map(
      (
        await readList(
          last.map(({ event_id }) => event_id),
          (asked) =>
            this.db
              .selectFrom("session_event")
              .selectAll()
              .where("id", "in", asked)
              .where("created_at", ">=", since)
              .execute(),
        )
      ).map((row) => [row.id, this.#mapper.toDomain(row)]),
    );
    const replied = last.flatMap(({ task_id, conversation_id, event_id }) => {
      const event = events.get(event_id) ?? null;
      return event === null || conversation_id === null
        ? []
        : [
            {
              sessionId: event.sessionId,
              taskId: task_id,
              conversationId: conversation_id,
              conversationFile: hookFactsOf(event.payload).conversationFile,
              changedAt: event.createdAt,
            },
          ];
    });
    const kept = await this.homes.keptFilesOf(
      replied.flatMap(({ conversationId, conversationFile }) =>
        conversationFile === null
          ? []
          : [{ conversationId, file: conversationFile }],
      ),
    );
    return replied.map((conversation) => ({
      ...conversation,
      conversationFile: kept.get(conversation.conversationFile ?? "") ?? null,
    }));
  }
}
