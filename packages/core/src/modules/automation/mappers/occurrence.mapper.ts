import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import {
  HOLD_REASONS,
  LATE_REASONS,
  OCCURRENCE_RESULTS,
  OCCURRENCE_STATES,
  OCCURRENCE_TRIGGERS,
  type OccurrenceHold,
  SKIP_REASONS,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import type { AutomationOccurrenceTable } from "@repo/db/sqlite/tables/automation-occurrence.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredOccurrence = Selectable<AutomationOccurrenceTable>;

const HOLD_JSON = versionedJson<OccurrenceHold>(
  z.object({
    reason: z.enum(HOLD_REASONS),
    scripts: z.array(
      z.object({ script: z.string(), reason: z.enum(["new", "changed"]) }),
    ),
    commands: z.array(z.string()),
    secrets: z.array(z.string()),
    servers: z.array(z.string()),
    problem: z.string().nullable(),
  }),
);

function oneOf<T extends string>(
  words: readonly T[],
  { stored, column }: { stored: string; column: string },
): T {
  const found = words.find((word) => word === stored);
  if (found === undefined) {
    throw new ArgumentInvalidException(
      `no ${column} of an occurrence is called ${stored}`,
    );
  }
  return found;
}

export class OccurrenceMapper implements PersistenceMapper<
  OccurrenceAggregate,
  StoredOccurrence
> {
  public toDomain(row: StoredOccurrence): OccurrenceAggregate {
    return new OccurrenceAggregate({
      id: row.id,
      props: {
        automationId: row.automation_id,
        automationName: row.automation_name,
        trigger: oneOf(OCCURRENCE_TRIGGERS, {
          stored: row.trigger,
          column: "trigger",
        }),
        eventId: row.event_id,
        scheduledFor: row.scheduled_for,
        namedAt: row.named_at,
        state: oneOf(OCCURRENCE_STATES, { stored: row.state, column: "state" }),
        reason:
          [...HOLD_REASONS, ...SKIP_REASONS].find(
            (reason) => reason === row.reason,
          ) ?? null,
        lateReason:
          LATE_REASONS.find((reason) => reason === row.late_reason) ?? null,
        missed:
          row.missed_count === null || row.missed_to === null
            ? null
            : { count: row.missed_count, to: row.missed_to },
        taskId: row.task_id,
        approved: row.approved,
        hold: row.hold === null ? null : HOLD_JSON.parse(row.hold),
        startedAt: row.started_at,
        result:
          OCCURRENCE_RESULTS.find((result) => result === row.result) ?? null,
        endedAt: row.ended_at,
        failedStep:
          row.failed_step === null
            ? null
            : { number: row.failed_step, name: row.failed_step_name },
        archivedAt: row.archived_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(occurrence: OccurrenceAggregate): StoredOccurrence {
    return {
      id: occurrence.id,
      automation_id: occurrence.automationId,
      automation_name: occurrence.automationName,
      trigger: occurrence.trigger,
      event_id: occurrence.eventId,
      scheduled_for: occurrence.scheduledFor,
      named_at: occurrence.namedAt,
      state: occurrence.state,
      reason: occurrence.reason,
      late_reason: occurrence.lateReason,
      missed_count: occurrence.missed?.count ?? null,
      missed_to: occurrence.missed?.to ?? null,
      task_id: occurrence.taskId,
      approved: occurrence.isApproved,
      hold:
        occurrence.hold === null ? null : HOLD_JSON.stringify(occurrence.hold),
      started_at: occurrence.startedAt,
      result: occurrence.result,
      ended_at: occurrence.endedAt,
      failed_step: occurrence.failedStep?.number ?? null,
      failed_step_name: occurrence.failedStep?.name ?? null,
      archived_at: occurrence.archivedAt,
      created_at: occurrence.createdAt,
      updated_at: occurrence.updatedAt,
    };
  }
}
