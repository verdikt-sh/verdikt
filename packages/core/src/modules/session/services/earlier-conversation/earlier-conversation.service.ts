import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import { AGENT_BEFORE_NAMES } from "@repo/core/modules/session/domain/session/agent.catalog";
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
    private readonly agents: AgentProviderService,
  ) {}

  public async repliedSince(since: Date): Promise<ChangedConversation[]> {
    const last = await this.db
      .selectFrom("session_event")
      .innerJoin("session", "session.id", "session_event.session_id")
      .select(({ fn }) => [
        "session.task_id",
        "session.agent",
        "session_event.conversation_id",
        fn.max("session_event.id").as("event_id"),
      ])
      .where("session.started", "=", true)
      .where("session.updated_at", ">=", since)
      .where(
        "session_event.event",
        "in",
        this.agents.eventNamesOf(REPLY_EVENTS),
      )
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
    const replied = last.flatMap(
      ({ task_id, agent: named, conversation_id, event_id }) => {
        const event = events.get(event_id) ?? null;
        const agent = named ?? AGENT_BEFORE_NAMES;
        return event === null || conversation_id === null
          ? []
          : [
              {
                agent,
                file:
                  this.agents
                    .find(agent)
                    ?.sessions?.status?.read(event.event, event.payload).facts
                    .conversationFile ?? null,
                conversation: {
                  sessionId: event.sessionId,
                  taskId: task_id,
                  conversationId: conversation_id,
                  changedAt: event.createdAt,
                },
              },
            ];
      },
    );
    const kept = await this.homes.keptFilesOf(
      replied.flatMap(({ agent, file, conversation: { conversationId } }) =>
        file === null ? [] : [{ agent, conversationId, file }],
      ),
    );
    return replied.map(({ file, conversation }) => ({
      ...conversation,
      conversationFile: kept.get(file ?? "") ?? null,
    }));
  }
}
