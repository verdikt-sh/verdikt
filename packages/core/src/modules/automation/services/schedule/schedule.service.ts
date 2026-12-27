import { Inject, Injectable } from "@nestjs/common";
import {
  SCHEDULE_PORT,
  type SchedulePort,
  type ScheduleRange,
} from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import type { ScheduleProblem } from "@repo/core/modules/automation/domain/automation/schedule.types";

@Injectable()
export class ScheduleService {
  public constructor(
    @Inject(SCHEDULE_PORT) private readonly schedule: SchedulePort,
  ) {}

  public problemOf(cron: string): ScheduleProblem | null {
    return this.schedule.problemOf(cron);
  }

  public next(cron: string, asked: { after: Date; count: number }): Date[] {
    return this.schedule.next(cron, { ...asked, timeZone: this.timeZone() });
  }

  public within(
    cron: string,
    asked: { after: Date; until: Date },
  ): ScheduleRange | null {
    return this.schedule.within(cron, { ...asked, timeZone: this.timeZone() });
  }

  private timeZone(): string {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
}
