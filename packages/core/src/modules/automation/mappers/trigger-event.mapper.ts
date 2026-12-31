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

const FIELDS_JSON = versionedJson<TriggerEventFields>(
  z.record(z.string(), z.string().nullable()),
);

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
    return new TriggerEventAggregate({
      id: row.id,
      props: {
        automationId: row.automation_id,
        key: row.event_key,
        title: row.title,
        at: row.at,
        by: row.by_id === null ? null : { id: row.by_id, name: row.by_name },
        fields: FIELDS_JSON.parse(row.fields),
        state: stateOf(row.state),
        lastSeenAt: row.last_seen_at,
      },
      createdAt: row.found_at,
      updatedAt: row.last_seen_at,
    });
  }

  public toPersistence(event: TriggerEventAggregate): StoredEvent {
    return {
      id: event.id,
      automation_id: event.automationId,
      event_key: event.key,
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
