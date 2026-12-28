import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  type AgentEvent,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  ConversationHoldDomainService,
  type HeardMoment,
} from "@repo/core/modules/session/domain/services/conversation-hold/conversation-hold.domain-service";
import { PROCESS_EXIT_EVENT } from "@repo/core/modules/session/domain/session-event/session-event.types";
import type {
  ConversationHold,
  SessionConversationPlace,
} from "@repo/core/modules/session/domain/session/session.types";
import { sessionEventPayloadOf } from "@repo/core/modules/session/mappers/session-event.mapper";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";

const LATE_EVENTS: readonly AgentEvent[] = ["subagent-ended", "notified"];

interface HeardEvent {
  sessionId: string;
  conversationId: string | null;
  event: string;
  payload: unknown;
  at: Date;
}

@Injectable()
export class ConversationHoldService {
  public constructor(
    @Inject(SESSION_DB) private readonly db: SessionDb,
    private readonly log: SessionEventLogService,
    private readonly rule: ConversationHoldDomainService,
    private readonly agents: AgentProviderService,
  ) {}

  public async holdsOf(
    places: readonly SessionConversationPlace[],
  ): Promise<ConversationHold[]> {
    const heard = Map.groupBy(
      await this.heardOf(places.map(({ sessionId }) => sessionId)),
      ({ sessionId }) => sessionId,
    );
    const conversations = Map.groupBy(
      places,
      ({ conversationId }) => conversationId,
    );
    return [...conversations.values()].flatMap((sharing) =>
      sharing
        .flatMap((place) =>
          this.rule.holdsOf(
            place,
            (heard.get(place.sessionId) ?? []).flatMap((event) =>
              event.conversationId === null
                ? []
                : [
                    {
                      conversationId: event.conversationId,
                      at: event.at,
                      tells: this.tellsOf(place, event),
                    },
                  ],
            ),
          ),
        )
        .toSorted((one, other) => one.from.getTime() - other.from.getTime()),
    );
  }

  private tellsOf(
    { agent }: SessionConversationPlace,
    { event, payload }: HeardEvent,
  ): HeardMoment["tells"] {
    if (event === PROCESS_EXIT_EVENT) {
      return "end";
    }
    const read =
      this.agents.find(agent)?.sessions?.status?.read(event, payload) ?? null;
    if (read?.event === "prompt-submitted") {
      return "prompt";
    }
    if (read?.event !== "session-ended") {
      return "work";
    }
    return read.facts.conversationCleared ? "clear" : "end";
  }

  private async heardOf(sessionIds: readonly string[]): Promise<HeardEvent[]> {
    const late = this.agents.eventNamesOf(LATE_EVENTS);
    const conversationEnds = this.agents.eventNamesOf(["session-ended"]);
    const ends = [...conversationEnds, PROCESS_EXIT_EVENT];
    const telling = [
      ...this.agents.eventNamesOf(["prompt-submitted"]),
      ...ends,
    ];
    const waiting = this.log
      .waitingOf(sessionIds)
      .filter(({ event }) => !late.includes(event))
      .map(({ sessionId, conversationId, event, payload, createdAt }) => ({
        sessionId,
        conversationId,
        event,
        payload,
        at: createdAt,
      }));
    const written = await readList(sessionIds, (asked) =>
      this.db
        .with("heard", (db) =>
          db
            .selectFrom("session_event")
            .select(({ fn }) => [
              "id",
              "session_id",
              "conversation_id",
              "event",
              fn
                .agg<string | null>("lag", ["event"])
                .over((over) => over.partitionBy("session_id").orderBy("id"))
                .as("before"),
              fn
                .agg<string | null>("lag", ["conversation_id"])
                .over((over) => over.partitionBy("session_id").orderBy("id"))
                .as("left"),
            ])
            .where("session_id", "in", asked)
            .where("conversation_id", "is not", null)
            .where("event", "not in", late),
        )
        .selectFrom("heard")
        .innerJoin("session_event as told", "told.id", "heard.id")
        .select((eb) => [
          "told.session_id as sessionId",
          "told.conversation_id as conversationId",
          "told.event",
          "told.created_at as at",
          eb
            .case()
            .when("told.event", "in", conversationEnds)
            .then(eb.ref("told.payload_json"))
            .else(null)
            .end()
            .as("ended"),
        ])
        .where((eb) =>
          eb.or([
            eb("heard.event", "in", telling),
            eb("heard.before", "in", ends),
            eb("heard.left", "is", null),
            eb("heard.left", "!=", eb.ref("heard.conversation_id")),
          ]),
        )
        .orderBy("told.id")
        .execute(),
    );
    return [
      ...written.map(({ ended, ...event }) => ({
        ...event,
        payload: ended === null ? null : sessionEventPayloadOf(ended),
      })),
      ...waiting,
    ];
  }
}
