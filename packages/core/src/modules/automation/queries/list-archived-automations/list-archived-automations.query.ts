import { Query } from "@nestjs/cqrs";
import type { ListArchivedAutomationsResponseDto } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.response.dto";

export class ListArchivedAutomationsQuery extends Query<ListArchivedAutomationsResponseDto> {
  public constructor(public readonly props: { search: string }) {
    super();
  }
}
