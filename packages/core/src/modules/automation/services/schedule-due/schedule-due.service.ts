import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import type { ScheduleRange } from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { LateReason } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export const LATE_AFTER_MS = 60_000;

export interface Look {
  at: Date;
  lateReasonOf: (scheduled: Date) => LateReason | null;
}

export type DueRun =
  | { kind: "nothing" }
  | { kind: "changed" }
  | { kind: "reserved"; occurrence: OccurrenceAggregate }
  | { kind: "paused"; scheduledFor: Date | null };

interface LastDue {
  scheduledFor: Date;
  look: Look;
}

export interface PausedDue {
  scheduledFor: Date | null;
  look: Look;
}

@Injectable()
export class ScheduleDueService {
  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly schedule: ScheduleService,
    private readonly notice: AutomationNoticeService,
    private readonly problems: AutomationProblemService,
    private readonly clock: ClockService,
  ) {}

  public async take(
    automation: AutomationAggregate,
    look: Look,
  ): Promise<DueRun> {
    const range = await this.rangeOf(automation, look.at);
    if (range === null) {
      return { kind: "nothing" };
    }
    if (automation.pause !== null) {
      return {
        kind: "paused",
        scheduledFor: this.isLate(range.last, look.at) ? null : range.last,
      };
    }
    const occurrence = this.runOf(automation, {
      scheduledFor: range.last,
      look,
    });
    const missed = this.missedOf(automation, { range, look });
    const reserved = await this.automations.insertDue(automation, {
      occurrences: [...missed, occurrence],
      checkedUntil: look.at,
    });
    if (!reserved) {
      return { kind: "changed" };
    }
    this.notice.changed(automation.id);
    void this.problems.occurrencesMissed(missed);
    return { kind: "reserved", occurrence };
  }

  public async takeAfterPause(
    read: AutomationAggregate,
    { scheduledFor, look }: PausedDue,
  ): Promise<OccurrenceAggregate | null> {
    const automation = await this.automations.getById(read.id);
    if (automation?.isAsRead(read) !== true) {
      return null;
    }
    if (automation.pause !== null) {
      await this.automations.saveCheckedUntil([automation], look.at);
      return null;
    }
    if (scheduledFor === null) {
      return null;
    }
    const occurrence = this.runOf(automation, {
      scheduledFor,
      look: { at: this.clock.now(), lateReasonOf: () => null },
    });
    const reserved = await this.automations.insertDue(automation, {
      occurrences: [occurrence],
      checkedUntil: automation.checkedUntil,
    });
    if (!reserved) {
      return null;
    }
    this.notice.changed(automation.id);
    return occurrence;
  }

  private async rangeOf(
    { id, cron, checkedUntil }: AutomationAggregate,
    until: Date,
  ): Promise<ScheduleRange | null> {
    if (cron === null) {
      return null;
    }
    const range = this.schedule.within(cron, { after: checkedUntil, until });
    if (range === null) {
      return null;
    }
    const told = await this.occurrences.findLastScheduled(id, {
      after: checkedUntil,
      until,
    });
    const lastTold = told?.scheduledFor ?? null;
    return lastTold === null
      ? range
      : this.schedule.within(cron, { after: lastTold, until });
  }

  private runOf(
    automation: AutomationAggregate,
    { scheduledFor, look: { at, lateReasonOf } }: LastDue,
  ): OccurrenceAggregate {
    const late = this.isLate(scheduledFor, at);
    return OccurrenceAggregate.reserve({
      id: uuidV7(at),
      taskId: uuidV7(at),
      automation,
      trigger: late ? "catch-up" : "schedule",
      scheduledFor,
      lateReason: late ? lateReasonOf(scheduledFor) : null,
      namedAt: late ? at : scheduledFor,
      at,
    });
  }

  private missedOf(
    automation: AutomationAggregate,
    {
      range: { first, beforeLast, count, more },
      look: { at, lateReasonOf },
    }: { range: ScheduleRange; look: Look },
  ): OccurrenceAggregate[] {
    return beforeLast === null
      ? []
      : [
          OccurrenceAggregate.missed({
            id: uuidV7(at),
            taskId: uuidV7(at),
            automation,
            from: first,
            missed: { count: more ? count : count - 1, to: beforeLast },
            lateReason: lateReasonOf(beforeLast),
            at,
          }),
        ];
  }

  private isLate(scheduled: Date, at: Date): boolean {
    return at.getTime() - scheduled.getTime() > LATE_AFTER_MS;
  }
}
