import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SessionEventAggregate } from "@repo/core/modules/session/domain/session-event/session-event.aggregate";
import type { JsonValue } from "@repo/core/modules/session/domain/session-event/session-event.types";
import type { SessionEventTable } from "@repo/db/sqlite/tables/session-event.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const PAYLOAD = versionedJson<JsonValue>(z.json());

export function sessionEventPayloadOf(json: string): JsonValue {
  return PAYLOAD.parse(json);
}

export class SessionEventMapper implements PersistenceMapper<
  SessionEventAggregate,
  SessionEventTable
> {
  public toDomain(row: Selectable<SessionEventTable>): SessionEventAggregate {
    return new SessionEventAggregate({
      id: row.id,
      props: {
        sessionId: row.session_id,
        conversationId: row.conversation_id,
        n: row.n,
        event: row.event,
        status: row.status,
        payload: sessionEventPayloadOf(row.payload_json),
        payloadBytes: row.payload_bytes,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    event: SessionEventAggregate,
  ): Insertable<SessionEventTable> {
    return {
      id: event.id,
      session_id: event.sessionId,
      conversation_id: event.conversationId,
      n: event.n,
      event: event.event,
      status: event.status,
      payload_json: PAYLOAD.stringify(event.payload),
      payload_bytes: event.payloadBytes,
      created_at: event.createdAt,
      updated_at: event.updatedAt,
    };
  }
}
