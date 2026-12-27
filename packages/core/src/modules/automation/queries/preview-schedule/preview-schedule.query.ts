import { Query } from "@nestjs/cqrs";
import type { SchedulePreview } from "@repo/core/modules/automation/automation.service";

export class PreviewScheduleQuery extends Query<SchedulePreview> {
  public constructor(public readonly props: { cron: string }) {
    super();
  }
}
