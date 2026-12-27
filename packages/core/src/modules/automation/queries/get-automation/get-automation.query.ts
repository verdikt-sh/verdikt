import { Query } from "@nestjs/cqrs";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

export class GetAutomationQuery extends Query<AutomationDetailResponseDto | null> {
  public constructor(public readonly props: { id: string }) {
    super();
  }
}
