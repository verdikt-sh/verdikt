import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import {
  TRIGGER_EVENT_STATES,
  type TriggerEventFields,
  type TriggerEventState,
} from "@repo/core/modules/automation/domain/trigger-event/trigger-event.types";
import type { TriggerEventResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import type { TriggerEventTable } from "@repo/db/sqlite/tables/trigger-event.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredEvent = Selectable<TriggerEventTable>;

export const FORGOTTEN_KEY_SEPARATOR = ":";

const FIELDS_JSON = versionedJson<TriggerEventFields>(
  z.record(z.string(), z.string().nullable()),
);

function forgottenKeyPrefix(id: string): string {
  return `${id}${FORGOTTEN_KEY_SEPARATOR}`;
}

function stateOf(stored: string): TriggerEventState {
  const state = TRIGGER_EVENT_STATES.find((one) => one === stored);
  if (state === undefined) {
    throw new ArgumentInvalidException(
      `no state of a trigger event is called ${stored}`,
    );
  }
  return state;
}

export function toTriggerEventResponse({
  id,
  title,
  by,
  at,
}: TriggerEventAggregate): TriggerEventResponseDto {
  return { id, title, by, at };
}

export class TriggerEventMapper implements PersistenceMapper<
  TriggerEventAggregate,
  StoredEvent
> {
  public toDomain(row: StoredEvent): TriggerEventAggregate {
    const prefix = forgottenKeyPrefix(row.id);
    const isForgotten = row.event_key.startsWith(prefix);
    return new TriggerEventAggregate({
      id: row.id,
      props: {
        automationId: row.automation_id,
        key: isForgotten ? row.event_key.slice(prefix.length) : row.event_key,
        title: row.title,
        at: row.at,
        by: row.by_id === null ? null : { id: row.by_id, name: row.by_name },
        fields: FIELDS_JSON.parse(row.fields),
        state: stateOf(row.state),
        lastSeenAt: row.last_seen_at,
        isForgotten,
      },
      createdAt: row.found_at,
      updatedAt: row.last_seen_at,
    });
  }

  public toPersistence(event: TriggerEventAggregate): StoredEvent {
    return {
      id: event.id,
      automation_id: event.automationId,
      event_key: event.isForgotten
        ? `${forgottenKeyPrefix(event.id)}${event.key}`
        : event.key,
      title: event.title,
      at: event.at,
      by_id: event.by?.id ?? null,
      by_name: event.by?.name ?? null,
      fields: FIELDS_JSON.stringify(event.fields),
      state: event.state,
      found_at: event.foundAt,
      last_seen_at: event.lastSeenAt,
    };
  }
}
