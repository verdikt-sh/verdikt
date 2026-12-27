import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import {
  AutomationService,
  type SchedulePreview,
} from "@repo/core/modules/automation/automation.service";
import { PreviewScheduleQuery } from "@repo/core/modules/automation/queries/preview-schedule/preview-schedule.query";

@QueryHandler(PreviewScheduleQuery)
@Injectable()
export class PreviewScheduleQueryHandler implements IQueryHandler<PreviewScheduleQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(query: PreviewScheduleQuery): Promise<SchedulePreview> {
    return Promise.resolve(this.automations.preview(query.props.cron));
  }
}
