import { Query } from "@nestjs/cqrs";
import type { ListArchivedAutomationsResponseDto } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.response.dto";
import type { ArchivedAutomationsInput } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";

export class ListArchivedAutomationsQuery extends Query<ListArchivedAutomationsResponseDto> {
  public constructor(public readonly props: ArchivedAutomationsInput) {
    super();
  }
}
