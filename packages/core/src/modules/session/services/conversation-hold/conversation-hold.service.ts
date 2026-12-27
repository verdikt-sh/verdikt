import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  ConversationHoldDomainService,
  type HeardMoment,
} from "@repo/core/modules/session/domain/services/conversation-hold/conversation-hold.domain-service";
import { PROCESS_EXIT_EVENT } from "@repo/core/modules/session/domain/session-event/session-event.types";
import {
  CONVERSATION_END_EVENT,
  type ConversationHold,
  PROMPT_EVENT,
  type SessionConversationPlace,
} from "@repo/core/modules/session/domain/session/session.types";
import { sessionEventPayloadOf } from "@repo/core/modules/session/mappers/session-event.mapper";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { z } from "zod";

const END_EVENTS: readonly string[] = [
  CONVERSATION_END_EVENT,
  PROCESS_EXIT_EVENT,
];
const TELLING_EVENTS: readonly string[] = [PROMPT_EVENT, ...END_EVENTS];
const LATE_EVENTS: readonly string[] = ["SubagentStop", "Notification"];

const clearSchema = z.object({ reason: z.literal("clear") });

interface HeardEvent {
  sessionId: string;
  conversationId: string | null;
  event: string;
  payload: unknown;
  at: Date;
}

function tellsOf({ event, payload }: HeardEvent): HeardMoment["tells"] {
  if (event === PROMPT_EVENT) {
    return "prompt";
  }
  if (!END_EVENTS.includes(event)) {
    return "work";
  }
  return clearSchema.safeParse(payload).success ? "clear" : "end";
}

@Injectable()
export class ConversationHoldService {
  public constructor(
    @Inject(SESSION_DB) private readonly db: SessionDb,
    private readonly log: SessionEventLogService,
    private readonly rule: ConversationHoldDomainService,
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
                      tells: tellsOf(event),
                    },
                  ],
            ),
          ),
        )
        .toSorted((one, other) => one.from.getTime() - other.from.getTime()),
    );
  }

  private async heardOf(sessionIds: readonly string[]): Promise<HeardEvent[]> {
    const waiting = this.log
      .waitingOf(sessionIds)
      .filter(({ event }) => !LATE_EVENTS.includes(event))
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
            .where("event", "not in", LATE_EVENTS),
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
            .when("told.event", "=", CONVERSATION_END_EVENT)
            .then(eb.ref("told.payload_json"))
            .else(null)
            .end()
            .as("ended"),
        ])
        .where((eb) =>
          eb.or([
            eb("heard.event", "in", TELLING_EVENTS),
            eb("heard.before", "in", END_EVENTS),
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
