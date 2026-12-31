import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import {
  TRIGGER_FAILURES,
  TRIGGER_STOPS,
} from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";
import type { TriggerReadingTable } from "@repo/db/sqlite/tables/trigger-reading.table";
import type { Selectable } from "kysely";

type StoredReading = Selectable<TriggerReadingTable>;

export class TriggerReadingMapper implements PersistenceMapper<
  TriggerReadingAggregate,
  StoredReading
> {
  public toDomain(row: StoredReading): TriggerReadingAggregate {
    return new TriggerReadingAggregate({
      id: row.automation_id,
      props: {
        firstReadAt: row.first_read_at,
        since: row.since,
        lookedAt: row.looked_at,
        nextLookAt: row.next_look_at,
        failure: TRIGGER_FAILURES.find((one) => one === row.failure) ?? null,
        failingSince: row.failing_since,
        problem: row.problem,
        toldAt: row.told_at,
        tries: row.tries,
        stop: TRIGGER_STOPS.find((one) => one === row.stop) ?? null,
        stoppedAt: row.stopped_at,
        resumedAt: row.resumed_at,
        keyOwner: row.key_owner,
      },
      createdAt: row.looked_at,
      updatedAt: row.looked_at,
    });
  }

  public toPersistence(reading: TriggerReadingAggregate): StoredReading {
    return {
      automation_id: reading.id,
      first_read_at: reading.firstReadAt,
      since: reading.since,
      looked_at: reading.lookedAt,
      next_look_at: reading.nextLookAt,
      failure: reading.failure,
      failing_since: reading.failingSince,
      problem: reading.problem,
      told_at: reading.toldAt,
      tries: reading.tries,
      stop: reading.stop,
      stopped_at: reading.stoppedAt,
      resumed_at: reading.resumedAt,
      key_owner: reading.keyOwner,
    };
  }
}
