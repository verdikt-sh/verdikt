import { Query } from "@nestjs/cqrs";
import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";

export class ListAutomationsQuery extends Query<AutomationResponseDto[]> {
  public constructor(public readonly props: { orgId: string | null }) {
    super();
  }
}
