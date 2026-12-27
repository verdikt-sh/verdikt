import { Query } from "@nestjs/cqrs";
import type { ArchivedRunResponseDto } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.response.dto";
import type { ArchivedRunsInput } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";

export class ListArchivedRunsQuery extends Query<ArchivedRunResponseDto[]> {
  public constructor(public readonly props: ArchivedRunsInput) {
    super();
  }
}
